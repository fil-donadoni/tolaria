// CR 118.9 — an alternative cost gated on how many spells an opponent cast
// this turn ("If an opponent cast three or more spells this turn, you may pay
// {0} rather than pay this spell's mana cost."). The condition reads each
// opponent's own per-turn cast tally, which only a CAST advances: a copy is
// never cast (CR 707.10), and a spell countered after it was cast still was.
// A synthetic probe keeps the test independent of the compiled catalogue.
import { describe, it, expect } from "vitest";
import { emitSpellCastEvent } from "../state";
import {
    affordableAlternativeCosts,
    alternativeCostConditionMet,
} from "../alternativeCost";
import { getLegalActions } from "../rules";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { registerTokenDefinition } from "../../cards";
import type { CardDefinition } from "../../cards/types";
import type { GameState } from "../state";

const PROBE_ID = "test:opponent-spells-cast-probe";
const FILLER_ID = "test:opponent-spells-cast-filler";
const THREE = { kind: "opponent-cast-spells-this-turn", min: 3 } as const;

registerTokenDefinition({
    id: PROBE_ID,
    rarity: "rare",
    name: "Opponent Spells Cast Probe",
    manaCost: { X: 2, U: 2 },
    types: ["Instant"],
    alternativeCosts: [
        {
            id: "trap",
            description: "Pay {0}",
            mana: {},
            condition: THREE,
        },
    ],
    effects: [{ op: "draw", player: "controller", count: 1 }],
} satisfies CardDefinition);
registerTokenDefinition({
    id: FILLER_ID,
    rarity: "common",
    name: "Opponent Spells Cast Filler",
    manaCost: { U: 1 },
    types: ["Instant"],
    effects: [{ op: "draw", player: "controller", count: 1 }],
} satisfies CardDefinition);

function board() {
    const probe = makeInstance(PROBE_ID, {
        id: "probe",
        controllerId: "p1",
        ownerId: "p1",
        zone: "hand",
    });
    const state = makeState({
        players: [makePlayer("p1", { hand: [probe] }), makePlayer("p2")],
        activePlayerId: "p2",
        priorityPlayerId: "p1",
        phase: "PRECOMBAT_MAIN",
    });
    return { state, probe };
}

/** `playerId` casts `n` spells: each goes on the stack through the one cast
 *  choke point that advances the tallies (CR 601.2i). */
function cast(state: GameState, playerId: string, n: number) {
    for (let i = 0; i < n; i++)
        emitSpellCastEvent(state, pushSpell(state, FILLER_ID, playerId));
}

describe("an opponent cast N or more spells this turn (CR 118.9)", () => {
    it("fails below the minimum and holds at it", () => {
        const { state } = board();
        cast(state, "p2", 2);
        expect(alternativeCostConditionMet(state, "p1", THREE)).toBe(false);
        cast(state, "p2", 1);
        expect(alternativeCostConditionMet(state, "p1", THREE)).toBe(true);
    });

    it("the caster's own spells never count", () => {
        const { state } = board();
        cast(state, "p1", 3);
        expect(alternativeCostConditionMet(state, "p1", THREE)).toBe(false);
        // The same spells, seen from p2: p1 is p2's opponent.
        expect(alternativeCostConditionMet(state, "p2", THREE)).toBe(true);
    });

    it("a copy is not cast (CR 707.10): it does not count", () => {
        const { state } = board();
        cast(state, "p2", 2);
        // A copy goes on the stack without passing the cast choke point.
        pushSpell(state, FILLER_ID, "p2").isCopy = true;
        expect(alternativeCostConditionMet(state, "p1", THREE)).toBe(false);
    });

    it("a spell countered after it was cast still counts (CR 701.6a)", () => {
        const { state } = board();
        cast(state, "p2", 3);
        state.stack.splice(0, state.stack.length);
        expect(alternativeCostConditionMet(state, "p1", THREE)).toBe(true);
    });
});

describe("the gated alternative cost as a cast option (CR 118.9 / 601.2b)", () => {
    it("is not offered, and the spell is not castable, before the third spell", () => {
        const { state, probe } = board();
        cast(state, "p2", 2);
        expect(
            affordableAlternativeCosts(state, state.players[0], probe).map(
                (a) => a.id
            )
        ).not.toContain("trap");
        expect(getLegalActions(state, state.players[0], probe)).not.toContain(
            "cast"
        );
    });

    it("after the third spell, the {0} cost makes the spell castable with no mana", () => {
        const { state, probe } = board();
        cast(state, "p2", 3);
        expect(
            affordableAlternativeCosts(state, state.players[0], probe).map(
                (a) => a.id
            )
        ).toContain("trap");
        expect(getLegalActions(state, state.players[0], probe)).toContain(
            "cast"
        );
    });
});
