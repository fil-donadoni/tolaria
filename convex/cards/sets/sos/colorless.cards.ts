// SOS (Secrets of Strixhaven) — colorless cards, split by colour per ADR 0043. The
// registry's `import * as sos from "./sets/sos/index.cards"` resolves through
// sos/index.cards.ts. Cards are classified by the colour identity of their mana
// cost (CR 202.2): lands and colourless artifacts (no coloured cost) live in
// colorless.ts.

import { defineCard } from "../../types";
import { spellCastTrigger } from "../../abilities/triggers/spellCastTrigger";

// Great Hall of the Biblioplex — the Strixhaven manland that animates for good.
// DSL-first (ADR 0045), no new Op:
// - "{T}, Pay 1 life: Add one mana of any color. Spend this mana only to cast
//   an instant or sorcery spell." is the compiled mana-ability grammar
//   (`manaRestriction: "instant-or-sorcery-spell"`, CR 106.6).
// - "If this land isn't a creature, it becomes a 2/4 Wizard creature with
//   '<trigger>'. It's still a land." has NO duration (CR 611.2a, the effect
//   lasts as long as the land stays on the battlefield): the `animate` Op adds
//   Creature on top of Land (CR 205.1b) and sets base 2/4, then
//   `grantAbility { grantedTriggeredId }` hands it the template below
//   (CR 603.2). The `if` reads the land's CURRENT types, so a second
//   activation while it is already a creature does nothing (CR 608.2b).
// hand-tail: {5}: If this land isn't a creature, it becomes a 2/4 Wizard creature with "Whenever you cast an instant or sorcery spell, this creature gets +1/+0 until end of turn." It's still a land. (#11566)
export const greatHallOfTheBiblioplex = defineCard(() => ({
    id: "42d92674-2664-411c-b9c5-b04da7c845f4",
    name: "Great Hall of the Biblioplex",
    rarity: "rare",
    oracleText:
        "{T}: Add {C}.\n{T}, Pay 1 life: Add one mana of any color. Spend this mana only to cast an instant or sorcery spell.\n{5}: If this land isn't a creature, it becomes a 2/4 Wizard creature with \"Whenever you cast an instant or sorcery spell, this creature gets +1/+0 until end of turn.\" It's still a land.",
    manaCost: {},
    types: ["Land"],
    activatedAbilities: [
        {
            id: "great-hall-of-the-biblioplex-mana",
            oracleText: "{T}: Add {C}.",
            cost: { tap: true },
            useStack: false,
            manaProduced: { C: 1 },
        },
        {
            id: "great-hall-of-the-biblioplex-mana-2",
            oracleText:
                "{T}, Pay 1 life: Add one mana of any color. Spend this mana only to cast an instant or sorcery spell.",
            cost: { tap: true, life: 1 },
            useStack: false,
            manaChoices: [{ W: 1 }, { U: 1 }, { B: 1 }, { R: 1 }, { G: 1 }],
            manaRestriction: "instant-or-sorcery-spell",
        },
        {
            id: "great-hall-of-the-biblioplex-animate",
            oracleText:
                "{5}: If this land isn't a creature, it becomes a 2/4 Wizard creature with \"Whenever you cast an instant or sorcery spell, this creature gets +1/+0 until end of turn.\" It's still a land.",
            cost: { mana: { X: 5 } },
            useStack: true,
            animatesSelf: true,
            effects: [
                {
                    op: "if",
                    predicate: {
                        objectMatchesFilter: { ref: "$source" },
                        filter: { excludeType: "Creature" },
                    },
                    then: [
                        {
                            op: "animate",
                            target: { ref: "$source" },
                            power: 2,
                            toughness: 4,
                            subtype: "Wizard",
                        },
                        {
                            op: "grantAbility",
                            target: { ref: "$source" },
                            grantedTriggeredId:
                                "great-hall-of-the-biblioplex-granted-pump",
                        },
                    ],
                },
            ],
        },
    ],
    triggeredGrantTemplates: [
        spellCastTrigger({
            id: "great-hall-of-the-biblioplex-granted-pump",
            oracleText:
                "Whenever you cast an instant or sorcery spell, this creature gets +1/+0 until end of turn.",
            scope: "you",
            filter: { types: ["Instant", "Sorcery"] },
            effects: [
                {
                    op: "pump",
                    target: { ref: "$source" },
                    power: 1,
                    toughness: 0,
                    duration: { phase: "end-of-turn" },
                },
            ],
        }),
    ],
}));
