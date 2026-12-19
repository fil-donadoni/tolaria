// Paradigm (CR 702.192).
//
// CR 702.192a — "Paradigm represents two spell abilities, one of which creates
// a delayed triggered ability. Paradigm means 'If this is the first time a spell
// you control with this spell's name has resolved this game, at the beginning of
// each of your precombat main phases for the rest of the game, create a copy of
// this object in exile. You may cast the copy without paying its mana cost' and
// 'Exile this spell.'"
//
// Driven through the production path: `resolveTopOfStack` → `advancePhase` →
// `fireDelayedTriggers` → `resolveTopOfStack` → the cast offer's submit seam.

import { describe, expect, it } from "vitest";
import { getCardByName, registerTokenDefinition } from "../../cards";
import { withTemporaryDefinition } from "../../cards/registry";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { projectPublicState } from "../../gameProjections";
import { PARADIGM_TRIGGER_TEXT } from "../paradigm";
import { applyPendingChoiceSubmit } from "../pendingChoiceSubmit";
import { advancePhase } from "../phases";
import { checkStateBasedActions } from "../sba";
import { buildStateFromScenario, specFromState } from "../scenarioBuilder";
import { compactState, expandState } from "../serialize";
import {
    getPlayer,
    resolveTopOfStack,
    type CardInstanceState,
    type GameState,
    type StackItem,
} from "../state";

const GAIN = "test:paradigm-gain";
registerTokenDefinition({
    id: GAIN,
    rarity: "rare",
    name: "Test Paradigm Gain",
    manaCost: { X: 5, W: 2 },
    types: ["Sorcery"],
    subtypes: ["Lesson"],
    staticAbilities: ["paradigm"],
    effects: [{ op: "gainLife", amount: 2, player: "controller" }],
});
const SHOCK = "test:paradigm-shock";
registerTokenDefinition({
    id: SHOCK,
    rarity: "rare",
    name: "Test Paradigm Shock",
    manaCost: { X: 5, R: 2 },
    types: ["Sorcery"],
    staticAbilities: ["paradigm"],
    targetRequirement: { type: "any", count: 1 },
    effects: [{ op: "dealDamage", amount: 2, to: { target: 0 } }],
});
const FILLER = "test:paradigm-filler";
registerTokenDefinition({
    id: FILLER,
    rarity: "common",
    name: "Test Paradigm Filler",
    manaCost: { U: 1 },
    types: ["Sorcery"],
    effects: [{ op: "draw", player: "controller", count: 1 }],
});

function library(ownerId: string): CardInstanceState[] {
    return Array.from({ length: 20 }, (_, i) =>
        makeInstance(FILLER, {
            id: `${ownerId}-lib-${i}`,
            ownerId,
            controllerId: ownerId,
            zone: "library",
        })
    );
}

function board(): GameState {
    return makeState({
        players: [
            makePlayer("p1", { library: library("p1") }),
            makePlayer("p2", { library: library("p2") }),
        ],
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        phase: "PRECOMBAT_MAIN",
    });
}

const life = (state: GameState, playerId: string) =>
    getPlayer(state, playerId).life;
const exileIds = (state: GameState, playerId: string) =>
    getPlayer(state, playerId).exile.map((c) => c.id);
const graveyardIds = (state: GameState, playerId: string) =>
    getPlayer(state, playerId).graveyard.map((c) => c.id);
const paradigmTriggers = (state: GameState) =>
    state.stack.filter((s) => s.delayedTriggerId === "paradigm");
const top = (state: GameState): StackItem =>
    state.stack[state.stack.length - 1];

/** Answers the head choice through the seam `submitResolutionChoice` drives. */
function answer(state: GameState, ids: string[]): void {
    const head = state.pendingChoices![0];
    applyPendingChoiceSubmit(state, {
        playerId: head.playerId,
        stackItemId: head.stackItemId,
        step: head.step,
        choiceId: head.choiceId,
        cardInstanceIds: ids,
    });
}

