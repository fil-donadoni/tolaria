// FRA — blue cards, split by colour per ADR 0043. The registry's
// `import * as fra from "./sets/fra/index.cards"` re-exports this module.
// Cards are classified by the colour identity of their mana cost:
// lands and colourless artifacts (no coloured cost) live in colorless.ts.

import { defineCard, type EffectOp } from "../../types";
import { ILLUSION_TOKEN } from "../../sharedTokens";

// Sphinx of False Conclusions — {2}{U}{U} Creature — Sphinx Illusion 4/2 (FRA,
// issue #7250, Vintage Cube). Flash, flying; "Whenever this creature attacks,
// draw a card, then discard a card." and "When this creature dies, if it isn't
// a token, create a token that's a copy of it."
//
// Authored DSL-first (ADR 0045) out of shipped Ops: the loot is `draw` →
// `choice` (choose-hand-card) → `discard` (CR 701.9, same shape as
// Currency Converter, `ncc/colorless.cards.ts`); the dies half is
// `createTokenCopy` of `{ ref: "$source" }` (CR 707.2), which recovers the
// dead creature from the last-known copiable values (CR 608.2h / 111.12).
//
// The "if it isn't a token" clause is the `departed-not-token` condition
// (CR 603.4), read off the death event's token snapshot — the token copy
// carries the same dies trigger (CR 707.2), but its own death fails the
// clause, so the chain ends after one copy (precedent: Vaultborn Tyrant,
// `big/green.cards.ts`).
// hand-tail: create a token that's a copy of it (#7250)
export const sphinxOfFalseConclusions = defineCard(() => ({
    id: "08ffbd51-2bd3-4262-8809-09576ce2b6f5",
    name: "Sphinx of False Conclusions",
    rarity: "rare",
    oracleText:
        "Flash\nFlying\nWhenever this creature attacks, draw a card, then discard a card.\nWhen this creature dies, if it isn't a token, create a token that's a copy of it.",
    manaCost: { X: 2, U: 2 },
    types: ["Creature"],
    subtypes: ["Sphinx", "Illusion"],
    power: 4,
    toughness: 2,
    staticAbilities: ["flash", "flying"],
    triggerDescriptors: [
        {
            id: "sphinx-of-false-conclusions-attack-loot",
            oracleText:
                "Whenever this creature attacks, draw a card, then discard a card.",
            head: { kind: "attacks" },
            effects: [
                { op: "draw", player: "controller", count: 1 },
                {
                    op: "choice",
                    kind: "choose-hand-card",
                    player: "controller",
                    zone: "hand",
                    count: 1,
                    prompt: "Sphinx of False Conclusions: discard a card.",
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
            id: "sphinx-of-false-conclusions-dies-copy",
            oracleText:
                "When this creature dies, if it isn't a token, create a token that's a copy of it.",
            head: { kind: "died", scope: "self" },
            // CR 603.4 — the intervening "if", read off the death event.
            condition: { kind: "departed-not-token" },
            effects: [
                {
                    op: "createTokenCopy",
                    source: { ref: "$source" },
                    controller: "controller",
                },
            ],
        },
    ],
}));

/** Counter name of the CR 122.1d stun counter (`STUN_COUNTER` in
 *  `gre/replacements.ts`, which a card module does not import). */
const STUN = "stun";

/** "tap up to that many target creatures and put a stun counter on each of
 *  them" — the reflexive ability's body, over however many targets were
 *  announced (CR 601.2c: 0 to the cap). */
const TAP_AND_STUN_TARGETS: EffectOp[] = [
    {
        op: "forEach",
        select: { set: "targets" },
        effects: [
            { op: "tapUntap", action: "tap", target: { ref: "$each" } },
            {
                op: "counters",
                action: "add",
                counter: STUN,
                target: { ref: "$each" },
                count: 1,
            },
        ],
    },
];

/** A reflexive "When you discard one or more nonland cards this way" ability
 *  announcing up to `max` target creatures (CR 603.12, CR 603.3d). */
const reflexiveTapAndStun = (max: number): EffectOp => ({
    op: "reflexiveTrigger",
    oracleText:
        "When you discard one or more nonland cards this way, tap up to that many target creatures and put a stun counter on each of them.",
    targetRequirement: { type: "Creature", count: { min: 0, max } },
    effects: TAP_AND_STUN_TARGETS,
});

/** The nonland cards the ETB's discard put into a graveyard (the Seasoned
 *  Pyromancer count, `mh1/red.cards.ts`). */
const NONLAND_DISCARDED = {
    count: {
        zone: "graveyard",
        controller: "controller",
        filter: { excludeType: "Land" },
        picks: { ref: "$discarded" },
    },
} as const;

// Seasoned Cryomancer — {1}{U}{U} Creature — Human Wizard 2/2 (FRA, issue
// #7248, Vintage Cube). "When this creature enters, draw two cards, then
// discard two cards. When you discard one or more nonland cards this way, tap
// up to that many target creatures and put a stun counter on each of them.
// {3}{U}{U}, Exile this card from your graveyard: Draw two cards."
//
// Seasoned Pyromancer's shape (`mh1/red.cards.ts`): a two-card `discard-hand`
// pick bound as a Picks Binding, the `discard`, and a `count` construct over
// that binding narrowed to nonland cards, read once after the discard
// (CR 701.9, CR 608.2h). The second sentence is a REFLEXIVE trigger
// (CR 603.12): its "up to that many" target count is fixed as it goes on the
// stack (CR 603.3d, CR 601.2c) and a reflexive requirement cannot read the
// resolving script's bindings, so the count is branched here — 2 or more
// nonland discards announce up to two targets, exactly one announces up to
// one (a discard of two never exceeds two). Stun counters are engine rules
// (CR 122.1d, `applyUntapReplacements`). The graveyard ability exiles its own
// source as the cost and functions only from the graveyard (CR 113.6m).
// compiler-gap: When you discard one or more nonland cards this way, tap up to that many target creatures and put a stun counter on each of them (#7219)
export const seasonedCryomancer = defineCard(() => ({
    id: "51d86875-420d-4e82-b69c-4feeb99c9428",
    name: "Seasoned Cryomancer",
    rarity: "mythic",
    oracleText:
        "When this creature enters, draw two cards, then discard two cards. When you discard one or more nonland cards this way, tap up to that many target creatures and put a stun counter on each of them.\n{3}{U}{U}, Exile this card from your graveyard: Draw two cards.",
    manaCost: { X: 1, U: 2 },
    types: ["Creature"],
    subtypes: ["Human", "Wizard"],
    power: 2,
    toughness: 2,
    triggerDescriptors: [
        {
            id: "seasoned-cryomancer-etb",
            oracleText:
                "When this creature enters, draw two cards, then discard two cards. When you discard one or more nonland cards this way, tap up to that many target creatures and put a stun counter on each of them.",
            head: { kind: "entered", scope: "self" },
            effects: [
                { op: "draw", player: "controller", count: 2 },
                {
                    op: "choice",
                    kind: "discard-hand",
                    player: "controller",
                    zone: "hand",
                    count: 2,
                    prompt: "Discard two cards.",
                    bind: "$discarded",
                },
                {
                    op: "discard",
                    player: "controller",
                    cards: { ref: "$discarded" },
                },
                {
                    op: "if",
                    predicate: { left: NONLAND_DISCARDED, op: "ge", right: 1 },
                    then: [
                        {
                            op: "if",
                            predicate: {
                                left: NONLAND_DISCARDED,
                                op: "ge",
                                right: 2,
                            },
                            then: [reflexiveTapAndStun(2)],
                            else: [reflexiveTapAndStun(1)],
                        },
                    ],
                },
            ],
        },
    ],
    activatedAbilities: [
        {
            id: "seasoned-cryomancer-graveyard",
            oracleText:
                "{3}{U}{U}, Exile this card from your graveyard: Draw two cards.",
            cost: { mana: { X: 3, U: 2 }, exileThis: true },
            useStack: true,
            activateFromGraveyard: true,
            effects: [{ op: "draw", player: "controller", count: 2 }],
        },
    ],
}));

// Precise Redaction — {1}{U} Instant. "Counter target white or black spell."
//
// CR 701.6a counter: the spell is removed from the stack without resolving.
// The target is restricted at announcement to a spell that is white OR black
// (CR 202.2 — a multicolor spell with either colour qualifies), the
// OR-semantics `colorFilterAny` filter over a `spell` target (precedent:
// Flashfreeze, `csp/blue.cards.ts`).
// hand-tail: Counter target white or black spell. (#11588)
export const preciseRedaction = defineCard(() => ({
    id: "9244efad-35ab-45c0-b173-4bc68276cb67",
    name: "Precise Redaction",
    rarity: "uncommon",
    oracleText: "Counter target white or black spell.",
    manaCost: { X: 1, U: 1 },
    types: ["Instant"],
    targetRequirement: {
        type: "spell",
        count: 1,
        colorFilterAny: ["W", "B"],
    },
    effects: [{ op: "counter", target: { target: 0 } }],
}));

// The Theorist, Jace Beleren — {2}{U}{U} Legendary Planeswalker — Jace,
// starting loyalty 3 (CR 306.5b; FRA, issue #11591, Pioneer Azorius Control).
//
// "At the beginning of each opponent's draw step, you draw a card." — a
// CR 603.2 draw-step trigger, `scope: "opponents"` (once per
// opponent's draw step, the Abhorrent Oculus shape); the body draws for the
// CONTROLLER, never the opponent whose step it is.
//
// "+1: Create a 1/1 blue Illusion creature token." — CR 606 loyalty ability,
// a vanilla `createToken`.
//
// "−2: For each opponent, return up to one target artifact or creature that
// player controls to its owner's hand." — CR 601.2c "up to one" target an
// opponent controls; the engine is two-player (solo seats included), so
// "each opponent" is the single `controller: "opponent"` requirement. An
// unfilled slot resolves to undefined and the `moveZone` skips (CR 608.2b);
// a card returns to its OWNER's hand (CR 400.3).
//
// "−6: Draw three cards. Then put X +1/+1 counters on each creature you
// control, where X is the number of cards in your hand." — X is read after
// the draw (CR 608.2c, "then"), and the hand does not change while the
// counters go on, so reading it per creature equals reading it once.
// hand-tail: At the beginning of each opponent's draw step, you draw a card. (#11591)
// hand-tail: -2: For each opponent, return up to one target artifact or creature that player controls to its owner's hand. (#11591)
// hand-tail: -6: Draw three cards. Then put X +1/+1 counters on each creature you control, where X is the number of cards in your hand. (#11591)
export const theTheoristJaceBeleren = defineCard(() => ({
    id: "20bb8c55-4b0b-425f-8201-b54fa2fdde86",
    name: "The Theorist, Jace Beleren",
    rarity: "mythic",
    manaCost: { X: 2, U: 2 },
    types: ["Planeswalker"],
    subtypes: ["Jace"],
    supertypes: ["Legendary"],
    loyalty: 3,
    oracleText:
        "At the beginning of each opponent's draw step, you draw a card.\n+1: Create a 1/1 blue Illusion creature token.\n\u22122: For each opponent, return up to one target artifact or creature that player controls to its owner's hand.\n\u22126: Draw three cards. Then put X +1/+1 counters on each creature you control, where X is the number of cards in your hand.",
    triggerDescriptors: [
        {
            id: "the-theorist-jace-beleren-draw",
            oracleText:
                "At the beginning of each opponent's draw step, you draw a card.",
            head: { kind: "phase", phase: "DRAW", scope: "opponents" },
            effects: [{ op: "draw", player: "controller", count: 1 }],
        },
    ],
    activatedAbilities: [
        {
            id: "the-theorist-jace-beleren-plus1",
            cost: { loyalty: 1 },
            useStack: true,
            oracleText: "+1: Create a 1/1 blue Illusion creature token.",
            effects: [
                {
                    op: "createToken",
                    token: ILLUSION_TOKEN,
                    controller: "controller",
                    count: 1,
                },
            ],
        },
        {
            id: "the-theorist-jace-beleren-minus2",
            cost: { loyalty: -2 },
            useStack: true,
            oracleText:
                "\u22122: For each opponent, return up to one target artifact or creature that player controls to its owner's hand.",
            targetRequirement: {
                type: ["Artifact", "Creature"],
                count: { min: 0, max: 1 },
                controller: "opponent",
            },
            effects: [{ op: "moveZone", target: { target: 0 }, to: "hand" }],
        },
        {
            id: "the-theorist-jace-beleren-minus6",
            cost: { loyalty: -6 },
            useStack: true,
            oracleText:
                "\u22126: Draw three cards. Then put X +1/+1 counters on each creature you control, where X is the number of cards in your hand.",
            effects: [
                { op: "draw", player: "controller", count: 3 },
                {
                    op: "forEach",
                    select: {
                        set: "permanents",
                        zone: "battlefield",
                        controller: "controller",
                        filter: { type: "Creature" },
                    },
                    effects: [
                        {
                            op: "counters",
                            action: "add",
                            counter: "+1/+1",
                            target: { ref: "$each" },
                            count: {
                                count: {
                                    zone: "hand",
                                    controller: "controller",
                                },
                            },
                        },
                    ],
                },
            ],
        },
    ],
}));
