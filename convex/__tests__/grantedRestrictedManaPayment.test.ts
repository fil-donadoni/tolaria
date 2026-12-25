// A mana ability GRANTED to a set with a spending restriction, through the real
// mutations (issue #14675, CR 106.6, CR 113.1a). The tap deposits in the
// restricted pool, the commit admits a creature spell only, and undoing the tap
// takes back what THIS tap made — not what the permanent's own ability would
// have made, and not nothing because the granter has since left (CR 106.4).

import { describe, expect, it } from "vitest";
import { tapForPayment, tapUntap } from "../game";
import { withTemporaryDefinitionAsync } from "../cards/registry";
import type { CardDefinition } from "../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../cards/__tests__/setup.helper";
import {
    CREATURE_SPELL,
    FROG,
    GRANTED_MANA_DEFINITIONS,
    GRANTER,
    MANA_FROG,
    NONCREATURE_SPELL,
} from "../gre/__tests__/grantedRestrictedMana.fixture";
import { syncLayer6 } from "../gre/layer6";
import type { CardInstanceState, GameState } from "../gre/state";
import type { Id } from "../_generated/dataModel";
import {
    gameStateSeed,
    makeMutationCtx,
    runMutation,
    type Handler,
} from "./gameMutationHarness.fixture";

const GAME_ID = "game-1" as Id<"games">;
const MINE = { controllerId: "p1", ownerId: "p1" };

function withDefinitions(run: () => Promise<void>): Promise<void> {
    return GRANTED_MANA_DEFINITIONS.reduceRight<() => Promise<void>>(
        (inner, def) => () => withTemporaryDefinitionAsync(def, inner),
        run
    )();
}

function board(source: CardDefinition, spell?: CardDefinition): GameState {
    const state = makeState({
        players: [
            makePlayer("p1", {
                battlefield: [
                    makeInstance(GRANTER.id, {
                        id: "granter",
                        staticSeq: 1,
                        ...MINE,
                    }),
                    makeInstance(source.id, { id: "source", ...MINE }),
                ],
                hand: spell
                    ? [
                          makeInstance(spell.id, {
                              id: "spell",
                              zone: "hand",
                              ...MINE,
                          }),
                      ]
                    : [],
            }),
            makePlayer("p2"),
        ],
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        ...(spell && {
            pendingCast: {
                playerId: "p1",
                cardInstanceId: "spell",
                manaCost: { G: 1 },
                tappedLandIds: [],
            },
        }),
    });
    syncLayer6(state);
    return state;
}

type Stub = ReturnType<typeof makeMutationCtx>;

const toggle = (stub: Stub, manaChoiceIndex?: number) =>
    runMutation(
        tapUntap as unknown as Handler<Record<string, unknown>, void>,
        stub.ctx,
        {
            gameId: GAME_ID,
            playerId: "p1",
            cardInstanceId: "source",
            ...(manaChoiceIndex !== undefined && { manaChoiceIndex }),
        }
    );

const sourceOf = (state: GameState): CardInstanceState =>
    state.players[0]!.battlefield.find((c) => c.id === "source")!;

const restrictedGreen = {
    color: "G",
    amount: 1,
    restriction: "creature-spell",
};

describe("paying with a granted, restricted mana ability (CR 106.6)", () => {
    const pay = async (spell: CardDefinition) => {
        const stub = makeMutationCtx("p1", [gameStateSeed(board(FROG, spell))]);
        await runMutation(
            tapForPayment as unknown as Handler<Record<string, unknown>, void>,
            stub.ctx,
            {
                gameId: GAME_ID,
                playerId: "p1",
                payments: [{ cardInstanceId: "source", manaChoiceIndex: 0 }],
            }
        );
        return stub.state();
    };

    it("pays for a creature spell", () =>
        withDefinitions(async () => {
            const state = await pay(CREATURE_SPELL);
            expect(state.pendingCast).toBeUndefined();
            expect(state.stack).toHaveLength(1);
        }));

    it("does not pay for a noncreature spell", () =>
        withDefinitions(async () => {
            const state = await pay(NONCREATURE_SPELL);
            expect(state.pendingCast).toBeDefined();
            expect(state.stack).toHaveLength(0);
            expect(state.players[0]!.restrictedMana).toEqual([
                expect.objectContaining(restrictedGreen),
            ]);
        }));
});

describe("undoing a granted mana tap (CR 106.4)", () => {
    // Mana Frog's options: 0 = its own {G}; 1 / 2 = the granted {G} / {U}.
    it("takes back the restricted {G}, though its own ability makes {G} too", () =>
        withDefinitions(async () => {
            const stub = makeMutationCtx("p1", [
                gameStateSeed(board(MANA_FROG)),
            ]);
            await toggle(stub, 1);
            expect(stub.state().players[0]!.restrictedMana).toEqual([
                expect.objectContaining(restrictedGreen),
            ]);
            await toggle(stub);
            const state = stub.state();
            expect(sourceOf(state).isTapped).toBe(false);
            expect(state.players[0]!.restrictedMana).toBeUndefined();
            expect(state.players[0]!.manaPool.G ?? 0).toBe(0);
        }));

    it("takes back its own unrestricted {G} after a granted tap was undone", () =>
        withDefinitions(async () => {
            const stub = makeMutationCtx("p1", [
                gameStateSeed(board(MANA_FROG)),
            ]);
            await toggle(stub, 1);
            await toggle(stub);
            await toggle(stub, 0);
            expect(stub.state().players[0]!.manaPool.G).toBe(1);
            await toggle(stub);
            const state = stub.state();
            expect(sourceOf(state).isTapped).toBe(false);
            expect(state.players[0]!.manaPool.G ?? 0).toBe(0);
        }));

    it("takes back the restricted {G} once the granter has left", () =>
        withDefinitions(async () => {
            const stub = makeMutationCtx("p1", [
                gameStateSeed(board(MANA_FROG)),
            ]);
            await toggle(stub, 1);
            const orphaned = stub.state();
            const me = orphaned.players[0]!;
            me.battlefield = me.battlefield.filter((c) => c.id !== "granter");
            syncLayer6(orphaned);
            expect(
                sourceOf(orphaned).grantedActivatedAbilities ?? []
            ).toHaveLength(0);
            const after = makeMutationCtx("p1", [gameStateSeed(orphaned)]);
            await toggle(after);
            expect(sourceOf(after.state()).isTapped).toBe(false);
            expect(after.state().players[0]!.restrictedMana).toBeUndefined();
        }));

    it("takes a basic land type's {G} back from the ordinary pool", () =>
        withDefinitions(async () => {
            const start = board(FROG);
            const source = sourceOf(start);
            source.types = ["Land", "Creature"];
            source.subtypes = ["Forest", "Frog"];
            const stub = makeMutationCtx("p1", [gameStateSeed(start)]);
            const options = [0, 1, 2];
            // The intrinsic option is the one whose tap fills the plain pool.
            for (const index of options) {
                await toggle(stub, index);
                const tapped = stub.state().players[0]!;
                const free = tapped.manaPool.G ?? 0;
                const restricted = tapped.restrictedMana?.length ?? 0;
                expect(free + restricted).toBe(1);
                await toggle(stub);
                const undone = stub.state().players[0]!;
                expect(undone.manaPool.G ?? 0).toBe(0);
                expect(undone.restrictedMana).toBeUndefined();
            }
        }));
});
