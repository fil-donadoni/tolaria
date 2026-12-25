// CR 119.3 / 611.3a — an "as long as you gained life this turn" buff, read on
// the CLIENT: GRE tally → `projectPublicState` → `playersWithLifeTallies` →
// the board's `effectivePower` (`toLayerState`). A layer view that dropped the
// tallies would draw the creature without the buff the server applies.
import { describe, it, expect } from "vitest";
import { effectivePower, playersWithLifeTallies } from "../effective-stats";
import { matchesPermanentTargetFilters } from "../card-utils";
import {
    makeStaticGameContext,
    type StaticBoardState,
} from "../static-game-context";
import type { PendingTarget, Player } from "~/types/game";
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

function project(over: Partial<GameState>) {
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
    return projectPublicState(state, 1, "p2");
}

/** The player list the live board and the read-only board both hand down. */
function boardPlayers(
    projected: ReturnType<typeof project>,
    seam: "live" | "static" = "live"
): Player[] {
    return seam === "live"
        ? playersWithLifeTallies(
              projected.players as unknown as Player[],
              projected.lifeGainedThisTurn,
              projected.lifeLostThisTurn
          )
        : makeStaticGameContext(projected as unknown as StaticBoardState, "p2")
              .allPlayers;
}

function clientPower(
    over: Partial<GameState>,
    seam?: "live" | "static"
): number | undefined {
    const projected = project(over);
    const players = boardPlayers(projected, seam);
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

    it("the read-only board draws the same number", () => {
        withTemporaryDefinition(GAINED_DEF, () => {
            const gained = { lifeGainedThisTurn: { p1: 1 } };
            expect(clientPower({}, "static")).toBe(2);
            expect(clientPower(gained, "static")).toBe(4);
        });
    });

    it("'target creature with power 4 or greater' lights up the buffed creature (CR 601.2c)", () => {
        withTemporaryDefinition(GAINED_DEF, () => {
            const lit = (over: Partial<GameState>) => {
                const players = boardPlayers(project(over));
                return matchesPermanentTargetFilters(
                    players[0]!.battlefield[0]!,
                    {
                        playerId: "p2",
                        selected: [],
                        powerFilter: { min: 4 },
                    } as unknown as PendingTarget,
                    players,
                    "p2",
                    undefined
                );
            };
            expect(lit({})).toBe(false);
            expect(lit({ lifeGainedThisTurn: { p1: 1 } })).toBe(true);
        });
    });

    it("a snapshot with no tally keeps the player list it was given", () => {
        const players = [{ id: "p1" }, { id: "p2" }];
        expect(playersWithLifeTallies(players, undefined, undefined)).toBe(
            players
        );
    });
});
