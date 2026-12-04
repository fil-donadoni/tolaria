// MSH — white cards, split by colour per ADR 0043. The registry's
// `import * as msh from "./sets/msh/index.cards"` re-exports this module.
// Cards are classified by the colour identity of their mana cost (CR 202.2):
// lands and colourless artifacts (no coloured cost) live in colorless.ts.

import { defineCard, AURA_AFFECTS_HOST, PERMANENT_TYPES } from "../../types";
import { enteredTrigger } from "../../abilities/triggers/enteredTrigger";
import { attacksOrBlocksTrigger } from "../../abilities/triggers/attacksOrBlocksTrigger";

// Night Nurse, Healer of Heroes — {1}{W} Legendary Creature — Human Doctor
// Hero, 2/1. "Flash, lifelink. When Night Nurse enters, choose target
// permanent card in your graveyard that was put there from anywhere this
// turn. Return it to your hand." (CR 702.8 flash, CR 702.15 lifelink, CR
// 603.6a ETB, CR 115.1 target.) "Permanent card" = the six permanent card
// types (CR 110.4a via `PERMANENT_TYPES`); `zone: "graveyard"` +
// `controller: "you"` = "in YOUR graveyard"; `putIntoGraveyardThisTurn` is the
// per-card stamp filter (issue #7209, CR 400.7) written on every path into a
// graveyard. The trigger is a real target (CR 115.1), so the card is
// re-checked on resolution (CR 608.2b) and a stamp-less card fizzles it.
//
// hand-tail: Choose target permanent card in your graveyard that was put there from anywhere this turn (#7242)
export const nightNurseHealerOfHeroes = defineCard(() => ({
    id: "3199907b-9f24-4554-942a-8ab5a7701717",
    rarity: "uncommon",
    name: "Night Nurse, Healer of Heroes",
    oracleText:
        "Flash\nLifelink\nWhen Night Nurse enters, choose target permanent card in your graveyard that was put there from anywhere this turn. Return it to your hand.",
    manaCost: { X: 1, W: 1 },
    types: ["Creature"],
    supertypes: ["Legendary"],
    subtypes: ["Human", "Doctor", "Hero"],
    power: 2,
    toughness: 1,
    staticAbilities: ["flash", "lifelink"],
    triggeredAbilities: [
        enteredTrigger({
            id: "night-nurse-etb",
            oracleText:
                "When Night Nurse enters, choose target permanent card in your graveyard that was put there from anywhere this turn. Return it to your hand.",
            scope: "self",
            targetRequirement: {
                type: [...PERMANENT_TYPES],
                count: 1,
                zone: "graveyard",
                controller: "you",
                putIntoGraveyardThisTurn: true,
            },
            effects: [{ op: "moveZone", target: { target: 0 }, to: "hand" }],
        }),
    ],
}));

// Super-Soldier Serum — {1}{W} Enchantment — Aura. "Enchant creature /
// Enchanted creature gets +2/+2, has first strike and vigilance, and is a
// legendary Soldier in addition to its other types. / Whenever enchanted
// creature attacks or blocks, attach any number of target Equipment you
// control to it." (CR 303.4b the host; CR 613.1d layer 4 additive type
// change, CR 205.3 subtype / CR 205.4a supertype; CR 613.4c layer 7c P/T,
// CR 613.1f layer 6 keywords; CR 508.3a + CR 509.3a attacks-or-blocks;
// CR 601.2c "any number of" accepts zero; CR 701.3a attach.)
//
// Statics are the shipped Aura-host shapes (`AURA_AFFECTS_HOST`). The trigger
// is the generic `attacksOrBlocksTrigger` at `scope: "host"`, naming the
// creature the firing is for as `$event.combatant` (the host, "it"). The
// open-ended Equipment target group is read by `forEach { set: "targets" }`
// and each one goes through the generic `attach` Op's `attachment` mover
// (CR 701.3b legality is checked at resolution: a non-creature host or a
// non-Equipment does nothing).
//
// hand-tail: Enchanted creature gets +2/+2, has first strike and vigilance, and is a legendary Soldier in addition to its other types. (#10599)
// hand-tail: Attach any number of target Equipment you control to it. (#10599)
export const superSoldierSerum = defineCard(() => ({
    id: "845b0be1-4f85-4a8c-8205-dc85c8cf9a61",
    rarity: "uncommon",
    name: "Super-Soldier Serum",
    oracleText:
        "Enchant creature\nEnchanted creature gets +2/+2, has first strike and vigilance, and is a legendary Soldier in addition to its other types.\nWhenever enchanted creature attacks or blocks, attach any number of target Equipment you control to it.",
    manaCost: { X: 1, W: 1 },
    types: ["Enchantment"],
    subtypes: ["Aura"],
    // CR 303.4a — "Enchant creature": the Aura spell targets any creature.
    targetRequirement: { type: "Creature", count: 1 },
    staticEffects: [
        { kind: "pt-buff", applies: AURA_AFFECTS_HOST, power: 2, toughness: 2 },
        {
            kind: "keyword-grant",
            applies: AURA_AFFECTS_HOST,
            keyword: "first strike",
        },
        {
            kind: "keyword-grant",
            applies: AURA_AFFECTS_HOST,
            keyword: "vigilance",
        },
        {
            kind: "supertype-set",
            applies: AURA_AFFECTS_HOST,
            add: ["Legendary"],
        },
        {
            kind: "subtype-add",
            applies: AURA_AFFECTS_HOST,
            subtypes: ["Soldier"],
        },
    ],
    triggeredAbilities: [
        attacksOrBlocksTrigger({
            id: "super-soldier-serum-attach",
            oracleText:
                "Whenever enchanted creature attacks or blocks, attach any number of target Equipment you control to it.",
            scope: "host",
            targetRequirement: {
                type: "Artifact",
                count: { min: 0 },
                controller: "you",
                subtypeFilter: "Equipment",
            },
            effects: [
                {
                    op: "forEach",
                    select: { set: "targets" },
                    effects: [
                        {
                            op: "attach",
                            target: { ref: "$event.combatant" },
                            attachment: { ref: "$each" },
                        },
                    ],
                },
            ],
        }),
    ],
}));
