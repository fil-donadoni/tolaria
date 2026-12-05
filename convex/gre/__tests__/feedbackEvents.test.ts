/**
 * Feedback Events (PRD #11621 § A, issue #11641): the engine declares, for the
 * action it just applied, the damage it dealt (CR 120.1) and the permanents
 * that left the battlefield (CR 603.6c) with their cause — through a real
 * resolution, never a hand-built event.
 */
import { describe, expect, it } from "vitest";
import { resolveTopOfStack } from "../state";
import { checkStateBasedActions } from "../sba";
import { applyPendingChoiceSubmit } from "../pendingChoiceSubmit";
import type { FeedbackEvent, GameState } from "../state";
import {
    FEEDBACK_EVENT_CAP,
    recordFeedbackEvents,
    sealFeedbackEvents,
} from "../feedbackEvents";
import { compactState, expandState } from "../serialize";
import { specFromState } from "../scenarioBuilder";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { getCardByName } from "../../cards";
import { projectPublicState } from "../../gameProjections";
import type { GameEvent } from "../../cards/types";

const BOLT = getCardByName("Lightning Bolt").id;
const BEARS = getCardByName("Grizzly Bears").id;
const TERROR = getCardByName("Terror").id;
const SWORDS = getCardByName("Swords to Plowshares").id;
const UNSUMMON = getCardByName("Unsummon").id;
const EDICT = getCardByName("Diabolic Edict").id;

function withBear(): GameState {
    return makeState({
        players: [
            makePlayer("p1"),
            makePlayer("p2", {
                battlefield: [
                    makeInstance(BEARS, {
                        id: "bear",
                        controllerId: "p2",
                        ownerId: "p2",
                    }),
                ],
            }),
        ],
    });
}

/** Resolves `cardId` cast by p1 at `targets`, runs the state-based actions
 *  the action ends on (CR 704.3), then seals the save. */
function castAndSeal(
    state: GameState,
    cardId: string,
    targets: { type: "player" | "permanent"; id: string }[]
): FeedbackEvent[] | undefined {
    pushSpell(state, cardId, "p1", targets);
    resolveTopOfStack(state);
    checkStateBasedActions(state);
    sealFeedbackEvents(state);
    return state.feedbackEvents;
}

describe("Feedback Events — damage (CR 120.1)", () => {
    it("Lightning Bolt to a player declares 3 damage from the spell to that player", () => {
        const state = makeState();
        pushSpell(state, BOLT, "p1", [{ type: "player", id: "p2" }]);
        const boltId = state.stack[0]!.id;
        resolveTopOfStack(state);
        sealFeedbackEvents(state);
        expect(state.feedbackEvents).toEqual([
            {
                kind: "damage",
                sourceId: boltId,
                target: { type: "player", id: "p2" },
                amount: 3,
                combat: false,
            },
        ]);
    });
});

describe("Feedback Events — leaving the battlefield (CR 603.6c)", () => {
    it("lethal damage (CR 704.5g): the damage, then the departure by lethal damage", () => {
        const events = castAndSeal(withBear(), BOLT, [
            { type: "permanent", id: "bear" },
        ]);
        expect(events?.map((e) => e.kind)).toEqual([
            "damage",
            "left-battlefield",
        ]);
        expect(events?.[1]).toEqual({
            kind: "left-battlefield",
            permanentId: "bear",
            ownerId: "p2",
            to: "graveyard",
            cause: "lethal-damage",
        });
    });

    it("a destroy effect (CR 701.8) reads destroyed", () => {
        const events = castAndSeal(withBear(), TERROR, [
            { type: "permanent", id: "bear" },
        ]);
        expect(events).toEqual([
            {
                kind: "left-battlefield",
                permanentId: "bear",
                ownerId: "p2",
                to: "graveyard",
                cause: "destroyed",
            },
        ]);
    });

    it("an exile effect (CR 406.2) reads exiled", () => {
        const events = castAndSeal(withBear(), SWORDS, [
            { type: "permanent", id: "bear" },
        ]);
        expect(events?.filter((e) => e.kind === "left-battlefield")).toEqual([
            {
                kind: "left-battlefield",
                permanentId: "bear",
                ownerId: "p2",
                to: "exile",
                cause: "exiled",
            },
        ]);
    });

    it("a return to hand reads bounced", () => {
        const events = castAndSeal(withBear(), UNSUMMON, [
            { type: "permanent", id: "bear" },
        ]);
        expect(events).toEqual([
            {
                kind: "left-battlefield",
                permanentId: "bear",
                ownerId: "p2",
                to: "hand",
                cause: "bounced",
            },
        ]);
    });

    it("a sacrifice (CR 701.21) reads sacrificed", () => {
        const state = withBear();
        pushSpell(state, EDICT, "p1", [{ type: "player", id: "p2" }]);
        resolveTopOfStack(state);
        const head = state.pendingChoices![0]!;
        expect(head.kind).toBe("sacrifice-permanents");
        applyPendingChoiceSubmit(state, {
            playerId: head.playerId,
            stackItemId: head.stackItemId,
            step: head.step,
            choiceId: head.choiceId,
            cardInstanceIds: ["bear"],
        });
        checkStateBasedActions(state);
        sealFeedbackEvents(state);
        expect(state.feedbackEvents).toEqual([
            {
                kind: "left-battlefield",
                permanentId: "bear",
                ownerId: "p2",
                to: "graveyard",
                cause: "sacrificed",
            },
        ]);
    });
});

