// MH3 — green cards, split by colour per ADR 0043. The registry's
// `import * as mh3 from "./sets/mh3/index.cards"` re-exports this module.
// Cards are classified by the colour identity of their mana cost (CR 202.2):
// lands and colourless artifacts (no coloured cost) live in colorless.ts.

import type { ManaCost, PermanentView, TriggerStateView } from "../../types";
import { defineCard, PERMANENT_TYPES } from "../../types";
import { ELDRAZI_SPAWN_TOKEN, GREEN_INSECT_TOKEN } from "../../sharedTokens";
import { landfallTrigger } from "../../abilities/triggers/landfallTrigger";
import { eternalizeAbility } from "../../abilities/eternalize";
import { attacksTrigger } from "../../abilities/triggers/attacksTrigger";
import { adaptAbility } from "../../abilities/adapt";
import { counterAddedTrigger } from "../../abilities/triggers/counterAddedTrigger";
import { leftTrigger } from "../../abilities/triggers/leftTrigger";
import { spellCastTrigger } from "../../abilities/triggers/spellCastTrigger";
import { enteredTrigger } from "../../abilities/triggers/enteredTrigger";
import { phaseTrigger } from "../../abilities/triggers/phaseTrigger";

/** CR 111 — Fanatic of Rhonas's own printed eternalize token (tmh3 #15, a 4/4
 *  black Token Creature — Zombie Snake Druid). Pinned by hand: an eternalize token
 *  is created by `createTokenCopy`, which has no static spec to resolve a
 *  Token Print from. */
const FANATIC_OF_RHONAS_TOKEN_PRINT_ID = "6ef58164-4155-4e5b-8c16-f16f2ab65baa";

// Fanatic of Rhonas — {1}{G} Creature — Snake Druid, 1/4.
// "{T}: Add {G}. Ferocious — {T}: Add {G}{G}{G}{G}. Activate only if you
// control a creature with power 4 or greater." (Ferocious ability word —
// engine infra, no registry row.)
// "Eternalize {2}{G}{G}" (CR 702.129) is the shared `eternalizeAbility`
// factory (`convex/cards/abilities/eternalize.ts`): a graveyard-source,
// sorcery-speed activated ability whose cost exiles this card and whose script
// creates the CR 707.2 token copy — a 4/4 black Zombie Snake Druid with no mana
// cost, rendered as this card's own printed eternalize token (tmh3 #15).
export const fanaticOfRhonas = defineCard(() => ({
    id: "1f9fb33a-3b39-4aff-93b8-aedafe0ea694",
    rarity: "rare",
    name: "Fanatic of Rhonas",
    oracleText:
        "{T}: Add {G}.\nFerocious — {T}: Add {G}{G}{G}{G}. Activate only if you control a creature with power 4 or greater.\nEternalize {2}{G}{G} ({2}{G}{G}, Exile this card from your graveyard: Create a token that's a copy of it, except it's a 4/4 black Zombie Snake Druid with no mana cost. Eternalize only as a sorcery.)",
    manaCost: { X: 1, G: 1 },
    types: ["Creature"],
    subtypes: ["Snake", "Druid"],
    power: 1,
    toughness: 4,
    activatedAbilities: [
        {
            id: "tap-for-g",
            oracleText: "{T}: Add {G}.",
            cost: { tap: true },
            useStack: false,
            manaProduced: { G: 1 },
        },
        {
            id: "ferocious-tap-for-gggg",
            oracleText:
                "Ferocious — {T}: Add {G}{G}{G}{G}. Activate only if you control a creature with power 4 or greater.",
            cost: { tap: true },
            useStack: false,
            manaProduced: { G: 4 },
            canActivate(source: PermanentView, stv: TriggerStateView): boolean {
                const controllerId = source.controllerId;
                for (const player of stv.players) {
                    if (player.id !== controllerId) continue;
                    for (const p of player.battlefield) {
                        if (
                            p.types.includes("Creature") &&
                            (p.power ?? 0) >= 4
                        ) {
                            return true;
                        }
                    }
                }
                return false;
            },
        },
        // CR 702.129 — Eternalize {2}{G}{G}. The reminder text's "Zombie Snake
        // Druid" body is rendered from this card's own printed subtypes; the
        // real subtype union is computed by the copy effect at resolution.
        eternalizeAbility(
            { X: 2, G: 2 },
            ["Snake", "Druid"],
            FANATIC_OF_RHONAS_TOKEN_PRINT_ID
        ),
    ],
}));

