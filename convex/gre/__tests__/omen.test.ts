// The OMEN inset spell (CR 721): cast exactly like an Adventure (CR 721.3,
// 721.3a, 721.3b), resolved differently (CR 721.3d) — the card is shuffled
// into its owner's library, with no permission to cast it again.
//
// The card is the synthetic Omen of `omenProbe.fixture.ts`.

import { describe, expect, it } from "vitest";
import { insetSpellDefinitionId } from "../../cards/insetSpell";
import { projectPublicState } from "../../gameProjections";
import { adventureCastOptionFor } from "../adventure";
import { applyCastModeCharacteristics } from "../castMode";
import { NO_BOARD_LAYER_VIEW } from "../layers";
import { resolveTopOfStack } from "../state";
import type { GameState, StackItem } from "../state";
import { OMEN_ID, omenPosition, withOmen } from "./fixtures/omenProbe.fixture";

/** The stack item a committed Omen cast produces, built the way every commit
 *  site in `game.ts` builds one. */
function pushOmen(state: GameState): StackItem {
    const player = state.players[0];
    const card = player.hand.splice(
        player.hand.findIndex((c) => c.id === "omen"),
        1
    )[0];
    const altCostId = adventureCastOptionFor(card)!.id;
    const item: StackItem = {
        ...card,
        zone: "stack",
        castById: "p1",
        targets: [{ type: "permanent", id: "giant" }],
    };
    applyCastModeCharacteristics(NO_BOARD_LAYER_VIEW, item, altCostId);
    state.stack.push(item);
    return item;
}

describe("CR 721.3 / 721.3b — an Omen is cast like an Adventure", () => {
    it("offers the Omen cast option and puts the twin on the stack", () => {
        withOmen(() => {
            const state = omenPosition();
            expect(
                adventureCastOptionFor(state.players[0].hand[0])
            ).toBeDefined();
            const item = pushOmen(state);
            expect((item.card as { id: string }).id).toBe(
                insetSpellDefinitionId(OMEN_ID, "omen")
            );
            expect(item.subtypes).toEqual(["Omen"]);
        });
    });
});

describe("CR 721.3d — a RESOLVED Omen is shuffled into its owner's library", () => {
    it("ends in the library as the Omen card, never in exile or the graveyard", () => {
        withOmen(() => {
            const state = omenPosition();
            pushOmen(state);
            resolveTopOfStack(state);

            // The Omen half did what it says.
            expect(state.players[1].hand.map((c) => c.id)).toEqual(["giant"]);

            const p1 = state.players[0];
            expect(p1.exile).toHaveLength(0);
            expect(p1.graveyard).toHaveLength(0);
            expect(p1.library).toHaveLength(4);
            const card = p1.library.find((c) => c.id === "omen")!;
            expect(card.zone).toBe("library");
            // CR 721.4 — off the stack it has only its normal characteristics.
            expect((card.card as { id: string }).id).toBe(OMEN_ID);
            expect(card.adventureOf).toBeUndefined();
            // No CR 716.3d permission rides along.
            expect(card.castableFromExileBy).toBeUndefined();
            expect(card.castFromExileNotAsAdventure).toBeUndefined();

            // SURFACE: the client sees a four-card library and an empty exile.
            const projected = projectPublicState(state, 1, "p1");
            expect(projected.players[0].exile).toHaveLength(0);
            expect(projected.players[0].library.count).toBe(4);
        });
    });

    it("sends a COUNTERED Omen to the graveyard as the Omen card", () => {
        withOmen(() => {
            const state = omenPosition();
            pushOmen(state);
            // Fizzle it by removing the only legal target (CR 608.2b).
            state.players[1].battlefield = [];
            resolveTopOfStack(state);

            const p1 = state.players[0];
            expect(p1.library).toHaveLength(3);
            expect(p1.exile).toHaveLength(0);
            expect(
                p1.graveyard.map((c) => (c.card as { id: string }).id)
            ).toEqual([OMEN_ID]);
        });
    });
});
