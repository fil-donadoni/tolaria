// SOS (Secrets of Strixhaven) — red cards, split by colour per ADR 0043. The
// registry's `import * as sos from "./sets/sos/index.cards"` resolves through
// sos/index.cards.ts. Cards are classified by the colour identity of their mana
// cost (CR 202.2): lands and colourless artifacts (no coloured cost) live in
// colorless.ts.
import { defineCard } from "../../types";

// Impractical Joke — {R} Sorcery (SOS). "Damage can't be prevented this turn.
// Impractical Joke deals 3 damage to up to one target creature or
// planeswalker."
//
// CR 615.12 — the first sentence is the GAME-scoped anti-prevention lock, the
// shape issue #3303 minted as the `suppressDamagePrevention` Op for Stomp's
// identical line. It names no source, no recipient and no duration but the
// turn, which is exactly what rules out both narrower shapes already shipped:
// `lockDamage` (Whippoorwill) binds the override to ONE RECIPIENT and also
// carries CR 614.9's unredirectable clause, and the
// `combat-damage-unpreventable` static (Questing Beast) binds it to ONE SOURCE
// and to combat only.
//
// ORDER IS THE CARD: the lock is armed FIRST, so it covers this spell's own
// damage in the same resolution (CR 608.2 — a spell's instructions are followed
// in the order written). It is symmetric and turn-scoped, so it equally
// unprevents damage dealt to its own caster for the rest of the turn — that is
// the printed card, not an approximation. Prevention ONLY: a redirect is not a
// prevention (CR 614.9), so a redirection effect still moves damage dealt under
// this lock.
//
// CR 601.2c — "up to one target creature or planeswalker" is an ANNOUNCED slot
// with `count: { min: 0, max: 1 }`, not a resolution-time choice: it is subject
// to hexproof / protection / ward and fires "becomes the target" triggers. With
// zero targets chosen the `dealDamage` Op skips (CR 608.2b) and the prevention
// clause still applies — the spell resolves and does its first half.
// `type: ["Creature", "Planeswalker"]` is the OR type filter; `["any"]` would
// wrongly admit a player (issue #3073).
export const impracticalJoke = defineCard(() => ({
    id: "39a816b4-39b8-421c-b828-68db901d34b7", // SOS 12
    rarity: "uncommon",
    name: "Impractical Joke",
    oracleText:
        "Damage can't be prevented this turn. Impractical Joke deals 3 damage to up to one target creature or planeswalker.",
    manaCost: { R: 1 },
    types: ["Sorcery"],
    targetRequirement: {
        type: ["Creature", "Planeswalker"],
        count: { min: 0, max: 1 },
    },
    effects: [
        { op: "suppressDamagePrevention" },
        { op: "dealDamage", amount: 3, to: { target: 0 } },
    ],
}));

// Tablet of Discovery — {2}{R} Artifact (SOS). "When this artifact enters, mill
// a card. You may play that card this turn. (To mill a card, put the top card
// of your library into your graveyard.)\n{T}: Add {R}.\n{T}: Add {R}{R}. Spend
// this mana only to cast instant and sorcery spells."
//
// CR 701.17a — the trigger's `mill` Op publishes the milled card as a picks
// binding (`bindAll`); `grantCastFromGraveyard` then names exactly that card
// (never the whole graveyard). CR 116.2a / 305.1 — the Oracle says "PLAY", so
// `includesLand: true` lets a milled land be played from the graveyard under
// the ordinary land drop and timing (issue #12577); a nonland is cast as
// usual. The grant lasts this turn (`window: "this-turn"`, CR 611.2a).
// CR 106.6 — the second mana ability's rider is `manaRestriction:
// "instant-or-sorcery-spell"` (the shape Great Hall of the Biblioplex uses).
// compiler-gap: When this artifact enters, mill a card. You may play that card this turn. (#8496)
// hand-tail: {T}: Add {R}{R}. Spend this mana only to cast instant and sorcery spells. (#11571)
export const tabletOfDiscovery = defineCard(() => ({
    id: "13059664-a940-4a66-8100-0c90b884bab4",
    name: "Tablet of Discovery",
    rarity: "uncommon",
    oracleText:
        "When this artifact enters, mill a card. You may play that card this turn. (To mill a card, put the top card of your library into your graveyard.)\n{T}: Add {R}.\n{T}: Add {R}{R}. Spend this mana only to cast instant and sorcery spells.",
    manaCost: { X: 2, R: 1 },
    types: ["Artifact"],
    triggerDescriptors: [
        {
            id: "tablet-of-discovery-etb",
            oracleText:
                "When this artifact enters, mill a card. You may play that card this turn.",
            head: { kind: "entered", scope: "self" },
            effects: [
                {
                    op: "mill",
                    player: "controller",
                    count: 1,
                    bindAll: "$milled",
                },
                {
                    op: "grantCastFromGraveyard",
                    card: { ref: "$milled" },
                    player: "controller",
                    window: "this-turn",
                    includesLand: true,
                },
            ],
        },
    ],
    activatedAbilities: [
        {
            id: "tablet-of-discovery-mana",
            oracleText: "{T}: Add {R}.",
            cost: { tap: true },
            useStack: false,
            manaProduced: { R: 1 },
        },
        {
            id: "tablet-of-discovery-mana-2",
            oracleText:
                "{T}: Add {R}{R}. Spend this mana only to cast instant and sorcery spells.",
            cost: { tap: true },
            useStack: false,
            manaProduced: { R: 2 },
            manaRestriction: "instant-or-sorcery-spell",
        },
    ],
}));

// Improvisation Capstone — {5}{R}{R} Sorcery — Lesson (SOS).
//
// The walk is `revealUntilMatch` with `matchTotalManaValue`: every card counts
// (`filter: {}`) and is exiled face up, up to and including the one that brings
// the total mana value to 4 (CR 202.3 — a land adds 0). "Any number of spells
// from among them" is `castDuringResolution { anyNumber }` over the whole
// exiled set: a land is not a spell and is never offered, and an uncast card
// stays in exile (CR 608.2g). Paradigm (CR 702.192a) is the keyword string.
// hand-tail: Exile cards from the top of your library until you exile cards with total mana value 4 or greater. You may cast any number of spells from among them without paying their mana costs. (#11568)
export const improvisationCapstone = defineCard(() => ({
    id: "d01fe6e9-49ee-4708-833e-75cd5a9f167c", // SOS 120
    rarity: "mythic",
    name: "Improvisation Capstone",
    oracleText:
        "Exile cards from the top of your library until you exile cards with total mana value 4 or greater. You may cast any number of spells from among them without paying their mana costs.\nParadigm (Then exile this spell. After you first resolve a spell with this name, you may cast a copy of it from exile without paying its mana cost at the beginning of each of your first main phases.)",
    manaCost: { X: 5, R: 2 },
    types: ["Sorcery"],
    subtypes: ["Lesson"],
    staticAbilities: ["paradigm"],
    effects: [
        {
            op: "revealUntilMatch",
            player: "controller",
            filter: {},
            matchTotalManaValue: 4,
            match: "exile",
            rest: "exile",
            bind: "$exiled",
        },
        {
            op: "castDuringResolution",
            player: "controller",
            card: { ref: "$exiled" },
            source: "exile",
            free: true,
            anyNumber: true,
        },
    ],
}));
