/**
 * The shortcut (CR 732.2): a loop proposed by the player with priority,
 * accepted or shortened by the other player, then TAKEN through the real
 * resolution path.
 *
 * CR 732.2a: "the player with priority may suggest a shortcut by describing a
 * sequence of game choices, for all players, that may be legally taken based on
 * the current game state and the predictable results of the sequence of
 * choices" — including "a loop that repeats a specified number of times".
 * CR 732.2b: each other player "may either accept the proposed sequence, or
 * shorten it by naming a place where they will make a game choice that's
 * different than what's been proposed". CR 732.2c: "The game advances to the
 * last proposed ending point, with all game choices contained in the shortcut
 * proposal having been taken."
 *
 * Four pieces, all pure and auth-free (the `game.ts` functions are I/O only):
 *
 *   - `shortcutOfferOnState` — the OFFER the proposer's board renders as
 *     "repeat ×N" before anything is proposed: the iteration the proposer
 *     just took by hand, as their client recorded it (`ShortcutStep[]`),
 *     certified from the current position by the same `certifyShortcut`.
 *     The client records only what it sent; whether the steps are a loop,
 *     and how many repetitions, is the server's answer (the
 *     `getShortcutOffer` query, keyed to the `seq` it read). No state field:
 *     an offer is a read, stale once the game moves on, and
 *     `proposeShortcutOnState` re-certifies whatever it is sent.
 *   - `proposeShortcutOnState` — replays ONE repetition of the proposer's
 *     steps on a clone, hands the observed sequence to the loop detector
 *     (`detectLoop`, CR 732.1b) and derives the repetition count from its
 *     certificate. The client supplies the steps, never the count. The
 *     proposal is queued as ONE `shortcut-response` choice for the other
 *     player — one prompt, whatever the count.
 *   - `respondToShortcutOnState` — accept (every repetition) or deviate at
 *     repetition `k` (`k − 1` repetitions, then repetition `k` up to the
 *     responder's first priority, where they hold it).
 *   - `replayRepetition` — one repetition through the auth-free cores the
 *     mutations run: `activateAbilityOnState`, `applyPendingChoiceSubmit`,
 *     the raised-target finalization, `passPriorityOnState`. Every repetition
 *     runs the stack; the shortcut compresses interaction, never the rules.
 *
 * PASSES ARE IMPLIED. A step is one of the PROPOSER's choices; between two
 * steps, whoever holds priority over a non-empty stack passes — accepting the
 * proposal is agreeing to exactly that (CR 732.2a's example: "all players
 * passing priority"). A pass over an EMPTY stack is implied only for the other
 * player handing priority back to the proposer (`passCount` 0), never one that
 * would end the step (CR 500.2). Anything else owed — a choice, a target, a
 * payment the steps do not answer — makes the repetition illegal.
 *
 * A repetition that turns illegal part-way is never forced through: it is
 * rolled back to the last completed repetition, where the proposer holds
 * priority over an empty stack, and the shortcut ends there.
 *
 * Not enforced: CR 732.2c's "the player who now has priority must make a
 * different game choice than what was originally proposed for that player"
 * after a deviation. The responder is handed priority; nothing refuses a pass.
 */
import { ConvexError } from "convex/values";
import {
    activateAbilityOnState,
    assertGameNotOver,
    minTargetCount,
} from "./activation";
import { cloneGameState } from "./clone";
import {
    assertExpectedInput,
    computeExpectedInput,
    refreshExpectedInput,
} from "./expectedInput";
import { legalActions } from "./legalActions";
import { getOpponentId } from "./lookup";
import {
    DEFAULT_LOOP_REPEAT_CAP,
    detectLoop,
    newLoopProbeMeter,
    type LoopCertificate,
    type LoopProbeMeter,
    type LoopStep,
} from "./loopCertificate";
import { passPriorityOnState } from "./owedInputDeclines";
import { sweepUnlessResolutionSuspended } from "./pendingChoiceResume";
import { applyPendingChoiceSubmit } from "./pendingChoiceSubmit";
import {
    applyRaisedTargetFinalization,
    pendingTargetCountMaxReached,
    raisedPendingTargetOwedBy,
} from "./pendingTargetOrigin";
import type { ExpectedInput, GameState, PendingChoice } from "./state";
import { refreshRequiredTargetChoiceIds } from "./targetChoiceRequirements";
import type { ShortcutProposal, ShortcutStep } from "./types";

