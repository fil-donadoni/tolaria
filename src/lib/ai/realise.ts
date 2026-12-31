// Turns a decided `BotAction` into the mutation sequence that submits it
// (issue #2284).
//
// This was the body of `useVsAiDriver`'s effect: a chain of
// `botActionRealisation(action.kind) === "…"` branches, each building its own
// mutation call inline. It moved here because the escalation ladder needs the
// SAME realisations — a rung that submits an empty blocker declaration must go
// through the same `confirmBlockers` a normal declaration does, or the ladder
// becomes a second, untested submission path. One function, two callers:
//
//   * the driver's normal decision path, which may also hand the window to the
//     Worker search (`"worker"` → `null` here, and the driver searches);
//   * the driver's watchdog, which never searches — the ladder only runs
//     because the search already had nothing to say.
//
// It returns a RUNNER rather than a promise so the caller can hold its in-flight
// guard around the whole sequence (ADR 0091 decision 6: a realisation is atomic;
// each mutation bumps the state seq and re-fires the reactive effect, so a
// half-built announcement must not let a second decision interleave).

import { reportHandledError } from "~/lib/diagnostics/handled-errors";
import type { Id } from "@convex/_generated/dataModel";
import type { PublicGameState } from "@convex/gameProjections";
import type { PlaybookReply } from "@convex/gre/ai/playbook/remote";
import {
    botActionRealisation,
    mulliganPlaybookAction,
    type BotAction,
} from "./brain";
import { botActionToMove, buildBotView } from "./bot-view";
import { owedDamageSplits } from "@convex/gre/ai/damageSplit";
import { projectedToGameState } from "./state-adapter";
import { executeMove, type MoveMutations } from "./executor";
import {
    submitOwedPayment,
    type OwedPaymentMutations,
} from "./pay-owed-payment";
import {
    submitDeclineAction,
    isDeclineAction,
    type DeclineMutations,
} from "./decline";

type Seat = { gameId: Id<"games">; playerId: string };

/** The direct (non-Move-realised) mutations the parked-window branches drive. */
export type DirectMutations = {
    autoTapForAttackTax: (a: Seat) => Promise<unknown>;
    cancelAttackTax: (a: Seat) => Promise<unknown>;
    resolveManaSpendChoice: (
        a: Seat & { spendOrder: string[] }
    ) => Promise<unknown>;
    selectCastExileCost: (
        a: Seat & { cardInstanceIds: string[] }
    ) => Promise<unknown>;
    selectConvokeCreatures: (
        a: Seat & { creatureInstanceIds: string[] }
    ) => Promise<unknown>;
    setDamageAssignment: (
        a: Seat & { attackerId: string; assignments: Record<string, number> }
    ) => Promise<unknown>;
    confirmDamage: (a: Seat) => Promise<unknown>;
    passPriority: (a: Seat) => Promise<unknown>;
};

export type RealisationContext = {
    gameId: Id<"games">;
    botId: string;
    /** The bot-viewpoint projection the action was decided from — the executor
     *  needs it to lower a `BotAction` back to the `Move` it realises. */
    botState: PublicGameState;
    mutations: MoveMutations;
    owedPayment: OwedPaymentMutations;
    decline: DeclineMutations;
    direct: DirectMutations;
    /** The Playbook at the opening hand (issue #12022): `ask` puts the
     *  window to it — bounded by its own deadline, never throwing past it —
     *  and `weight` is `EvalWeights.playbookRootWeight`. Absent, or at
     *  weight 0, nothing is asked and the present rule decides. */
    mulliganPlaybook?: MulliganPlaybook;
};

/** What the realisation needs to put the opening hand to the Playbook. */
export type MulliganPlaybook = {
    ask: () => Promise<PlaybookReply | null>;
    weight: number;
};

/** The mutation sequence that submits `action`, or `null` when there is nothing
 *  to submit directly — either because the window belongs to the Worker search
 *  (`"worker"`), because the bot owes nothing (`"none"`), because the bot cannot
 *  answer at all (`"unanswered"` — the driver escalates instead), or because the
 *  action carries no realisable payload (a `submit-target` whose Move cannot be
 *  lowered against the current projection).
 *
 *  `pass` is realised here DIRECTLY even though `botActionRealisation` classifies
 *  it `"worker"`: the caller decides whether this window is worth searching
 *  (`shouldThink`, issue #113) or whether the ladder has reached its
 *  pass-priority rung, and both then submit the identical `passPriority`. */
