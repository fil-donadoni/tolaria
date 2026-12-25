// "Whenever this creature or another creature you control with toughness
// greater than its power enters, look at the top card of your library. If it's
// a land card, you may put it onto the battlefield tapped. Otherwise, put it
// into your hand." — the script the compiler emits, resolved for real
// (CR 701.20e, CR 608.2c), and the head's comparison (CR 208.1), issue #14042.

import { describe, expect, it } from "vitest";
import { getCardByName, registerTokenDefinition } from "../../cards";
import type { CardDefinition, EffectOp } from "../../cards/types";
import { projectPublicState } from "../../gameProjections";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { applyPendingChoiceSubmit } from "../pendingChoiceSubmit";
import { getPlayer, resolveTopOfStack, type GameState } from "../state";

const FOREST = getCardByName("Forest").id;
const BEARS = getCardByName("Grizzly Bears").id;

const OFFER: EffectOp[] = [
    {
        op: "libraryLook",
        action: "look",
        player: "controller",
        count: 1,
        bind: "$window1",
    },
    {
        op: "choice",
        kind: "choose-library-card",
        player: "controller",
        zone: "library",
        candidates: [{ ref: "$window1" }],
        filter: { type: "Land" },
        count: { min: 0, max: 1 },
        prompt: "You may put the land card onto the battlefield tapped.",
        bind: "$put2",
    },
    {
        op: "moveZone",
        cards: { ref: "$put2" },
        player: "controller",
        from: "library",
        to: "battlefield",
        tapped: true,
    },
];
const TO_HAND: EffectOp = {
    op: "moveZone",
    cards: { ref: "$window1" },
    player: "controller",
    from: "library",
    to: "hand",
};

const spell = (id: string, effects: EffectOp[]) => {
    registerTokenDefinition({
        id,
        name: id,
        rarity: "common",
        manaCost: { G: 1 },
        types: ["Sorcery"],
        effects,
    } as CardDefinition);
    return id;
};
const WITH_FALLBACK = spell("test-14042-offer-hand", [...OFFER, TO_HAND]);
const NO_FALLBACK = spell("test-14042-offer", OFFER);

const TURTLE = "test-14042-turtle";
registerTokenDefinition({
    id: TURTLE,
    name: "Test Turtle",
    rarity: "common",
    manaCost: { G: 1 },
    types: ["Creature"],
    subtypes: ["Turtle"],
    // Power over toughness: only the "this creature" half lets it in.
    power: 4,
    toughness: 1,
    triggerDescriptors: [
        {
            id: "turtle-watch",
            oracleText: "Whenever this creature or another creature…",
            head: {
                kind: "entered",
                scope: "yours",
                filter: {
                    types: ["Creature"],
                    toughnessGreaterThanPower: true,
                },
                orSelf: true,
            },
            effects: [...OFFER, TO_HAND],
        },
    ],
} as CardDefinition);

function creature(id: string, power: number, toughness: number): string {
    registerTokenDefinition({
        id,
        name: id,
        rarity: "common",
        manaCost: { G: 1 },
        types: ["Creature"],
        power,
        toughness,
    } as CardDefinition);
    return id;
}

const library = (top: string) =>
    [top, BEARS].map((cardId, i) =>
        makeInstance(cardId, {
            id: `lib${i}`,
            controllerId: "p1",
            ownerId: "p1",
            zone: "library",
        })
    );

function resolve(defId: string, top: string, state = makeState()): GameState {
    getPlayer(state, "p1").library = library(top);
    pushSpell(state, defId, "p1");
    resolveTopOfStack(state);
    return state;
}

function answer(state: GameState, ids: string[]): void {
    const head = state.pendingChoices![0]!;
    applyPendingChoiceSubmit(state, {
        playerId: head.playerId,
        stackItemId: head.stackItemId,
        step: head.step,
        choiceId: head.choiceId,
        cardInstanceIds: ids,
    });
}

const zones = (state: GameState) => {
    const p1 = getPlayer(state, "p1");
    const ids = (cards: { id: string }[]) =>
        cards.map((c) => c.id).filter((id) => id.startsWith("lib"));
    return {
        library: ids(p1.library),
        hand: ids(p1.hand),
        battlefield: ids(p1.battlefield),
    };
};

describe("the offer of a looked-at top card (CR 701.20e)", () => {
    it("a land taken enters tapped, and the fallback has nothing left to move", () => {
        const state = resolve(WITH_FALLBACK, FOREST);
        expect(state.pendingChoices).toHaveLength(1);
        // The look is the controller's alone.
        const known = (viewer: string) =>
            JSON.stringify(projectPublicState(state, 1, viewer)).includes(
                FOREST
            );
        expect([known("p1"), known("p2")]).toEqual([true, false]);
        answer(state, ["lib0"]);
        expect(zones(state)).toEqual({
            library: ["lib1"],
            hand: [],
            battlefield: ["lib0"],
        });
        expect(getPlayer(state, "p1").battlefield[0]?.isTapped).toBe(true);
    });

    it.each([
        [WITH_FALLBACK, { library: ["lib1"], hand: ["lib0"] }],
        [NO_FALLBACK, { library: ["lib0", "lib1"], hand: [] }],
    ])("a land declined goes where %s says", (defId, expected) => {
        const state = resolve(defId, FOREST);
        answer(state, []);
        expect(zones(state)).toEqual({ ...expected, battlefield: [] });
    });

    it.each([
        [WITH_FALLBACK, { library: ["lib1"], hand: ["lib0"] }],
        [NO_FALLBACK, { library: ["lib0", "lib1"], hand: [] }],
    ])("a nonland is never offered: %s", (defId, expected) => {
        const state = resolve(defId, BEARS);
        // A prompt with nothing to pick is answered with nothing.
        if ((state.pendingChoices ?? []).length > 0) {
            expect(() => answer(state, ["lib0"])).toThrow();
            answer(state, []);
        }
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(zones(state)).toEqual({ ...expected, battlefield: [] });
    });

    it("an empty library finishes the resolution with no prompt", () => {
        const state = makeState();
        getPlayer(state, "p1").library = [];
        pushSpell(state, WITH_FALLBACK, "p1");
        resolveTopOfStack(state);
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(state.stack).toHaveLength(0);
    });
});

describe("'with toughness greater than its power enters' (CR 208.1, CR 201.5)", () => {
    const enters = (defId: string, others: string[] = [TURTLE]) => {
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: others.map((id, i) =>
                        makeInstance(id, { id: `on${i}` })
                    ),
                }),
                makePlayer("p2"),
            ],
        });
        pushSpell(state, defId, "p1");
        resolveTopOfStack(state);
        return state.stack.filter(
            (i) => i.triggeredAbilityId === "turtle-watch"
        ).length;
    };

    it("compares the entering creature's own power and toughness, strictly", () => {
        expect(enters(creature("test-14042-1-2", 1, 2))).toBe(1);
        expect(enters(creature("test-14042-2-2", 2, 2))).toBe(0);
        expect(enters(creature("test-14042-3-2", 3, 2))).toBe(0);
    });

    it("its own entry needs no comparison", () => {
        expect(enters(TURTLE, [])).toBe(1);
    });
});