/** One action of a replayed repetition: a proposer step, or an implied pass. */
export type ShortcutMove = ShortcutStep | { kind: "pass" };

/** Most proposer choices one repetition may carry: a bound on the work a
 *  client-supplied proposal can ask the server to replay. */
export const MAX_SHORTCUT_STEPS = 16;

/** The `choiceId` of the shortcut response — stackless, one per proposer. */
const SHORTCUT_CHOICE_PREFIX = "shortcut-";

/** How a replayed repetition ended. */
export type RepetitionOutcome =
    | { status: "complete"; sequence: LoopStep<ShortcutMove>[] }
    /** Stopped where the responder would first pass (a deviation point). */
    | { status: "deviation-point" }
    /** The game ended inside the repetition (CR 104.3 / 704.5). */
    | { status: "game-over" }
    | { status: "illegal"; reason: string };

/** What a response did, for the caller and its tests. */
export type ShortcutResolution = {
    /** Whole repetitions taken. */
    repetitions: number;
    /** The responder named a deviation point and now holds priority there. */
    deviated: boolean;
    /** Why the shortcut ended before its proposed end, when it did. */
    stoppedEarly?: "illegal" | "game-over";
};

function stepLoopKind(step: ShortcutMove): LoopStep["kind"] {
    switch (step.kind) {
        case "activate-ability":
            return "activate";
        case "pass":
            return "pass";
        default:
            return "choice";
    }
}

/** Does `step` answer what the game waits for right now? */
function stepApplies(
    state: GameState,
    expected: ExpectedInput,
    proposerId: string,
    step: ShortcutStep
): boolean {
    if (expected.playerId !== proposerId) return false;
    switch (step.kind) {
        case "activate-ability":
            return (
                expected.kind === "priority" &&
                !state.pendingCast &&
                !state.pendingActivation
            );
        case "resolution-choice":
            return (
                expected.kind === "choice" &&
                expected.choiceKind === step.choiceKind
            );
        case "submit-target":
            return (
                expected.kind === "target" &&
                raisedPendingTargetOwedBy(state, proposerId) !== undefined
            );
    }
}

/** CR 603.3d — the targets of a raised selection, each one checked against
 *  the set `legalActions` offers (ADR 0047, the set the gate admits), then
 *  committed by `applyRaisedTargetFinalization`, the authority the
 *  `selectTargets` mutation's finalize reaches. A divided selection
 *  (CR 601.2d) is not a shortcut step. */
function applyTargetStep(
    state: GameState,
    proposerId: string,
    step: Extract<ShortcutStep, { kind: "submit-target" }>
): void {
    const pt = raisedPendingTargetOwedBy(state, proposerId);
    if (!pt) throw new Error("No raised target selection is owed");
    if (pt.divideTotal !== undefined) {
        throw new Error("A divided target selection is not a shortcut step");
    }
    const sourceId = pt.cardInstanceId;
    const owned = () => {
        const live = raisedPendingTargetOwedBy(state, proposerId);
        return live !== undefined && live.cardInstanceId === sourceId
            ? live
            : undefined;
    };
    for (let i = 0; i < step.targets.length; i++) {
        const live = owned();
        if (!live) throw new Error("More targets than the selection takes");
        const want = step.targets[i];
        let match: (typeof live.selected)[number] | undefined;
        const actions = legalActions(state);
        for (let a = 0; a < actions.length; a++) {
            const legal = actions[a];
            if (
                legal.expect !== "target" ||
                legal.playerId !== proposerId ||
                legal.action.kind !== "select-target"
            ) {
                continue;
            }
            const t = legal.action.target;
            if (
                t.type === want.type &&
                t.id === want.id &&
                (want.playerId === undefined || t.playerId === want.playerId)
            ) {
                match = t;
                break;
            }
        }
        if (!match) throw new Error(`Illegal target ${want.id}`);
        live.selected.push(match);
        if (pendingTargetCountMaxReached(live.count, live.selected.length)) {
            applyRaisedTargetFinalization(state, live);
        } else {
            refreshRequiredTargetChoiceIds(state, live);
        }
    }
    // CR 601.2c — a variable-count selection ends on the explicit confirm.
    const open = owned();
    if (open) {
        if (open.selected.length < minTargetCount(open.count)) {
            throw new Error("Too few targets for the selection");
        }
        applyRaisedTargetFinalization(state, open);
    }
}

