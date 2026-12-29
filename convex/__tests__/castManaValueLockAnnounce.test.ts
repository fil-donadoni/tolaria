// CR 601.2e — the proposed spell is checked once X is announced: a
// `cast-mana-value-lock` that let an `{X}` spell begin (CR 601.3a) refuses the
// X whose mana value it forbids. Driven through the real `announceCast`.
import { describe, expect, it } from "vitest";
import { announceCast } from "../game";
import { getDefinition, registerTokenDefinition } from "../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../cards/__tests__/setup.helper";
import type { GameState } from "../gre/state";
import type { Id } from "../_generated/dataModel";
import {
    gameStateSeed,
    makeMutationCtx,
    runMutation,
    type Handler,
} from "./gameMutationHarness.fixture";

const LOCK_TEXT = "Test lock: no spell above your lands.";
const LOCK = "test:mv-lock-announce-source";
registerTokenDefinition({
    id: LOCK,
    rarity: "rare",
    name: "Test Announce Lock",
    manaCost: {},
    types: ["Enchantment"],
    staticEffects: [
        {
            kind: "cast-mana-value-lock",
            id: "test-announce-mv-lock",
            players: { relation: "opponent" },
            spells: { excludeTypes: "Creature" },
            bound: { greaterThan: "lands-caster-controls" },
            oracleText: LOCK_TEXT,
        },
    ],
});
const X_SPELL = "test:mv-lock-announce-x";
registerTokenDefinition({
    id: X_SPELL,
    rarity: "common",
    name: "Test Announce X Spell",
    manaCost: { X: "X", B: 1 },
    types: ["Instant"],
    resolve: () => {},
});

type AnnounceCastArgs = {
    gameId: Id<"games">;
    playerId: string;
    cardInstanceId: string;
    chosenX?: number;
};

/** p1 controls three Swamps with {B}×5 floating; p2 controls the lock. */
async function cast(chosenX: number): Promise<GameState> {
    const swamp = getDefinition("6176936d-72e2-4205-8871-4c5a4f1cb2d8").id;
    const state = makeState({
        players: [
            makePlayer("p1", {
                hand: [
                    makeInstance(X_SPELL, {
                        id: "spell",
                        controllerId: "p1",
                        ownerId: "p1",
                        zone: "hand",
                    }),
                ],
                battlefield: Array.from({ length: 3 }, (_, i) =>
                    makeInstance(swamp, {
                        id: `swamp-${i}`,
                        controllerId: "p1",
                        ownerId: "p1",
                    })
                ),
                manaPool: { W: 0, U: 0, B: 5, R: 0, G: 0, C: 0 },
            }),
            makePlayer("p2", {
                battlefield: [
                    makeInstance(LOCK, {
                        id: "lock",
                        controllerId: "p2",
                        ownerId: "p2",
                    }),
                ],
            }),
        ],
        activePlayerId: "p1",
        priorityPlayerId: "p1",
    });
    const harness = makeMutationCtx("p1", [gameStateSeed(state)]);
    await runMutation<AnnounceCastArgs, void>(
        announceCast as unknown as Handler<AnnounceCastArgs, void>,
        harness.ctx,
        {
            gameId: "game-1" as Id<"games">,
            playerId: "p1",
            cardInstanceId: "spell",
            chosenX,
        }
    );
    return harness.state();
}

describe("announceCast under a cast-mana-value-lock (CR 601.2e, 202.3e)", () => {
    it("accepts the X whose mana value equals the caster's lands", async () => {
        const after = await cast(2);
        expect(after.stack.map((item) => item.chosenX)).toEqual([2]);
    });
    it("refuses one more, with the lock's own text", async () => {
        await expect(cast(3)).rejects.toThrow(LOCK_TEXT);
    });
});