// Malevolent Rumble — {1}{G} Sorcery (Cube FREE wave 3, issue #1531/#1525).
// "Reveal the top four cards of your library. You may put a permanent card
// from among them into your hand. Put the rest into your graveyard. Create a
// 0/1 colorless Eldrazi Spawn creature token with 'Sacrifice this token: Add
// {C}.'" (CR 701.20a reveal, CR 401.4 dig, CR 707.2 token creation.) Fully
// free — a `lookDistribute` Op (issue #984/#1101) with `reveal: "window"`
// (Reviving Vapors precedent) and `filter: { type: PERMANENT_TYPES }` (any of
// the six permanent card types, CR 300.1) expresses "a permanent card"
// exactly; `destination: "graveyard"` sends the rest there (Reviving Vapors'
// own `graveyard` leg). The Eldrazi Spawn is the shared
// `ELDRAZI_SPAWN_TOKEN` spec (`sharedTokens.ts`), pinned to its own printed
// Scryfall art.
// hand-tail: Reveal the top four cards of your library. You may put a permanent card from among them into your hand. Put the rest into your graveyard. Create a 0/1 colorless Eldrazi Spawn creature token with "Sacrifice this token: Add {C}." (#8505)
export const malevolentRumble = defineCard(() => ({
    id: "a178cfe8-f9fa-4255-88d0-54a0bed079f5",
    rarity: "common",
    name: "Malevolent Rumble",
    oracleText:
        'Reveal the top four cards of your library. You may put a permanent card from among them into your hand. Put the rest into your graveyard. Create a 0/1 colorless Eldrazi Spawn creature token with "Sacrifice this token: Add {C}."',
    manaCost: { X: 1, G: 1 },
    types: ["Sorcery"],
    effects: [
        {
            op: "lookDistribute",
            keepTo: "hand",
            player: "controller",
            look: 4,
            take: 1,
            optional: true,
            filter: { type: [...PERMANENT_TYPES] },
            destination: "graveyard",
            reveal: "window",
        },
        {
            op: "createToken",
            token: ELDRAZI_SPAWN_TOKEN,
            controller: "controller",
        },
    ],
}));

// Basking Broodscale — {1}{G} Creature — Eldrazi Lizard 2/2 (MH3 145).
// Devoid (CR 702.114a: the object is colorless) is the `devoid` keyword; the
// Adapt 1 activation is the shared `adaptAbility` (CR 701.46a). The counter
// trigger is `counterAddedTrigger` scoped to itself and narrowed to "+1/+1"
// (CR 122.6: counters "put on" an object), its optional "you may create"
// lowered as a cost-free `mayPay` gating `createToken` with the shared
// `ELDRAZI_SPAWN_TOKEN` spec.
// hand-tail: "Whenever one or more +1/+1 counters are put on this creature, you may create a 0/1 colorless Eldrazi Spawn creature token with \"Sacrifice this token: Add {C}.\"" (#8654)
export const baskingBroodscale = defineCard(() => ({
    id: "5feba5d6-99a6-4e9b-8a7d-90d955868fc3", // MH3 145
    rarity: "common",
    name: "Basking Broodscale",
    oracleText:
        'Devoid (This card has no color.)\n{1}{G}: Adapt 1. (If this creature has no +1/+1 counters on it, put a +1/+1 counter on it.)\nWhenever one or more +1/+1 counters are put on this creature, you may create a 0/1 colorless Eldrazi Spawn creature token with "Sacrifice this token: Add {C}."',
    manaCost: { X: 1, G: 1 },
    types: ["Creature"],
    subtypes: ["Eldrazi", "Lizard"],
    power: 2,
    toughness: 2,
    staticAbilities: ["devoid"],
    activatedAbilities: [
        adaptAbility({
            id: "basking-broodscale-adapt",
            n: 1,
            cost: { X: 1, G: 1 },
            costLabel: "{1}{G}",
        }),
    ],
    triggeredAbilities: [
        counterAddedTrigger({
            id: "basking-broodscale-spawn",
            oracleText:
                'Whenever one or more +1/+1 counters are put on this creature, you may create a 0/1 colorless Eldrazi Spawn creature token with "Sacrifice this token: Add {C}."',
            scope: "self",
            counterType: "+1/+1",
            effects: [
                {
                    op: "mayPay",
                    player: "controller",
                    prompt: "Create an Eldrazi Spawn token?",
                    bind: "$create",
                },
                {
                    op: "if",
                    predicate: { binding: "$create" },
                    then: [
                        {
                            op: "createToken",
                            token: ELDRAZI_SPAWN_TOKEN,
                            controller: "controller",
                        },
                    ],
                },
            ],
        }),
    ],
}));