/** Steps the turn structure until `phase` of `playerId`'s turn, emptying the
 *  stack at every other stop. */
function advanceTo(
    state: GameState,
    playerId: string,
    phase: "PRECOMBAT_MAIN" | "POSTCOMBAT_MAIN"
): void {
    for (let i = 0; i < 60; i++) {
        advancePhase(state);
        if (state.phase === phase && state.activePlayerId === playerId) return;
        state.stack = [];
    }
    throw new Error(`never reached ${playerId}'s ${phase}`);
}

/** p1 casts and resolves the paradigm spell `cardId`. */
function resolveParadigm(
    state: GameState,
    cardId = GAIN,
    controllerId = "p1"
): StackItem {
    const item = pushSpell(state, cardId, controllerId);
    resolveTopOfStack(state);
    return item;
}

describe("Exile this spell (CR 702.192a)", () => {
    it("a resolved paradigm spell goes to exile, not the graveyard", () => {
        const state = board();
        const item = resolveParadigm(state);
        expect(life(state, "p1")).toBe(22);
        expect(exileIds(state, "p1")).toEqual([item.id]);
        expect(graveyardIds(state, "p1")).toEqual([]);
    });

    it("a second resolution of the name is exiled too", () => {
        const state = board();
        resolveParadigm(state);
        const second = resolveParadigm(state);
        expect(exileIds(state, "p1")).toContain(second.id);
        expect(graveyardIds(state, "p1")).toEqual([]);
    });

    it("a spell without paradigm still goes to the graveyard", () => {
        const state = board();
        const item = pushSpell(state, FILLER, "p1");
        resolveTopOfStack(state);
        expect(graveyardIds(state, "p1")).toEqual([item.id]);
        expect(state.delayedTriggers).toBeUndefined();
    });
});

describe("The first resolution of the name (CR 702.192a)", () => {
    it("creates one delayed trigger, controlled by the spell's controller (CR 603.7d)", () => {
        const state = board();
        resolveParadigm(state);
        expect(state.delayedTriggers).toHaveLength(1);
        const [trigger] = state.delayedTriggers!;
        expect(trigger.triggerId).toBe("paradigm");
        expect(trigger.controller).toBe("p1");
        expect(trigger.targetPlayerId).toBe("p1");
        expect(trigger.timing).toBe("each-own-precombat-main");
    });

    it("a later resolution of the same name creates none", () => {
        const state = board();
        resolveParadigm(state);
        resolveParadigm(state);
        expect(state.delayedTriggers).toHaveLength(1);
    });

    it("another name resolving creates its own", () => {
        const state = board();
        resolveParadigm(state);
        pushSpell(state, SHOCK, "p1", [{ type: "player", id: "p2" }]);
        resolveTopOfStack(state);
        expect(state.delayedTriggers).toHaveLength(2);
    });

    it("is counted per controller: the opponent's first resolution is theirs", () => {
        const state = board();
        resolveParadigm(state, GAIN, "p1");
        resolveParadigm(state, GAIN, "p2");
        expect(state.delayedTriggers?.map((t) => t.controller)).toEqual([
            "p1",
            "p2",
        ]);
    });

    it("a spell that does not resolve does neither (CR 608.2b)", () => {
        const state = board();
        const item = pushSpell(state, SHOCK, "p1", [
            { type: "permanent", id: "gone" },
        ]);
        resolveTopOfStack(state);
        expect(state.delayedTriggers).toBeUndefined();
        expect(graveyardIds(state, "p1")).toEqual([item.id]);
        expect(exileIds(state, "p1")).toEqual([]);
    });
});

