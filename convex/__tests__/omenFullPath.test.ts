// CR 721.3d — an Omen cast through the REGISTERED `game.ts` mutations on the
// stub `MutationCtx` (`announceCast` with the inset cast option →
// `selectTargets` → both players pass), the card's zone read back through
// `projectPublicState`, the view the client renders.
//
// The game graph is loaded FRESH, so the test Omen is registered in THAT
// graph's registry, not in the one this file's static imports see.
import { beforeAll, describe, expect, it, vi } from "vitest";
import type * as literalProjections from "../gameProjections";
import { insetSpellTwinDefinition } from "../cards/insetSpell";
import { adventureCastAltCostId } from "../gre/adventure";
import type { GameState } from "../gre/state";
import type { Id } from "../_generated/dataModel";
import {
    OMEN,
    omenPosition,
    withOmen,
} from "../gre/__tests__/fixtures/omenProbe.fixture";
import {
    gameStateSeed,
    makeMutationCtx,
    runMutation,
    type MutationStub,
} from "./gameMutationHarness.fixture";

type GameModule = typeof import("../game");
type RegistryModule = typeof import("../cards/registry");

let game: GameModule;
let projections: typeof literalProjections;
let registry: RegistryModule;

beforeAll(async () => {
    vi.resetModules();
    try {
        game = await import("../game");
        projections = await import("../gameProjections");
        registry = await import("../cards/registry");
    } finally {
        vi.resetModules();
    }
}, 120_000);

const GAME = "game-1" as Id<"games">;
const ME = "u-p1";
const OPP = "u-p2";

/** Built under the static graph's registry, which `makeInstance` reads. */
function board(): GameState {
    const state = withOmen(() => omenPosition(ME, OPP));
    // Petty Theft's {1}{U}, floating, so the cast needs no tap plan.
    state.players[0].manaPool = { W: 0, U: 2, B: 0, R: 0, G: 0, C: 0 };
    return state;
}

async function call(
    harness: MutationStub,
    fn: unknown,
    args: Record<string, unknown>
): Promise<void> {
    await runMutation<Record<string, unknown>, unknown>(fn, harness.ctx, {
        gameId: GAME,
        ...args,
    });
}

/** Both players pass until the stack is empty (CR 117.4). */
async function passUntilResolved(harness: MutationStub): Promise<void> {
    for (let guard = 0; guard < 6; guard++) {
        const live = harness.state();
        if (live.stack.length === 0) return;
        await call(harness, game.passPriority, {
            playerId: live.priorityPlayerId,
        });
    }
    throw new Error("the stack never emptied");
}

describe("an Omen through the game mutations (CR 721.3d)", () => {
    it("is cast as its Omen half and resolves into its owner's library", async () => {
        await registry.withTemporaryDefinitionAsync(OMEN, () =>
            registry.withTemporaryDefinitionAsync(
                insetSpellTwinDefinition(OMEN)!,
                async () => {
                    const harness = makeMutationCtx("u", [
                        gameStateSeed(board()),
                    ]);
                    await call(harness, game.announceCast, {
                        playerId: ME,
                        cardInstanceId: "omen",
                        alternativeCostId: adventureCastAltCostId(OMEN),
                    });
                    await call(harness, game.selectTargets, {
                        playerId: ME,
                        targets: [
                            { targetType: "permanent", targetId: "giant" },
                        ],
                    });
                    await passUntilResolved(harness);

                    const mine = projections.projectPublicState(
                        harness.state(),
                        1,
                        ME
                    );
                    const me = mine.players.find((p) => p.id === ME)!;
                    const opp = mine.players.find((p) => p.id === OPP)!;
                    // The Omen half resolved: the Giant is back in hand.
                    expect(opp.battlefield).toHaveLength(0);
                    // …and the card went to the library, not exile.
                    expect(me.exile).toHaveLength(0);
                    expect(me.graveyard).toHaveLength(0);
                    expect(me.library.count).toBe(4);
                }
            )
        );
    });
});
