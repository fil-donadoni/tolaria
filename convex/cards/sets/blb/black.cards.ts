// blb — black cards (ADR 0043 colour split).

import { defineCard } from "../../types";
import { giftCost, giftSpellOps } from "../../abilities/gift";

// Moonstone Harbinger — {2}{B} Creature — Bat Warrior, 1/3. Flying, deathtouch.
//
// "Whenever you gain or lose life during your turn, Bats you control get
// +1/+0 and gain deathtouch until end of turn. This ability triggers only
// once each turn."
//
// CR 119.3 + CR 603.2: the `life-gained-or-lost` head fires on either life
// event, restricted to the controller's own turn. CR 603.2: the "only once
// each turn" cap is `maxTriggersPerTurn: 1`, a cap on TRIGGERING. The body is
// the standard `forEach` team pump (CR 611.2c: the set is fixed when the
// effect resolves), both effects lasting until end of turn (CR 514.2).
//
// hand-tail: Whenever you gain or lose life during your turn, Bats you control get +1/+0 and gain deathtouch until end of turn. This ability triggers only once each turn. (#13473)
export const moonstoneHarbinger = defineCard(() => ({
    id: "59e4aa8d-1d06-48db-b205-aa2f1392bbcb",
    name: "Moonstone Harbinger",
    rarity: "uncommon",
    manaCost: { X: 2, B: 1 },
    types: ["Creature"],
    subtypes: ["Bat", "Warrior"],
    power: 1,
    toughness: 3,
    oracleText:
        "Flying, deathtouch\nWhenever you gain or lose life during your turn, Bats you control get +1/+0 and gain deathtouch until end of turn. This ability triggers only once each turn.",
    staticAbilities: ["flying", "deathtouch"],
    triggerDescriptors: [
        {
            id: "moonstone-harbinger-pump",
            oracleText:
                "Whenever you gain or lose life during your turn, Bats you control get +1/+0 and gain deathtouch until end of turn. This ability triggers only once each turn.",
            head: {
                kind: "life-gained-or-lost",
                scope: "your",
                duringYourTurn: true,
            },
            maxTriggersPerTurn: 1,
            effects: [
                {
                    op: "forEach",
                    select: {
                        set: "permanents",
                        zone: "battlefield",
                        controller: "controller",
                        filter: { type: "Creature", subtype: "Bat" },
                    },
                    effects: [
                        {
                            op: "pump",
                            target: { ref: "$each" },
                            power: 1,
                            toughness: 0,
                            duration: { phase: "end-of-turn" },
                        },
                        {
                            op: "grantAbility",
                            ability: "deathtouch",
                            target: { ref: "$each" },
                            duration: { phase: "end-of-turn" },
                        },
                    ],
                },
            ],
        },
    ],
}));