// Thief of Existence — {1}{C}{G} Creature — Eldrazi, 3/4 (MH3 174). "Devoid.
// When you cast this spell, exile up to one target noncreature, nonland
// permanent an opponent controls with mana value 4 or less. If you do, Thief of
// Existence gains 'When this creature leaves the battlefield, target opponent
// draws a card.'"
//
// A cast trigger (CR 603.2 / CR 113.6k: it triggers while the spell is on the
// stack, `scope: "self"`) whose "up to one target" is a real announced target
// (CR 603.3d, `count 0..1`; the filter is `excludeTypes` Creature + Land,
// opponent's permanent, `mvFilter.max` 4). "If you do" is the `exile` Op's
// own `bind`, read by `boundMatchesFilter`: uncaptured (no target chosen, or it
// became illegal, CR 608.2b) reads false. The grant aims `grantAbility` at
// `$source`, the permanent SPELL on the stack: CR 400.7a carries an effect that
// changes a permanent spell's characteristics onto the permanent it becomes, so
// the leave trigger rides across the move (entry grant rider, issue #9453).
// The granted trigger is a `triggeredGrantTemplates` entry with its own
// opponent player target (CR 603.3d). Devoid is the shared `devoid` keyword.
// hand-tail: When you cast this spell, exile up to one target noncreature, nonland permanent an opponent controls with mana value 4 or less. If you do, {self} gains "When this creature leaves the battlefield, target opponent draws a card." (#8638)
export const thiefOfExistence = defineCard(() => ({
    id: "328b02ca-d8eb-401d-9c41-93f8eb909312", // MH3 174
    rarity: "rare",
    name: "Thief of Existence",
    oracleText:
        'Devoid (This card has no color.)\nWhen you cast this spell, exile up to one target noncreature, nonland permanent an opponent controls with mana value 4 or less. If you do, Thief of Existence gains "When this creature leaves the battlefield, target opponent draws a card."',
    manaCost: { X: 1, C: 1, G: 1 } as ManaCost,
    types: ["Creature"],
    subtypes: ["Eldrazi"],
    power: 3,
    toughness: 4,
    staticAbilities: ["devoid"],
    triggeredAbilities: [
        spellCastTrigger({
            id: "thief-of-existence-cast-exile",
            oracleText:
                'When you cast this spell, exile up to one target noncreature, nonland permanent an opponent controls with mana value 4 or less. If you do, Thief of Existence gains "When this creature leaves the battlefield, target opponent draws a card."',
            scope: "self",
            targetRequirement: {
                type: [...PERMANENT_TYPES],
                controller: "opponent",
                excludeTypes: ["Creature", "Land"],
                mvFilter: { max: 4 },
                count: { min: 0, max: 1 },
            },
            effects: [
                { op: "exile", target: { target: 0 }, bind: "$exiled" },
                {
                    op: "if",
                    predicate: {
                        boundMatchesFilter: { ref: "$exiled" },
                        filter: {},
                    },
                    then: [
                        {
                            op: "grantAbility",
                            target: { ref: "$source" },
                            grantedTriggeredId:
                                "thief-of-existence-granted-draw",
                        },
                    ],
                },
            ],
        }),
    ],
    triggeredGrantTemplates: [
        leftTrigger({
            id: "thief-of-existence-granted-draw",
            oracleText:
                "When this creature leaves the battlefield, target opponent draws a card.",
            scope: "self",
            targetRequirement: {
                type: "player",
                count: 1,
                controller: "opponent",
            },
            effects: [{ op: "draw", player: { target: 0 }, count: 1 }],
        }),
    ],
}));

