// "You may … cast spells with mana value 4 or greater from the top of your
// library" (CR 601.3, CR 202.3): the grant's filter reads the mana value of the
// spell being cast, with {X} at the announced value (CR 202.3e).

import { describe, expect, it } from "vitest";
import { getCardByName, registerTokenDefinition } from "../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import type { CardDefinition } from "../../cards/types";
import { announceCast } from "../../game";
import {
    gameStateSeed,
    makeMutationCtx,
    runMutation,
    type Handler,
} from "../../__tests__/gameMutationHarness.fixture";
import type { Id } from "../../_generated/dataModel";
import { getLegalActions, isCastableLibraryTopSpell } from "../rules";
import type { GameState } from "../state";

const define = (
    id: string,
    def: Omit<CardDefinition, "id" | "name" | "rarity">
): string => {
    registerTokenDefinition({
        id,
        name: id,
        rarity: "common",
        ...def,
    } as CardDefinition);
    return id;
};

const PERMISSION = define("test-top-mv-permission", {
    types: ["Enchantment"],
    castsSpellsFromTopOfLibrary: { spellFilter: { manaValueAtLeast: 4 } },
});
const THREE = define("test-top-mv-three", {
    types: ["Sorcery"],
    manaCost: { generic: 2, G: 1 },
    effects: [{ op: "draw", player: "controller", count: 1 }],
});
const FOUR = define("test-top-mv-four", {
    types: ["Sorcery"],
    manaCost: { generic: 3, G: 1 },
    effects: [{ op: "draw", player: "controller", count: 1 }],
});
const X_SPELL = define("test-top-mv-x", {
    types: ["Sorcery"],
    manaCost: { X: "X", G: 1 },
    effects: [{ op: "draw", player: "controller", count: 1 }],
});

function position(topId: string): GameState {
    const mine = { ownerId: "p1", controllerId: "p1" } as const;
    const forest = getCardByName("Forest").id;
    return makeState({
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        phase: "PRECOMBAT_MAIN",
        players: [
            makePlayer("p1", {
                battlefield: [
                    makeInstance(PERMISSION, { id: "source", ...mine }),
                    ...[0, 1, 2, 3, 4].map((i) =>
                        makeInstance(forest, { id: `forest-${i}`, ...mine })
                    ),
                ],
                library: [
                    makeInstance(topId, {
                        id: "top",
                        zone: "library",
                        ...mine,
                    }),
                ],
            }),
            makePlayer("p2"),
        ],
    });
}

const castable = (state: GameState) =>
    isCastableLibraryTopSpell(state, state.players[0], "top") &&
    getLegalActions(
        state,
        state.players[0],
        state.players[0].library[0]
    ).includes("cast");

const announce = (state: GameState, chosenX: number) => {
    const harness = makeMutationCtx("p1", [gameStateSeed(state)]);
    return runMutation(
        announceCast as unknown as Handler<never, void>,
        harness.ctx,
        {
            gameId: "game-1" as Id<"games">,
            playerId: "p1",
            cardInstanceId: "top",
            chosenX,
        } as never
    ).then(() => harness.state());
};

describe("a library-top permission bounded by mana value (CR 202.3)", () => {
    it("covers mana value 4, not 3", () => {
        expect(castable(position(FOUR))).toBe(true);
        expect(castable(position(THREE))).toBe(false);
    });

    it("an {X} spell may be begun, and only a large enough X cast (CR 202.3e)", async () => {
        expect(castable(position(X_SPELL))).toBe(true);
        await expect(announce(position(X_SPELL), 2)).rejects.toThrow(
            /No permission/
        );
        const state = await announce(position(X_SPELL), 3);
        expect(state.pendingCast?.chosenX).toBe(3);
    });
});
