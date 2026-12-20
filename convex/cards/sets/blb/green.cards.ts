// blb — green cards (ADR 0043 colour split).

import { countCardTypesExiledWith } from "../../../gre/exileLinks";
import type { PermanentView, StaticEffectStateView } from "../../types";
import { defineCard, EFFECT_AFFECTS_SELF, PERMANENT_TYPES } from "../../types";
import { FOOD_TOKEN } from "../../sharedTokens";

// "Four or more card types among cards exiled with this creature" — the ONE
// source-level gate (CR 611.3a) both layer effects read, so the +4/+4 (layer
// 7c) and trample (layer 6) always agree. Re-derived at every read from the
// linked pile (CR 607.2a, `countCardTypesExiledWith`), so an instant-speed
// exile turns it on mid-combat; a new object after CR 400.7 has an empty pile.
function fourCardTypesExiledWithSource(
    source: PermanentView,
    state: StaticEffectStateView
): boolean {
    return countCardTypesExiledWith(state, source.id) >= 4;
}

// hand-tail: As long as there are four or more card types among cards exiled with this creature, it gets +4/+4 and has trample. (#3245)
export const keenEyedCurator = defineCard(() => ({
    id: "8cf33d80-0704-4dc4-8e8d-1dcbcbc35add",
    rarity: "rare",
    name: "Keen-Eyed Curator",
    oracleText:
        "As long as there are four or more card types among cards exiled with this creature, it gets +4/+4 and has trample.\n{1}: Exile target card from a graveyard.",
    manaCost: { G: 2 },
    types: ["Creature"],
    subtypes: ["Raccoon", "Scout"],
    power: 3,
    toughness: 3,
    staticEffects: [
        {
            kind: "pt-buff",
            applies: EFFECT_AFFECTS_SELF,
            condition: fourCardTypesExiledWithSource,
            power: 4,
            toughness: 4,
        },
        {
            kind: "keyword-grant",
            applies: EFFECT_AFFECTS_SELF,
            condition: fourCardTypesExiledWithSource,
            keyword: "trample",
        },
    ],
    activatedAbilities: [
        {
            id: "keen-eyed-curator-exile",
            oracleText: "{1}: Exile target card from a graveyard.",
            cost: { mana: { X: 1 } },
            targetRequirement: { type: "card", count: 1, zone: "graveyard" },
            useStack: true,
            effects: [
                {
                    op: "moveZone",
                    target: { target: 0 },
                    to: "exile",
                    linkToSource: true,
                },
            ],
        },
    ],
}));

// Cache Grab — {1}{G} Instant. Mill four, optionally take a permanent card
// from among the cards milled this way (CR 701.17a: the mill's `bindAll` scopes
// the pick to exactly those four, never an older graveyard card), then a Food
// token (CR 111.10b) if you control a Squirrel (CR 205.3m) or the card you
// returned is one. The pick is made first and the permanent check runs after,
// both in the order written (CR 608.2c); a card now in hand is not on the
// battlefield, so the two halves of the "or" cannot double-count — the `else`
// makes the single token explicit.
//
// hand-tail: Mill four cards. You may put a permanent card from among the cards milled this way into your hand. If you control a Squirrel or returned a Squirrel card to your hand this way, create a Food token. (#13471)
export const cacheGrab = defineCard(() => ({
    id: "dfd977dc-a7c3-4d0a-aca7-b25bd154e963",
    name: "Cache Grab",
    rarity: "common",
    oracleText:
        'Mill four cards. You may put a permanent card from among the cards milled this way into your hand. If you control a Squirrel or returned a Squirrel card to your hand this way, create a Food token. (To mill four cards, put the top four cards of your library into your graveyard. A Food token is an artifact with "{2}, {T}, Sacrifice this artifact: You gain 3 life.")',
    manaCost: { X: 1, G: 1 },
    types: ["Instant"],
    effects: [
        {
            op: "mill",
            player: "controller",
            count: 4,
            bindAll: "$milled",
        },
        {
            op: "choice",
            kind: "choose-graveyard-card",
            player: "controller",
            zone: "graveyard",
            candidates: [{ ref: "$milled" }],
            filter: {
                type: [...PERMANENT_TYPES],
            },
            count: { min: 0, max: 1 },
            prompt: "You may put a permanent card from among the milled cards into your hand.",
            bind: "$picked",
        },
        {
            op: "moveZone",
            cards: { ref: "$picked" },
            player: "controller",
            from: "graveyard",
            to: "hand",
        },
        {
            op: "if",
            predicate: {
                left: {
                    count: {
                        zone: "battlefield",
                        controller: "controller",
                        filter: { subtype: "Squirrel" },
                    },
                },
                op: "ge",
                right: 1,
            },
            then: [
                {
                    op: "createToken",
                    token: FOOD_TOKEN,
                    controller: "controller",
                },
            ],
            else: [
                {
                    op: "if",
                    predicate: {
                        picksMatchFilter: { ref: "$picked" },
                        player: "controller",
                        zone: "hand",
                        filter: { subtype: "Squirrel" },
                    },
                    then: [
                        {
                            op: "createToken",
                            token: FOOD_TOKEN,
                            controller: "controller",
                        },
                    ],
                },
            ],
        },
    ],
}));

