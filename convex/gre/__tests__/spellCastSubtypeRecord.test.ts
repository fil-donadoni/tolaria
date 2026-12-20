// Per-spell record of what a player has cast this turn (CR 601.2i, CR 205.3) —
// `PlayerState.spellRecordsCastThisTurn` + `SpellCastEvent.
// casterPriorSpellsThisTurn`, written at the cast choke point
// (`emitSpellCastEvent`), and `firstSpellOfSubtypeThisTurn`, the reusable
// `spellCastTrigger` condition reading it ("the first Otter spell other than
// Alania you've cast this turn").

import { describe, it, expect, beforeAll } from "vitest";
import { preloadDefinitions } from "../../cards/registry";
import { alaniaDivergentStorm } from "../../cards/sets/blb/multicolor.cards";
import { makeState, pushSpell } from "../../cards/__tests__/setup.helper";
import { emitSpellCastEvent } from "../state";
import { advancePhase } from "../phases";
import { compactState, expandState } from "../serialize";
import { firstSpellOfSubtypeThisTurn } from "../../cards/abilities/triggers/spellCastTrigger";
import type { GameState } from "../state";
import type { SpellCastEvent } from "../../cards/types";

const GRIZZLY_BEARS = "ce2d603a-3231-4a8c-bf39-1617586ea870"; // Bear
const LUTRI = "fb1189c9-7842-466e-8238-1e02677d8494"; // Elemental Otter
const ALANIA = "436d6a84-4cea-4ca7-94aa-9d08280652af"; // Otter Wizard

function cast(state: GameState, cardId: string, casterId = "p1") {
    const item = pushSpell(state, cardId, casterId);
    emitSpellCastEvent(state, item);
    const casts = (state.pendingEvents ?? []).filter(
        (e): e is SpellCastEvent => e.type === "SPELL_CAST"
    );
    return casts[casts.length - 1];
}

beforeAll(() => {
    preloadDefinitions([alaniaDivergentStorm()]);
});

const self = {
    id: "src",
    controllerId: "p1",
    ownerId: "p1",
    types: [],
    subtypes: [],
    isTapped: false,
    card: { id: ALANIA },
};

describe("per-spell cast record (CR 601.2i, CR 205.3)", () => {
    it("snapshots the caster's prior spells on SPELL_CAST, in cast order", () => {
        const state = makeState();
        const first = cast(state, GRIZZLY_BEARS);
        expect(first.casterPriorSpellsThisTurn).toEqual([]);
        const second = cast(state, LUTRI);
        expect(second.casterPriorSpellsThisTurn?.map((s) => s.cardId)).toEqual([
            GRIZZLY_BEARS,
        ]);
        const third = cast(state, ALANIA);
        expect(third.casterPriorSpellsThisTurn?.map((s) => s.cardId)).toEqual([
            GRIZZLY_BEARS,
            LUTRI,
        ]);
        expect(third.casterPriorSpellsThisTurn?.[1].subtypes).toContain(
            "Otter"
        );
    });

    it("is scoped to the caster", () => {
        const state = makeState();
        cast(state, LUTRI, "p2");
        expect(cast(state, LUTRI, "p1").casterPriorSpellsThisTurn).toEqual([]);
    });

    it("resets at the start of each turn", () => {
        const state = makeState({ phase: "END_STEP", turn: 1 });
        cast(state, LUTRI);
        expect(state.players[0].spellRecordsCastThisTurn).toHaveLength(1);
        advancePhase(state);
        expect(state.players[0].spellRecordsCastThisTurn).toBeUndefined();
    });

    it("round-trips through the DB compact/expand form", () => {
        const state = makeState();
        cast(state, LUTRI);
        const round = expandState(compactState(state));
        expect(round.players[0].spellRecordsCastThisTurn).toEqual(
            state.players[0].spellRecordsCastThisTurn
        );
    });
});

describe("firstSpellOfSubtypeThisTurn (CR 601.2i, CR 603.4)", () => {
    it("matches the first Otter spell, not the second", () => {
        const cond = firstSpellOfSubtypeThisTurn("Otter", { exceptSelf: true });
        const state = makeState();
        expect(cond(cast(state, GRIZZLY_BEARS), self)).toBe(false);
        expect(cond(cast(state, LUTRI), self)).toBe(true);
        expect(cond(cast(state, LUTRI), self)).toBe(false);
    });

    it("an earlier cast of the source's own card (Alania) does not count as the first Otter", () => {
        const cond = firstSpellOfSubtypeThisTurn("Otter", { exceptSelf: true });
        const state = makeState();
        cast(state, ALANIA);
        expect(cond(cast(state, LUTRI), self)).toBe(true);
    });

    it("the source's own card never matches as the cast spell", () => {
        const cond = firstSpellOfSubtypeThisTurn("Otter", { exceptSelf: true });
        expect(cond(cast(makeState(), ALANIA), self)).toBe(false);
    });
});
