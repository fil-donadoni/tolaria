// The last-spell colour lock (CR 601.3 + CR 105.2): "Players can't cast
// spells that share a color with the spell most recently cast this turn."
// (Mana Maze.)
//
//  1. GOLDEN — the real corpus row, the whole Compiled Definition.
//  2. REFUSALS — the neighbours the exact frame does not read.
//  3. THE RECORD — `GameState.lastSpellCastThisTurn`, written at the
//     one cast choke point (`emitSpellCastEvent`, CR 601.2i), reset as the
//     turn ends, kept across a stable-point save.
//  4. THE GATE — the descriptor rebuilt by `expandDefinition`, read through
//     the one cast gate (`castProhibitionReason`).

import { describe, expect, it } from "vitest";
import { castProhibitionReason } from "../../cards/castRestrictions";
import {
    expandDefinition,
    withTemporaryDefinition,
} from "../../cards/registry";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import type { CardDefinition, Color } from "../../cards/types";
import { manaVault } from "../../cards/sets/lea/colorless.cards";
import { lightningBolt } from "../../cards/sets/lea/red.cards";
import { counterspell } from "../../cards/sets/lea/blue.cards";
import { emitSpellCastEvent, type GameState } from "../../gre/state";
import { advancePhase } from "../../gre/phases";
import { compactState, expandState } from "../../gre/serialize";
import { projectPublicState } from "../../gameProjections";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { oracleCard } from "./oracle.fixture";

const LOCK_TEXT =
    "Players can't cast spells that share a color with the spell most recently cast this turn.";

const MANA_MAZE = {
    name: "Mana Maze",
    manaCost: "{1}{U}",
    typeLine: "Enchantment",
    oracleText: LOCK_TEXT,
};

function compiled(card: Parameters<typeof oracleCard>[0]) {
    const outcome = compileCard(oracleCard(card));
    if (outcome.state === "unparsed")
        throw new Error(JSON.stringify(outcome.gaps));
    return outcome.definition;
}

function refused(oracleText: string) {
    return compileCard(
        oracleCard({
            name: "Probe Relic",
            manaCost: "{3}",
            typeLine: "Artifact",
            oracleText,
        })
    ).state;
}

describe("last-spell colour lock — golden fixture (CR 601.3, 105.2)", () => {
    it("Mana Maze", () => {
        expect(sortKeys(compiled(MANA_MAZE))).toEqual(
            sortKeys({
                name: "Mana Maze",
                types: ["Enchantment"],
                manaCost: { X: 1, U: 1 },
                oracleText: LOCK_TEXT,
                compiledStaticEffects: [
                    {
                        kind: "cast-restriction",
                        id: "mana-maze-last-spell-colour-lock",
                        oracleText: LOCK_TEXT,
                        sharesColorWithLastSpellCast: true,
                    },
                ],
            })
        );
    });
});

describe("last-spell colour lock — refusals (fail-closed)", () => {
    it.each([
        // another caster
        "Your opponents can't cast spells that share a color with the spell most recently cast this turn.",
        // another window
        "Players can't cast spells that share a color with the spell most recently cast.",
        // another relation
        "Players can't cast spells that don't share a color with the spell most recently cast this turn.",
        // another class
        "Players can't cast creature spells that share a color with the spell most recently cast this turn.",
    ])("refuses %s", (text) => {
        expect(refused(text)).toBe("unparsed");
    });
});

function freshState(): GameState {
    return makeState({
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        players: [makePlayer("p1"), makePlayer("p2")],
    });
}

describe("the colours of the spell most recently cast this turn (CR 601.2i)", () => {
    it("records the last cast spell's colours, whoever cast it", () => {
        const state = freshState();
        emitSpellCastEvent(state, pushSpell(state, counterspell().id, "p1"));
        expect(state.lastSpellCastThisTurn).toEqual({ colors: ["U"] });
        emitSpellCastEvent(state, pushSpell(state, lightningBolt().id, "p2"));
        expect(state.lastSpellCastThisTurn).toEqual({ colors: ["R"] });
    });

    it("resets at the start of the next turn", () => {
        const state = freshState();
        emitSpellCastEvent(state, pushSpell(state, lightningBolt().id, "p1"));
        state.stack = [];
        state.phase = "CLEANUP";
        advancePhase(state);
        expect(state.activePlayerId).toBe("p2");
        expect(state.lastSpellCastThisTurn).toBeUndefined();
    });

    it("survives a stable-point save within the turn, colourless included", () => {
        const state = freshState();
        state.lastSpellCastThisTurn = { colors: [] };
        expect(expandState(compactState(state)).lastSpellCastThisTurn).toEqual({
            colors: [],
        });
        state.lastSpellCastThisTurn = { colors: ["W", "B"] };
        expect(expandState(compactState(state)).lastSpellCastThisTurn).toEqual({
            colors: ["W", "B"],
        });
    });
});

describe("last-spell colour lock — the cast gate (CR 601.3, 105.2)", () => {
    const MAZE_ID = "14064aaa-1111-4111-8111-111111111111";
    const maze = (): CardDefinition =>
        expandDefinition({
            ...compiled(MANA_MAZE),
            id: MAZE_ID,
            rarity: "rare",
        });

    function gate(
        last: Color[] | undefined,
        spellCardId: string,
        casterId = "p2",
        viaProjection = false
    ) {
        return withTemporaryDefinition(maze(), () => {
            const state = makeState({
                players: [
                    makePlayer("p1", {
                        battlefield: [
                            makeInstance(MAZE_ID, {
                                id: "maze-perm",
                                controllerId: "p1",
                                ownerId: "p1",
                            }),
                        ],
                    }),
                    makePlayer("p2"),
                ],
                activePlayerId: "p1",
                priorityPlayerId: casterId,
            });
            state.lastSpellCastThisTurn =
                last === undefined ? undefined : { colors: last };
            const spell = makeInstance(spellCardId, {
                id: "probe-spell",
                controllerId: casterId,
                ownerId: casterId,
                zone: "hand",
            });
            // The client's cast gate reads the projected state (ADR 0074).
            const view = viaProjection
                ? (projectPublicState(state, 1, casterId) as never)
                : state;
            return castProhibitionReason(casterId, spell, view);
        });
    }

    it("forbids a spell sharing a colour with the last one", () => {
        expect(gate(["U", "R"], lightningBolt().id)).toBe(LOCK_TEXT);
    });
    it("forbids the source's controller too (Players)", () => {
        expect(gate(["R"], lightningBolt().id, "p1")).toBe(LOCK_TEXT);
    });
    it("allows a spell of another colour", () => {
        expect(gate(["U"], lightningBolt().id)).toBeUndefined();
    });
    it("allows everything after a colourless spell (CR 105.2c)", () => {
        expect(gate([], lightningBolt().id)).toBeUndefined();
    });
    it("allows everything before any spell this turn", () => {
        expect(gate(undefined, lightningBolt().id)).toBeUndefined();
    });
    it("the record survives the wire projection: the client's gate forbids too", () => {
        expect(gate(["R"], lightningBolt().id, "p2", true)).toBe(LOCK_TEXT);
    });
    it("never forbids a colourless spell", () => {
        // Mana Vault: a colourless artifact spell.
        expect(gate(["U", "B", "R", "G", "W"], manaVault().id)).toBeUndefined();
    });
});