describe("The delayed trigger (CR 702.192a)", () => {
    it("fires at each of its controller's precombat main phases, never the opponent's", () => {
        const state = board();
        resolveParadigm(state);

        advanceTo(state, "p1", "POSTCOMBAT_MAIN");
        expect(paradigmTriggers(state)).toHaveLength(0);
        advanceTo(state, "p2", "PRECOMBAT_MAIN");
        expect(paradigmTriggers(state)).toHaveLength(0);
        advanceTo(state, "p1", "PRECOMBAT_MAIN");
        expect(paradigmTriggers(state)).toHaveLength(1);
        expect(state.priorityPlayerId).toBe("p1");
        advanceTo(state, "p1", "PRECOMBAT_MAIN");
        expect(paradigmTriggers(state)).toHaveLength(1);
        expect(state.delayedTriggers).toHaveLength(1);
    });

    it("creates a copy in exile and casts it free: a spell copy that resolves and ceases to exist", () => {
        const state = board();
        const item = resolveParadigm(state);
        advanceTo(state, "p1", "PRECOMBAT_MAIN");
        const castBefore = getPlayer(state, "p1").spellsCastThisTurn ?? 0;
        const lifeBefore = life(state, "p1");

        resolveTopOfStack(state);
        const offer = state.pendingChoices![0];
        expect(offer.playerId).toBe("p1");
        expect(offer.subjectCardId).toBe(GAIN);
        // CR 707.12 — the copy is created in exile, beside the card.
        const copies = getPlayer(state, "p1").exile.filter(
            (c) => c.castCopyOfCard
        );
        expect(copies).toHaveLength(1);
        expect(copies[0].id).not.toBe(item.id);
        expect(copies[0].staticAbilities).toContain("paradigm");

        answer(state, ["cast"]);
        const spell = top(state);
        expect(spell.isCopy).toBe(true);
        expect((spell.card as { id?: string }).id).toBe(GAIN);
        expect(spell.castFromZone).toBe("exile");
        expect(getPlayer(state, "p1").spellsCastThisTurn).toBe(castBefore + 1);
        expect(getPlayer(state, "p1").manaPool).toEqual(
            getPlayer(board(), "p1").manaPool
        );

        resolveTopOfStack(state);
        expect(life(state, "p1")).toBe(lifeBefore + 2);
        // CR 707.10a — the copy ceases to exist; the card stays exiled, and the
        // copy's resolution is not the first of the name.
        expect(state.stack).toHaveLength(0);
        expect(exileIds(state, "p1")).toEqual([item.id]);
        expect(graveyardIds(state, "p1")).toEqual([]);
        expect(state.delayedTriggers).toHaveLength(1);
    });

    it("declined, the copy ceases to exist (CR 704.5e)", () => {
        const state = board();
        const item = resolveParadigm(state);
        advanceTo(state, "p1", "PRECOMBAT_MAIN");
        resolveTopOfStack(state);
        answer(state, ["decline"]);
        checkStateBasedActions(state);
        expect(state.stack).toHaveLength(0);
        expect(exileIds(state, "p1")).toEqual([item.id]);
    });

    it("still copies when the card has since left exile", () => {
        const state = board();
        resolveParadigm(state);
        getPlayer(state, "p1").exile = [];
        advanceTo(state, "p1", "PRECOMBAT_MAIN");
        resolveTopOfStack(state);
        answer(state, ["cast"]);
        expect(top(state).isCopy).toBe(true);
        resolveTopOfStack(state);
        expect(life(state, "p1")).toBe(24);
    });

    it("the copy's targets are chosen as it is cast (CR 601.2c)", () => {
        const state = board();
        pushSpell(state, SHOCK, "p1", [{ type: "player", id: "p2" }]);
        resolveTopOfStack(state);
        expect(life(state, "p2")).toBe(18);
        advanceTo(state, "p1", "PRECOMBAT_MAIN");
        resolveTopOfStack(state);
        answer(state, ["cast"]);
        expect(state.pendingChoices?.[0]?.choiceId).toContain("target");
        answer(state, ["p2"]);
        expect(top(state).targets).toEqual([{ type: "player", id: "p2" }]);
        resolveTopOfStack(state);
        expect(life(state, "p2")).toBe(16);
    });
});

