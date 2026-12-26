// Secluded Courtyard (issue #14789, CR 106.6): the mana keyed on the creature
// type the land chose pays for an ACTIVATED ABILITY of a creature of that type,
// through the real payment mutation, and for no other creature's.

import { describe, expect, it } from "vitest";
import { buildPendingActivation, tapForActivationPayment } from "../game";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../cards/__tests__/setup.helper";
import { withTemporaryDefinitionAsync } from "../cards/registry";
import type { CardDefinition } from "../cards/types";
import type { Id } from "../_generated/dataModel";
import {
    gameStateSeed,
    makeMutationCtx,
    runMutation,
    type Handler,
} from "./gameMutationHarness.fixture";

const COURTYARD = "0539b1a5-8704-476f-ba1f-2fe01190e157";
/** Option 0 = {C}; 1-5 = the restricted ability's {W}{U}{B}{R}{G}. */
const GREEN = 5;

const ELF: CardDefinition = {
    id: "test-courtyard-elf",
    name: "Test Courtyard Elf",
    rarity: "common",
    manaCost: { G: 1 },
    types: ["Creature"],
    subtypes: ["Elf"],
    power: 1,
    toughness: 1,
    activatedAbilities: [
        {
            id: "test-courtyard-elf-draw",
            oracleText: "{G}: Draw a card.",
            cost: { mana: { G: 1 } },
            useStack: true,
            effects: [{ op: "draw", player: "controller", count: 1 }],
        },
    ],
};

const activate = (chosen: string) =>
    withTemporaryDefinitionAsync(ELF, async () => {
        const mine = { controllerId: "p1", ownerId: "p1" };
        const ability = ELF.activatedAbilities![0];
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [
                        makeInstance(COURTYARD, {
                            id: "land",
                            chosenSubtypes: [chosen],
                            ...mine,
                        }),
                        makeInstance(ELF.id, { id: "elf", ...mine }),
                    ],
                }),
                makePlayer("p2"),
            ],
            activePlayerId: "p1",
            priorityPlayerId: "p1",
            phase: "PRECOMBAT_MAIN",
        });
        state.pendingActivation = buildPendingActivation({
            playerId: "p1",
            cardInstanceId: "elf",
            abilityId: ability.id,
            ability,
            manaCost: { G: 1 },
        });
        const stub = makeMutationCtx("p1", [gameStateSeed(state)]);
        await runMutation(
            tapForActivationPayment as unknown as Handler<
                Record<string, unknown>,
                void
            >,
            stub.ctx,
            {
                gameId: "game-1" as Id<"games">,
                playerId: "p1",
                cardInstanceId: "land",
                manaChoiceIndex: GREEN,
            }
        );
        return stub.state();
    });

describe("Secluded Courtyard's mana and an activated ability (CR 106.6)", () => {
    it("pays for an ability of a creature of the chosen type", async () => {
        const state = await activate("Elf");
        expect(state.pendingActivation).toBeUndefined();
        expect(state.stack).toHaveLength(1);
        expect(state.players[0].restrictedMana).toBeUndefined();
    });

    it("does not pay for an ability of a creature of another type", async () => {
        const state = await activate("Goblin");
        expect(state.pendingActivation).toBeDefined();
        expect(state.stack).toHaveLength(0);
        expect(state.players[0].restrictedMana).toEqual([
            {
                color: "G",
                amount: 1,
                restriction: "chosen-type-creature-spell-or-ability",
                chosenCreatureType: "Goblin",
            },
        ]);
    });
});
