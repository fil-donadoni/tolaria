// dsk — blue cards (ADR 0043 colour split).
//
// Modern Scryfall oracle text is authoritative (ADR 0004); canonical
// name/cost/types/P-T are from Scryfall (id = DSK paper printing).

import { AURA_AFFECTS_HOST, defineCard } from "../../types";

// Enduring Curiosity — {2}{U}{U} Enchantment Creature — Cat Glimmer, 4/3
// (issue #2085, the DSK "Enduring" cycle; the shared dies-trigger and its
// CR 205.1a / 613.1d derivation live in `abilities/enduringReturn.ts`).
//
// "Flash" — CR 702.8a, a `staticAbilities` keyword; the registry row is
// `implemented`, so no allowlist entry is owed (Guard A).
//
// "Whenever a creature you control deals combat damage to a player, draw a
// card." — CR 120.3 / 603.2 damage-dealt trigger, the exact `damageDealtTrigger`
// shape Psychic Frog already ships (`sets/mh3/multicolor.cards.ts`) with two axes
// widened:
//
//   `source: "yours"` + `sourceFilter: { types: "Creature" }` — the damage
//   SOURCE is any creature its controller controls (CR 109.5 — "you" on an
//   object refers to that object's controller), not the enchantment itself.
//   Enduring Curiosity is a creature you control, so its
//   OWN combat damage fires this too (the Oracle says "a creature", not
//   "another creature"); once it has returned as an enchantment it no longer
//   matches its own filter, but it still watches every other creature.
//
//   `target: { kind: "player", player: { relation: "any" } }` — the printed
//   clause names "a player" flat, with no controller relation and no
//   planeswalker leg (contrast Psychic Frog's "player or planeswalker"), so
//   the discriminator must not narrow to `opponent`: in a mirror where an
//   effect points a creature you control at yourself, the draw still happens.
//
//   `isCombat: true` — CR 510.1 combat damage only.
//
// Guard C (issue #2701) — the Oracle compiler's grammar has no slot for
// either half of this card yet, so the fragments are named here for the
// corpus backlog PRD #2693 ranks the next grammar rule by. The shared
// dies-trigger fragment is the cycle's, quoted as printed for THIS card;
// Enduring Innocence carries its own line in the
// one-time baseline instead, which only ever shrinks.
// compiler-gap: Whenever a creature you control deals combat damage to a player, draw a card. (#10366)
export const enduringCuriosity = defineCard(() => ({
    id: "8616629e-08f9-41ad-bfec-f86c8096f1cb",
    name: "Enduring Curiosity",
    rarity: "rare",
    manaCost: { X: 2, U: 2 },
    types: ["Enchantment", "Creature"],
    subtypes: ["Cat", "Glimmer"],
    power: 4,
    toughness: 3,
    oracleText:
        "Flash\nWhenever a creature you control deals combat damage to a player, draw a card.\nWhen Enduring Curiosity dies, if it was a creature, return it to the battlefield under its owner's control. It's an enchantment. (It's not a creature.)",
    staticAbilities: ["flash"],
    triggerDescriptors: [
        {
            id: "enduring-curiosity-draw",
            oracleText:
                "Whenever a creature you control deals combat damage to a player, draw a card.",
            head: {
                kind: "damage-dealt",
                source: "yours",
                sourceFilter: { types: "Creature" },
                recipient: "player",
                combat: true,
            },
            effects: [{ op: "draw", player: "controller", count: 1 }],
        },
        {
            id: "enduring-curiosity-return",
            oracleText:
                "When Enduring Curiosity dies, if it was a creature, return it to the battlefield under its owner's control. It's an enchantment. (It's not a creature.)",
            head: { kind: "died", scope: "self" },
            // CR 603.4 + CR 603.10a — "if it was a creature" reads the death's
            // last-known types; the body is the cycle's `moveZone` with its
            // enchantment type line (`abilities/enduringReturn.ts`).
            condition: { kind: "departed-had-type", type: "Creature" },
            effects: [
                {
                    op: "moveZone",
                    target: { ref: "$source" },
                    from: "graveyard",
                    to: "battlefield",
                    entersAs: { types: ["Enchantment"], subtypes: [] },
                },
            ],
        },
    ],
}));

