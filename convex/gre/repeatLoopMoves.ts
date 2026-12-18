/**
 * The Bot's half of the CR 732 shortcut: which `repeat-loop` Moves to offer at
 * a priority window.
 *
 * CR 732.2a: "the player with priority may suggest a shortcut by describing a
 * sequence of game choices … that may be legally taken based on the current
 * game state and the predictable results of the sequence of choices", including
 * "a loop that repeats a specified number of times". A human records the
 * repetition they just clicked; the Bot has no clicks to record, so it
 * DISCOVERS one: from each activation a shortcut step can carry, it replays one
 * repetition on a clone through the real engine (`replayRepetition`), and at
 * each point the game waits for the proposer it tries the answers the
 * enumerator itself offers there. A complete repetition is handed to
 * `shortcutOfferOnState` — the same certification `proposeShortcut` runs — and
 * a Move is emitted only for a certified loop. Nothing here knows a card: any
 * loop the detector certifies is playable by this path (ADR 0102).
 *
 * The search is bounded, because this runs at every priority window the
 * enumerator answers: at most {@link REPEAT_LOOP_PROBE_WIDTH} answers per
 * decision point and {@link REPEAT_LOOP_PROBE_LEAVES} complete repetitions per
 * opening activation. Answers naming the opening's own source come first — a
 * repetition that is a loop must make its opening legal again, and the source
 * is what the repetition has to restore. Bounded means a loop can be MISSED,
 * never invented: every Move is certified.
 *
 * Pure: `state` is never touched — every replay runs on its own clone.
 */
import { ConvexError } from "convex/values";
import { cloneGameState } from "./clone";
import { computeExpectedInput } from "./expectedInput";
import type { Move } from "./moves";
import {
    MAX_SHORTCUT_STEPS,
    proposeShortcutOnState,
    replayRepetition,
    respondToShortcutOnState,
    shortcutOfferOnState,
} from "./shortcut";
import type { GameState } from "./state";
import type { ShortcutStep } from "./types";

/** Answers tried at one decision point inside a repetition. */
export const REPEAT_LOOP_PROBE_WIDTH = 3;

/** Complete repetitions certified per opening activation. */
export const REPEAT_LOOP_PROBE_LEAVES = 6;

/** The enumerator, injected: `moves.ts` calls in here. */
type EnumerateMoves = (
    state: GameState,
    playerId: string,
    options?: { noRepeatLoop?: boolean }
) => Move[];

/** Every enumeration the probe makes is of a window it is already inside:
 *  it never probes again (the recursion would not end). */
const NO_PROBE = { noRepeatLoop: true } as const;

type ShortcutTarget = Extract<
    ShortcutStep,
    { kind: "submit-target" }
>["targets"][number];

const SHORTCUT_TARGET_TYPES: ReadonlySet<string> = new Set<
    ShortcutTarget["type"]
>(["permanent", "player", "spell", "graveyard-card"]);

/** The activation as a shortcut step, when it is one: CR 602.2 with nothing
 *  further to announce or pay — no mana, no targets, no modes, no X, no
 *  picked cost. A shortcut step carries none of those. */
function openingStep(move: Move): ShortcutStep | undefined {
    if (move.kind !== "activate-ability") return undefined;
    if (
        move.tapPlan.length > 0 ||
        move.targets.length > 0 ||
        move.confirmTargets ||
        (move.chosenModeIds?.length ?? 0) > 0 ||
        move.chosenX !== undefined ||
        move.costPicks !== undefined ||
        move.phyrexianLifePips !== undefined
    ) {
        return undefined;
    }
    return {
        kind: "activate-ability",
        cardInstanceId: move.cardInstanceId,
        abilityId: move.abilityId,
    };
}

/** The enumerator's answer `move`, as a shortcut step — `undefined` for an
 *  answer a step cannot carry. */
function answerStep(state: GameState, move: Move): ShortcutStep | undefined {
    if (move.kind === "resolution-choice") {
        const head = state.pendingChoices?.[0];
        if (!head || move.secondZoneIds !== undefined) return undefined;
        return {
            kind: "resolution-choice",
            choiceKind: head.kind,
            cardInstanceIds: move.cardInstanceIds.slice(),
        };
    }
    if (move.kind === "submit-target") {
        const targets: ShortcutTarget[] = [];
        for (let i = 0; i < move.targets.length; i++) {
            const t = move.targets[i];
            if (!SHORTCUT_TARGET_TYPES.has(t.type)) return undefined;
            targets.push({
                type: t.type as ShortcutTarget["type"],
                id: t.id,
                ...(t.playerId !== undefined ? { playerId: t.playerId } : {}),
            });
        }
        return { kind: "submit-target", targets };
    }
    return undefined;
}