describe("Feedback Events — lifetime", () => {
    it("each save declares only its own action: the loaded list is replaced, an empty draft writes nothing", () => {
        const state = makeState();
        castAndSeal(state, BOLT, [{ type: "player", id: "p2" }]);
        expect(state.feedbackEvents).toHaveLength(1);
        // The row round-trip: the sealed list persists, the draft never does.
        const loaded = expandState(compactState(state));
        expect(loaded.feedbackEvents).toEqual(state.feedbackEvents);
        expect(loaded.feedbackDraft).toBeUndefined();
        // The next save, after an action that declared nothing.
        sealFeedbackEvents(loaded);
        expect(loaded.feedbackEvents).toBeUndefined();
        expect("feedbackEvents" in compactState(loaded)).toBe(false);
    });

    it(`caps a save at ${FEEDBACK_EVENT_CAP} events, the overflow counted in a summary`, () => {
        const state = makeState();
        const hit = (n: number): GameEvent => ({
            type: "DAMAGE_DEALT",
            sourceInstanceId: `src-${n}`,
            sourceControllerId: "p1",
            target: { type: "player", id: "p2" },
            amount: 1,
            isCombat: false,
        });
        const batch = Array.from({ length: 70 }, (_, n) => hit(n));
        recordFeedbackEvents(state, batch.slice(0, 40));
        recordFeedbackEvents(state, batch.slice(40));
        sealFeedbackEvents(state);
        const events = state.feedbackEvents!;
        expect(events).toHaveLength(FEEDBACK_EVENT_CAP);
        expect(events[FEEDBACK_EVENT_CAP - 2]).toMatchObject({
            sourceId: `src-${FEEDBACK_EVENT_CAP - 2}`,
        });
        expect(events[FEEDBACK_EVENT_CAP - 1]).toEqual({
            kind: "summary",
            damage: 70 - (FEEDBACK_EVENT_CAP - 1),
            leftBattlefield: 0,
            other: 0,
        });
    });

    it("exactly the cap is listed in full", () => {
        const state = makeState();
        recordFeedbackEvents(
            state,
            Array.from({ length: FEEDBACK_EVENT_CAP }, (_, n) => ({
                type: "DAMAGE_DEALT" as const,
                sourceInstanceId: `src-${n}`,
                sourceControllerId: "p1",
                target: { type: "player" as const, id: "p2" },
                amount: 1,
                isCombat: false,
            }))
        );
        sealFeedbackEvents(state);
        expect(state.feedbackEvents!.every((e) => e.kind === "damage")).toBe(
            true
        );
    });
});

describe("Feedback Events — wire format (projectPublicState)", () => {
    it("every seat receives the save's list, rebuilt field by field, with no draft and no card identity", () => {
        // A face-down 2/2 (CR 708.2): its identity is hidden information, so
        // its departure must name only the id the board already shows.
        const state = makeState({
            players: [
                makePlayer("p1"),
                makePlayer("p2", {
                    battlefield: [
                        makeInstance(BEARS, {
                            id: "bear",
                            controllerId: "p2",
                            ownerId: "p2",
                            faceDown: true,
                        }),
                    ],
                }),
            ],
        });
        castAndSeal(state, TERROR, [{ type: "permanent", id: "bear" }]);
        // A draft left by a later, unsaved action never crosses the wire.
        recordFeedbackEvents(state, [
            {
                type: "DAMAGE_DEALT",
                sourceInstanceId: "x",
                sourceControllerId: "p1",
                target: { type: "player", id: "p2" },
                amount: 1,
                isCombat: false,
            },
        ]);
        for (const viewer of ["p1", "p2"]) {
            const wire = projectPublicState(state, 7, viewer);
            expect(wire.feedbackEvents).toEqual([
                {
                    kind: "left-battlefield",
                    permanentId: "bear",
                    ownerId: "p2",
                    to: "graveyard",
                    cause: "destroyed",
                },
            ]);
            expect(wire.feedbackEvents).not.toBe(state.feedbackEvents);
            expect(wire.feedbackDraft).toBeUndefined();
            expect(JSON.stringify(wire.feedbackEvents)).not.toContain(BEARS);
        }
    });

    it("a save that declared nothing ships no field", () => {
        const state = makeState();
        sealFeedbackEvents(state);
        expect(projectPublicState(state, 1, "p1").feedbackEvents).toBe(
            undefined
        );
    });
});

describe("Feedback Events — display-only for the scenario lowering", () => {
    it("a saved list and an unsaved draft are not reported as dropped game state", () => {
        const state = makeState();
        castAndSeal(state, BOLT, [{ type: "player", id: "p2" }]);
        recordFeedbackEvents(state, [
            {
                type: "DAMAGE_DEALT",
                sourceInstanceId: "x",
                sourceControllerId: "p1",
                target: { type: "player", id: "p2" },
                amount: 1,
                isCombat: false,
            },
        ]);
        expect(state.feedbackEvents).toBeDefined();
        expect(state.feedbackDraft).toBeDefined();
        const { dropped } = specFromState(state, { mySeatId: "p1" });
        expect(dropped.filter((d) => d.includes("feedback"))).toEqual([]);
    });
});
