// GRN — red cards, split by colour per ADR 0043. The registry's
// `import * as grn from "./sets/grn/index.cards"` re-exports this module.
// Cards are classified by the colour identity of their mana cost (CR 202.2).

import { defineCard } from "../../types";

// Arclight Phoenix — {3}{R} Creature — Phoenix 3/2 (GRN 91, issue #11604,
// parent PRD #11557).
// "Flying, haste\nAt the beginning of combat on your turn, if you've cast
// three or more instant and sorcery spells this turn, return this card from
// your graveyard to the battlefield."
//   * The ability functions from the graveyard (CR 113.6m): a `zone:
//     "graveyard"` phase head, `scope: "your"` (CR 507.1, your turn only).
//   * "If you've cast three or more instant and sorcery spells this turn" is
//     an intervening-if (CR 603.4), re-checked as the ability resolves. It
//     reads the controller's per-type cast tally (CR 601.2i, 205.2b): the
//     instant and sorcery entries summed (`includeTypes`); a card is never
//     both, so no spell counts twice.
//   * "this card" is the Phoenix itself, so it returns from the graveyard
//     only while that card is still there (`self-in-graveyard` is the zone
//     scan's own check, repeated by the resolution re-check below).
// hand-tail: At the beginning of combat on your turn, if you've cast three or more instant and sorcery spells this turn, return this card from your graveyard to the battlefield. (#11604)
export const arclightPhoenix = defineCard(() => ({
    id: "787de9ce-02c5-4a17-a88b-d38e83dbeb0b", // GRN 91
    rarity: "mythic",
    name: "Arclight Phoenix",
    oracleText:
        "Flying, haste\nAt the beginning of combat on your turn, if you've cast three or more instant and sorcery spells this turn, return this card from your graveyard to the battlefield.",
    manaCost: { X: 3, R: 1 },
    types: ["Creature"],
    subtypes: ["Phoenix"],
    power: 3,
    toughness: 2,
    staticAbilities: ["flying", "haste"],
    triggerDescriptors: [
        {
            id: "arclight-phoenix-combat-return",
            oracleText:
                "At the beginning of combat on your turn, if you've cast three or more instant and sorcery spells this turn, return this card from your graveyard to the battlefield.",
            head: {
                kind: "phase",
                phase: "BEGINNING_OF_COMBAT",
                scope: "your",
            },
            zone: "graveyard",
            condition: {
                kind: "spells-cast-this-turn",
                atLeast: 3,
                includeTypes: ["Instant", "Sorcery"],
            },
            effects: [
                {
                    op: "moveZone",
                    target: { ref: "$source" },
                    to: "battlefield",
                },
            ],
        },
    ],
}));
