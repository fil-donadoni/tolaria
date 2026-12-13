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
