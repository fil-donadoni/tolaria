// blb — multicolor cards (ADR 0043 colour split).

import { defineCard } from "../../types";
import { RAL_CRACKLING_WIT_EMBLEM_ID } from "../../emblems";
import { OTTER_TOKEN } from "../../sharedTokens";

// Ral, Crackling Wit — {2}{U}{R} Legendary Planeswalker — Ral, loyalty 4.
// "Whenever you cast a noncreature spell, put a loyalty counter on Ral.
//  +1: Create a 1/1 blue and red Otter creature token with prowess.
//  −3: Draw three cards, then discard two cards.
//  −10: Draw three cards. You get an emblem with "Instant and sorcery spells
//  you cast have storm.""
//
// TRIGGER — `scope: "you"` + `excludeTypes: "Creature"` is "a noncreature
// spell you cast" (CR 601.2i); `counters` with `counter: "loyalty"` writes the
// field every `−N` cost and the 0-loyalty SBA read (CR 306.5b, 704.5i).
// +1 — the shared Otter token (`sharedTokens.ts`), prowess on the spec.
// −3 — the standard looter template: draw three, then a
// `choose-hand-card` pick of two and a `discard` (CR 701.9); the interpreter
// runs each Op once, so the draw never repeats when the pick suspends.
// −10 — draw three, then the `emblem` Op naming the registered emblem
// (`cards/emblems.ts`), whose storm grant is `grantsStormToOwnSpells`
// (CR 702.40, 114.4).
// hand-tail: -10: Draw three cards. You get an emblem with "Instant and sorcery spells you cast have storm." (#10368)
export const ralCracklingWit = defineCard(() => ({
    id: "acfde780-899a-4c5b-a39b-f4a3ff129103", // BLB 230
    name: "Ral, Crackling Wit",
    rarity: "mythic",
    oracleText:
        'Whenever you cast a noncreature spell, put a loyalty counter on Ral.\n+1: Create a 1/1 blue and red Otter creature token with prowess.\n−3: Draw three cards, then discard two cards.\n−10: Draw three cards. You get an emblem with "Instant and sorcery spells you cast have storm." (Whenever you cast an instant or sorcery spell, copy it for each spell cast before it this turn.)',
    manaCost: { X: 2, U: 1, R: 1 },
    types: ["Planeswalker"],
    supertypes: ["Legendary"],
    subtypes: ["Ral"],
    loyalty: 4,
    // ADR 0182 §1 — the trigger is a Trigger Descriptor; the expander derives
    // `matches` from the head.
    triggerDescriptors: [
        {
            id: "ral-crackling-wit-noncreature-loyalty",
            oracleText:
                "Whenever you cast a noncreature spell, put a loyalty counter on Ral.",
            head: {
                kind: "spell-cast",
                scope: "you",
                filter: { excludeTypes: "Creature" },
            },
            effects: [
                {
                    op: "counters",
                    action: "add",
                    counter: "loyalty",
                    target: { ref: "$source" },
                    count: 1,
                },
            ],
        },
    ],
    activatedAbilities: [
        {
            id: "ral-crackling-wit-plus1",
            cost: { loyalty: 1 },
            useStack: true,
            oracleText:
                "+1: Create a 1/1 blue and red Otter creature token with prowess.",
            effects: [
                {
                    op: "createToken",
                    token: OTTER_TOKEN,
                    controller: "controller",
                    count: 1,
                },
            ],
        },
        {
            id: "ral-crackling-wit-minus3",
            cost: { loyalty: -3 },
            useStack: true,
            oracleText: "−3: Draw three cards, then discard two cards.",
            effects: [
                { op: "draw", player: "controller", count: 3 },
                {
                    op: "choice",
                    kind: "choose-hand-card",
                    player: "controller",
                    zone: "hand",
                    count: 2,
                    prompt: "Discard two cards.",
                    bind: "$discard",
                },
                {
                    op: "discard",
                    player: "controller",
                    cards: { ref: "$discard" },
                },
            ],
        },
        {
            id: "ral-crackling-wit-minus10",
            cost: { loyalty: -10 },
            useStack: true,
            oracleText:
                '−10: Draw three cards. You get an emblem with "Instant and sorcery spells you cast have storm."',
            effects: [
                { op: "draw", player: "controller", count: 3 },
                { op: "emblem", emblem: RAL_CRACKLING_WIT_EMBLEM_ID },
            ],
        },
    ],
}));

