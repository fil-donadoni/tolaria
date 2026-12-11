// TLA — blue cards, split by colour per ADR 0043. The registry's
// `import * as tla from "./sets/tla/index.cards"` re-exports this module.
// Cards are classified by the colour identity of their mana cost (CR 202.2):
// lands and colourless artifacts (no coloured cost) live in colorless.ts.

import { defineCard, PERMANENT_TYPES } from "../../types";
import { enteredTrigger } from "../../abilities/triggers/enteredTrigger";
import { tappedTrigger } from "../../abilities/triggers/tappedTrigger";
import { cardsPutIntoLibraryTrigger } from "../../abilities/triggers/cardsPutIntoLibraryTrigger";
import { librarySearchedTrigger } from "../../abilities/triggers/librarySearchedTrigger";
import { SPIRIT_SPIRITS_ONLY_COMBAT_TOKEN } from "../../sharedTokens";

// Wan Shi Tong, Librarian — {X}{U}{U} Legendary Creature — Bird Spirit 1/1, TLA
// #78. The ETB is a CR 603.6a TRIGGERED ability, not `entersWith` (the Oracle
// line is "When ~ enters, put X counters…"), so its X is the reserved
// `$source.chosenXOnCast` read (CR 400.7d), never `{ X: true }`, which reads the
// trigger's own stack item. "Half X, rounded down" is `divide` (CR 107.1a). A
// source gone before the trigger resolves takes no counters (CR 400.7), yet the
// draw still reads its last-known X (CR 608.2h). The second ability is the
// `LIBRARY_SEARCHED` trigger, which never fires on a look-pick prompt.
//
// hand-tail: "When Wan Shi Tong enters, put X +1/+1 counters on him. Then draw half X cards, rounded down." (#1993)
// hand-tail: "Whenever an opponent searches their library, put a +1/+1 counter on Wan Shi Tong and draw a card." (#1993)
export const wanShiTongLibrarian = defineCard(() => ({
    id: "e20da6b5-1057-4a28-9e85-07de714e262f",
    name: "Wan Shi Tong, Librarian",
    rarity: "mythic",
    oracleText:
        "Flash\nFlying, vigilance\nWhen Wan Shi Tong enters, put X +1/+1 counters on him. Then draw half X cards, rounded down.\nWhenever an opponent searches their library, put a +1/+1 counter on Wan Shi Tong and draw a card.",
    manaCost: { X: "X", U: 2 },
    types: ["Creature"],
    supertypes: ["Legendary"],
    subtypes: ["Bird", "Spirit"],
    power: 1,
    toughness: 1,
    staticAbilities: ["flash", "flying", "vigilance"],
    triggeredAbilities: [
        enteredTrigger({
            id: "wan-shi-tong-librarian-etb",
            oracleText:
                "When Wan Shi Tong enters, put X +1/+1 counters on him. Then draw half X cards, rounded down.",
            scope: "self",
            effects: [
                {
                    op: "counters",
                    action: "add",
                    counter: "+1/+1",
                    count: { ref: "$source.chosenXOnCast" },
                    target: { ref: "$source" },
                },
                {
                    op: "draw",
                    player: "controller",
                    count: {
                        divide: {
                            value: { ref: "$source.chosenXOnCast" },
                            by: 2,
                            rounding: "down",
                        },
                    },
                },
            ],
        }),
        librarySearchedTrigger({
            id: "wan-shi-tong-librarian-opponent-search",
            oracleText:
                "Whenever an opponent searches their library, put a +1/+1 counter on Wan Shi Tong and draw a card.",
            scope: "opponents",
            effects: [
                {
                    op: "counters",
                    action: "add",
                    counter: "+1/+1",
                    count: 1,
                    target: { ref: "$source" },
                },
                { op: "draw", player: "controller", count: 1 },
            ],
        }),
    ],
}));