describe("Paradigm across the save and the wire", () => {
    const reload = (state: GameState) =>
        expandState(structuredClone(compactState(state)));

    it("a reloaded game still fires, and a reload mid-offer casts the one copy", () => {
        const state = reload(
            (() => {
                const s = board();
                resolveParadigm(s);
                return s;
            })()
        );
        advanceTo(state, "p1", "PRECOMBAT_MAIN");
        const fired = reload(state);
        resolveTopOfStack(fired);
        const parked = reload(fired);
        answer(parked, ["cast"]);
        expect(
            getPlayer(parked, "p1").exile.filter((c) => c.castCopyOfCard)
        ).toHaveLength(0);
        expect(top(parked).isCopy).toBe(true);
        resolveTopOfStack(parked);
        expect(life(parked, "p1")).toBe(24);
    });

    it("the trigger crosses the wire as an ability of the spell's card, with its text", () => {
        const state = board();
        resolveParadigm(state);
        advanceTo(state, "p1", "PRECOMBAT_MAIN");
        const projected = projectPublicState(state, 1, "p2");
        const item = projected.stack[projected.stack.length - 1];
        expect(item.card).toEqual({ id: GAIN });
        expect(item.delayedOracleText).toBe(PARADIGM_TRIGGER_TEXT);
    });

    it("the offer and the copy cross the wire to the opponent", () => {
        const state = board();
        resolveParadigm(state);
        advanceTo(state, "p1", "PRECOMBAT_MAIN");
        resolveTopOfStack(state);
        const projected = projectPublicState(state, 1, "p2");
        expect(projected.pendingChoices?.[0]?.subjectCardId).toBe(GAIN);
        const exiled = projected.players[0].exile.map(
            (c) => (c.card as { id?: string }).id
        );
        expect(exiled).toEqual([GAIN, GAIN]);
    });
});

describe("Paradigm lowered to a Scenario Spec (ADR 0189)", () => {
    // The spec names cards by catalogue name, so a catalogue sorcery wears
    // paradigm for the duration of each test.
    const sorcery = () => getCardByName("Divination");
    const withParadigm = (fn: () => void) =>
        withTemporaryDefinition(
            { ...sorcery(), staticAbilities: ["paradigm"] },
            fn
        );

    function lowerableBoard(): GameState {
        const island = getCardByName("Island").id;
        const lib = (owner: string) =>
            Array.from({ length: 20 }, (_, i) =>
                makeInstance(island, {
                    id: `${owner}-island-${i}`,
                    ownerId: owner,
                    controllerId: owner,
                    zone: "library",
                })
            );
        const state = makeState({
            players: [
                makePlayer("p1", { library: lib("p1") }),
                makePlayer("p2", { library: lib("p2") }),
            ],
            activePlayerId: "p1",
            priorityPlayerId: "p1",
            phase: "PRECOMBAT_MAIN",
        });
        resolveParadigm(state, sorcery().id);
        return state;
    }

    function castTheCopy(state: GameState): void {
        resolveTopOfStack(state);
        answer(state, ["cast"]);
        expect(top(state).isCopy).toBe(true);
    }

    it("the pending trigger lowers and the rebuilt game still fires it", () => {
        withParadigm(() => {
            const state = lowerableBoard();
            const { spec, notCaptured } = specFromState(state, {
                mySeatId: "p1",
            });
            expect(notCaptured).toEqual([]);
            expect(spec.delayedTriggers?.[0]?.timing).toBe(
                "each-own-precombat-main"
            );
            const rebuilt = buildStateFromScenario(state, spec);
            advanceTo(rebuilt, rebuilt.players[0].id, "PRECOMBAT_MAIN");
            castTheCopy(rebuilt);
        });
    });
});
