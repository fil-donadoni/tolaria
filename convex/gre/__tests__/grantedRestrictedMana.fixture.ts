// A set-wide mana grant with a spending restriction (CR 106.6, CR 113.1a), in
// the shape the Oracle compiler emits for "Frogs you control have "{T}: Add {G}
// or {U}. Spend this mana only to cast a creature spell.""

import type { CardDefinition } from "../../cards/types";

const QUOTE =
    "{T}: Add {G} or {U}. Spend this mana only to cast a creature spell.";

/** Grants the restricted ability to every Frog its controller controls; not a
 *  Frog itself, so it never makes mana of its own. */
export const GRANTER: CardDefinition = {
    id: "test-14675-granter",
    name: "Frog Granter",
    rarity: "rare",
    oracleText: `Frogs you control have "${QUOTE}"`,
    manaCost: { X: 1, G: 1, U: 1 },
    types: ["Enchantment"],
    compiledStaticEffects: [
        {
            kind: "activated-grant",
            filter: {
                types: ["Creature"],
                subtypes: ["Frog"],
                controllerRelation: "you",
            },
            abilityId: "frog-granter-granted",
        },
    ],
    grantTemplates: [
        {
            id: "frog-granter-granted",
            oracleText: QUOTE,
            cost: { tap: true },
            useStack: false,
            manaChoices: [{ G: 1 }, { U: 1 }],
            manaRestriction: "creature-spell",
        },
    ],
};

/** A Frog with no ability of its own. */
export const FROG: CardDefinition = {
    id: "test-14675-frog",
    name: "Plain Frog",
    rarity: "common",
    oracleText: "",
    manaCost: { G: 1 },
    types: ["Creature"],
    subtypes: ["Frog"],
    power: 1,
    toughness: 1,
};

/** A Frog whose own, unrestricted ability makes the same {G}. */
export const MANA_FROG: CardDefinition = {
    ...FROG,
    id: "test-14675-mana-frog",
    name: "Mana Frog",
    oracleText: "{T}: Add {G}.",
    activatedAbilities: [
        {
            id: "mana-frog-mana",
            oracleText: "{T}: Add {G}.",
            cost: { tap: true },
            useStack: false,
            manaProduced: { G: 1 },
        },
    ],
};

export const CREATURE_SPELL: CardDefinition = {
    ...FROG,
    id: "test-14675-creature-spell",
    name: "One-Mana Creature",
    subtypes: ["Bear"],
};

export const NONCREATURE_SPELL: CardDefinition = {
    id: "test-14675-noncreature-spell",
    name: "One-Mana Artifact",
    rarity: "common",
    oracleText: "",
    manaCost: { G: 1 },
    types: ["Artifact"],
};

export const GRANTED_MANA_DEFINITIONS: readonly CardDefinition[] = [
    GRANTER,
    FROG,
    MANA_FROG,
    CREATURE_SPELL,
    NONCREATURE_SPELL,
];