// Wan Shi Tong, All-Knowing (issue #3242) — {3}{U}{U} Legendary Creature —
// Bird Spirit 4/4, TLE #98. The ETB's chooser is the target's OWNER, who may be
// the opponent: `optionChoice` routed through `{ ownerOf }` (CR 108.3), each
// mode a positional library insert into that owner's library (CR 400.3). The
// second ability fires once per batch of cards put into any library from
// another zone (`CARDS_PUT_INTO_LIBRARY`, CR 603.2c) — its own ETB's move
// included, so the ETB resolving makes two Spirits. Scry, surveil and other
// reorders never trigger it (the official ruling).
//
// hand-tail: "When Wan Shi Tong enters, target nonland permanent's owner puts it into their library second from the top or on the bottom." (#4195)
// hand-tail: "Whenever one or more cards are put into a library from anywhere, create two 1/1 colorless Spirit creature tokens" (#4195)
export const wanShiTongAllKnowing = defineCard(() => ({
    id: "777fcc21-2856-4181-8ecd-c272f9769e36",
    name: "Wan Shi Tong, All-Knowing",
    rarity: "mythic",
    oracleText:
        "Flying\nWhen Wan Shi Tong enters, target nonland permanent's owner puts it into their library second from the top or on the bottom.\nWhenever one or more cards are put into a library from anywhere, create two 1/1 colorless Spirit creature tokens with \"This token can't block or be blocked by non-Spirit creatures.\"",
    manaCost: { X: 3, U: 2 },
    types: ["Creature"],
    supertypes: ["Legendary"],
    subtypes: ["Bird", "Spirit"],
    power: 4,
    toughness: 4,
    staticAbilities: ["flying"],
    triggeredAbilities: [
        enteredTrigger({
            id: "wan-shi-tong-all-knowing-etb-tuck",
            oracleText:
                "When Wan Shi Tong enters, target nonland permanent's owner puts it into their library second from the top or on the bottom.",
            scope: "self",
            // CR 115.1c — "target nonland permanent" (any controller's).
            targetRequirement: {
                type: [...PERMANENT_TYPES],
                excludeTypes: "Land",
                count: 1,
            },
            effects: [
                {
                    op: "optionChoice",
                    player: { ownerOf: { target: 0 } },
                    prompt: "Put it into your library second from the top or on the bottom?",
                    modes: [
                        {
                            id: "second-from-top",
                            label: "Second from the top",
                            effects: [
                                {
                                    op: "moveZone",
                                    target: { target: 0 },
                                    to: "library",
                                    position: 2,
                                },
                            ],
                        },
                        {
                            id: "bottom",
                            label: "On the bottom",
                            effects: [
                                {
                                    op: "moveZone",
                                    target: { target: 0 },
                                    to: "library",
                                    position: "bottom",
                                },
                            ],
                        },
                    ],
                },
            ],
        }),
        cardsPutIntoLibraryTrigger({
            id: "wan-shi-tong-all-knowing-library-spirits",
            oracleText:
                'Whenever one or more cards are put into a library from anywhere, create two 1/1 colorless Spirit creature tokens with "This token can\'t block or be blocked by non-Spirit creatures."',
            scope: "any",
            effects: [
                {
                    op: "createToken",
                    token: SPIRIT_SPIRITS_ONLY_COMBAT_TOKEN,
                    count: 2,
                    controller: "controller",
                },
            ],
        }),
    ],
}));

// Boomerang Basics — {U} Sorcery — Lesson, TLA. "Return target nonland
// permanent to its owner's hand. If you controlled that permanent, draw a
// card."
//
// "Controlled" is a CR 608.2h last-known-information question, but
// `objectMatchesFilter` reads the live battlefield only, so the `if` is
// evaluated BEFORE the bounce and each branch carries the same `moveZone`;
// only the controlled branch draws. The draw follows the bounce, as the
// Oracle text orders it (CR 608.2c).
//
// hand-tail: If you controlled that permanent, draw a card (#7229)
export const boomerangBasics = defineCard(() => ({
    id: "17ab958a-abc6-472e-ad6a-97c731d89c74",
    rarity: "uncommon",
    name: "Boomerang Basics",
    oracleText:
        "Return target nonland permanent to its owner's hand. If you controlled that permanent, draw a card.",
    manaCost: { U: 1 },
    types: ["Sorcery"],
    subtypes: ["Lesson"],
    // CR 115.1a — "target nonland permanent" (any controller's).
    targetRequirement: {
        type: [...PERMANENT_TYPES],
        count: 1,
        excludeTypes: "Land",
    },
    effects: [
        {
            op: "if",
            predicate: {
                objectMatchesFilter: { target: 0 },
                filter: {},
                controlledBy: "controller",
            },
            then: [
                { op: "moveZone", target: { target: 0 }, to: "hand" },
                { op: "draw", player: "controller", count: 1 },
            ],
            else: [{ op: "moveZone", target: { target: 0 }, to: "hand" }],
        },
    ],
}));