// Springheart Nantuko — {1}{G} Enchantment Creature — Insect Monk, 1/1 (issue
// #2388, the FIRST Bestow card in the catalogue). "Bestow {1}{G} (If you cast
// this card for its bestow cost, it's an Aura spell with enchant creature. It
// becomes a creature again if it's not attached to a creature.) / Enchanted
// creature gets +1/+1. / Landfall — Whenever a land you control enters, you
// may pay {1}{G} if this permanent is attached to a creature you control. If
// you do, create a token that's a copy of that creature. If you didn't create
// a token this way, create a 1/1 green Insect creature token."
//
// THREE clauses, three shipped mechanisms and no new Op:
//
//  1. Bestow (CR 702.103) is engine/cost infra, not a card ability: the
//     `bestow` field below is the alternative COST (CR 702.103a says casting
//     bestowed "follows the rules for paying alternative costs"), and
//     `convex/gre/bestow.ts` owns the characteristic change (CR 702.103b), the
//     illegal-target-becomes-a-creature-spell rule (702.103e / 608.3b) and the
//     unattached-reverts-in-place rule (702.103f, the documented exception to
//     the CR 704.5m Aura SBA). No per-card code.
//  2. "Enchanted creature gets +1/+1" is the ordinary Aura `pt-buff`
//     `staticEffect` keyed on `attachedTo` (CR 613 layer 7c) — the SAME shape
//     Unstable Mutation (`arn/blue.cards.ts`) uses. It needs no bestow-awareness at
//     all: `attachedTo` is only ever set on this permanent by a bestowed cast,
//     so the buff switches itself off the instant CR 702.103f reverts it.
//  3. The landfall half is the shared `landfallTrigger` factory (CR 603.6a /
//     109.5) over a fully DSL body. "That creature" is `{ ref: "$host" }`, the
//     implicit attachment-host binding every Aura/Equipment ability already
//     gets (CR 303.4m); "attached to a creature YOU CONTROL" is
//     `objectMatchesFilter` + its `controlledBy` scope. An unattached source
//     seeds no `$host`, so the predicate reads false and the else-branch runs
//     — which is exactly the printed behaviour (no payment is offered, and the
//     plain Insect token is created).
export const springheartNantuko = defineCard(() => ({
    id: "54a3ea87-005e-4985-b2a5-21711d0b71c0",
    rarity: "rare",
    name: "Springheart Nantuko",
    oracleText:
        "Bestow {1}{G} (If you cast this card for its bestow cost, it's an Aura spell with enchant creature. It becomes a creature again if it's not attached to a creature.)\nEnchanted creature gets +1/+1.\nLandfall — Whenever a land you control enters, you may pay {1}{G} if this permanent is attached to a creature you control. If you do, create a token that's a copy of that creature. If you didn't create a token this way, create a 1/1 green Insect creature token.",
    manaCost: { X: 1, G: 1 },
    types: ["Enchantment", "Creature"],
    subtypes: ["Insect", "Monk"],
    power: 1,
    toughness: 1,
    // CR 702.103a — "Bestow {1}{G}" = "you pay {1}{G} rather than its mana
    // cost". Here the two happen to be equal, which is the printed card; the
    // engine reads them independently regardless.
    bestow: {
        id: "bestow",
        description: "Bestow {1}{G} (cast as an Aura — enchant creature)",
        mana: { X: 1, G: 1 },
    },
    staticEffects: [
        {
            // CR 613 layer 7c / 303.4m — "enchanted creature", i.e. whatever
            // this permanent is attached to.
            kind: "pt-buff",
            applies: (target, source) => target.id === source.attachedTo,
            power: 1,
            toughness: 1,
        },
    ],
    triggeredAbilities: [
        landfallTrigger({
            id: "springheart-nantuko-landfall",
            oracleText:
                "Landfall — Whenever a land you control enters, you may pay {1}{G} if this permanent is attached to a creature you control. If you do, create a token that's a copy of that creature. If you didn't create a token this way, create a 1/1 green Insect creature token.",
            effects: [
                {
                    op: "if",
                    // CR 109.5 — the may-pay is offered ONLY while this
                    // permanent is attached to a creature its controller
                    // controls. `$host` is seeded from the live `attachedTo`
                    // as the trigger begins resolving (CR 608.2), so an
                    // unattached Nantuko — or one bestowed onto an opponent's
                    // creature, or whose host changed control — falls to the
                    // else-branch with no prompt at all.
                    predicate: {
                        objectMatchesFilter: { ref: "$host" },
                        filter: { type: "Creature" },
                        controlledBy: "controller",
                    },
                    then: [
                        {
                            op: "mayPay",
                            player: "controller",
                            cost: { mana: { X: 1, G: 1 } },
                            prompt: "Pay {1}{G} to copy the enchanted creature?",
                            bind: "$paid",
                        },
                        {
                            op: "if",
                            predicate: { binding: "$paid" },
                            then: [
                                {
                                    // CR 707.2 — "a token that's a copy of
                                    // that creature", i.e. of the host.
                                    op: "createTokenCopy",
                                    source: { ref: "$host" },
                                    controller: "controller",
                                },
                            ],
                            // "If you DIDN'T create a token this way" — the
                            // declined branch still makes the Insect.
                            else: [
                                {
                                    op: "createToken",
                                    token: GREEN_INSECT_TOKEN,
                                    controller: "controller",
                                },
                            ],
                        },
                    ],
                    else: [
                        {
                            op: "createToken",
                            token: GREEN_INSECT_TOKEN,
                            controller: "controller",
                        },
                    ],
                },
            ],
        }),
    ],
}));