function namesCard(step: ShortcutStep, cardId: string): boolean {
    switch (step.kind) {
        case "activate-ability":
            return step.cardInstanceId === cardId;
        case "resolution-choice":
            return step.cardInstanceIds.includes(cardId);
        case "submit-target":
            return step.targets.some((t) => t.id === cardId);
    }
}

/** The proposer's answers at the point `trial` waits for them, as steps —
 *  the opening's source first, then enumeration order, at most
 *  {@link REPEAT_LOOP_PROBE_WIDTH}. Empty when the game waits for anyone
 *  else, or for anything but a choice or a target. */
function answerSteps(
    trial: GameState,
    proposerId: string,
    sourceId: string,
    enumerate: EnumerateMoves
): ShortcutStep[] {
    const expected = computeExpectedInput(trial);
    if (
        !expected ||
        expected.playerId !== proposerId ||
        (expected.kind !== "choice" && expected.kind !== "target")
    ) {
        return [];
    }
    const steps: ShortcutStep[] = [];
    const moves = enumerate(trial, proposerId, NO_PROBE);
    for (let i = 0; i < moves.length; i++) {
        const step = answerStep(trial, moves[i]);
        if (step) steps.push(step);
    }
    const first = steps.filter((s) => namesCard(s, sourceId));
    const rest = steps.filter((s) => !namesCard(s, sourceId));
    return first.concat(rest).slice(0, REPEAT_LOOP_PROBE_WIDTH);
}

/** Is `opening` legal again on `after` — the cheap half of the detector's
 *  third gate, asked before the full certification is paid for. */
function openingAvailable(
    after: GameState,
    proposerId: string,
    opening: Extract<ShortcutStep, { kind: "activate-ability" }>,
    enumerate: EnumerateMoves
): boolean {
    const moves = enumerate(after, proposerId, NO_PROBE);
    for (let i = 0; i < moves.length; i++) {
        const m = moves[i];
        if (
            m.kind === "activate-ability" &&
            m.cardInstanceId === opening.cardInstanceId &&
            m.abilityId === opening.abilityId
        ) {
            return true;
        }
    }
    return false;
}

/** The first certified repetition opening on `opening`, depth-first. Each
 *  decision point is replayed to ONCE: a branch continues from a copy of the
 *  position its parent stopped at, never from the start. */
function discoverLoop(
    state: GameState,
    proposerId: string,
    opening: Extract<ShortcutStep, { kind: "activate-ability" }>,
    enumerate: EnumerateMoves
): Move | undefined {
    let leaves = 0;
    // `from` is the position before `steps[steps.length - 1]` was taken.
    const visit = (
        from: GameState,
        steps: ShortcutStep[]
    ): Move | undefined => {
        if (steps.length > MAX_SHORTCUT_STEPS) return undefined;
        const trial = cloneGameState(from);
        const outcome = replayRepetition(trial, proposerId, [
            steps[steps.length - 1],
        ]);
        if (outcome.status === "complete") {
            leaves++;
            if (!openingAvailable(trial, proposerId, opening, enumerate)) {
                return undefined;
            }
            const offer = shortcutOfferOnState(state, proposerId, steps);
            return offer
                ? {
                      kind: "repeat-loop",
                      steps: offer.steps,
                      repetitions: offer.repetitions,
                  }
                : undefined;
        }
        if (outcome.status !== "illegal") return undefined;
        const answers = answerSteps(
            trial,
            proposerId,
            opening.cardInstanceId,
            enumerate
        );
        for (let i = 0; i < answers.length; i++) {
            if (leaves >= REPEAT_LOOP_PROBE_LEAVES) return undefined;
            const found = visit(trial, steps.concat([answers[i]]));
            if (found) return found;
        }
        return undefined;
    };
    return visit(state, [opening]);
}

/** Probe verdicts, kept for ONE search decision (`beginRepeatLoopDecision`):
 *  a tree revisits the same board in every iteration that walks through it,
 *  and the probe replays the engine. Keyed by the board the verdict was
 *  proved on (`probeKey`); outside a decision nothing is kept, so a verdict
 *  never outlives the search that made it and every other caller probes
 *  afresh. */
const decisionCaches: Map<string, Move | null>[] = [];

/** Open a decision scope for the probe's verdicts; pair with
 *  {@link endRepeatLoopDecision} in a `finally`. */
