// The shortcut (CR 733.2a–c) on a real Twin/Exarch board: the server derives
// N from the loop certificate, the other player gets ONE response choice, and
// every repetition runs through the real stack.
import { describe, expect, it } from "vitest";
import { getCardByName, getDefinition } from "../../cards";
import { withTemporaryDefinition } from "../../cards/registry";
import type { CardDefinition } from "../../cards/types";
import { DEFAULT_LOOP_REPEAT_CAP } from "../loopCertificate";
import { projectPublicState } from "../../gameProjections";
import {
    proposeShortcutOnState,
    replayRepetition,
    respondToShortcutOnState,
    shortcutOfferOnState,
} from "../shortcut";
import { refreshExpectedInput } from "../expectedInput";
import { forceAdvanceOwedInput } from "../forceAdvance";
import { legalActions } from "../legalActions";
import type { GameState } from "../state";
import {
    onBattlefield,
    tokenCount,
    twinBoard,
    TWIN_ABILITY,
    twinSteps,
} from "./shortcutBoard.fixture";

const ME = "p1";
const OPP = "p2";

function proposed(): { state: GameState; hostId: string } {
    const state = twinBoard();
    const hostId = onBattlefield(state, "Deceiver Exarch").id;
    proposeShortcutOnState(state, ME, twinSteps(hostId));
    return { state, hostId };
}

describe("shortcut proposal (CR 733.2a)", () => {
    it("certifies the Twin loop and derives N server-side: the declared cap, counting the probed repetition", () => {
        const { state } = proposed();
        const head = state.pendingChoices![0];
        expect(head.kind).toBe("shortcut-response");
        expect(head.shortcut!.repetitions).toBe(DEFAULT_LOOP_REPEAT_CAP);
        expect(head.shortcut!.loopKind).toBe("advantage");
        // The proposal changes nothing on the board: it is a proposal.
        expect(tokenCount(state, ME)).toBe(0);
        expect(state.stack).toHaveLength(0);
    });

    it("CR 733.2b — the other player receives exactly ONE prompt, whatever N", () => {
        const { state } = proposed();
        expect(state.pendingChoices).toHaveLength(1);
        expect(state.pendingChoices![0].playerId).toBe(OPP);
        expect(state.expectedInput).toMatchObject({
            kind: "choice",
            playerId: OPP,
            choiceKind: "shortcut-response",
        });
        // Accept + one deviation point per repetition, nothing for the proposer.
        const offered = legalActions(state);
        expect(offered.every((a) => a.playerId === OPP)).toBe(true);
        expect(offered).toHaveLength(DEFAULT_LOOP_REPEAT_CAP + 1);
    });

    it("the proposal reaches the other player's client intact through projectPublicState", () => {
        const { state, hostId } = proposed();
        const view = projectPublicState(state, 1, OPP);
        expect(view.pendingChoices?.[0]?.shortcut).toEqual({
            proposerId: ME,
            steps: twinSteps(hostId),
            repetitions: DEFAULT_LOOP_REPEAT_CAP,
            loopKind: "advantage",
        });
    });

    it("a repeatable activation that gains nothing is not a loop: the proposal is refused", () => {
        const state = twinBoard("Grizzly Bears");
        const hostId = onBattlefield(state, "Grizzly Bears").id;
        expect(() =>
            proposeShortcutOnState(state, ME, [twinSteps(hostId)[0]])
        ).toThrow(/cannot be taken|not a loop/);
        expect(state.pendingChoices ?? []).toHaveLength(0);
    });

    it("steps the game cannot take from here are refused before any prompt", () => {
        const state = twinBoard();
        const hostId = onBattlefield(state, "Deceiver Exarch").id;
        const steps = twinSteps(hostId);
        steps[2] = {
            kind: "submit-target",
            targets: [{ type: "permanent", id: "no-such-permanent" }],
        };
        expect(() => proposeShortcutOnState(state, ME, steps)).toThrow(
            /cannot be taken/
        );
        expect(state.pendingChoices ?? []).toHaveLength(0);
    });
});

