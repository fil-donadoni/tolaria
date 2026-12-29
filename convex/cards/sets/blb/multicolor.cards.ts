// blb — multicolor cards (ADR 0043 colour split).

import { defineCard } from "../../types";
import type { SpellContext } from "../../types";
import { RAL_CRACKLING_WIT_EMBLEM_ID } from "../../emblems";
import { OTTER_TOKEN } from "../../sharedTokens";

// Alania, Divergent Storm — {3}{U}{R} Legendary Creature — Otter Wizard 3/5.
// "Whenever you cast a spell, if it's the first instant spell, the first
//  sorcery spell, or the first Otter spell other than Alania you've cast this
//  turn, you may have target opponent draw a card. If you do, copy that spell.
//  You may choose new targets for the copy."
//
// CR 603.4 — "if it's the first …" is an intervening-if, checked as the spell
// becomes cast and again on resolution against the caster's pre-cast record,
// so a later spell cast in response does not undo it. The `any-of` over three
// first-spell readings is the printed "or": the per-type tally answers the
// instant and the sorcery (`nth-spell-of-type-this-turn`, CR 205.2b), the
// per-spell record answers the Otter, leaving spells of this card out of both
// sides (`exceptSelf`, CR 601.2i + 205.3).
// CR 603.3d — the opponent is targeted as the trigger goes on the stack, even
// if the controller later declines the draw. CR 603.5 — "you may" is a
// cost-less yes/no, and "if you do" copies only after the opponent has drawn.
// CR 707.10 — the copy is put on the stack under Alania's controller and is
// not cast, so it triggers nothing; CR 707.10c — new targets are offered.
// Skipped when the spell already left the stack (CR 608.2b).
// protocol card: the copied spell is the TRIGGERING spell, named by the cast
// event; written before `copySpell` took `$event.spell`; same primitives as
// Fork.
// hand-tail: Whenever you cast a spell, if it's the first instant spell, the first sorcery spell, or the first Otter spell other than Alania you've cast this turn, you may have target opponent draw a card. If you do, copy that spell. You may choose new targets for the copy. (#13480)
export const alaniaDivergentStorm = defineCard(() => ({
    id: "436d6a84-4cea-4ca7-94aa-9d08280652af", // BLB 204
    name: "Alania, Divergent Storm",
    rarity: "rare",
    oracleText:
        "Whenever you cast a spell, if it's the first instant spell, the first sorcery spell, or the first Otter spell other than Alania you've cast this turn, you may have target opponent draw a card. If you do, copy that spell. You may choose new targets for the copy.",
    manaCost: { X: 3, U: 1, R: 1 },
    types: ["Creature"],
    supertypes: ["Legendary"],
    subtypes: ["Otter", "Wizard"],
    power: 3,
    toughness: 5,
    triggerDescriptors: [
        {
            id: "alania-cast-copy",
            oracleText:
                "Whenever you cast a spell, if it's the first instant spell, the first sorcery spell, or the first Otter spell other than Alania you've cast this turn, you may have target opponent draw a card. If you do, copy that spell. You may choose new targets for the copy.",
            head: { kind: "spell-cast", scope: "you" },
            condition: {
                kind: "any-of",
                conditions: [
                    {
                        kind: "nth-spell-of-type-this-turn",
                        n: 1,
                        type: "Instant",
                    },
                    {
                        kind: "nth-spell-of-type-this-turn",
                        n: 1,
                        type: "Sorcery",
                    },
                    {
                        kind: "first-spell-of-subtype-this-turn",
                        subtype: "Otter",
                        exceptSelf: true,
                    },
                ],
            },
            targetRequirement: {
                type: "player",
                count: 1,
                controller: "opponent",
            },
            resolve: (ctx: SpellContext, event) => {
                if (event.type !== "SPELL_CAST") return;
                const opponent = ctx.targets[0];
                if (!opponent || opponent.type !== "player") return;
                // CR 121.3a — an opponent who can't draw can't be made to.
                if (!ctx.canChooseToDraw(opponent.id, 1)) return;
                const accepted = ctx.requestMayPay({
                    playerId: ctx.controller,
                    choiceId: "alania-draw-copy",
                    prompt: "Have target opponent draw a card? If you do, copy that spell.",
                    offeredDraw: { playerId: opponent.id, count: 1 },
                });
                if (accepted === undefined) return; // suspended on the decision
                if (!accepted) return;
                ctx.drawCards(opponent.id, 1);
                const copyId = ctx.copyStackItem(event.spellInstanceId);
                if (copyId) ctx.requestCopyRetarget(copyId);
            },
            // aiEffects — the Bot's context-free sketch of the body above,
            // never executed. The opponent's draw is the price; the copy
            // stands in as one card of the controller's own (CR 707.10: it
            // resolves the copied spell's script, which no context-free
            // reading can see, so `copySpell` prices 0 and cannot carry it).
            // The opponent is named `"opponent"`, not the `{ target: 0 }`
            // slot, which a context-free reading takes for the controller.
            aiEffects: [
                { op: "draw", player: "opponent", count: 1 },
                { op: "draw", player: "controller", count: 1 },
            ],
        },
    ],
}));

