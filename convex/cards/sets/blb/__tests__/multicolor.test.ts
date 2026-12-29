// blb (Bloomburrow) — per-card behavior tests for multicolor cards in
// `convex/cards/sets/blb/multicolor.cards.ts` (set split by colour, ADR 0043).

import { describe, it, expect, beforeAll } from "vitest";
import { preloadDefinitions } from "../../../registry";
import { alaniaDivergentStorm, finneasAceArcher } from "../multicolor.cards";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../../__tests__/setup.helper";
import type { GameState } from "../../../../gre/state";
import { emitSpellCastEvent, resolveTopOfStack } from "../../../../gre/state";
import {
    collectTriggers,
    placeTriggersOnStack,
} from "../../../../gre/triggers";
import { applyMayPaySubmit } from "../../../../gre/pendingChoiceSubmit";
import { emitAttackersDeclaredEvents } from "../../../../gre/phases";

const ALANIA = "436d6a84-4cea-4ca7-94aa-9d08280652af";
const LIGHTNING_BOLT = "d573ef03-4730-45aa-93dd-e45ac1dbaf4a"; // Instant
const GRIZZLY_BEARS = "ce2d603a-3231-4a8c-bf39-1617586ea870"; // Creature
const LUTRI = "fb1189c9-7842-466e-8238-1e02677d8494"; // Elemental Otter
const NARSET = "8c39f9b4-02b9-4d44-b8d6-4fd02ebbb0c5"; // Parter of Veils
const LIBRARY_CARD = GRIZZLY_BEARS;

beforeAll(() => {
    preloadDefinitions([alaniaDivergentStorm(), finneasAceArcher()]);
});

function board(): GameState {
    const library = [0, 1, 2].map((i) =>
        makeInstance(LIBRARY_CARD, {
            id: `lib${i}`,
            controllerId: "p2",
            ownerId: "p2",
            zone: "library",
        })
    );
    return makeState({
        players: [
            makePlayer("p1", {
                battlefield: [
                    makeInstance(ALANIA, {
                        id: "alania",
                        controllerId: "p1",
                        ownerId: "p1",
                    }),
                ],
            }),
            makePlayer("p2", { library }),
        ],
    });
}

/** Casts `cardId` for p1 through the real cast-trigger pass; the spell stays on
 *  the stack under any trigger. Returns the cast spell's stack id and the
 *  number of triggers collected. */
function cast(state: GameState, cardId: string) {
    const spell = pushSpell(state, cardId, "p1", []);
    emitSpellCastEvent(state, spell);
    const triggers = collectTriggers(state, state.pendingEvents ?? []);
    state.pendingEvents = [];
    placeTriggersOnStack(state, triggers);
    return { spellId: spell.id, fired: triggers.length };
}

/** The opponent is the only legal target, so the trigger locks it as it goes
 *  on the stack (CR 603.3d). */
function announceOpponent(state: GameState) {
    expect(state.stack[state.stack.length - 1].targets).toEqual([
        { type: "player", id: "p2" },
    ]);
}

describe("Alania, Divergent Storm — first instant / sorcery / Otter spell (CR 603.4, CR 601.2i)", () => {
    it("fires on the first instant spell but not the second", () => {
        const state = board();
        expect(cast(state, LIGHTNING_BOLT).fired).toBe(1);
        expect(cast(state, LIGHTNING_BOLT).fired).toBe(0);
    });

    it("does not fire on a creature spell that is not an Otter", () => {
        expect(cast(board(), GRIZZLY_BEARS).fired).toBe(0);
    });

    it("fires on the first Otter spell, once", () => {
        const state = board();
        expect(cast(state, LUTRI).fired).toBe(1);
        expect(cast(state, LUTRI).fired).toBe(0);
    });

    it("an earlier cast of Alania herself does not use up the first-Otter slot", () => {
        const state = board();
        expect(cast(state, ALANIA).fired).toBe(0);
        expect(cast(state, LUTRI).fired).toBe(1);
    });

    it("only its controller's spells count — an opponent's cast never fires it", () => {
        const state = board();
        const spell = pushSpell(state, LIGHTNING_BOLT, "p2", []);
        emitSpellCastEvent(state, spell);
        expect(collectTriggers(state, state.pendingEvents ?? [])).toHaveLength(
            0
        );
    });
});

