// CR 119.3 / 611.3a — an "as long as you gained life this turn" buff, read on
// the CLIENT: GRE tally → `projectPublicState` → `playersWithLifeTallies` →
// the board's `effectivePower` (`toLayerState`). A layer view that dropped the
// tallies would draw the creature without the buff the server applies.
import { describe, it, expect } from "vitest";
import { effectivePower, playersWithLifeTallies } from "../effective-stats";
import type { Player } from "~/types/game";
import type { CardDefinition } from "@convex/cards/types";
import type { GameState } from "@convex/gre/state";
import { withTemporaryDefinition } from "@convex/cards/registry";
import { projectPublicState } from "@convex/gameProjections";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "@convex/cards/__tests__/setup.helper";

const GAINED_DEF = {
    id: "test-gained-life-client",
    name: "Test Gained Life Client",
    types: ["Creature"],
    subtypes: ["Warlock"],
    manaCost: { B: 1 },
    power: 2,
    toughness: 2,
    compiledStaticEffects: [
        {
            kind: "pt-buff",
            appliesTo: "self",
            power: 2,
            toughness: 0,
            condition: {
                kind: "life-changed-this-turn",
                player: "you",
                directions: ["gained"],
                combine: "any",
            },
        },
    ],
} as unknown as CardDefinition;

function clientPower(over: Partial<GameState>): number | undefined {
    const state = makeState({
        players: [
            makePlayer("p1", {
                battlefield: [
                    makeInstance(GAINED_DEF.id, {
                        id: "warlock",
                        controllerId: "p1",
                        ownerId: "p1",
                        zone: "battlefield",
                        types: ["Creature"],
                        subtypes: ["Warlock"],
                        power: 2,
                        toughness: 2,
                    }),
                ],
            }),
            makePlayer("p2"),
        ],
        ...over,
    });
    const projected = projectPublicState(state, 1, "p2");
    const players = playersWithLifeTallies(
        projected.players as unknown as Player[],
        projected.lifeGainedThisTurn,
        projected.lifeLostThisTurn
    );
    return effectivePower(
        players,
        players[0]!.battlefield[0]!,
        projected.emblems,
        projected.continuousEffects,
        undefined
    );
}

describe("life gained this turn on the client board (CR 119.3)", () => {
    it("the projected tally turns the conditioned buff on in effectivePower", () => {
        withTemporaryDefinition(GAINED_DEF, () => {
            expect(clientPower({})).toBe(2);
            expect(clientPower({ lifeGainedThisTurn: { p1: 1 } })).toBe(4);
            expect(clientPower({ lifeGainedThisTurn: { p2: 1 } })).toBe(2);
            expect(clientPower({ lifeLostThisTurn: { p1: 1 } })).toBe(2);
        });
    });

    it("a snapshot with no tally keeps the player list it was given", () => {
        const players = [{ id: "p1" }, { id: "p2" }];
        expect(playersWithLifeTallies(players, undefined, undefined)).toBe(
            players
        );
    });
});