// Clifftop Lookout — {2}{G} Creature — Frog Scout 1/2, Reach. The ETB is one
// `revealUntilMatch` walk (CR 701.20a reveal): the first land is put onto the
// battlefield tapped (CR 110.5b) and every other revealed card goes to the
// bottom in a random order; a library with no land is revealed whole and put
// back in a random order (CR 609.3).
//
// hand-tail: When this creature enters, reveal cards from the top of your library until you reveal a land card. Put that card onto the battlefield tapped and the rest on the bottom of your library in a random order. (#13472)
export const clifftopLookout = defineCard(() => ({
    id: "662d3bcc-65f3-4c69-8ea1-446870a1193d",
    name: "Clifftop Lookout",
    rarity: "uncommon",
    oracleText:
        "Reach\nWhen this creature enters, reveal cards from the top of your library until you reveal a land card. Put that card onto the battlefield tapped and the rest on the bottom of your library in a random order.",
    manaCost: { X: 2, G: 1 },
    types: ["Creature"],
    subtypes: ["Frog", "Scout"],
    power: 1,
    toughness: 2,
    staticAbilities: ["reach"],
    triggerDescriptors: [
        {
            id: "clifftop-lookout-etb-land",
            oracleText:
                "When this creature enters, reveal cards from the top of your library until you reveal a land card. Put that card onto the battlefield tapped and the rest on the bottom of your library in a random order.",
            head: { kind: "entered", scope: "self" },
            effects: [
                {
                    op: "revealUntilMatch",
                    player: "controller",
                    filter: { type: "Land" },
                    match: "battlefield",
                    tapped: true,
                    rest: "libraryBottomRandom",
                },
            ],
        },
    ],
}));

// Sunshower Druid — one entry trigger, one Oracle line, so ONE descriptor
// (CR 603.2). The counter goes on a target creature of any controller
// (CR 115.1d, no controller clause); "and you gain 1 life" is a second op of
// the same resolution. If the lone target is illegal on resolution the whole
// ability is removed from the stack, so no life is gained (CR 608.2b).
//
// hand-tail: When this creature enters, put a +1/+1 counter on target creature and you gain 1 life. (#13476)
export const sunshowerDruid = defineCard(() => ({
    id: "7740abc5-54e1-478d-966e-0fa64e727995",
    name: "Sunshower Druid",
    rarity: "common",
    oracleText:
        "When this creature enters, put a +1/+1 counter on target creature and you gain 1 life.",
    manaCost: { G: 1 },
    types: ["Creature"],
    subtypes: ["Frog", "Druid"],
    power: 0,
    toughness: 2,
    triggerDescriptors: [
        {
            id: "sunshower-druid-etb-counter-life",
            oracleText:
                "When this creature enters, put a +1/+1 counter on target creature and you gain 1 life.",
            head: { kind: "entered", scope: "self" },
            targetRequirement: {
                type: "Creature",
                count: 1,
                controller: "any",
            },
            effects: [
                {
                    op: "counters",
                    action: "add",
                    counter: "+1/+1",
                    target: { target: 0 },
                    count: 1,
                },
                { op: "gainLife", player: "controller", amount: 1 },
            ],
        },
    ],
}));