// Six — {2}{G} Legendary Creature — Treefolk, 2/4 (issue #2377).
// "Reach / Whenever Six attacks, mill three cards. You may put a land card
// from among them into your hand. / During your turn, nonland permanent cards
// in your graveyard have retrace."
//
//  - The attack trigger is the shipped "from among them" mill pick (issue
//    #2600): `mill` with `bindAll` records exactly the three milled cards, and
//    the optional `choice` is scoped to them through `candidates` — never the
//    whole graveyard. All three are milled first (CR 701.17a), so a
//    milled-matters trigger sees every card reach the graveyard.
//  - The retrace clause is the battlefield producer of the shared
//    `RetraceGrant` (CR 702.81a, `convex/gre/retrace.ts`): "nonland permanent
//    cards" = the permanent card types (CR 110.4a), the land half gated off by
//    `grantReaches` (a land is never cast, CR 305.1), and "During your turn"
//    = `duringYourTurnOnly`. Retrace adds the land discard to the card's own
//    mana cost and never exiles it on resolution.
//
// hand-tail: "During your turn, nonland permanent cards in your graveyard have retrace." (#2377)
export const six = defineCard(() => ({
    id: "f9246b68-580f-4f53-883d-7900880e4b0d",
    rarity: "rare",
    name: "Six",
    oracleText:
        "Reach\nWhenever Six attacks, mill three cards. You may put a land card from among them into your hand.\nDuring your turn, nonland permanent cards in your graveyard have retrace. (You may cast permanent cards from your graveyard by discarding a land card in addition to paying their other costs.)",
    manaCost: { X: 2, G: 1 },
    types: ["Creature"],
    supertypes: ["Legendary"],
    subtypes: ["Treefolk"],
    power: 2,
    toughness: 4,
    staticAbilities: ["reach"],
    grantsRetraceToOwnGraveyard: {
        cardTypes: [...PERMANENT_TYPES],
        duringYourTurnOnly: true,
    },
    triggeredAbilities: [
        attacksTrigger({
            id: "six-attack-mill",
            oracleText:
                "Whenever Six attacks, mill three cards. You may put a land card from among them into your hand.",
            scope: "self",
            effects: [
                {
                    op: "mill",
                    player: "controller",
                    count: 3,
                    bindAll: "$milled",
                },
                {
                    op: "choice",
                    kind: "choose-graveyard-card",
                    player: "controller",
                    zone: "graveyard",
                    candidates: [{ ref: "$milled" }],
                    filter: { type: "Land" },
                    count: { min: 0, max: 1 },
                    prompt: "You may put a land card from among the milled cards into your hand.",
                    bind: "$land",
                },
                {
                    op: "moveZone",
                    cards: { ref: "$land" },
                    player: "controller",
                    from: "graveyard",
                    to: "hand",
                },
            ],
        }),
    ],
}));

