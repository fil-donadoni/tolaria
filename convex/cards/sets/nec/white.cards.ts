// NEC — white cards, split by colour per ADR 0043. The registry's
// `import * as nec from "./sets/nec/index.cards"` re-exports this module.
// Cards are classified by the colour identity of their mana cost (CR 202.2):
// lands and colourless artifacts (no coloured cost) live in colorless.ts.

import { defineCard } from "../../types";
import {
    enchantedPermanentIsVehicle,
    makeVehicle,
} from "../../abilities/vehicle";

// Swift Reconfiguration — {W} Enchantment — Aura (NEC 10, Vintage Cube, issue
// #7252). "Flash" is a registry-implemented `staticAbilities` keyword (CR 702.8a).
// "Enchant creature or Vehicle" is a type-or-subtype union (CR 702.5a, issue
// #8230): `targetRequirement.typeOrSubtypeFilter` offers the host set and the
// derived `EnchantRestriction.typeOrSubtype` keeps the Aura on a host that stops
// being a creature but is a Vehicle (CR 704.5m). The static clause is
// `enchantedPermanentIsVehicle` (issue #7212): Layer 4 type/subtype rewrite plus
// the Layer 6 crew 5 keyword and ability (CR 301.7, 702.122a, 205.1a, 613.1d).
// hand-tail: Enchanted permanent is a Vehicle artifact with crew N and it loses all other card types (#7252)
export const swiftReconfiguration = defineCard(() => ({
    id: "975dcfab-0281-4fee-92aa-021ea6c524c7", // NEC 10
    rarity: "rare",
    name: "Swift Reconfiguration",
    oracleText:
        "Flash\nEnchant creature or Vehicle\nEnchanted permanent is a Vehicle artifact with crew 5 and it loses all other card types. (It's not a creature unless it's crewed.)",
    manaCost: { W: 1 },
    types: ["Enchantment"],
    subtypes: ["Aura"],
    staticAbilities: ["flash"],
    targetRequirement: {
        type: ["Creature", "Artifact"],
        count: 1,
        typeOrSubtypeFilter: { types: ["Creature"], subtypes: ["Vehicle"] },
    },
    ...enchantedPermanentIsVehicle({ name: "Swift Reconfiguration", crew: 5 }),
}));

// Parhelion II — {6}{W}{W} Legendary Artifact — Vehicle (NEC 87, issue #11597).
// Crew 4 is `makeVehicle`'s (CR 702.122a, 301.7). The attack trigger is the
// plain `createToken` Op with `entersAttacking` and NO `entersTapped`: the
// printed text says "that are attacking", not "tapped and attacking" (CR 508.4 —
// the tokens are put onto the battlefield attacking, never declared as
// attackers, so attack triggers do not fire for them; vigilance keeps them
// untapped). The attack-target choice is the shared as-enters funnel.
// hand-tail: Whenever {self} attacks, create two 4/4 white Angel creature tokens with flying and vigilance that are attacking. (#11597)
export const parhelionII = defineCard(() =>
    makeVehicle({
        id: "871279e6-9a59-470e-8acc-fd5fe4fda5b3", // NEC 87
        name: "Parhelion II",
        rarity: "mythic",
        manaCost: { generic: 6, W: 2 },
        supertypes: ["Legendary"],
        oracleText:
            "Flying, first strike, vigilance\nWhenever Parhelion II attacks, create two 4/4 white Angel creature tokens with flying and vigilance that are attacking.\nCrew 4 (Tap any number of creatures you control with total power 4 or more: This Vehicle becomes an artifact creature until end of turn.)",
        power: 5,
        toughness: 5,
        crew: 4,
        staticAbilities: ["flying", "first strike", "vigilance"],
        triggerDescriptors: [
            {
                id: "parhelion-ii-attack-angels",
                oracleText:
                    "Whenever Parhelion II attacks, create two 4/4 white Angel creature tokens with flying and vigilance that are attacking.",
                head: { kind: "attacks", scope: "self" },
                effects: [
                    {
                        op: "createToken",
                        token: {
                            name: "Angel",
                            types: ["Creature"],
                            subtypes: ["Angel"],
                            power: 4,
                            toughness: 4,
                            colors: ["W"],
                            staticAbilities: ["flying", "vigilance"],
                            entersAttacking: true,
                        },
                        controller: "controller",
                        count: 2,
                    },
                ],
            },
        ],
    })
);
