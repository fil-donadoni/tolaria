// FRA — multicolor cards, split by colour per ADR 0043. The registry's
// `import * as fra from "./sets/fra/index.cards"` re-exports this module.
// Cards are classified by the colour identity of their mana cost:
// lands and colourless artifacts (no coloured cost) live in colorless.ts.

import { defineCard } from "../../types";
import type { CardType, PermanentView } from "../../types";
import { empowerJaceOps } from "../../abilities/empowerJace";

// Avatar of Burgeoning Echoes — {G}{U} Creature — Avatar 2/3 (FRA, issue #7225,
// Vintage Cube). "Landfall — Whenever a land you control enters, empower Jace
// 2. / Planeswalkers you control have '[−10]: Put a +1/+1 counter on target
// creature for each land you control.'"
//
// Authored DSL-first (ADR 0045) out of shipped pieces, no new Op:
//   - the landfall half is an `entered` head (`yours`, a Land filter) splicing
//     `empowerJaceOps(2)` (CR 701.71a, `abilities/empowerJace.ts`);
//   - the second line is an `activated-grant` static whose template carries
//     `cost.loyalty` (issue #7199): CR 613.1f layer 6 puts a loyalty ability on
//     each planeswalker its controller controls, and CR 606.4 pays the cost on
//     the RECIPIENT. "For each land you control" is a battlefield `count`
//     read at resolution, so "you" is the walker's controller (the granter's
//     controller, which the grant's `applies` pins to).
// compiler-gap: "Landfall — Whenever a land you control enters, empower Jace N" (#8495)
export const avatarOfBurgeoningEchoes = defineCard(() => ({
    id: "5905995b-7a20-4602-a7cc-90aa5089a082",
    name: "Avatar of Burgeoning Echoes",
    rarity: "mythic",
    oracleText:
        'Landfall — Whenever a land you control enters, empower Jace 2. (Put two loyalty counters on a Jace token you control. If you don\'t control one, first create a blue Jace planeswalker token with "[−1]: Surveil 1" and "[−3]: Draw a card.")\nPlaneswalkers you control have "[−10]: Put a +1/+1 counter on target creature for each land you control."',
    manaCost: { G: 1, U: 1 },
    types: ["Creature"],
    subtypes: ["Avatar"],
    power: 2,
    toughness: 3,
    triggerDescriptors: [
        {
            id: "avatar-of-burgeoning-echoes-landfall",
            oracleText:
                "Landfall — Whenever a land you control enters, empower Jace 2.",
            head: {
                kind: "entered",
                scope: "yours",
                filter: { types: "Land" },
            },
            effects: empowerJaceOps(2),
        },
    ],
    staticEffects: [
        {
            kind: "activated-grant",
            applies: (target: PermanentView, source: PermanentView) =>
                target.types.includes("Planeswalker") &&
                target.controllerId === source.controllerId,
            abilityId: "avatar-of-burgeoning-echoes-minus10",
        },
    ],
    grantTemplates: [
        {
            id: "avatar-of-burgeoning-echoes-minus10",
            oracleText:
                "[−10]: Put a +1/+1 counter on target creature for each land you control.",
            cost: { loyalty: -10 },
            useStack: true,
            targetRequirement: { type: "Creature", count: 1 },
            effects: [
                {
                    op: "counters",
                    action: "add",
                    target: { target: 0 },
                    counter: "+1/+1",
                    count: {
                        count: {
                            zone: "battlefield",
                            controller: "controller",
                            filter: { type: "Land" },
                        },
                    },
                },
            ],
        },
    ],
}));

// Twinned Vision — {1}{U/R} Instant (FRA, issue #8656, modern-metagame).
// "Draw a card. If this spell wasn't cast from your hand, draw two cards
// instead. / Flashback—{1}{U/R}{U/R}, Discard a card."
//
// CR 601.2a — the branch reads the ZONE the spell was cast from (the
// `castFromZone` predicate on `StackItem.castFromZone`): a flashback cast is
// from the graveyard, so it draws two; a copy was never cast (CR 707.10), so
// the predicate reads false and it draws two as well, which is what "wasn't
// cast from your hand" says. CR 702.34a flashback, CR 701.9a discard — the flashback cost's
// discard leg joins the cast's one hand-cost picker (`FlashbackCost.discard`).
// hand-tail: "Draw a card. If this spell wasn't cast from your hand, draw two cards instead." (#8656)
export const twinnedVision = defineCard(() => ({
    id: "55f85984-0137-4899-8993-bbc8c4794d33",
    name: "Twinned Vision",
    rarity: "common",
    oracleText:
        "Draw a card. If this spell wasn't cast from your hand, draw two cards instead.\nFlashback—{1}{U/R}{U/R}, Discard a card. (You may cast this card from your graveyard for its flashback cost. Then exile it.)",
    manaCost: { X: 1, hybrid: [["U", "R"]] },
    types: ["Instant"],
    flashback: {
        mana: {
            X: 1,
            hybrid: [
                ["U", "R"],
                ["U", "R"],
            ],
        },
        discard: { count: 1 },
    },
    effects: [
        {
            op: "if",
            predicate: { castFromZone: "hand" },
            then: [{ op: "draw", player: "controller", count: 1 }],
            else: [{ op: "draw", player: "controller", count: 2 }],
        },
    ],
}));