// Disciple of Freyalise // Garden of Freyalise — {3}{G}{G}{G} Creature — Elf
// Druid 3/3 // Land (MH3 250, modal double-faced). "When this creature
// enters, you may sacrifice another creature. If you do, you gain X life and
// draw X cards, where X is that creature's power." // "As this land enters,
// you may pay 3 life. If you don't, it enters tapped.\n{T}: Add {G}."
//   - CR 603.6a — an enters-the-battlefield trigger; the sacrifice is an
//     EFFECT on resolution (CR 701.21a), "you may" = a `{ min: 0, max: 1 }`
//     pick among the controller's creatures other than the source.
//   - CR 608.2h — X reads the sacrificed creature's last known information:
//     `sacrifice`'s `bind` snapshots it before it leaves the battlefield, so a
//     token (gone entirely) still has a power to read.
//   - CR 712.12 — the back face is a land only ever played (`kind: "modal"`,
//     no manaCost); CR 614.1c — "As this land enters, you may pay 3 life" is
//     `CardBackFace.entersTappedUnlessPay`, the shock-land replacement.
//
// hand-tail: When this creature enters, you may sacrifice another creature. If you do, you gain X life and draw X cards, where X is that creature's power. (#10535)
export const discipleOfFreyaliseGardenOfFreyalise = defineCard(() => ({
    id: "a8e9ea5a-5e10-4b77-baef-0352ff035483", // MH3 250
    name: "Disciple of Freyalise",
    rarity: "uncommon",
    oracleText:
        "When this creature enters, you may sacrifice another creature. If you do, you gain X life and draw X cards, where X is that creature's power.",
    manaCost: { X: 3, G: 3 },
    types: ["Creature"],
    subtypes: ["Elf", "Druid"],
    power: 3,
    toughness: 3,
    triggeredAbilities: [
        enteredTrigger({
            id: "disciple-of-freyalise-etb-sacrifice",
            oracleText:
                "When this creature enters, you may sacrifice another creature. If you do, you gain X life and draw X cards, where X is that creature's power.",
            scope: "self",
            effects: [
                {
                    op: "choice",
                    kind: "sacrifice-permanents",
                    player: "controller",
                    zone: "battlefield",
                    filter: { type: "Creature", excludeSource: true },
                    count: { min: 0, max: 1 },
                    prompt: "Sacrifice another creature (Disciple of Freyalise)?",
                    bind: "$sacPick",
                },
                {
                    op: "sacrifice",
                    permanents: { ref: "$sacPick" },
                    bind: "$sacked",
                },
                {
                    op: "if",
                    predicate: { picksNonEmpty: { ref: "$sacPick" } },
                    then: [
                        {
                            op: "gainLife",
                            player: "controller",
                            amount: { ref: "$sacked.power" },
                        },
                        {
                            op: "draw",
                            player: "controller",
                            count: { ref: "$sacked.power" },
                        },
                    ],
                },
            ],
        }),
    ],
    backFace: {
        kind: "modal",
        name: "Garden of Freyalise",
        types: ["Land"],
        activatedAbilities: [
            {
                id: "garden-of-freyalise-mana",
                oracleText: "{T}: Add {G}.",
                cost: { tap: true },
                useStack: false,
                manaProduced: { G: 1 },
            },
        ],
        entersTappedUnlessPay: { life: 3 },
        oracleText:
            "As this land enters, you may pay 3 life. If you don't, it enters tapped.\n{T}: Add {G}.",
    },
}));

