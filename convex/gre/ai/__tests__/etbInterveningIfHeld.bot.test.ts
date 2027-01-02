// A held creature's enters ability gated by an intervening "if" (CR 603.4):
// "When this creature enters, if you control another Elf, create a 1/1 Elf".
// The condition is checked as the creature enters (CR 603.6a), on the board
// the cast leaves behind — so the hand term reads the gate on that board,
// and a trigger that cannot fire there is worth nothing in hand. Before, the
// token was priced whatever the board, the held card read above the body it
// casts into, and the Bot never cast it (the Bot Gap
// `never-chosen › Creature › createToken`).

import { describe, expect, it } from "vitest";
import { withTemporaryDefinition } from "../../../cards/registry";
import type { CardDefinition } from "../../../cards/types";
import { dslLatentPiecesById } from "../../cardValue";
import { handLatentLens } from "../../evaluate";
import { buildBotReachState, playBotReach } from "../botReach";

/** A two-mana 2/2 Elf whose enters ability makes a 1/1 Elf token only while
 *  its controller controls another Elf. */
const GATED_ELF = {
    id: "test-gated-elf-token-maker",
    name: "Gated Elf Token Maker",
    types: ["Creature"],
    subtypes: ["Elf", "Warrior"],
    manaCost: { X: 1, G: 1 },
    power: 2,
    toughness: 2,
    oracleText:
        "When this creature enters, if you control another Elf, create a 1/1 green Elf Warrior creature token.",
    triggerDescriptors: [
        {
            id: "test-gated-elf-token-maker-trigger",
            oracleText:
                "When this creature enters, if you control another Elf, create a 1/1 green Elf Warrior creature token.",
            head: { kind: "entered", scope: "self" },
            condition: {
                kind: "controls",
                filter: { subtypes: ["Elf"], excludeSource: true },
                atLeast: 1,
            },
            effects: [
                {
                    op: "createToken",
                    token: {
                        name: "Elf Warrior",
                        types: ["Creature"],
                        subtypes: ["Elf", "Warrior"],
                        power: 1,
                        toughness: 1,
                        colors: ["G"],
                    },
                    controller: "controller",
                },
            ],
        },
    ],
} as unknown as CardDefinition;

/** The held card's ability worth, read on the reach position — with, when
 *  `withElf`, another Elf already on its holder's battlefield. */
function heldAbilityWorth(withElf: boolean): number {
    const { state, holderId, instanceId } = buildBotReachState(GATED_ELF, 0);
    const holder = state.players.find((p) => p.id === holderId)!;
    const card = holder.hand.find((c) => c.id === instanceId)!;
    if (withElf) {
        holder.battlefield.push({
            ...card,
            id: `${card.id}-other-elf`,
            zone: "battlefield",
        });
    }
    const lens = handLatentLens(state, holderId, card);
    return dslLatentPiecesById(GATED_ELF.id, lens).dslAbilityValue ?? 0;
}

describe("a held creature's intervening-if enters ability (CR 603.4, CR 603.6a)", () => {
    it("is worth nothing in hand on a board where its condition fails", () => {
        withTemporaryDefinition(GATED_ELF, () => {
            expect(heldAbilityWorth(false)).toBe(0);
        });
    });

    it("keeps its worth on a board where its condition holds", () => {
        withTemporaryDefinition(GATED_ELF, () => {
            expect(heldAbilityWorth(true)).toBeGreaterThan(0);
        });
    });

    it("is cast as the body it is when the condition cannot hold", () => {
        withTemporaryDefinition(GATED_ELF, () => {
            expect(playBotReach(GATED_ELF)).toEqual({ outcome: "played" });
        });
    });
});