// Uldaros Theorix — {3}{U}{B}{B} Legendary Creature — Elder Sphinx 5/5 (FRA 159,
// issue #14313, standard-dimir-reanimator). "Flying / When Uldaros Theorix
// enters, if you cast him, exile up to one target nonland card of each card
// type from your graveyard. Copy those cards. You may cast any number of
// spells with total mana value 6 or less from among the copies without paying
// their mana costs. (Permanent spells cast this way become tokens.)"
//
// Authored DSL-first (ADR 0045), no card-shaped Op:
//   - "if you cast him" is the CR 603.4 `was-cast` provenance condition;
//   - "one target nonland card of each card type" is one optional graveyard
//     target group per nonland card type (CR 601.2c, 603.3d), each excluding
//     lands and the cards an earlier group chose: the one word "target" cannot
//     choose a card twice (CR 115.3), so a card of two types fills one slot,
//     and a type with no card in the graveyard locks no target;
//   - the exile is `moveZone` over the announced graveyard cards; the copies
//     are made from `{ targetedCards: true }`, the same announced set;
//   - "copy, then cast any number with total mana value 6 or less" is
//     `castDuringResolution { anyNumber, asCopy, totalManaValueAtMost }`
//     (CR 707.12, CR 202.3): each cast copy is made in exile when picked, one
//     not cast ceases to exist (CR 704.5e), and a permanent spell copy becomes
//     a token as it resolves (CR 707.10f).
// hand-tail: When {self} enters, if you cast him, exile up to one target nonland card of each card type from your graveyard. Copy those cards. You may cast any number of spells with total mana value 6 or less from among the copies without paying their mana costs. (#14313)
export const uldarosTheorix = defineCard(() => ({
    id: "a7ad622a-42ff-48fa-ae95-12e0a5bd9387",
    name: "Uldaros Theorix",
    rarity: "mythic",
    oracleText:
        "Flying\nWhen Uldaros Theorix enters, if you cast him, exile up to one target nonland card of each card type from your graveyard. Copy those cards. You may cast any number of spells with total mana value 6 or less from among the copies without paying their mana costs. (Permanent spells cast this way become tokens.)",
    manaCost: { X: 3, U: 1, B: 2 },
    types: ["Creature"],
    supertypes: ["Legendary"],
    subtypes: ["Elder", "Sphinx"],
    power: 5,
    toughness: 5,
    staticAbilities: ["flying"],
    triggerDescriptors: [
        {
            id: "uldaros-theorix-etb",
            oracleText:
                "When Uldaros Theorix enters, if you cast him, exile up to one target nonland card of each card type from your graveyard. Copy those cards. You may cast any number of spells with total mana value 6 or less from among the copies without paying their mana costs.",
            head: { kind: "entered", scope: "self" },
            condition: { kind: "was-cast", by: "you" },
            targetRequirement: {
                type: "Artifact",
                count: { min: 0, max: 1 },
                zone: "graveyard",
                controller: "you",
                excludeTypes: "Land",
            },
            additionalTargetRequirements: [
                "Battle",
                "Creature",
                "Enchantment",
                "Instant",
                "Kindred",
                "Planeswalker",
                "Sorcery",
            ].map((type) => ({
                type: type as CardType,
                count: { min: 0, max: 1 },
                zone: "graveyard" as const,
                controller: "you" as const,
                excludeTypes: "Land" as const,
                excludePriorTargets: true,
            })),
            effects: [
                // One exile per group's slot: a group that took nothing leaves
                // its slot unfilled, which is skipped (CR 608.2b), and the
                // slots shift down so the eight cover every announced card.
                ...Array.from({ length: 8 }, (_, slot) => ({
                    op: "moveZone" as const,
                    target: { target: slot },
                    to: "exile" as const,
                })),
                {
                    op: "castDuringResolution",
                    player: "controller",
                    card: { targetedCards: true },
                    source: "exile",
                    free: true,
                    anyNumber: true,
                    asCopy: true,
                    totalManaValueAtMost: 6,
                },
            ],
        },
    ],
}));