describe("shortcut response (CR 733.2b / 733.2c)", () => {
    it("accept takes every repetition through the stack and hands priority back to the proposer", () => {
        const { state, hostId } = proposed();
        const result = respondToShortcutOnState(state, OPP);
        expect(result).toEqual({ repetitions: 20, deviated: false });
        expect(tokenCount(state, ME)).toBe(DEFAULT_LOOP_REPEAT_CAP);
        expect(state.stack).toHaveLength(0);
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(state.expectedInput).toEqual({
            kind: "priority",
            playerId: ME,
        });
        expect(onBattlefield(state, "Deceiver Exarch").id).toBe(hostId);
        expect(onBattlefield(state, "Deceiver Exarch").isTapped).toBe(false);
    });

    it("a deviation at k takes exactly k − 1 repetitions and hands the responder priority at that point", () => {
        const { state } = proposed();
        const result = respondToShortcutOnState(state, OPP, 4);
        expect(result).toEqual({ repetitions: 3, deviated: true });
        expect(tokenCount(state, ME)).toBe(3);
        // Repetition 4's activation is on the stack; the responder holds
        // priority over it — the place they named.
        expect(state.stack).toHaveLength(1);
        expect(state.expectedInput).toEqual({
            kind: "priority",
            playerId: OPP,
        });
    });

    it("a repetition that turns illegal part-way is rolled back, never forced: the shortcut stops and returns priority", () => {
        const { state, hostId } = proposed();
        // The trigger's target is an opponent's permanent from repetition 1
        // on: the activation and the mode are legal, the target is not.
        const proposal = state.pendingChoices![0].shortcut!;
        proposal.steps[2] = {
            kind: "submit-target",
            targets: [
                {
                    type: "permanent",
                    id: onBattlefield(state, "Grizzly Bears").id,
                },
            ],
        };
        const result = respondToShortcutOnState(state, OPP);
        expect(result).toEqual({
            repetitions: 0,
            deviated: false,
            stoppedEarly: "illegal",
        });
        expect(tokenCount(state, ME)).toBe(0);
        expect(state.stack).toHaveLength(0);
        expect(onBattlefield(state, "Deceiver Exarch").id).toBe(hostId);
        expect(onBattlefield(state, "Deceiver Exarch").isTapped).toBe(false);
        expect(state.expectedInput).toEqual({
            kind: "priority",
            playerId: ME,
        });
    });

    it("a repetition that turns illegal after some were taken stops the shortcut there (CR 602.5)", () => {
        const { state } = proposed();
        // Accepted, then the copy ability is capped at three a turn: the
        // fourth activation is prohibited, so three repetitions are taken.
        const twin = getDefinition(getCardByName("Splinter Twin").id);
        const capped: CardDefinition = {
            ...twin,
            grantTemplates: (twin.grantTemplates ?? []).map((t) =>
                t.id === TWIN_ABILITY ? { ...t, maxActivationsPerTurn: 3 } : t
            ),
        };
        const result = withTemporaryDefinition(capped, () =>
            respondToShortcutOnState(state, OPP)
        );
        expect(result).toEqual({
            repetitions: 3,
            deviated: false,
            stoppedEarly: "illegal",
        });
        expect(tokenCount(state, ME)).toBe(3);
        expect(state.stack).toHaveLength(0);
        expect(state.expectedInput).toEqual({
            kind: "priority",
            playerId: ME,
        });
    });

    it("the server deadline answers a Bot-owed proposal by accepting it (ADR 0178)", () => {
        const { state } = proposed();
        const result = forceAdvanceOwedInput(state, OPP);
        expect(result.outcome).toBe("advanced");
        expect(result.steps[0]).toMatchObject({
            kind: "choice",
            action: "shortcut:accept",
            legal: true,
        });
        expect(tokenCount(result.state, ME)).toBe(DEFAULT_LOOP_REPEAT_CAP);
        expect(result.state.expectedInput).toEqual({
            kind: "priority",
            playerId: ME,
        });
    });

    it("a deviation point outside 1..N is refused and the proposal stays open", () => {
        const { state } = proposed();
        expect(() => respondToShortcutOnState(state, OPP, 0)).toThrow();
        expect(() =>
            respondToShortcutOnState(state, OPP, DEFAULT_LOOP_REPEAT_CAP + 1)
        ).toThrow();
        expect(() => respondToShortcutOnState(state, ME)).toThrow();
        expect(state.pendingChoices).toHaveLength(1);
    });
});

/** The Twin board after the proposer took ONE repetition by hand, through
 *  the auth-free cores the board's mutations run (`replayRepetition`). */