// Abhorrent Oculus — {2}{U} Creature — Eye, 5/5 (issue #2072).
//
// "As an additional cost to cast this spell, exile six cards from your
// graveyard." — CR 601.2f / 118.8, `additionalCosts.exileFromGraveyard`:
// owed by every cast, paid through the one graveyard-exile cast picker
// (`PendingCast.exileFromGraveyardChoice`), and the cast is illegal with fewer
// than six other cards in the graveyard (CR 601.2h).
//
// "Flying" — CR 702.9a, an `implemented` keyword (Guard A).
//
// "At the beginning of each opponent's upkeep, manifest dread." — CR 503.1a /
// 603.2 upkeep trigger, `scope: "opponents"` (once per opponent's upkeep, the
// Dark Suspicions shape). The body is the CR 701.62a `manifestDread` Op for the
// CONTROLLER: "manifest dread" reads "your library" (CR 701.62a), never the
// opponent whose upkeep it is.
//
// Guard C (issue #2701) — the additional-cost static is a sub-floor Grammar
// Gap today.
// compiler-gap: As an additional cost to cast this spell, exile six cards from your graveyard. (#2693)
export const abhorrentOculus = defineCard(() => ({
    id: "d2705b43-a94a-44c0-8740-82e0b296820c",
    name: "Abhorrent Oculus",
    rarity: "mythic",
    manaCost: { X: 2, U: 1 },
    types: ["Creature"],
    subtypes: ["Eye"],
    power: 5,
    toughness: 5,
    oracleText:
        "As an additional cost to cast this spell, exile six cards from your graveyard.\nFlying\nAt the beginning of each opponent's upkeep, manifest dread. (Look at the top two cards of your library. Put one onto the battlefield face down as a 2/2 creature and the other into your graveyard. Turn it face up any time for its mana cost if it's a creature card.)",
    staticAbilities: ["flying"],
    additionalCosts: { exileFromGraveyard: { count: 6 } },
    triggerDescriptors: [
        {
            id: "abhorrent-oculus-manifest-dread",
            oracleText:
                "At the beginning of each opponent's upkeep, manifest dread.",
            head: { kind: "phase", phase: "UPKEEP", scope: "opponents" },
            effects: [{ op: "manifestDread", player: "controller" }],
        },
    ],
}));

