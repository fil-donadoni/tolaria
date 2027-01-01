// The reveal-until walk to one zone, resolved from the compiled Oracle text
// (CR 701.20a, CR 400.7, CR 704.5b): a library holding no land card is
// revealed whole and all of it goes to the graveyard, and its player loses
// only when they next draw from the empty library — the state-based action
// looks at an attempted draw, never at an empty library.

import { describe, expect, it } from "vitest";
import { registerTokenDefinition } from "../../cards";
import type { EffectOp } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { compileCard } from "../../oracle/compile";
import { oracleCard } from "../../oracle/__tests__/oracle.fixture";
import { checkGameOverSBA } from "../sba";
import { drawCard, resolveTopOfStack } from "../state";

const SPY_LINE =
    "When this creature enters, target player reveals cards from the top of their library until they reveal a land card, then puts those cards into their graveyard.";

/** The trigger's compiled script, carried by a sorcery targeting a player so
 *  the ordinary spell path resolves it. */
function spyScript(): EffectOp[] {
    const outcome = compileCard(
        oracleCard({
            name: "Balustrade Spy",
            manaCost: "{3}{B}",
            typeLine: "Creature — Vampire Rogue",
            oracleText: `Flying\n${SPY_LINE}`,
            power: "2",
            toughness: "3",
        })
    );
    if (outcome.state === "unparsed")
        throw new Error(JSON.stringify(outcome.gaps));
    return [...outcome.definition.triggerDescriptors![0]!.effects!];
}

const SPELL_ID = "test-reveal-until-to-zone-spell";
const LAND_ID = "test-reveal-until-to-zone-land";
const NONLAND_ID = "test-reveal-until-to-zone-nonland";
registerTokenDefinition({
    id: LAND_ID,
    name: LAND_ID,
    rarity: "common",
    types: ["Land"],
});
registerTokenDefinition({
    id: NONLAND_ID,
    name: NONLAND_ID,
    rarity: "common",
    manaCost: { B: 1 },
    types: ["Instant"],
});

function library(owner: string, ids: readonly [string, string][]) {
    return ids.map(([id, defId]) =>
        makeInstance(defId, {
            id,
            controllerId: owner,
            ownerId: owner,
            zone: "library",
        })
    );
}

function resolveOnP1(libraryCards: readonly [string, string][]) {
    registerTokenDefinition({
        id: SPELL_ID,
        name: SPELL_ID,
        rarity: "common",
        manaCost: { B: 1 },
        types: ["Sorcery"],
        targetRequirement: { type: "player", count: 1 },
        effects: spyScript(),
    });
    const state = makeState({
        players: [
            makePlayer("p1", { library: library("p1", libraryCards) }),
            makePlayer("p2"),
        ],
    });
    pushSpell(state, SPELL_ID, "p1", [{ type: "player", id: "p1" }]);
    resolveTopOfStack(state);
    return state;
}

describe("reveal until a land card, then into the graveyard (CR 701.20a, CR 704.5b)", () => {
    it("stops at the land: the land and every card above it go to the graveyard, the rest stays", () => {
        const state = resolveOnP1([
            ["a", NONLAND_ID],
            ["b", NONLAND_ID],
            ["land", LAND_ID],
            ["below", NONLAND_ID],
        ]);
        const p1 = state.players[0]!;
        expect(p1.library.map((c) => c.id)).toEqual(["below"]);
        const graveyard = p1.graveyard.map((c) => c.id);
        for (const id of ["a", "b", "land"]) expect(graveyard).toContain(id);
    });

    it("a library with no land goes to the graveyard whole, and its player loses only on the next draw", () => {
        const state = resolveOnP1([
            ["a", NONLAND_ID],
            ["b", NONLAND_ID],
            ["c", NONLAND_ID],
        ]);
        const p1 = state.players[0]!;
        expect(p1.library).toHaveLength(0);
        const graveyard = p1.graveyard.map((c) => c.id);
        for (const id of ["a", "b", "c"]) expect(graveyard).toContain(id);
        // CR 704.5b — an empty library is no loss by itself.
        expect(checkGameOverSBA(state)).toBe(false);
        drawCard(p1);
        expect(checkGameOverSBA(state)).toBe(true);
        expect(state.gameOver).toMatchObject({ winnerId: "p2" });
    });
});
