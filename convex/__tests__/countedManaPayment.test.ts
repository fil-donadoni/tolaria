// Mana in counted amounts paid through the real mutations (issue #14032):
// "X mana of any one color, where X is <self>'s power. Spend this mana only to
// cast creature spells with mana value 4 or greater or creature spells with {X}
// in their mana costs" (CR 608.2h, CR 106.6). The tap deposits the scaled
// amount in the restricted pool, the commit judges it on the spell's mana cost,
// and undoing the tap takes back the scaled amount (CR 106.4).

import { describe, it, expect } from "vitest";
import { tapForPayment, tapUntap, untapForPayment } from "../game";
import { withTemporaryDefinitionAsync } from "../cards/registry";
import type { CardDefinition } from "../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../cards/__tests__/setup.helper";
import type { Id } from "../_generated/dataModel";
import {
    makeMutationCtx,
    runMutation,
    gameStateSeed,
    type Handler,
} from "./gameMutationHarness.fixture";

const GAME_ID = "game-1" as Id<"games">;

const SEER: CardDefinition = {
    id: "test-14032-pay-seer",
    name: "Payment Seer",
    rarity: "rare",
    oracleText: "",
    manaCost: { G: 1 },
    types: ["Creature"],
    power: 1,
    toughness: 3,
    activatedAbilities: [
        {
            id: "plain",
            oracleText: "{T}: Add {C}.",
            cost: { tap: true },
            useStack: false,
            manaProduced: { C: 1 },
        },
        {
            id: "counted",
            oracleText: "",
            cost: { tap: true },
            useStack: false,
            manaChoices: [{ W: 1 }, { U: 1 }, { B: 1 }, { R: 1 }, { G: 1 }],
            manaAmountSource: { characteristic: "source-power" },
            manaRestriction: "creature-spell-mv4-or-x",
        },
    ],
};
const spell = (
    id: string,
    manaCost: CardDefinition["manaCost"],
    types: CardDefinition["types"] = ["Creature"]
): CardDefinition => ({
    id,
    name: id,
    rarity: "common",
    oracleText: "",
    manaCost,
    types,
    ...(types.includes("Creature") ? { power: 1, toughness: 1 } : {}),
});
const BIG = spell("test-14032-big", { X: 3, G: 1 });
const SMALL = spell("test-14032-small", { X: 2, G: 1 });

/** A power-4 Seer and `def` pending for `owed`. */
function pending(def: CardDefinition, owed: Record<string, number>) {
    return makeMutationCtx("p1", [
        gameStateSeed(
            makeState({
                players: [
                    makePlayer("p1", {
                        battlefield: [
                            makeInstance(SEER.id, {
                                id: "seer",
                                controllerId: "p1",
                                ownerId: "p1",
                                counters: { "+1/+1": 3 },
                            }),
                        ],
                        hand: [
                            makeInstance(def.id, {
                                id: "spell",
                                controllerId: "p1",
                                ownerId: "p1",
                                zone: "hand",
                            }),
                        ],
                    }),
                    makePlayer("p2"),
                ],
                activePlayerId: "p1",
                priorityPlayerId: "p1",
                pendingCast: {
                    playerId: "p1",
                    cardInstanceId: "spell",
                    manaCost: owed,
                    tappedLandIds: [],
                },
            })
        ),
    ]);
}
// 0 = the plain {C}; 1-5 = {W}{U}{B}{R}{G}, scaled.
const GREEN = 5;
const tap = (ctx: Parameters<typeof runMutation>[1]) =>
    runMutation(
        tapForPayment as unknown as Handler<Record<string, unknown>, void>,
        ctx,
        {
            gameId: GAME_ID,
            playerId: "p1",
            payments: [{ cardInstanceId: "seer", manaChoiceIndex: GREEN }],
        }
    );

describe("counted, restricted mana on the payment path (CR 106.6, CR 608.2h)", () => {
    it("four green pay for a creature spell of mana value 4", () =>
        withTemporaryDefinitionAsync(SEER, async () =>
            withTemporaryDefinitionAsync(BIG, async () => {
                const stub = pending(BIG, { X: 3, G: 1 });
                await tap(stub.ctx);
                const state = stub.state();
                expect(state.pendingCast).toBeUndefined();
                expect(state.stack).toHaveLength(1);
                expect(state.players[0].restrictedMana).toBeUndefined();
            })
        ));

    it("the same four do not pay for mana value 3, and undoing the tap takes all four back", () =>
        withTemporaryDefinitionAsync(SEER, async () =>
            withTemporaryDefinitionAsync(SMALL, async () => {
                const stub = pending(SMALL, { X: 2, G: 1 });
                await tap(stub.ctx);
                expect(stub.state().pendingCast).toBeDefined();
                expect(stub.state().players[0].restrictedMana).toEqual([
                    expect.objectContaining({
                        color: "G",
                        amount: 4,
                        restriction: "creature-spell-mv4-or-x",
                    }),
                ]);
                await runMutation(
                    untapForPayment as unknown as Handler<
                        Record<string, unknown>,
                        void
                    >,
                    stub.ctx,
                    {
                        gameId: GAME_ID,
                        playerId: "p1",
                        cardInstanceId: "seer",
                    }
                );
                const me = stub.state().players[0];
                expect(me.restrictedMana).toBeUndefined();
                expect(me.battlefield[0]!.isTapped).toBe(false);
            })
        ));
});

describe("undoing a counted tap whose count has since fallen to 0 (CR 106.4)", () => {
    // A lone chooser: at power 0 it offers no option, so only the snapshot of
    // what it produced can say what the undo takes back.
    const LONE: CardDefinition = {
        ...SEER,
        id: "test-14032-pay-lone",
        activatedAbilities: [SEER.activatedAbilities![1]!],
    };

    it("takes the mana back and untaps the source", () =>
        withTemporaryDefinitionAsync(LONE, async () => {
            const seer = makeInstance(LONE.id, {
                id: "seer",
                controllerId: "p1",
                ownerId: "p1",
                isTapped: true,
                chosenMana: { G: 2 },
                counters: { "-1/-1": 1 },
            });
            const stub = makeMutationCtx("p1", [
                gameStateSeed(
                    makeState({
                        players: [
                            makePlayer("p1", {
                                battlefield: [seer],
                                restrictedMana: [
                                    {
                                        color: "G",
                                        amount: 2,
                                        restriction: "creature-spell-mv4-or-x",
                                    },
                                ],
                            }),
                            makePlayer("p2"),
                        ],
                        activePlayerId: "p1",
                        priorityPlayerId: "p1",
                    })
                ),
            ]);
            await runMutation(
                tapUntap as unknown as Handler<Record<string, unknown>, void>,
                stub.ctx,
                { gameId: GAME_ID, playerId: "p1", cardInstanceId: "seer" }
            );
            const me = stub.state().players[0];
            expect(me.battlefield[0]!.isTapped).toBe(false);
            expect(me.battlefield[0]!.chosenMana).toBeUndefined();
            expect(me.restrictedMana).toBeUndefined();
        }));
});