/** Apply one proposer step through the core its mutation runs. Throws when
 *  the step is not legal now. */
function applyStep(
    state: GameState,
    proposerId: string,
    step: ShortcutStep
): void {
    switch (step.kind) {
        case "activate-ability":
            activateAbilityOnState(state, {
                playerId: proposerId,
                cardInstanceId: step.cardInstanceId,
                abilityId: step.abilityId,
            });
            // CR 602.2b — a cost still to pay (or a target still to announce)
            // is further input the step does not carry.
            if (
                state.pendingActivation ||
                (state.pendingTarget &&
                    raisedPendingTargetOwedBy(state, proposerId) === undefined)
            ) {
                throw new Error(
                    "The activation needs input a shortcut step does not carry"
                );
            }
            return;
        case "resolution-choice": {
            const head = state.pendingChoices?.[0];
            if (!head || head.kind === "shortcut-response") {
                throw new Error("No resolution choice is owed");
            }
            applyPendingChoiceSubmit(state, {
                playerId: proposerId,
                stackItemId: head.stackItemId,
                step: head.step,
                choiceId: head.choiceId,
                cardInstanceIds: step.cardInstanceIds,
            });
            sweepUnlessResolutionSuspended(state);
            return;
        }
        case "submit-target":
            applyTargetStep(state, proposerId, step);
            return;
    }
}

/** Ceiling on actions inside one repetition: each step plus the passes that
 *  resolve what it put on the stack. A repetition past it is not a loop. */
function actionBudget(steps: readonly ShortcutStep[]): number {
    return 16 + steps.length * 16;
}

/** Replay ONE repetition of `steps` on `state`, in place (see the module
 *  comment for the implied passes). `stopAtResponderPriority` stops at the
 *  first point the other player would pass — the CR 732.2b deviation point. */
export function replayRepetition(
    state: GameState,
    proposerId: string,
    steps: readonly ShortcutStep[],
    stopAtResponderPriority = false
): RepetitionOutcome {
    const sequence: LoopStep<ShortcutMove>[] = [];
    let next = 0;
    const budget = actionBudget(steps);
    for (let n = 0; n < budget; n++) {
        if (state.gameOver) return { status: "game-over" };
        const expected = computeExpectedInput(state);
        if (!expected) return { status: "illegal", reason: "no input owed" };
        const step = steps[next];
        if (
            step !== undefined &&
            stepApplies(state, expected, proposerId, step)
        ) {
            try {
                applyStep(state, proposerId, step);
            } catch (err) {
                return {
                    status: "illegal",
                    reason: err instanceof Error ? err.message : String(err),
                };
            }
            sequence.push({
                actorId: proposerId,
                kind: stepLoopKind(step),
                move: step,
            });
            next++;
            continue;
        }
        if (
            expected.kind !== "priority" ||
            state.pendingCast ||
            state.pendingActivation
        ) {
            return {
                status: "illegal",
                reason: `the game waits for ${expected.kind} input the steps do not answer`,
            };
        }
        const holder = expected.playerId;
        if (state.stack.length === 0) {
            if (holder === proposerId) {
                return next === steps.length
                    ? { status: "complete", sequence }
                    : {
                          status: "illegal",
                          reason: "the proposer's next choice is not available",
                      };
            }
            // CR 500.2 — only a pass that hands priority back is implied.
            if (state.passCount !== 0) {
                return {
                    status: "illegal",
                    reason: "a pass here would end the step",
                };
            }
        }
        if (holder !== proposerId && stopAtResponderPriority) {
            return { status: "deviation-point" };
        }
        // A pass the engine refuses (CR 510.1 — combat damage still to be
        // assigned, an undeclared block, …) makes the repetition illegal,
        // as a refused step does: the caller asks whether the loop is
        // legal, and a refusal is the answer, not a crash (issue #13552).
        let passed: boolean;
        try {
            passed = passPriorityOnState(state, holder).changed;
        } catch (err) {
            return {
                status: "illegal",
                reason: err instanceof Error ? err.message : String(err),
            };
        }
        if (!passed) {
            return { status: "illegal", reason: "the pass changed nothing" };
        }
        sequence.push({
            actorId: holder,
            kind: "pass",
            move: { kind: "pass" },
        });
    }
    return { status: "illegal", reason: "the repetition does not end" };
}