// Finneas, Ace Archer — {G}{W} Legendary Creature — Rabbit Archer 2/2.
// "Reach, vigilance
//  Whenever Finneas attacks, put a +1/+1 counter on each other creature you
//  control that's a token or a Rabbit. Then if creatures you control have total
//  power 10 or greater, draw a card."
//
// "a token or a Rabbit" spans two filter fields, so it is the `any` clause
// beside the creature type; a Rabbit token matches both and still gets one
// counter. CR 608.2c — "Then if"
// is read after the counters are on, so the powers summed (CR 208.1) include
// them, and Finneas's own power counts: only the counters say "other".
//
// hand-tail: Whenever {self} attacks, put a +1/+1 counter on each other creature you control that's a token or a Rabbit. Then if creatures you control have total power 10 or greater, draw a card. (#14047)
export const finneasAceArcher = defineCard(() => ({
    id: "0dee197d-c313-4364-b52c-f83d5f579bc3", // BLB 212
    name: "Finneas, Ace Archer",
    rarity: "rare",
    oracleText:
        "Reach, vigilance\nWhenever Finneas attacks, put a +1/+1 counter on each other creature you control that's a token or a Rabbit. Then if creatures you control have total power 10 or greater, draw a card.",
    manaCost: { G: 1, W: 1 },
    supertypes: ["Legendary"],
    types: ["Creature"],
    subtypes: ["Rabbit", "Archer"],
    power: 2,
    toughness: 2,
    staticAbilities: ["reach", "vigilance"],
    triggerDescriptors: [
        {
            id: "finneas-ace-archer-attacks",
            oracleText:
                "Whenever Finneas attacks, put a +1/+1 counter on each other creature you control that's a token or a Rabbit. Then if creatures you control have total power 10 or greater, draw a card.",
            head: { kind: "attacks", scope: "self" },
            effects: [
                {
                    op: "forEach",
                    select: {
                        set: "permanents",
                        zone: "battlefield",
                        controller: "controller",
                        filter: {
                            type: "Creature",
                            any: [{ isToken: true }, { subtype: "Rabbit" }],
                        },
                        excludeSource: true,
                    },
                    effects: [
                        {
                            op: "counters",
                            action: "add",
                            counter: "+1/+1",
                            target: { ref: "$each" },
                            count: 1,
                        },
                    ],
                },
                {
                    op: "if",
                    predicate: {
                        left: { totalPower: { of: "controller" } },
                        op: "ge",
                        right: 10,
                    },
                    then: [{ op: "draw", player: "controller", count: 1 }],
                },
            ],
        },
    ],
}));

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
                            filter: {
                                types: [
                                    "Artifact",
                                    "Battle",
                                    "Creature",
                                    "Enchantment",
                                    "Land",
                                    "Planeswalker",
                                ],
                                excludeTypes: ["Land"],
                            },
                            count: 1,
                        },
                    },
                    prompt: 'Sacrifice a nonland permanent to avoid "target opponent loses 3 life"?',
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
                            prompt: 'Discard a card to avoid "target opponent loses 3 life"?',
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