// Accumulate Wisdom — {1}{U} Instant — Lesson, TLA. "Look at the top three
// cards of your library. Put one of those cards into your hand and the rest on
// the bottom of your library in any order. Put each of those cards into your
// hand instead if there are three or more Lesson cards in your graveyard."
//
// CR 401.4 look + CR 608.2c: the condition is read as the spell resolves (the
// spell itself is still on the stack, CR 608.2n, so it never counts toward its
// own threshold). `if` selects between the two `lookDistribute` shapes over the
// SAME three-card window: take 1 and bottom the rest in a chosen order, or take
// all three (nothing is left to bottom).
// hand-tail: Put each of those cards into your hand instead if there are three or more Lesson cards in your graveyard. (#11560)
export const accumulateWisdom = defineCard(() => ({
    id: "a6335319-6c92-40d4-ab2d-c06c79049c30",
    name: "Accumulate Wisdom",
    rarity: "uncommon",
    oracleText:
        "Look at the top three cards of your library. Put one of those cards into your hand and the rest on the bottom of your library in any order. Put each of those cards into your hand instead if there are three or more Lesson cards in your graveyard.",
    manaCost: { U: 1, X: 1 },
    types: ["Instant"],
    subtypes: ["Lesson"],
    effects: [
        {
            op: "if",
            predicate: {
                left: {
                    count: {
                        zone: "graveyard",
                        controller: "controller",
                        filter: { subtype: "Lesson" },
                    },
                },
                op: "ge",
                right: 3,
            },
            then: [
                {
                    op: "lookDistribute",
                    keepTo: "hand",
                    player: "controller",
                    look: 3,
                    take: 3,
                },
            ],
            else: [
                {
                    op: "lookDistribute",
                    keepTo: "hand",
                    player: "controller",
                    look: 3,
                    take: 1,
                },
            ],
        },
    ],
}));

// Gran-Gran — {U} Legendary Creature — Human Peasant Ally 1/2, TLA #54. "Whenever
// Gran-Gran becomes tapped, draw a card, then discard a card. Noncreature
// spells you cast cost {1} less to cast as long as there are three or more
// Lesson cards in your graveyard."
//
// Ability 1 is a CR 701.26a tap trigger (`tappedTrigger`, scope "self") whose
// body is the standard CR 121.1 draw then CR 701.9 discard loot, as a
// `choose-hand-card` pick + `discard` (the same pair Bazaar of Baghdad uses).
// Ability 2 is a CR 601.2f cost reduction gated by a CR 611.3a "as long as"
// `condition`, read against the whole board at every cost computation: the
// controller's graveyard holds three or more Lesson cards (CR 205.3k; the
// graveyard view carries `subtypes`, server and client alike). "Spells you cast"
// reads the caster (the announcer), not the card's zone owner (CR 601.2a).
// hand-tail: Noncreature spells you cast cost {1} less to cast as long as there are three or more Lesson cards in your graveyard. (#11565)
export const granGran = defineCard(() => ({
    id: "fa434b41-e5f7-4989-865a-95db67b05cb1",
    name: "Gran-Gran",
    rarity: "uncommon",
    oracleText:
        "Whenever Gran-Gran becomes tapped, draw a card, then discard a card.\nNoncreature spells you cast cost {1} less to cast as long as there are three or more Lesson cards in your graveyard.",
    manaCost: { U: 1 },
    types: ["Creature"],
    supertypes: ["Legendary"],
    subtypes: ["Human", "Peasant", "Ally"],
    power: 1,
    toughness: 2,
    triggeredAbilities: [
        tappedTrigger({
            id: "gran-gran-tap-loot",
            oracleText:
                "Whenever Gran-Gran becomes tapped, draw a card, then discard a card.",
            scope: "self",
            effects: [
                { op: "draw", player: "controller", count: 1 },
                {
                    op: "choice",
                    kind: "choose-hand-card",
                    player: "controller",
                    zone: "hand",
                    count: 1,
                    prompt: "Discard a card.",
                    bind: "$discard",
                },
                {
                    op: "discard",
                    player: "controller",
                    cards: { ref: "$discard" },
                },
            ],
        }),
    ],
    staticEffects: [
        {
            kind: "cost-modifier",
            appliesToSpell: (card, _ctx, effectSource, announcerId) =>
                !card.types.includes("Creature") &&
                announcerId !== undefined &&
                announcerId === effectSource?.controllerId,
            condition: (source, state) =>
                (
                    state.players.find((p) => p.id === source.controllerId)
                        ?.graveyard ?? []
                ).filter((c) => c.subtypes?.includes("Lesson") === true)
                    .length >= 3,
            costReduction: { X: 1 },
        },
    ],
}));