/** Overwrite `target` with `source`'s contents, keeping its identity — the
 *  callers' `state` is the object the mutation persists. */
function adoptInPlace(target: GameState, source: GameState): void {
    const t = target as Record<string, unknown>;
    const keys = Object.keys(t);
    for (let i = 0; i < keys.length; i++) delete t[keys[i]];
    Object.assign(t, source);
}

/** CR 732.1b / 732.2a — certify `steps` as a loop from `state` (the proposer
 *  holding priority over an empty stack) and derive the repetition count.
 *  Throws when the steps are not legal from here or are not a loop. The
 *  certificate counts repetitions FURTHER from the probed one, so the
 *  proposal is that one plus the certificate's N, the cap bounding the total. */
export function certifyShortcut(
    state: GameState,
    proposerId: string,
    steps: readonly ShortcutStep[],
    meter: LoopProbeMeter = newLoopProbeMeter()
): LoopCertificate<ShortcutMove> & { total: number } {
    assertGameNotOver(state);
    assertExpectedInput(state, { playerId: proposerId, expect: "priority" });
    if (
        state.stack.length > 0 ||
        state.pendingCast ||
        state.pendingActivation
    ) {
        throw new ConvexError(
            "A shortcut is proposed with an empty stack and nothing being cast or activated"
        );
    }
    if (steps.length > MAX_SHORTCUT_STEPS) {
        throw new ConvexError(
            `A repetition carries at most ${MAX_SHORTCUT_STEPS} choices`
        );
    }
    if (steps.length === 0 || steps[0].kind !== "activate-ability") {
        throw new ConvexError("A loop opens on an activation");
    }
    const probe = cloneGameState(state);
    const outcome = replayRepetition(probe, proposerId, steps);
    if (outcome.status !== "complete") {
        throw new ConvexError(
            outcome.status === "illegal"
                ? `The proposed sequence cannot be taken: ${outcome.reason}`
                : "The proposed sequence ends the game — take it by hand"
        );
    }
    const anchor = cloneGameState(state);
    refreshExpectedInput(anchor);
    refreshExpectedInput(probe);
    const cert = detectLoop(
        {
            proposerId,
            anchor,
            current: probe,
            sequence: outcome.sequence,
            isLegalAgain: (s, step) => {
                if (step.move.kind === "pass") return false;
                const trial = cloneGameState(s);
                try {
                    applyStep(trial, proposerId, step.move);
                    return true;
                } catch {
                    return false;
                }
            },
            cap: DEFAULT_LOOP_REPEAT_CAP - 1,
        },
        meter
    );
    if (!cert) {
        throw new ConvexError(
            "The proposed sequence does not return the game to the same state with more of a resource: not a loop"
        );
    }
    return { ...cert, total: cert.repetitions + 1 };
}

/** The `shortcut-response` choice for `responderId` (CR 732.2b). */
function shortcutResponseChoice(
    responderId: string,
    proposal: ShortcutProposal
): PendingChoice {
    return {
        stackItemId: "",
        step: 0,
        choiceId: `${SHORTCUT_CHOICE_PREFIX}${proposal.proposerId}`,
        playerId: responderId,
        kind: "shortcut-response",
        count: 1,
        prompt: `Shortcut proposed: repeat the loop ${proposal.repetitions} times. Accept, or name the repetition where you will act differently.`,
        shortcut: proposal,
    };
}

/** The proposal `steps` make from `state` — certified, or a throw. */
function certifiedProposal(
    state: GameState,
    proposerId: string,
    steps: readonly ShortcutStep[]
): ShortcutProposal {
    const cert = certifyShortcut(state, proposerId, steps);
    return {
        proposerId,
        steps: steps.map((s) => structuredClone(s)),
        repetitions: cert.total,
        loopKind: cert.kind,
    };
}

