/**
 * Feedback Events (PRD #11621 § A, issue #11642): counters (CR 122.1), tokens
 * (CR 111.1), draws (CR 121.1), countered spells (CR 701.6a), prevented damage
 * (CR 615.1) and regeneration (CR 701.19a) are declared by the engine through
 * the real action that performs them, and cross the wire without a card's
 * identity.
 */
import { describe, expect, it } from "vitest";
import {
    addCounterToCard,
    createTokenPermanents,
    flushPendingEvents,
    destroyWithReplacements,
    resolveTopOfStack,
} from "../state";
import type { FeedbackEvent, GameState } from "../state";
import { FEEDBACK_EVENT_CAP, sealFeedbackEvents } from "../feedbackEvents";
import { TREASURE_TOKEN } from "../../cards/sharedTokens";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { getCardByName } from "../../cards";
import { projectPublicState } from "../../gameProjections";

const BOLT = getCardByName("Lightning Bolt").id;
const BEARS = getCardByName("Grizzly Bears").id;
const RECALL = getCardByName("Ancestral Recall").id;
const COUNTERSPELL = getCardByName("Counterspell").id;
const SALVE = getCardByName("Healing Salve").id;

function sealed(state: GameState): FeedbackEvent[] | undefined {
    flushPendingEvents(state);
    sealFeedbackEvents(state);
    return state.feedbackEvents;
}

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

describe("Feedback Events — counters (CR 122.1)", () => {
    it("a counter put on declares the kind, the delta and the new total", () => {
        const state = withBear();
        const bear = state.players[1].battlefield[0]!;
        addCounterToCard(state, bear, "+1/+1", 2, "p2");
        expect(sealed(state)).toEqual([
            {
                kind: "counter",
                permanentId: "bear",
                counterType: "+1/+1",
                delta: 2,
                total: 2,
            },
        ]);
    });
});

describe("Feedback Events — tokens (CR 111.1)", () => {
    it("creating a token declares it by its permanent id", () => {
        const state = makeState();
        const [id] = createTokenPermanents(state, TREASURE_TOKEN, "p1", 1);
        expect(
            sealed(state)?.filter((e) => e.kind === "token-created")
        ).toEqual([{ kind: "token-created", permanentId: id }]);
    });
});

describe("Feedback Events — draw (CR 121.1)", () => {
    it("Ancestral Recall declares the player and the count, never a card", () => {
        const state = makeState({
            players: [
                makePlayer("p1"),
                makePlayer("p2", {
                    library: [
                        makeInstance(BEARS, { id: "l1", ownerId: "p2" }),
                        makeInstance(BEARS, { id: "l2", ownerId: "p2" }),
                        makeInstance(BEARS, { id: "l3", ownerId: "p2" }),
                    ],
                }),
            ],
        });
        pushSpell(state, RECALL, "p1", [{ type: "player", id: "p2" }]);
        resolveTopOfStack(state);
        sealFeedbackEvents(state);
        // one CARD_DRAWN per card (CR 121.2): three draws, one card each
        expect(state.feedbackEvents).toEqual([
            { kind: "draw", playerId: "p2", count: 1 },
            { kind: "draw", playerId: "p2", count: 1 },
            { kind: "draw", playerId: "p2", count: 1 },
        ]);
        // The opponent's draw projection (projectPublicState) names no card.
        const wire = projectPublicState(state, 3, "p1");
        expect(wire.feedbackEvents).toEqual(state.feedbackEvents);
        expect(JSON.stringify(wire.feedbackEvents)).not.toContain("l1");
        expect(JSON.stringify(wire.feedbackEvents)).not.toContain(BEARS);
    });
});

describe("Feedback Events — spell countered (CR 701.6a)", () => {
    it("Counterspell declares the countered spell and its owner", () => {
        const state = makeState();
        const victim = pushSpell(state, BOLT, "p2", [
            { type: "player", id: "p1" },
        ]);
        pushSpell(state, COUNTERSPELL, "p1", [
            { type: "spell", id: victim.id },
        ]);
        resolveTopOfStack(state);
        sealFeedbackEvents(state);
        expect(state.feedbackEvents).toEqual([
            { kind: "spell-countered", spellId: victim.id, ownerId: "p2" },
        ]);
    });
});

describe("Feedback Events — damage prevented (CR 615.1)", () => {
    it("a shield eating a Lightning Bolt declares the prevented amount", () => {
        const state = makeState();
        const salve = pushSpell(state, SALVE, "p1", [
            { type: "player", id: "p2" },
        ]);
        salve.chosenModeIds = ["prevent"];
        resolveTopOfStack(state);
        sealFeedbackEvents(state);
        pushSpell(state, BOLT, "p1", [{ type: "player", id: "p2" }]);
        resolveTopOfStack(state);
        sealFeedbackEvents(state);
        expect(state.feedbackEvents).toEqual([
            {
                kind: "damage-prevented",
                target: { type: "player", id: "p2" },
                amount: 3,
            },
        ]);
    });
});

describe("Feedback Events — regeneration (CR 701.19a)", () => {
    it("a shield saving a destroyed permanent declares regenerated", () => {
        const state = withBear();
        state.players[1].battlefield[0]!.regenerationShields = 1;
        expect(destroyWithReplacements(state, "bear")).toBe(false);
        expect(sealed(state)).toEqual([
            { kind: "regenerated", permanentId: "bear" },
        ]);
    });
});

describe("Feedback Events — the cap counts the new kinds", () => {
    it("past the cap, other kinds fold into the summary's `other`", () => {
        const state = withBear();
        const bear = state.players[1].battlefield[0]!;
        for (let i = 0; i < FEEDBACK_EVENT_CAP + 5; i++) {
            addCounterToCard(state, bear, "charge", 1, "p2");
        }
        const events = sealed(state)!;
        expect(events).toHaveLength(FEEDBACK_EVENT_CAP);
        expect(events[FEEDBACK_EVENT_CAP - 1]).toEqual({
            kind: "summary",
            damage: 0,
            leftBattlefield: 0,
            other: 6,
        });
    });
});
