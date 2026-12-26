// SOS (Secrets of Strixhaven) — colorless cards, split by colour per ADR 0043. The
// registry's `import * as sos from "./sets/sos/index.cards"` resolves through
// sos/index.cards.ts. Cards are classified by the colour identity of their mana
// cost (CR 202.2): lands and colourless artifacts (no coloured cost) live in
// colorless.ts.

import { defineCard } from "../../types";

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
//   activation while it is already a creature does nothing.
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
    triggerGrantDescriptors: [
        {
            id: "great-hall-of-the-biblioplex-granted-pump",
            oracleText:
                "Whenever you cast an instant or sorcery spell, this creature gets +1/+0 until end of turn.",
            head: {
                kind: "spell-cast",
                scope: "you",
                filter: { types: ["Instant", "Sorcery"] },
            },
            effects: [
                {
                    op: "pump",
                    target: { ref: "$source" },
                    power: 1,
                    toughness: 0,
                    duration: { phase: "end-of-turn" },
                },
            ],
        },
    ],
}));

// Petrified Hamlet — the Pithing-Needle land. DSL-first (ADR 0045), no new Op
// (the engine half is issue #13412):
// - "When this land enters, choose a land card name." is `nameCard` with
//   `nameRestriction: "land-only"` (CR 201.4a) and `recordOnSource` (CR 607.2d):
//   the answer lands on the source's `chosenName`, the field both linked
//   abilities below read.
// - "Activated abilities of sources with the chosen name can't be activated
//   unless they're mana abilities." is Pithing Needle's `activation-restriction`
//   (CR 602.5) with the mana-ability exemption (CR 605.1a).
// - 'Lands with the chosen name have "{T}: Add {C}."' is an `activated-grant`
//   (CR 613.1f, layer 6) over the `nameChosenBySource` filter (CR 709.4a); the
//   granted ability is a mana ability, so `useStack: false` (CR 605.3b).
// hand-tail: When this land enters, choose a land card name. (#11587)
export const petrifiedHamlet = defineCard(() => ({
    id: "355dd460-b0e9-41f2-a058-b7f7e39ac387",
    name: "Petrified Hamlet",
    rarity: "rare",
    oracleText:
        "When this land enters, choose a land card name.\nActivated abilities of sources with the chosen name can't be activated unless they're mana abilities.\nLands with the chosen name have \"{T}: Add {C}.\"\n{T}: Add {C}.",
    manaCost: {},
    types: ["Land"],
    activatedAbilities: [
        {
            id: "petrified-hamlet-mana",
            oracleText: "{T}: Add {C}.",
            cost: { tap: true },
            useStack: false,
            manaProduced: { C: 1 },
        },
    ],
    triggerDescriptors: [
        {
            id: "petrified-hamlet-choose-name",
            oracleText: "When this land enters, choose a land card name.",
            head: { kind: "entered", scope: "self" },
            effects: [
                {
                    op: "nameCard",
                    player: "controller",
                    prompt: "Choose a land card name.",
                    bind: "$named",
                    nameRestriction: "land-only",
                    recordOnSource: true,
                },
            ],
        },
    ],
    grantTemplates: [
        {
            id: "petrified-hamlet-granted-mana",
            oracleText: "{T}: Add {C}.",
            cost: { tap: true },
            useStack: false,
            manaProduced: { C: 1 },
        },
    ],
    compiledStaticEffects: [
        {
            kind: "activation-restriction",
            id: "petrified-hamlet-name-activation-lock",
            oracleText:
                "Activated abilities of sources with the chosen name can't be activated unless they're mana abilities.",
            exemptManaAbilities: true,
            sourcesNamed: "chosen-name",
        },
        {
            kind: "activated-grant",
            abilityId: "petrified-hamlet-granted-mana",
            filter: { types: "Land", nameChosenBySource: true },
        },
    ],
}));

// Together as One — {6} Sorcery (SOS rare, issue #14365). "Converge — Target
// player draws X cards, {self} deals X damage to any target, and you gain X
// life, where X is the number of colors of mana spent to cast this spell."
// Converge is an ability word (CR 207.2c, no rules meaning of its own):
// `noteManaSpent: true` records the mana paid and `{ colorsSpentToCast: true }`
// folds it to a distinct-colour count (CR 105.1 — colorless never counts), the
// Prismatic Ending value (issue #7211). Two independent target groups (CR
// 601.2c): slot 0 the player who draws, slot 1 "any target" for the damage; a
// slot that became illegal is skipped while the rest resolves (CR 608.2b).
// Damage source defaults to the resolving spell itself.
// hand-tail: Converge — Target player draws X cards, {self} deals X damage to any target, and you gain X life, where X is the number of colors of mana spent to cast this spell. (#14365)
export const togetherAsOne = defineCard(() => ({
    id: "ac2a8a66-e38c-42ab-83e1-d2d99ee48861",
    rarity: "rare",
    name: "Together as One",
    oracleText:
        "Converge — Target player draws X cards, Together as One deals X damage to any target, and you gain X life, where X is the number of colors of mana spent to cast this spell.",
    manaCost: { X: 6 },
    types: ["Sorcery"],
    noteManaSpent: true,
    targetRequirement: { type: "player", count: 1 },
    additionalTargetRequirements: [{ type: "any", count: 1 }],
    effects: [
        {
            op: "draw",
            player: { target: 0 },
            count: { colorsSpentToCast: true },
        },
        {
            op: "dealDamage",
            amount: { colorsSpentToCast: true },
            to: { target: 1 },
        },
        {
            op: "gainLife",
            player: "controller",
            amount: { colorsSpentToCast: true },
        },
    ],
}));