export function realiseBotAction(
    action: BotAction,
    ctx: RealisationContext
): (() => Promise<unknown>) | null {
    const seat = { gameId: ctx.gameId, playerId: ctx.botId };

    switch (botActionRealisation(action.kind)) {
        case "none":
        case "unanswered":
            return null;

        // Combat-damage confirmation (CR 510.1c-d, multi-target). The engine's
        // pre-filled default (lethal to each blocker in order) is only the
        // human modal's seed: the bot submits its own split for every source it
        // assigns (`owedDamageSplits`, issue #5662) through the same
        // `setDamageAssignment` the modal uses — re-validated server-side,
        // ADR 0074 — then confirms. Without the confirm the bot would `pass`
        // and the server would reject it ("Must assign combat damage…")
        // forever.
        case "confirm-damage": {
            const splits = owedDamageSplits(
                projectedToGameState(ctx.botState),
                ctx.botId
            );
            return async () => {
                // A refused split (a projection that read a P/T or a marked
                // damage differently from the server) must not stall the
                // window: stop submitting and confirm what the server holds —
                // its own default, which it always accepts. Each split is
                // priced without the bot's other splits (`damageSplitsFor`),
                // so one that did land stays legal beside a default.
                try {
                    for (const { sourceId, assignments } of splits) {
                        await ctx.direct.setDamageAssignment({
                            ...seat,
                            attackerId: sourceId,
                            assignments,
                        });
                    }
                } catch {
                    // fall through to the confirm
                }
                return ctx.direct.confirmDamage(seat);
            };
        }

        // CR 508.1c/1g — the parked mana attack tax (Propaganda / Collective
        // Restraint): pay it (auto-tap) or drop the declaration.
        case "attack-tax":
            return action.kind === "pay-attack-tax"
                ? () => ctx.direct.autoTapForAttackTax(seat)
                : () => ctx.direct.cancelAttackTax(seat);

        // CR 601.2g (issue #1446) — the parked generic-spend choice: the gate
        // already picked a deterministic flexibility-preserving `spendOrder`.
        case "mana-spend":
            if (action.kind !== "resolve-mana-spend") return null;
            return () =>
                ctx.direct.resolveManaSpendChoice({
                    ...seat,
                    spendOrder: action.spendOrder,
                });

        // CR 601.2g / 702.66 (issue #1336) — the parked cast-cost graveyard
        // exile pick (delve's variable offset; flashback / escape exile costs).
        case "cast-exile-cost":
            if (action.kind !== "cast-exile-cost") return null;
            return () =>
                ctx.direct.selectCastExileCost({
                    ...seat,
                    cardInstanceIds: action.cardInstanceIds,
                });

        // CR 702.51 (issue #1338) — the parked Convoke creature pick (Hogaak).
        case "convoke-creatures":
            if (action.kind !== "convoke-creatures") return null;
            return () =>
                ctx.direct.selectConvokeCreatures({
                    ...seat,
                    creatureInstanceIds: action.creatureInstanceIds,
                });

        // ADR 0091 / issue #1209 — EVERY OTHER payment park. Generic on purpose:
        // a park added to the census in `convex/gre/owedPayment.ts` becomes
        // non-stalling here with NO new driver wiring.
        case "owed-payment":
            if (action.kind !== "pay-owed-payment") return null;
            return () =>
                submitOwedPayment(action.submission, seat, ctx.owedPayment);

        // issue #2284 — an escalation rung: the CR-legal decline for the window,
        // through the same mutation a human's click would use.
        //
        // Narrowed on `action.kind` rather than cast: `action as DeclineAction`
        // was the one place in this dispatch chain where the compiler stopped
        // checking, so a future `BotAction` classified `"decline"` in
        // `botActionRealisation` but missing from the `DeclineAction` union would
        // have compiled and only failed at RUNTIME in `submitDeclineAction`'s
        // `assertNever`. `isDeclineAction` is a real narrowing, so the guarantee
        // "a new escalation kind is a build error until the driver can realise
        // it" stays true.
        case "decline":
            if (!isDeclineAction(action)) return null;
            return () => submitDeclineAction(action, seat, ctx.decline);

        // Brain-resolved windows (mulligan keep / mull / bottom-N, the ADR 0016
        // interactive-choice defaults, the minimal-legal raised-target answer)
        // replay through the executor as the Move they realise.
        case "executor": {
            const move = botActionToMove(action, ctx.botState, ctx.botId);
            if (!move) return null;
            const playbook = ctx.mulliganPlaybook;
            if (playbook && playbook.weight > 0 && isMulliganAction(action)) {
                return () => realiseMulligan(action, playbook, ctx);
            }
            return () =>
                executeMove(move, {
                    gameId: ctx.gameId,
                    botId: ctx.botId,
                    mutations: ctx.mutations,
                });
        }

        // The Worker's windows. `pass` is the one the caller can also submit
        // directly (see the doc comment); the real decisions cannot.
        case "worker":
            return action.kind === "pass"
                ? () => ctx.direct.passPriority(seat)
                : null;
    }
}

function isMulliganAction(action: BotAction): boolean {
    return (
        action.kind === "keep" ||
        action.kind === "mull" ||
        action.kind === "exile-hand" ||
        action.kind === "mulligan-bottom"
    );
}

/** The opening hand put to the Playbook before it is submitted (issue
 *  #12022): the proposal's action when it decides, else `present` — the
 *  present rule's. A Playbook that fails, answers late or names an action
 *  that does not lower against this window never holds the game. */
async function realiseMulligan(
    present: BotAction,
    playbook: MulliganPlaybook,
    ctx: RealisationContext
): Promise<unknown> {
    let chosen = present;
    try {
        const reply = await playbook.ask();
        const view = buildBotView(ctx.botState, ctx.botId);
        chosen =
            mulliganPlaybookAction(view, reply, playbook.weight) ?? present;
    } catch (cause: unknown) {
        reportHandledError(cause, "mulligan-playbook");
        chosen = present;
    }
    const move =
        botActionToMove(chosen, ctx.botState, ctx.botId) ??
        botActionToMove(present, ctx.botState, ctx.botId);
    if (!move) return undefined;
    return executeMove(move, {
        gameId: ctx.gameId,
        botId: ctx.botId,
        mutations: ctx.mutations,
    });
}