// Floodpits Drowner — {1}{U} Creature — Merfolk, 2/1 (issue #10504).
//
// "Flash" / "Vigilance" — CR 702.8a / 702.20a, `staticAbilities` keywords.
//
// "When this creature enters, tap target creature an opponent controls and
// put a stun counter on it." — CR 603.6a entry trigger: a CR 701.26a tap,
// then a CR 122.1d stun counter on the same announced target. The compiler
// reads this line (the tap-and-stun clause); written here because the card
// as a whole is Hand Tail.
//
// "{1}{U}, {T}: Shuffle this creature and target creature with a stun
// counter on it into their owners' libraries." — the target is a creature
// carrying at least one stun counter (`hasCounter`, CR 122.1). Each object
// goes to its OWNER's library (CR 108.3), then each owner shuffles (CR
// 701.24a):
//  - "this creature" is the permanent only: a Drowner that left the
//    battlefield in response is a new object (CR 400.7), so its move is
//    gated on it still being there, and `$source.owner` resolves only while
//    it is (an absent owner skips that shuffle, CR 608.2b).
//  - the target's owner is read off the moved object's snapshot, since the
//    battlefield-scoped `ownerOf` reads nothing once it has left.
//  - one player owning both objects shuffles twice — outcome-identical to
//    one shuffle (a random order either way).
// hand-tail: {1}{U}, {T}: Shuffle this creature and target creature with a stun counter on it into their owners' libraries. (#10504)
export const floodpitsDrowner = defineCard(() => ({
    id: "a6a62aa3-8edb-4000-8ebd-15ec4b00eed7",
    name: "Floodpits Drowner",
    rarity: "uncommon",
    manaCost: { X: 1, U: 1 },
    types: ["Creature"],
    subtypes: ["Merfolk"],
    power: 2,
    toughness: 1,
    oracleText:
        "Flash\nVigilance\nWhen this creature enters, tap target creature an opponent controls and put a stun counter on it.\n{1}{U}, {T}: Shuffle this creature and target creature with a stun counter on it into their owners' libraries.",
    staticAbilities: ["flash", "vigilance"],
    triggerDescriptors: [
        {
            id: "floodpits-drowner-etb",
            oracleText:
                "When this creature enters, tap target creature an opponent controls and put a stun counter on it.",
            head: { kind: "entered", scope: "self" },
            targetRequirement: {
                type: "Creature",
                count: 1,
                controller: "opponent",
            },
            effects: [
                { op: "tapUntap", action: "tap", target: { target: 0 } },
                {
                    op: "counters",
                    action: "add",
                    counter: "stun",
                    target: { target: 0 },
                    count: 1,
                },
            ],
        },
    ],
    activatedAbilities: [
        {
            id: "floodpits-drowner-shuffle",
            oracleText:
                "{1}{U}, {T}: Shuffle this creature and target creature with a stun counter on it into their owners' libraries.",
            cost: { mana: { X: 1, U: 1 }, tap: true },
            useStack: true,
            targetRequirement: {
                type: "Creature",
                count: 1,
                hasCounter: { type: "stun" },
            },
            effects: [
                {
                    op: "if",
                    predicate: {
                        objectMatchesFilter: { ref: "$source" },
                        filter: {},
                    },
                    then: [
                        {
                            op: "moveZone",
                            target: { ref: "$source" },
                            to: "library",
                        },
                    ],
                },
                {
                    op: "moveZone",
                    target: { target: 0 },
                    to: "library",
                    bind: "$shuffled",
                },
                {
                    op: "libraryLook",
                    action: "shuffle",
                    player: { ref: "$source.owner" },
                },
                {
                    op: "libraryLook",
                    action: "shuffle",
                    player: { ref: "$shuffled.owner" },
                },
            ],
        },
    ],
}));

// Unable to Scream — {U} Enchantment — Aura (issue #14433).
//
// "Enchanted creature loses all abilities and is a Toy artifact creature with
// base power and toughness 0/2 in addition to its other types." — the
// compiler reads this line; `compiledStaticEffects` is its output verbatim
// (CR 613.1d type, CR 613.1f ability loss, CR 613.4b base P/T).
//
// "As long as enchanted creature is face down, it can't be turned face up." —
// a CR 101.2 "can't": a `permanent-guard` clause the two battlefield turn-up
// seams read (`canTurnFaceUp`, `turnFaceUpOnBattlefield`), so neither the
// special action nor an effect turns the host up. The host is face down
// whenever those seams ask, which is the "as long as" condition. Two corpus
// cards print a can't-turn-face-up line, below the hand-tail floor.
// hand-tail: As long as enchanted creature is face down, it can't be turned face up. (#14433)
export const unableToScream = defineCard(() => ({
    id: "7c59e0cd-10a8-4a32-9c0a-a2c6ef1ed9a6",
    name: "Unable to Scream",
    rarity: "common",
    oracleText:
        "Enchant creature\nEnchanted creature loses all abilities and is a Toy artifact creature with base power and toughness 0/2 in addition to its other types.\nAs long as enchanted creature is face down, it can't be turned face up.",
    manaCost: { U: 1 },
    types: ["Enchantment"],
    subtypes: ["Aura"],
    targetRequirement: { type: "Creature", count: 1 },
    compiledStaticEffects: [
        { kind: "type-add", appliesTo: "host", types: ["Artifact"] },
        { kind: "subtype-add", appliesTo: "host", subtypes: ["Toy"] },
        { kind: "ability-loss", appliesTo: "host" },
        { kind: "pt-set", appliesTo: "host", power: 0, toughness: 2 },
    ],
    staticEffects: [
        {
            kind: "permanent-guard",
            id: "unable-to-scream-cant-turn-face-up",
            applies: AURA_AFFECTS_HOST,
            cantBeTurnedFaceUp: true,
        },
    ],
}));