// Starseer Mentor — {3}{W}{B} Creature — Bat Warlock 3/5.
// "Flying, vigilance
//  At the beginning of your end step, if you gained or lost life this turn,
//  target opponent loses 3 life unless they sacrifice a nonland permanent of
//  their choice or discard a card."
//
// CR 603.4 — the intervening-if reads both per-turn life tallies (`combine:
// "any"`: gained OR lost). CR 118.12 — "unless they [do X] or [do Y]" is two
// sequential `mayPay` offers to the targeted opponent (sacrifice first, then
// discard only if the sacrifice was declined), the same either/or shape as
// Thrull Wizard's {B} or {3}: paying either saves them, so it is
// outcome-identical to one three-way prompt. Declining both loses 3 life
// (CR 119.3). A leg the opponent cannot afford (no nonland permanent, empty
// hand) is never offered, so they lose the life.
// hand-tail: At the beginning of your end step, if you gained or lost life this turn, target opponent loses 3 life unless they sacrifice a nonland permanent of their choice or discard a card. (#13475)
export const starseerMentor = defineCard(() => ({
    id: "6b2f6dc5-9fe8-49c1-b24c-1d99ce1da619", // BLB 233
    name: "Starseer Mentor",
    rarity: "uncommon",
    oracleText:
        "Flying, vigilance\nAt the beginning of your end step, if you gained or lost life this turn, target opponent loses 3 life unless they sacrifice a nonland permanent of their choice or discard a card.",
    manaCost: { X: 3, W: 1, B: 1 },
    types: ["Creature"],
    subtypes: ["Bat", "Warlock"],
    power: 3,
    toughness: 5,
    staticAbilities: ["flying", "vigilance"],
    triggerDescriptors: [
        {
            id: "starseer-mentor-end-step",
            oracleText:
                "At the beginning of your end step, if you gained or lost life this turn, target opponent loses 3 life unless they sacrifice a nonland permanent of their choice or discard a card.",
            head: { kind: "phase", phase: "END_STEP", scope: "your" },
            condition: {
                kind: "life-changed-this-turn",
                player: "you",
                directions: ["gained", "lost"],
                combine: "any",
            },
            targetRequirement: {
                type: "player",
                count: 1,
                controller: "opponent",
            },
            effects: [
                {
                    op: "mayPay",
                    player: { target: 0 },
                    cost: {
                        permanent: {
                            action: "sacrifice",
                            filter: { excludeTypes: "Land" },
                            count: 1,
                        },
                    },
                    prompt: "Sacrifice a nonland permanent (or discard a card next) to avoid losing 3 life (Starseer Mentor)?",
                    bind: "$sacrificed",
                },
                {
                    op: "if",
                    predicate: { not: { binding: "$sacrificed" } },
                    then: [
                        {
                            op: "mayPay",
                            player: { target: 0 },
                            cost: {
                                hand: {
                                    action: "discard",
                                    requirements: [{ filter: {}, count: 1 }],
                                },
                            },
                            prompt: "Discard a card to avoid losing 3 life (Starseer Mentor)?",
                            bind: "$discarded",
                        },
                        {
                            op: "if",
                            predicate: { not: { binding: "$discarded" } },
                            then: [
                                {
                                    op: "loseLife",
                                    player: { target: 0 },
                                    amount: 3,
                                },
                            ],
                        },
                    ],
                },
            ],
        },
    ],
}));
