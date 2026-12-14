// C14 — green cards, split by colour per ADR 0043. The registry's
// `import * as c14 from "./sets/c14/index.cards"` re-exports this module.
// Cards are classified by the colour identity of their mana cost (CR 202.2):
// lands and colourless artifacts (no coloured cost) live in colorless.ts.
import { defineCard } from "../../../../convex/cards/types";

// Titania, Protector of Argoth — {3}{G}{G} Legendary Creature. "When Titania
// enters, return target land card from your graveyard to the battlefield.
// Whenever a land you control is put into a graveyard from the battlefield,
// create a 5/3 green Elemental creature token." (CR 603.6a ETB + CR 603.6c /
// 603.10 leaves-the-battlefield trigger.)
//
// CR 603.3d — "target land card from YOUR graveyard" is a real announced
// target, chosen as the ETB goes on the stack; the reanimation is `moveZone`
// on that target.
const TITANIA_ID = "224d904a-5972-4152-878a-9a922e7a55b6";

export const titaniaProtectorOfArgoth = defineCard(() => ({
    id: TITANIA_ID,
    name: "Titania, Protector of Argoth",
    rarity: "mythic",
    oracleText:
        "When Titania enters, return target land card from your graveyard to the battlefield.\nWhenever a land you control is put into a graveyard from the battlefield, create a 5/3 green Elemental creature token.",
    manaCost: { X: 3, G: 2 },
    types: ["Creature"],
    supertypes: ["Legendary"],
    subtypes: ["Elemental"],
    power: 5,
    toughness: 3,
    triggerDescriptors: [
        {
            id: "titania-etb-return-land",
            oracleText:
                "When Titania enters, return target land card from your graveyard to the battlefield.",
            head: { kind: "entered", scope: "self" },
            targetRequirement: {
                type: ["Land"],
                count: 1,
                zone: "graveyard",
                controller: "you",
            },
            effects: [
                {
                    op: "moveZone",
                    target: { target: 0 },
                    to: "battlefield",
                },
            ],
        },
        {
            id: "titania-land-dies-elemental",
            oracleText:
                "Whenever a land you control is put into a graveyard from the battlefield, create a 5/3 green Elemental creature token.",
            head: {
                kind: "left-to-graveyard",
                scope: "yours",
                filter: { types: ["Land"] },
            },
            effects: [
                {
                    op: "createToken",
                    controller: "controller",
                    token: {
                        name: "Elemental",
                        types: ["Creature"],
                        subtypes: ["Elemental"],
                        colors: ["G"],
                        power: 5,
                        toughness: 3,
                    },
                },
            ],
        },
    ],
}));