// Birthing Ritual — {1}{G} Enchantment (MH3 146).
// The end-step trigger's intervening-if reads "you control a creature" at
// trigger time and again on resolution (CR 603.4). The script follows the
// Oracle clause by clause: the controller looks at the top seven, a reveal
// shown only to them (CR 701.20e), and the window stays bound as `$window`.
// THEN they may sacrifice a creature; the put's ceiling is 1 plus the
// sacrificed creature's last-known mana value (CR 608.2h), so a declined
// sacrifice leaves no candidate ("If you do"); the rest of the window goes
// to the bottom in a random order.
// hand-tail: Then you may sacrifice a creature (#10545)
export const birthingRitual = defineCard(() => ({
    id: "4820d223-4ea1-4850-931c-3d2ab5eb003b",
    name: "Birthing Ritual",
    rarity: "mythic",
    oracleText:
        "At the beginning of your end step, if you control a creature, look at the top seven cards of your library. Then you may sacrifice a creature. If you do, you may put a creature card with mana value X or less from among those cards onto the battlefield, where X is 1 plus the sacrificed creature's mana value. Put the rest on the bottom of your library in a random order.",
    manaCost: { X: 1, G: 1 },
    types: ["Enchantment"],
    triggeredAbilities: [
        phaseTrigger({
            id: "birthing-ritual-end-step",
            oracleText:
                "At the beginning of your end step, if you control a creature, look at the top seven cards of your library. Then you may sacrifice a creature. If you do, you may put a creature card with mana value X or less from among those cards onto the battlefield, where X is 1 plus the sacrificed creature's mana value. Put the rest on the bottom of your library in a random order.",
            phase: "END_STEP",
            scope: "your",
            interveningIf: (_event, self, state) =>
                !!state?.players
                    .find((p) => p.id === self.controllerId)
                    ?.battlefield.some((c) => c.types.includes("Creature")),
            effects: [
                {
                    op: "libraryLook",
                    action: "look",
                    player: "controller",
                    count: 7,
                    bind: "$window",
                },
                {
                    op: "choice",
                    kind: "sacrifice-permanents",
                    player: "controller",
                    zone: "battlefield",
                    filter: { type: "Creature" },
                    count: { min: 0, max: 1 },
                    prompt: "You may sacrifice a creature.",
                    bind: "$sacPick",
                },
                {
                    op: "sacrifice",
                    permanents: { ref: "$sacPick" },
                    bind: "$sac",
                },
                {
                    op: "choice",
                    kind: "choose-library-card",
                    player: "controller",
                    zone: "library",
                    candidates: [{ ref: "$window" }],
                    filter: {
                        type: "Creature",
                        manaValueAtMost: {
                            sacrificed: {
                                of: { ref: "$sac" },
                                read: "manaValue",
                                plus: 1,
                            },
                        },
                    },
                    count: { min: 0, max: 1 },
                    prompt: "You may put a creature card onto the battlefield.",
                    bind: "$put",
                },
                {
                    op: "moveZone",
                    cards: { ref: "$put" },
                    player: "controller",
                    from: "library",
                    to: "battlefield",
                },
                {
                    op: "moveZone",
                    cards: { ref: "$window" },
                    player: "controller",
                    from: "library",
                    to: "library-bottom-random",
                },
            ],
        }),
    ],
}));