function afterOneByHand(
    host = "Deceiver Exarch",
    stepCount = 3
): {
    state: GameState;
    hostId: string;
} {
    const state = twinBoard(host);
    const hostId = onBattlefield(state, host).id;
    const done = replayRepetition(
        state,
        ME,
        twinSteps(hostId).slice(0, stepCount)
    );
    expect(done.status).toBe("complete");
    refreshExpectedInput(state);
    return { state, hostId };
}

describe("shortcut offer to the proposer (CR 733.2a)", () => {
    it("a certified by-hand iteration is on offer: its steps, N and loop kind, the board untouched", () => {
        const { state, hostId } = afterOneByHand();
        expect(tokenCount(state, ME)).toBe(1);
        const before = structuredClone(state);

        const offer = shortcutOfferOnState(state, ME, twinSteps(hostId));

        expect(offer).toEqual({
            proposerId: ME,
            steps: twinSteps(hostId),
            repetitions: DEFAULT_LOOP_REPEAT_CAP,
            loopKind: "advantage",
        });
        // An offer is not a proposal: nothing is queued, nothing moves.
        expect(state).toEqual(before);
    });

    it("the offer is the proposal proposeShortcut queues from the same position", () => {
        const { state, hostId } = afterOneByHand();
        const offer = shortcutOfferOnState(state, ME, twinSteps(hostId));
        const proposal = proposeShortcutOnState(state, ME, twinSteps(hostId));
        expect(offer).toEqual(proposal);
    });

    it("an uncertified iteration yields no offer: a repeatable activation that gains nothing", () => {
        const { state, hostId } = afterOneByHand("Grizzly Bears", 1);
        expect(tokenCount(state, ME)).toBe(1);
        expect(
            shortcutOfferOnState(state, ME, [twinSteps(hostId)[0]])
        ).toBeUndefined();
        expect(shortcutOfferOnState(state, ME, twinSteps(hostId))).toBe(
            undefined
        );
    });

    it("steps the game cannot take from here yield no offer", () => {
        const { state, hostId } = afterOneByHand();
        expect(shortcutOfferOnState(state, ME, [])).toBeUndefined();
        expect(
            shortcutOfferOnState(state, ME, twinSteps(hostId).slice(1))
        ).toBeUndefined();
    });

    it("only the player holding priority over an empty stack has an offer: the other seat, or a game moved on, has none", () => {
        const { state, hostId } = afterOneByHand();
        expect(shortcutOfferOnState(state, OPP, twinSteps(hostId))).toBe(
            undefined
        );

        // The proposer starts the next repetition by hand: the stack is no
        // longer empty, so the offer is gone.
        const moved = structuredClone(state);
        const started = replayRepetition(moved, ME, twinSteps(hostId), true);
        expect(started.status).toBe("deviation-point");
        refreshExpectedInput(moved);
        expect(moved.stack.length).toBeGreaterThan(0);
        expect(shortcutOfferOnState(moved, ME, twinSteps(hostId))).toBe(
            undefined
        );

        const over = structuredClone(state);
        over.gameOver = { winnerId: ME, loserId: OPP, reason: "concede" };
        expect(shortcutOfferOnState(over, ME, twinSteps(hostId))).toBe(
            undefined
        );
    });
});

describe("a repetition the engine refuses to pass through (issue #13552)", () => {
    it("CR 510.1 — an implied pass while combat damage is still to be assigned makes the repetition illegal, never a throw", () => {
        // The Twin loop taken inside an open combat-damage assignment: the
        // activation is legal at instant speed, but the pass that would
        // resolve it is not (`passPriorityOnState` refuses it). Bot-against-
        // Bot games crashed their search here: the loop discovery replayed a
        // repetition and the refusal escaped as a throw.
        const state = twinBoard();
        const hostId = onBattlefield(state, "Deceiver Exarch").id;
        state.phase = "COMBAT_DAMAGE";
        state.combat = {
            attackerIds: [],
            confirmed: true,
            blockerAssignments: {},
            blockersConfirmed: true,
            damageConfirmed: false,
        };
        refreshExpectedInput(state);

        const outcome = replayRepetition(state, ME, twinSteps(hostId));

        expect(outcome).toEqual({
            status: "illegal",
            reason: "Must assign combat damage before passing priority",
        });
    });
});