// Thornplate Intimidator — {3}{B} Creature — Rat Rogue, 4/3. Offspring {3}.
//
// "Offspring {3} (You may pay an additional {3} as you cast this spell. If you
//  do, when this creature enters, create a 1/1 token copy of it.)
//  When this creature enters, target opponent loses 3 life unless they
//  sacrifice a nonland permanent of their choice or discard a card."
//
// CR 702.175a: offspring is a `kickers[]` cost entry plus its token-copy
// trigger twin (the same descriptor Intrepid Rabbit compiles to). CR 118.12:
// "unless they [do X] or [do Y]" is two sequential `mayPay` offers to the
// targeted opponent (sacrifice first, discard only if that was declined);
// paying either saves them, so it is outcome-identical to one three-way
// prompt. Declining both loses 3 life (CR 119.3). A leg they cannot afford
// (no nonland permanent, empty hand) is never offered.
//
// hand-tail: When this creature enters, target opponent loses 3 life unless they sacrifice a nonland permanent of their choice or discard a card. (#13477)
export const thornplateIntimidator = defineCard(() => ({
    id: "42f66c4a-feaa-4ba6-aa56-955b43329a9e",
    name: "Thornplate Intimidator",
    rarity: "common",
    manaCost: { X: 3, B: 1 },
    types: ["Creature"],
    subtypes: ["Rat", "Rogue"],
    power: 4,
    toughness: 3,
    oracleText:
        "Offspring {3} (You may pay an additional {3} as you cast this spell. If you do, when this creature enters, create a 1/1 token copy of it.)\nWhen this creature enters, target opponent loses 3 life unless they sacrifice a nonland permanent of their choice or discard a card.",
    kickers: [
        {
            id: "offspring",
            keyword: "offspring",
            description: "Offspring {3}",
            mana: { X: 3 },
        },
    ],
    triggerDescriptors: [
        {
            id: "offspring-token-copy-offspring",
            oracleText:
                "When Thornplate Intimidator enters, if its offspring cost was paid, create a token that's a copy of it, except it's 1/1.",
            head: { kind: "entered", scope: "self" },
            condition: { kind: "kicker-paid", kickerId: "offspring" },
            effects: [
                {
                    op: "if",
                    predicate: {
                        left: { additionalCostPaid: "offspring" },
                        op: "ge",
                        right: 1,
                    },
                    then: [
                        {
                            op: "createTokenCopy",
                            source: { ref: "$source" },
                            controller: "controller",
                            except: { basePower: 1, baseToughness: 1 },
                        },
                    ],
                },
            ],
            additionalCostTwin: { keyword: "offspring", costId: "offspring" },
        },
        {
            id: "thornplate-intimidator-etb",
            oracleText:
                "When this creature enters, target opponent loses 3 life unless they sacrifice a nonland permanent of their choice or discard a card.",
            head: { kind: "entered", scope: "self" },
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
                    prompt: "Sacrifice a nonland permanent (or discard a card next) to avoid losing 3 life (Thornplate Intimidator)?",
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
                            prompt: "Discard a card to avoid losing 3 life (Thornplate Intimidator)?",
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

// Cruelclaw's Heist — {B}{B} Sorcery. Gift a card.
//
// The gift ops open the script (CR 702.174j: a gift effect happens before the
// spell's other abilities). Then the Thoughtseize template (`lrw/black.cards.ts`:
// CR 701.20a reveal, controller picks from the target's hand), a `moveZone` to
// exile, and the cast permission only when the gift was promised: a
// `grantCastFromExile` for as long as the card stays exiled, with
// `manaSubstitution: "any-type"` riding that one card.
//
// hand-tail: Target opponent reveals their hand. You choose a nonland card from it. Exile that card. If the gift was promised, you may cast that card for as long as it remains exiled, and mana of any type can be spent to cast it. (#13487)
export const cruelclawsHeist = defineCard(() => ({
    id: "cab4539a-0157-4cbe-b50f-6e2575df74e9",
    name: "Cruelclaw's Heist",
    rarity: "rare",
    manaCost: { B: 2 },
    types: ["Sorcery"],
    oracleText:
        "Gift a card (You may promise an opponent a gift as you cast this spell. If you do, they draw a card before its other effects.)\nTarget opponent reveals their hand. You choose a nonland card from it. Exile that card. If the gift was promised, you may cast that card for as long as it remains exiled, and mana of any type can be spent to cast it.",
    kickers: [giftCost("card")],
    targetRequirement: { type: "player", count: 1, controller: "opponent" },
    effects: [
        ...giftSpellOps("card"),
        { op: "reveal", player: { target: 0 }, zone: "hand" },
        {
            op: "choice",
            kind: "choose-hand-card",
            player: "controller",
            zoneOwnerId: { target: 0 },
            zone: "hand",
            filter: { excludeType: "Land" },
            count: 1,
            prompt: "Choose a nonland card from that player's hand.",
            bind: "$picked",
        },
        {
            op: "moveZone",
            cards: { ref: "$picked" },
            player: { target: 0 },
            from: "hand",
            to: "exile",
        },
        {
            op: "if",
            predicate: {
                left: { additionalCostPaid: "gift" },
                op: "ge",
                right: 1,
            },
            then: [
                {
                    op: "grantCastFromExile",
                    card: { ref: "$picked" },
                    player: "controller",
                    window: "while-exiled",
                    manaSubstitution: "any-type",
                },
            ],
        },
    ],
}));