/** CR 732.2a — the shortcut on offer to `proposerId`: the proposal `steps`
 *  (an iteration the proposer took by hand, as their client recorded it)
 *  would make from `state`, certified exactly as `proposeShortcutOnState`
 *  certifies it, or `undefined` when there is none — the proposer does not
 *  hold priority over an empty stack, the steps cannot be taken from here,
 *  or they are not a loop. A read: `state` is not touched, and nothing is
 *  queued. The engine's own faults still throw. */
export function shortcutOfferOnState(
    state: GameState,
    proposerId: string,
    steps: readonly ShortcutStep[]
): ShortcutProposal | undefined {
    // A finished game: `assertGameNotOver` refuses with a plain `Error`.
    if (state.gameOver) return undefined;
    try {
        return certifiedProposal(state, proposerId, steps);
    } catch (err) {
        // `certifyShortcut`'s refusals — not the proposer's priority, not
        // takeable from here, not a loop — are `ConvexError`s; anything else
        // is a fault, never "no offer".
        if (err instanceof ConvexError) return undefined;
        throw err;
    }
}

/** CR 732.2a — the player with priority proposes `steps`; the server derives
 *  the repetition count and queues ONE response choice for the other player.
 *  Returns the proposal. */
export function proposeShortcutOnState(
    state: GameState,
    proposerId: string,
    steps: readonly ShortcutStep[]
): ShortcutProposal {
    const proposal = certifiedProposal(state, proposerId, steps);
    const responderId = getOpponentId(state, proposerId);
    state.pendingChoices = [
        ...(state.pendingChoices ?? []),
        shortcutResponseChoice(responderId, proposal),
    ];
    refreshExpectedInput(state);
    return proposal;
}

/** CR 732.2b / 732.2c — the responder accepts (`deviateAt` absent: every
 *  repetition is taken) or names repetition `deviateAt` (1-based) as the place
 *  they will act differently: `deviateAt − 1` repetitions are taken, then
 *  repetition `deviateAt` up to the responder's first priority, which they
 *  hold. Mutates `state` in place. */
export function respondToShortcutOnState(
    state: GameState,
    responderId: string,
    deviateAt?: number
): ShortcutResolution {
    assertGameNotOver(state);
    assertExpectedInput(state, { playerId: responderId, expect: "choice" });
    const head = state.pendingChoices?.[0];
    const proposal = head?.shortcut;
    if (!head || head.kind !== "shortcut-response" || !proposal) {
        throw new ConvexError("No shortcut proposal awaits your answer");
    }
    if (
        deviateAt !== undefined &&
        (!Number.isInteger(deviateAt) ||
            deviateAt < 1 ||
            deviateAt > proposal.repetitions)
    ) {
        throw new ConvexError(
            `Name a repetition from 1 to ${proposal.repetitions}`
        );
    }
    const rest = state.pendingChoices!.slice(1);
    state.pendingChoices = rest.length > 0 ? rest : undefined;

    const whole =
        deviateAt === undefined ? proposal.repetitions : deviateAt - 1;
    const result: ShortcutResolution = {
        repetitions: 0,
        deviated: false,
    };
    for (let i = 0; i < whole; i++) {
        const trial = cloneGameState(state);
        const outcome = replayRepetition(
            trial,
            proposal.proposerId,
            proposal.steps
        );
        if (outcome.status === "complete" || outcome.status === "game-over") {
            adoptInPlace(state, trial);
            result.repetitions++;
            if (outcome.status === "game-over") {
                result.stoppedEarly = "game-over";
                break;
            }
            continue;
        }
        result.stoppedEarly = "illegal";
        break;
    }
    if (deviateAt !== undefined && result.stoppedEarly === undefined) {
        const trial = cloneGameState(state);
        const outcome = replayRepetition(
            trial,
            proposal.proposerId,
            proposal.steps,
            true
        );
        if (
            outcome.status === "deviation-point" ||
            outcome.status === "game-over"
        ) {
            adoptInPlace(state, trial);
            result.deviated = outcome.status === "deviation-point";
            if (outcome.status === "game-over") {
                result.stoppedEarly = "game-over";
            }
        } else if (outcome.status === "illegal") {
            result.stoppedEarly = "illegal";
        }
    }
    refreshExpectedInput(state);
    return result;
}