describe("Alania, Divergent Storm — resolution (CR 707.10, CR 603.5)", () => {
    it("accepting: the opponent draws, then the cast spell is copied under Alania's controller", () => {
        const state = board();
        const { spellId } = cast(state, LIGHTNING_BOLT);
        announceOpponent(state);
        expect(resolveTopOfStack(state)).toBeNull();
        expect(state.pendingChoices![0].kind).toBe("may-pay");
        applyMayPaySubmit(state, { playerId: "p1", accept: true });
        expect(state.players[1].hand).toHaveLength(1);
        const copies = state.stack.filter((s) => s.isCopy === true);
        expect(copies).toHaveLength(1);
        expect(copies[0].controllerId).toBe("p1");
        expect(state.stack.some((s) => s.id === spellId)).toBe(true);
    });

    it("an opponent who can't draw: the choice isn't offered, so no copy (CR 121.3a)", () => {
        const state = board();
        state.players[0].battlefield.push(
            makeInstance(NARSET, {
                id: "narset",
                controllerId: "p1",
                ownerId: "p1",
            })
        );
        state.players[1].drawnThisTurn = ["earlier"];
        cast(state, LIGHTNING_BOLT);
        resolveTopOfStack(state);
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(state.players[1].hand).toHaveLength(0);
        expect(state.stack.some((s) => s.isCopy === true)).toBe(false);
    });

    it("declining: no draw and no copy, though the opponent was targeted", () => {
        const state = board();
        cast(state, LIGHTNING_BOLT);
        announceOpponent(state);
        resolveTopOfStack(state);
        applyMayPaySubmit(state, { playerId: "p1", accept: false });
        expect(state.players[1].hand).toHaveLength(0);
        expect(state.stack.filter((s) => s.isCopy === true)).toHaveLength(0);
    });

    it("a copy is not cast, so it does not fire Alania again", () => {
        const state = board();
        cast(state, LIGHTNING_BOLT);
        announceOpponent(state);
        resolveTopOfStack(state);
        applyMayPaySubmit(state, { playerId: "p1", accept: true });
        expect(collectTriggers(state, state.pendingEvents ?? [])).toHaveLength(
            0
        );
    });

    it("the spell left the stack in response: the opponent still draws, nothing is copied (CR 608.2b)", () => {
        const state = board();
        const { spellId } = cast(state, LIGHTNING_BOLT);
        announceOpponent(state);
        state.stack = state.stack.filter((s) => s.id !== spellId);
        resolveTopOfStack(state);
        applyMayPaySubmit(state, { playerId: "p1", accept: true });
        expect(state.players[1].hand).toHaveLength(1);
        expect(state.stack.filter((s) => s.isCopy === true)).toHaveLength(0);
    });
});

describe("Finneas, Ace Archer (CR 508.3a, CR 208.1)", () => {
    const FINNEAS = finneasAceArcher().id;

    /** Finneas attacks beside `others`; returns the state once his trigger has
     *  resolved. */
    function attackWith(
        others: Partial<ReturnType<typeof makeInstance>>[]
    ): GameState {
        const mine = { controllerId: "p1", ownerId: "p1" };
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [
                        makeInstance(FINNEAS, { ...mine, id: "finneas" }),
                        ...others.map((o, i) =>
                            makeInstance(GRIZZLY_BEARS, {
                                ...mine,
                                ...o,
                                id: `other-${i}`,
                            })
                        ),
                    ],
                    library: [
                        makeInstance(LIBRARY_CARD, {
                            ...mine,
                            id: "lib",
                            zone: "library",
                        }),
                    ],
                }),
                makePlayer("p2", {
                    battlefield: [
                        makeInstance(GRIZZLY_BEARS, {
                            id: "theirs",
                            controllerId: "p2",
                            ownerId: "p2",
                            isToken: true,
                        }),
                    ],
                }),
            ],
        });
        state.phase = "DECLARE_ATTACKERS";
        state.combat = {
            attackerIds: ["finneas"],
            confirmed: true,
            blockerAssignments: {},
            blockersConfirmed: false,
        };
        emitAttackersDeclaredEvents(state);
        resolveTopOfStack(state);
        return state;
    }

    const counters = (state: GameState) =>
        Object.fromEntries(
            state.players
                .flatMap((p) => p.battlefield)
                .map((c) => [c.id, c.counters?.["+1/+1"] ?? 0])
        );

    it("puts one counter on each other token or Rabbit of its controller's", () => {
        const state = attackWith([
            { isToken: true },
            { subtypes: ["Rabbit"] },
            { isToken: true, subtypes: ["Rabbit"] },
            {},
        ]);
        expect(counters(state)).toEqual({
            finneas: 0,
            "other-0": 1,
            "other-1": 1,
            "other-2": 1,
            "other-3": 0,
            theirs: 0,
        });
    });

    it("draws at total power 10, counting the counters just put (CR 608.2c)", () => {
        // 2 + 3 + 3 + 2 = 10 once the two tokens have their counters.
        const ten = attackWith([{ isToken: true }, { isToken: true }, {}]);
        expect(ten.players[0].hand).toHaveLength(1);
        // 2 + 3 + 2 + 2 = 9.
        const nine = attackWith([{ isToken: true }, {}, {}]);
        expect(nine.players[0].hand).toHaveLength(0);
    });
});
