// ody — black cards (ADR 0043 colour split). Modern Scryfall oracle text is
// authoritative (ADR 0004).

import { defineCard } from "../../types";
import { ZOMBIE_TOKEN } from "../../sharedTokens";

// Innocent Blood — "Each player sacrifices a creature of their choice."
// (CR 701.21 sacrifice.) The first DSL card composing a `choice` Op INSIDE a
// forEach construct (ADR 0045, issue #807): the players set iterates in
// APNAP order (CR 101.4 — active player decides first, then each other
// player in turn order); each iteration suspends on a `sacrifice-permanents`
// Pending Choice for the current player (`$each`) and resumes to sacrifice
// the pick. A player with no creatures is skipped entirely (CR 608.2b — the
// choice clamps to zero candidates, so neither the prompt nor the sacrifice
// happens). `simultaneous: true` (issue #1872) is what makes the timing right:
// the interpreter collects EVERY player's pick first and only then applies the
// sacrifices, so a later chooser decides against the board the earlier
// choosers saw — CR 101.4's "Then the actions happen simultaneously", whose
// worked example in the rules text is this card's own line.
export const innocentBlood = defineCard(() => ({
    id: "d26af8f6-df64-4027-880c-f2fae2d8103f",
    name: "Innocent Blood",
    rarity: "common",
    oracleText: "Each player sacrifices a creature of their choice.",
    manaCost: { B: 1 },
    types: ["Sorcery"],
    effects: [
        {
            op: "forEach",
            select: { set: "players" },
            // CR 101.4 — "Then the actions happen simultaneously." The rule's
            // own example IS this card: every player chooses in APNAP order,
            // then all chosen creatures are sacrificed together.
            simultaneous: true,
            effects: [
                {
                    op: "choice",
                    kind: "sacrifice-permanents",
                    player: { ref: "$each" },
                    zone: "battlefield",
                    filter: { type: "Creature" },
                    count: 1,
                    prompt: "Innocent Blood: choose a creature to sacrifice.",
                    bind: "$sac",
                },
                { op: "sacrifice", permanents: { ref: "$sac" } },
            ],
        },
    ],
}));

// Entomb — {B} Instant. "Search your library for a card, put that card into
// your graveyard, then shuffle." (CR 701.23 search / 400.7 / 701.24 shuffle.) An unrestricted
// tutor straight to the graveyard — `moveZone`'s `to: "graveyard"` branch,
// issue #677.
export const entomb = defineCard(() => ({
    id: "f60a2091-fb97-4f04-911b-fce9b6351044",
    name: "Entomb",
    rarity: "rare",
    manaCost: { B: 1 },
    types: ["Instant"],
    oracleText:
        "Search your library for a card, put that card into your graveyard, then shuffle.",
    effects: [
        {
            op: "choice",
            kind: "search-library",
            player: "controller",
            zone: "library",
            count: 1,
            prompt: "Search your library for a card.",
            bind: "$picked",
        },
        {
            op: "moveZone",
            cards: { ref: "$picked" },
            player: "controller",
            from: "library",
            to: "graveyard",
        },
        { op: "libraryLook", action: "shuffle", player: "controller" },
    ],
}));

// Haunting Echoes — {3}{B}{B} Sorcery. "Exile all cards from target player's
// graveyard other than basic land cards. For each card exiled this way, search
// that player's library for all cards with the same name as that card and
// exile them. Then that player shuffles."
//
// The graveyard leg is a filtered sweep whose `bindAll` holds the cards that
// arrived in exile: exactly "each card exiled this way". The "other than basic
// land cards" restriction (CR 205.4a) is the OR-clause `any: [{ excludeType:
// "Land" }, { excludeSupertype: "Basic" }]`, NOT (Land AND Basic).
//
// The library leg is ONE search (CR 701.23h: several searches before one
// shuffle are a single search), made by the caster over every exiled name at
// once: a `name` ref to a binding of several cards accepts any of their names.
// The searcher may find none, some or all of the copies (CR 701.23b, whose
// worked example is Splinter, this card's near twin), and it is a real
// `search-library` choice, so a narrowed search offers only the cards it may
// look at and search triggers fire (CR 701.23f). Nothing exiled, no search.
//
export const hauntingEchoes = defineCard(() => ({
    id: "aca4c571-48b8-4150-93f8-4cb5c8e797c4", // ODY 142 (first printing)
    name: "Haunting Echoes",
    rarity: "rare",
    manaCost: { X: 3, B: 2 },
    types: ["Sorcery"],
    oracleText:
        "Exile all cards from target player's graveyard other than basic land cards. For each card exiled this way, search that player's library for all cards with the same name as that card and exile them. Then that player shuffles.",
    targetRequirement: { type: "player", count: 1 },
    effects: [
        // CR 205.4a — "other than basic land cards": NOT (Land AND Basic), so
        // a nonbasic land and a basic-supertyped nonland both leave. The
        // graveyard is public: a mandatory sweep, no search and no choice.
        {
            op: "moveZone",
            player: { target: 0 },
            fromZones: ["graveyard"],
            filter: {
                any: [{ excludeType: "Land" }, { excludeSupertype: "Basic" }],
            },
            to: "exile",
            bindAll: "$exiled1",
        },
        // CR 701.23h — one search per exiled card before the one shuffle is a
        // single search for every exiled name; with nothing exiled there is
        // nothing to search for.
        {
            op: "if",
            predicate: { picksNonEmpty: { ref: "$exiled1" } },
            then: [
                {
                    op: "choice",
                    kind: "search-library",
                    player: "controller",
                    zone: "library",
                    zoneOwnerId: { target: 0 },
                    filter: { name: { ref: "$exiled1" } },
                    // CR 701.23b — the searcher need not find the copies.
                    count: { min: 0, max: 999 },
                    prompt: "Search that player's library for cards with the same name as a card exiled this way.",
                    bind: "$found2",
                },
                {
                    op: "moveZone",
                    cards: { ref: "$found2" },
                    player: { target: 0 },
                    from: "library",
                    to: "exile",
                },
            ],
        },
        // CR 701.24a — "Then that player shuffles."
        { op: "libraryLook", action: "shuffle", player: { target: 0 } },
    ],
}));

// Zombie Infestation — {1}{B} Enchantment. "Discard two cards: Create a 2/2
// black Zombie creature token." (CR 701.9a discard as a cost, CR 111.1
// token creation.) An ordinary stack-using activated ability on an
// enchantment: it adds no mana, so CR 605.1a's mana-ability exemption does
// not apply and it waits for priority. The empty filter constrains nothing
// ("two cards"), and the pair is paid at activation, never at resolution —
// so a responding removal spell does not refund the cards (CR 602.2b).
export const zombieInfestation = defineCard(() => ({
    id: "ccd5f98a-7ab5-44b3-850c-b50963dace66",
    rarity: "uncommon",
    name: "Zombie Infestation",
    oracleText: "Discard two cards: Create a 2/2 black Zombie creature token.",
    manaCost: { X: 1, B: 1 },
    types: ["Enchantment"],
    activatedAbilities: [
        {
            id: "zombie-infestation-tokens",
            oracleText:
                "Discard two cards: Create a 2/2 black Zombie creature token.",
            cost: { discardFilter: { filter: {}, count: 2 } },
            useStack: true,
            effects: [
                {
                    op: "createToken",
                    controller: "controller",
                    count: 1,
                    token: ZOMBIE_TOKEN,
                },
            ],
        },
    ],
}));