export function beginRepeatLoopDecision(): void {
    decisionCaches.push(new Map());
}

export function endRepeatLoopDecision(): void {
    decisionCaches.pop();
}

/** The board a verdict depends on: every permanent's identity and state,
 *  each seat's life, poison, zone sizes and floating mana, the proposer's
 *  hand, and the turn. A key two different verdicts share would serve the
 *  first to the second: a Move `proposeShortcutInSearch` then refuses. */
function probeKey(
    state: GameState,
    proposerId: string,
    opening: string
): string {
    const parts: string[] = [
        opening,
        String(state.turn),
        state.phase,
        state.activePlayerId,
    ];
    for (let p = 0; p < state.players.length; p++) {
        const pl = state.players[p];
        let pool = 0;
        const amounts = Object.values(pl.manaPool);
        for (let k = 0; k < amounts.length; k++) pool += amounts[k];
        parts.push(
            `${pl.id}:${pl.life}:${pl.poisonCounters ?? 0}:${pl.hand.length}:${pl.library.length}:${pl.graveyard.length}:${pl.exile.length}:${pool}`
        );
        if (pl.id === proposerId) {
            for (let i = 0; i < pl.hand.length; i++) {
                parts.push((pl.hand[i].card as { id?: string }).id ?? "");
            }
        }
        for (let i = 0; i < pl.battlefield.length; i++) {
            const c = pl.battlefield[i];
            parts.push(
                `${c.id}:${(c.card as { id?: string }).id}:${c.controllerId}:${c.isTapped ? 1 : 0}:${c.attachedTo ?? ""}:${c.damageMarked ?? 0}:${c.isSummoningSick ? 1 : 0}:${c.counters ? JSON.stringify(c.counters) : ""}`
            );
        }
    }
    return parts.join("|");
}

/** CR 732.2a — the `repeat-loop` Moves `playerId` may propose from `state`,
 *  one per opening activation among `moves` (the window's enumerated
 *  priority moves) that a certified loop starts with. Empty unless
 *  `playerId` holds priority over an empty stack with nothing being cast or
 *  activated — where `certifyShortcut` would accept a proposal at all. */
export function enumerateRepeatLoopMoves(
    state: GameState,
    playerId: string,
    moves: readonly Move[],
    enumerate: EnumerateMoves
): Move[] {
    if (
        state.gameOver ||
        state.stack.length > 0 ||
        state.priorityPlayerId !== playerId ||
        state.pendingCast ||
        state.pendingActivation ||
        state.pendingTarget ||
        (state.pendingChoices?.length ?? 0) > 0
    ) {
        return [];
    }
    const out: Move[] = [];
    const seen = new Set<string>();
    for (let i = 0; i < moves.length; i++) {
        const opening = openingStep(moves[i]);
        if (!opening || opening.kind !== "activate-ability") continue;
        const key = `${opening.cardInstanceId}|${opening.abilityId}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const cache = decisionCaches[decisionCaches.length - 1];
        const cacheKey = cache ? probeKey(state, playerId, key) : "";
        let found = cache?.get(cacheKey);
        if (found === undefined) {
            found = discoverLoop(state, playerId, opening, enumerate) ?? null;
            cache?.set(cacheKey, found);
        }
        if (found) out.push(found);
    }
    return out;
}

/** CR 732.2a — propose `steps` in a search world, as the `proposeShortcut`
 *  mutation would. A world where they no longer certify (a determinized
 *  hidden zone, a board the tree moved on) proposes nothing: the certifier's
 *  refusals are `ConvexError`s; anything else is an engine fault and throws.
 *  Returns whether a proposal was queued. */
export function proposeShortcutInSearch(
    state: GameState,
    proposerId: string,
    steps: readonly ShortcutStep[]
): boolean {
    try {
        proposeShortcutOnState(state, proposerId, steps);
        return true;
    } catch (err) {
        if (err instanceof ConvexError) return false;
        throw err;
    }
}

/** The one-ply reading of a `repeat-loop` (CR 732.2a–c): the proposal, then
 *  the other seat's accept, so the position is the board every repetition
 *  leaves — what the greedy applier scores, as it scores a spell resolved. */
export function takeRepeatLoopAccepted(
    state: GameState,
    proposerId: string,
    steps: readonly ShortcutStep[]
): void {
    if (!proposeShortcutInSearch(state, proposerId, steps)) return;
    const head = state.pendingChoices?.[0];
    if (head?.kind !== "shortcut-response") return;
    respondToShortcutOnState(state, head.playerId);
}
