/**
 * Golden fixtures — the evidence a Grammar Rule carries for the forms it
 * accepts (ADR 0137, ADR 0105 § 7.1).
 *
 * A fixture is a real corpus card's Oracle row and the Compiled Definition the
 * rule must produce for it. `__tests__/goldenFixtures.test.ts` compiles every
 * fixture and requires the output to equal `expected`, so a fixture is never a
 * declaration: one that stops matching the compiler is a red test, not a stale
 * claim.
 *
 * What a fixture BUYS is computed, never written down: the quarantine gate
 * (`gates.ts` — `fixtureForms`) runs the same smoke planner over `expected`,
 * and every card-dependent skip form it finds there is a form the grammar has
 * proven it emits correctly. A corpus card whose only smoke skips are such
 * forms reaches `ready` — no field here names a card, a form, or a state.
 *
 * The first fixture arrived with the kicker rule (issue #3826); a
 * card-dependent skip with no fixture exhibiting its form still quarantines,
 * exactly as every smoke skip did before this registry existed.
 */

import { EFFECT_TREASURE_TOKEN } from "../../cards/sharedTokens";
import type { CompiledDefinition, OracleCard } from "../types";

export interface GoldenFixture {
    /** The `label` of the Grammar Rule that accepts the form. */
    readonly rule: string;
    /** A real corpus card whose Oracle text exhibits the form. */
    readonly card: OracleCard;
    /** The Compiled Definition the rule must produce for `card` — the gold. */
    readonly expected: CompiledDefinition;
}

const TOLARIA_WEST_TEXT =
    "This land enters tapped.\n{T}: Add {U}.\nTransmute {1}{U}{U} ({1}{U}{U}, Discard this card: Search your library for a card with mana value 0, reveal it, put it into your hand, then shuffle. Transmute only as a sorcery.)";

const VEIL_OF_SUMMER_TEXT =
    "Draw a card if an opponent has cast a blue or black spell this turn. Spells you control can't be countered this turn. You and permanents you control gain hexproof from blue and from black until end of turn. (You and they can't be the targets of blue or black spells or abilities your opponents control.)";

const SEASON_OF_WEAVING_TEXT =
    "Choose up to five {P} worth of modes. You may choose the same mode more than once.\n{P} — Draw a card.\n{P}{P} — Choose an artifact or creature you control. Create a token that's a copy of it.\n{P}{P}{P} — Return each nonland, nontoken permanent to its owner's hand.";
const SEASON_OF_THE_BURROW_TEXT =
    "Choose up to five {P} worth of modes. You may choose the same mode more than once.\n{P} — Create a 1/1 white Rabbit creature token.\n{P}{P} — Exile target nonland permanent. Its controller draws a card.\n{P}{P}{P} — Return target permanent card with mana value 3 or less from your graveyard to the battlefield with an indestructible counter on it.";

const GORYOS_VENGEANCE_TEXT =
    "Return target legendary creature card from your graveyard to the battlefield. That creature gains haste. Exile it at the beginning of the next end step.\nSplice onto Arcane {2}{B} (As you cast an Arcane spell, you may reveal this card from your hand and pay its splice cost. If you do, add this card's effects to that spell.)";

const THROUGH_THE_BREACH_TEXT =
    "You may put a creature card from your hand onto the battlefield. That creature gains haste. Sacrifice that creature at the beginning of the next end step.\nSplice onto Arcane {2}{R}{R} (As you cast an Arcane spell, you may reveal this card from your hand and pay its splice cost. If you do, add this card's effects to that spell.)";

const POLLIWALLOP_TEXT =
    "Affinity for Frogs (This spell costs {1} less to cast for each Frog you control.)\nTarget creature you control deals damage equal to twice its power to target creature you don't control.";

// Frozen: `fixtureForms` caches by array identity, so the registry may never
// change in place.
export const GOLDEN_FIXTURES: readonly GoldenFixture[] = Object.freeze([
    // CR 702.6a — "Equip [cost]": the equip ability's `attach` targets a
    // creature its controller controls, which the canned smoke scenario (an
    // opponent-side target) cannot stage. The same card's own enters trigger
    // (CR 701.3a, issue #7215) prints the identical `attach` form, and its
    // "Equipped creature gets +2/+0" (CR 301.5a) is the equipped-host frame.
    {
        rule: "equip",
        card: {
            oracleId: "aeaf3ce8-6bdf-4a90-8b81-cdbce0f3bb12",
            name: "Mirran Banesplitter",
            manaCost: "{R}",
            typeLine: "Artifact — Equipment",
            oracleText:
                "Flash\nWhen this Equipment enters, attach it to target creature you control.\nEquipped creature gets +2/+0.\nEquip {3} ({3}: Attach to target creature you control. Equip only as a sorcery.)",
            layout: "normal",
        },
        expected: {
            name: "Mirran Banesplitter",
            types: ["Artifact"],
            subtypes: ["Equipment"],
            manaCost: { R: 1 },
            oracleText:
                "Flash\nWhen this Equipment enters, attach it to target creature you control.\nEquipped creature gets +2/+0.\nEquip {3} ({3}: Attach to target creature you control. Equip only as a sorcery.)",
            staticAbilities: ["flash"],
            activatedAbilities: [
                {
                    id: "mirran-banesplitter-equip",
                    oracleText: "Equip {3}",
                    cost: { mana: { generic: 3 } },
                    sorcerySpeedOnly: true,
                    targetRequirement: {
                        type: "Creature",
                        count: 1,
                        controller: "you",
                    },
                    useStack: true,
                    effects: [{ op: "attach", target: { target: 0 } }],
                },
            ],
            compiledTriggeredAbilities: [
                {
                    id: "mirran-banesplitter-trigger",
                    oracleText:
                        "When this Equipment enters, attach it to target creature you control.",
                    head: { kind: "entered", scope: "self" },
                    targetRequirement: {
                        type: "Creature",
                        count: 1,
                        controller: "you",
                    },
                    effects: [{ op: "attach", target: { target: 0 } }],
                },
            ],
            compiledStaticEffects: [
                { kind: "pt-buff", appliesTo: "host", power: 2, toughness: 0 },
            ],
        },
    },
    // CR 702.151a — "Reconfigure [cost]": the attach half targets a creature
    // its controller controls and the unattach half has an outcome only after
    // a prior attach, neither of which the canned smoke scenario can stage.
    {
        rule: "reconfigure",
        card: {
            oracleId: "f6314e50-a610-4fff-8f60-803d23460ff0",
            name: "Lizard Blades",
            manaCost: "{1}{R}",
            typeLine: "Artifact Creature — Equipment Lizard",
            oracleText:
                "Double strike\nEquipped creature has double strike.\nReconfigure {2} ({2}: Attach to target creature you control; or unattach from a creature. Reconfigure only as a sorcery. While attached, this isn't a creature.)",
            power: "1",
            toughness: "1",
            layout: "normal",
        },
        expected: {
            name: "Lizard Blades",
            types: ["Artifact", "Creature"],
            subtypes: ["Equipment", "Lizard"],
            manaCost: { X: 1, R: 1 },
            power: 1,
            toughness: 1,
            oracleText:
                "Double strike\nEquipped creature has double strike.\nReconfigure {2} ({2}: Attach to target creature you control; or unattach from a creature. Reconfigure only as a sorcery. While attached, this isn't a creature.)",
            staticAbilities: ["double strike"],
            activatedAbilities: [
                {
                    id: "lizard-blades-reconfigure-attach",
                    oracleText: "Reconfigure {2}",
                    cost: { mana: { generic: 2 } },
                    sorcerySpeedOnly: true,
                    targetRequirement: {
                        type: "Creature",
                        count: 1,
                        controller: "you",
                        excludeSource: true,
                    },
                    useStack: true,
                    effects: [{ op: "attach", target: { target: 0 } }],
                },
                {
                    id: "lizard-blades-reconfigure-unattach",
                    oracleText:
                        "{2}: Unattach this permanent. Activate only if this permanent is attached to a creature and only as a sorcery.",
                    cost: { mana: { generic: 2 } },
                    sorcerySpeedOnly: true,
                    activatableOnlyWhileAttached: true,
                    useStack: true,
                    effects: [{ op: "unattach" }],
                },
            ],
            compiledStaticEffects: [
                {
                    kind: "keyword-grant",
                    appliesTo: "host",
                    keyword: "double strike",
                },
                {
                    kind: "type-remove",
                    appliesTo: "self-while-attached",
                    types: ["Creature"],
                },
            ],
        },
    },
    // CR 702.84a — "Unearth [cost]": returning `$source` from the graveyard is a
    // zone move the canned smoke scenario does not model, so the `exileOnLeave`
    // it binds is never reached there.
    {
        rule: "unearth",
        card: {
            oracleId: "be9d1346-4416-4ade-ae84-7a4121e0bd12",
            name: "Dregscape Zombie",
            manaCost: "{1}{B}",
            typeLine: "Creature — Zombie",
            oracleText:
                "Unearth {B} ({B}: Return this card from your graveyard to the battlefield. It gains haste. Exile it at the beginning of the next end step or if it would leave the battlefield. Unearth only as a sorcery.)",
            power: "2",
            toughness: "1",
            layout: "normal",
        },
        expected: {
            name: "Dregscape Zombie",
            types: ["Creature"],
            subtypes: ["Zombie"],
            manaCost: { X: 1, B: 1 },
            power: 2,
            toughness: 1,
            oracleText:
                "Unearth {B} ({B}: Return this card from your graveyard to the battlefield. It gains haste. Exile it at the beginning of the next end step or if it would leave the battlefield. Unearth only as a sorcery.)",
            activatedAbilities: [
                {
                    id: "unearth",
                    oracleText:
                        "Unearth {B} ({B}: Return this card from your graveyard to the battlefield. It gains haste. Exile it at the beginning of the next end step or if it would leave the battlefield. Unearth only as a sorcery.)",
                    cost: { mana: { B: 1 } },
                    activateFromGraveyard: true,
                    sorcerySpeedOnly: true,
                    useStack: true,
                    effects: [
                        {
                            op: "moveZone",
                            target: { ref: "$source" },
                            from: "graveyard",
                            to: "battlefield",
                            bind: "$returned",
                        },
                        {
                            op: "grantAbility",
                            target: { ref: "$returned" },
                            ability: "haste",
                        },
                        {
                            op: "exileOnLeave",
                            target: { ref: "$returned" },
                        },
                        {
                            op: "delayedTrigger",
                            timing: "next-end-step",
                            oracleText:
                                "Exile it at the beginning of the next end step.",
                            capture: { $self: { ref: "$returned" } },
                            effects: [
                                { op: "exile", target: { ref: "$self" } },
                            ],
                        },
                    ],
                },
            ],
        },
    },
    // CR 113.6m — "Return this card from your graveyard to the battlefield": an
    // activated ability whose effect moves the source out of the graveyard
    // functions only there. Returning `$source` from the graveyard is a zone
    // move the canned smoke scenario does not model.
    {
        rule: "effect clause",
        card: {
            oracleId: "a7dc2e62-1c50-4ed7-b71f-2d782a447a5e",
            name: "Cauldron Familiar",
            manaCost: "{B}",
            typeLine: "Creature — Cat",
            oracleText:
                "When this creature enters, each opponent loses 1 life and you gain 1 life.\nSacrifice a Food: Return this card from your graveyard to the battlefield.",
            power: "1",
            toughness: "1",
            layout: "normal",
        },
        expected: {
            name: "Cauldron Familiar",
            types: ["Creature"],
            subtypes: ["Cat"],
            manaCost: { B: 1 },
            power: 1,
            toughness: 1,
            oracleText:
                "When this creature enters, each opponent loses 1 life and you gain 1 life.\nSacrifice a Food: Return this card from your graveyard to the battlefield.",
            activatedAbilities: [
                {
                    id: "cauldron-familiar-ability",
                    oracleText:
                        "Sacrifice a Food: Return this card from your graveyard to the battlefield.",
                    cost: { sacrificeFilter: { subtypes: ["Food"] } },
                    useStack: true,
                    activateFromGraveyard: true,
                    effects: [
                        {
                            op: "moveZone",
                            target: { ref: "$source" },
                            to: "battlefield",
                        },
                    ],
                },
            ],
            compiledTriggeredAbilities: [
                {
                    id: "cauldron-familiar-trigger",
                    oracleText:
                        "When this creature enters, each opponent loses 1 life and you gain 1 life.",
                    head: { kind: "entered", scope: "self" },
                    effects: [
                        { op: "loseLife", player: "opponent", amount: 1 },
                        { op: "gainLife", player: "controller", amount: 1 },
                    ],
                },
            ],
        },
    },
    // CR 113.6m + CR 110.5b — the same self-reanimation with the "tapped"
    // rider: the returned permanent enters tapped.
    {
        rule: "effect clause",
        card: {
            oracleId: "9dbc3530-b278-4c8d-b2cc-a09dfac9d5e5",
            name: "Reassembling Skeleton",
            manaCost: "{1}{B}",
            typeLine: "Creature — Skeleton Warrior",
            oracleText:
                "{1}{B}: Return this card from your graveyard to the battlefield tapped.",
            power: "1",
            toughness: "1",
            layout: "normal",
        },
        expected: {
            name: "Reassembling Skeleton",
            types: ["Creature"],
            subtypes: ["Skeleton", "Warrior"],
            manaCost: { X: 1, B: 1 },
            power: 1,
            toughness: 1,
            oracleText:
                "{1}{B}: Return this card from your graveyard to the battlefield tapped.",
            activatedAbilities: [
                {
                    id: "reassembling-skeleton-ability",
                    oracleText:
                        "{1}{B}: Return this card from your graveyard to the battlefield tapped.",
                    cost: { mana: { X: 1, B: 1 } },
                    useStack: true,
                    activateFromGraveyard: true,
                    effects: [
                        {
                            op: "moveZone",
                            target: { ref: "$source" },
                            to: "battlefield",
                            tapped: true,
                        },
                    ],
                },
            ],
        },
    },
    // CR 702.49a — "Ninjutsu [cost]": the ability's `moveZone` puts `$source`
    // from the hand onto the battlefield attacking, a zone move the canned
    // smoke scenario does not model.
    {
        rule: "ninjutsu",
        card: {
            oracleId: "1f3c2b00-0000-4ae1-9650-9553accac52e",
            name: "Ninja of the Deep Hours",
            manaCost: "{3}{U}",
            typeLine: "Creature — Human Ninja",
            oracleText:
                "Ninjutsu {1}{U} ({1}{U}, Return an unblocked attacker you control to hand: Put this card onto the battlefield from your hand tapped and attacking.)\nWhenever this creature deals combat damage to a player, you may draw a card.",
            power: "2",
            toughness: "2",
            layout: "normal",
        },
        expected: {
            name: "Ninja of the Deep Hours",
            types: ["Creature"],
            subtypes: ["Human", "Ninja"],
            manaCost: { X: 3, U: 1 },
            power: 2,
            toughness: 2,
            oracleText:
                "Ninjutsu {1}{U} ({1}{U}, Return an unblocked attacker you control to hand: Put this card onto the battlefield from your hand tapped and attacking.)\nWhenever this creature deals combat damage to a player, you may draw a card.",
            activatedAbilities: [
                {
                    id: "ninjutsu",
                    oracleText:
                        "Ninjutsu {1}{U} ({1}{U}, Return an unblocked attacker you control to hand: Put this card onto the battlefield from your hand tapped and attacking.)",
                    cost: {
                        mana: { X: 1, U: 1 },
                        returnUnblockedAttacker: true,
                    },
                    activateFromHand: true,
                    useStack: true,
                    effects: [
                        {
                            op: "moveZone",
                            target: { ref: "$source" },
                            from: "hand",
                            to: "battlefield",
                            tapped: true,
                            attacking: true,
                        },
                    ],
                },
            ],
            compiledTriggeredAbilities: [
                {
                    id: "ninja-of-the-deep-hours-trigger",
                    oracleText:
                        "Whenever this creature deals combat damage to a player, you may draw a card.",
                    head: { kind: "combat-damage-to-player" },
                    effects: [
                        {
                            op: "mayPay",
                            player: "controller",
                            prompt: "Draw a card?",
                            bind: "$may1",
                        },
                        {
                            op: "if",
                            predicate: { binding: "$may1" },
                            then: [
                                { op: "draw", player: "controller", count: 1 },
                            ],
                        },
                    ],
                },
            ],
        },
    },
    // CR 702.53a — "Transmute [cost]": the ability's library search binds the
    // found card and reveals it and moves it into the hand — runtime-bound
    // reads and a zone move the canned smoke scenario does not model. Tolaria
    // West has no mana cost, so it searches for mana value 0 (CR 202.3a).
    {
        rule: "transmute",
        card: {
            oracleId: "46eefc72-2d9e-4389-8ae1-26d9ee472b5c",
            name: "Tolaria West",
            manaCost: "",
            typeLine: "Land",
            oracleText: TOLARIA_WEST_TEXT,
            layout: "normal",
        },
        expected: {
            name: "Tolaria West",
            types: ["Land"],
            oracleText: TOLARIA_WEST_TEXT,
            entersTapped: true,
            activatedAbilities: [
                {
                    id: "tolaria-west-mana",
                    oracleText: "{T}: Add {U}.",
                    cost: { tap: true },
                    useStack: false,
                    manaProduced: { U: 1 },
                },
                {
                    id: "transmute",
                    oracleText:
                        "Transmute {1}{U}{U} ({1}{U}{U}, Discard this card: Search your library for a card with the same mana value as this card, reveal it, put it into your hand, then shuffle. Transmute only as a sorcery.)",
                    cost: { mana: { X: 1, U: 2 }, discardThis: true },
                    activateFromHand: true,
                    useStack: true,
                    sorcerySpeedOnly: true,
                    effects: [
                        {
                            op: "choice",
                            kind: "search-library",
                            player: "controller",
                            zone: "library",
                            filter: { manaValueEquals: 0 },
                            count: { min: 0, max: 1 },
                            prompt: "Search your library for a card with mana value 0 (or none).",
                            bind: "$transmuted",
                        },
                        {
                            op: "reveal",
                            player: "controller",
                            cards: { ref: "$transmuted" },
                        },
                        {
                            op: "moveZone",
                            cards: { ref: "$transmuted" },
                            player: "controller",
                            from: "library",
                            to: "hand",
                        },
                        {
                            op: "libraryLook",
                            action: "shuffle",
                            player: "controller",
                        },
                    ],
                },
            ],
        },
    },
    // CR 702.175a — "Offspring [cost]": the twin trigger reads whether the
    // offspring cost was paid (the canned scenario casts unkicked) and copies
    // `$source`, neither of which the smoke scenario can stage.
    {
        rule: "offspring",
        card: {
            oracleId: "d0be5969-0442-4557-a5fc-bee56e1835c2",
            name: "Thundertrap Trainer",
            manaCost: "{1}{U}",
            typeLine: "Creature — Otter Wizard",
            oracleText:
                "Offspring {4} (You may pay an additional {4} as you cast this spell. If you do, when this creature enters, create a 1/1 token copy of it.)\nWhen this creature enters, look at the top four cards of your library. You may reveal a noncreature, nonland card from among them and put it into your hand. Put the rest on the bottom of your library in a random order.",
            power: "1",
            toughness: "2",
            layout: "normal",
        },
        expected: {
            name: "Thundertrap Trainer",
            types: ["Creature"],
            subtypes: ["Otter", "Wizard"],
            manaCost: { X: 1, U: 1 },
            power: 1,
            toughness: 2,
            oracleText:
                "Offspring {4} (You may pay an additional {4} as you cast this spell. If you do, when this creature enters, create a 1/1 token copy of it.)\nWhen this creature enters, look at the top four cards of your library. You may reveal a noncreature, nonland card from among them and put it into your hand. Put the rest on the bottom of your library in a random order.",
            compiledTriggeredAbilities: [
                {
                    id: "offspring-token-copy-offspring",
                    oracleText:
                        "When Thundertrap Trainer enters, if its offspring cost was paid, create a token that's a copy of it, except it's 1/1.",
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
                    additionalCostTwin: {
                        keyword: "offspring",
                        costId: "offspring",
                    },
                },
                {
                    id: "thundertrap-trainer-trigger-2",
                    oracleText:
                        "When this creature enters, look at the top four cards of your library. You may reveal a noncreature, nonland card from among them and put it into your hand. Put the rest on the bottom of your library in a random order.",
                    head: { kind: "entered", scope: "self" },
                    effects: [
                        {
                            op: "lookDistribute",
                            keepTo: "hand",
                            player: "controller",
                            look: 4,
                            take: 1,
                            filter: { excludeType: ["Creature", "Land"] },
                            optional: true,
                            reveal: "kept",
                            randomBottom: true,
                        },
                    ],
                },
            ],
            kickers: [
                {
                    id: "offspring",
                    keyword: "offspring",
                    description: "Offspring {4}",
                    mana: { X: 4 },
                },
            ],
        },
    },
    // CR 702.174a/b/k — "Gift a card" on a permanent: the twin trigger and the
    // card's own "if the gift was promised" ETB both read whether the gift
    // cost was paid, which the canned scenario (it casts unkicked) cannot
    // stage.
    {
        rule: "gift",
        card: {
            oracleId: "235e3231-c5e5-4696-a867-705b2c4158fe",
            name: "Scrapshooter",
            manaCost: "{1}{G}{G}",
            typeLine: "Creature — Raccoon Archer",
            oracleText:
                "Gift a card (You may promise an opponent a gift as you cast this spell. If you do, when it enters, they draw a card.)\nReach\nWhen this creature enters, if the gift was promised, destroy target artifact or enchantment an opponent controls.",
            power: "4",
            toughness: "4",
            layout: "normal",
        },
        expected: {
            name: "Scrapshooter",
            types: ["Creature"],
            subtypes: ["Raccoon", "Archer"],
            manaCost: { X: 1, G: 2 },
            power: 4,
            toughness: 4,
            oracleText:
                "Gift a card (You may promise an opponent a gift as you cast this spell. If you do, when it enters, they draw a card.)\nReach\nWhen this creature enters, if the gift was promised, destroy target artifact or enchantment an opponent controls.",
            staticAbilities: ["reach"],
            compiledTriggeredAbilities: [
                {
                    id: "gift-delivery-gift",
                    oracleText:
                        "When Scrapshooter enters, if its gift cost was paid, the chosen player draws a card.",
                    head: { kind: "entered", scope: "self" },
                    condition: { kind: "kicker-paid", kickerId: "gift" },
                    effects: [
                        {
                            op: "if",
                            predicate: {
                                left: { additionalCostPaid: "gift" },
                                op: "ge",
                                right: 1,
                            },
                            then: [
                                { op: "draw", player: "opponent", count: 1 },
                            ],
                        },
                    ],
                    additionalCostTwin: { keyword: "gift", costId: "gift" },
                },
                {
                    id: "scrapshooter-trigger-2",
                    oracleText:
                        "When this creature enters, if the gift was promised, destroy target artifact or enchantment an opponent controls.",
                    head: { kind: "entered", scope: "self" },
                    condition: { kind: "kicker-paid", kickerId: "gift" },
                    targetRequirement: {
                        type: ["Artifact", "Enchantment"],
                        count: 1,
                        controller: "opponent",
                    },
                    effects: [
                        {
                            op: "if",
                            predicate: {
                                left: { additionalCostPaid: "gift" },
                                op: "ge",
                                right: 1,
                            },
                            then: [{ op: "destroy", target: { target: 0 } }],
                        },
                    ],
                },
            ],
            kickers: [
                { id: "gift", keyword: "gift", description: "Gift a card" },
            ],
        },
    },
    // CR 702.174k/m — "instead <effect on a wider target>": the same move under a
    // swapped announcement, so the script is the base's own and the swap is
    // `kickedTargetRequirement`.
    {
        rule: "gift sentence",
        card: {
            oracleId: "8cb36a67-9206-4665-a03f-64f52ba559c4",
            name: "Into the Flood Maw",
            manaCost: "{U}",
            typeLine: "Instant",
            oracleText:
                "Gift a tapped Fish (You may promise an opponent a gift as you cast this spell. If you do, they create a tapped 1/1 blue Fish creature token before its other effects.)\nReturn target creature an opponent controls to its owner's hand. If the gift was promised, instead return target nonland permanent an opponent controls to its owner's hand.",
            layout: "normal",
        },
        expected: {
            name: "Into the Flood Maw",
            types: ["Instant"],
            manaCost: {
                U: 1,
            },
            oracleText:
                "Gift a tapped Fish (You may promise an opponent a gift as you cast this spell. If you do, they create a tapped 1/1 blue Fish creature token before its other effects.)\nReturn target creature an opponent controls to its owner's hand. If the gift was promised, instead return target nonland permanent an opponent controls to its owner's hand.",
            kickers: [
                {
                    id: "gift",
                    keyword: "gift",
                    description: "Gift a tapped Fish",
                },
            ],
            effects: [
                {
                    op: "if",
                    predicate: {
                        left: {
                            additionalCostPaid: "gift",
                        },
                        op: "ge",
                        right: 1,
                    },
                    then: [
                        {
                            op: "createToken",
                            token: {
                                name: "Fish",
                                types: ["Creature"],
                                subtypes: ["Fish"],
                                power: 1,
                                toughness: 1,
                                colors: ["U"],
                                entersTapped: true,
                            },
                            controller: "opponent",
                        },
                    ],
                },
                {
                    op: "moveZone",
                    target: {
                        target: 0,
                    },
                    to: "hand",
                },
            ],
            targetRequirement: {
                type: "Creature",
                count: 1,
                controller: "opponent",
            },
            kickedTargetRequirement: {
                type: [
                    "Artifact",
                    "Battle",
                    "Creature",
                    "Enchantment",
                    "Land",
                    "Planeswalker",
                ],
                count: 1,
                excludeTypes: ["Land"],
                controller: "opponent",
            },
        },
    },
    // CR 702.174m — the swapped announcement on the stack: the promised counter
    // names any spell where the base names a creature spell.
    {
        rule: "gift sentence",
        card: {
            oracleId: "f1993767-1d07-49c8-b8dc-04ec9840a999",
            name: "Long River's Pull",
            manaCost: "{U}{U}",
            typeLine: "Instant",
            oracleText:
                "Gift a card (You may promise an opponent a gift as you cast this spell. If you do, they draw a card before its other effects.)\nCounter target creature spell. If the gift was promised, instead counter target spell.",
            layout: "normal",
        },
        expected: {
            name: "Long River's Pull",
            types: ["Instant"],
            manaCost: {
                U: 2,
            },
            oracleText:
                "Gift a card (You may promise an opponent a gift as you cast this spell. If you do, they draw a card before its other effects.)\nCounter target creature spell. If the gift was promised, instead counter target spell.",
            kickers: [
                {
                    id: "gift",
                    keyword: "gift",
                    description: "Gift a card",
                },
            ],
            effects: [
                {
                    op: "if",
                    predicate: {
                        left: {
                            additionalCostPaid: "gift",
                        },
                        op: "ge",
                        right: 1,
                    },
                    then: [
                        {
                            op: "draw",
                            player: "opponent",
                            count: 1,
                        },
                    ],
                },
                {
                    op: "counter",
                    target: {
                        target: 0,
                    },
                },
            ],
            targetRequirement: {
                type: "spell",
                count: 1,
                spellTypeFilter: "Creature",
            },
            kickedTargetRequirement: {
                type: "spell",
                count: 1,
            },
        },
    },
    // CR 702.174m + CR 601.2c — the swap to an exact pair, "two target artifacts
    // and/or enchantments", one destroy per announced slot.
    {
        rule: "gift sentence",
        card: {
            oracleId: "27905301-333e-4cdd-90cf-188159fcf8e9",
            name: "Wear Down",
            manaCost: "{1}{G}",
            typeLine: "Sorcery",
            oracleText:
                "Gift a card (You may promise an opponent a gift as you cast this spell. If you do, they draw a card before its other effects.)\nDestroy target artifact or enchantment. If the gift was promised, instead destroy two target artifacts and/or enchantments.",
            layout: "normal",
        },
        expected: {
            name: "Wear Down",
            types: ["Sorcery"],
            manaCost: {
                X: 1,
                G: 1,
            },
            oracleText:
                "Gift a card (You may promise an opponent a gift as you cast this spell. If you do, they draw a card before its other effects.)\nDestroy target artifact or enchantment. If the gift was promised, instead destroy two target artifacts and/or enchantments.",
            kickers: [
                {
                    id: "gift",
                    keyword: "gift",
                    description: "Gift a card",
                },
            ],
            effects: [
                {
                    op: "if",
                    predicate: {
                        left: {
                            additionalCostPaid: "gift",
                        },
                        op: "ge",
                        right: 1,
                    },
                    then: [
                        {
                            op: "draw",
                            player: "opponent",
                            count: 1,
                        },
                    ],
                },
                {
                    op: "destroy",
                    target: {
                        target: 0,
                    },
                },
                {
                    op: "if",
                    predicate: {
                        left: {
                            additionalCostPaid: "gift",
                        },
                        op: "ge",
                        right: 1,
                    },
                    then: [
                        {
                            op: "destroy",
                            target: {
                                target: 1,
                            },
                        },
                    ],
                },
            ],
            targetRequirement: {
                type: ["Artifact", "Enchantment"],
                count: 1,
            },
            kickedTargetRequirement: {
                type: ["Artifact", "Enchantment"],
                count: 2,
            },
        },
    },
    // CR 702.174m + CR 601.2c — the exact pair in the graveyard, one move per
    // announced slot.
    {
        rule: "gift sentence",
        card: {
            oracleId: "938c03fc-8adf-4c7a-8ae1-eca8401f7a83",
            name: "Peerless Recycling",
            manaCost: "{1}{G}",
            typeLine: "Instant",
            oracleText:
                "Gift a card (You may promise an opponent a gift as you cast this spell. If you do, they draw a card before its other effects.)\nReturn target permanent card from your graveyard to your hand. If the gift was promised, instead return two target permanent cards from your graveyard to your hand.",
            layout: "normal",
        },
        expected: {
            name: "Peerless Recycling",
            types: ["Instant"],
            manaCost: {
                X: 1,
                G: 1,
            },
            oracleText:
                "Gift a card (You may promise an opponent a gift as you cast this spell. If you do, they draw a card before its other effects.)\nReturn target permanent card from your graveyard to your hand. If the gift was promised, instead return two target permanent cards from your graveyard to your hand.",
            kickers: [
                {
                    id: "gift",
                    keyword: "gift",
                    description: "Gift a card",
                },
            ],
            effects: [
                {
                    op: "if",
                    predicate: {
                        left: {
                            additionalCostPaid: "gift",
                        },
                        op: "ge",
                        right: 1,
                    },
                    then: [
                        {
                            op: "draw",
                            player: "opponent",
                            count: 1,
                        },
                    ],
                },
                {
                    op: "moveZone",
                    target: {
                        target: 0,
                    },
                    to: "hand",
                },
                {
                    op: "if",
                    predicate: {
                        left: {
                            additionalCostPaid: "gift",
                        },
                        op: "ge",
                        right: 1,
                    },
                    then: [
                        {
                            op: "moveZone",
                            target: {
                                target: 1,
                            },
                            to: "hand",
                        },
                    ],
                },
            ],
            targetRequirement: {
                type: [
                    "Artifact",
                    "Battle",
                    "Creature",
                    "Enchantment",
                    "Land",
                    "Planeswalker",
                ],
                count: 1,
                zone: "graveyard",
                controller: "you",
            },
            kickedTargetRequirement: {
                type: [
                    "Artifact",
                    "Battle",
                    "Creature",
                    "Enchantment",
                    "Land",
                    "Planeswalker",
                ],
                count: 2,
                zone: "graveyard",
                controller: "you",
            },
        },
    },
    // CR 702.174m — only the promised clause announces a target, so the group is
    // gated; one dealer, two amounts (CR 120.3).
    {
        rule: "gift sentence",
        card: {
            oracleId: "04fd8c1f-80e5-4b3d-b63e-7af6ccafbbaa",
            name: "Wildfire Howl",
            manaCost: "{1}{R}{R}",
            typeLine: "Sorcery",
            oracleText:
                "Gift a card (You may promise an opponent a gift as you cast this spell. If you do, they draw a card before its other effects.)\nWildfire Howl deals 2 damage to each creature. If the gift was promised, instead Wildfire Howl deals 1 damage to any target and 2 damage to each creature.",
            layout: "normal",
        },
        expected: {
            name: "Wildfire Howl",
            types: ["Sorcery"],
            manaCost: {
                X: 1,
                R: 2,
            },
            oracleText:
                "Gift a card (You may promise an opponent a gift as you cast this spell. If you do, they draw a card before its other effects.)\nWildfire Howl deals 2 damage to each creature. If the gift was promised, instead Wildfire Howl deals 1 damage to any target and 2 damage to each creature.",
            kickers: [
                {
                    id: "gift",
                    keyword: "gift",
                    description: "Gift a card",
                },
            ],
            effects: [
                {
                    op: "if",
                    predicate: {
                        left: {
                            additionalCostPaid: "gift",
                        },
                        op: "ge",
                        right: 1,
                    },
                    then: [
                        {
                            op: "draw",
                            player: "opponent",
                            count: 1,
                        },
                    ],
                },
                {
                    op: "if",
                    predicate: {
                        left: {
                            additionalCostPaid: "gift",
                        },
                        op: "ge",
                        right: 1,
                    },
                    then: [
                        {
                            op: "dealDamage",
                            amount: 1,
                            to: {
                                target: 0,
                            },
                        },
                        {
                            op: "forEach",
                            select: {
                                set: "permanents",
                                zone: "battlefield",
                                filter: {
                                    type: "Creature",
                                },
                            },
                            effects: [
                                {
                                    op: "dealDamage",
                                    amount: 2,
                                    to: {
                                        ref: "$each",
                                    },
                                },
                            ],
                        },
                    ],
                    else: [
                        {
                            op: "forEach",
                            select: {
                                set: "permanents",
                                zone: "battlefield",
                                filter: {
                                    type: "Creature",
                                },
                            },
                            effects: [
                                {
                                    op: "dealDamage",
                                    amount: 2,
                                    to: {
                                        ref: "$each",
                                    },
                                },
                            ],
                        },
                    ],
                },
            ],
            additionalTargetRequirements: [
                {
                    type: "any",
                    count: 1,
                    announcedOnlyIfKicked: true,
                },
            ],
        },
    },
    // CR 702.174k — "If the gift wasn't promised": the gate opens on the unpaid
    // cost.
    {
        rule: "gift sentence",
        card: {
            oracleId: "ed7f64d1-69ba-40f5-9863-3edba10e23c7",
            name: "Nocturnal Hunger",
            manaCost: "{2}{B}",
            typeLine: "Instant",
            oracleText:
                "Gift a Food (You may promise an opponent a gift as you cast this spell. If you do, they create a Food token before its other effects. It's an artifact with \"{2}, {T}, Sacrifice this token: You gain 3 life.\")\nDestroy target creature. If the gift wasn't promised, you lose 2 life.",
            layout: "normal",
        },
        expected: {
            name: "Nocturnal Hunger",
            types: ["Instant"],
            manaCost: {
                X: 2,
                B: 1,
            },
            oracleText:
                "Gift a Food (You may promise an opponent a gift as you cast this spell. If you do, they create a Food token before its other effects. It's an artifact with \"{2}, {T}, Sacrifice this token: You gain 3 life.\")\nDestroy target creature. If the gift wasn't promised, you lose 2 life.",
            kickers: [
                {
                    id: "gift",
                    keyword: "gift",
                    description: "Gift a Food",
                },
            ],
            effects: [
                {
                    op: "if",
                    predicate: {
                        left: {
                            additionalCostPaid: "gift",
                        },
                        op: "ge",
                        right: 1,
                    },
                    then: [
                        {
                            op: "createToken",
                            token: {
                                name: "Food",
                                types: ["Artifact"],
                                subtypes: ["Food"],
                                activatedAbilities: [
                                    {
                                        id: "food-token-sacrifice-gain-life",
                                        oracleText:
                                            "{2}, {T}, Sacrifice this token: You gain 3 life.",
                                        cost: {
                                            mana: {
                                                generic: 2,
                                            },
                                            tap: true,
                                            sacrifice: true,
                                        },
                                        useStack: true,
                                        effects: [
                                            {
                                                op: "gainLife",
                                                player: "controller",
                                                amount: 3,
                                            },
                                        ],
                                    },
                                ],
                            },
                            controller: "opponent",
                        },
                    ],
                },
                {
                    op: "destroy",
                    target: {
                        target: 0,
                    },
                },
                {
                    op: "if",
                    predicate: {
                        left: {
                            additionalCostPaid: "gift",
                        },
                        op: "lt",
                        right: 1,
                    },
                    then: [
                        {
                            op: "loseLife",
                            player: "controller",
                            amount: 2,
                        },
                    ],
                },
            ],
            targetRequirement: {
                type: "Creature",
                count: 1,
            },
        },
    },
    // CR 702.174k + CR 603.7a + CR 122.6 — the unpromised return at the next end
    // step, the card entering with a +1/+1 counter.
    {
        rule: "gift sentence",
        card: {
            oracleId: "367bb252-41e1-4f98-9d22-442dd332cccf",
            name: "Parting Gust",
            manaCost: "{W}{W}",
            typeLine: "Instant",
            oracleText:
                "Gift a tapped Fish (You may promise an opponent a gift as you cast this spell. If you do, they create a tapped 1/1 blue Fish creature token before its other effects.)\nExile target nontoken creature. If the gift wasn't promised, return that card to the battlefield under its owner's control with a +1/+1 counter on it at the beginning of the next end step.",
            layout: "normal",
        },
        expected: {
            name: "Parting Gust",
            types: ["Instant"],
            manaCost: {
                W: 2,
            },
            oracleText:
                "Gift a tapped Fish (You may promise an opponent a gift as you cast this spell. If you do, they create a tapped 1/1 blue Fish creature token before its other effects.)\nExile target nontoken creature. If the gift wasn't promised, return that card to the battlefield under its owner's control with a +1/+1 counter on it at the beginning of the next end step.",
            kickers: [
                {
                    id: "gift",
                    keyword: "gift",
                    description: "Gift a tapped Fish",
                },
            ],
            effects: [
                {
                    op: "if",
                    predicate: {
                        left: {
                            additionalCostPaid: "gift",
                        },
                        op: "ge",
                        right: 1,
                    },
                    then: [
                        {
                            op: "createToken",
                            token: {
                                name: "Fish",
                                types: ["Creature"],
                                subtypes: ["Fish"],
                                power: 1,
                                toughness: 1,
                                colors: ["U"],
                                entersTapped: true,
                            },
                            controller: "opponent",
                        },
                    ],
                },
                {
                    op: "exile",
                    target: {
                        target: 0,
                    },
                    bind: "$that1",
                },
                {
                    op: "if",
                    predicate: {
                        left: {
                            additionalCostPaid: "gift",
                        },
                        op: "lt",
                        right: 1,
                    },
                    then: [
                        {
                            op: "delayedTrigger",
                            timing: "next-end-step",
                            oracleText:
                                "Return that card to the battlefield under its owner's control with a +1/+1 counter on it at the beginning of the next end step.",
                            capture: {
                                $c: {
                                    ref: "$that1",
                                },
                            },
                            effects: [
                                {
                                    op: "moveZone",
                                    target: {
                                        ref: "$c",
                                    },
                                    from: "exile",
                                    to: "battlefield",
                                    entersWithCounters: {
                                        "+1/+1": 1,
                                    },
                                },
                            ],
                        },
                    ],
                },
            ],
            targetRequirement: {
                type: "Creature",
                count: 1,
                isToken: false,
            },
        },
    },
    // CR 701.71a (issue #7198) — "Empower Jace N": the keyword action's whole
    // composition (`empowerJaceOps`, cards/abilities/empowerJace.ts). Exhibits
    // an `if` over a runtime count of Jace planeswalker tokens, a `forEach`
    // over a runtime-selected set and `counters` on `$each`, none of which
    // the canned smoke scenario can stage.
    {
        rule: "effect clause",
        card: {
            oracleId: "ecdfee75-15fd-41ea-89d4-4bfc1fa4d032",
            name: "Keeper of the Quiet Hour",
            manaCost: "{3}",
            typeLine: "Artifact Creature — Chimera",
            oracleText:
                'When this creature enters, empower Jace 2. (Put two loyalty counters on a Jace token you control. If you don\'t control one, first create a blue Jace planeswalker token with "[−1]: Surveil 1" and "[−3]: Draw a card.")',
            power: "3",
            toughness: "2",
            layout: "normal",
        },
        expected: {
            name: "Keeper of the Quiet Hour",
            types: ["Artifact", "Creature"],
            subtypes: ["Chimera"],
            manaCost: { X: 3 },
            power: 3,
            toughness: 2,
            oracleText:
                'When this creature enters, empower Jace 2. (Put two loyalty counters on a Jace token you control. If you don\'t control one, first create a blue Jace planeswalker token with "[−1]: Surveil 1" and "[−3]: Draw a card.")',
            compiledTriggeredAbilities: [
                {
                    id: "keeper-of-the-quiet-hour-trigger",
                    oracleText: "When this creature enters, empower Jace 2.",
                    head: { kind: "entered", scope: "self" },
                    effects: [
                        {
                            op: "if",
                            predicate: {
                                left: {
                                    count: {
                                        zone: "battlefield",
                                        controller: "controller",
                                        filter: {
                                            type: "Planeswalker",
                                            subtype: "Jace",
                                            isToken: true,
                                        },
                                    },
                                },
                                op: "lt",
                                right: 1,
                            },
                            then: [
                                {
                                    op: "createToken",
                                    token: {
                                        name: "Jace",
                                        types: ["Planeswalker"],
                                        subtypes: ["Jace"],
                                        colors: ["U"],
                                        activatedAbilities: [
                                            {
                                                id: "jace-token-surveil",
                                                oracleText: "−1: Surveil 1.",
                                                cost: { loyalty: -1 },
                                                useStack: true,
                                                effects: [
                                                    {
                                                        op: "scryReorder",
                                                        player: "controller",
                                                        count: 1,
                                                        destination:
                                                            "graveyard",
                                                    },
                                                ],
                                            },
                                            {
                                                id: "jace-token-draw",
                                                oracleText: "−3: Draw a card.",
                                                cost: { loyalty: -3 },
                                                useStack: true,
                                                effects: [
                                                    {
                                                        op: "draw",
                                                        player: "controller",
                                                        count: 1,
                                                    },
                                                ],
                                            },
                                        ],
                                        imagePrintId:
                                            "8d1e424f-6407-4f8c-bed2-eaf148237c81",
                                    },
                                    controller: "controller",
                                },
                            ],
                        },
                        {
                            op: "if",
                            predicate: {
                                left: {
                                    count: {
                                        zone: "battlefield",
                                        controller: "controller",
                                        filter: {
                                            type: "Planeswalker",
                                            subtype: "Jace",
                                            isToken: true,
                                        },
                                    },
                                },
                                op: "le",
                                right: 1,
                            },
                            then: [
                                {
                                    op: "forEach",
                                    select: {
                                        set: "permanents",
                                        zone: "battlefield",
                                        controller: "controller",
                                        filter: {
                                            type: "Planeswalker",
                                            subtype: "Jace",
                                            isToken: true,
                                        },
                                    },
                                    effects: [
                                        {
                                            op: "counters",
                                            action: "add",
                                            counter: "loyalty",
                                            target: { ref: "$each" },
                                            count: 2,
                                        },
                                    ],
                                },
                            ],
                            else: [
                                {
                                    op: "choice",
                                    kind: "choose-permanents",
                                    player: "controller",
                                    zone: "battlefield",
                                    filter: {
                                        type: "Planeswalker",
                                        subtype: "Jace",
                                        isToken: true,
                                    },
                                    count: 1,
                                    prompt: "Choose a Jace planeswalker token to empower.",
                                    bind: "$empoweredJace",
                                },
                                {
                                    op: "forEach",
                                    select: {
                                        set: "bound",
                                        ref: "$empoweredJace",
                                    },
                                    effects: [
                                        {
                                            op: "counters",
                                            action: "add",
                                            counter: "loyalty",
                                            target: { ref: "$each" },
                                            count: 2,
                                        },
                                    ],
                                },
                            ],
                        },
                    ],
                },
            ],
        },
    },
    // CR 701.71a + CR 107.3 (issue #7565) — "Empower Jace X, where X is the
    // number of creatures you control": the same composition with a counted X
    // in place of the printed count (`empowerJaceOps` takes any EffectValue).
    // Exhibits the `counters` on `$each` the canned smoke scenario cannot stage.
    {
        rule: "effect clause",
        card: {
            oracleId: "b775a404-ec0a-47ff-bb9d-eae2273d945b",
            name: "Repurposed Enforcer",
            manaCost: "{3}{U}",
            typeLine: "Artifact Creature — Construct",
            oracleText:
                'Whenever this creature attacks, empower Jace X, where X is the number of creatures you control. (Put X loyalty counters on a Jace token you control. If you don\'t control one, first create a blue Jace planeswalker token with "[−1]: Surveil 1" and "[−3]: Draw a card.")',
            power: "3",
            toughness: "3",
            layout: "normal",
        },
        expected: {
            name: "Repurposed Enforcer",
            types: ["Artifact", "Creature"],
            subtypes: ["Construct"],
            manaCost: { X: 3, U: 1 },
            power: 3,
            toughness: 3,
            oracleText:
                'Whenever this creature attacks, empower Jace X, where X is the number of creatures you control. (Put X loyalty counters on a Jace token you control. If you don\'t control one, first create a blue Jace planeswalker token with "[−1]: Surveil 1" and "[−3]: Draw a card.")',
            compiledTriggeredAbilities: [
                {
                    id: "repurposed-enforcer-trigger",
                    oracleText:
                        "Whenever this creature attacks, empower Jace X, where X is the number of creatures you control.",
                    head: { kind: "attacks" },
                    effects: [
                        {
                            op: "if",
                            predicate: {
                                left: {
                                    count: {
                                        zone: "battlefield",
                                        controller: "controller",
                                        filter: {
                                            type: "Planeswalker",
                                            subtype: "Jace",
                                            isToken: true,
                                        },
                                    },
                                },
                                op: "lt",
                                right: 1,
                            },
                            then: [
                                {
                                    op: "createToken",
                                    token: {
                                        name: "Jace",
                                        types: ["Planeswalker"],
                                        subtypes: ["Jace"],
                                        colors: ["U"],
                                        activatedAbilities: [
                                            {
                                                id: "jace-token-surveil",
                                                oracleText: "−1: Surveil 1.",
                                                cost: { loyalty: -1 },
                                                useStack: true,
                                                effects: [
                                                    {
                                                        op: "scryReorder",
                                                        player: "controller",
                                                        count: 1,
                                                        destination:
                                                            "graveyard",
                                                    },
                                                ],
                                            },
                                            {
                                                id: "jace-token-draw",
                                                oracleText: "−3: Draw a card.",
                                                cost: { loyalty: -3 },
                                                useStack: true,
                                                effects: [
                                                    {
                                                        op: "draw",
                                                        player: "controller",
                                                        count: 1,
                                                    },
                                                ],
                                            },
                                        ],
                                        imagePrintId:
                                            "8d1e424f-6407-4f8c-bed2-eaf148237c81",
                                    },
                                    controller: "controller",
                                },
                            ],
                        },
                        {
                            op: "if",
                            predicate: {
                                left: {
                                    count: {
                                        zone: "battlefield",
                                        controller: "controller",
                                        filter: {
                                            type: "Planeswalker",
                                            subtype: "Jace",
                                            isToken: true,
                                        },
                                    },
                                },
                                op: "le",
                                right: 1,
                            },
                            then: [
                                {
                                    op: "forEach",
                                    select: {
                                        set: "permanents",
                                        zone: "battlefield",
                                        controller: "controller",
                                        filter: {
                                            type: "Planeswalker",
                                            subtype: "Jace",
                                            isToken: true,
                                        },
                                    },
                                    effects: [
                                        {
                                            op: "counters",
                                            action: "add",
                                            counter: "loyalty",
                                            target: { ref: "$each" },
                                            count: {
                                                count: {
                                                    zone: "battlefield",
                                                    controller: "controller",
                                                    filter: {
                                                        type: ["Creature"],
                                                    },
                                                },
                                            },
                                        },
                                    ],
                                },
                            ],
                            else: [
                                {
                                    op: "choice",
                                    kind: "choose-permanents",
                                    player: "controller",
                                    zone: "battlefield",
                                    filter: {
                                        type: "Planeswalker",
                                        subtype: "Jace",
                                        isToken: true,
                                    },
                                    count: 1,
                                    prompt: "Choose a Jace planeswalker token to empower.",
                                    bind: "$empoweredJace",
                                },
                                {
                                    op: "forEach",
                                    select: {
                                        set: "bound",
                                        ref: "$empoweredJace",
                                    },
                                    effects: [
                                        {
                                            op: "counters",
                                            action: "add",
                                            counter: "loyalty",
                                            target: { ref: "$each" },
                                            count: {
                                                count: {
                                                    zone: "battlefield",
                                                    controller: "controller",
                                                    filter: {
                                                        type: ["Creature"],
                                                    },
                                                },
                                            },
                                        },
                                    ],
                                },
                            ],
                        },
                    ],
                },
            ],
        },
    },
    // CR 107.1b + CR 402.3 — "…deals X damage to that player, where X is the
    // number of cards in their hand minus 4": the chosen player's hand less a
    // printed constant. Exhibits a `dealDamage` whose amount is a difference
    // and whose recipient is an `$event` player, neither of which the canned
    // smoke scenario can stage.
    {
        rule: "effect clause",
        card: {
            oracleId: "de7839fb-7040-48ab-a6d4-d1952972943d",
            name: "Black Vise",
            manaCost: "{1}",
            typeLine: "Artifact",
            oracleText:
                "As this artifact enters, choose an opponent.\nAt the beginning of the chosen player's upkeep, this artifact deals X damage to that player, where X is the number of cards in their hand minus 4.",
            layout: "normal",
        },
        expected: {
            name: "Black Vise",
            types: ["Artifact"],
            manaCost: { X: 1 },
            oracleText:
                "As this artifact enters, choose an opponent.\nAt the beginning of the chosen player's upkeep, this artifact deals X damage to that player, where X is the number of cards in their hand minus 4.",
            compiledTriggeredAbilities: [
                {
                    id: "black-vise-trigger",
                    oracleText:
                        "At the beginning of the chosen player's upkeep, this artifact deals X damage to that player, where X is the number of cards in their hand minus 4.",
                    head: {
                        kind: "phase",
                        phase: "UPKEEP",
                        scope: "chosen-player",
                    },
                    effects: [
                        {
                            op: "dealDamage",
                            amount: {
                                difference: {
                                    from: {
                                        count: {
                                            zone: "hand",
                                            controller: {
                                                ref: "$event.activePlayerId",
                                            },
                                        },
                                    },
                                    minus: 4,
                                },
                            },
                            to: { player: { ref: "$event.activePlayerId" } },
                        },
                    ],
                },
            ],
            entersWith: { asEnters: [{ kind: "opponent" }] },
        },
    },
    // CR 107.1b + CR 402.3 — "…deals X damage to that player, where X is 3
    // minus the number of cards in their hand": a printed constant less the
    // chosen player's hand — Black Vise's subtraction mirrored. Exhibits a
    // `dealDamage` whose amount is a difference and whose recipient is an
    // `$event` player, neither of which the canned smoke scenario can stage.
    {
        rule: "effect clause",
        card: {
            oracleId: "3d873e1d-4fac-42c4-bb31-77e76099e1ef",
            name: "The Rack",
            manaCost: "{1}",
            typeLine: "Artifact",
            oracleText:
                "As this artifact enters, choose an opponent.\nAt the beginning of the chosen player's upkeep, this artifact deals X damage to that player, where X is 3 minus the number of cards in their hand.",
            layout: "normal",
        },
        expected: {
            name: "The Rack",
            types: ["Artifact"],
            manaCost: { X: 1 },
            oracleText:
                "As this artifact enters, choose an opponent.\nAt the beginning of the chosen player's upkeep, this artifact deals X damage to that player, where X is 3 minus the number of cards in their hand.",
            compiledTriggeredAbilities: [
                {
                    id: "the-rack-trigger",
                    oracleText:
                        "At the beginning of the chosen player's upkeep, this artifact deals X damage to that player, where X is 3 minus the number of cards in their hand.",
                    head: {
                        kind: "phase",
                        phase: "UPKEEP",
                        scope: "chosen-player",
                    },
                    effects: [
                        {
                            op: "dealDamage",
                            amount: {
                                difference: {
                                    from: 3,
                                    minus: {
                                        count: {
                                            zone: "hand",
                                            controller: {
                                                ref: "$event.activePlayerId",
                                            },
                                        },
                                    },
                                },
                            },
                            to: { player: { ref: "$event.activePlayerId" } },
                        },
                    ],
                },
            ],
            entersWith: { asEnters: [{ kind: "opponent" }] },
        },
    },
    // CR 603.2 + CR 701.6a — "Whenever a player casts an enchantment spell,
    // counter it": the trigger announces no target, so the counter reads the
    // `$event.spell` stack-object ref naming the spell that fired it. Exhibits
    // a `counter` of a spell the canned smoke scenario cannot stage.
    {
        rule: "trigger head",
        card: {
            oracleId: "1cb86b2f-116d-4952-b35a-1398341baaf5",
            name: "Presence of the Master",
            manaCost: "{3}{W}",
            typeLine: "Enchantment",
            oracleText:
                "Whenever a player casts an enchantment spell, counter it.",
            layout: "normal",
        },
        expected: {
            name: "Presence of the Master",
            types: ["Enchantment"],
            manaCost: { X: 3, W: 1 },
            oracleText:
                "Whenever a player casts an enchantment spell, counter it.",
            compiledTriggeredAbilities: [
                {
                    id: "presence-of-the-master-trigger",
                    oracleText:
                        "Whenever a player casts an enchantment spell, counter it.",
                    head: {
                        kind: "spell-cast",
                        scope: "any",
                        filter: { types: ["Enchantment"] },
                    },
                    effects: [
                        { op: "counter", target: { ref: "$event.spell" } },
                    ],
                },
            ],
        },
    },
    // CR 400.7 + CR 608.2h — the flicker: "Exile target <X>, then return it to
    // the battlefield under its owner's control" (`exile` + `returnsToBattlefield`). The
    // exile binds the object it moved and the return reads that binding from
    // exile, never the target slot: a `moveZone` of a bound ref from exile,
    // which the canned smoke scenario does not model.
    {
        rule: "effect clause",
        card: {
            oracleId: "d5b9d250-92f5-40d8-b962-4ae4adb466c8",
            name: "Flicker of Fate",
            manaCost: "{1}{W}",
            typeLine: "Instant",
            oracleText:
                "Exile target creature or enchantment, then return it to the battlefield under its owner's control.",
            layout: "normal",
        },
        expected: {
            name: "Flicker of Fate",
            types: ["Instant"],
            manaCost: { X: 1, W: 1 },
            oracleText:
                "Exile target creature or enchantment, then return it to the battlefield under its owner's control.",
            effects: [
                { op: "exile", target: { target: 0 }, bind: "$that1" },
                {
                    op: "moveZone",
                    target: { ref: "$that1" },
                    from: "exile",
                    to: "battlefield",
                },
            ],
            targetRequirement: {
                type: ["Creature", "Enchantment"],
                count: 1,
            },
        },
    },
    // CR 500.1 + CR 603.2b — "At the beginning of the end step, return this
    // creature to its owner's hand": the unqualified phrase names EACH end step
    // (CR 500.1). Exhibits `moveZone` of `$source`, a zone change the canned
    // smoke scenario does not model (issue #4545).
    {
        rule: "trigger head",
        card: {
            oracleId: "a0a706b2-b237-4183-82fa-2140a23b89e3",
            name: "Archwing Dragon",
            manaCost: "{2}{R}{R}",
            typeLine: "Creature — Dragon",
            oracleText:
                "Flying, haste\nAt the beginning of the end step, return this creature to its owner's hand.",
            power: "4",
            toughness: "4",
            layout: "normal",
        },
        expected: {
            name: "Archwing Dragon",
            types: ["Creature"],
            subtypes: ["Dragon"],
            manaCost: { X: 2, R: 2 },
            power: 4,
            toughness: 4,
            oracleText:
                "Flying, haste\nAt the beginning of the end step, return this creature to its owner's hand.",
            staticAbilities: ["flying", "haste"],
            compiledTriggeredAbilities: [
                {
                    id: "archwing-dragon-trigger",
                    oracleText:
                        "At the beginning of the end step, return this creature to its owner's hand.",
                    head: { kind: "phase", phase: "END_STEP", scope: "each" },
                    effects: [
                        {
                            op: "moveZone",
                            target: { ref: "$source" },
                            to: "hand",
                        },
                    ],
                },
            ],
        },
    },
    // CR 303.4b + CR 603.2b — "…upkeep of enchanted creature's controller, that
    // player loses 1 life": "that player" is the active player of the host
    // controller's upkeep. Exhibits `loseLife` into an `$event` player, a
    // recipient the canned smoke scenario cannot pick (issue #4545).
    {
        rule: "trigger head",
        card: {
            oracleId: "e4f1acd6-b883-470b-88c2-3989011869d7",
            name: "Soul Bleed",
            manaCost: "{2}{B}",
            typeLine: "Enchantment — Aura",
            oracleText:
                "Enchant creature\nAt the beginning of the upkeep of enchanted creature's controller, that player loses 1 life.",
            layout: "normal",
        },
        expected: {
            name: "Soul Bleed",
            types: ["Enchantment"],
            subtypes: ["Aura"],
            manaCost: { X: 2, B: 1 },
            oracleText:
                "Enchant creature\nAt the beginning of the upkeep of enchanted creature's controller, that player loses 1 life.",
            compiledTriggeredAbilities: [
                {
                    id: "soul-bleed-trigger",
                    oracleText:
                        "At the beginning of the upkeep of enchanted creature's controller, that player loses 1 life.",
                    head: {
                        kind: "phase",
                        phase: "UPKEEP",
                        scope: "host-controller",
                    },
                    effects: [
                        {
                            op: "loseLife",
                            player: { ref: "$event.activePlayerId" },
                            amount: 1,
                        },
                    ],
                },
            ],
            targetRequirement: { type: "Creature", count: 1 },
        },
    },
    // CR 605.1b + CR 303.4b — "Whenever enchanted land is tapped for mana, its
    // controller adds an additional {G}": the host's mana tap, the mana going
    // to the TAPPED land's controller. Exhibits `addMana` into an `$event`
    // player, a recipient the canned smoke scenario cannot pick.
    {
        rule: "trigger head",
        card: {
            oracleId: "706ae742-1807-44b7-a4fa-f2e26f61519a",
            name: "Wild Growth",
            manaCost: "{G}",
            typeLine: "Enchantment — Aura",
            oracleText:
                "Enchant land\nWhenever enchanted land is tapped for mana, its controller adds an additional {G}.",
            layout: "normal",
        },
        expected: {
            name: "Wild Growth",
            types: ["Enchantment"],
            subtypes: ["Aura"],
            manaCost: { G: 1 },
            oracleText:
                "Enchant land\nWhenever enchanted land is tapped for mana, its controller adds an additional {G}.",
            compiledTriggeredAbilities: [
                {
                    id: "wild-growth-trigger",
                    oracleText:
                        "Whenever enchanted land is tapped for mana, its controller adds an additional {G}.",
                    head: { kind: "tapped-for-mana", scope: "host" },
                    effects: [
                        {
                            op: "addMana",
                            mana: { G: 1 },
                            player: { ref: "$event.controllerId" },
                        },
                    ],
                },
            ],
            targetRequirement: { type: "Land", count: 1 },
        },
    },
    // CR 303.4b + CR 603.2b — "…upkeep of enchanted creature's controller, that
    // player draws a card". Exhibits `draw` into an `$event` player
    // (issue #4545).
    {
        rule: "trigger head",
        card: {
            oracleId: "d82929f2-57ad-45be-a834-984437046026",
            name: "Super Intelligence",
            manaCost: "{U}",
            typeLine: "Enchantment — Aura",
            oracleText:
                "Enchant creature\nAt the beginning of the upkeep of enchanted creature's controller, that player draws a card.",
            layout: "normal",
        },
        expected: {
            name: "Super Intelligence",
            types: ["Enchantment"],
            subtypes: ["Aura"],
            manaCost: { U: 1 },
            oracleText:
                "Enchant creature\nAt the beginning of the upkeep of enchanted creature's controller, that player draws a card.",
            compiledTriggeredAbilities: [
                {
                    id: "super-intelligence-trigger",
                    oracleText:
                        "At the beginning of the upkeep of enchanted creature's controller, that player draws a card.",
                    head: {
                        kind: "phase",
                        phase: "UPKEEP",
                        scope: "host-controller",
                    },
                    effects: [
                        {
                            op: "draw",
                            player: { ref: "$event.activePlayerId" },
                            count: 1,
                        },
                    ],
                },
            ],
            targetRequirement: { type: "Creature", count: 1 },
        },
    },
    // CR 303.4b + CR 122.1 — a -1/-1 counter on "that creature", the host.
    // Exhibits `counters` on `$host` with the -1/-1 counter kind (issue #4545).
    {
        rule: "trigger head",
        card: {
            oracleId: "278b237e-9699-43eb-a03e-0b68eccc08b3",
            name: "Unstable Mutation",
            manaCost: "{U}",
            typeLine: "Enchantment — Aura",
            oracleText:
                "Enchant creature\nEnchanted creature gets +3/+3.\nAt the beginning of the upkeep of enchanted creature's controller, put a -1/-1 counter on that creature.",
            layout: "normal",
        },
        expected: {
            name: "Unstable Mutation",
            types: ["Enchantment"],
            subtypes: ["Aura"],
            manaCost: { U: 1 },
            oracleText:
                "Enchant creature\nEnchanted creature gets +3/+3.\nAt the beginning of the upkeep of enchanted creature's controller, put a -1/-1 counter on that creature.",
            compiledTriggeredAbilities: [
                {
                    id: "unstable-mutation-trigger",
                    oracleText:
                        "At the beginning of the upkeep of enchanted creature's controller, put a -1/-1 counter on that creature.",
                    head: {
                        kind: "phase",
                        phase: "UPKEEP",
                        scope: "host-controller",
                    },
                    effects: [
                        {
                            op: "counters",
                            action: "add",
                            counter: "-1/-1",
                            target: { ref: "$host" },
                            count: 1,
                        },
                    ],
                },
            ],
            compiledStaticEffects: [
                { kind: "pt-buff", appliesTo: "host", power: 3, toughness: 3 },
            ],
            targetRequirement: { type: "Creature", count: 1 },
        },
    },
    // CR 106.4 + CR 603.2b — "At the beginning of each player's first main
    // phase, that player adds {G}{G}": the mana goes to `PHASE_BEGIN`'s active
    // player (the head names her), and the first main phase is the precombat
    // one (CR 505.1). Exhibits `addMana` into an `$event` player, a recipient
    // the canned smoke scenario cannot pick (issue #4545).
    {
        rule: "trigger head",
        card: {
            oracleId: "faa085c3-705f-465d-9290-0e22276ad06d",
            name: "Eladamri's Vineyard",
            manaCost: "{G}",
            typeLine: "Enchantment",
            oracleText:
                "At the beginning of each player's first main phase, that player adds {G}{G}.",
            layout: "normal",
        },
        expected: {
            name: "Eladamri's Vineyard",
            types: ["Enchantment"],
            manaCost: { G: 1 },
            oracleText:
                "At the beginning of each player's first main phase, that player adds {G}{G}.",
            compiledTriggeredAbilities: [
                {
                    id: "eladamri-s-vineyard-trigger",
                    oracleText:
                        "At the beginning of each player's first main phase, that player adds {G}{G}.",
                    head: {
                        kind: "phase",
                        phase: "PRECOMBAT_MAIN",
                        scope: "each",
                    },
                    effects: [
                        {
                            op: "addMana",
                            mana: { G: 2 },
                            player: { ref: "$event.activePlayerId" },
                        },
                    ],
                },
            ],
        },
    },
    // CR 303.4b + CR 603.2b — "At the beginning of the upkeep of enchanted
    // creature's controller, put a -0/-1 counter on that creature": the head
    // fires on the host controller's upkeep and "that creature" is the host.
    // Exhibits `counters` on `$host`, a target the canned smoke scenario does
    // not model (issue #4545).
    {
        rule: "trigger head",
        card: {
            oracleId: "9bdc79c9-c8b0-4db1-89d9-0ca7920b6576",
            name: "Essence Flare",
            manaCost: "{U}",
            typeLine: "Enchantment — Aura",
            oracleText:
                "Enchant creature\nEnchanted creature gets +2/+0.\nAt the beginning of the upkeep of enchanted creature's controller, put a -0/-1 counter on that creature.",
            layout: "normal",
        },
        expected: {
            name: "Essence Flare",
            types: ["Enchantment"],
            subtypes: ["Aura"],
            manaCost: { U: 1 },
            oracleText:
                "Enchant creature\nEnchanted creature gets +2/+0.\nAt the beginning of the upkeep of enchanted creature's controller, put a -0/-1 counter on that creature.",
            compiledTriggeredAbilities: [
                {
                    id: "essence-flare-trigger",
                    oracleText:
                        "At the beginning of the upkeep of enchanted creature's controller, put a -0/-1 counter on that creature.",
                    head: {
                        kind: "phase",
                        phase: "UPKEEP",
                        scope: "host-controller",
                    },
                    effects: [
                        {
                            op: "counters",
                            action: "add",
                            counter: "-0/-1",
                            target: { ref: "$host" },
                            count: 1,
                        },
                    ],
                },
            ],
            compiledStaticEffects: [
                {
                    kind: "pt-buff",
                    appliesTo: "host",
                    power: 2,
                    toughness: 0,
                },
            ],
            targetRequirement: { type: "Creature", count: 1 },
        },
    },
    // CR 609.7a / 609.7b / 615.1a (issue #5601) — "The next time a
    // <qualifier> source of your choice would deal damage to you this turn,
    // prevent that damage". Exhibits the shield reading the `pick-source`
    // choice's binding: the canned smoke scenario cannot make the choice, so
    // these fixtures are the evidence that the script the grammar emits is the
    // one the hand-written catalogue writes (the Circle of Protection cycle also
    // round-trips, Guard C). The shield's `match` — the qualifier its CR 609.7b
    // recheck reads — is a literal of the form, so each printed qualifier has
    // its own fixture: one colour per colour, "black or red", "artifact",
    // "land", and none.
    {
        rule: "effect clause",
        card: {
            oracleId: "df2738fe-9cd1-4347-8808-105fcfde1190",
            name: "Circle of Protection: Red",
            manaCost: "{1}{W}",
            typeLine: "Enchantment",
            oracleText:
                "{1}: The next time a red source of your choice would deal damage to you this turn, prevent that damage.",
            layout: "normal",
        },
        expected: {
            name: "Circle of Protection: Red",
            types: ["Enchantment"],
            manaCost: { X: 1, W: 1 },
            oracleText:
                "{1}: The next time a red source of your choice would deal damage to you this turn, prevent that damage.",
            activatedAbilities: [
                {
                    id: "circle-of-protection-red-ability",
                    oracleText:
                        "{1}: The next time a red source of your choice would deal damage to you this turn, prevent that damage.",
                    cost: { mana: { X: 1 } },
                    useStack: true,
                    effects: [
                        {
                            op: "choice",
                            kind: "pick-source",
                            player: "controller",
                            zone: "battlefield-or-stack",
                            filter: { color: "R" },
                            count: 1,
                            prompt: "Choose a red source.",
                            bind: "$source1",
                        },
                        {
                            op: "preventDamage",
                            mode: "next-from-source",
                            source: { ref: "$source1" },
                            to: { player: "controller" },
                            duration: { phase: "end-of-turn" },
                            match: { colors: ["R"] },
                        },
                    ],
                },
            ],
        },
    },
    {
        rule: "effect clause",
        card: {
            oracleId: "5f46f86a-9779-4ed3-99cb-76a03d380598",
            name: "Circle of Protection: White",
            manaCost: "{1}{W}",
            typeLine: "Enchantment",
            oracleText:
                "{1}: The next time a white source of your choice would deal damage to you this turn, prevent that damage.",
            layout: "normal",
        },
        expected: {
            name: "Circle of Protection: White",
            types: ["Enchantment"],
            manaCost: { X: 1, W: 1 },
            oracleText:
                "{1}: The next time a white source of your choice would deal damage to you this turn, prevent that damage.",
            activatedAbilities: [
                {
                    id: "circle-of-protection-white-ability",
                    oracleText:
                        "{1}: The next time a white source of your choice would deal damage to you this turn, prevent that damage.",
                    cost: { mana: { X: 1 } },
                    useStack: true,
                    effects: [
                        {
                            op: "choice",
                            kind: "pick-source",
                            player: "controller",
                            zone: "battlefield-or-stack",
                            filter: { color: "W" },
                            count: 1,
                            prompt: "Choose a white source.",
                            bind: "$source1",
                        },
                        {
                            op: "preventDamage",
                            mode: "next-from-source",
                            source: { ref: "$source1" },
                            to: { player: "controller" },
                            duration: { phase: "end-of-turn" },
                            match: { colors: ["W"] },
                        },
                    ],
                },
            ],
        },
    },
    {
        rule: "effect clause",
        card: {
            oracleId: "d7572f17-f85d-45c0-ac64-43aac760eafe",
            name: "Circle of Protection: Blue",
            manaCost: "{1}{W}",
            typeLine: "Enchantment",
            oracleText:
                "{1}: The next time a blue source of your choice would deal damage to you this turn, prevent that damage.",
            layout: "normal",
        },
        expected: {
            name: "Circle of Protection: Blue",
            types: ["Enchantment"],
            manaCost: { X: 1, W: 1 },
            oracleText:
                "{1}: The next time a blue source of your choice would deal damage to you this turn, prevent that damage.",
            activatedAbilities: [
                {
                    id: "circle-of-protection-blue-ability",
                    oracleText:
                        "{1}: The next time a blue source of your choice would deal damage to you this turn, prevent that damage.",
                    cost: { mana: { X: 1 } },
                    useStack: true,
                    effects: [
                        {
                            op: "choice",
                            kind: "pick-source",
                            player: "controller",
                            zone: "battlefield-or-stack",
                            filter: { color: "U" },
                            count: 1,
                            prompt: "Choose a blue source.",
                            bind: "$source1",
                        },
                        {
                            op: "preventDamage",
                            mode: "next-from-source",
                            source: { ref: "$source1" },
                            to: { player: "controller" },
                            duration: { phase: "end-of-turn" },
                            match: { colors: ["U"] },
                        },
                    ],
                },
            ],
        },
    },
    {
        rule: "effect clause",
        card: {
            oracleId: "7a5a8414-4da4-4dd0-93ae-210d50f4d6f6",
            name: "Circle of Protection: Black",
            manaCost: "{1}{W}",
            typeLine: "Enchantment",
            oracleText:
                "{1}: The next time a black source of your choice would deal damage to you this turn, prevent that damage.",
            layout: "normal",
        },
        expected: {
            name: "Circle of Protection: Black",
            types: ["Enchantment"],
            manaCost: { X: 1, W: 1 },
            oracleText:
                "{1}: The next time a black source of your choice would deal damage to you this turn, prevent that damage.",
            activatedAbilities: [
                {
                    id: "circle-of-protection-black-ability",
                    oracleText:
                        "{1}: The next time a black source of your choice would deal damage to you this turn, prevent that damage.",
                    cost: { mana: { X: 1 } },
                    useStack: true,
                    effects: [
                        {
                            op: "choice",
                            kind: "pick-source",
                            player: "controller",
                            zone: "battlefield-or-stack",
                            filter: { color: "B" },
                            count: 1,
                            prompt: "Choose a black source.",
                            bind: "$source1",
                        },
                        {
                            op: "preventDamage",
                            mode: "next-from-source",
                            source: { ref: "$source1" },
                            to: { player: "controller" },
                            duration: { phase: "end-of-turn" },
                            match: { colors: ["B"] },
                        },
                    ],
                },
            ],
        },
    },
    {
        rule: "effect clause",
        card: {
            oracleId: "41b0f347-1398-4778-bf3f-4007d8a77162",
            name: "Circle of Protection: Green",
            manaCost: "{1}{W}",
            typeLine: "Enchantment",
            oracleText:
                "{1}: The next time a green source of your choice would deal damage to you this turn, prevent that damage.",
            layout: "normal",
        },
        expected: {
            name: "Circle of Protection: Green",
            types: ["Enchantment"],
            manaCost: { X: 1, W: 1 },
            oracleText:
                "{1}: The next time a green source of your choice would deal damage to you this turn, prevent that damage.",
            activatedAbilities: [
                {
                    id: "circle-of-protection-green-ability",
                    oracleText:
                        "{1}: The next time a green source of your choice would deal damage to you this turn, prevent that damage.",
                    cost: { mana: { X: 1 } },
                    useStack: true,
                    effects: [
                        {
                            op: "choice",
                            kind: "pick-source",
                            player: "controller",
                            zone: "battlefield-or-stack",
                            filter: { color: "G" },
                            count: 1,
                            prompt: "Choose a green source.",
                            bind: "$source1",
                        },
                        {
                            op: "preventDamage",
                            mode: "next-from-source",
                            source: { ref: "$source1" },
                            to: { player: "controller" },
                            duration: { phase: "end-of-turn" },
                            match: { colors: ["G"] },
                        },
                    ],
                },
            ],
        },
    },
    {
        rule: "effect clause",
        card: {
            oracleId: "b03eb0c4-89a4-420d-8a23-1a868a07d9cf",
            name: "Greater Realm of Preservation",
            manaCost: "{1}{W}",
            typeLine: "Enchantment",
            oracleText:
                "{1}{W}: The next time a black or red source of your choice would deal damage to you this turn, prevent that damage.",
            layout: "normal",
        },
        expected: {
            name: "Greater Realm of Preservation",
            types: ["Enchantment"],
            manaCost: { X: 1, W: 1 },
            oracleText:
                "{1}{W}: The next time a black or red source of your choice would deal damage to you this turn, prevent that damage.",
            activatedAbilities: [
                {
                    id: "greater-realm-of-preservation-ability",
                    oracleText:
                        "{1}{W}: The next time a black or red source of your choice would deal damage to you this turn, prevent that damage.",
                    cost: { mana: { X: 1, W: 1 } },
                    useStack: true,
                    effects: [
                        {
                            op: "choice",
                            kind: "pick-source",
                            player: "controller",
                            zone: "battlefield-or-stack",
                            filter: { color: ["B", "R"] },
                            count: 1,
                            prompt: "Choose a black or red source.",
                            bind: "$source1",
                        },
                        {
                            op: "preventDamage",
                            mode: "next-from-source",
                            source: { ref: "$source1" },
                            to: { player: "controller" },
                            duration: { phase: "end-of-turn" },
                            match: { colors: ["B", "R"] },
                        },
                    ],
                },
            ],
        },
    },
    {
        rule: "effect clause",
        card: {
            oracleId: "2e61e9c0-a2b9-4a24-8cb0-5160accce183",
            name: "Circle of Protection: Artifacts",
            manaCost: "{1}{W}",
            typeLine: "Enchantment",
            oracleText:
                "{2}: The next time an artifact source of your choice would deal damage to you this turn, prevent that damage.",
            layout: "normal",
        },
        expected: {
            name: "Circle of Protection: Artifacts",
            types: ["Enchantment"],
            manaCost: { X: 1, W: 1 },
            oracleText:
                "{2}: The next time an artifact source of your choice would deal damage to you this turn, prevent that damage.",
            activatedAbilities: [
                {
                    id: "circle-of-protection-artifacts-ability",
                    oracleText:
                        "{2}: The next time an artifact source of your choice would deal damage to you this turn, prevent that damage.",
                    cost: { mana: { X: 2 } },
                    useStack: true,
                    effects: [
                        {
                            op: "choice",
                            kind: "pick-source",
                            player: "controller",
                            zone: "battlefield-or-stack",
                            filter: { type: "Artifact" },
                            count: 1,
                            prompt: "Choose an artifact source.",
                            bind: "$source1",
                        },
                        {
                            op: "preventDamage",
                            mode: "next-from-source",
                            source: { ref: "$source1" },
                            to: { player: "controller" },
                            duration: { phase: "end-of-turn" },
                            match: { cardType: "Artifact" },
                        },
                    ],
                },
            ],
        },
    },
    {
        rule: "effect clause",
        card: {
            oracleId: "605dd1b5-8946-4bd0-b31b-e99bf63a1bc4",
            name: "Rune of Protection: Lands",
            manaCost: "{1}{W}",
            typeLine: "Enchantment",
            oracleText:
                "{W}: The next time a land source of your choice would deal damage to you this turn, prevent that damage.\nCycling {2} ({2}, Discard this card: Draw a card.)",
            layout: "normal",
        },
        expected: {
            name: "Rune of Protection: Lands",
            types: ["Enchantment"],
            manaCost: { X: 1, W: 1 },
            oracleText:
                "{W}: The next time a land source of your choice would deal damage to you this turn, prevent that damage.\nCycling {2} ({2}, Discard this card: Draw a card.)",
            activatedAbilities: [
                {
                    id: "rune-of-protection-lands-ability",
                    oracleText:
                        "{W}: The next time a land source of your choice would deal damage to you this turn, prevent that damage.",
                    cost: { mana: { W: 1 } },
                    useStack: true,
                    effects: [
                        {
                            op: "choice",
                            kind: "pick-source",
                            player: "controller",
                            zone: "battlefield-or-stack",
                            filter: { type: "Land" },
                            count: 1,
                            prompt: "Choose a land source.",
                            bind: "$source1",
                        },
                        {
                            op: "preventDamage",
                            mode: "next-from-source",
                            source: { ref: "$source1" },
                            to: { player: "controller" },
                            duration: { phase: "end-of-turn" },
                            match: { cardType: "Land" },
                        },
                    ],
                },
                {
                    id: "cycling",
                    oracleText:
                        "Cycling {2} ({2}, Discard this card: Draw a card.)",
                    cost: {
                        mana: { generic: 2 },
                        discardThis: true,
                        cyclingCost: true,
                    },
                    activateFromHand: true,
                    useStack: true,
                    effects: [{ op: "draw", player: "controller", count: 1 }],
                },
            ],
        },
    },
    {
        rule: "effect clause",
        card: {
            oracleId: "265204a9-0ce2-4a0a-a9ea-8537cd94b079",
            name: "Pentagram of the Ages",
            manaCost: "{4}",
            typeLine: "Artifact",
            oracleText:
                "{4}, {T}: The next time a source of your choice would deal damage to you this turn, prevent that damage.",
            layout: "normal",
        },
        expected: {
            name: "Pentagram of the Ages",
            types: ["Artifact"],
            manaCost: { X: 4 },
            oracleText:
                "{4}, {T}: The next time a source of your choice would deal damage to you this turn, prevent that damage.",
            activatedAbilities: [
                {
                    id: "pentagram-of-the-ages-ability",
                    oracleText:
                        "{4}, {T}: The next time a source of your choice would deal damage to you this turn, prevent that damage.",
                    cost: { mana: { X: 4 }, tap: true },
                    useStack: true,
                    effects: [
                        {
                            op: "choice",
                            kind: "pick-source",
                            player: "controller",
                            zone: "battlefield-or-stack",
                            count: 1,
                            prompt: "Choose a source.",
                            bind: "$source1",
                        },
                        {
                            op: "preventDamage",
                            mode: "next-from-source",
                            source: { ref: "$source1" },
                            to: { player: "controller" },
                            duration: { phase: "end-of-turn" },
                        },
                    ],
                },
            ],
        },
    },
    // CR 614.9 (issue #3810) — "The next N damage that would be dealt to
    // <recipient> this turn is dealt to <other recipient> instead". Exhibits
    // the "budget is the announced {X}" form: the canned smoke scenario cannot
    // pick a value for {X}, so this fixture is the evidence that the shield
    // the grammar emits is the one the hand-written catalogue writes (Captain's
    // Maneuver also round-trips, Guard C). It is also the ONE corpus card that
    // prints CR 115.4's pre-errata spelling of "any target" on both ends.
    {
        rule: "redirect-next-damage",
        card: {
            oracleId: "a8b93d4d-bb67-4063-ac6d-7775be1b1f10",
            name: "Captain's Maneuver",
            manaCost: "{X}{R}{W}",
            typeLine: "Instant",
            oracleText:
                "The next X damage that would be dealt to target creature, planeswalker, or player this turn is dealt to another target creature, planeswalker, or player instead.",
            layout: "normal",
        },
        expected: {
            name: "Captain's Maneuver",
            types: ["Instant"],
            manaCost: { X: "X", W: 1, R: 1 },
            oracleText:
                "The next X damage that would be dealt to target creature, planeswalker, or player this turn is dealt to another target creature, planeswalker, or player instead.",
            effects: [
                {
                    op: "redirectDamage",
                    from: { target: 0 },
                    to: { target: 1 },
                    amount: { X: true },
                    duration: { phase: "end-of-turn" },
                },
            ],
            targetRequirement: { type: "any", count: 2 },
        },
    },
    // CR 701.59c + CR 607 — "you may collect evidence N" and the sentence it
    // links: the gate reads the entry's own payment record. The canned smoke
    // scenario casts without paying, so this fixture is the form's evidence.
    {
        rule: "optional collect evidence",
        card: {
            oracleId: "5e238e67-00f2-4656-bf69-0115e47321a5",
            name: "Crimestopper Sprite",
            manaCost: "{2}{U}",
            typeLine: "Creature — Faerie Detective",
            oracleText:
                "As an additional cost to cast this spell, you may collect evidence 6. (Exile cards with total mana value 6 or greater from your graveyard.)\nFlying\nWhen this creature enters, tap target creature. If evidence was collected, put a stun counter on it. (If a permanent with a stun counter would become untapped, remove one from it instead.)",
            power: "2",
            toughness: "2",
            layout: "normal",
        },
        expected: {
            name: "Crimestopper Sprite",
            types: ["Creature"],
            subtypes: ["Faerie", "Detective"],
            manaCost: {
                X: 2,
                U: 1,
            },
            power: 2,
            toughness: 2,
            oracleText:
                "As an additional cost to cast this spell, you may collect evidence 6. (Exile cards with total mana value 6 or greater from your graveyard.)\nFlying\nWhen this creature enters, tap target creature. If evidence was collected, put a stun counter on it. (If a permanent with a stun counter would become untapped, remove one from it instead.)",
            staticAbilities: ["flying"],
            compiledTriggeredAbilities: [
                {
                    id: "crimestopper-sprite-trigger",
                    oracleText:
                        "When this creature enters, tap target creature. If evidence was collected, put a stun counter on it.",
                    head: {
                        kind: "entered",
                        scope: "self",
                    },
                    targetRequirement: {
                        type: "Creature",
                        count: 1,
                    },
                    effects: [
                        {
                            op: "tapUntap",
                            action: "tap",
                            target: {
                                target: 0,
                            },
                        },
                        {
                            op: "if",
                            predicate: {
                                left: {
                                    additionalCostPaid: "collect-evidence",
                                },
                                op: "ge",
                                right: 1,
                            },
                            then: [
                                {
                                    op: "counters",
                                    action: "add",
                                    counter: "stun",
                                    target: {
                                        target: 0,
                                    },
                                    count: 1,
                                },
                            ],
                        },
                    ],
                },
            ],
            kickers: [
                {
                    id: "collect-evidence",
                    description: "Collect evidence 6",
                    keyword: "collect-evidence",
                    collectEvidence: 6,
                },
            ],
        },
    },
    // CR 702.33d — "If this spell was kicked, <effect>" gates the effect on
    // the spell's kicker tally. Exhibits the "reads the spell's kicker count"
    // form: the canned smoke scenario casts unkicked, so this fixture is the
    // evidence that the gate the grammar emits is the one the hand-written
    // catalogue writes (Dismantling Blow also round-trips, Guard C).
    {
        rule: "kicker",
        card: {
            oracleId: "300cba5a-adbb-4852-be06-ac00d9d6fd37",
            name: "Dismantling Blow",
            manaCost: "{2}{W}",
            typeLine: "Instant",
            oracleText:
                "Kicker {2}{U} (You may pay an additional {2}{U} as you cast this spell.)\nDestroy target artifact or enchantment. If this spell was kicked, draw two cards.",
            layout: "normal",
        },
        expected: {
            name: "Dismantling Blow",
            types: ["Instant"],
            manaCost: { X: 2, W: 1 },
            oracleText:
                "Kicker {2}{U} (You may pay an additional {2}{U} as you cast this spell.)\nDestroy target artifact or enchantment. If this spell was kicked, draw two cards.",
            kickers: [
                {
                    id: "kicker",
                    description: "Kicker {2}{U}",
                    mana: { X: 2, U: 1 },
                },
            ],
            effects: [
                { op: "destroy", target: { target: 0 } },
                {
                    op: "if",
                    predicate: {
                        left: { kickerCount: true },
                        op: "ge",
                        right: 1,
                    },
                    then: [{ op: "draw", player: "controller", count: 2 }],
                },
            ],
            targetRequirement: {
                type: ["Artifact", "Enchantment"],
                count: 1,
            },
        },
    },
    // CR 701.21a — "Target player sacrifices a creature of their choice": the
    // sacrificing player picks (`choice` kind `sacrifice-permanents`, raised
    // for the announced player, never the caster), then a `sacrifice` Op
    // consumes the picks binding. Exhibits the "sacrifice consumes a choice
    // binding" form the canned smoke scenario cannot answer, so this fixture
    // is the evidence the pair is emitted as the hand-written edicts write it
    // (Liliana of the Veil's -2, sets/isd/black.cards.ts).
    {
        rule: "effect clause",
        card: {
            oracleId: "058917c1-21ab-488a-9f9c-591c55f3c596",
            name: "Diabolic Edict",
            manaCost: "{1}{B}",
            typeLine: "Instant",
            oracleText: "Target player sacrifices a creature of their choice.",
            layout: "normal",
        },
        expected: {
            name: "Diabolic Edict",
            types: ["Instant"],
            manaCost: { X: 1, B: 1 },
            oracleText: "Target player sacrifices a creature of their choice.",
            effects: [
                {
                    op: "choice",
                    kind: "sacrifice-permanents",
                    player: { target: 0 },
                    zone: "battlefield",
                    filter: { type: "Creature" },
                    count: 1,
                    prompt: "Sacrifice a creature.",
                    bind: "$sacrifice1",
                },
                { op: "sacrifice", permanents: { ref: "$sacrifice1" } },
            ],
            targetRequirement: { type: "player", count: 1 },
        },
    },
    // CR 701.9b — "Draw three cards, then discard two cards": the CONTROLLER
    // picks (`choice` kind `choose-hand-card`), then a `discard` Op consumes
    // the picks binding. Exhibits the controller-side "discard consumes a
    // choice binding" form the canned smoke scenario cannot answer (it answers
    // only a `discard-hand` pick), so this fixture is the evidence the
    // controller-side pair is emitted as `choose-hand-card` + `discard` ref,
    // with the kicked branch reusing the "target player discards" shape.
    {
        rule: "effect clause",
        card: {
            oracleId: "f8d227b6-1627-4ea1-b815-887094497abf",
            name: "Probe",
            manaCost: "{2}{U}",
            typeLine: "Sorcery",
            oracleText:
                "Kicker {1}{B} (You may pay an additional {1}{B} as you cast this spell.)\nDraw three cards, then discard two cards. If this spell was kicked, target player discards two cards.",
            layout: "normal",
        },
        expected: {
            name: "Probe",
            types: ["Sorcery"],
            manaCost: { X: 2, U: 1 },
            oracleText:
                "Kicker {1}{B} (You may pay an additional {1}{B} as you cast this spell.)\nDraw three cards, then discard two cards. If this spell was kicked, target player discards two cards.",
            kickers: [
                {
                    id: "kicker",
                    description: "Kicker {1}{B}",
                    mana: { X: 1, B: 1 },
                },
            ],
            effects: [
                { op: "draw", player: "controller", count: 3 },
                {
                    op: "choice",
                    kind: "choose-hand-card",
                    player: "controller",
                    zone: "hand",
                    count: 2,
                    prompt: "Discard two cards.",
                    bind: "$discard1",
                },
                {
                    op: "discard",
                    player: "controller",
                    cards: { ref: "$discard1" },
                },
                {
                    op: "if",
                    predicate: {
                        left: { kickerCount: true },
                        op: "ge",
                        right: 1,
                    },
                    then: [
                        {
                            op: "choice",
                            kind: "discard-hand",
                            player: { target: 0 },
                            zone: "hand",
                            count: 2,
                            prompt: "Discard two cards.",
                            bind: "$discard2",
                        },
                        {
                            op: "discard",
                            player: { target: 0 },
                            cards: { ref: "$discard2" },
                        },
                    ],
                },
            ],
            additionalTargetRequirements: [
                {
                    type: "player",
                    count: 1,
                    announcedOnlyIfKicked: true,
                },
            ],
        },
    },
    // CR 701.21a + CR 101.4 — "Each player sacrifices a creature of their
    // choice": every player picks in APNAP order inside a simultaneous
    // `forEach`, then the picks are sacrificed together. Exhibits the two
    // forms the smoke scenario cannot build — a `forEach` over the runtime
    // player set and a `choice` acting on its `$each` — so this fixture is the
    // evidence both are emitted as the hand-written Innocent Blood
    // (sets/ody/black.cards.ts) writes them, the card the round-trip also compares.
    {
        rule: "effect clause",
        card: {
            oracleId: "6791ec3c-c397-4087-8c8c-84d3797df415",
            name: "Innocent Blood",
            manaCost: "{B}",
            typeLine: "Sorcery",
            oracleText: "Each player sacrifices a creature of their choice.",
            layout: "normal",
        },
        expected: {
            name: "Innocent Blood",
            types: ["Sorcery"],
            manaCost: { B: 1 },
            oracleText: "Each player sacrifices a creature of their choice.",
            effects: [
                {
                    op: "forEach",
                    select: { set: "players" },
                    simultaneous: true,
                    effects: [
                        {
                            op: "choice",
                            kind: "sacrifice-permanents",
                            player: { ref: "$each" },
                            zone: "battlefield",
                            filter: { type: "Creature" },
                            count: 1,
                            prompt: "Sacrifice a creature.",
                            bind: "$sacrifice1",
                        },
                        { op: "sacrifice", permanents: { ref: "$sacrifice1" } },
                    ],
                },
            ],
        },
    },
    // CR 701.21a + CR 101.4 + CR 105.2b — "Each player sacrifices a
    // multicolored permanent of their choice.": the same simultaneous `forEach`
    // as Innocent Blood over a colour-COUNT filter (`colorCountAtLeast: 2`, not a
    // colour). The smoke form names the filter, so it is its own form.
    {
        rule: "effect clause",
        card: {
            oracleId: "bc9acc14-24e0-4c03-a09a-2afee351f2cc",
            name: "Renounce the Guilds",
            manaCost: "{1}{W}",
            typeLine: "Instant",
            oracleText:
                "Each player sacrifices a multicolored permanent of their choice.",
            layout: "normal",
        },
        expected: {
            name: "Renounce the Guilds",
            types: ["Instant"],
            manaCost: {
                X: 1,
                W: 1,
            },
            oracleText:
                "Each player sacrifices a multicolored permanent of their choice.",
            effects: [
                {
                    op: "forEach",
                    select: {
                        set: "players",
                    },
                    simultaneous: true,
                    effects: [
                        {
                            op: "choice",
                            kind: "sacrifice-permanents",
                            player: {
                                ref: "$each",
                            },
                            zone: "battlefield",
                            filter: {
                                type: [
                                    "Artifact",
                                    "Battle",
                                    "Creature",
                                    "Enchantment",
                                    "Land",
                                    "Planeswalker",
                                ],
                                colorCountAtLeast: 2,
                            },
                            count: 1,
                            prompt: "Sacrifice a multicolored permanent.",
                            bind: "$sacrifice1",
                        },
                        {
                            op: "sacrifice",
                            permanents: {
                                ref: "$sacrifice1",
                            },
                        },
                    ],
                },
            ],
        },
    },
    // CR 701.21a + CR 101.4 — "Each player sacrifices a land of their choice.": the same simultaneous
    // `forEach` as Innocent Blood over the land filter. The smoke form names the
    // filter, so each filter is its own form and needs its own evidence.
    {
        rule: "effect clause",
        card: {
            oracleId: "0fa0f562-e66f-4630-890a-9a4ae24fd6c0",
            name: "Tremble",
            manaCost: "{1}{R}",
            typeLine: "Sorcery",
            oracleText: "Each player sacrifices a land of their choice.",
            layout: "normal",
        },
        expected: {
            name: "Tremble",
            types: ["Sorcery"],
            manaCost: {
                X: 1,
                R: 1,
            },
            oracleText: "Each player sacrifices a land of their choice.",
            effects: [
                {
                    op: "forEach",
                    select: {
                        set: "players",
                    },
                    simultaneous: true,
                    effects: [
                        {
                            op: "choice",
                            kind: "sacrifice-permanents",
                            player: {
                                ref: "$each",
                            },
                            zone: "battlefield",
                            filter: {
                                type: "Land",
                            },
                            count: 1,
                            prompt: "Sacrifice a land.",
                            bind: "$sacrifice1",
                        },
                        {
                            op: "sacrifice",
                            permanents: {
                                ref: "$sacrifice1",
                            },
                        },
                    ],
                },
            ],
        },
    },
    // CR 701.21a + CR 101.4 — "Each player sacrifices an enchantment of their choice.": the same simultaneous
    // `forEach` as Innocent Blood over the enchantment filter. The smoke form names the
    // filter, so each filter is its own form and needs its own evidence.
    {
        rule: "effect clause",
        card: {
            oracleId: "853cac98-34dc-471f-af87-1a94b0022b67",
            name: "Simplify",
            manaCost: "{G}",
            typeLine: "Sorcery",
            oracleText:
                "Each player sacrifices an enchantment of their choice.",
            layout: "normal",
        },
        expected: {
            name: "Simplify",
            types: ["Sorcery"],
            manaCost: {
                G: 1,
            },
            oracleText:
                "Each player sacrifices an enchantment of their choice.",
            effects: [
                {
                    op: "forEach",
                    select: {
                        set: "players",
                    },
                    simultaneous: true,
                    effects: [
                        {
                            op: "choice",
                            kind: "sacrifice-permanents",
                            player: {
                                ref: "$each",
                            },
                            zone: "battlefield",
                            filter: {
                                type: "Enchantment",
                            },
                            count: 1,
                            prompt: "Sacrifice an enchantment.",
                            bind: "$sacrifice1",
                        },
                        {
                            op: "sacrifice",
                            permanents: {
                                ref: "$sacrifice1",
                            },
                        },
                    ],
                },
            ],
        },
    },
    // CR 701.21a + CR 101.4 — "Each player sacrifices a permanent of their choice.": the same simultaneous
    // `forEach` as Innocent Blood over the whole-permanent list. The smoke form names the
    // filter, so each filter is its own form and needs its own evidence.
    {
        rule: "effect clause",
        card: {
            oracleId: "eb107601-f4ff-4504-9e3f-3de63b0d9e6b",
            name: "Crack the Earth",
            manaCost: "{R}",
            typeLine: "Sorcery — Arcane",
            oracleText: "Each player sacrifices a permanent of their choice.",
            layout: "normal",
        },
        expected: {
            name: "Crack the Earth",
            types: ["Sorcery"],
            subtypes: ["Arcane"],
            manaCost: {
                R: 1,
            },
            oracleText: "Each player sacrifices a permanent of their choice.",
            effects: [
                {
                    op: "forEach",
                    select: {
                        set: "players",
                    },
                    simultaneous: true,
                    effects: [
                        {
                            op: "choice",
                            kind: "sacrifice-permanents",
                            player: {
                                ref: "$each",
                            },
                            zone: "battlefield",
                            filter: {
                                type: [
                                    "Artifact",
                                    "Battle",
                                    "Creature",
                                    "Enchantment",
                                    "Land",
                                    "Planeswalker",
                                ],
                            },
                            count: 1,
                            prompt: "Sacrifice a permanent.",
                            bind: "$sacrifice1",
                        },
                        {
                            op: "sacrifice",
                            permanents: {
                                ref: "$sacrifice1",
                            },
                        },
                    ],
                },
            ],
        },
    },
    // CR 701.21a + CR 101.4 — "When this creature enters, each player sacrifices a creature or planeswalker of their choice.": the same simultaneous
    // `forEach` as Innocent Blood over the creature-or-planeswalker union, at an enters head. The smoke form names the
    // filter, so each filter is its own form and needs its own evidence.
    {
        rule: "effect clause",
        card: {
            oracleId: "d5a33091-a348-4b13-8dbd-79ab0ad99afe",
            name: "Demon's Disciple",
            manaCost: "{2}{B}",
            typeLine: "Creature — Human Cleric",
            oracleText:
                "When this creature enters, each player sacrifices a creature or planeswalker of their choice.",
            layout: "normal",
            power: "3",
            toughness: "1",
        },
        expected: {
            name: "Demon's Disciple",
            types: ["Creature"],
            subtypes: ["Human", "Cleric"],
            manaCost: {
                X: 2,
                B: 1,
            },
            power: 3,
            toughness: 1,
            oracleText:
                "When this creature enters, each player sacrifices a creature or planeswalker of their choice.",
            compiledTriggeredAbilities: [
                {
                    id: "demon-s-disciple-trigger",
                    oracleText:
                        "When this creature enters, each player sacrifices a creature or planeswalker of their choice.",
                    head: {
                        kind: "entered",
                        scope: "self",
                    },
                    effects: [
                        {
                            op: "forEach",
                            select: {
                                set: "players",
                            },
                            simultaneous: true,
                            effects: [
                                {
                                    op: "choice",
                                    kind: "sacrifice-permanents",
                                    player: {
                                        ref: "$each",
                                    },
                                    zone: "battlefield",
                                    filter: {
                                        type: ["Creature", "Planeswalker"],
                                    },
                                    count: 1,
                                    prompt: "Sacrifice a creature or planeswalker.",
                                    bind: "$sacrifice1",
                                },
                                {
                                    op: "sacrifice",
                                    permanents: {
                                        ref: "$sacrifice1",
                                    },
                                },
                            ],
                        },
                    ],
                },
            ],
        },
    },
    // CR 111.1 + CR 608.2h — "Create X <token>s, where X is that creature's
    // mana value": X is read off the snapshot the previous sentence's Op
    // binds before the object leaves the battlefield. Exhibits two forms the
    // canned smoke scenario cannot build — a `moveZone` to hand that binds
    // its object, and a `createToken` whose count is a ref — so this fixture
    // is the evidence both are emitted as the hand-written Artifact Mutation
    // (sets/inv/multicolor.cards.ts) writes them (issue #4125).
    {
        rule: "create token",
        card: {
            oracleId: "6697fe5b-90ac-4321-aa2f-cdc6ec283cb4",
            name: "Aether Mutation",
            manaCost: "{3}{G}{U}",
            typeLine: "Sorcery",
            oracleText:
                "Return target creature to its owner's hand. Create X 1/1 green Saproling creature tokens, where X is that creature's mana value.",
            layout: "normal",
        },
        expected: {
            name: "Aether Mutation",
            types: ["Sorcery"],
            manaCost: { X: 3, U: 1, G: 1 },
            oracleText:
                "Return target creature to its owner's hand. Create X 1/1 green Saproling creature tokens, where X is that creature's mana value.",
            effects: [
                {
                    op: "moveZone",
                    target: { target: 0 },
                    to: "hand",
                    bind: "$that1",
                },
                {
                    op: "createToken",
                    token: {
                        name: "Saproling",
                        types: ["Creature"],
                        subtypes: ["Saproling"],
                        power: 1,
                        toughness: 1,
                        colors: ["G"],
                    },
                    controller: "controller",
                    count: { ref: "$that1.manaValue" },
                },
            ],
            targetRequirement: { type: "Creature", count: 1 },
        },
    },
    // CR 700.4 + CR 111.1 — "Create a 2/2 green Bear creature token for each
    // nontoken creature put into your graveyard from the battlefield this
    // turn": the count is the controller's per-turn tally, a runtime amount the
    // canned smoke scenario cannot size (no death precedes the resolution).
    {
        rule: "create token",
        card: {
            oracleId: "ec79255f-4b4d-4a0a-89d8-c59ba640275b",
            name: "Caller of the Claw",
            manaCost: "{2}{G}",
            typeLine: "Creature — Elf",
            oracleText:
                "Flash\nWhen this creature enters, create a 2/2 green Bear creature token for each nontoken creature put into your graveyard from the battlefield this turn.",
            power: "2",
            toughness: "2",
            layout: "normal",
        },
        expected: {
            name: "Caller of the Claw",
            types: ["Creature"],
            subtypes: ["Elf"],
            manaCost: { X: 2, G: 1 },
            power: 2,
            toughness: 2,
            oracleText:
                "Flash\nWhen this creature enters, create a 2/2 green Bear creature token for each nontoken creature put into your graveyard from the battlefield this turn.",
            staticAbilities: ["flash"],
            compiledTriggeredAbilities: [
                {
                    id: "caller-of-the-claw-trigger",
                    oracleText:
                        "When this creature enters, create a 2/2 green Bear creature token for each nontoken creature put into your graveyard from the battlefield this turn.",
                    head: { kind: "entered", scope: "self" },
                    effects: [
                        {
                            op: "createToken",
                            token: {
                                name: "Bear",
                                types: ["Creature"],
                                subtypes: ["Bear"],
                                power: 2,
                                toughness: 2,
                                colors: ["G"],
                            },
                            controller: "controller",
                            count: {
                                nontokenCreaturesToGraveyardThisTurn: {
                                    of: "controller",
                                },
                            },
                        },
                    ],
                },
            ],
        },
    },
    // CR 111.10a + CR 107.3 — "Create X Treasure tokens" on an ability whose
    // cost announces {X}{X}: the predefined token (issue #9948) counted by
    // the announced X, a count the canned smoke scenario cannot size (it
    // announces no X). The token is the engine's shared Treasure spec.
    {
        rule: "create token",
        card: {
            oracleId: "3c43efd6-b1a8-452c-ae20-9a936c3340ab",
            name: "Treasure Vault",
            manaCost: "",
            typeLine: "Artifact Land",
            oracleText:
                "{T}: Add {C}.\n{X}{X}, {T}, Sacrifice this land: Create X Treasure tokens.",
            layout: "normal",
        },
        expected: {
            name: "Treasure Vault",
            types: ["Artifact", "Land"],
            oracleText:
                "{T}: Add {C}.\n{X}{X}, {T}, Sacrifice this land: Create X Treasure tokens.",
            activatedAbilities: [
                {
                    id: "treasure-vault-mana",
                    oracleText: "{T}: Add {C}.",
                    cost: { tap: true },
                    useStack: false,
                    manaProduced: { C: 1 },
                },
                {
                    id: "treasure-vault-ability-2",
                    oracleText:
                        "{X}{X}, {T}, Sacrifice this land: Create X Treasure tokens.",
                    cost: {
                        mana: { X: "X", xFactor: 2 },
                        tap: true,
                        sacrifice: true,
                    },
                    useStack: true,
                    effects: [
                        {
                            op: "createToken",
                            token: EFFECT_TREASURE_TOKEN,
                            controller: "controller",
                            count: { X: true },
                        },
                    ],
                },
            ],
        },
    },
    // CR 603.4 + CR 608.2c — Ceta Sanctuary: exhibits the loot (draw, choose-hand-card, discard) and the red/green colour counts (issue #4126).
    {
        rule: "instead if you control",
        card: {
            oracleId: "45c4e67c-e452-41c5-8baa-050819a1321f",
            name: "Ceta Sanctuary",
            manaCost: "{2}{U}",
            typeLine: "Enchantment",
            oracleText:
                "At the beginning of your upkeep, if you control a red or green permanent, draw a card, then discard a card. If you control a red permanent and a green permanent, instead draw two cards, then discard a card.",
            layout: "normal",
        },
        expected: {
            name: "Ceta Sanctuary",
            types: ["Enchantment"],
            manaCost: { X: 2, U: 1 },
            oracleText:
                "At the beginning of your upkeep, if you control a red or green permanent, draw a card, then discard a card. If you control a red permanent and a green permanent, instead draw two cards, then discard a card.",
            compiledTriggeredAbilities: [
                {
                    id: "ceta-sanctuary-trigger",
                    oracleText:
                        "At the beginning of your upkeep, if you control a red or green permanent, draw a card, then discard a card. If you control a red permanent and a green permanent, instead draw two cards, then discard a card.",
                    head: { kind: "phase", phase: "UPKEEP", scope: "your" },
                    condition: {
                        kind: "controls",
                        filter: {
                            types: [
                                "Artifact",
                                "Battle",
                                "Creature",
                                "Enchantment",
                                "Land",
                                "Planeswalker",
                            ],
                            colors: ["R", "G"],
                        },
                        atLeast: 1,
                    },
                    effects: [
                        {
                            op: "if",
                            predicate: {
                                left: {
                                    count: {
                                        zone: "battlefield",
                                        controller: "controller",
                                        filter: {
                                            type: [
                                                "Artifact",
                                                "Battle",
                                                "Creature",
                                                "Enchantment",
                                                "Land",
                                                "Planeswalker",
                                            ],
                                            color: ["R"],
                                        },
                                    },
                                },
                                op: "ge",
                                right: 1,
                            },
                            then: [
                                {
                                    op: "if",
                                    predicate: {
                                        left: {
                                            count: {
                                                zone: "battlefield",
                                                controller: "controller",
                                                filter: {
                                                    type: [
                                                        "Artifact",
                                                        "Battle",
                                                        "Creature",
                                                        "Enchantment",
                                                        "Land",
                                                        "Planeswalker",
                                                    ],
                                                    color: ["G"],
                                                },
                                            },
                                        },
                                        op: "ge",
                                        right: 1,
                                    },
                                    then: [
                                        {
                                            op: "draw",
                                            player: "controller",
                                            count: 2,
                                        },
                                        {
                                            op: "choice",
                                            kind: "choose-hand-card",
                                            player: "controller",
                                            zone: "hand",
                                            count: 1,
                                            prompt: "Discard a card.",
                                            bind: "$discard2",
                                        },
                                        {
                                            op: "discard",
                                            player: "controller",
                                            cards: { ref: "$discard2" },
                                        },
                                    ],
                                    else: [
                                        {
                                            op: "draw",
                                            player: "controller",
                                            count: 1,
                                        },
                                        {
                                            op: "choice",
                                            kind: "choose-hand-card",
                                            player: "controller",
                                            zone: "hand",
                                            count: 1,
                                            prompt: "Discard a card.",
                                            bind: "$discard1",
                                        },
                                        {
                                            op: "discard",
                                            player: "controller",
                                            cards: { ref: "$discard1" },
                                        },
                                    ],
                                },
                            ],
                            else: [
                                { op: "draw", player: "controller", count: 1 },
                                {
                                    op: "choice",
                                    kind: "choose-hand-card",
                                    player: "controller",
                                    zone: "hand",
                                    count: 1,
                                    prompt: "Discard a card.",
                                    bind: "$discard1",
                                },
                                {
                                    op: "discard",
                                    player: "controller",
                                    cards: { ref: "$discard1" },
                                },
                            ],
                        },
                    ],
                },
            ],
        },
    },
    // CR 603.4 + CR 608.2c — Necra Sanctuary: exhibits the green/white colour counts and a player-target replacement (issue #4126).
    {
        rule: "instead if you control",
        card: {
            oracleId: "2586a59d-8501-4c22-9d69-f4bf91de7024",
            name: "Necra Sanctuary",
            manaCost: "{2}{B}",
            typeLine: "Enchantment",
            oracleText:
                "At the beginning of your upkeep, if you control a green or white permanent, target player loses 1 life. If you control a green permanent and a white permanent, that player loses 3 life instead.",
            layout: "normal",
        },
        expected: {
            name: "Necra Sanctuary",
            types: ["Enchantment"],
            manaCost: { X: 2, B: 1 },
            oracleText:
                "At the beginning of your upkeep, if you control a green or white permanent, target player loses 1 life. If you control a green permanent and a white permanent, that player loses 3 life instead.",
            compiledTriggeredAbilities: [
                {
                    id: "necra-sanctuary-trigger",
                    oracleText:
                        "At the beginning of your upkeep, if you control a green or white permanent, target player loses 1 life. If you control a green permanent and a white permanent, that player loses 3 life instead.",
                    head: { kind: "phase", phase: "UPKEEP", scope: "your" },
                    condition: {
                        kind: "controls",
                        filter: {
                            types: [
                                "Artifact",
                                "Battle",
                                "Creature",
                                "Enchantment",
                                "Land",
                                "Planeswalker",
                            ],
                            colors: ["G", "W"],
                        },
                        atLeast: 1,
                    },
                    targetRequirement: { type: "player", count: 1 },
                    effects: [
                        {
                            op: "if",
                            predicate: {
                                left: {
                                    count: {
                                        zone: "battlefield",
                                        controller: "controller",
                                        filter: {
                                            type: [
                                                "Artifact",
                                                "Battle",
                                                "Creature",
                                                "Enchantment",
                                                "Land",
                                                "Planeswalker",
                                            ],
                                            color: ["G"],
                                        },
                                    },
                                },
                                op: "ge",
                                right: 1,
                            },
                            then: [
                                {
                                    op: "if",
                                    predicate: {
                                        left: {
                                            count: {
                                                zone: "battlefield",
                                                controller: "controller",
                                                filter: {
                                                    type: [
                                                        "Artifact",
                                                        "Battle",
                                                        "Creature",
                                                        "Enchantment",
                                                        "Land",
                                                        "Planeswalker",
                                                    ],
                                                    color: ["W"],
                                                },
                                            },
                                        },
                                        op: "ge",
                                        right: 1,
                                    },
                                    then: [
                                        {
                                            op: "loseLife",
                                            player: { target: 0 },
                                            amount: 3,
                                        },
                                    ],
                                    else: [
                                        {
                                            op: "loseLife",
                                            player: { target: 0 },
                                            amount: 1,
                                        },
                                    ],
                                },
                            ],
                            else: [
                                {
                                    op: "loseLife",
                                    player: { target: 0 },
                                    amount: 1,
                                },
                            ],
                        },
                    ],
                },
            ],
        },
    },
    // CR 603.4 + CR 608.2c — Ana Sanctuary: exhibits the blue/black colour counts and a creature-target replacement (issue #4126).
    {
        rule: "instead if you control",
        card: {
            oracleId: "51f17fe1-1cf7-4362-b9a2-8ec225d41b03",
            name: "Ana Sanctuary",
            manaCost: "{2}{G}",
            typeLine: "Enchantment",
            oracleText:
                "At the beginning of your upkeep, if you control a blue or black permanent, target creature gets +1/+1 until end of turn. If you control a blue permanent and a black permanent, that creature gets +5/+5 until end of turn instead.",
            layout: "normal",
        },
        expected: {
            name: "Ana Sanctuary",
            types: ["Enchantment"],
            manaCost: { X: 2, G: 1 },
            oracleText:
                "At the beginning of your upkeep, if you control a blue or black permanent, target creature gets +1/+1 until end of turn. If you control a blue permanent and a black permanent, that creature gets +5/+5 until end of turn instead.",
            compiledTriggeredAbilities: [
                {
                    id: "ana-sanctuary-trigger",
                    oracleText:
                        "At the beginning of your upkeep, if you control a blue or black permanent, target creature gets +1/+1 until end of turn. If you control a blue permanent and a black permanent, that creature gets +5/+5 until end of turn instead.",
                    head: { kind: "phase", phase: "UPKEEP", scope: "your" },
                    condition: {
                        kind: "controls",
                        filter: {
                            types: [
                                "Artifact",
                                "Battle",
                                "Creature",
                                "Enchantment",
                                "Land",
                                "Planeswalker",
                            ],
                            colors: ["U", "B"],
                        },
                        atLeast: 1,
                    },
                    targetRequirement: { type: "Creature", count: 1 },
                    effects: [
                        {
                            op: "if",
                            predicate: {
                                left: {
                                    count: {
                                        zone: "battlefield",
                                        controller: "controller",
                                        filter: {
                                            type: [
                                                "Artifact",
                                                "Battle",
                                                "Creature",
                                                "Enchantment",
                                                "Land",
                                                "Planeswalker",
                                            ],
                                            color: ["U"],
                                        },
                                    },
                                },
                                op: "ge",
                                right: 1,
                            },
                            then: [
                                {
                                    op: "if",
                                    predicate: {
                                        left: {
                                            count: {
                                                zone: "battlefield",
                                                controller: "controller",
                                                filter: {
                                                    type: [
                                                        "Artifact",
                                                        "Battle",
                                                        "Creature",
                                                        "Enchantment",
                                                        "Land",
                                                        "Planeswalker",
                                                    ],
                                                    color: ["B"],
                                                },
                                            },
                                        },
                                        op: "ge",
                                        right: 1,
                                    },
                                    then: [
                                        {
                                            op: "pump",
                                            target: { target: 0 },
                                            power: 5,
                                            toughness: 5,
                                            duration: { phase: "end-of-turn" },
                                        },
                                    ],
                                    else: [
                                        {
                                            op: "pump",
                                            target: { target: 0 },
                                            power: 1,
                                            toughness: 1,
                                            duration: { phase: "end-of-turn" },
                                        },
                                    ],
                                },
                            ],
                            else: [
                                {
                                    op: "pump",
                                    target: { target: 0 },
                                    power: 1,
                                    toughness: 1,
                                    duration: { phase: "end-of-turn" },
                                },
                            ],
                        },
                    ],
                },
            ],
        },
    },
    // CR 603.4 + CR 608.2c — Dega Sanctuary: exhibits the black/red colour counts behind an untargeted replacement (issue #4126).
    {
        rule: "instead if you control",
        card: {
            oracleId: "75c626fb-9dfc-4a94-b59f-f0e45c7b2f56",
            name: "Dega Sanctuary",
            manaCost: "{2}{W}",
            typeLine: "Enchantment",
            oracleText:
                "At the beginning of your upkeep, if you control a black or red permanent, you gain 2 life. If you control a black permanent and a red permanent, you gain 4 life instead.",
            layout: "normal",
        },
        expected: {
            name: "Dega Sanctuary",
            types: ["Enchantment"],
            manaCost: { X: 2, W: 1 },
            oracleText:
                "At the beginning of your upkeep, if you control a black or red permanent, you gain 2 life. If you control a black permanent and a red permanent, you gain 4 life instead.",
            compiledTriggeredAbilities: [
                {
                    id: "dega-sanctuary-trigger",
                    oracleText:
                        "At the beginning of your upkeep, if you control a black or red permanent, you gain 2 life. If you control a black permanent and a red permanent, you gain 4 life instead.",
                    head: { kind: "phase", phase: "UPKEEP", scope: "your" },
                    condition: {
                        kind: "controls",
                        filter: {
                            types: [
                                "Artifact",
                                "Battle",
                                "Creature",
                                "Enchantment",
                                "Land",
                                "Planeswalker",
                            ],
                            colors: ["B", "R"],
                        },
                        atLeast: 1,
                    },
                    effects: [
                        {
                            op: "if",
                            predicate: {
                                left: {
                                    count: {
                                        zone: "battlefield",
                                        controller: "controller",
                                        filter: {
                                            type: [
                                                "Artifact",
                                                "Battle",
                                                "Creature",
                                                "Enchantment",
                                                "Land",
                                                "Planeswalker",
                                            ],
                                            color: ["B"],
                                        },
                                    },
                                },
                                op: "ge",
                                right: 1,
                            },
                            then: [
                                {
                                    op: "if",
                                    predicate: {
                                        left: {
                                            count: {
                                                zone: "battlefield",
                                                controller: "controller",
                                                filter: {
                                                    type: [
                                                        "Artifact",
                                                        "Battle",
                                                        "Creature",
                                                        "Enchantment",
                                                        "Land",
                                                        "Planeswalker",
                                                    ],
                                                    color: ["R"],
                                                },
                                            },
                                        },
                                        op: "ge",
                                        right: 1,
                                    },
                                    then: [
                                        {
                                            op: "gainLife",
                                            player: "controller",
                                            amount: 4,
                                        },
                                    ],
                                    else: [
                                        {
                                            op: "gainLife",
                                            player: "controller",
                                            amount: 2,
                                        },
                                    ],
                                },
                            ],
                            else: [
                                {
                                    op: "gainLife",
                                    player: "controller",
                                    amount: 2,
                                },
                            ],
                        },
                    ],
                },
            ],
        },
    },
    // CR 700.4 + CR 400.7e — "When enchanted creature dies, return that card
    // to its owner's hand": the aura's host dying (`died` scope `host`) and the
    // `$event.card` graveyard-card ref naming the card it became. Exhibits the
    // `moveZone` of a card in a graveyard, which the canned smoke scenario
    // cannot stage (issue #4127).
    {
        rule: "trigger head",
        card: {
            oracleId: "095f8dac-15b8-4c28-ae33-6dc71152bcc7",
            name: "Squee's Embrace",
            manaCost: "{R}{W}",
            typeLine: "Enchantment \u2014 Aura",
            oracleText:
                "Enchant creature\nEnchanted creature gets +2/+2.\nWhen enchanted creature dies, return that card to its owner's hand.",
            layout: "normal",
        },
        expected: {
            name: "Squee's Embrace",
            types: ["Enchantment"],
            subtypes: ["Aura"],
            manaCost: {
                W: 1,
                R: 1,
            },
            oracleText:
                "Enchant creature\nEnchanted creature gets +2/+2.\nWhen enchanted creature dies, return that card to its owner's hand.",
            compiledTriggeredAbilities: [
                {
                    id: "squee-s-embrace-trigger",
                    oracleText:
                        "When enchanted creature dies, return that card to its owner's hand.",
                    head: {
                        kind: "died",
                        scope: "host",
                    },
                    effects: [
                        {
                            op: "moveZone",
                            target: {
                                ref: "$event.card",
                            },
                            to: "hand",
                        },
                    ],
                },
            ],
            compiledStaticEffects: [
                {
                    kind: "pt-buff",
                    appliesTo: "host",
                    power: 2,
                    toughness: 2,
                },
            ],
            targetRequirement: {
                type: "Creature",
                count: 1,
            },
        },
    },
    // CR 603.2b + CR 305.6 — "At the beginning of each player's upkeep, if
    // there are four or more basic land types among lands that player
    // controls, …deals 3 damage to that player": "that player" is
    // `PHASE_BEGIN.activePlayerId` in both the intervening-if and the body.
    // Exhibits damage to an `$event` player, a recipient the canned smoke
    // scenario cannot pick (issue #4127).
    {
        rule: "trigger head",
        card: {
            oracleId: "990d4798-3f59-462d-952c-777da5af1c41",
            name: "Mask of Intolerance",
            manaCost: "{2}",
            typeLine: "Artifact",
            oracleText:
                "At the beginning of each player's upkeep, if there are four or more basic land types among lands that player controls, this artifact deals 3 damage to that player.",
            layout: "normal",
        },
        expected: {
            name: "Mask of Intolerance",
            types: ["Artifact"],
            manaCost: {
                X: 2,
            },
            oracleText:
                "At the beginning of each player's upkeep, if there are four or more basic land types among lands that player controls, this artifact deals 3 damage to that player.",
            compiledTriggeredAbilities: [
                {
                    id: "mask-of-intolerance-trigger",
                    oracleText:
                        "At the beginning of each player's upkeep, if there are four or more basic land types among lands that player controls, this artifact deals 3 damage to that player.",
                    head: {
                        kind: "phase",
                        phase: "UPKEEP",
                        scope: "each",
                    },
                    condition: {
                        kind: "basic-land-types",
                        player: {
                            eventField: "activePlayerId",
                        },
                        atLeast: 4,
                    },
                    effects: [
                        {
                            op: "dealDamage",
                            amount: 3,
                            to: {
                                player: {
                                    ref: "$event.activePlayerId",
                                },
                            },
                        },
                    ],
                },
            ],
        },
    },
    // CR 603.2b — "At the beginning of each player's upkeep, that player
    // discards a card at random": exhibits `discardAtRandom` read off the
    // `$event` player the head names (issue #4127).
    {
        rule: "trigger head",
        card: {
            oracleId: "91e6fb47-59e4-4616-b8dd-3a7e30070074",
            name: "Bottomless Pit",
            manaCost: "{1}{B}{B}",
            typeLine: "Enchantment",
            oracleText:
                "At the beginning of each player's upkeep, that player discards a card at random.",
            layout: "normal",
        },
        expected: {
            name: "Bottomless Pit",
            types: ["Enchantment"],
            manaCost: {
                X: 1,
                B: 2,
            },
            oracleText:
                "At the beginning of each player's upkeep, that player discards a card at random.",
            compiledTriggeredAbilities: [
                {
                    id: "bottomless-pit-trigger",
                    oracleText:
                        "At the beginning of each player's upkeep, that player discards a card at random.",
                    head: {
                        kind: "phase",
                        phase: "UPKEEP",
                        scope: "each",
                    },
                    effects: [
                        {
                            op: "discardAtRandom",
                            player: {
                                ref: "$event.activePlayerId",
                            },
                            count: 1,
                        },
                    ],
                },
            ],
        },
    },
    // Kicker, CR 702.33e + CR 608.2c — "destroy all lands you control. If it was
    // kicked, destroy all lands instead.": the kicked sweep replaces the
    // base one, so both branches of one `if` carry a sweep and the base
    // rides `else`. Exhibits the kicker-count `if`/`else` form and the
    // unscoped Land sweep (issue #4128).
    {
        rule: "kicked instead",
        card: {
            oracleId: "87f82107-eaba-484a-800d-e61a0cc5e1f2",
            name: "Desolation Angel",
            manaCost: "{3}{B}{B}",
            typeLine: "Creature — Angel",
            oracleText:
                "Kicker {W}{W} (You may pay an additional {W}{W} as you cast this spell.)\nFlying\nWhen this creature enters, destroy all lands you control. If it was kicked, destroy all lands instead.",
            power: "5",
            toughness: "4",
            layout: "normal",
        },
        expected: {
            name: "Desolation Angel",
            types: ["Creature"],
            subtypes: ["Angel"],
            manaCost: { X: 3, B: 2 },
            power: 5,
            toughness: 4,
            oracleText:
                "Kicker {W}{W} (You may pay an additional {W}{W} as you cast this spell.)\nFlying\nWhen this creature enters, destroy all lands you control. If it was kicked, destroy all lands instead.",
            staticAbilities: ["flying"],
            compiledTriggeredAbilities: [
                {
                    id: "desolation-angel-trigger",
                    oracleText:
                        "When this creature enters, destroy all lands you control. If it was kicked, destroy all lands instead.",
                    head: { kind: "entered", scope: "self" },
                    effects: [
                        {
                            op: "if",
                            predicate: {
                                left: { kickerCount: true },
                                op: "ge",
                                right: 1,
                            },
                            then: [
                                {
                                    op: "forEach",
                                    select: {
                                        set: "permanents",
                                        zone: "battlefield",
                                        filter: { type: "Land" },
                                    },
                                    effects: [
                                        {
                                            op: "destroy",
                                            target: { ref: "$each" },
                                        },
                                    ],
                                },
                            ],
                            else: [
                                {
                                    op: "forEach",
                                    select: {
                                        set: "permanents",
                                        zone: "battlefield",
                                        controller: "controller",
                                        filter: { type: "Land" },
                                    },
                                    effects: [
                                        {
                                            op: "destroy",
                                            target: { ref: "$each" },
                                        },
                                    ],
                                },
                            ],
                        },
                    ],
                },
            ],
            kickers: [
                { id: "kicker", description: "Kicker {W}{W}", mana: { W: 2 } },
            ],
        },
    },
    // Kicker, CR 702.33e — "destroy all other creatures you control. If
    // it was kicked, destroy all other creatures instead." "Other" is the
    // source excluding itself (`excludeSource`), with and without the
    // controller scope (issue #4128).
    {
        rule: "kicked instead",
        card: {
            oracleId: "c23aaf6d-151e-481a-a345-ca00c14940d1",
            name: "Desolation Giant",
            manaCost: "{2}{R}{R}",
            typeLine: "Creature — Giant",
            oracleText:
                "Kicker {W}{W} (You may pay an additional {W}{W} as you cast this spell.)\nWhen this creature enters, destroy all other creatures you control. If it was kicked, destroy all other creatures instead.",
            power: "3",
            toughness: "3",
            layout: "normal",
        },
        expected: {
            name: "Desolation Giant",
            types: ["Creature"],
            subtypes: ["Giant"],
            manaCost: { X: 2, R: 2 },
            power: 3,
            toughness: 3,
            oracleText:
                "Kicker {W}{W} (You may pay an additional {W}{W} as you cast this spell.)\nWhen this creature enters, destroy all other creatures you control. If it was kicked, destroy all other creatures instead.",
            compiledTriggeredAbilities: [
                {
                    id: "desolation-giant-trigger",
                    oracleText:
                        "When this creature enters, destroy all other creatures you control. If it was kicked, destroy all other creatures instead.",
                    head: { kind: "entered", scope: "self" },
                    effects: [
                        {
                            op: "if",
                            predicate: {
                                left: { kickerCount: true },
                                op: "ge",
                                right: 1,
                            },
                            then: [
                                {
                                    op: "forEach",
                                    select: {
                                        set: "permanents",
                                        zone: "battlefield",
                                        filter: { type: "Creature" },
                                        excludeSource: true,
                                    },
                                    effects: [
                                        {
                                            op: "destroy",
                                            target: { ref: "$each" },
                                        },
                                    ],
                                },
                            ],
                            else: [
                                {
                                    op: "forEach",
                                    select: {
                                        set: "permanents",
                                        zone: "battlefield",
                                        controller: "controller",
                                        filter: { type: "Creature" },
                                        excludeSource: true,
                                    },
                                    effects: [
                                        {
                                            op: "destroy",
                                            target: { ref: "$each" },
                                        },
                                    ],
                                },
                            ],
                        },
                    ],
                },
            ],
            kickers: [
                { id: "kicker", description: "Kicker {W}{W}", mana: { W: 2 } },
            ],
        },
    },
    // CR 701.6a — "Counter target spell". Exhibits the form the canned smoke
    // scenario cannot build: `counter` acts on a SPELL ON THE STACK, and the
    // generator seeds only players and battlefield permanents. This fixture
    // is the evidence the grammar emits the counter the hand-written
    // Counterspell writes (sets/lea/blue.cards.ts — it round-trips, Guard C), for
    // every card whose counter has the same shape (issue #4129).
    {
        rule: "counter",
        card: {
            oracleId: "cc187110-1148-4090-bbb8-e205694a39f5",
            name: "Counterspell",
            manaCost: "{U}{U}",
            typeLine: "Instant",
            oracleText: "Counter target spell.",
            layout: "normal",
        },
        expected: {
            name: "Counterspell",
            types: ["Instant"],
            manaCost: { U: 2 },
            oracleText: "Counter target spell.",
            effects: [{ op: "counter", target: { target: 0 } }],
            targetRequirement: { type: "spell", count: 1 },
        },
    },
    // CR 118.12a + CR 207.2c — the punisher counter under an ability word:
    // "Domain — Counter target spell unless its controller pays {1} for each
    // basic land type among lands you control". Exhibits a SECOND
    // card-dependent form beside the counter's own — a `mayPay` whose generic
    // price is a Domain tally, which the canned generator cannot size because
    // it seeds no basic lands — so this fixture is the evidence that the
    // may-pay/if-not pair CR 118.12a defines is the one the grammar emits
    // (issue #4129).
    {
        rule: "counter",
        card: {
            oracleId: "4543a99d-eefa-470d-976d-11250524ae28",
            name: "Evasive Action",
            manaCost: "{1}{U}",
            typeLine: "Instant",
            oracleText:
                "Domain — Counter target spell unless its controller pays {1} for each basic land type among lands you control.",
            layout: "normal",
        },
        expected: {
            name: "Evasive Action",
            types: ["Instant"],
            manaCost: { X: 1, U: 1 },
            oracleText:
                "Domain — Counter target spell unless its controller pays {1} for each basic land type among lands you control.",
            effects: [
                {
                    op: "mayPay",
                    player: { controllerOf: { target: 0 } },
                    cost: {
                        genericEqualTo: { domain: { of: "controller" } },
                    },
                    prompt: "Pay {1} for each basic land type among lands Evasive Action's controller controls to prevent your spell from being countered?",
                    bind: "$may1",
                },
                {
                    op: "if",
                    predicate: { not: { binding: "$may1" } },
                    then: [{ op: "counter", target: { target: 0 } }],
                },
            ],
            targetRequirement: { type: "spell", count: 1 },
        },
    },
    // CR 118.12a + CR 107.3a — the punisher counter priced at the spell's own
    // announced X: "Counter target spell unless its controller pays {X}".
    // Exhibits a `mayPay` whose generic price is the source's `{ X: true }`,
    // which the canned generator cannot size, so this fixture is the evidence
    // that the may-pay/if-not pair prices the X the counter announced.
    {
        rule: "counter",
        card: {
            oracleId: "56aec5bd-a8e8-403f-b339-0fc817426428",
            name: "Clash of Wills",
            manaCost: "{X}{U}",
            typeLine: "Instant",
            oracleText: "Counter target spell unless its controller pays {X}.",
            layout: "normal",
        },
        expected: {
            name: "Clash of Wills",
            types: ["Instant"],
            manaCost: { X: "X", U: 1 },
            oracleText: "Counter target spell unless its controller pays {X}.",
            effects: [
                {
                    op: "mayPay",
                    player: { controllerOf: { target: 0 } },
                    cost: { genericEqualTo: { X: true } },
                    prompt: "Pay {X} to prevent your spell from being countered?",
                    bind: "$may1",
                },
                {
                    op: "if",
                    predicate: { not: { binding: "$may1" } },
                    then: [{ op: "counter", target: { target: 0 } }],
                },
            ],
            targetRequirement: { type: "spell", count: 1 },
        },
    },
    // CR 205.3m + CR 205.1a (issue #4316) — "Choose a creature type other than
    // Wall. Target creature becomes that type until end of turn." The `exclude`
    // leg and the chosen-type write-back are one form: the `setSubtype` Op
    // reads a `{ ref }` bound by the sentence before it, a runtime binding the
    // canned smoke scenario cannot supply. Exhibits `setSubtype` with
    // `family: "creature"` over a ref list.
    {
        rule: "effect clause",
        card: {
            oracleId: "0be10525-09dc-4970-b495-2db7d4d3c3e7",
            name: "Unnatural Selection",
            manaCost: "{1}{U}",
            typeLine: "Enchantment",
            oracleText:
                "{1}: Choose a creature type other than Wall. Target creature becomes that type until end of turn.",
            layout: "normal",
        },
        expected: {
            name: "Unnatural Selection",
            types: ["Enchantment"],
            manaCost: { X: 1, U: 1 },
            oracleText:
                "{1}: Choose a creature type other than Wall. Target creature becomes that type until end of turn.",
            activatedAbilities: [
                {
                    id: "unnatural-selection-ability",
                    oracleText:
                        "{1}: Choose a creature type other than Wall. Target creature becomes that type until end of turn.",
                    cost: { mana: { X: 1 } },
                    useStack: true,
                    effects: [
                        {
                            op: "chooseCreatureType",
                            player: "controller",
                            prompt: "Choose a creature type other than Wall.",
                            bind: "$chosenType",
                            exclude: ["Wall"],
                        },
                        {
                            op: "setSubtype",
                            target: { target: 0 },
                            subtypes: { ref: "$chosenType" },
                            family: "creature",
                            duration: { phase: "end-of-turn" },
                        },
                    ],
                    targetRequirement: { type: "Creature", count: 1 },
                },
            ],
        },
    },
    // CR 205.3i / 305.6 + CR 305.7 (issue #5173) — "Choose a land type and a
    // basic land type. Each land of the first chosen type becomes the second
    // chosen type until end of turn." Two `chooseLandType` picks read back by
    // a `forEach` over the lands of the first and a `setSubtype` with
    // `family: "land"` writing the second: runtime bindings the canned smoke
    // scenario cannot supply. The mill and phase-out modes ride along
    // unchanged.
    {
        rule: "effect clause",
        card: {
            oracleId: "c56d2c5b-c3e3-4236-bc38-286e250aa4f7",
            name: "Vision Charm",
            manaCost: "{U}",
            typeLine: "Instant",
            oracleText:
                "Choose one —\n• Target player mills four cards.\n• Choose a land type and a basic land type. Each land of the first chosen type becomes the second chosen type until end of turn.\n• Target artifact phases out.",
            layout: "normal",
        },
        expected: {
            name: "Vision Charm",
            types: ["Instant"],
            manaCost: { U: 1 },
            oracleText:
                "Choose one —\n• Target player mills four cards.\n• Choose a land type and a basic land type. Each land of the first chosen type becomes the second chosen type until end of turn.\n• Target artifact phases out.",
            modes: [
                {
                    id: "vision-charm-mode-1",
                    label: "Target player mills four cards",
                    oracleText: "Target player mills four cards.",
                    effects: [{ op: "mill", player: { target: 0 }, count: 4 }],
                    targetRequirement: { type: "player", count: 1 },
                },
                {
                    id: "vision-charm-mode-2",
                    label: "Choose a land type and a basic land type. Each land of the first chosen type becomes the second chosen type until end of turn",
                    oracleText:
                        "Choose a land type and a basic land type. Each land of the first chosen type becomes the second chosen type until end of turn.",
                    effects: [
                        {
                            op: "chooseLandType",
                            player: "controller",
                            prompt: "Choose a land type",
                            bind: "$firstChosenType",
                        },
                        {
                            op: "chooseLandType",
                            player: "controller",
                            prompt: "Choose a basic land type",
                            bind: "$secondChosenType",
                            basic: true,
                        },
                        {
                            op: "forEach",
                            select: {
                                set: "permanents",
                                zone: "battlefield",
                                filter: {
                                    type: "Land",
                                    subtype: { ref: "$firstChosenType" },
                                },
                            },
                            effects: [
                                {
                                    op: "setSubtype",
                                    target: { ref: "$each" },
                                    subtypes: { ref: "$secondChosenType" },
                                    family: "land",
                                    duration: { phase: "end-of-turn" },
                                },
                            ],
                        },
                    ],
                },
                {
                    id: "vision-charm-mode-3",
                    label: "Target artifact phases out",
                    oracleText: "Target artifact phases out.",
                    effects: [{ op: "phaseOut", target: { target: 0 } }],
                    targetRequirement: { type: "Artifact", count: 1 },
                },
            ],
        },
    },
    // CR 120.3 + CR 603.2 — "Whenever this creature deals damage to an
    // opponent, that player discards a card at random": "that player" is the
    // damaged player, `DAMAGE_DEALT.damagedPlayer`. Exhibits a discard by an
    // `$event` player, a recipient the canned smoke scenario cannot pick
    // (issue #4131).
    {
        rule: "trigger head",
        card: {
            oracleId: "759af941-f6a3-4726-91f2-9b1e4e55ea71",
            name: "Hypnotic Specter",
            manaCost: "{1}{B}{B}",
            typeLine: "Creature — Specter",
            oracleText:
                "Flying\nWhenever this creature deals damage to an opponent, that player discards a card at random.",
            power: "2",
            toughness: "2",
            layout: "normal",
        },
        expected: {
            name: "Hypnotic Specter",
            types: ["Creature"],
            subtypes: ["Specter"],
            manaCost: { X: 1, B: 2 },
            power: 2,
            toughness: 2,
            oracleText:
                "Flying\nWhenever this creature deals damage to an opponent, that player discards a card at random.",
            staticAbilities: ["flying"],
            compiledTriggeredAbilities: [
                {
                    id: "hypnotic-specter-trigger",
                    oracleText:
                        "Whenever this creature deals damage to an opponent, that player discards a card at random.",
                    head: {
                        kind: "damage-dealt",
                        source: "self",
                        recipient: "opponent",
                    },
                    effects: [
                        {
                            op: "discardAtRandom",
                            player: { ref: "$event.damagedPlayer" },
                            count: 1,
                        },
                    ],
                },
            ],
        },
    },
    // CR 119.7 + CR 611.2a — "Whenever this creature deals damage to a
    // player, that player can't gain life for the rest of the game": the
    // `restrictLifeGain` frame on the damaged player,
    // `DAMAGE_DEALT.damagedPlayer` — a recipient the canned smoke scenario
    // cannot pick (issue #3239).
    {
        rule: "verb frame",
        card: {
            oracleId: "7e4a1286-cac6-491f-a32d-64fb98d35de2",
            name: "Stigma Lasher",
            manaCost: "{R}{R}",
            typeLine: "Creature — Elemental Shaman",
            oracleText:
                "Wither (This deals damage to creatures in the form of -1/-1 counters.)\nWhenever this creature deals damage to a player, that player can't gain life for the rest of the game.",
            power: "2",
            toughness: "2",
            layout: "normal",
        },
        expected: {
            name: "Stigma Lasher",
            types: ["Creature"],
            subtypes: ["Elemental", "Shaman"],
            manaCost: { R: 2 },
            power: 2,
            toughness: 2,
            oracleText:
                "Wither (This deals damage to creatures in the form of -1/-1 counters.)\nWhenever this creature deals damage to a player, that player can't gain life for the rest of the game.",
            staticAbilities: ["wither"],
            compiledTriggeredAbilities: [
                {
                    id: "stigma-lasher-trigger",
                    oracleText:
                        "Whenever this creature deals damage to a player, that player can't gain life for the rest of the game.",
                    head: {
                        kind: "damage-dealt",
                        source: "self",
                        recipient: "player",
                    },
                    effects: [
                        {
                            op: "restrictLifeGain",
                            player: { ref: "$event.damagedPlayer" },
                        },
                    ],
                },
            ],
        },
    },
    // CR 120.3 + CR 608.2c — "Whenever this creature deals damage to an
    // opponent, you draw a card and that opponent discards a card": the
    // damaged player CHOOSES the discard (CR 701.9b). Exhibits the two forms
    // the canned smoke scenario cannot build — a `choice` raised for an
    // `$event` player, and the `discard` that consumes its binding
    // (issue #4131).
    {
        rule: "trigger head",
        card: {
            oracleId: "9991941e-436f-42d4-8b0c-1ee84234774b",
            name: "Fungal Shambler",
            manaCost: "{4}{B}{G}{U}",
            typeLine: "Creature — Fungus Beast",
            oracleText:
                "Trample\nWhenever this creature deals damage to an opponent, you draw a card and that opponent discards a card.",
            power: "6",
            toughness: "4",
            layout: "normal",
        },
        expected: {
            name: "Fungal Shambler",
            types: ["Creature"],
            subtypes: ["Fungus", "Beast"],
            manaCost: { X: 4, U: 1, B: 1, G: 1 },
            power: 6,
            toughness: 4,
            oracleText:
                "Trample\nWhenever this creature deals damage to an opponent, you draw a card and that opponent discards a card.",
            staticAbilities: ["trample"],
            compiledTriggeredAbilities: [
                {
                    id: "fungal-shambler-trigger",
                    oracleText:
                        "Whenever this creature deals damage to an opponent, you draw a card and that opponent discards a card.",
                    head: {
                        kind: "damage-dealt",
                        source: "self",
                        recipient: "opponent",
                    },
                    effects: [
                        { op: "draw", player: "controller", count: 1 },
                        {
                            op: "choice",
                            kind: "discard-hand",
                            player: { ref: "$event.damagedPlayer" },
                            zone: "hand",
                            count: 1,
                            prompt: "Discard a card.",
                            bind: "$discard1",
                        },
                        {
                            op: "discard",
                            player: { ref: "$event.damagedPlayer" },
                            cards: { ref: "$discard1" },
                        },
                    ],
                },
            ],
        },
    },
    // Overload's "each" iterates the announced set, and its `pump` reads `$each`:
    // the body form the canned scenario cannot seed on an announced set.
    {
        rule: "effect clause",
        card: {
            oracleId: "45a60f56-35e4-46e5-838f-8b4407a67cd6",
            name: "Stirring Address",
            manaCost: "{1}{W}",
            typeLine: "Instant",
            oracleText:
                'Target creature you control gets +2/+2 until end of turn.\nOverload {5}{W} (You may cast this spell for its overload cost. If you do, change "target" in its text to "each.")',
            layout: "normal",
        },
        expected: {
            name: "Stirring Address",
            types: ["Instant"],
            manaCost: { X: 1, W: 1 },
            oracleText:
                'Target creature you control gets +2/+2 until end of turn.\nOverload {5}{W} (You may cast this spell for its overload cost. If you do, change "target" in its text to "each.")',
            overload: {
                id: "overload",
                description: "Overload {5}{W}",
                mana: { X: 5, W: 1 },
            },
            effects: [
                {
                    op: "forEach",
                    select: { set: "targets" },
                    effects: [
                        {
                            op: "pump",
                            target: { ref: "$each" },
                            power: 2,
                            toughness: 2,
                            duration: { phase: "end-of-turn" },
                        },
                    ],
                },
            ],
            targetRequirement: {
                type: "Creature",
                count: 1,
                controller: "you",
            },
        },
    },
    // CR 613.1f + CR 611.2a — "gets +1/+0 and gains first strike until end of
    // turn" under Overload: the pump-and-grant's `grantAbility` reads `$each`
    // inside the announced-set sweep, the body form the canned scenario cannot
    // seed (the pump beside it is Stirring Address's form).
    {
        rule: "effect clause",
        card: {
            oracleId: "2c46bc05-1133-4eaf-8865-eb8a1d880bd9",
            name: "Weapon Surge",
            manaCost: "{R}",
            typeLine: "Instant",
            oracleText:
                'Target creature you control gets +1/+0 and gains first strike until end of turn.\nOverload {1}{R} (You may cast this spell for its overload cost. If you do, change "target" in its text to "each.")',
            layout: "normal",
        },
        expected: {
            name: "Weapon Surge",
            types: ["Instant"],
            manaCost: { R: 1 },
            oracleText:
                'Target creature you control gets +1/+0 and gains first strike until end of turn.\nOverload {1}{R} (You may cast this spell for its overload cost. If you do, change "target" in its text to "each.")',
            overload: {
                id: "overload",
                description: "Overload {1}{R}",
                mana: { X: 1, R: 1 },
            },
            effects: [
                {
                    op: "forEach",
                    select: { set: "targets" },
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
                            target: { ref: "$each" },
                            ability: "first strike",
                            duration: { phase: "end-of-turn" },
                        },
                    ],
                },
            ],
            targetRequirement: {
                type: "Creature",
                count: 1,
                controller: "you",
            },
        },
    },
    // "Untap up to three lands": a sweep over the set a `choice` just bound. The
    // canned scenario answers no choice, so the bound set stays unseeded and
    // this row is the evidence the clause is emitted as written.
    {
        rule: "effect clause",
        card: {
            oracleId: "16e015b2-f8a3-4b1a-80be-58a8f5fb5e8c",
            name: "Frantic Search",
            manaCost: "{2}{U}",
            typeLine: "Instant",
            oracleText:
                "Draw two cards, then discard two cards. Untap up to three lands.",
            layout: "normal",
        },
        expected: {
            name: "Frantic Search",
            types: ["Instant"],
            manaCost: { X: 2, U: 1 },
            oracleText:
                "Draw two cards, then discard two cards. Untap up to three lands.",
            effects: [
                { op: "draw", player: "controller", count: 2 },
                {
                    op: "choice",
                    kind: "choose-hand-card",
                    player: "controller",
                    zone: "hand",
                    count: 2,
                    prompt: "Discard two cards.",
                    bind: "$discard1",
                },
                {
                    op: "discard",
                    player: "controller",
                    cards: { ref: "$discard1" },
                },
                {
                    op: "choice",
                    kind: "choose-permanents",
                    player: "controller",
                    zone: "battlefield",
                    allControllers: true,
                    filter: { type: "Land" },
                    count: { min: 0, max: 3 },
                    prompt: "Untap up to three lands.",
                    bind: "$untapped2",
                },
                {
                    op: "forEach",
                    select: { set: "bound", ref: "$untapped2" },
                    effects: [
                        {
                            op: "tapUntap",
                            action: "untap",
                            target: { ref: "$each" },
                        },
                    ],
                },
            ],
        },
    },
    // CR 601.2c — "Return up to two target creature cards from your graveyard
    // to your hand": ONE announced group two slots wide, with the verb fanned
    // out over both ({ target: 0 } / { target: 1 }, the hand-written Force of
    // Vigor shape). Exhibits the "moveZone changes zones on a zone the canned
    // generator does not model" form, whose slot zone is the GRAVEYARD — so
    // this fixture is the evidence that a graveyard-slot bounce is emitted as
    // the catalogue writes it.
    {
        rule: "target filter",
        card: {
            oracleId: "882d3be7-1c0f-4d2b-8f2e-32369488ef82",
            name: "Urborg Uprising",
            manaCost: "{4}{B}",
            typeLine: "Sorcery",
            oracleText:
                "Return up to two target creature cards from your graveyard to your hand.\nDraw a card.",
            layout: "normal",
        },
        expected: {
            name: "Urborg Uprising",
            types: ["Sorcery"],
            manaCost: { X: 4, B: 1 },
            oracleText:
                "Return up to two target creature cards from your graveyard to your hand.\nDraw a card.",
            effects: [
                { op: "moveZone", target: { target: 0 }, to: "hand" },
                { op: "moveZone", target: { target: 1 }, to: "hand" },
                { op: "draw", player: "controller", count: 1 },
            ],
            targetRequirement: {
                type: "Creature",
                count: { min: 0, max: 2 },
                zone: "graveyard",
                controller: "you",
            },
        },
    },
    // CR 400.7 + CR 110.2a — "Return target creature card from your graveyard
    // to the battlefield": a graveyard-slot `moveZone` whose destination is the
    // battlefield, so the card returns as a NEW object under its owner's
    // control (the hand-written Resurrection, sets/lea/white.cards.ts, writes the same
    // op). Exhibits the "moveZone changes zones on a zone the canned generator
    // does not model" form whose op skeleton is `to: "battlefield"` and whose
    // slot zone is the GRAVEYARD, a different skeleton from Urborg Uprising's
    // `to: "hand"`, so it is its own evidence (issue #4299).
    {
        rule: "effect clause",
        card: {
            oracleId: "bb95db4d-5017-4121-bf79-d68476602d8c",
            name: "Zombify",
            manaCost: "{3}{B}",
            typeLine: "Sorcery",
            oracleText:
                "Return target creature card from your graveyard to the battlefield.",
            layout: "normal",
        },
        expected: {
            name: "Zombify",
            types: ["Sorcery"],
            manaCost: { X: 3, B: 1 },
            oracleText:
                "Return target creature card from your graveyard to the battlefield.",
            effects: [
                { op: "moveZone", target: { target: 0 }, to: "battlefield" },
            ],
            targetRequirement: {
                type: "Creature",
                count: 1,
                zone: "graveyard",
                controller: "you",
            },
        },
    },
    // CR 702.33g — "Destroy target land. If this spell was kicked, destroy
    // another target land": the gate's target is announced only on a kicked
    // cast, which the engine says with the swapped-in
    // `kickedTargetRequirement` (the Magma Burst / Falling Timber count
    // widening). Exhibits the "reads the spell's kicker count" form over a
    // `destroy` — a different op skeleton from Dismantling Blow's `draw`, so
    // its own evidence — and shows the swap itself, which no ready card can.
    {
        rule: "target filter",
        card: {
            oracleId: "5231a7d6-b6cf-4fa8-8da8-f0ecf023e054",
            name: "Dwarven Landslide",
            manaCost: "{3}{R}",
            typeLine: "Sorcery",
            oracleText:
                "Kicker—{2}{R}, Sacrifice a land. (You may pay {2}{R} and sacrifice a land in addition to any other costs as you cast this spell.)\nDestroy target land. If this spell was kicked, destroy another target land.",
            layout: "normal",
        },
        expected: {
            name: "Dwarven Landslide",
            types: ["Sorcery"],
            manaCost: { X: 3, R: 1 },
            oracleText:
                "Kicker—{2}{R}, Sacrifice a land. (You may pay {2}{R} and sacrifice a land in addition to any other costs as you cast this spell.)\nDestroy target land. If this spell was kicked, destroy another target land.",
            kickers: [
                {
                    id: "kicker",
                    description: "Kicker—{2}{R}, Sacrifice a land",
                    mana: { X: 2, R: 1 },
                    permanent: {
                        action: "sacrifice",
                        filter: { types: ["Land"] },
                        count: 1,
                    },
                },
            ],
            effects: [
                { op: "destroy", target: { target: 0 } },
                {
                    op: "if",
                    predicate: {
                        left: { kickerCount: true },
                        op: "ge",
                        right: 1,
                    },
                    then: [{ op: "destroy", target: { target: 1 } }],
                },
            ],
            targetRequirement: { type: "Land", count: 1 },
            kickedTargetRequirement: { type: "Land", count: 2 },
        },
    },
    // CR 613.4c + CR 109.5 — "Creatures you control get +1/+1 until end of turn. If this spell was kicked, Zombie creatures you control get an additional +2/+2": a group pump is a `forEach` over the controller's creatures. Exhibits the forms the canned smoke scenario cannot build — a sweep over a runtime-selected set, a `$each` pump, and the kicked gate around a sweep (issue #4132).
    {
        rule: "mass subject",
        card: {
            name: "Strength of Night",
            manaCost: "{2}{G}",
            typeLine: "Instant",
            oracleText:
                "Kicker {B} (You may pay an additional {B} as you cast this spell.)\nCreatures you control get +1/+1 until end of turn. If this spell was kicked, Zombie creatures you control get an additional +2/+2 until end of turn.",
            oracleId: "0045cf16-86dd-4417-ae36-88ca63b30c26",
            layout: "normal",
        },
        expected: {
            name: "Strength of Night",
            types: ["Instant"],
            manaCost: { X: 2, G: 1 },
            oracleText:
                "Kicker {B} (You may pay an additional {B} as you cast this spell.)\nCreatures you control get +1/+1 until end of turn. If this spell was kicked, Zombie creatures you control get an additional +2/+2 until end of turn.",
            kickers: [
                { id: "kicker", description: "Kicker {B}", mana: { B: 1 } },
            ],
            effects: [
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
                            op: "pump",
                            target: { ref: "$each" },
                            power: 1,
                            toughness: 1,
                            duration: { phase: "end-of-turn" },
                        },
                    ],
                },
                {
                    op: "if",
                    predicate: {
                        left: { kickerCount: true },
                        op: "ge",
                        right: 1,
                    },
                    then: [
                        {
                            op: "forEach",
                            select: {
                                set: "permanents",
                                zone: "battlefield",
                                controller: "controller",
                                filter: { type: "Creature", subtype: "Zombie" },
                            },
                            effects: [
                                {
                                    op: "pump",
                                    target: { ref: "$each" },
                                    power: 2,
                                    toughness: 2,
                                    duration: { phase: "end-of-turn" },
                                },
                            ],
                        },
                    ],
                },
            ],
        },
    },
    // CR 111.1 — "Destroy all tokens" / "Destroy all nonland, nontoken permanents": token-ness is the sweep filter's `isToken`, true or false. Exhibits the two token-filtered sweeps the canned smoke scenario cannot build (a runtime-selected set).
    {
        rule: "mass subject",
        card: {
            oracleId: "d5862292-9ef9-4bf2-b468-45bfe0d70f7a",
            name: "Crisis of Conscience",
            manaCost: "{4}{W}{W}",
            typeLine: "Sorcery",
            oracleText:
                "Choose one —\n• Destroy all tokens.\n• Destroy all nonland, nontoken permanents.",
            layout: "normal",
        },
        expected: {
            name: "Crisis of Conscience",
            types: ["Sorcery"],
            manaCost: { X: 4, W: 2 },
            oracleText:
                "Choose one —\n• Destroy all tokens.\n• Destroy all nonland, nontoken permanents.",
            modes: [
                {
                    id: "crisis-of-conscience-mode-1",
                    label: "Destroy all tokens",
                    oracleText: "Destroy all tokens.",
                    effects: [
                        {
                            op: "forEach",
                            select: {
                                set: "permanents",
                                zone: "battlefield",
                                filter: { isToken: true },
                            },
                            effects: [
                                { op: "destroy", target: { ref: "$each" } },
                            ],
                        },
                    ],
                },
                {
                    id: "crisis-of-conscience-mode-2",
                    label: "Destroy all nonland, nontoken permanents",
                    oracleText: "Destroy all nonland, nontoken permanents.",
                    effects: [
                        {
                            op: "forEach",
                            select: {
                                set: "permanents",
                                zone: "battlefield",
                                filter: { excludeType: "Land", isToken: false },
                            },
                            effects: [
                                { op: "destroy", target: { ref: "$each" } },
                            ],
                        },
                    ],
                },
            ],
        },
    },
    // CR 111.1 — "Return all creature tokens" / "Return all nontoken creatures": a creature sweep narrowed by `isToken`, either way. Exhibits the creature-typed token-filtered sweeps the canned smoke scenario cannot build (a runtime-selected set).
    {
        rule: "mass subject",
        card: {
            oracleId: "8682266c-2b0f-496e-b1c6-1fb338feac24",
            name: "Perplexing Test",
            manaCost: "{3}{U}{U}",
            typeLine: "Instant",
            oracleText:
                "Choose one —\n• Return all creature tokens to their owners' hands.\n• Return all nontoken creatures to their owners' hands.",
            layout: "normal",
        },
        expected: {
            name: "Perplexing Test",
            types: ["Instant"],
            manaCost: { X: 3, U: 2 },
            oracleText:
                "Choose one —\n• Return all creature tokens to their owners' hands.\n• Return all nontoken creatures to their owners' hands.",
            modes: [
                {
                    id: "perplexing-test-mode-1",
                    label: "Return all creature tokens to their owners' hands",
                    oracleText:
                        "Return all creature tokens to their owners' hands.",
                    effects: [
                        {
                            op: "forEach",
                            select: {
                                set: "permanents",
                                zone: "battlefield",
                                filter: { type: "Creature", isToken: true },
                            },
                            effects: [
                                {
                                    op: "moveZone",
                                    target: { ref: "$each" },
                                    to: "hand",
                                },
                            ],
                        },
                    ],
                },
                {
                    id: "perplexing-test-mode-2",
                    label: "Return all nontoken creatures to their owners' hands",
                    oracleText:
                        "Return all nontoken creatures to their owners' hands.",
                    effects: [
                        {
                            op: "forEach",
                            select: {
                                set: "permanents",
                                zone: "battlefield",
                                filter: { type: "Creature", isToken: false },
                            },
                            effects: [
                                {
                                    op: "moveZone",
                                    target: { ref: "$each" },
                                    to: "hand",
                                },
                            ],
                        },
                    ],
                },
            ],
        },
    },
    // CR 613.4c + CR 207.2c — "Domain — All creatures get -1/-1 until end of turn for each basic land type among lands you control": each stat is the printed step times the controller's Domain, negated for a shrink, over a sweep. Exhibits a pump amount the canned smoke scenario cannot know (issue #4132).
    {
        rule: "effect clause",
        card: {
            name: "Planar Despair",
            manaCost: "{3}{B}{B}",
            typeLine: "Sorcery",
            oracleText:
                "Domain — All creatures get -1/-1 until end of turn for each basic land type among lands you control.",
            oracleId: "1ba36042-8902-4abb-a4ae-a8d26d81a0de",
            layout: "normal",
        },
        expected: {
            name: "Planar Despair",
            types: ["Sorcery"],
            manaCost: { X: 3, B: 2 },
            oracleText:
                "Domain — All creatures get -1/-1 until end of turn for each basic land type among lands you control.",
            effects: [
                {
                    op: "forEach",
                    select: {
                        set: "permanents",
                        zone: "battlefield",
                        filter: { type: "Creature" },
                    },
                    effects: [
                        {
                            op: "pump",
                            target: { ref: "$each" },
                            power: { negate: { domain: { of: "controller" } } },
                            toughness: {
                                negate: { domain: { of: "controller" } },
                            },
                            duration: { phase: "end-of-turn" },
                        },
                    ],
                },
            ],
        },
    },
    // CR 613.4c + CR 207.2c — "Domain — Target creature gets +1/+1 until end of turn for each basic land type among lands you control": the same per-Domain step on ONE announced creature. Exhibits a pump amount the canned smoke scenario cannot know, on a target slot (issue #4132).
    {
        rule: "effect clause",
        card: {
            name: "Gaea's Might",
            manaCost: "{G}",
            typeLine: "Instant",
            oracleText:
                "Domain — Target creature gets +1/+1 until end of turn for each basic land type among lands you control.",
            oracleId: "73b26f12-78eb-4d01-9dd6-ee643c7a80a8",
            layout: "normal",
        },
        expected: {
            name: "Gaea's Might",
            types: ["Instant"],
            manaCost: { G: 1 },
            oracleText:
                "Domain — Target creature gets +1/+1 until end of turn for each basic land type among lands you control.",
            effects: [
                {
                    op: "pump",
                    target: { target: 0 },
                    power: { domain: { of: "controller" } },
                    toughness: { domain: { of: "controller" } },
                    duration: { phase: "end-of-turn" },
                },
            ],
            targetRequirement: { type: "Creature", count: 1 },
        },
    },
    // CR 613.4c + CR 207.2c — "Domain — Target creature gets -1/-1 until end of turn for each basic land type among lands you control": the shrink twin of the fixture above, whose amount is a negated Domain (issue #4132).
    {
        rule: "effect clause",
        card: {
            name: "Drag Down",
            manaCost: "{2}{B}",
            typeLine: "Instant",
            oracleText:
                "Domain — Target creature gets -1/-1 until end of turn for each basic land type among lands you control.",
            oracleId: "30e397e9-a705-4484-8387-04fb84010b2d",
            layout: "normal",
        },
        expected: {
            name: "Drag Down",
            types: ["Instant"],
            manaCost: { X: 2, B: 1 },
            oracleText:
                "Domain — Target creature gets -1/-1 until end of turn for each basic land type among lands you control.",
            effects: [
                {
                    op: "pump",
                    target: { target: 0 },
                    power: { negate: { domain: { of: "controller" } } },
                    toughness: { negate: { domain: { of: "controller" } } },
                    duration: { phase: "end-of-turn" },
                },
            ],
            targetRequirement: { type: "Creature", count: 1 },
        },
    },
    // CR 107.3 + CR 207.2c — "deals X damage to any target, where X is the number of basic land types among lands you control": the damage amount is the controller's Domain, which the canned smoke scenario cannot size (it seeds no basic lands).
    {
        rule: "effect clause",
        card: {
            name: "Tribal Flames",
            manaCost: "{1}{R}",
            typeLine: "Sorcery",
            oracleText:
                "Domain — Tribal Flames deals X damage to any target, where X is the number of basic land types among lands you control.",
            oracleId: "c82eda61-d195-49c9-8ff0-a78dfa650689",
            layout: "normal",
        },
        expected: {
            name: "Tribal Flames",
            types: ["Sorcery"],
            manaCost: { X: 1, R: 1 },
            oracleText:
                "Domain — Tribal Flames deals X damage to any target, where X is the number of basic land types among lands you control.",
            effects: [
                {
                    op: "dealDamage",
                    amount: { domain: { of: "controller" } },
                    to: { target: 0 },
                },
            ],
            targetRequirement: { type: "any", count: 1 },
        },
    },
    // CR 107.3 + CR 207.2c — "Target player loses X life and you gain X life, where X is the number of basic land types among lands you control": one Domain amount bound into both halves of a life drain, which the canned smoke scenario cannot size.
    {
        rule: "effect clause",
        card: {
            name: "Exotic Disease",
            manaCost: "{4}{B}",
            typeLine: "Sorcery",
            oracleText:
                "Domain — Target player loses X life and you gain X life, where X is the number of basic land types among lands you control.",
            oracleId: "9480e142-289a-439d-b6a5-2666fb0e5be3",
            layout: "normal",
        },
        expected: {
            name: "Exotic Disease",
            types: ["Sorcery"],
            manaCost: { X: 4, B: 1 },
            oracleText:
                "Domain — Target player loses X life and you gain X life, where X is the number of basic land types among lands you control.",
            effects: [
                {
                    op: "loseLife",
                    player: { target: 0 },
                    amount: { domain: { of: "controller" } },
                },
                {
                    op: "gainLife",
                    player: "controller",
                    amount: { domain: { of: "controller" } },
                },
            ],
            targetRequirement: { type: "player", count: 1 },
        },
    },
    // CR 205.1b + CR 611.2c — "All lands become 2/2 creatures until end of turn. They're still lands.": a sweep that animates the set as it is when the spell resolves, KEEPING each land's types (the rider). Exhibits `animate` acting on a runtime-selected land, which the canned smoke scenario cannot stage; Life // Death prints the same clause for the controller's lands (issue #4132).
    {
        rule: "effect clause",
        card: {
            name: "Natural Affinity",
            manaCost: "{2}{G}",
            typeLine: "Instant",
            oracleText:
                "All lands become 2/2 creatures until end of turn. They're still lands.",
            oracleId: "09a1ab1b-d9f0-4a2a-a448-3190f85006e4",
            layout: "normal",
        },
        expected: {
            name: "Natural Affinity",
            types: ["Instant"],
            manaCost: { X: 2, G: 1 },
            oracleText:
                "All lands become 2/2 creatures until end of turn. They're still lands.",
            effects: [
                {
                    op: "forEach",
                    select: {
                        set: "permanents",
                        zone: "battlefield",
                        filter: { type: "Land" },
                    },
                    effects: [
                        {
                            op: "animate",
                            target: { ref: "$each" },
                            power: 2,
                            toughness: 2,
                            duration: { phase: "end-of-turn" },
                        },
                    ],
                },
            ],
        },
    },
    // CR 105.2c — "This creature becomes colorless until end of turn": a
    // `setColor` of the empty set on `$source`, the form the canned smoke
    // scenario refuses. Evidence for every card printing the same self form
    // (Raging Spirit, Blazing Blade Askari).
    {
        rule: "becomes colorless",
        card: {
            oracleId: "598a7347-b772-4839-a02f-b930076c1354",
            name: "Ancient Kavu",
            manaCost: "{3}{R}",
            typeLine: "Creature — Kavu",
            oracleText:
                "{2}: This creature becomes colorless until end of turn.",
            power: "3",
            toughness: "3",
            layout: "normal",
        },
        expected: {
            name: "Ancient Kavu",
            types: ["Creature"],
            subtypes: ["Kavu"],
            manaCost: { X: 3, R: 1 },
            power: 3,
            toughness: 3,
            oracleText:
                "{2}: This creature becomes colorless until end of turn.",
            activatedAbilities: [
                {
                    id: "ancient-kavu-ability",
                    oracleText:
                        "{2}: This creature becomes colorless until end of turn.",
                    cost: { mana: { X: 2 } },
                    useStack: true,
                    effects: [
                        {
                            op: "setColor",
                            target: { ref: "$source" },
                            colors: [],
                            duration: { phase: "end-of-turn" },
                        },
                    ],
                },
            ],
        },
    },
    // CR 702.16a — "This creature gains protection from the color of your
    // choice until end of turn": five `grantAbility` modes on `$source`, the
    // form the canned smoke scenario refuses. Evidence for every card printing
    // the same self form (Cartel Aristocrat, Rappelling Scouts).
    {
        rule: "protection of your choice",
        card: {
            oracleId: "51262155-f1be-45a8-a21f-94e920a93e55",
            name: "Knight of Dawn",
            manaCost: "{1}{W}{W}",
            typeLine: "Creature — Human Knight",
            oracleText:
                "First strike\n{W}{W}: This creature gains protection from the color of your choice until end of turn.",
            power: "2",
            toughness: "2",
            layout: "normal",
        },
        expected: {
            name: "Knight of Dawn",
            types: ["Creature"],
            subtypes: ["Human", "Knight"],
            manaCost: { X: 1, W: 2 },
            power: 2,
            toughness: 2,
            oracleText:
                "First strike\n{W}{W}: This creature gains protection from the color of your choice until end of turn.",
            staticAbilities: ["first strike"],
            activatedAbilities: [
                {
                    id: "knight-of-dawn-ability",
                    oracleText:
                        "{W}{W}: This creature gains protection from the color of your choice until end of turn.",
                    cost: { mana: { W: 2 } },
                    useStack: true,
                    effects: [
                        {
                            op: "optionChoice",
                            prompt: "Choose a color (Knight of Dawn).",
                            modes: (
                                [
                                    ["W", "white"],
                                    ["U", "blue"],
                                    ["B", "black"],
                                    ["R", "red"],
                                    ["G", "green"],
                                ] as const
                            ).map(([color, quality]) => ({
                                id: `protection-${quality}`,
                                label: `Protection from ${quality}`,
                                color,
                                effects: [
                                    {
                                        op: "grantAbility" as const,
                                        ability: `protection from ${quality}`,
                                        target: { ref: "$source" as const },
                                        duration: {
                                            phase: "end-of-turn" as const,
                                        },
                                    },
                                ],
                            })),
                        },
                    ],
                },
            ],
        },
    },
    // CR 613.1e — "This creature becomes the color of your choice until end of
    // turn": the layer-5 colour change applied to the ability's OWN source.
    // Exhibits the form the canned smoke scenario refuses — a `setColor` on
    // `$source`, which the generator hands back to the card's own test rather
    // than scenario-izing — so this fixture is the evidence the grammar emits
    // the colour pick the hand-written Rainbow Crow writes (sets/inv/blue.cards.ts
    // — it round-trips, Guard C), for every card printing the same self form
    // (Caldera Kavu, Spiritmonger; issue #4137).
    {
        rule: "color of your choice",
        card: {
            oracleId: "79bf98c8-1169-477d-838e-2ebc0fa396dc",
            name: "Rainbow Crow",
            manaCost: "{3}{U}",
            typeLine: "Creature — Bird",
            oracleText:
                "Flying\n{1}: This creature becomes the color of your choice until end of turn.",
            power: "2",
            toughness: "2",
            layout: "normal",
        },
        expected: {
            name: "Rainbow Crow",
            types: ["Creature"],
            subtypes: ["Bird"],
            manaCost: { X: 3, U: 1 },
            power: 2,
            toughness: 2,
            oracleText:
                "Flying\n{1}: This creature becomes the color of your choice until end of turn.",
            staticAbilities: ["flying"],
            activatedAbilities: [
                {
                    id: "rainbow-crow-ability",
                    oracleText:
                        "{1}: This creature becomes the color of your choice until end of turn.",
                    cost: { mana: { X: 1 } },
                    useStack: true,
                    effects: [
                        {
                            op: "optionChoice",
                            prompt: "Choose a color (Rainbow Crow).",
                            modes: [
                                {
                                    id: "W",
                                    label: "White",
                                    color: "W",
                                    effects: [
                                        {
                                            op: "setColor",
                                            target: { ref: "$source" },
                                            colors: ["W"],
                                            duration: { phase: "end-of-turn" },
                                        },
                                    ],
                                },
                                {
                                    id: "U",
                                    label: "Blue",
                                    color: "U",
                                    effects: [
                                        {
                                            op: "setColor",
                                            target: { ref: "$source" },
                                            colors: ["U"],
                                            duration: { phase: "end-of-turn" },
                                        },
                                    ],
                                },
                                {
                                    id: "B",
                                    label: "Black",
                                    color: "B",
                                    effects: [
                                        {
                                            op: "setColor",
                                            target: { ref: "$source" },
                                            colors: ["B"],
                                            duration: { phase: "end-of-turn" },
                                        },
                                    ],
                                },
                                {
                                    id: "R",
                                    label: "Red",
                                    color: "R",
                                    effects: [
                                        {
                                            op: "setColor",
                                            target: { ref: "$source" },
                                            colors: ["R"],
                                            duration: { phase: "end-of-turn" },
                                        },
                                    ],
                                },
                                {
                                    id: "G",
                                    label: "Green",
                                    color: "G",
                                    effects: [
                                        {
                                            op: "setColor",
                                            target: { ref: "$source" },
                                            colors: ["G"],
                                            duration: { phase: "end-of-turn" },
                                        },
                                    ],
                                },
                            ],
                        },
                    ],
                },
            ],
        },
    },
    // CR 508.3a / 509.3a — "Whenever a creature attacks or blocks, this
    // enchantment deals 2 damage to IT". The pronoun is the creature the
    // FIRING EVENT names (`$event.combatant`): ONE Oracle line over two
    // events, with "it" in a mid-sentence object position. The fixture is
    // what proves the line stays one triggered ability reading one censused
    // field on both of them, rather than two abilities or a damage that finds
    // nobody.
    {
        rule: "trigger head",
        card: {
            oracleId: "3a8a67ad-e4ff-4b55-9976-a2f13cc9b41b",
            name: "Powerstone Minefield",
            manaCost: "{2}{R}{W}",
            typeLine: "Enchantment",
            oracleText:
                "Whenever a creature attacks or blocks, this enchantment deals 2 damage to it.",
            layout: "normal",
        },
        expected: {
            name: "Powerstone Minefield",
            types: ["Enchantment"],
            manaCost: { X: 2, W: 1, R: 1 },
            oracleText:
                "Whenever a creature attacks or blocks, this enchantment deals 2 damage to it.",
            compiledTriggeredAbilities: [
                {
                    id: "powerstone-minefield-trigger",
                    oracleText:
                        "Whenever a creature attacks or blocks, this enchantment deals 2 damage to it.",
                    head: { kind: "attacks-or-blocks", scope: "any" },
                    effects: [
                        {
                            op: "dealDamage",
                            amount: 2,
                            to: { ref: "$event.combatant" },
                        },
                    ],
                },
            ],
        },
    },
    // CR 202.3 + CR 208.1 + CR 608.2h — a characteristic of the object an
    // earlier sentence acted on ("that permanent's mana value", "its power",
    // "its toughness"), read off the snapshot that `destroy` took before the
    // object left the battlefield. The canned smoke scenario cannot plan an
    // amount that only a runtime binding knows, so each site and each
    // characteristic the phrase reaches needs its own evidence: the DAMAGE
    // amount (Orim's Thunder, below, whose reading is also gated on the kicker
    // — CR 702.33d), the life LOSS amount (Feed the Swarm) and the life GAIN
    // amount per characteristic (Chastise, Sever Soul, Terashi's Grasp) are
    // different Op skeletons — the `ref` names the slot — and therefore
    // different forms (issues #4221, #4248).
    {
        rule: "acted-on characteristic",
        card: {
            oracleId: "380429d5-82db-449c-b9b9-3e82ab987972",
            name: "Orim's Thunder",
            manaCost: "{2}{W}",
            typeLine: "Instant",
            oracleText:
                "Kicker {R} (You may pay an additional {R} as you cast this spell.)\nDestroy target artifact or enchantment. If this spell was kicked, it deals damage equal to that permanent's mana value to target creature.",
            layout: "normal",
        },
        expected: {
            name: "Orim's Thunder",
            types: ["Instant"],
            manaCost: { X: 2, W: 1 },
            oracleText:
                "Kicker {R} (You may pay an additional {R} as you cast this spell.)\nDestroy target artifact or enchantment. If this spell was kicked, it deals damage equal to that permanent's mana value to target creature.",
            kickers: [
                { id: "kicker", description: "Kicker {R}", mana: { R: 1 } },
            ],
            effects: [
                { op: "destroy", target: { target: 0 }, bind: "$that1" },
                {
                    op: "if",
                    predicate: {
                        left: { kickerCount: true },
                        op: "ge",
                        right: 1,
                    },
                    then: [
                        {
                            op: "dealDamage",
                            amount: { ref: "$that1.manaValue" },
                            to: { target: 1 },
                        },
                    ],
                },
            ],
            targetRequirement: { type: ["Artifact", "Enchantment"], count: 1 },
            additionalTargetRequirements: [
                { type: "Creature", count: 1, announcedOnlyIfKicked: true },
            ],
        },
    },
    {
        rule: "acted-on characteristic",
        card: {
            oracleId: "5825997b-10d7-4a36-972c-a80ddd90b8ed",
            name: "Feed the Swarm",
            manaCost: "{1}{B}",
            typeLine: "Sorcery",
            oracleText:
                "Destroy target creature or enchantment an opponent controls. You lose life equal to that permanent's mana value.",
            layout: "normal",
        },
        expected: {
            name: "Feed the Swarm",
            types: ["Sorcery"],
            manaCost: { X: 1, B: 1 },
            oracleText:
                "Destroy target creature or enchantment an opponent controls. You lose life equal to that permanent's mana value.",
            effects: [
                { op: "destroy", target: { target: 0 }, bind: "$that1" },
                {
                    op: "loseLife",
                    player: "controller",
                    amount: { ref: "$that1.manaValue" },
                },
            ],
            targetRequirement: {
                type: ["Creature", "Enchantment"],
                count: 1,
                controller: "opponent",
            },
        },
    },
    {
        rule: "acted-on characteristic",
        card: {
            oracleId: "b7553f3f-5de1-409c-a184-e12e40f017ab",
            name: "Chastise",
            manaCost: "{3}{W}",
            typeLine: "Instant",
            oracleText:
                "Destroy target attacking creature. You gain life equal to its power.",
            layout: "normal",
        },
        expected: {
            name: "Chastise",
            types: ["Instant"],
            manaCost: { X: 3, W: 1 },
            oracleText:
                "Destroy target attacking creature. You gain life equal to its power.",
            effects: [
                { op: "destroy", target: { target: 0 }, bind: "$that1" },
                {
                    op: "gainLife",
                    player: "controller",
                    amount: { ref: "$that1.power" },
                },
            ],
            targetRequirement: {
                type: "Creature",
                count: 1,
                combatRoleFilter: ["attacking"],
            },
        },
    },
    {
        rule: "acted-on characteristic",
        card: {
            oracleId: "577d027a-96c3-46fe-880b-f8b5dd3f3a3d",
            name: "Sever Soul",
            manaCost: "{3}{B}{B}",
            typeLine: "Sorcery",
            oracleText:
                "Destroy target nonblack creature. It can't be regenerated. You gain life equal to its toughness.",
            layout: "normal",
        },
        expected: {
            name: "Sever Soul",
            types: ["Sorcery"],
            manaCost: { X: 3, B: 2 },
            oracleText:
                "Destroy target nonblack creature. It can't be regenerated. You gain life equal to its toughness.",
            effects: [
                {
                    op: "destroy",
                    target: { target: 0 },
                    cantBeRegenerated: true,
                    bind: "$that1",
                },
                {
                    op: "gainLife",
                    player: "controller",
                    amount: { ref: "$that1.toughness" },
                },
            ],
            targetRequirement: {
                type: "Creature",
                count: 1,
                excludeColors: ["B"],
            },
        },
    },
    {
        rule: "acted-on characteristic",
        card: {
            oracleId: "d4738552-3a5e-43c5-a975-8b77618bacaf",
            name: "Terashi's Grasp",
            manaCost: "{2}{W}",
            typeLine: "Sorcery — Arcane",
            oracleText:
                "Destroy target artifact or enchantment. You gain life equal to its mana value.",
            layout: "normal",
        },
        expected: {
            name: "Terashi's Grasp",
            types: ["Sorcery"],
            subtypes: ["Arcane"],
            manaCost: { X: 2, W: 1 },
            oracleText:
                "Destroy target artifact or enchantment. You gain life equal to its mana value.",
            effects: [
                { op: "destroy", target: { target: 0 }, bind: "$that1" },
                {
                    op: "gainLife",
                    player: "controller",
                    amount: { ref: "$that1.manaValue" },
                },
            ],
            targetRequirement: { type: ["Artifact", "Enchantment"], count: 1 },
        },
    },
    // CR 601.2d — "deals N damage divided as you choose among <count
    // phrase> <targets>": the split is chosen at ANNOUNCEMENT and snapshotted
    // onto the stack item's `targetAmounts`, which the canned smoke scenario
    // cannot populate. Exhibits the "announced multi-target division" form, so
    // this fixture is the evidence that the group + Op the grammar emits are
    // the ones the hand-written catalogue writes (Arc Lightning also
    // round-trips, Guard C; its resolution has its own test in
    // `__tests__/dividedDamage.test.ts`).
    {
        rule: "divided damage",
        card: {
            oracleId: "0c81ade7-0074-4447-ba2c-b16fa0f09ccb",
            name: "Arc Lightning",
            manaCost: "{2}{R}",
            typeLine: "Sorcery",
            oracleText:
                "Arc Lightning deals 3 damage divided as you choose among one, two, or three targets.",
            layout: "normal",
        },
        expected: {
            name: "Arc Lightning",
            types: ["Sorcery"],
            manaCost: { X: 2, R: 1 },
            oracleText:
                "Arc Lightning deals 3 damage divided as you choose among one, two, or three targets.",
            effects: [{ op: "dealDamageDividedAsChosen", total: 3 }],
            targetRequirement: {
                type: "any",
                count: { min: 1 },
                divideAsChosen: { total: 3 },
            },
        },
    },
    // CR 601.2d — the same division with an {X} budget. A distinct
    // FORM from the fixed one above: the gate keys a smoke skip on the Op's
    // skeleton (`opSkeleton`), and `total: "X"` is not `total: 3` — Arc
    // Lightning's row clears the fixed budget only.
    {
        rule: "divided damage",
        card: {
            oracleId: "9c47888b-28a5-4c43-9ee4-a9059e3c367d",
            name: "Rolling Thunder",
            manaCost: "{X}{R}{R}",
            typeLine: "Sorcery",
            oracleText:
                "Rolling Thunder deals X damage divided as you choose among any number of targets.",
            layout: "normal",
        },
        expected: {
            name: "Rolling Thunder",
            types: ["Sorcery"],
            manaCost: { X: "X", R: 2 },
            oracleText:
                "Rolling Thunder deals X damage divided as you choose among any number of targets.",
            effects: [{ op: "dealDamageDividedAsChosen", total: "X" }],
            targetRequirement: {
                type: "any",
                count: { min: 1 },
                divideAsChosen: { total: "X" },
            },
        },
    },
    // CR 601.2d / 603.7a — "Distribute three +1/+1 counters among one, two,
    // or three target creatures", then the delayed take-back of each counter
    // put on a creature this way at the next cleanup step. The smoke planner
    // can scenario-ize neither the announced division nor the delayed body
    // (a list-captured binding walked by `forEach`, a `counters` remove of
    // counters it never seeded), so this row is the evidence for every card
    // printing a +1/+1 division (Elven Rite, Wurmskin Forger, …) and for the
    // cleanup-step take-back. Resolution: `__tests__/distributedCounters.test.ts`.
    {
        rule: "distributed counters",
        card: {
            oracleId: "77a43c24-398f-42c6-a0d3-b28b33a0ce12",
            name: "Bounty of the Hunt",
            manaCost: "{3}{G}{G}",
            typeLine: "Instant",
            oracleText:
                "You may exile a green card from your hand rather than pay this spell's mana cost.\nDistribute three +1/+1 counters among one, two, or three target creatures. For each +1/+1 counter you put on a creature this way, remove a +1/+1 counter from that creature at the beginning of the next cleanup step.",
            layout: "normal",
        },
        expected: {
            name: "Bounty of the Hunt",
            types: ["Instant"],
            manaCost: { X: 3, G: 2 },
            oracleText:
                "You may exile a green card from your hand rather than pay this spell's mana cost.\nDistribute three +1/+1 counters among one, two, or three target creatures. For each +1/+1 counter you put on a creature this way, remove a +1/+1 counter from that creature at the beginning of the next cleanup step.",
            effects: [
                {
                    op: "distributeCountersAsChosen",
                    counter: "+1/+1",
                    total: 3,
                    bind: "$placed1",
                },
                {
                    op: "delayedTrigger",
                    timing: "next-cleanup-step",
                    oracleText:
                        "For each +1/+1 counter you put on a creature this way, remove a +1/+1 counter from that creature at the beginning of the next cleanup step.",
                    capture: {
                        $placed: { select: { set: "bound", ref: "$placed1" } },
                    },
                    effects: [
                        {
                            op: "forEach",
                            select: { set: "bound", ref: "$placed" },
                            effects: [
                                {
                                    op: "counters",
                                    action: "remove",
                                    counter: "+1/+1",
                                    target: { ref: "$each" },
                                    count: 1,
                                },
                            ],
                        },
                    ],
                },
            ],
            targetRequirement: {
                type: "Creature",
                count: { min: 1 },
                divideAsChosen: { total: 3, kind: "counters" },
            },
            alternativeCosts: [
                {
                    id: "pitch-exile-green",
                    description: "Exile a green card from your hand",
                    hand: {
                        action: "exile",
                        requirements: [{ filter: { color: "G" }, count: 1 }],
                    },
                },
            ],
        },
    },
    // The same family with −1/−1 counters and an END-step take-back, on a
    // dies trigger. A distinct form from the row above: the skeleton keeps
    // the counter kind and the timing (`opSkeleton`), so Bounty of the Hunt's
    // row does not clear it — and this one clears Splendid Agony's −1/−1
    // division.
    {
        rule: "distributed counters",
        card: {
            oracleId: "7807122e-917f-4a79-876e-d1c10f7a38ed",
            name: "Shambling Swarm",
            manaCost: "{1}{B}{B}{B}",
            typeLine: "Creature — Horror",
            oracleText:
                "When this creature dies, distribute three -1/-1 counters among one, two, or three target creatures. For each -1/-1 counter you put on a creature this way, remove a -1/-1 counter from that creature at the beginning of the next end step.",
            power: "3",
            toughness: "3",
            layout: "normal",
        },
        expected: {
            name: "Shambling Swarm",
            types: ["Creature"],
            subtypes: ["Horror"],
            manaCost: { X: 1, B: 3 },
            power: 3,
            toughness: 3,
            oracleText:
                "When this creature dies, distribute three -1/-1 counters among one, two, or three target creatures. For each -1/-1 counter you put on a creature this way, remove a -1/-1 counter from that creature at the beginning of the next end step.",
            compiledTriggeredAbilities: [
                {
                    id: "shambling-swarm-trigger",
                    oracleText:
                        "When this creature dies, distribute three -1/-1 counters among one, two, or three target creatures. For each -1/-1 counter you put on a creature this way, remove a -1/-1 counter from that creature at the beginning of the next end step.",
                    head: { kind: "died", scope: "self" },
                    targetRequirement: {
                        type: "Creature",
                        count: { min: 1 },
                        divideAsChosen: { total: 3, kind: "counters" },
                    },
                    effects: [
                        {
                            op: "distributeCountersAsChosen",
                            counter: "-1/-1",
                            total: 3,
                            bind: "$placed1",
                        },
                        {
                            op: "delayedTrigger",
                            timing: "next-end-step",
                            oracleText:
                                "For each -1/-1 counter you put on a creature this way, remove a -1/-1 counter from that creature at the beginning of the next end step.",
                            capture: {
                                $placed: {
                                    select: { set: "bound", ref: "$placed1" },
                                },
                            },
                            effects: [
                                {
                                    op: "forEach",
                                    select: { set: "bound", ref: "$placed" },
                                    effects: [
                                        {
                                            op: "counters",
                                            action: "remove",
                                            counter: "-1/-1",
                                            target: { ref: "$each" },
                                            count: 1,
                                        },
                                    ],
                                },
                            ],
                        },
                    ],
                },
            ],
        },
    },
    // CR 601.2c + CR 120.3 — "deals N damage to each of X targets": a sweep
    // over the announced set (`forEach { set: "targets" }`), which the canned
    // smoke scenario refuses (a runtime-selected set). The fixed amount and the
    // X amount are two forms: the gate keys a skip on the Op's skeleton.
    {
        rule: "effect clause",
        card: {
            oracleId: "0ba1837b-67a1-40d1-b617-8c94834d02ba",
            name: "Meteor Blast",
            manaCost: "{X}{R}{R}{R}",
            typeLine: "Sorcery",
            oracleText: "Meteor Blast deals 4 damage to each of X targets.",
            layout: "normal",
        },
        expected: {
            name: "Meteor Blast",
            types: ["Sorcery"],
            manaCost: { X: "X", R: 3 },
            oracleText: "Meteor Blast deals 4 damage to each of X targets.",
            effects: [
                {
                    op: "forEach",
                    select: { set: "targets" },
                    effects: [
                        { op: "dealDamage", amount: 4, to: { ref: "$each" } },
                    ],
                },
            ],
            targetRequirement: { type: "any", count: "X" },
        },
    },
    {
        rule: "effect clause",
        card: {
            oracleId: "157813c8-af83-41b5-9ffb-4abd167c1bfc",
            name: "Firestorm",
            manaCost: "{R}",
            typeLine: "Instant",
            oracleText:
                "As an additional cost to cast this spell, discard X cards.\nFirestorm deals X damage to each of X targets.",
            layout: "normal",
        },
        expected: {
            name: "Firestorm",
            types: ["Instant"],
            additionalCosts: { discard: { count: "X" } },
            manaCost: { R: 1 },
            oracleText:
                "As an additional cost to cast this spell, discard X cards.\nFirestorm deals X damage to each of X targets.",
            effects: [
                {
                    op: "forEach",
                    select: { set: "targets" },
                    effects: [
                        {
                            op: "dealDamage",
                            amount: { X: true },
                            to: { ref: "$each" },
                        },
                    ],
                },
            ],
            targetRequirement: { type: "any", count: "X" },
        },
    },
    // CR 601.2c + CR 107.3 — "Return up to X target cards from your graveyard
    // …, where X is the number of <permanents> target opponent controls as you
    // cast this spell": a sweep over the announced graveyard cards
    // (`forEach { set: "targets", zone: "graveyard" }`), which the canned smoke
    // scenario refuses (a runtime-selected set).
    {
        rule: "effect clause",
        card: {
            oracleId: "7fcb8472-1e77-4dcd-b18f-8abf8806da08",
            name: "Reap",
            manaCost: "{1}{G}",
            typeLine: "Instant",
            oracleText:
                "Return up to X target cards from your graveyard to your hand, where X is the number of black permanents target opponent controls as you cast this spell.",
            layout: "normal",
        },
        expected: {
            name: "Reap",
            types: ["Instant"],
            manaCost: { X: 1, G: 1 },
            oracleText:
                "Return up to X target cards from your graveyard to your hand, where X is the number of black permanents target opponent controls as you cast this spell.",
            effects: [
                {
                    op: "forEach",
                    select: { set: "targets", zone: "graveyard" },
                    effects: [
                        {
                            op: "moveZone",
                            target: { ref: "$each" },
                            from: "graveyard",
                            to: "hand",
                        },
                    ],
                },
            ],
            targetRequirement: {
                type: "player",
                count: 1,
                controller: "opponent",
            },
            additionalTargetRequirements: [
                {
                    type: "card",
                    count: {
                        min: 0,
                        max: {
                            count: {
                                zone: "battlefield",
                                controller: { target: 0 },
                                filter: { color: "B" },
                            },
                        },
                    },
                    zone: "graveyard",
                    controller: "you",
                },
            ],
        },
    },
    // CR 301.5a / CR 115.10 — "put a +1/+1 counter on equipped creature" on
    // an Equipment's own triggered ability: the host is named by the text,
    // never announced, so `counters` acts on `{ ref: "$host" }`. Exhibits the
    // smoke skip the canned scenario raises for it — `counters` on a subject
    // it does not seed — so this fixture is the evidence the grammar emits
    // the host counter for every Equipment trigger printing it.
    {
        rule: "effect clause",
        card: {
            oracleId: "4af03564-1d1c-4582-9248-cfe9551bad30",
            name: "Ghost Lantern // Bind Spirit",
            manaCost: "{B} // {1}{B}",
            typeLine: "Artifact — Equipment // Instant — Adventure",
            oracleText: "",
            layout: "adventure",
            faces: [
                {
                    name: "Ghost Lantern",
                    manaCost: "{B}",
                    typeLine: "Artifact — Equipment",
                    oracleText:
                        "Whenever a creature you control dies, put a +1/+1 counter on equipped creature.\nEquip {1}",
                },
                {
                    name: "Bind Spirit",
                    manaCost: "{1}{B}",
                    typeLine: "Instant — Adventure",
                    oracleText:
                        "Return target creature card from your graveyard to your hand. (Then exile this card. You may cast the artifact later from exile.)",
                },
            ],
        },
        expected: {
            name: "Ghost Lantern",
            types: ["Artifact"],
            subtypes: ["Equipment"],
            manaCost: { B: 1 },
            oracleText:
                "Whenever a creature you control dies, put a +1/+1 counter on equipped creature.\nEquip {1}",
            activatedAbilities: [
                {
                    id: "ghost-lantern-equip",
                    oracleText: "Equip {1}",
                    cost: { mana: { generic: 1 } },
                    sorcerySpeedOnly: true,
                    targetRequirement: {
                        type: "Creature",
                        count: 1,
                        controller: "you",
                    },
                    useStack: true,
                    effects: [{ op: "attach", target: { target: 0 } }],
                },
            ],
            compiledTriggeredAbilities: [
                {
                    id: "ghost-lantern-trigger",
                    oracleText:
                        "Whenever a creature you control dies, put a +1/+1 counter on equipped creature.",
                    head: { kind: "died", scope: "yours" },
                    effects: [
                        {
                            op: "counters",
                            action: "add",
                            counter: "+1/+1",
                            target: { ref: "$host" },
                            count: 1,
                        },
                    ],
                },
            ],
            insetSpell: {
                kind: "adventure",
                name: "Bind Spirit",
                manaCost: { X: 1, B: 1 },
                types: ["Instant"],
                subtypes: ["Adventure"],
                oracleText:
                    "Return target creature card from your graveyard to your hand. (Then exile this card. You may cast the artifact later from exile.)",
                effects: [
                    { op: "moveZone", target: { target: 0 }, to: "hand" },
                ],
                targetRequirement: {
                    type: "Creature",
                    count: 1,
                    zone: "graveyard",
                    controller: "you",
                },
            },
        },
    },
    // CR 303.4b / CR 115.10 — "Enchanted creature gets +1/+0 until end of
    // turn" on an Aura's own activated ability: the host is named by the text,
    // never announced, so the pump acts on `{ ref: "$host" }` (issue #1341).
    // Exhibits the form the canned smoke scenario refuses — a `pump` on a
    // subject it does not seed (`$host` is neither a target slot nor the
    // seeded `$source`) — so this fixture is the evidence the grammar emits
    // the host pump the hand-written `$host` cards write (Umezawa's Jitte's
    // "+2/+2", sets/bok/colorless.cards.ts), for every Aura whose pump is a fixed
    // "+N/+M until end of turn" (issue #4303). A pump with another duration
    // is a different form and quarantines until it has a fixture of its own.
    {
        rule: "effect clause",
        card: {
            oracleId: "8603bf74-faab-4910-8e45-0f2e3b318efb",
            name: "Firebreathing",
            manaCost: "{R}",
            typeLine: "Enchantment — Aura",
            oracleText:
                "Enchant creature\n{R}: Enchanted creature gets +1/+0 until end of turn.",
            layout: "normal",
        },
        expected: {
            name: "Firebreathing",
            types: ["Enchantment"],
            subtypes: ["Aura"],
            manaCost: { R: 1 },
            oracleText:
                "Enchant creature\n{R}: Enchanted creature gets +1/+0 until end of turn.",
            activatedAbilities: [
                {
                    id: "firebreathing-ability",
                    oracleText:
                        "{R}: Enchanted creature gets +1/+0 until end of turn.",
                    cost: { mana: { R: 1 } },
                    useStack: true,
                    effects: [
                        {
                            op: "pump",
                            target: { ref: "$host" },
                            power: 1,
                            toughness: 0,
                            duration: { phase: "end-of-turn" },
                        },
                    ],
                },
            ],
            targetRequirement: { type: "Creature", count: 1 },
        },
    },
    // CR 303.4b / CR 613.1f — the keyword-grant twin: "Enchanted creature
    // gains vigilance until end of turn" is a `grantAbility` on `$host`.
    // Exhibits its own smoke skip (a different reason string than the pump's,
    // so a different form). The form hashes the granted keyword and the
    // duration, so this clears "gains vigilance until end of turn" only — every
    // other keyword quarantines until it has a fixture of its own (issue #4303).
    {
        rule: "effect clause",
        card: {
            oracleId: "e649614a-ff23-4234-92f4-6f564cbfe648",
            name: "Ocular Halo",
            manaCost: "{3}{U}",
            typeLine: "Enchantment — Aura",
            oracleText:
                'Enchant creature\nEnchanted creature has "{T}: Draw a card."\n{W}: Enchanted creature gains vigilance until end of turn.',
            layout: "normal",
        },
        expected: {
            name: "Ocular Halo",
            types: ["Enchantment"],
            subtypes: ["Aura"],
            manaCost: { X: 3, U: 1 },
            oracleText:
                'Enchant creature\nEnchanted creature has "{T}: Draw a card."\n{W}: Enchanted creature gains vigilance until end of turn.',
            activatedAbilities: [
                {
                    id: "ocular-halo-ability",
                    oracleText:
                        "{W}: Enchanted creature gains vigilance until end of turn.",
                    cost: { mana: { W: 1 } },
                    useStack: true,
                    effects: [
                        {
                            op: "grantAbility",
                            target: { ref: "$host" },
                            ability: "vigilance",
                            duration: { phase: "end-of-turn" },
                        },
                    ],
                },
            ],
            compiledStaticEffects: [
                {
                    kind: "activated-grant",
                    appliesTo: "host",
                    abilityId: "ocular-halo-granted",
                },
            ],
            grantTemplates: [
                {
                    id: "ocular-halo-granted",
                    oracleText: "{T}: Draw a card.",
                    cost: { tap: true },
                    useStack: true,
                    effects: [{ op: "draw", player: "controller", count: 1 }],
                },
            ],
            targetRequirement: { type: "Creature", count: 1 },
        },
    },
    // CR 701.24a + CR 121.1 — "Shuffle the cards from your hand into your
    // library, then draw that many cards": the whole hand moves into the
    // library, the library is shuffled, and as many cards are drawn as the
    // hand held. Exhibits the "whole-zone move binds its count" form and the
    // "draw reads a numeric binding" form: the canned smoke scenario seeds
    // neither the hand nor the count, so this fixture is the evidence that
    // the `bindCount` / `{ ref }` pair the grammar emits reads the hand's
    // size BEFORE the move (Winds of Change's hand-written `getHandSize`
    // capture, in the Effect Script's own vocabulary).
    {
        rule: "effect clause",
        card: {
            oracleId: "13a3f2c1-0454-4661-a462-542254f8360d",
            name: "Whirlpool Rider",
            manaCost: "{1}{U}",
            typeLine: "Creature — Merfolk",
            oracleText:
                "When this creature enters, shuffle the cards from your hand into your library, then draw that many cards.",
            power: "1",
            toughness: "1",
            layout: "normal",
        },
        expected: {
            name: "Whirlpool Rider",
            types: ["Creature"],
            subtypes: ["Merfolk"],
            manaCost: { X: 1, U: 1 },
            power: 1,
            toughness: 1,
            oracleText:
                "When this creature enters, shuffle the cards from your hand into your library, then draw that many cards.",
            compiledTriggeredAbilities: [
                {
                    id: "whirlpool-rider-trigger",
                    oracleText:
                        "When this creature enters, shuffle the cards from your hand into your library, then draw that many cards.",
                    head: { kind: "entered", scope: "self" },
                    effects: [
                        {
                            op: "moveZone",
                            player: "controller",
                            from: "hand",
                            to: "library",
                            bindCount: "$handSize1",
                        },
                        {
                            op: "libraryLook",
                            action: "shuffle",
                            player: "controller",
                        },
                        {
                            op: "draw",
                            player: "controller",
                            count: { ref: "$handSize1" },
                        },
                    ],
                },
            ],
        },
    },
    // CR 701.24a + CR 404.1 — "When this card is put into your graveyard from
    // your library, shuffle your graveyard into your library": the whole
    // graveyard moves into the library and the library is shuffled. Exhibits the
    // whole-zone move at a milled-self head: the canned smoke scenario models
    // no graveyard-to-library move, so this fixture is the evidence the
    // `moveZone` + `libraryLook` pair the grammar emits is Feldon's Cane's
    // hand-written composition.
    {
        rule: "effect clause",
        card: {
            oracleId: "bd5478df-3854-404b-8634-9debcef69b99",
            name: "Gaea's Blessing",
            manaCost: "{1}{G}",
            typeLine: "Sorcery",
            oracleText:
                "Target player shuffles up to three target cards from their graveyard into their library.\nDraw a card.\nWhen this card is put into your graveyard from your library, shuffle your graveyard into your library.",
            layout: "normal",
        },
        expected: {
            name: "Gaea's Blessing",
            types: ["Sorcery"],
            manaCost: { X: 1, G: 1 },
            oracleText:
                "Target player shuffles up to three target cards from their graveyard into their library.\nDraw a card.\nWhen this card is put into your graveyard from your library, shuffle your graveyard into your library.",
            compiledTriggeredAbilities: [
                {
                    id: "gaea-s-blessing-trigger",
                    oracleText:
                        "When this card is put into your graveyard from your library, shuffle your graveyard into your library.",
                    head: { kind: "library-to-graveyard" },
                    effects: [
                        {
                            op: "moveZone",
                            player: "controller",
                            from: "graveyard",
                            to: "library",
                        },
                        {
                            op: "libraryLook",
                            action: "shuffle",
                            player: "controller",
                        },
                    ],
                },
            ],
            effects: [
                {
                    op: "forEach",
                    select: { set: "targets", zone: "graveyard" },
                    effects: [
                        {
                            op: "moveZone",
                            target: { ref: "$each" },
                            from: "graveyard",
                            to: "library",
                        },
                    ],
                },
                { op: "libraryLook", action: "shuffle", player: { target: 0 } },
                { op: "draw", player: "controller", count: 1 },
            ],
            targetRequirement: { type: "player", count: 1 },
            additionalTargetRequirements: [
                {
                    type: "card",
                    count: { min: 0, max: 3 },
                    zone: "graveyard",
                    controller: "any",
                    zoneOwnerOfPriorPlayerTarget: true,
                },
            ],
        },
    },
    // CR 701.23a (search) + CR 701.20a (reveal) + CR 701.24a (shuffle) — "Search your library for a basic
    // land card, reveal it, put it into your hand, then shuffle": the
    // controller may find one basic land, shows it to every player, takes it,
    // and shuffles. Exhibits three card-dependent forms at once, which is why
    // the clause reaches no card without this row: the `choice` is sized at
    // RUNTIME (the canned generator cannot say how many basics the library
    // holds), the `reveal` reads a binding only that choice writes, and the
    // `moveZone` changes zones on an object the generator does not model.
    // Lay of the Land is the plainest printing of the form and the
    // enforced-Target card the gap held (issue #4305).
    {
        rule: "effect clause",
        card: {
            oracleId: "cedc52eb-66a6-4b43-87f1-9bb9f4d4871e",
            name: "Lay of the Land",
            manaCost: "{G}",
            typeLine: "Sorcery",
            oracleText:
                "Search your library for a basic land card, reveal it, put it into your hand, then shuffle.",
            layout: "normal",
        },
        expected: {
            name: "Lay of the Land",
            types: ["Sorcery"],
            manaCost: { G: 1 },
            oracleText:
                "Search your library for a basic land card, reveal it, put it into your hand, then shuffle.",
            effects: [
                {
                    op: "choice",
                    kind: "search-library",
                    player: "controller",
                    zone: "library",
                    filter: { type: "Land", supertype: "Basic" },
                    count: { min: 0, max: 1 },
                    prompt: "Search your library for a basic land card.",
                    bind: "$found1",
                },
                {
                    op: "reveal",
                    player: "controller",
                    cards: { ref: "$found1" },
                },
                {
                    op: "moveZone",
                    cards: { ref: "$found1" },
                    player: "controller",
                    from: "library",
                    to: "hand",
                },
                {
                    op: "libraryLook",
                    action: "shuffle",
                    player: "controller",
                },
            ],
        },
    },
    // CR 701.23d (search) + CR 701.20a (reveal) + CR 701.24a (shuffle) —
    // "Search your library for three cards and reveal them. Target opponent
    // chooses one. Put that card into your hand and the rest into your
    // graveyard. Then shuffle.": a quantity search, the opponent's pick from
    // the revealed pile, the split, the shuffle (issue #5254). Exhibits the
    // tutor's card-dependent forms: the opponent's `choice` reads a binding
    // only the search writes, and both `moveZone`s change zones on objects
    // the generator does not model. Intuition is the one printing.
    {
        rule: "effect clause",
        card: {
            oracleId: "3c9faba7-f2d3-4978-be94-020dc8003dc0",
            name: "Intuition",
            manaCost: "{2}{U}",
            typeLine: "Instant",
            oracleText:
                "Search your library for three cards and reveal them. Target opponent chooses one. Put that card into your hand and the rest into your graveyard. Then shuffle.",
            layout: "normal",
        },
        expected: {
            name: "Intuition",
            types: ["Instant"],
            manaCost: { X: 2, U: 1 },
            oracleText:
                "Search your library for three cards and reveal them. Target opponent chooses one. Put that card into your hand and the rest into your graveyard. Then shuffle.",
            effects: [
                {
                    op: "choice",
                    kind: "search-library",
                    player: "controller",
                    zone: "library",
                    count: 3,
                    prompt: "Search your library for three cards.",
                    bind: "$found1",
                },
                {
                    op: "reveal",
                    player: "controller",
                    cards: { ref: "$found1" },
                },
                {
                    op: "choice",
                    kind: "choose-library-card",
                    player: { target: 0 },
                    zoneOwnerId: "controller",
                    zone: "library",
                    candidates: [{ ref: "$found1" }],
                    count: 1,
                    prompt: "Choose one of the revealed cards. Its owner puts that card into their hand and the rest into their graveyard.",
                    bind: "$picked2",
                },
                {
                    op: "moveZone",
                    cards: { ref: "$picked2" },
                    player: "controller",
                    from: "library",
                    to: "hand",
                },
                {
                    op: "moveZone",
                    cards: { ref: "$found1" },
                    player: "controller",
                    from: "library",
                    to: "graveyard",
                },
                {
                    op: "libraryLook",
                    action: "shuffle",
                    player: "controller",
                },
            ],
            targetRequirement: {
                type: "player",
                count: 1,
                controller: "opponent",
            },
        },
    },
    // CR 701.23a + CR 701.23b (search, up to N, pairwise distinct) + CR 701.20a
    // (reveal) + CR 701.24a (shuffle) — "Search your library for up to four
    // cards with different names and reveal them. Target opponent chooses two
    // of those cards. Put the chosen cards into your graveyard and the rest
    // into your hand. Then shuffle.": Intuition's pile with `distinctBy` on
    // the search, a pick of two to the graveyard and the rest to hand (issue
    // #6475). Gifts Ungiven is the one printing.
    {
        rule: "effect clause",
        card: {
            oracleId: "58aec411-167d-4709-8560-793eaaed62c5",
            name: "Gifts Ungiven",
            manaCost: "{3}{U}",
            typeLine: "Instant",
            oracleText:
                "Search your library for up to four cards with different names and reveal them. Target opponent chooses two of those cards. Put the chosen cards into your graveyard and the rest into your hand. Then shuffle.",
            layout: "normal",
        },
        expected: {
            name: "Gifts Ungiven",
            types: ["Instant"],
            manaCost: { X: 3, U: 1 },
            oracleText:
                "Search your library for up to four cards with different names and reveal them. Target opponent chooses two of those cards. Put the chosen cards into your graveyard and the rest into your hand. Then shuffle.",
            effects: [
                {
                    op: "choice",
                    kind: "search-library",
                    player: "controller",
                    zone: "library",
                    count: { min: 0, max: 4 },
                    distinctBy: "name",
                    prompt: "Search your library for up to four cards with different names.",
                    bind: "$found1",
                },
                {
                    op: "reveal",
                    player: "controller",
                    cards: { ref: "$found1" },
                },
                {
                    op: "choice",
                    kind: "choose-library-card",
                    player: { target: 0 },
                    zoneOwnerId: "controller",
                    zone: "library",
                    candidates: [{ ref: "$found1" }],
                    count: 2,
                    prompt: "Choose two of the revealed cards. Its owner puts the chosen cards into their graveyard and the rest into their hand.",
                    bind: "$picked2",
                },
                {
                    op: "moveZone",
                    cards: { ref: "$picked2" },
                    player: "controller",
                    from: "library",
                    to: "graveyard",
                },
                {
                    op: "moveZone",
                    cards: { ref: "$found1" },
                    player: "controller",
                    from: "library",
                    to: "hand",
                },
                { op: "libraryLook", action: "shuffle", player: "controller" },
            ],
            targetRequirement: {
                type: "player",
                count: 1,
                controller: "opponent",
            },
        },
    },
    // CR 701.23a (search) + CR 701.20a (reveal) + CR 701.24a (shuffle) —
    // "Search your library for a creature card, reveal it, then shuffle and put
    // the card on top": the tutor-to-top. Exhibits the same three
    // card-dependent forms as the to-hand tutor (a runtime-sized `choice`, a
    // `reveal` reading its binding, a `moveZone` on an object the generator
    // does not model), the last one to `library-top` (issue #4554).
    {
        rule: "effect clause",
        card: {
            oracleId: "e8863518-0bfa-49c3-8c6e-6c9116a81051",
            name: "Worldly Tutor",
            manaCost: "{G}",
            typeLine: "Instant",
            oracleText:
                "Search your library for a creature card, reveal it, then shuffle and put the card on top.",
            layout: "normal",
        },
        expected: {
            name: "Worldly Tutor",
            types: ["Instant"],
            manaCost: { G: 1 },
            oracleText:
                "Search your library for a creature card, reveal it, then shuffle and put the card on top.",
            effects: [
                {
                    op: "choice",
                    kind: "search-library",
                    player: "controller",
                    zone: "library",
                    filter: { type: "Creature" },
                    count: { min: 0, max: 1 },
                    prompt: "Search your library for a creature card.",
                    bind: "$found1",
                },
                {
                    op: "reveal",
                    player: "controller",
                    cards: { ref: "$found1" },
                },
                {
                    op: "libraryLook",
                    action: "shuffle",
                    player: "controller",
                },
                {
                    op: "moveZone",
                    cards: { ref: "$found1" },
                    player: "controller",
                    from: "library",
                    to: "library-top",
                },
            ],
        },
    },
    // CR 701.23a (search) + CR 603.7a (delayed trigger) + CR 104.3e — the
    // to-hand tutor of a creature card of one COLOUR, then the Pact's delayed
    // upkeep payment (issue #8583). The runtime-sized `choice` over a coloured
    // creature filter is the card-dependent form no other fixture exhibits;
    // the delayed payment itself scenario-izes (Slaughter Pact reaches `ready`
    // without a row).
    {
        rule: "effect clause",
        card: {
            oracleId: "782dcbc4-5a11-42f5-b8d9-4572e36d45b3",
            name: "Summoner's Pact",
            manaCost: "{0}",
            typeLine: "Instant",
            oracleText:
                "Search your library for a green creature card, reveal it, put it into your hand, then shuffle.\nAt the beginning of your next upkeep, pay {2}{G}{G}. If you don't, you lose the game.",
            layout: "normal",
        },
        expected: {
            name: "Summoner's Pact",
            types: ["Instant"],
            manaCost: {},
            oracleText:
                "Search your library for a green creature card, reveal it, put it into your hand, then shuffle.\nAt the beginning of your next upkeep, pay {2}{G}{G}. If you don't, you lose the game.",
            effects: [
                {
                    op: "choice",
                    kind: "search-library",
                    player: "controller",
                    zone: "library",
                    filter: { type: "Creature", color: "G" },
                    count: { min: 0, max: 1 },
                    prompt: "Search your library for a green creature card.",
                    bind: "$found1",
                },
                {
                    op: "reveal",
                    player: "controller",
                    cards: { ref: "$found1" },
                },
                {
                    op: "moveZone",
                    cards: { ref: "$found1" },
                    player: "controller",
                    from: "library",
                    to: "hand",
                },
                { op: "libraryLook", action: "shuffle", player: "controller" },
                {
                    op: "delayedTrigger",
                    timing: "next-upkeep",
                    targetPlayer: "controller",
                    oracleText:
                        "At the beginning of your next upkeep, pay {2}{G}{G}. If you don't, you lose the game.",
                    effects: [
                        {
                            op: "mayPay",
                            player: "controller",
                            cost: { X: 2, G: 2 },
                            prompt: "Pay {2}{G}{G}?",
                            bind: "$paid2",
                        },
                        {
                            op: "if",
                            predicate: { not: { binding: "$paid2" } },
                            then: [{ op: "loseGame", player: "controller" }],
                        },
                    ],
                },
            ],
        },
    },
    // CR 701.23a (search) + CR 701.20a (reveal) + CR 701.24a (shuffle) —
    // "Search your library for an artifact or enchantment card, reveal it, then shuffle and put
    // that card on top": the tutor-to-top. Exhibits the same three
    // card-dependent forms as the to-hand tutor (a runtime-sized `choice`, a
    // `reveal` reading its binding, a `moveZone` on an object the generator
    // does not model), the last one to `library-top` (issue #4554).
    {
        rule: "effect clause",
        card: {
            oracleId: "c5229c17-b7be-4b05-b683-f2277edc4849",
            name: "Enlightened Tutor",
            manaCost: "{W}",
            typeLine: "Instant",
            oracleText:
                "Search your library for an artifact or enchantment card, reveal it, then shuffle and put that card on top.",
            layout: "normal",
        },
        expected: {
            name: "Enlightened Tutor",
            types: ["Instant"],
            manaCost: { W: 1 },
            oracleText:
                "Search your library for an artifact or enchantment card, reveal it, then shuffle and put that card on top.",
            effects: [
                {
                    op: "choice",
                    kind: "search-library",
                    player: "controller",
                    zone: "library",
                    filter: { type: ["Artifact", "Enchantment"] },
                    count: { min: 0, max: 1 },
                    prompt: "Search your library for an artifact or enchantment card.",
                    bind: "$found1",
                },
                {
                    op: "reveal",
                    player: "controller",
                    cards: { ref: "$found1" },
                },
                {
                    op: "libraryLook",
                    action: "shuffle",
                    player: "controller",
                },
                {
                    op: "moveZone",
                    cards: { ref: "$found1" },
                    player: "controller",
                    from: "library",
                    to: "library-top",
                },
            ],
        },
    },
    // CR 701.23a (search) + CR 110.5b + CR 701.24a (shuffle) — "Search your
    // library for a Forest or Plains card, put it onto the battlefield, then
    // shuffle": the dual-land fetch. Two card-dependent forms (a runtime-sized
    // `choice`, a `moveZone` on an object the generator does not model). A form
    // keeps the Op's string literals, so each subtype pair is its own form and
    // its own row (issue #4552).
    ...(
        [
            [
                "Windswept Heath",
                "29737a60-3ebd-40d9-b935-c4f54b90d45d",
                "a Forest or Plains",
                ["Forest", "Plains"],
            ],
            [
                "Wooded Foothills",
                "6587a463-a108-4854-b6d1-944e89b8c8a4",
                "a Mountain or Forest",
                ["Mountain", "Forest"],
            ],
            [
                "Flooded Strand",
                "f3c7af78-a77d-4134-82a2-a5ce84285a84",
                "a Plains or Island",
                ["Plains", "Island"],
            ],
            [
                "Bloodstained Mire",
                "fc0707c7-d504-4ccf-a0d2-3eb6e26e7a57",
                "a Swamp or Mountain",
                ["Swamp", "Mountain"],
            ],
            [
                "Polluted Delta",
                "ef86989d-ce80-4e55-aece-7d11710eeffa",
                "an Island or Swamp",
                ["Island", "Swamp"],
            ],
        ] as const
    ).map(([name, oracleId, what, subtype]): GoldenFixture => {
        const text = `{T}, Pay 1 life, Sacrifice this land: Search your library for ${what} card, put it onto the battlefield, then shuffle.`;
        return {
            rule: "effect clause",
            card: {
                oracleId,
                name,
                manaCost: "",
                typeLine: "Land",
                oracleText: text,
                layout: "normal",
            },
            expected: {
                name,
                types: ["Land"],
                oracleText: text,
                activatedAbilities: [
                    {
                        id: `${name.toLowerCase().replace(/ /g, "-")}-ability`,
                        oracleText: text,
                        cost: { tap: true, life: 1, sacrifice: true },
                        useStack: true,
                        effects: [
                            {
                                op: "choice",
                                kind: "search-library",
                                player: "controller",
                                zone: "library",
                                filter: { subtype: [...subtype] },
                                count: { min: 0, max: 1 },
                                prompt: `Search your library for ${what} card.`,
                                bind: "$found1",
                            },
                            {
                                op: "moveZone",
                                cards: { ref: "$found1" },
                                player: "controller",
                                from: "library",
                                to: "battlefield",
                            },
                            {
                                op: "libraryLook",
                                action: "shuffle",
                                player: "controller",
                            },
                        ],
                    },
                ],
            },
        };
    }),
    // CR 701.23a + CR 110.5b + CR 701.24a — "Search your library for a basic
    // land card, put that card onto the battlefield tapped, then shuffle": the
    // `moveZone` carries `tapped`, which is part of its skeleton (issue #4552).
    {
        rule: "effect clause",
        card: {
            oracleId: "e3afc704-220f-498f-9eaa-0821b17dc24c",
            name: "Sakura-Tribe Elder",
            manaCost: "{1}{G}",
            typeLine: "Creature — Snake Shaman",
            oracleText:
                "Sacrifice this creature: Search your library for a basic land card, put that card onto the battlefield tapped, then shuffle.",
            power: "1",
            toughness: "1",
            layout: "normal",
        },
        expected: {
            name: "Sakura-Tribe Elder",
            types: ["Creature"],
            subtypes: ["Snake", "Shaman"],
            manaCost: { G: 1, X: 1 },
            power: 1,
            toughness: 1,
            oracleText:
                "Sacrifice this creature: Search your library for a basic land card, put that card onto the battlefield tapped, then shuffle.",
            activatedAbilities: [
                {
                    id: "sakura-tribe-elder-ability",
                    oracleText:
                        "Sacrifice this creature: Search your library for a basic land card, put that card onto the battlefield tapped, then shuffle.",
                    cost: { sacrifice: true },
                    useStack: true,
                    effects: [
                        {
                            op: "choice",
                            kind: "search-library",
                            player: "controller",
                            zone: "library",
                            filter: { type: "Land", supertype: "Basic" },
                            count: { min: 0, max: 1 },
                            prompt: "Search your library for a basic land card.",
                            bind: "$found1",
                        },
                        {
                            op: "moveZone",
                            cards: { ref: "$found1" },
                            player: "controller",
                            from: "library",
                            to: "battlefield",
                            tapped: true,
                        },
                        {
                            op: "libraryLook",
                            action: "shuffle",
                            player: "controller",
                        },
                    ],
                },
            ],
        },
    },
    // CR 120.3 + CR 109.5 — "<self> deals N damage to each opponent and each
    // creature they control": the opponent-scoped recipient union, lowered to
    // the one no-target `dealDamageToEach` Op (both sets dealt the damage at
    // once) rather than a pair of sequential sweeps. Exhibits the form
    // `each-opponent-and-their-creatures` reads.
    {
        rule: "effect clause",
        card: {
            oracleId: "9097243a-39fa-4e18-8316-c0e57699c783",
            name: "Tectonic Hazard",
            manaCost: "{R}",
            typeLine: "Sorcery",
            oracleText:
                "Tectonic Hazard deals 1 damage to each opponent and each creature they control.",
            layout: "normal",
        },
        expected: {
            name: "Tectonic Hazard",
            types: ["Sorcery"],
            manaCost: { R: 1 },
            oracleText:
                "Tectonic Hazard deals 1 damage to each opponent and each creature they control.",
            effects: [
                {
                    op: "dealDamageToEach",
                    amount: 1,
                    creatures: { controller: "opponent" },
                    players: "opponent",
                },
            ],
        },
    },
    // CR 615.1a — "Prevent all combat damage that would be dealt to and dealt
    // by this creature this turn": a two-way shield on the ability's own
    // source, exhibiting the "preventDamage acts on $source" card-dependent
    // form.
    {
        rule: "effect clause",
        card: {
            oracleId: "12a8c546-d0d1-4c3d-bfca-c1e59cef349a",
            name: "Moonlight Geist",
            manaCost: "{2}{W}",
            typeLine: "Creature — Spirit",
            oracleText:
                "Flying\n{3}{W}: Prevent all combat damage that would be dealt to and dealt by this creature this turn.",
            power: "2",
            toughness: "1",
            layout: "normal",
        },
        expected: {
            name: "Moonlight Geist",
            types: ["Creature"],
            subtypes: ["Spirit"],
            manaCost: { X: 2, W: 1 },
            power: 2,
            toughness: 1,
            oracleText:
                "Flying\n{3}{W}: Prevent all combat damage that would be dealt to and dealt by this creature this turn.",
            staticAbilities: ["flying"],
            activatedAbilities: [
                {
                    id: "moonlight-geist-ability",
                    oracleText:
                        "{3}{W}: Prevent all combat damage that would be dealt to and dealt by this creature this turn.",
                    cost: { mana: { X: 3, W: 1 } },
                    useStack: true,
                    effects: [
                        {
                            op: "preventDamage",
                            mode: "combat-to-and-by",
                            target: { ref: "$source" },
                            duration: { phase: "end-of-turn" },
                        },
                    ],
                },
            ],
        },
    },
    // CR 613.1f (issue #2125) — "This creature loses defender until end of
    // turn": a single-keyword loss on the ability's own source, exhibiting the
    // "loseAbility acts on $source" card-dependent form. Defender is a
    // drawback keyword (CR 702.3b), so the loss is the controller's gain.
    {
        rule: "effect clause",
        card: {
            oracleId: "48f78611-13a7-4b5b-a52a-317ecf658ea3",
            name: "Torpid Moloch",
            manaCost: "{R}",
            typeLine: "Creature — Lizard",
            oracleText:
                "Defender (This creature can't attack.)\nSacrifice three lands: This creature loses defender until end of turn.",
            power: "3",
            toughness: "2",
            layout: "normal",
        },
        expected: {
            name: "Torpid Moloch",
            types: ["Creature"],
            subtypes: ["Lizard"],
            manaCost: { R: 1 },
            power: 3,
            toughness: 2,
            oracleText:
                "Defender (This creature can't attack.)\nSacrifice three lands: This creature loses defender until end of turn.",
            staticAbilities: ["defender"],
            activatedAbilities: [
                {
                    id: "torpid-moloch-ability",
                    oracleText:
                        "Sacrifice three lands: This creature loses defender until end of turn.",
                    cost: {
                        sacrificeFilter: { types: ["Land"] },
                        sacrificeFilterCount: 3,
                    },
                    useStack: true,
                    effects: [
                        {
                            op: "loseAbility",
                            target: { ref: "$source" },
                            ability: "defender",
                            duration: { phase: "end-of-turn" },
                        },
                    ],
                },
            ],
        },
    },
    // CR 509.3a + CR 613.1f — "When this creature blocks, it loses defender":
    // the self block head behind an INDEFINITE single-keyword loss on the
    // source (no duration, CR 611.2a), exhibiting the "loseAbility acts on
    // $source" card-dependent form without a duration.
    {
        rule: "trigger head",
        card: {
            oracleId: "5948381a-419d-4b8b-8ea2-ea623cb0d606",
            name: "Elder Land Wurm",
            manaCost: "{4}{W}{W}{W}",
            typeLine: "Creature — Dragon Wurm",
            oracleText:
                "Defender, trample\nWhen this creature blocks, it loses defender.",
            power: "5",
            toughness: "5",
            layout: "normal",
        },
        expected: {
            name: "Elder Land Wurm",
            types: ["Creature"],
            subtypes: ["Dragon", "Wurm"],
            manaCost: { X: 4, W: 3 },
            power: 5,
            toughness: 5,
            oracleText:
                "Defender, trample\nWhen this creature blocks, it loses defender.",
            staticAbilities: ["defender", "trample"],
            compiledTriggeredAbilities: [
                {
                    id: "elder-land-wurm-trigger",
                    oracleText: "When this creature blocks, it loses defender.",
                    head: { kind: "blocks" },
                    effects: [
                        {
                            op: "loseAbility",
                            target: { ref: "$source" },
                            ability: "defender",
                        },
                    ],
                },
            ],
        },
    },
    // CR 613.1f + CR 611.2c — "Permanents your opponents control lose hexproof
    // and indestructible until end of turn": a keyword pair lost by the
    // opponents' permanents (CR 109.5 + CR 102.2), one sweep fixed at
    // resolution holding a `loseAbility` per keyword, exhibiting the
    // "loseAbility acts on $each" card-dependent form.
    {
        rule: "effect clause",
        card: {
            oracleId: "8b27326f-e7b8-4a4d-b589-df459246d19a",
            name: "Shadowspear",
            manaCost: "{1}",
            typeLine: "Legendary Artifact — Equipment",
            oracleText:
                "Equipped creature gets +1/+1 and has trample and lifelink.\n{1}: Permanents your opponents control lose hexproof and indestructible until end of turn.\nEquip {2}",
            layout: "normal",
        },
        expected: {
            name: "Shadowspear",
            types: ["Artifact"],
            supertypes: ["Legendary"],
            subtypes: ["Equipment"],
            manaCost: { X: 1 },
            oracleText:
                "Equipped creature gets +1/+1 and has trample and lifelink.\n{1}: Permanents your opponents control lose hexproof and indestructible until end of turn.\nEquip {2}",
            activatedAbilities: [
                {
                    id: "shadowspear-ability",
                    oracleText:
                        "{1}: Permanents your opponents control lose hexproof and indestructible until end of turn.",
                    cost: { mana: { X: 1 } },
                    useStack: true,
                    effects: [
                        {
                            op: "forEach",
                            select: {
                                set: "permanents",
                                zone: "battlefield",
                                controller: "opponent",
                            },
                            effects: [
                                {
                                    op: "loseAbility",
                                    target: { ref: "$each" },
                                    ability: "hexproof",
                                    duration: { phase: "end-of-turn" },
                                },
                                {
                                    op: "loseAbility",
                                    target: { ref: "$each" },
                                    ability: "indestructible",
                                    duration: { phase: "end-of-turn" },
                                },
                            ],
                        },
                    ],
                },
                {
                    id: "shadowspear-equip",
                    oracleText: "Equip {2}",
                    cost: { mana: { generic: 2 } },
                    sorcerySpeedOnly: true,
                    targetRequirement: {
                        type: "Creature",
                        count: 1,
                        controller: "you",
                    },
                    useStack: true,
                    effects: [{ op: "attach", target: { target: 0 } }],
                },
            ],
            compiledStaticEffects: [
                { kind: "pt-buff", appliesTo: "host", power: 1, toughness: 1 },
                {
                    kind: "keyword-grant",
                    appliesTo: "host",
                    keyword: "trample",
                },
                {
                    kind: "keyword-grant",
                    appliesTo: "host",
                    keyword: "lifelink",
                },
            ],
        },
    },
    // CR 120.3 + CR 615.7 — the same two-set union under "prevent the next N
    // damage that would be dealt to <recipient> this turn": `preventDamage`'s
    // `to` mirrors `dealDamage`'s, so the same fan-out applies, this time
    // exhibiting the "preventDamage acts on $each" card-dependent form.
    {
        rule: "effect clause",
        card: {
            oracleId: "ed854708-5a65-4293-bebc-d7c639407ba5",
            name: "Kitsune Palliator",
            manaCost: "{2}{W}",
            typeLine: "Creature — Fox Cleric",
            oracleText:
                "{T}: Prevent the next 1 damage that would be dealt to each creature and each player this turn.",
            power: "0",
            toughness: "2",
            layout: "normal",
        },
        expected: {
            name: "Kitsune Palliator",
            types: ["Creature"],
            subtypes: ["Fox", "Cleric"],
            manaCost: { X: 2, W: 1 },
            power: 0,
            toughness: 2,
            oracleText:
                "{T}: Prevent the next 1 damage that would be dealt to each creature and each player this turn.",
            activatedAbilities: [
                {
                    id: "kitsune-palliator-ability",
                    oracleText:
                        "{T}: Prevent the next 1 damage that would be dealt to each creature and each player this turn.",
                    cost: { tap: true },
                    useStack: true,
                    effects: [
                        {
                            op: "forEach",
                            select: {
                                set: "permanents",
                                zone: "battlefield",
                                filter: { type: "Creature" },
                            },
                            effects: [
                                {
                                    op: "preventDamage",
                                    mode: "next-n",
                                    to: { ref: "$each" },
                                    amount: 1,
                                    duration: { phase: "end-of-turn" },
                                },
                            ],
                        },
                        {
                            op: "forEach",
                            select: { set: "players" },
                            effects: [
                                {
                                    op: "preventDamage",
                                    mode: "next-n",
                                    to: { player: { ref: "$each" } },
                                    amount: 1,
                                    duration: { phase: "end-of-turn" },
                                },
                            ],
                        },
                    ],
                },
            ],
        },
    },
    // CR 705.2 + CR 122.1 (issue #4537) — "flip a coin until you lose a flip.
    // Put a +1/+1 counter on this creature for each flip you won." The flips
    // are random bits the canned smoke scenario cannot fix, so this fixture is
    // the evidence that the series binds its wins and the counters read them.
    {
        rule: "coin-flip-until-loss",
        card: {
            oracleId: "ba7cc6be-e575-4592-ada7-bbad3ae2225b",
            name: "Crazed Firecat",
            manaCost: "{5}{R}{R}",
            typeLine: "Creature — Elemental Cat",
            oracleText:
                "When this creature enters, flip a coin until you lose a flip. Put a +1/+1 counter on this creature for each flip you won.",
            power: "4",
            toughness: "4",
            layout: "normal",
        },
        expected: {
            name: "Crazed Firecat",
            types: ["Creature"],
            subtypes: ["Elemental", "Cat"],
            manaCost: { X: 5, R: 2 },
            power: 4,
            toughness: 4,
            oracleText:
                "When this creature enters, flip a coin until you lose a flip. Put a +1/+1 counter on this creature for each flip you won.",
            compiledTriggeredAbilities: [
                {
                    id: "crazed-firecat-trigger",
                    oracleText:
                        "When this creature enters, flip a coin until you lose a flip. Put a +1/+1 counter on this creature for each flip you won.",
                    head: { kind: "entered", scope: "self" },
                    effects: [
                        {
                            op: "coinFlipSeries",
                            untilLoss: true,
                            bindWins: "$wins",
                        },
                        {
                            op: "counters",
                            action: "add",
                            counter: "+1/+1",
                            target: { ref: "$source" },
                            count: { ref: "$wins" },
                        },
                    ],
                },
            ],
        },
    },
    // CR 107.1c + CR 705.2 (issue #3813, ADR 0144) — "Choose a number. Flip
    // a coin that many times or until you lose a flip, whichever comes first.
    // If you win all the flips, draw two cards for each flip." Exhibits the
    // coin-flip series form: its flips are random bits the canned smoke
    // scenario cannot fix, so this fixture is the evidence that the series,
    // its "no flip lost" gate and its per-flip draw are the ones the
    // hand-written catalogue writes (Squee's Revenge also round-trips,
    // Guard C).
    {
        rule: "coin-flip-series",
        card: {
            oracleId: "3c9f3f26-339e-459e-9847-4e33aafb6f9b",
            name: "Squee's Revenge",
            manaCost: "{1}{U}{R}",
            typeLine: "Sorcery",
            oracleText:
                "Choose a number. Flip a coin that many times or until you lose a flip, whichever comes first. If you win all the flips, draw two cards for each flip.",
            layout: "normal",
        },
        expected: {
            name: "Squee's Revenge",
            types: ["Sorcery"],
            manaCost: { X: 1, U: 1, R: 1 },
            oracleText:
                "Choose a number. Flip a coin that many times or until you lose a flip, whichever comes first. If you win all the flips, draw two cards for each flip.",
            effects: [
                {
                    op: "chooseNumber",
                    player: "controller",
                    prompt: "Choose a number.",
                    bind: "$n",
                },
                {
                    op: "coinFlipSeries",
                    count: { ref: "$n" },
                    untilLoss: true,
                    bindFlips: "$flips",
                    bindLosses: "$losses",
                },
                {
                    op: "if",
                    predicate: {
                        left: { ref: "$losses" },
                        op: "lt",
                        right: 1,
                    },
                    then: [
                        {
                            op: "draw",
                            player: "controller",
                            count: {
                                scaled: {
                                    value: { ref: "$flips" },
                                    times: 2,
                                },
                            },
                        },
                    ],
                },
            ],
        },
    },
    // CR 110.2 + CR 608.2h (issue #4313) — "{self} deals N damage to that
    // creature's controller". Exhibits the "player parameter is a ref" form
    // twice over: the canned smoke scenario cannot know whom a snapshot or an
    // announced object's controller will be, so these fixtures are the evidence
    // that the recipient the grammar emits is right — the `bind` snapshot when
    // the earlier sentence removes the creature (Consign to the Pit), the live
    // `controllerOf` slot read when it stays (Blur of Blades).
    {
        rule: "effect clause",
        card: {
            oracleId: "b0c50079-5376-47ff-82c5-d52dbf49afdf",
            name: "Consign to the Pit",
            manaCost: "{5}{B}",
            typeLine: "Sorcery",
            oracleText:
                "Destroy target creature. Consign to the Pit deals 2 damage to that creature's controller.",
            layout: "normal",
        },
        expected: {
            name: "Consign to the Pit",
            types: ["Sorcery"],
            manaCost: { X: 5, B: 1 },
            oracleText:
                "Destroy target creature. Consign to the Pit deals 2 damage to that creature's controller.",
            effects: [
                { op: "destroy", target: { target: 0 }, bind: "$that1" },
                {
                    op: "dealDamage",
                    amount: 2,
                    to: { player: { ref: "$that1.controller" } },
                },
            ],
            targetRequirement: { type: "Creature", count: 1 },
        },
    },
    {
        rule: "effect clause",
        card: {
            oracleId: "65410f7a-c749-4b23-ad61-8a7136efcad2",
            name: "Blur of Blades",
            manaCost: "{1}{R}",
            typeLine: "Instant",
            oracleText:
                "Put a -1/-1 counter on target creature. Blur of Blades deals 2 damage to that creature's controller.",
            layout: "normal",
        },
        expected: {
            name: "Blur of Blades",
            types: ["Instant"],
            manaCost: { X: 1, R: 1 },
            oracleText:
                "Put a -1/-1 counter on target creature. Blur of Blades deals 2 damage to that creature's controller.",
            effects: [
                {
                    op: "counters",
                    action: "add",
                    counter: "-1/-1",
                    target: { target: 0 },
                    count: 1,
                },
                {
                    op: "dealDamage",
                    amount: 2,
                    to: { player: { controllerOf: { target: 0 } } },
                },
            ],
            targetRequirement: { type: "Creature", count: 1 },
        },
    },
    // CR 118.1 + CR 608.2h + CR 208.1 — "its power" where "its" is the source
    // its own cost sacrificed (Flame Elemental; Cinder Shade, Minotaur
    // Illusionist): the last-known power read off the cost snapshot as the
    // `sacrificed` value. The canned smoke scenario never pays a cost, so no
    // snapshot exists to read and the form would sit in quarantine without
    // evidence (issue #4317).
    {
        rule: "effect clause",
        card: {
            oracleId: "975226a4-2d03-4993-9337-cfd6595011bd",
            name: "Flame Elemental",
            manaCost: "{2}{R}{R}",
            typeLine: "Creature — Elemental",
            oracleText:
                "{R}, {T}, Sacrifice this creature: It deals damage equal to its power to target creature.",
            power: "3",
            toughness: "2",
            layout: "normal",
        },
        expected: {
            name: "Flame Elemental",
            types: ["Creature"],
            subtypes: ["Elemental"],
            manaCost: { X: 2, R: 2 },
            power: 3,
            toughness: 2,
            oracleText:
                "{R}, {T}, Sacrifice this creature: It deals damage equal to its power to target creature.",
            activatedAbilities: [
                {
                    id: "flame-elemental-ability",
                    oracleText:
                        "{R}, {T}, Sacrifice this creature: It deals damage equal to its power to target creature.",
                    cost: { mana: { R: 1 }, tap: true, sacrifice: true },
                    useStack: true,
                    effects: [
                        {
                            op: "dealDamage",
                            amount: { sacrificed: { read: "power" } },
                            to: { target: 0 },
                        },
                    ],
                    targetRequirement: { type: "Creature", count: 1 },
                },
            ],
        },
    },
    // CR 118.1 + CR 608.2h + CR 202.3 — "the exiled card's mana value" where
    // the card is the one the ability's own "Exile the top card of your
    // library" cost exiled (Phyrexian Devourer): read off the cost snapshot as
    // the `sacrificed` value. The canned smoke scenario never pays a cost, so
    // no snapshot exists to read and the form would sit in quarantine without
    // evidence (issue #5327).
    {
        rule: "effect clause",
        card: {
            oracleId: "28b1ed69-784c-4642-86c7-104792d5afc2",
            name: "Phyrexian Devourer",
            manaCost: "{6}",
            typeLine: "Artifact Creature — Phyrexian Construct",
            oracleText:
                "When this creature's power is 7 or greater, sacrifice it.\nExile the top card of your library: Put X +1/+1 counters on this creature, where X is the exiled card's mana value.",
            power: "1",
            toughness: "1",
            layout: "normal",
        },
        expected: {
            name: "Phyrexian Devourer",
            types: ["Artifact", "Creature"],
            subtypes: ["Phyrexian", "Construct"],
            manaCost: { X: 6 },
            power: 1,
            toughness: 1,
            oracleText:
                "When this creature's power is 7 or greater, sacrifice it.\nExile the top card of your library: Put X +1/+1 counters on this creature, where X is the exiled card's mana value.",
            activatedAbilities: [
                {
                    id: "phyrexian-devourer-ability",
                    oracleText:
                        "Exile the top card of your library: Put X +1/+1 counters on this creature, where X is the exiled card's mana value.",
                    cost: { exileTopOfLibrary: true },
                    useStack: true,
                    effects: [
                        {
                            op: "counters",
                            action: "add",
                            counter: "+1/+1",
                            target: { ref: "$source" },
                            count: { sacrificed: { read: "manaValue" } },
                        },
                    ],
                },
            ],
            compiledTriggeredAbilities: [
                {
                    id: "phyrexian-devourer-trigger",
                    oracleText:
                        "When this creature's power is 7 or greater, sacrifice it.",
                    head: { kind: "power-reached", atLeast: 7 },
                    effects: [{ op: "sacrifice", target: { ref: "$source" } }],
                },
            ],
        },
    },
    // CR 702.34a / 514.2 (issue #4756) — "<target instant or sorcery card in
    // your graveyard> gains flashback until end of turn. The flashback cost is
    // equal to its mana cost." Exhibits the "grants flashback to a
    // graveyard-card target" form: the canned smoke scenario seeds no
    // graveyard target, so this fixture is the evidence that the grant the
    // grammar emits is the one the hand-written catalogue writes (Snapcaster
    // Mage also round-trips, Guard C). One form for every slot: the triggered,
    // spell and activated sites lower the same `grantFlashback` on a
    // graveyard slot.
    {
        rule: "effect clause",
        card: {
            oracleId: "2bb2eda7-3b38-4c56-870f-c3218a1056f5",
            name: "Snapcaster Mage",
            manaCost: "{1}{U}",
            typeLine: "Creature — Human Wizard",
            oracleText:
                "Flash\nWhen this creature enters, target instant or sorcery card in your graveyard gains flashback until end of turn. The flashback cost is equal to its mana cost. (You may cast that card from your graveyard for its flashback cost. Then exile it.)",
            power: "2",
            toughness: "1",
            layout: "normal",
        },
        expected: {
            name: "Snapcaster Mage",
            types: ["Creature"],
            subtypes: ["Human", "Wizard"],
            manaCost: { X: 1, U: 1 },
            power: 2,
            toughness: 1,
            oracleText:
                "Flash\nWhen this creature enters, target instant or sorcery card in your graveyard gains flashback until end of turn. The flashback cost is equal to its mana cost. (You may cast that card from your graveyard for its flashback cost. Then exile it.)",
            staticAbilities: ["flash"],
            compiledTriggeredAbilities: [
                {
                    id: "snapcaster-mage-trigger",
                    oracleText:
                        "When this creature enters, target instant or sorcery card in your graveyard gains flashback until end of turn. The flashback cost is equal to its mana cost.",
                    head: { kind: "entered", scope: "self" },
                    targetRequirement: {
                        type: ["Instant", "Sorcery"],
                        count: 1,
                        zone: "graveyard",
                        controller: "you",
                    },
                    effects: [{ op: "grantFlashback", card: { target: 0 } }],
                },
            ],
        },
    },
    // CR 701.20a + CR 700.3 (issue #4524) — a pile division of a revealed
    // library window. Exhibits the "suspends for two different players' picks"
    // and "moves cards between zones" forms the canned smoke scenario cannot
    // run: this fixture is the evidence the Op the grammar emits is the one the
    // hand-written catalogue writes (Fact or Fiction round-trips, Guard C).
    {
        rule: "effect clause",
        card: {
            name: "Fact or Fiction",
            manaCost: "{3}{U}",
            typeLine: "Instant",
            oracleText:
                "Reveal the top five cards of your library. An opponent separates those cards into two piles. Put one pile into your hand and the other into your graveyard.",
            oracleId: "437b2dab-15e0-4b9a-a204-58622d37a3b3",
            layout: "normal",
        },
        expected: {
            name: "Fact or Fiction",
            types: ["Instant"],
            manaCost: {
                X: 3,
                U: 1,
            },
            oracleText:
                "Reveal the top five cards of your library. An opponent separates those cards into two piles. Put one pile into your hand and the other into your graveyard.",
            effects: [
                {
                    op: "divideIntoPiles",
                    objects: {
                        set: "library-top",
                        player: "controller",
                        count: 5,
                    },
                    divider: "opponent",
                    chooser: "controller",
                    dividePrompt: "Separate the revealed cards into two piles.",
                    pickPrompt:
                        "Choose a pile: it goes to your hand, the other to your graveyard.",
                    chosenBind: "$chosenPile",
                    otherBind: "$otherPile",
                    chosenEffect: [
                        {
                            op: "moveZone",
                            cards: {
                                ref: "$chosenPile",
                            },
                            player: "controller",
                            from: "library",
                            to: "hand",
                        },
                    ],
                    otherEffect: [
                        {
                            op: "moveZone",
                            cards: {
                                ref: "$otherPile",
                            },
                            player: "controller",
                            from: "library",
                            to: "graveyard",
                        },
                    ],
                },
            ],
        },
    },
    // CR 701.20a + CR 119.3 (issue #4524) — reveal the top card into hand, then
    // lose life equal to its mana value. Exhibits the "amount reads a selected
    // object's mana value" form the canned scenario cannot size; the output is
    // the hand-written Dark Confidant's (Guard C).
    {
        rule: "effect clause",
        card: {
            name: "Dark Confidant",
            manaCost: "{1}{B}",
            typeLine: "Creature — Human Wizard",
            oracleText:
                "At the beginning of your upkeep, reveal the top card of your library and put that card into your hand. You lose life equal to its mana value.",
            power: "2",
            toughness: "1",
            oracleId: "2068185c-1b50-47d0-aa3f-bf505d199428",
            layout: "normal",
        },
        expected: {
            name: "Dark Confidant",
            types: ["Creature"],
            subtypes: ["Human", "Wizard"],
            manaCost: {
                X: 1,
                B: 1,
            },
            power: 2,
            toughness: 1,
            oracleText:
                "At the beginning of your upkeep, reveal the top card of your library and put that card into your hand. You lose life equal to its mana value.",
            compiledTriggeredAbilities: [
                {
                    id: "dark-confidant-trigger",
                    oracleText:
                        "At the beginning of your upkeep, reveal the top card of your library and put that card into your hand. You lose life equal to its mana value.",
                    head: {
                        kind: "phase",
                        phase: "UPKEEP",
                        scope: "your",
                    },
                    effects: [
                        {
                            op: "digMatchingToHand",
                            player: "controller",
                            look: 1,
                            filter: {},
                            destination: "graveyard",
                            bind: "$revealed",
                        },
                        {
                            op: "loseLife",
                            player: "controller",
                            amount: {
                                manaValue: {
                                    of: {
                                        ref: "$revealed",
                                    },
                                },
                            },
                        },
                    ],
                },
            ],
        },
    },
    // CR 701.20a + CR 700.3 (issue #4524) — the caster separates, an opponent
    // chooses (`divider` and `chooser` swapped against Fact or Fiction). A
    // distinct card-dependent form: the smoke generator cannot run the
    // two-player pick either way.
    {
        rule: "effect clause",
        card: {
            name: "Steam Augury",
            manaCost: "{2}{U}{R}",
            typeLine: "Instant",
            oracleText:
                "Reveal the top five cards of your library and separate them into two piles. An opponent chooses one of those piles. Put that pile into your hand and the other into your graveyard.",
            oracleId: "0aa556a6-66aa-42f1-ba41-0001e10c20a4",
            layout: "normal",
        },
        expected: {
            name: "Steam Augury",
            types: ["Instant"],
            manaCost: {
                X: 2,
                U: 1,
                R: 1,
            },
            oracleText:
                "Reveal the top five cards of your library and separate them into two piles. An opponent chooses one of those piles. Put that pile into your hand and the other into your graveyard.",
            effects: [
                {
                    op: "divideIntoPiles",
                    objects: {
                        set: "library-top",
                        player: "controller",
                        count: 5,
                    },
                    divider: "controller",
                    chooser: "opponent",
                    dividePrompt: "Separate the revealed cards into two piles.",
                    pickPrompt:
                        "Choose a pile: it goes to the other player's hand, the rest to their graveyard.",
                    chosenBind: "$chosenPile",
                    otherBind: "$otherPile",
                    chosenEffect: [
                        {
                            op: "moveZone",
                            cards: {
                                ref: "$chosenPile",
                            },
                            player: "controller",
                            from: "library",
                            to: "hand",
                        },
                    ],
                    otherEffect: [
                        {
                            op: "moveZone",
                            cards: {
                                ref: "$otherPile",
                            },
                            player: "controller",
                            from: "library",
                            to: "graveyard",
                        },
                    ],
                },
            ],
        },
    },
    // CR 701.17a — "that player mills a card" at a damage head: the milled
    // player is the one the damage went to, `$event.damagedPlayer`, a binding
    // no canned board can conjure. Exhibits `mill` reading an event player.
    {
        rule: "effect clause",
        card: {
            oracleId: "13fb5413-0057-4022-84da-2c90ce065ed1",
            name: "Reef Pirates",
            manaCost: "{1}{U}{U}",
            typeLine: "Creature — Zombie Pirate",
            oracleText:
                "Whenever this creature deals damage to an opponent, that player mills a card.",
            power: "2",
            toughness: "2",
            layout: "normal",
        },
        expected: {
            name: "Reef Pirates",
            types: ["Creature"],
            subtypes: ["Zombie", "Pirate"],
            manaCost: {
                X: 1,
                U: 2,
            },
            power: 2,
            toughness: 2,
            oracleText:
                "Whenever this creature deals damage to an opponent, that player mills a card.",
            compiledTriggeredAbilities: [
                {
                    id: "reef-pirates-trigger",
                    oracleText:
                        "Whenever this creature deals damage to an opponent, that player mills a card.",
                    head: {
                        kind: "damage-dealt",
                        source: "self",
                        recipient: "opponent",
                    },
                    effects: [
                        {
                            op: "mill",
                            player: {
                                ref: "$event.damagedPlayer",
                            },
                            count: 1,
                        },
                    ],
                },
            ],
        },
    },
    // CR 701.17a — "that player mills a card" at an each-upkeep head: the
    // milled player is whoever's upkeep it is, `$event.activePlayerId`.
    // Exhibits `mill` reading the active-player binding.
    {
        rule: "effect clause",
        card: {
            oracleId: "ab050d55-a47d-4880-b65a-29f562773d7a",
            name: "Worry Beads",
            manaCost: "{3}",
            typeLine: "Artifact",
            oracleText:
                "At the beginning of each player's upkeep, that player mills a card.",
            layout: "normal",
        },
        expected: {
            name: "Worry Beads",
            types: ["Artifact"],
            manaCost: {
                X: 3,
            },
            oracleText:
                "At the beginning of each player's upkeep, that player mills a card.",
            compiledTriggeredAbilities: [
                {
                    id: "worry-beads-trigger",
                    oracleText:
                        "At the beginning of each player's upkeep, that player mills a card.",
                    head: {
                        kind: "phase",
                        phase: "UPKEEP",
                        scope: "each",
                    },
                    effects: [
                        {
                            op: "mill",
                            player: {
                                ref: "$event.activePlayerId",
                            },
                            count: 1,
                        },
                    ],
                },
            ],
        },
    },
    // CR 701.44a — "it explores": the exploring permanent is the ability's own
    // source (`$source`), which the canned generator cannot model; the Op
    // carries its own permanent test. Exhibits `explore` acting on the source.
    {
        rule: "effect clause",
        card: {
            oracleId: "5007425e-a626-46f7-ab7d-777af97ee724",
            name: "Emperor's Vanguard",
            manaCost: "{3}{G}",
            typeLine: "Creature — Human Scout",
            oracleText:
                "Whenever this creature deals combat damage to a player, it explores. (Reveal the top card of your library. Put that card into your hand if it's a land. Otherwise, put a +1/+1 counter on this creature, then put the card back or put it into your graveyard.)",
            power: "4",
            toughness: "3",
            layout: "normal",
        },
        expected: {
            name: "Emperor's Vanguard",
            types: ["Creature"],
            subtypes: ["Human", "Scout"],
            manaCost: {
                X: 3,
                G: 1,
            },
            power: 4,
            toughness: 3,
            oracleText:
                "Whenever this creature deals combat damage to a player, it explores. (Reveal the top card of your library. Put that card into your hand if it's a land. Otherwise, put a +1/+1 counter on this creature, then put the card back or put it into your graveyard.)",
            compiledTriggeredAbilities: [
                {
                    id: "emperor-s-vanguard-trigger",
                    oracleText:
                        "Whenever this creature deals combat damage to a player, it explores.",
                    head: {
                        kind: "combat-damage-to-player",
                    },
                    effects: [
                        {
                            op: "explore",
                            target: {
                                ref: "$source",
                            },
                        },
                    ],
                },
            ],
        },
    },
    // CR 201.4 + CR 701.9a — "Choose a nonland card name. Target player reveals
    // their hand and discards all cards with that name": exhibits `nameCard`
    // and the discard that reads its pick back as a `$named` name filter, a
    // runtime binding the canned smoke scenario cannot build (issue #4528).
    {
        rule: "effect clause",
        card: {
            oracleId: "018107d1-ebf7-4657-bc91-c8374af55cc5",
            name: "Cabal Therapy",
            manaCost: "{B}",
            typeLine: "Sorcery",
            oracleText:
                "Choose a nonland card name. Target player reveals their hand and discards all cards with that name.\nFlashback—Sacrifice a creature. (You may cast this card from your graveyard for its flashback cost. Then exile it.)",
            layout: "normal",
        },
        expected: {
            name: "Cabal Therapy",
            types: ["Sorcery"],
            manaCost: { B: 1 },
            oracleText:
                "Choose a nonland card name. Target player reveals their hand and discards all cards with that name.\nFlashback—Sacrifice a creature. (You may cast this card from your graveyard for its flashback cost. Then exile it.)",
            effects: [
                {
                    op: "nameCard",
                    player: "controller",
                    prompt: "Choose a nonland card name.",
                    bind: "$named",
                    nameRestriction: "no-land",
                },
                { op: "reveal", player: { target: 0 }, zone: "hand" },
                {
                    op: "discard",
                    player: { target: 0 },
                    filter: { name: { ref: "$named" } },
                },
            ],
            targetRequirement: { type: "player", count: 1 },
            flashback: { sacrifice: { types: ["Creature"] } },
        },
    },
    // CR 201.4 + CR 701.20a — "Choose a card name other than a basic land card
    // name. Reveal the top seven cards ... put all of them with that name into
    // your hand. Exile the rest.": exhibits `nameCard` read back by
    // `digMatchingToHand`'s `$named` filter (issue #4528).
    {
        rule: "effect clause",
        card: {
            oracleId: "308b49ad-ebab-41c4-9e09-44202549bafc",
            name: "Desperate Research",
            manaCost: "{1}{B}",
            typeLine: "Sorcery",
            oracleText:
                "Choose a card name other than a basic land card name. Reveal the top seven cards of your library and put all of them with that name into your hand. Exile the rest.",
            layout: "normal",
        },
        expected: {
            name: "Desperate Research",
            types: ["Sorcery"],
            manaCost: { X: 1, B: 1 },
            oracleText:
                "Choose a card name other than a basic land card name. Reveal the top seven cards of your library and put all of them with that name into your hand. Exile the rest.",
            effects: [
                {
                    op: "nameCard",
                    player: "controller",
                    prompt: "Choose a card name other than a basic land card name.",
                    bind: "$named",
                    nameRestriction: "no-basic-land",
                },
                {
                    op: "digMatchingToHand",
                    player: "controller",
                    look: 7,
                    filter: { name: { ref: "$named" } },
                    destination: "exile",
                },
            ],
        },
    },
    // CR 107.3f (issue #4529) — "You may pay {X}. If you do, <effect>": the
    // controller nominates X as the payment is made and the payoff reads the
    // amount paid. Exhibits the "numeric ref to a runtime snapshot" form: the
    // canned smoke scenario cannot choose a payment, so this fixture is the
    // evidence that the `payVariableMana` + `ref` shape the grammar emits is
    // the one the hand-written catalogue writes (Decree of Justice).
    {
        rule: "effect clause",
        card: {
            oracleId: "87a4caa4-cb08-4a0c-b57a-d6d8474b1f5e",
            name: "Vigil for the Lost",
            manaCost: "{3}{W}",
            typeLine: "Enchantment",
            oracleText:
                "Whenever a creature you control dies, you may pay {X}. If you do, you gain X life.",
            layout: "normal",
        },
        expected: {
            name: "Vigil for the Lost",
            types: ["Enchantment"],
            manaCost: { X: 3, W: 1 },
            oracleText:
                "Whenever a creature you control dies, you may pay {X}. If you do, you gain X life.",
            compiledTriggeredAbilities: [
                {
                    id: "vigil-for-the-lost-trigger",
                    oracleText:
                        "Whenever a creature you control dies, you may pay {X}. If you do, you gain X life.",
                    head: { kind: "died", scope: "yours" },
                    effects: [
                        {
                            op: "payVariableMana",
                            player: "controller",
                            prompt: "You may pay {X}. If you do, you gain X life",
                            bind: "$paid1",
                        },
                        {
                            op: "gainLife",
                            player: "controller",
                            amount: { ref: "$paid1" },
                        },
                    ],
                },
            ],
        },
    },
    // CR 118.12 + CR 506.2 + CR 510.1c (issue #6205) — "you may pay {R}. If you do, destroy target artifact defending player controls and this creature assigns no combat damage this turn": a fixed mana `mayPay` gating a destroy and the source's own assignment suppression, the `$source` subject the canned generator does not model.
    {
        rule: "effect clause",
        card: {
            name: "Goblin Vandal",
            manaCost: "{R}",
            typeLine: "Creature — Goblin Rogue",
            oracleText:
                "Whenever this creature attacks and isn't blocked, you may pay {R}. If you do, destroy target artifact defending player controls and this creature assigns no combat damage this turn.",
            power: "1",
            toughness: "1",
            oracleId: "50bebbb9-01b7-4eb6-8efd-307c9bcd2517",
            layout: "normal",
        },
        expected: {
            name: "Goblin Vandal",
            types: ["Creature"],
            subtypes: ["Goblin", "Rogue"],
            manaCost: { R: 1 },
            power: 1,
            toughness: 1,
            oracleText:
                "Whenever this creature attacks and isn't blocked, you may pay {R}. If you do, destroy target artifact defending player controls and this creature assigns no combat damage this turn.",
            compiledTriggeredAbilities: [
                {
                    id: "goblin-vandal-trigger",
                    oracleText:
                        "Whenever this creature attacks and isn't blocked, you may pay {R}. If you do, destroy target artifact defending player controls and this creature assigns no combat damage this turn.",
                    head: { kind: "attacks-unblocked" },
                    targetRequirement: {
                        type: "Artifact",
                        count: 1,
                        controller: "opponent",
                    },
                    effects: [
                        {
                            op: "mayPay",
                            player: "controller",
                            cost: { R: 1 },
                            prompt: "You may pay {R}. If you do, destroy target artifact defending player controls and this creature assigns no combat damage this turn",
                            bind: "$paid1",
                        },
                        {
                            op: "if",
                            predicate: { binding: "$paid1" },
                            then: [
                                { op: "destroy", target: { target: 0 } },
                                {
                                    op: "markAssignsNoCombatDamage",
                                    target: { ref: "$source" },
                                },
                            ],
                        },
                    ],
                },
            ],
        },
    },
    // CR 106.1 + CR 608.2c — Cabal Ritual: exhibits the `if` Op's runtime "left" amount (a graveyard count), the card-dependent skip its threshold would otherwise quarantine on (issue #4541).
    {
        rule: "add mana instead if count",
        card: {
            oracleId: "5b5bf1fa-6502-4790-b66b-f0f8504ebc7c",
            name: "Cabal Ritual",
            manaCost: "{1}{B}",
            typeLine: "Instant",
            oracleText:
                "Add {B}{B}{B}.\nThreshold — Add {B}{B}{B}{B}{B} instead if there are seven or more cards in your graveyard.",
            layout: "normal",
        },
        expected: {
            name: "Cabal Ritual",
            types: ["Instant"],
            manaCost: { X: 1, B: 1 },
            oracleText:
                "Add {B}{B}{B}.\nThreshold — Add {B}{B}{B}{B}{B} instead if there are seven or more cards in your graveyard.",
            effects: [
                {
                    op: "if",
                    predicate: {
                        left: {
                            count: {
                                zone: "graveyard",
                                controller: "controller",
                            },
                        },
                        op: "ge",
                        right: 7,
                    },
                    then: [{ op: "addMana", mana: { B: 5 } }],
                    else: [{ op: "addMana", mana: { B: 3 } }],
                },
            ],
        },
    },
    // CR 610.3 / ADR 0028 (issue #4526) — "exile <target> until this
    // permanent leaves the battlefield". Exhibits the "return only observable
    // after an exile armed a bundle" form: the canned smoke scenario has no
    // bundle to return, so this fixture is the evidence that the pair the
    // grammar emits — the arming exile and the synthesized, bundle-gated
    // departure trigger — is the one the hand-written catalogue writes
    // (Banishing Light's own hand-written twin). The printed CR 607.2a pair
    // (Journey to Nowhere) is refused, not fixtured: it has no duration, and
    // `exileWithAttachments` applies CR 610.3b (`linkExile.ts`).
    {
        rule: "effect clause",
        card: {
            name: "Banishing Light",
            manaCost: "{2}{W}",
            typeLine: "Enchantment",
            oracleText:
                "When this enchantment enters, exile target nonland permanent an opponent controls until this enchantment leaves the battlefield.",
            oracleId: "f28b21a6-f7ce-437a-8c5b-0423cb55cefb",
            layout: "normal",
        },
        expected: {
            name: "Banishing Light",
            types: ["Enchantment"],
            manaCost: { X: 2, W: 1 },
            oracleText:
                "When this enchantment enters, exile target nonland permanent an opponent controls until this enchantment leaves the battlefield.",
            compiledTriggeredAbilities: [
                {
                    id: "banishing-light-trigger",
                    oracleText:
                        "When this enchantment enters, exile target nonland permanent an opponent controls until this enchantment leaves the battlefield.",
                    head: { kind: "entered", scope: "self" },
                    targetRequirement: {
                        type: [
                            "Artifact",
                            "Battle",
                            "Creature",
                            "Enchantment",
                            "Land",
                            "Planeswalker",
                        ],
                        count: 1,
                        excludeTypes: ["Land"],
                        controller: "opponent",
                    },
                    effects: [
                        { op: "exileWithAttachments", target: { target: 0 } },
                    ],
                },
                {
                    id: "banishing-light-trigger-2",
                    oracleText:
                        "When Banishing Light leaves the battlefield, return the exiled card to the battlefield under its owner's control.",
                    head: { kind: "left", scope: "self" },
                    condition: { kind: "holds-exile-bundle" },
                    effects: [{ op: "returnExiledForSource" }],
                },
            ],
        },
    },
    // CR 607.2a + CR 400.7 — the PRINTED linked pair, return to hand: the enters
    // trigger's exile instruction is stamped `linkToSource` by the card pass
    // (`linkExile.ts`) and the leaves trigger returns `exiledWithSource` to the
    // owner's hand. The canned smoke scenario cannot stage a hand exile and a
    // later departure, so this fixture is the evidence that the pair the grammar
    // emits is the one the hand-written catalogue writes (Tidehollow Sculler).
    {
        rule: "effect clause",
        card: {
            oracleId: "fb46b300-8a39-40d2-8bc7-31b90c822e22",
            name: "Mesmeric Fiend",
            manaCost: "{1}{B}",
            typeLine: "Creature — Nightmare Horror",
            oracleText:
                "When this creature enters, target opponent reveals their hand and you choose a nonland card from it. Exile that card.\nWhen this creature leaves the battlefield, return the exiled card to its owner's hand.",
            power: "1",
            toughness: "1",
            layout: "normal",
        },
        expected: {
            name: "Mesmeric Fiend",
            types: ["Creature"],
            subtypes: ["Nightmare", "Horror"],
            manaCost: { X: 1, B: 1 },
            power: 1,
            toughness: 1,
            oracleText:
                "When this creature enters, target opponent reveals their hand and you choose a nonland card from it. Exile that card.\nWhen this creature leaves the battlefield, return the exiled card to its owner's hand.",
            compiledTriggeredAbilities: [
                {
                    id: "mesmeric-fiend-trigger",
                    oracleText:
                        "When this creature enters, target opponent reveals their hand and you choose a nonland card from it. Exile that card.",
                    head: { kind: "entered", scope: "self" },
                    targetRequirement: {
                        type: "player",
                        count: 1,
                        controller: "opponent",
                    },
                    effects: [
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
                            bind: "$picked1",
                        },
                        {
                            op: "moveZone",
                            cards: { ref: "$picked1" },
                            player: { target: 0 },
                            from: "hand",
                            to: "exile",
                            linkToSource: true,
                        },
                    ],
                },
                {
                    id: "mesmeric-fiend-trigger-2",
                    oracleText:
                        "When this creature leaves the battlefield, return the exiled card to its owner's hand.",
                    head: { kind: "left", scope: "self" },
                    effects: [
                        {
                            op: "moveZone",
                            target: { exiledWithSource: true },
                            to: "hand",
                        },
                    ],
                },
            ],
        },
    },
    // CR 607.2a + CR 608.2h — the PRINTED linked pair, read instead of moved:
    // the card pass (`linkExile.ts`, `captureLinkedExile`) binds the enters
    // trigger's one `exile` and hands that snapshot to the source
    // (`captureBinding`); the leaves trigger restores it
    // (`recallCapturedBinding`) and the exiled card's OWNER creates an X/X
    // token sized by its mana value. The canned smoke scenario cannot stage two
    // resolutions of one source nor a ref-player creator, so this fixture is
    // the evidence that the pair the grammar emits is the one the hand-written
    // catalogue writes.
    {
        rule: "linked exile token",
        card: {
            oracleId: "d90af00a-d322-4265-9954-7b1e80702e18",
            name: "Skyclave Apparition",
            manaCost: "{1}{W}{W}",
            typeLine: "Creature — Kor Spirit",
            oracleText:
                "When this creature enters, exile up to one target nonland, nontoken permanent you don't control with mana value 4 or less.\nWhen this creature leaves the battlefield, the exiled card's owner creates an X/X blue Illusion creature token, where X is the mana value of the exiled card.",
            power: "2",
            toughness: "2",
            layout: "normal",
        },
        expected: {
            name: "Skyclave Apparition",
            types: ["Creature"],
            subtypes: ["Kor", "Spirit"],
            manaCost: { X: 1, W: 2 },
            power: 2,
            toughness: 2,
            oracleText:
                "When this creature enters, exile up to one target nonland, nontoken permanent you don't control with mana value 4 or less.\nWhen this creature leaves the battlefield, the exiled card's owner creates an X/X blue Illusion creature token, where X is the mana value of the exiled card.",
            compiledTriggeredAbilities: [
                {
                    id: "skyclave-apparition-trigger",
                    oracleText:
                        "When this creature enters, exile up to one target nonland, nontoken permanent you don't control with mana value 4 or less.",
                    head: { kind: "entered", scope: "self" },
                    targetRequirement: {
                        type: [
                            "Artifact",
                            "Battle",
                            "Creature",
                            "Enchantment",
                            "Land",
                            "Planeswalker",
                        ],
                        count: { min: 0, max: 1 },
                        excludeTypes: ["Land"],
                        mvFilter: { max: 4 },
                        isToken: false,
                        controller: "opponent",
                    },
                    effects: [
                        {
                            op: "exile",
                            target: { target: 0 },
                            bind: "$exiled",
                        },
                        { op: "captureBinding", ref: "$exiled" },
                    ],
                },
                {
                    id: "skyclave-apparition-trigger-2",
                    oracleText:
                        "When this creature leaves the battlefield, the exiled card's owner creates an X/X blue Illusion creature token, where X is the mana value of the exiled card.",
                    head: { kind: "left", scope: "self" },
                    effects: [
                        { op: "recallCapturedBinding", bind: "$exiled" },
                        {
                            op: "createToken",
                            token: {
                                name: "Illusion",
                                types: ["Creature"],
                                subtypes: ["Illusion"],
                                power: { ref: "$exiled.manaValue" },
                                toughness: { ref: "$exiled.manaValue" },
                                colors: ["U"],
                            },
                            controller: { ref: "$exiled.owner" },
                        },
                    ],
                },
            ],
        },
    },
    // CR 607.2a + CR 110.2a — the PRINTED linked pair, the whole pile back to
    // the battlefield: the activated `exile` is stamped `linkToSource` by the
    // card pass (`linkExile.ts`) and the leaves trigger returns every card
    // stamped with this source, each under its owner's control, as one event.
    // The canned smoke scenario cannot stage a linked exile pile and a later
    // departure, so this fixture is the evidence for the form (Parallax Tide
    // prints the same pair over lands).
    {
        rule: "effect clause",
        card: {
            oracleId: "0accfb04-bc8b-4cab-997a-2337ac42db8f",
            name: "Parallax Wave",
            manaCost: "{2}{W}{W}",
            typeLine: "Enchantment",
            oracleText:
                "Fading 5 (This enchantment enters with five fade counters on it. At the beginning of your upkeep, remove a fade counter from it. If you can't, sacrifice it.)\nRemove a fade counter from this enchantment: Exile target creature.\nWhen this enchantment leaves the battlefield, each player returns to the battlefield all cards they own exiled with it.",
            layout: "normal",
        },
        expected: {
            name: "Parallax Wave",
            types: ["Enchantment"],
            manaCost: { X: 2, W: 2 },
            oracleText:
                "Fading 5 (This enchantment enters with five fade counters on it. At the beginning of your upkeep, remove a fade counter from it. If you can't, sacrifice it.)\nRemove a fade counter from this enchantment: Exile target creature.\nWhen this enchantment leaves the battlefield, each player returns to the battlefield all cards they own exiled with it.",
            staticAbilities: ["fading 5"],
            activatedAbilities: [
                {
                    id: "parallax-wave-ability",
                    oracleText:
                        "Remove a fade counter from this enchantment: Exile target creature.",
                    cost: { removeCounter: { type: "fade", count: 1 } },
                    useStack: true,
                    effects: [
                        {
                            op: "exile",
                            target: { target: 0 },
                            linkToSource: true,
                        },
                    ],
                    targetRequirement: { type: "Creature", count: 1 },
                },
            ],
            compiledTriggeredAbilities: [
                {
                    id: "parallax-wave-trigger",
                    oracleText:
                        "When this enchantment leaves the battlefield, each player returns to the battlefield all cards they own exiled with it.",
                    head: { kind: "left", scope: "self" },
                    effects: [
                        {
                            op: "forEach",
                            select: { set: "exiledWithSource" },
                            simultaneous: true,
                            effects: [
                                {
                                    op: "moveZone",
                                    target: { ref: "$each" },
                                    from: "exile",
                                    to: "battlefield",
                                },
                            ],
                        },
                    ],
                },
            ],
        },
    },
    // CR 603.6c + CR 400.7e — "When this Aura is put into a graveyard from the
    // battlefield, return it to its owner's hand": the source's own exit to a
    // graveyard (`left-to-graveyard`, scope `self`), and `$source` naming the card
    // it became there. Exhibits the `moveZone` of a card in a graveyard, which the
    // canned smoke scenario cannot stage (issue #4546).
    {
        rule: "trigger head",
        card: {
            oracleId: "9d2d6479-531c-4ce1-b52b-00e36fa63b64",
            name: "Rancor",
            manaCost: "{G}",
            typeLine: "Enchantment — Aura",
            oracleText:
                "Enchant creature\nEnchanted creature gets +2/+0 and has trample.\nWhen this Aura is put into a graveyard from the battlefield, return it to its owner's hand.",
            layout: "normal",
        },
        expected: {
            name: "Rancor",
            types: ["Enchantment"],
            subtypes: ["Aura"],
            manaCost: { G: 1 },
            oracleText:
                "Enchant creature\nEnchanted creature gets +2/+0 and has trample.\nWhen this Aura is put into a graveyard from the battlefield, return it to its owner's hand.",
            compiledTriggeredAbilities: [
                {
                    id: "rancor-trigger",
                    oracleText:
                        "When this Aura is put into a graveyard from the battlefield, return it to its owner's hand.",
                    head: { kind: "left-to-graveyard", scope: "self" },
                    effects: [
                        {
                            op: "moveZone",
                            target: { ref: "$source" },
                            to: "hand",
                        },
                    ],
                },
            ],
            compiledStaticEffects: [
                { kind: "pt-buff", appliesTo: "host", power: 2, toughness: 0 },
                {
                    kind: "keyword-grant",
                    appliesTo: "host",
                    keyword: "trample",
                },
            ],
            targetRequirement: { type: "Creature", count: 1 },
        },
    },
    // CR 603.6c + CR 404.1 + CR 603.2 — "Whenever a spell or ability an opponent
    // controls causes a land to be put into your graveyard from the battlefield,
    // return that card to the battlefield": a land owned by the controller, put
    // into their graveyard by an opponent's spell or ability, and `$event.card`
    // naming the card it became. Exhibits the graveyard → battlefield `moveZone`
    // the canned smoke scenario cannot stage (issue #4546).
    {
        rule: "trigger head",
        card: {
            oracleId: "b18e773c-611b-4c18-8b2d-8d3a7e5ddc93",
            name: "Sacred Ground",
            manaCost: "{1}{W}",
            typeLine: "Enchantment",
            oracleText:
                "Whenever a spell or ability an opponent controls causes a land to be put into your graveyard from the battlefield, return that card to the battlefield.",
            layout: "normal",
        },
        expected: {
            name: "Sacred Ground",
            types: ["Enchantment"],
            manaCost: { X: 1, W: 1 },
            oracleText:
                "Whenever a spell or ability an opponent controls causes a land to be put into your graveyard from the battlefield, return that card to the battlefield.",
            compiledTriggeredAbilities: [
                {
                    id: "sacred-ground-trigger",
                    oracleText:
                        "Whenever a spell or ability an opponent controls causes a land to be put into your graveyard from the battlefield, return that card to the battlefield.",
                    head: {
                        kind: "left-to-graveyard",
                        scope: "any",
                        filter: { types: ["Land"] },
                        ownedBy: "you",
                        causedBy: "opponent",
                    },
                    effects: [
                        {
                            op: "moveZone",
                            target: { ref: "$event.card" },
                            to: "battlefield",
                        },
                    ],
                },
            ],
        },
    },
    // CR 603.2 + CR 603.6c + CR 400.7e — "Whenever another card is put into a
    // graveyard from anywhere, exile that card": a card reaching a graveyard by
    // any route (`graveyard-entry`) and `$event.card` naming it there. Exhibits
    // the graveyard → exile `moveZone` the canned smoke scenario cannot stage
    // (issue #4546).
    {
        rule: "trigger head",
        card: {
            oracleId: "994e27e1-0bff-47c9-a1e6-b9e3ae4ffb1e",
            name: "Planar Void",
            manaCost: "{B}",
            typeLine: "Enchantment",
            oracleText:
                "Whenever another card is put into a graveyard from anywhere, exile that card.",
            layout: "normal",
        },
        expected: {
            name: "Planar Void",
            types: ["Enchantment"],
            manaCost: { B: 1 },
            oracleText:
                "Whenever another card is put into a graveyard from anywhere, exile that card.",
            compiledTriggeredAbilities: [
                {
                    id: "planar-void-trigger",
                    oracleText:
                        "Whenever another card is put into a graveyard from anywhere, exile that card.",
                    head: {
                        kind: "graveyard-entry",
                        graveyard: "any",
                        excludeSelf: true,
                    },
                    effects: [
                        {
                            op: "moveZone",
                            target: { ref: "$event.card" },
                            to: "exile",
                        },
                    ],
                },
            ],
        },
    },
    // CR 201.4 + CR 701.20a — "Choose a card name, then reveal a card at random
    // from your hand. If that card has the chosen name, …": the name pick and
    // the random reveal each bind a runtime value that the `if` gate reads
    // (`picksMatchFilter` over the hand), which the canned smoke scenario
    // cannot answer (issue #4550).
    {
        rule: "effect clause",
        card: {
            oracleId: "31415b9b-fb30-4132-a9a3-795b4573a901",
            name: "Cursed Scroll",
            manaCost: "{1}",
            typeLine: "Artifact",
            oracleText:
                "{3}, {T}: Choose a card name, then reveal a card at random from your hand. If that card has the chosen name, this artifact deals 2 damage to any target.",
            layout: "normal",
        },
        expected: {
            name: "Cursed Scroll",
            types: ["Artifact"],
            manaCost: { X: 1 },
            oracleText:
                "{3}, {T}: Choose a card name, then reveal a card at random from your hand. If that card has the chosen name, this artifact deals 2 damage to any target.",
            activatedAbilities: [
                {
                    id: "cursed-scroll-ability",
                    oracleText:
                        "{3}, {T}: Choose a card name, then reveal a card at random from your hand. If that card has the chosen name, this artifact deals 2 damage to any target.",
                    cost: { mana: { X: 3 }, tap: true },
                    useStack: true,
                    effects: [
                        {
                            op: "nameCard",
                            player: "controller",
                            prompt: "Choose a card name.",
                            bind: "$named",
                        },
                        {
                            op: "reveal",
                            player: "controller",
                            zone: "hand",
                            random: true,
                            bind: "$revealed",
                        },
                        {
                            op: "if",
                            predicate: {
                                picksMatchFilter: { ref: "$revealed" },
                                player: "controller",
                                zone: "hand",
                                filter: { name: { ref: "$named" } },
                            },
                            then: [
                                {
                                    op: "dealDamage",
                                    amount: 2,
                                    to: { target: 0 },
                                },
                            ],
                        },
                    ],
                    targetRequirement: { type: "any", count: 1 },
                },
            ],
        },
    },
    // CR 701.23a + CR 701.20a + CR 701.24a — "Search your library for a land card, reveal it, put it into your hand, then shuffle" (issue #4553). The same runtime-sized `choice` / `reveal` / `moveZone` forms as Lay of the Land's basic-land fetch, on a plain `{ type: "Land" }` filter.
    {
        rule: "effect clause",
        card: {
            oracleId: "8fcf50cd-e6d0-4516-850f-d42ee75dcc3a",
            name: "Expedition Map",
            manaCost: "{1}",
            typeLine: "Artifact",
            oracleText:
                "{2}, {T}, Sacrifice this artifact: Search your library for a land card, reveal it, put it into your hand, then shuffle.",
            layout: "normal",
        },
        expected: {
            name: "Expedition Map",
            types: ["Artifact"],
            manaCost: { X: 1 },
            oracleText:
                "{2}, {T}, Sacrifice this artifact: Search your library for a land card, reveal it, put it into your hand, then shuffle.",
            activatedAbilities: [
                {
                    id: "expedition-map-ability",
                    oracleText:
                        "{2}, {T}, Sacrifice this artifact: Search your library for a land card, reveal it, put it into your hand, then shuffle.",
                    cost: { mana: { X: 2 }, tap: true, sacrifice: true },
                    useStack: true,
                    effects: [
                        {
                            op: "choice",
                            kind: "search-library",
                            player: "controller",
                            zone: "library",
                            filter: { type: "Land" },
                            count: { min: 0, max: 1 },
                            prompt: "Search your library for a land card.",
                            bind: "$found1",
                        },
                        {
                            op: "reveal",
                            player: "controller",
                            cards: { ref: "$found1" },
                        },
                        {
                            op: "moveZone",
                            cards: { ref: "$found1" },
                            player: "controller",
                            from: "library",
                            to: "hand",
                        },
                        {
                            op: "libraryLook",
                            action: "shuffle",
                            player: "controller",
                        },
                    ],
                },
            ],
        },
    },
    // CR 701.23a + CR 701.20a + CR 701.24a — "Search your library for a creature card, reveal that card, put it into your hand, then shuffle" behind an activated cost with a discard (issue #4553).
    {
        rule: "effect clause",
        card: {
            oracleId: "119d719d-e965-45b4-9bc9-ac03211b10c2",
            name: "Survival of the Fittest",
            manaCost: "{1}{G}",
            typeLine: "Enchantment",
            oracleText:
                "{G}, Discard a creature card: Search your library for a creature card, reveal that card, put it into your hand, then shuffle.",
            layout: "normal",
        },
        expected: {
            name: "Survival of the Fittest",
            types: ["Enchantment"],
            manaCost: { X: 1, G: 1 },
            oracleText:
                "{G}, Discard a creature card: Search your library for a creature card, reveal that card, put it into your hand, then shuffle.",
            activatedAbilities: [
                {
                    id: "survival-of-the-fittest-ability",
                    oracleText:
                        "{G}, Discard a creature card: Search your library for a creature card, reveal that card, put it into your hand, then shuffle.",
                    cost: {
                        mana: { G: 1 },
                        discardFilter: {
                            filter: { type: "Creature" },
                            count: 1,
                        },
                    },
                    useStack: true,
                    effects: [
                        {
                            op: "choice",
                            kind: "search-library",
                            player: "controller",
                            zone: "library",
                            filter: { type: "Creature" },
                            count: { min: 0, max: 1 },
                            prompt: "Search your library for a creature card.",
                            bind: "$found1",
                        },
                        {
                            op: "reveal",
                            player: "controller",
                            cards: { ref: "$found1" },
                        },
                        {
                            op: "moveZone",
                            cards: { ref: "$found1" },
                            player: "controller",
                            from: "library",
                            to: "hand",
                        },
                        {
                            op: "libraryLook",
                            action: "shuffle",
                            player: "controller",
                        },
                    ],
                },
            ],
        },
    },
    // CR 701.23a + CR 701.20a + CR 701.24a — "you may search your library for a Goblin card, reveal that card, ..." behind a trigger's may-gate (issue #4553).
    {
        rule: "effect clause",
        card: {
            oracleId: "145737a7-c597-4dec-b752-207c2d0501e3",
            name: "Goblin Matron",
            manaCost: "{2}{R}",
            typeLine: "Creature — Goblin",
            oracleText:
                "When this creature enters, you may search your library for a Goblin card, reveal that card, put it into your hand, then shuffle.",
            power: "1",
            toughness: "1",
            layout: "normal",
        },
        expected: {
            name: "Goblin Matron",
            types: ["Creature"],
            subtypes: ["Goblin"],
            manaCost: { X: 2, R: 1 },
            power: 1,
            toughness: 1,
            oracleText:
                "When this creature enters, you may search your library for a Goblin card, reveal that card, put it into your hand, then shuffle.",
            compiledTriggeredAbilities: [
                {
                    id: "goblin-matron-trigger",
                    oracleText:
                        "When this creature enters, you may search your library for a Goblin card, reveal that card, put it into your hand, then shuffle.",
                    head: { kind: "entered", scope: "self" },
                    effects: [
                        {
                            op: "mayPay",
                            player: "controller",
                            prompt: "Search your library for a Goblin card, reveal that card, put it into your hand, then shuffle?",
                            bind: "$may2",
                        },
                        {
                            op: "if",
                            predicate: { binding: "$may2" },
                            then: [
                                {
                                    op: "choice",
                                    kind: "search-library",
                                    player: "controller",
                                    zone: "library",
                                    filter: { subtype: "Goblin" },
                                    count: { min: 0, max: 1 },
                                    prompt: "Search your library for a Goblin card.",
                                    bind: "$found1",
                                },
                                {
                                    op: "reveal",
                                    player: "controller",
                                    cards: { ref: "$found1" },
                                },
                                {
                                    op: "moveZone",
                                    cards: { ref: "$found1" },
                                    player: "controller",
                                    from: "library",
                                    to: "hand",
                                },
                                {
                                    op: "libraryLook",
                                    action: "shuffle",
                                    player: "controller",
                                },
                            ],
                        },
                    ],
                },
            ],
        },
    },
    // CR 701.23a + CR 110.5b + CR 701.24a — "Search your library for an Elf permanent card, put it onto the battlefield, then shuffle" (issue #4553): a runtime-sized `choice` and a library-to-battlefield `moveZone`, no reveal.
    {
        rule: "effect clause",
        card: {
            oracleId: "4f5921c1-b932-4d6b-bb8e-01992578abdc",
            name: "Skyshroud Poacher",
            manaCost: "{2}{G}{G}",
            typeLine: "Creature — Human Rebel",
            oracleText:
                "{3}, {T}: Search your library for an Elf permanent card, put it onto the battlefield, then shuffle.",
            power: "2",
            toughness: "2",
            layout: "normal",
        },
        expected: {
            name: "Skyshroud Poacher",
            types: ["Creature"],
            subtypes: ["Human", "Rebel"],
            manaCost: { X: 2, G: 2 },
            power: 2,
            toughness: 2,
            oracleText:
                "{3}, {T}: Search your library for an Elf permanent card, put it onto the battlefield, then shuffle.",
            activatedAbilities: [
                {
                    id: "skyshroud-poacher-ability",
                    oracleText:
                        "{3}, {T}: Search your library for an Elf permanent card, put it onto the battlefield, then shuffle.",
                    cost: { mana: { X: 3 }, tap: true },
                    useStack: true,
                    effects: [
                        {
                            op: "choice",
                            kind: "search-library",
                            player: "controller",
                            zone: "library",
                            filter: {
                                type: [
                                    "Artifact",
                                    "Battle",
                                    "Creature",
                                    "Enchantment",
                                    "Land",
                                    "Planeswalker",
                                ],
                                subtype: "Elf",
                            },
                            count: { min: 0, max: 1 },
                            prompt: "Search your library for an Elf permanent card.",
                            bind: "$found1",
                        },
                        {
                            op: "moveZone",
                            cards: { ref: "$found1" },
                            player: "controller",
                            from: "library",
                            to: "battlefield",
                        },
                        {
                            op: "libraryLook",
                            action: "shuffle",
                            player: "controller",
                        },
                    ],
                },
            ],
        },
    },
    // CR 701.6a + CR 113.7a (issue #4555) — "If a permanent's ability is
    // countered this way, destroy that permanent." Exhibits the form the
    // canned smoke scenario cannot build: the `destroy` reads the binding the
    // `counter` writes for the SOURCE of a countered ability (`bindSource`),
    // and the generator seeds no ability on the stack to counter. This fixture
    // is the evidence the grammar emits the pair the hand-written Teferi's
    // Response writes (sets/inv/blue.cards.ts — it round-trips, Guard C),
    // including the spell-or-ability target that makes the binding reachable.
    {
        rule: "counter",
        card: {
            oracleId: "b2faa8b6-e433-4171-9774-9170484530c4",
            name: "Teferi's Response",
            manaCost: "{1}{U}",
            typeLine: "Instant",
            oracleText:
                "Counter target spell or ability an opponent controls that targets a land you control. If a permanent's ability is countered this way, destroy that permanent.\nDraw two cards.",
            layout: "normal",
        },
        expected: {
            name: "Teferi's Response",
            types: ["Instant"],
            manaCost: { X: 1, U: 1 },
            oracleText:
                "Counter target spell or ability an opponent controls that targets a land you control. If a permanent's ability is countered this way, destroy that permanent.\nDraw two cards.",
            effects: [
                {
                    op: "counter",
                    target: { target: 0 },
                    bindSource: "$source1",
                },
                { op: "destroy", target: { ref: "$source1" } },
                { op: "draw", player: "controller", count: 2 },
            ],
            targetRequirement: {
                type: "spell",
                count: 1,
                controller: "opponent",
                spellStackKind: "any",
                spellTargetsPermanentFilter: {
                    types: "Land",
                    controller: "you",
                },
            },
        },
    },
    // CR 404.1 + CR 701.13a — "Exile target player's graveyard": the whole pile
    // of an announced player moves to exile. Exhibits the whole-zone `moveZone`
    // (`player`/`from`/`to`), a zone change the canned smoke scenario does not
    // model (issue #4556).
    {
        rule: "effect clause",
        card: {
            name: "Tormod's Crypt",
            manaCost: "{0}",
            typeLine: "Artifact",
            oracleText:
                "{T}, Sacrifice this artifact: Exile target player's graveyard.",
            oracleId: "1573f7f9-672c-421a-b1ac-3d0d8aea59ca",
            layout: "normal",
        },
        expected: {
            name: "Tormod's Crypt",
            types: ["Artifact"],
            manaCost: {},
            oracleText:
                "{T}, Sacrifice this artifact: Exile target player's graveyard.",
            activatedAbilities: [
                {
                    id: "tormod-s-crypt-ability",
                    oracleText:
                        "{T}, Sacrifice this artifact: Exile target player's graveyard.",
                    cost: { tap: true, sacrifice: true },
                    useStack: true,
                    effects: [
                        {
                            op: "moveZone",
                            player: { target: 0 },
                            from: "graveyard",
                            to: "exile",
                        },
                    ],
                    targetRequirement: { type: "player", count: 1 },
                },
            ],
        },
    },
    // CR 702.33e + CR 202.3 — a kicked spell re-bounds a conditional removal:
    // "Destroy target artifact if its mana value is 2 or less. If this spell was
    // kicked, destroy that artifact if its mana value is 5 or less instead."
    // The bound is an `if` on the target's mana value. Exhibits a predicate
    // reading a selected object's mana value, which the canned scenario cannot
    // size (issue #4556).
    {
        rule: "effect clause",
        card: {
            name: "Overload",
            manaCost: "{R}",
            typeLine: "Instant",
            oracleText:
                "Kicker {2} (You may pay an additional {2} as you cast this spell.)\nDestroy target artifact if its mana value is 2 or less. If this spell was kicked, destroy that artifact if its mana value is 5 or less instead.",
            oracleId: "07159efc-c69f-4164-a8ca-9da641dbf702",
            layout: "normal",
        },
        expected: {
            name: "Overload",
            types: ["Instant"],
            manaCost: { R: 1 },
            oracleText:
                "Kicker {2} (You may pay an additional {2} as you cast this spell.)\nDestroy target artifact if its mana value is 2 or less. If this spell was kicked, destroy that artifact if its mana value is 5 or less instead.",
            kickers: [
                { id: "kicker", description: "Kicker {2}", mana: { X: 2 } },
            ],
            effects: [
                {
                    op: "if",
                    predicate: {
                        left: { kickerCount: true },
                        op: "ge",
                        right: 1,
                    },
                    then: [
                        {
                            op: "if",
                            predicate: {
                                left: { manaValue: { of: { target: 0 } } },
                                op: "le",
                                right: 5,
                            },
                            then: [{ op: "destroy", target: { target: 0 } }],
                        },
                    ],
                    else: [
                        {
                            op: "if",
                            predicate: {
                                left: { manaValue: { of: { target: 0 } } },
                                op: "le",
                                right: 2,
                            },
                            then: [{ op: "destroy", target: { target: 0 } }],
                        },
                    ],
                },
            ],
            targetRequirement: { type: "Artifact", count: 1 },
        },
    },
    // CR 400.3 — "return a blue or black creature you control to its owner's
    // hand": the controller chooses one of their own permanents on resolution.
    // Exhibits `forEach` over the bound pick and its `moveZone` to hand (issue
    // #4556).
    {
        rule: "effect clause",
        card: {
            name: "Cavern Harpy",
            manaCost: "{U}{B}",
            typeLine: "Creature — Harpy Beast",
            oracleText:
                "Flying\nWhen this creature enters, return a blue or black creature you control to its owner's hand.\nPay 1 life: Return this creature to its owner's hand.",
            power: "2",
            toughness: "1",
            oracleId: "81c40bd8-b989-41e8-9527-eae8fb87311d",
            layout: "normal",
        },
        expected: {
            name: "Cavern Harpy",
            types: ["Creature"],
            subtypes: ["Harpy", "Beast"],
            manaCost: { U: 1, B: 1 },
            power: 2,
            toughness: 1,
            oracleText:
                "Flying\nWhen this creature enters, return a blue or black creature you control to its owner's hand.\nPay 1 life: Return this creature to its owner's hand.",
            staticAbilities: ["flying"],
            activatedAbilities: [
                {
                    id: "cavern-harpy-ability",
                    oracleText:
                        "Pay 1 life: Return this creature to its owner's hand.",
                    cost: { life: 1 },
                    useStack: true,
                    effects: [
                        {
                            op: "moveZone",
                            target: { ref: "$source" },
                            to: "hand",
                        },
                    ],
                },
            ],
            compiledTriggeredAbilities: [
                {
                    id: "cavern-harpy-trigger",
                    oracleText:
                        "When this creature enters, return a blue or black creature you control to its owner's hand.",
                    head: { kind: "entered", scope: "self" },
                    effects: [
                        {
                            op: "choice",
                            kind: "choose-permanents",
                            player: "controller",
                            zone: "battlefield",
                            filter: { type: "Creature", color: ["U", "B"] },
                            count: 1,
                            prompt: "Return a blue or black creature you control to its owner's hand.",
                            bind: "$bounce1",
                        },
                        {
                            op: "forEach",
                            select: { set: "bound", ref: "$bounce1" },
                            effects: [
                                {
                                    op: "moveZone",
                                    target: { ref: "$each" },
                                    to: "hand",
                                },
                            ],
                        },
                    ],
                },
            ],
        },
    },
    // CR 202.3 + CR 122.1 — "Destroy each artifact and creature with mana value equal to the number of fuse counters on this artifact": an `if` over the iterated permanent's mana value against the source's live counter tally. Exhibits the mana-value-versus-counters comparison (issue #4557).
    {
        rule: "mass subject",
        card: {
            oracleId: "ca1144c2-49a3-49b4-9085-3094141769ea",
            name: "Powder Keg",
            manaCost: "{2}",
            typeLine: "Artifact",
            oracleText:
                "At the beginning of your upkeep, you may put a fuse counter on this artifact.\n{T}, Sacrifice this artifact: Destroy each artifact and creature with mana value equal to the number of fuse counters on this artifact.",
            layout: "normal",
        },
        expected: {
            name: "Powder Keg",
            types: ["Artifact"],
            manaCost: { X: 2 },
            oracleText:
                "At the beginning of your upkeep, you may put a fuse counter on this artifact.\n{T}, Sacrifice this artifact: Destroy each artifact and creature with mana value equal to the number of fuse counters on this artifact.",
            activatedAbilities: [
                {
                    id: "powder-keg-ability",
                    oracleText:
                        "{T}, Sacrifice this artifact: Destroy each artifact and creature with mana value equal to the number of fuse counters on this artifact.",
                    cost: { tap: true, sacrifice: true },
                    useStack: true,
                    effects: [
                        {
                            op: "forEach",
                            select: {
                                set: "permanents",
                                zone: "battlefield",
                                filter: { type: ["Artifact", "Creature"] },
                            },
                            effects: [
                                {
                                    op: "if",
                                    predicate: {
                                        left: {
                                            manaValue: { of: { ref: "$each" } },
                                        },
                                        op: "eq",
                                        right: {
                                            counters: {
                                                of: { ref: "$source" },
                                                type: "fuse",
                                            },
                                        },
                                    },
                                    then: [
                                        {
                                            op: "destroy",
                                            target: { ref: "$each" },
                                        },
                                    ],
                                },
                            ],
                        },
                    ],
                },
            ],
            compiledTriggeredAbilities: [
                {
                    id: "powder-keg-trigger",
                    oracleText:
                        "At the beginning of your upkeep, you may put a fuse counter on this artifact.",
                    head: { kind: "phase", phase: "UPKEEP", scope: "your" },
                    effects: [
                        {
                            op: "mayPay",
                            player: "controller",
                            prompt: "Put a fuse counter on this artifact?",
                            bind: "$may1",
                        },
                        {
                            op: "if",
                            predicate: { binding: "$may1" },
                            then: [
                                {
                                    op: "counters",
                                    action: "add",
                                    counter: "fuse",
                                    target: { ref: "$source" },
                                    count: 1,
                                },
                            ],
                        },
                    ],
                },
            ],
        },
    },
    // CR 701.20a + CR 701.9b — "Target opponent reveals their hand. You choose
    // <a card> from it. That player discards that card.": the controller picks
    // from the revealed hand. Exhibits `discard` of a choice binding, the
    // pick the canned smoke scenario cannot make (issue #4566).
    {
        rule: "effect clause",
        card: {
            oracleId: "33d405ea-7a9a-4970-b70f-9c05d90dd6f0",
            name: "Duress",
            manaCost: "{B}",
            typeLine: "Sorcery",
            oracleText:
                "Target opponent reveals their hand. You choose a noncreature, nonland card from it. That player discards that card.",
            layout: "normal",
        },
        expected: {
            name: "Duress",
            types: ["Sorcery"],
            manaCost: { B: 1 },
            oracleText:
                "Target opponent reveals their hand. You choose a noncreature, nonland card from it. That player discards that card.",
            effects: [
                { op: "reveal", player: { target: 0 }, zone: "hand" },
                {
                    op: "choice",
                    kind: "choose-hand-card",
                    player: "controller",
                    zoneOwnerId: { target: 0 },
                    zone: "hand",
                    filter: { excludeType: ["Land", "Creature"] },
                    count: 1,
                    prompt: "Choose a noncreature, nonland card from that player's hand.",
                    bind: "$picked1",
                },
                {
                    op: "discard",
                    player: { target: 0 },
                    cards: { ref: "$picked1" },
                },
            ],
            targetRequirement: {
                type: "player",
                count: 1,
                controller: "opponent",
            },
        },
    },
    // CR 701.20a reveal + CR 701.13a exile — "… You choose a nonland card from
    // it and exile that card.": the same pick, exiled. Exhibits `moveZone` of a choice
    // binding from a hand to exile, a zone change the canned smoke scenario
    // does not model (issue #4566).
    {
        rule: "effect clause",
        card: {
            oracleId: "28a972a6-cf67-4ee3-aa91-f7b2549f6c48",
            name: "Castigate",
            manaCost: "{W}{B}",
            typeLine: "Sorcery",
            oracleText:
                "Target opponent reveals their hand. You choose a nonland card from it and exile that card.",
            layout: "normal",
        },
        expected: {
            name: "Castigate",
            types: ["Sorcery"],
            manaCost: { W: 1, B: 1 },
            oracleText:
                "Target opponent reveals their hand. You choose a nonland card from it and exile that card.",
            effects: [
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
                    bind: "$picked1",
                },
                {
                    op: "moveZone",
                    cards: { ref: "$picked1" },
                    player: { target: 0 },
                    from: "hand",
                    to: "exile",
                },
            ],
            targetRequirement: {
                type: "player",
                count: 1,
                controller: "opponent",
            },
        },
    },
    // CR 608.2c + CR 701.13a — "you may exile a card from your hand. If you
    // do, untap this land.": a `mayPay` hand leg gating the untap. Exhibits
    // `tapUntap` of `$source`, an object the canned smoke scenario does not
    // pick (issue #4566).
    {
        rule: "effect clause",
        card: {
            oracleId: "6bb00a28-8b5a-4049-93b7-3db02de88aeb",
            name: "Forsaken City",
            manaCost: "",
            typeLine: "Land",
            oracleText:
                "This land doesn't untap during your untap step.\nAt the beginning of your upkeep, you may exile a card from your hand. If you do, untap this land.\n{T}: Add one mana of any color.",
            layout: "normal",
        },
        expected: {
            name: "Forsaken City",
            types: ["Land"],
            oracleText:
                "This land doesn't untap during your untap step.\nAt the beginning of your upkeep, you may exile a card from your hand. If you do, untap this land.\n{T}: Add one mana of any color.",
            staticAbilities: ["does-not-untap"],
            activatedAbilities: [
                {
                    id: "forsaken-city-mana",
                    oracleText: "{T}: Add one mana of any color.",
                    cost: { tap: true },
                    useStack: false,
                    manaChoices: [
                        { W: 1 },
                        { U: 1 },
                        { B: 1 },
                        { R: 1 },
                        { G: 1 },
                    ],
                },
            ],
            compiledTriggeredAbilities: [
                {
                    id: "forsaken-city-trigger",
                    oracleText:
                        "At the beginning of your upkeep, you may exile a card from your hand. If you do, untap this land.",
                    head: { kind: "phase", phase: "UPKEEP", scope: "your" },
                    effects: [
                        {
                            op: "mayPay",
                            player: "controller",
                            cost: {
                                hand: {
                                    action: "exile",
                                    requirements: [{ filter: {}, count: 1 }],
                                },
                            },
                            prompt: "Exile a card from your hand?",
                            bind: "$paid1",
                        },
                        {
                            op: "if",
                            predicate: { binding: "$paid1" },
                            then: [
                                {
                                    op: "tapUntap",
                                    action: "untap",
                                    target: { ref: "$source" },
                                },
                            ],
                        },
                    ],
                },
            ],
        },
    },
    // CR 118.12a (issue #4548) — "sacrifice it unless you <payment>" as the
    // body of an enters trigger. Both cards exhibit the card-dependent forms
    // the canned smoke scenario cannot size: the `sacrifice` Op reading the
    // `if not paid` branch, and (Phyrexian Dreadnought) the `mayPay` cost leg
    // whose threshold is a runtime "count". Together they are the evidence
    // that the `mayPay` + `if not` pair the grammar emits is the one the
    // hand-written catalogue writes (Phyrexian Dreadnought round-trips).
    {
        rule: "effect clause",
        card: {
            name: "Rogue Elephant",
            manaCost: "{G}",
            typeLine: "Creature — Elephant",
            oracleText:
                "When this creature enters, sacrifice it unless you sacrifice a Forest.",
            power: "3",
            toughness: "3",
            oracleId: "bed7ac55-fe40-46d0-bc22-1c8d11f41459",
            layout: "normal",
        },
        expected: {
            name: "Rogue Elephant",
            types: ["Creature"],
            subtypes: ["Elephant"],
            manaCost: { G: 1 },
            power: 3,
            toughness: 3,
            oracleText:
                "When this creature enters, sacrifice it unless you sacrifice a Forest.",
            compiledTriggeredAbilities: [
                {
                    id: "rogue-elephant-trigger",
                    oracleText:
                        "When this creature enters, sacrifice it unless you sacrifice a Forest.",
                    head: { kind: "entered", scope: "self" },
                    effects: [
                        {
                            op: "mayPay",
                            player: "controller",
                            cost: {
                                permanent: {
                                    action: "sacrifice",
                                    filter: { subtypes: ["Forest"] },
                                    count: 1,
                                },
                            },
                            prompt: "Sacrifice a permanent, or sacrifice Rogue Elephant?",
                            bind: "$may1",
                        },
                        {
                            op: "if",
                            predicate: { not: { binding: "$may1" } },
                            then: [
                                { op: "sacrifice", target: { ref: "$source" } },
                            ],
                        },
                    ],
                },
            ],
        },
    },
    // CR 118.12a — the GRAVEYARD-leg payment: "return a basic land card from
    // your graveyard to your hand" lowers to `CostLegs.graveyard` (one card,
    // `{ type: "Land", supertype: "Basic" }`), the leg the engine pays by
    // moving the payer's chosen card graveyard → hand.
    {
        rule: "effect clause",
        card: {
            name: "Harvest Wurm",
            manaCost: "{1}{G}",
            typeLine: "Creature — Wurm",
            oracleText:
                "When this creature enters, sacrifice it unless you return a basic land card from your graveyard to your hand.",
            power: "3",
            toughness: "2",
            oracleId: "cd539212-ef7b-4f78-8d62-c42289aedc51",
            layout: "normal",
        },
        expected: {
            name: "Harvest Wurm",
            types: ["Creature"],
            subtypes: ["Wurm"],
            manaCost: { X: 1, G: 1 },
            power: 3,
            toughness: 2,
            oracleText:
                "When this creature enters, sacrifice it unless you return a basic land card from your graveyard to your hand.",
            compiledTriggeredAbilities: [
                {
                    id: "harvest-wurm-trigger",
                    oracleText:
                        "When this creature enters, sacrifice it unless you return a basic land card from your graveyard to your hand.",
                    head: { kind: "entered", scope: "self" },
                    effects: [
                        {
                            op: "mayPay",
                            player: "controller",
                            cost: {
                                graveyard: {
                                    action: "return",
                                    filter: {
                                        type: "Land",
                                        supertype: "Basic",
                                    },
                                    count: 1,
                                },
                            },
                            prompt: "Return a basic land card from your graveyard to your hand, or sacrifice Harvest Wurm?",
                            bind: "$may1",
                        },
                        {
                            op: "if",
                            predicate: { not: { binding: "$may1" } },
                            then: [
                                { op: "sacrifice", target: { ref: "$source" } },
                            ],
                        },
                    ],
                },
            ],
        },
    },
    {
        rule: "effect clause",
        card: {
            name: "Phyrexian Dreadnought",
            manaCost: "{1}",
            typeLine: "Artifact Creature — Phyrexian Dreadnought",
            oracleText:
                "Trample\nWhen this creature enters, sacrifice it unless you sacrifice any number of creatures with total power 12 or greater.",
            power: "12",
            toughness: "12",
            oracleId: "a7950edb-5670-46fd-a30e-0fe888a5a32b",
            layout: "normal",
        },
        expected: {
            name: "Phyrexian Dreadnought",
            types: ["Artifact", "Creature"],
            subtypes: ["Phyrexian", "Dreadnought"],
            manaCost: { X: 1 },
            power: 12,
            toughness: 12,
            oracleText:
                "Trample\nWhen this creature enters, sacrifice it unless you sacrifice any number of creatures with total power 12 or greater.",
            staticAbilities: ["trample"],
            compiledTriggeredAbilities: [
                {
                    id: "phyrexian-dreadnought-trigger",
                    oracleText:
                        "When this creature enters, sacrifice it unless you sacrifice any number of creatures with total power 12 or greater.",
                    head: { kind: "entered", scope: "self" },
                    effects: [
                        {
                            op: "mayPay",
                            player: "controller",
                            cost: {
                                permanent: {
                                    action: "sacrifice",
                                    filter: { types: ["Creature"] },
                                    count: { minTotalPower: 12 },
                                },
                            },
                            prompt: "Sacrifice creatures with total power 12 or greater, or sacrifice Phyrexian Dreadnought?",
                            bind: "$may1",
                        },
                        {
                            op: "if",
                            predicate: { not: { binding: "$may1" } },
                            then: [
                                { op: "sacrifice", target: { ref: "$source" } },
                            ],
                        },
                    ],
                },
            ],
        },
    },
    // CR 601.2b + CR 107.3a — "As an additional cost to cast this spell, discard X cards": the caster announces X with no {X} pip in the printed cost, and the effects read it back as the chosen-cost X. Exhibits the X draw count and X damage amount the canned smoke scenario cannot build (issue #4563).
    {
        rule: "additional cost",
        card: {
            oracleId: "e12ed186-01c1-4da5-b90f-cfbb77c4e8d0",
            name: "Channeled Force",
            manaCost: "{2}{U}{R}",
            typeLine: "Instant",
            oracleText:
                "As an additional cost to cast this spell, discard X cards.\nTarget player draws X cards. Channeled Force deals X damage to up to one target creature or planeswalker.",
            layout: "normal",
        },
        expected: {
            name: "Channeled Force",
            types: ["Instant"],
            manaCost: { X: 2, U: 1, R: 1 },
            oracleText:
                "As an additional cost to cast this spell, discard X cards.\nTarget player draws X cards. Channeled Force deals X damage to up to one target creature or planeswalker.",
            effects: [
                { op: "draw", player: { target: 0 }, count: { X: true } },
                { op: "dealDamage", amount: { X: true }, to: { target: 1 } },
            ],
            targetRequirement: { type: "player", count: 1 },
            additionalTargetRequirements: [
                {
                    type: ["Creature", "Planeswalker"],
                    count: { min: 0, max: 1 },
                },
            ],
            additionalCosts: { discard: { count: "X" } },
        },
    },
    // CR 707.2 + CR 111.1 — "Create a token that's a copy of this creature.":
    // the controller creates a token copy of the source. Exhibits
    // `createTokenCopy` acting on `$source`, which the canned smoke scenario
    // cannot drive (the source is the permanent the ability is printed on).
    {
        rule: "verb frame",
        card: {
            oracleId: "d071e2fc-3be8-4168-afa9-ba34edad18b9",
            name: "Myr Propagator",
            manaCost: "{3}",
            typeLine: "Artifact Creature — Myr",
            oracleText:
                "{3}, {T}: Create a token that's a copy of this creature.",
            power: "1",
            toughness: "1",
            layout: "normal",
        },
        expected: {
            name: "Myr Propagator",
            types: ["Artifact", "Creature"],
            subtypes: ["Myr"],
            manaCost: { X: 3 },
            power: 1,
            toughness: 1,
            oracleText:
                "{3}, {T}: Create a token that's a copy of this creature.",
            activatedAbilities: [
                {
                    id: "myr-propagator-ability",
                    oracleText:
                        "{3}, {T}: Create a token that's a copy of this creature.",
                    cost: { mana: { X: 3 }, tap: true },
                    useStack: true,
                    effects: [
                        {
                            op: "createTokenCopy",
                            source: { ref: "$source" },
                            controller: "controller",
                        },
                    ],
                },
            ],
        },
    },
    // CR 205.1a + CR 613.1d — "it becomes a 4/4 Ape creature." behind
    // "if this permanent is an enchantment": the source's card types and subtype
    // line are replaced for good. Exhibits `setCardTypes` / `setSubtype` /
    // `setBasePT` acting on `$source`, which the canned smoke scenario cannot
    // drive (the source is the permanent the trigger is printed on).
    {
        rule: "effect clause",
        card: {
            oracleId: "2315b044-bfd2-40dd-a73e-4cf064b36999",
            name: "Hidden Gibbons",
            manaCost: "{1}{G}{G}",
            typeLine: "Enchantment",
            oracleText:
                "When an opponent casts an instant spell, if this permanent is an enchantment, it becomes a 4/4 Ape creature.",
            layout: "normal",
        },
        expected: {
            name: "Hidden Gibbons",
            types: ["Enchantment"],
            manaCost: { X: 1, G: 2 },
            oracleText:
                "When an opponent casts an instant spell, if this permanent is an enchantment, it becomes a 4/4 Ape creature.",
            compiledTriggeredAbilities: [
                {
                    id: "hidden-gibbons-trigger",
                    oracleText:
                        "When an opponent casts an instant spell, if this permanent is an enchantment, it becomes a 4/4 Ape creature.",
                    head: {
                        kind: "spell-cast",
                        scope: "opponent",
                        filter: { types: ["Instant"] },
                    },
                    condition: { kind: "self-has-type", type: "Enchantment" },
                    effects: [
                        {
                            op: "setCardTypes",
                            target: { ref: "$source" },
                            types: ["Creature"],
                        },
                        {
                            op: "setSubtype",
                            target: { ref: "$source" },
                            subtypes: ["Ape"],
                        },
                        {
                            op: "setBasePT",
                            target: { ref: "$source" },
                            power: 4,
                            toughness: 4,
                        },
                    ],
                },
            ],
        },
    },
    // CR 601.2c + CR 701.24a — "Target player shuffles up to two target cards
    // from their graveyard into their library": the player and up to N cards
    // from THAT player's graveyard are announced targets (a second group
    // carrying `zoneOwnerOfPriorPlayerTarget`); each still-legal card moves
    // into its owner's library, and the library is shuffled. Exhibits the
    // swept graveyard group and the graveyard `moveZone` the canned smoke
    // scenario cannot model, so this fixture is the evidence the pair is
    // emitted as the hand-written Krosan Reclamation (sets/jud/green.cards.ts)
    // writes it.
    {
        rule: "effect clause",
        card: {
            oracleId: "e69252a6-8c27-4af9-8cbe-11eb416a6a46",
            name: "Krosan Reclamation",
            manaCost: "{1}{G}",
            typeLine: "Instant",
            oracleText:
                "Target player shuffles up to two target cards from their graveyard into their library.\nFlashback {1}{G} (You may cast this card from your graveyard for its flashback cost. Then exile it.)",
            layout: "normal",
        },
        expected: {
            name: "Krosan Reclamation",
            types: ["Instant"],
            manaCost: { X: 1, G: 1 },
            oracleText:
                "Target player shuffles up to two target cards from their graveyard into their library.\nFlashback {1}{G} (You may cast this card from your graveyard for its flashback cost. Then exile it.)",
            effects: [
                {
                    op: "forEach",
                    select: { set: "targets", zone: "graveyard" },
                    effects: [
                        {
                            op: "moveZone",
                            target: { ref: "$each" },
                            from: "graveyard",
                            to: "library",
                        },
                    ],
                },
                {
                    op: "libraryLook",
                    action: "shuffle",
                    player: { target: 0 },
                },
            ],
            targetRequirement: { type: "player", count: 1 },
            additionalTargetRequirements: [
                {
                    type: "card",
                    count: { min: 0, max: 2 },
                    zone: "graveyard",
                    controller: "any",
                    zoneOwnerOfPriorPlayerTarget: true,
                },
            ],
            flashback: { X: 1, G: 1 },
        },
    },
    // CR 400.3 — "Put target creature you control on top of its
    // owner's library": exhibits `moveZone` of a live permanent to a library,
    // a zone change the canned smoke scenario does not model (issue #5406).
    {
        rule: "effect clause",
        card: {
            oracleId: "6e93cb9a-44c8-49fb-b6a7-bfdf7bd725fe",
            name: "Civic Guildmage",
            manaCost: "{W}",
            typeLine: "Creature — Human Wizard",
            oracleText:
                "{G}, {T}: Target creature gets +0/+1 until end of turn.\n{U}, {T}: Put target creature you control on top of its owner's library.",
            power: "1",
            toughness: "1",
            layout: "normal",
        },
        expected: {
            name: "Civic Guildmage",
            types: ["Creature"],
            subtypes: ["Human", "Wizard"],
            manaCost: { W: 1 },
            power: 1,
            toughness: 1,
            oracleText:
                "{G}, {T}: Target creature gets +0/+1 until end of turn.\n{U}, {T}: Put target creature you control on top of its owner's library.",
            activatedAbilities: [
                {
                    id: "civic-guildmage-ability",
                    oracleText:
                        "{G}, {T}: Target creature gets +0/+1 until end of turn.",
                    cost: { mana: { G: 1 }, tap: true },
                    useStack: true,
                    effects: [
                        {
                            op: "pump",
                            target: { target: 0 },
                            power: 0,
                            toughness: 1,
                            duration: { phase: "end-of-turn" },
                        },
                    ],
                    targetRequirement: { type: "Creature", count: 1 },
                },
                {
                    id: "civic-guildmage-ability-2",
                    oracleText:
                        "{U}, {T}: Put target creature you control on top of its owner's library.",
                    cost: { mana: { U: 1 }, tap: true },
                    useStack: true,
                    effects: [
                        {
                            op: "moveZone",
                            target: { target: 0 },
                            to: "library",
                            position: 1,
                        },
                    ],
                    targetRequirement: {
                        type: "Creature",
                        count: 1,
                        controller: "you",
                    },
                },
            ],
        },
    },
    // CR 509.1c — "Target creature blocks this creature this turn if able":
    // exhibits `restrictCombat` `must-block` naming the ability's own source as
    // the attacker, a turn-scoped requirement that only manifests at a later
    // declare-blockers step (issue #3713).
    {
        rule: "effect clause",
        card: {
            oracleId: "aaaaf370-6486-4e17-9a93-92e05ebcf29f",
            name: "Rampant Elephant",
            manaCost: "{3}{W}",
            typeLine: "Creature — Elephant",
            oracleText:
                "{G}: Target creature blocks this creature this turn if able.",
            power: "2",
            toughness: "2",
            layout: "normal",
        },
        expected: {
            name: "Rampant Elephant",
            types: ["Creature"],
            subtypes: ["Elephant"],
            manaCost: { X: 3, W: 1 },
            power: 2,
            toughness: 2,
            oracleText:
                "{G}: Target creature blocks this creature this turn if able.",
            activatedAbilities: [
                {
                    id: "rampant-elephant-ability",
                    oracleText:
                        "{G}: Target creature blocks this creature this turn if able.",
                    cost: { mana: { G: 1 } },
                    useStack: true,
                    effects: [
                        {
                            op: "restrictCombat",
                            restriction: "must-block",
                            target: { target: 0 },
                            attacker: { ref: "$source" },
                        },
                    ],
                    targetRequirement: { type: "Creature", count: 1 },
                },
            ],
        },
    },
    // CR 110.2a + CR 400.7 — "Put target creature card from a graveyard onto the battlefield under your control": a graveyard-slot `moveZone` to the battlefield that names its new controller (`controller: "controller"`) over ANY graveyard, a different skeleton from Zombify's (issue #4568).
    {
        rule: "effect clause",
        card: {
            name: "Reanimate",
            manaCost: "{B}",
            typeLine: "Sorcery",
            oracleText:
                "Put target creature card from a graveyard onto the battlefield under your control. You lose life equal to that card's mana value.",
            oracleId: "a044474a-cd72-4e9d-bd8d-a08f2de9cdc0",
            layout: "normal",
        },
        expected: {
            name: "Reanimate",
            types: ["Sorcery"],
            manaCost: { B: 1 },
            oracleText:
                "Put target creature card from a graveyard onto the battlefield under your control. You lose life equal to that card's mana value.",
            effects: [
                {
                    op: "moveZone",
                    target: { target: 0 },
                    to: "battlefield",
                    controller: "controller",
                    bind: "$that1",
                },
                {
                    op: "loseLife",
                    player: "controller",
                    amount: { ref: "$that1.manaValue" },
                },
            ],
            targetRequirement: {
                type: "Creature",
                count: 1,
                zone: "graveyard",
                controller: "any",
            },
        },
    },
    // CR 400.7 — "Return all enchantment cards from your graveyard to the battlefield": a simultaneous `forEach` over the controller's graveyard cards, each `moveZone`d to the battlefield (issue #4568).
    {
        rule: "effect clause",
        card: {
            name: "Replenish",
            manaCost: "{3}{W}",
            typeLine: "Sorcery",
            oracleText:
                "Return all enchantment cards from your graveyard to the battlefield. (Auras with nothing to enchant remain in your graveyard.)",
            oracleId: "523ae937-5535-490d-96ea-07f331b5e5ad",
            layout: "normal",
        },
        expected: {
            name: "Replenish",
            types: ["Sorcery"],
            manaCost: { X: 3, W: 1 },
            oracleText:
                "Return all enchantment cards from your graveyard to the battlefield. (Auras with nothing to enchant remain in your graveyard.)",
            effects: [
                {
                    op: "forEach",
                    select: {
                        set: "graveyard",
                        controller: "controller",
                        filter: { type: "Enchantment" },
                    },
                    simultaneous: true,
                    effects: [
                        {
                            op: "moveZone",
                            target: { ref: "$each" },
                            to: "battlefield",
                        },
                    ],
                },
            ],
        },
    },
    // CR 404.2 — "Exile the bottom card of target player's graveyard": a `moveZone` of the positional graveyard selector, the player an announced slot (issue #4568).
    {
        rule: "effect clause",
        card: {
            name: "Phyrexian Furnace",
            manaCost: "{1}",
            typeLine: "Artifact",
            oracleText:
                "{T}: Exile the bottom card of target player's graveyard.\n{1}, Sacrifice this artifact: Exile target card from a graveyard. Draw a card.",
            oracleId: "4aafb7e7-b9fc-44ae-9c54-da11fd9dcc17",
            layout: "normal",
        },
        expected: {
            name: "Phyrexian Furnace",
            types: ["Artifact"],
            manaCost: { X: 1 },
            oracleText:
                "{T}: Exile the bottom card of target player's graveyard.\n{1}, Sacrifice this artifact: Exile target card from a graveyard. Draw a card.",
            activatedAbilities: [
                {
                    id: "phyrexian-furnace-ability",
                    oracleText:
                        "{T}: Exile the bottom card of target player's graveyard.",
                    cost: { tap: true },
                    useStack: true,
                    effects: [
                        {
                            op: "moveZone",
                            target: {
                                zone: "graveyard",
                                position: "bottom",
                                player: { target: 0 },
                            },
                            to: "exile",
                        },
                    ],
                    targetRequirement: { type: "player", count: 1 },
                },
                {
                    id: "phyrexian-furnace-ability-2",
                    oracleText:
                        "{1}, Sacrifice this artifact: Exile target card from a graveyard. Draw a card.",
                    cost: { mana: { X: 1 }, sacrifice: true },
                    useStack: true,
                    effects: [
                        { op: "moveZone", target: { target: 0 }, to: "exile" },
                        { op: "draw", player: "controller", count: 1 },
                    ],
                    targetRequirement: {
                        type: "card",
                        count: 1,
                        zone: "graveyard",
                        controller: "any",
                    },
                },
            ],
        },
    },
    // CR 101.4 + CR 400.7 — "Each player puts a creature card from their graveyard onto the battlefield": a `forEach` over the players, each `choice` of a graveyard card then `moveZone` of the pick (issue #4568).
    {
        rule: "effect clause",
        card: {
            name: "Exhume",
            manaCost: "{1}{B}",
            typeLine: "Sorcery",
            oracleText:
                "Each player puts a creature card from their graveyard onto the battlefield.",
            oracleId: "fbe61f74-1b3c-4e12-8758-7029872c9ff1",
            layout: "normal",
        },
        expected: {
            name: "Exhume",
            types: ["Sorcery"],
            manaCost: { X: 1, B: 1 },
            oracleText:
                "Each player puts a creature card from their graveyard onto the battlefield.",
            effects: [
                {
                    op: "forEach",
                    select: { set: "players" },
                    effects: [
                        {
                            op: "choice",
                            kind: "choose-graveyard-card",
                            player: { ref: "$each" },
                            zone: "graveyard",
                            filter: { type: "Creature" },
                            count: 1,
                            prompt: "Exhume: put a creature card from your graveyard onto the battlefield.",
                            bind: "$picked",
                        },
                        {
                            op: "moveZone",
                            cards: { ref: "$picked" },
                            player: { ref: "$each" },
                            from: "graveyard",
                            to: "battlefield",
                        },
                    ],
                },
            ],
        },
    },
    // CR 101.4 + CR 400.7 — "Each player may put an artifact, creature, enchantment, or land card from their hand onto the battlefield": the same `forEach` over the players on the HAND, with a 0..1 pick (issue #4568).
    {
        rule: "effect clause",
        card: {
            name: "Show and Tell",
            manaCost: "{2}{U}",
            typeLine: "Sorcery",
            oracleText:
                "Each player may put an artifact, creature, enchantment, or land card from their hand onto the battlefield.",
            oracleId: "b83a3ba0-249e-4c39-bbf0-cb005413f7d2",
            layout: "normal",
        },
        expected: {
            name: "Show and Tell",
            types: ["Sorcery"],
            manaCost: { X: 2, U: 1 },
            oracleText:
                "Each player may put an artifact, creature, enchantment, or land card from their hand onto the battlefield.",
            effects: [
                {
                    op: "forEach",
                    select: { set: "players" },
                    effects: [
                        {
                            op: "choice",
                            kind: "choose-hand-card",
                            player: { ref: "$each" },
                            zone: "hand",
                            filter: {
                                type: [
                                    "Artifact",
                                    "Creature",
                                    "Enchantment",
                                    "Land",
                                ],
                            },
                            count: { min: 0, max: 1 },
                            prompt: "Show and Tell: put an artifact, creature, enchantment, or land card from your hand onto the battlefield (or none).",
                            bind: "$picked",
                        },
                        {
                            op: "moveZone",
                            cards: { ref: "$picked" },
                            player: { ref: "$each" },
                            from: "hand",
                            to: "battlefield",
                        },
                    ],
                },
            ],
        },
    },
    // CR 400.7 + CR 205.3 — "Whenever this creature deals damage to a player, you may put a Goblin permanent card from your hand onto the battlefield": the controller's own 0..1 hand pick filtered by creature type minus instants and sorceries, then the `moveZone` of the pick (issue #5203).
    {
        rule: "effect clause",
        card: {
            name: "Goblin Lackey",
            manaCost: "{R}",
            typeLine: "Creature — Goblin",
            oracleText:
                "Whenever this creature deals damage to a player, you may put a Goblin permanent card from your hand onto the battlefield.",
            power: "1",
            toughness: "1",
            oracleId: "213fbbdd-f1bc-4bba-9124-7b26e9a706c8",
            layout: "normal",
        },
        expected: {
            name: "Goblin Lackey",
            types: ["Creature"],
            subtypes: ["Goblin"],
            manaCost: { R: 1 },
            power: 1,
            toughness: 1,
            oracleText:
                "Whenever this creature deals damage to a player, you may put a Goblin permanent card from your hand onto the battlefield.",
            compiledTriggeredAbilities: [
                {
                    id: "goblin-lackey-trigger",
                    oracleText:
                        "Whenever this creature deals damage to a player, you may put a Goblin permanent card from your hand onto the battlefield.",
                    head: {
                        kind: "damage-dealt",
                        source: "self",
                        recipient: "player",
                    },
                    effects: [
                        {
                            op: "choice",
                            kind: "choose-hand-card",
                            player: "controller",
                            zone: "hand",
                            filter: {
                                subtype: "Goblin",
                                excludeType: ["Instant", "Sorcery"],
                            },
                            count: { min: 0, max: 1 },
                            prompt: "You may put a Goblin permanent card from your hand onto the battlefield.",
                            bind: "$picked",
                        },
                        {
                            op: "moveZone",
                            cards: { ref: "$picked" },
                            player: "controller",
                            from: "hand",
                            to: "battlefield",
                        },
                    ],
                },
            ],
        },
    },
    // CR 701.21a + CR 120.3 — "Whenever this creature is dealt damage, sacrifice that many permanents": the controller's own edict sized by the damage the head carried, `choice` count `{ ref: "$event.amount" }` (a computed exact count, issue #5559) then the `sacrifice` of the picks (issue #5203).
    {
        rule: "effect clause",
        card: {
            name: "Phyrexian Negator",
            manaCost: "{2}{B}",
            typeLine: "Creature — Phyrexian Horror",
            oracleText:
                "Whenever this creature is dealt damage, sacrifice that many permanents.",
            power: "5",
            toughness: "5",
            oracleId: "f22fcd17-bc24-41df-81ce-6d11208861b9",
            layout: "normal",
        },
        expected: {
            name: "Phyrexian Negator",
            types: ["Creature"],
            subtypes: ["Phyrexian", "Horror"],
            manaCost: { X: 2, B: 1 },
            power: 5,
            toughness: 5,
            oracleText:
                "Whenever this creature is dealt damage, sacrifice that many permanents.",
            compiledTriggeredAbilities: [
                {
                    id: "phyrexian-negator-trigger",
                    oracleText:
                        "Whenever this creature is dealt damage, sacrifice that many permanents.",
                    head: { kind: "damage-taken", scope: "self" },
                    effects: [
                        {
                            op: "choice",
                            kind: "sacrifice-permanents",
                            player: "controller",
                            zone: "battlefield",
                            // "permanents" as the shared descriptor reads
                            // it: the whole permanent-type list (the
                            // `sacrifice` frame's one spelling, issue #6630).
                            filter: {
                                type: [
                                    "Artifact",
                                    "Battle",
                                    "Creature",
                                    "Enchantment",
                                    "Land",
                                    "Planeswalker",
                                ],
                            },
                            count: { ref: "$event.amount" },
                            prompt: "Sacrifice that many permanents.",
                            bind: "$sacrifice1",
                        },
                        {
                            op: "sacrifice",
                            permanents: { ref: "$sacrifice1" },
                        },
                    ],
                },
            ],
        },
    },
    // CR 119.9 + CR 603.3d — "Whenever you gain life, target opponent loses that much life": the life-gain head's amount (`LIFE_GAINED.amount`, the life actually gained) read as the drained amount, `{ ref: "$event.amount" }`, beside the opponent announced as the trigger goes on the stack.
    {
        rule: "trigger head",
        card: {
            name: "Sanguine Bond",
            manaCost: "{3}{B}{B}",
            typeLine: "Enchantment",
            oracleText:
                "Whenever you gain life, target opponent loses that much life.",
            oracleId: "73089a39-a2f6-4aa2-a058-e6551475153d",
            layout: "normal",
        },
        expected: {
            name: "Sanguine Bond",
            types: ["Enchantment"],
            manaCost: { X: 3, B: 2 },
            oracleText:
                "Whenever you gain life, target opponent loses that much life.",
            compiledTriggeredAbilities: [
                {
                    id: "sanguine-bond-trigger",
                    oracleText:
                        "Whenever you gain life, target opponent loses that much life.",
                    head: { kind: "life-gained", scope: "you" },
                    targetRequirement: {
                        type: "player",
                        count: 1,
                        controller: "opponent",
                    },
                    effects: [
                        {
                            op: "loseLife",
                            player: { target: 0 },
                            amount: { ref: "$event.amount" },
                        },
                    ],
                },
            ],
        },
    },
    // CR 702.33e + CR 603.4 — the unnamed "if it was kicked" on a card printing one single kicker, an untargeted body. Exhibits the lone kicker's payment amount, which the canned smoke scenario casts unkicked.
    {
        rule: "kicked trigger condition",
        card: {
            name: "Krosan Druid",
            manaCost: "{2}{G}",
            typeLine: "Creature — Centaur Druid",
            oracleText:
                "Kicker {4}{G} (You may pay an additional {4}{G} as you cast this spell.)\nWhen this creature enters, if it was kicked, you gain 10 life.",
            power: "2",
            toughness: "3",
            oracleId: "1fbed9e4-86f6-4115-8468-8593e340701f",
            layout: "normal",
        },
        expected: {
            name: "Krosan Druid",
            types: ["Creature"],
            subtypes: ["Centaur", "Druid"],
            manaCost: { X: 2, G: 1 },
            power: 2,
            toughness: 3,
            oracleText:
                "Kicker {4}{G} (You may pay an additional {4}{G} as you cast this spell.)\nWhen this creature enters, if it was kicked, you gain 10 life.",
            compiledTriggeredAbilities: [
                {
                    id: "krosan-druid-trigger",
                    oracleText:
                        "When this creature enters, if it was kicked, you gain 10 life.",
                    head: { kind: "entered", scope: "self" },
                    condition: { kind: "kicker-paid", kickerId: "kicker" },
                    effects: [
                        {
                            op: "if",
                            predicate: {
                                left: { additionalCostPaid: "kicker" },
                                op: "ge",
                                right: 1,
                            },
                            then: [
                                {
                                    op: "gainLife",
                                    player: "controller",
                                    amount: 10,
                                },
                            ],
                        },
                    ],
                },
            ],
            kickers: [
                {
                    id: "kicker",
                    description: "Kicker {4}{G}",
                    mana: { X: 4, G: 1 },
                },
            ],
        },
    },
    // CR 702.33e + CR 603.4 — the same gate over a body announcing a target (CR 603.3d), here in a graveyard: the slot's zone is part of the form.
    {
        rule: "kicked trigger condition",
        card: {
            name: "Excavation Elephant",
            manaCost: "{4}{W}",
            typeLine: "Creature — Elephant",
            oracleText:
                "Kicker {1}{W} (You may pay an additional {1}{W} as you cast this spell.)\nWhen this creature enters, if it was kicked, return target artifact card from your graveyard to your hand.",
            power: "3",
            toughness: "5",
            oracleId: "45fa04ee-3b5c-45b3-8c09-bda08cca3630",
            layout: "normal",
        },
        expected: {
            name: "Excavation Elephant",
            types: ["Creature"],
            subtypes: ["Elephant"],
            manaCost: { X: 4, W: 1 },
            power: 3,
            toughness: 5,
            oracleText:
                "Kicker {1}{W} (You may pay an additional {1}{W} as you cast this spell.)\nWhen this creature enters, if it was kicked, return target artifact card from your graveyard to your hand.",
            compiledTriggeredAbilities: [
                {
                    id: "excavation-elephant-trigger",
                    oracleText:
                        "When this creature enters, if it was kicked, return target artifact card from your graveyard to your hand.",
                    head: { kind: "entered", scope: "self" },
                    condition: { kind: "kicker-paid", kickerId: "kicker" },
                    targetRequirement: {
                        type: "Artifact",
                        count: 1,
                        zone: "graveyard",
                        controller: "you",
                    },
                    effects: [
                        {
                            op: "if",
                            predicate: {
                                left: { additionalCostPaid: "kicker" },
                                op: "ge",
                                right: 1,
                            },
                            then: [
                                {
                                    op: "moveZone",
                                    target: { target: 0 },
                                    to: "hand",
                                },
                            ],
                        },
                    ],
                },
            ],
            kickers: [
                {
                    id: "kicker",
                    description: "Kicker {1}{W}",
                    mana: { X: 1, W: 1 },
                },
            ],
        },
    },
    // CR 702.33e + CR 611.2a — the same gate over a grant to the entering permanent itself, the `$source` grant the smoke scenario leaves to a per-card test.
    {
        rule: "kicked trigger condition",
        card: {
            name: "Scorch Rider",
            manaCost: "{3}{R}",
            typeLine: "Creature — Human Warrior",
            oracleText:
                "Kicker {1}{R} (You may pay an additional {1}{R} as you cast this spell.)\nWhen this creature enters, if it was kicked, it gains haste until end of turn.",
            power: "4",
            toughness: "3",
            oracleId: "8165acd4-ac62-47f1-97dd-01860aee29ee",
            layout: "normal",
        },
        expected: {
            name: "Scorch Rider",
            types: ["Creature"],
            subtypes: ["Human", "Warrior"],
            manaCost: { X: 3, R: 1 },
            power: 4,
            toughness: 3,
            oracleText:
                "Kicker {1}{R} (You may pay an additional {1}{R} as you cast this spell.)\nWhen this creature enters, if it was kicked, it gains haste until end of turn.",
            compiledTriggeredAbilities: [
                {
                    id: "scorch-rider-trigger",
                    oracleText:
                        "When this creature enters, if it was kicked, it gains haste until end of turn.",
                    head: { kind: "entered", scope: "self" },
                    condition: { kind: "kicker-paid", kickerId: "kicker" },
                    effects: [
                        {
                            op: "if",
                            predicate: {
                                left: { additionalCostPaid: "kicker" },
                                op: "ge",
                                right: 1,
                            },
                            then: [
                                {
                                    op: "grantAbility",
                                    target: { ref: "$source" },
                                    ability: "haste",
                                    duration: { phase: "end-of-turn" },
                                },
                            ],
                        },
                    ],
                },
            ],
            kickers: [
                {
                    id: "kicker",
                    description: "Kicker {1}{R}",
                    mana: { X: 1, R: 1 },
                },
            ],
        },
    },
    // CR 702.33e + CR 611.2c — the same gate over a mass grant to the creatures you control, the `$each` grant.
    {
        rule: "kicked trigger condition",
        card: {
            name: "Bog Badger",
            manaCost: "{2}{G}",
            typeLine: "Creature — Badger",
            oracleText:
                "Kicker {B} (You may pay an additional {B} as you cast this spell.)\nWhen this creature enters, if it was kicked, creatures you control gain menace until end of turn. (A creature with menace can't be blocked except by two or more creatures.)",
            power: "3",
            toughness: "3",
            oracleId: "6d8e464c-9df1-46b1-88e6-dcc7fe7b7caa",
            layout: "normal",
        },
        expected: {
            name: "Bog Badger",
            types: ["Creature"],
            subtypes: ["Badger"],
            manaCost: { X: 2, G: 1 },
            power: 3,
            toughness: 3,
            oracleText:
                "Kicker {B} (You may pay an additional {B} as you cast this spell.)\nWhen this creature enters, if it was kicked, creatures you control gain menace until end of turn. (A creature with menace can't be blocked except by two or more creatures.)",
            compiledTriggeredAbilities: [
                {
                    id: "bog-badger-trigger",
                    oracleText:
                        "When this creature enters, if it was kicked, creatures you control gain menace until end of turn.",
                    head: { kind: "entered", scope: "self" },
                    condition: { kind: "kicker-paid", kickerId: "kicker" },
                    effects: [
                        {
                            op: "if",
                            predicate: {
                                left: { additionalCostPaid: "kicker" },
                                op: "ge",
                                right: 1,
                            },
                            then: [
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
                                            op: "grantAbility",
                                            target: { ref: "$each" },
                                            ability: "menace",
                                            duration: { phase: "end-of-turn" },
                                        },
                                    ],
                                },
                            ],
                        },
                    ],
                },
            ],
            kickers: [
                { id: "kicker", description: "Kicker {B}", mana: { B: 1 } },
            ],
        },
    },
    // CR 702.33e + CR 611.2c — the same gate over a mass grant excluding the source ("other creatures you control").
    {
        rule: "kicked trigger condition",
        card: {
            name: "Blood-Sport Champion",
            manaCost: "{1}{B}",
            typeLine: "Creature — Klingon Warrior",
            oracleText:
                "Kicker {2} (You may pay an additional {2} as you cast this spell.)\nDeathtouch\nWhen this creature enters, if it was kicked, other creatures you control gain deathtouch until end of turn.",
            power: "2",
            toughness: "2",
            oracleId: "9d08cc9b-2b26-49de-80aa-962a358bfc1a",
            layout: "normal",
        },
        expected: {
            name: "Blood-Sport Champion",
            types: ["Creature"],
            subtypes: ["Klingon", "Warrior"],
            manaCost: { X: 1, B: 1 },
            power: 2,
            toughness: 2,
            oracleText:
                "Kicker {2} (You may pay an additional {2} as you cast this spell.)\nDeathtouch\nWhen this creature enters, if it was kicked, other creatures you control gain deathtouch until end of turn.",
            staticAbilities: ["deathtouch"],
            compiledTriggeredAbilities: [
                {
                    id: "blood-sport-champion-trigger",
                    oracleText:
                        "When this creature enters, if it was kicked, other creatures you control gain deathtouch until end of turn.",
                    head: { kind: "entered", scope: "self" },
                    condition: { kind: "kicker-paid", kickerId: "kicker" },
                    effects: [
                        {
                            op: "if",
                            predicate: {
                                left: { additionalCostPaid: "kicker" },
                                op: "ge",
                                right: 1,
                            },
                            then: [
                                {
                                    op: "forEach",
                                    select: {
                                        set: "permanents",
                                        zone: "battlefield",
                                        controller: "controller",
                                        filter: { type: "Creature" },
                                        excludeSource: true,
                                    },
                                    effects: [
                                        {
                                            op: "grantAbility",
                                            target: { ref: "$each" },
                                            ability: "deathtouch",
                                            duration: { phase: "end-of-turn" },
                                        },
                                    ],
                                },
                            ],
                        },
                    ],
                },
            ],
            kickers: [
                { id: "kicker", description: "Kicker {2}", mana: { X: 2 } },
            ],
        },
    },
    // CR 702.33e + CR 702.33f + CR 603.4 — "When this creature enters, if it was kicked with its {R} kicker, …": a check-time gate on ONE named kicker plus the resolution-time `additionalCostPaid` branch. Exhibits a kicker-payment amount the canned smoke scenario casts unkicked (issue #4571).
    {
        rule: "kicked trigger condition",
        card: {
            name: "Thornscape Battlemage",
            manaCost: "{2}{G}",
            typeLine: "Creature — Elf Wizard",
            oracleText:
                "Kicker {R} and/or {W} (You may pay an additional {R} and/or {W} as you cast this spell.)\nWhen this creature enters, if it was kicked with its {R} kicker, it deals 2 damage to any target.\nWhen this creature enters, if it was kicked with its {W} kicker, destroy target artifact.",
            power: "2",
            toughness: "2",
            oracleId: "8d4d6806-cb01-49e3-91cc-fb0e7f7a8684",
            layout: "normal",
        },
        expected: {
            name: "Thornscape Battlemage",
            types: ["Creature"],
            subtypes: ["Elf", "Wizard"],
            manaCost: { X: 2, G: 1 },
            power: 2,
            toughness: 2,
            oracleText:
                "Kicker {R} and/or {W} (You may pay an additional {R} and/or {W} as you cast this spell.)\nWhen this creature enters, if it was kicked with its {R} kicker, it deals 2 damage to any target.\nWhen this creature enters, if it was kicked with its {W} kicker, destroy target artifact.",
            compiledTriggeredAbilities: [
                {
                    id: "thornscape-battlemage-trigger",
                    oracleText:
                        "When this creature enters, if it was kicked with its {R} kicker, it deals 2 damage to any target.",
                    head: { kind: "entered", scope: "self" },
                    condition: { kind: "kicker-paid", kickerId: "kicker-r" },
                    targetRequirement: { type: "any", count: 1 },
                    effects: [
                        {
                            op: "if",
                            predicate: {
                                left: { additionalCostPaid: "kicker-r" },
                                op: "ge",
                                right: 1,
                            },
                            then: [
                                {
                                    op: "dealDamage",
                                    amount: 2,
                                    to: { target: 0 },
                                },
                            ],
                        },
                    ],
                },
                {
                    id: "thornscape-battlemage-trigger-2",
                    oracleText:
                        "When this creature enters, if it was kicked with its {W} kicker, destroy target artifact.",
                    head: { kind: "entered", scope: "self" },
                    condition: { kind: "kicker-paid", kickerId: "kicker-w" },
                    targetRequirement: { type: "Artifact", count: 1 },
                    effects: [
                        {
                            op: "if",
                            predicate: {
                                left: { additionalCostPaid: "kicker-w" },
                                op: "ge",
                                right: 1,
                            },
                            then: [{ op: "destroy", target: { target: 0 } }],
                        },
                    ],
                },
            ],
            kickers: [
                { id: "kicker-r", description: "Kicker {R}", mana: { R: 1 } },
                { id: "kicker-w", description: "Kicker {W}", mana: { W: 1 } },
            ],
        },
    },
    // CR 701.26b + CR 109.2 — "untap up to seven lands": a `choice` over every battlefield with a ranged runtime pick, then a `forEach` over the picks. Exhibits a runtime `count` and a runtime-selected set the canned generator does not size (issue #4571).
    {
        rule: "effect clause",
        card: {
            name: "Palinchron",
            manaCost: "{5}{U}{U}",
            typeLine: "Creature — Illusion",
            oracleText:
                "Flying\nWhen this creature enters, untap up to seven lands.\n{2}{U}{U}: Return this creature to its owner's hand.",
            power: "4",
            toughness: "5",
            oracleId: "0023888e-7bec-43e0-8dee-d1a4eb94b372",
            layout: "normal",
        },
        expected: {
            name: "Palinchron",
            types: ["Creature"],
            subtypes: ["Illusion"],
            manaCost: { X: 5, U: 2 },
            power: 4,
            toughness: 5,
            oracleText:
                "Flying\nWhen this creature enters, untap up to seven lands.\n{2}{U}{U}: Return this creature to its owner's hand.",
            staticAbilities: ["flying"],
            activatedAbilities: [
                {
                    id: "palinchron-ability",
                    oracleText:
                        "{2}{U}{U}: Return this creature to its owner's hand.",
                    cost: { mana: { X: 2, U: 2 } },
                    useStack: true,
                    effects: [
                        {
                            op: "moveZone",
                            target: { ref: "$source" },
                            to: "hand",
                        },
                    ],
                },
            ],
            compiledTriggeredAbilities: [
                {
                    id: "palinchron-trigger",
                    oracleText:
                        "When this creature enters, untap up to seven lands.",
                    head: { kind: "entered", scope: "self" },
                    effects: [
                        {
                            op: "choice",
                            kind: "choose-permanents",
                            player: "controller",
                            zone: "battlefield",
                            allControllers: true,
                            filter: { type: "Land" },
                            count: { min: 0, max: 7 },
                            prompt: "Untap up to seven lands.",
                            bind: "$untapped1",
                        },
                        {
                            op: "forEach",
                            select: { set: "bound", ref: "$untapped1" },
                            effects: [
                                {
                                    op: "tapUntap",
                                    action: "untap",
                                    target: { ref: "$each" },
                                },
                            ],
                        },
                    ],
                },
            ],
        },
    },
    // CR 107.1b + CR 107.3 — "you gain X life, where X is the number of cards in your hand minus 4": a `difference` of a hand count and a constant, an arithmetic combination the canned predictor does not size (issue #4571).
    {
        rule: "effect clause",
        card: {
            name: "Ivory Tower",
            manaCost: "{1}",
            typeLine: "Artifact",
            oracleText:
                "At the beginning of your upkeep, you gain X life, where X is the number of cards in your hand minus 4.",
            oracleId: "d416a4ed-9f16-4a8b-8aee-03c630e1eb6c",
            layout: "normal",
        },
        expected: {
            name: "Ivory Tower",
            types: ["Artifact"],
            manaCost: { X: 1 },
            oracleText:
                "At the beginning of your upkeep, you gain X life, where X is the number of cards in your hand minus 4.",
            compiledTriggeredAbilities: [
                {
                    id: "ivory-tower-trigger",
                    oracleText:
                        "At the beginning of your upkeep, you gain X life, where X is the number of cards in your hand minus 4.",
                    head: { kind: "phase", phase: "UPKEEP", scope: "your" },
                    effects: [
                        {
                            op: "gainLife",
                            player: "controller",
                            amount: {
                                difference: {
                                    from: {
                                        count: {
                                            zone: "hand",
                                            controller: "controller",
                                        },
                                    },
                                    minus: 4,
                                },
                            },
                        },
                    ],
                },
            ],
        },
    },
    // CR 508.1 + CR 613.4c — "it gets +2/+0 until end of turn for each other attacking Goblin": a `pump` whose power is a scaled `count` of attacking creatures excluding the source, an amount the canned generator does not model (issue #4571).
    {
        rule: "effect clause",
        card: {
            name: "Goblin Piledriver",
            manaCost: "{1}{R}",
            typeLine: "Creature — Goblin Warrior",
            oracleText:
                "Protection from blue (This creature can't be blocked, targeted, dealt damage, or enchanted by anything blue.)\nWhenever this creature attacks, it gets +2/+0 until end of turn for each other attacking Goblin.",
            power: "1",
            toughness: "2",
            oracleId: "4d74d12b-1ffb-482f-8bac-635a8d4d32e9",
            layout: "normal",
        },
        expected: {
            name: "Goblin Piledriver",
            types: ["Creature"],
            subtypes: ["Goblin", "Warrior"],
            manaCost: { X: 1, R: 1 },
            power: 1,
            toughness: 2,
            oracleText:
                "Protection from blue (This creature can't be blocked, targeted, dealt damage, or enchanted by anything blue.)\nWhenever this creature attacks, it gets +2/+0 until end of turn for each other attacking Goblin.",
            staticAbilities: ["protection from blue"],
            compiledTriggeredAbilities: [
                {
                    id: "goblin-piledriver-trigger",
                    oracleText:
                        "Whenever this creature attacks, it gets +2/+0 until end of turn for each other attacking Goblin.",
                    head: { kind: "attacks" },
                    effects: [
                        {
                            op: "pump",
                            target: { ref: "$source" },
                            power: {
                                count: {
                                    zone: "battlefield",
                                    acrossAllPlayers: true,
                                    filter: {
                                        type: "Creature",
                                        subtype: "Goblin",
                                        isAttacking: true,
                                        excludeSource: true,
                                    },
                                    times: 2,
                                },
                            },
                            toughness: 0,
                            duration: { phase: "end-of-turn" },
                        },
                    ],
                },
            ],
        },
    },
    // CR 702.33f — the {G} and {U} kicker ids of the same per-kicker gate (a smoke form is keyed by the kicker id it reads), so the Battlemage cycle's other kickers clear too (issue #4571).
    {
        rule: "kicked trigger condition",
        card: {
            name: "Sunscape Battlemage",
            manaCost: "{2}{W}",
            typeLine: "Creature — Human Wizard",
            oracleText:
                "Kicker {1}{G} and/or {2}{U} (You may pay an additional {1}{G} and/or {2}{U} as you cast this spell.)\nWhen this creature enters, if it was kicked with its {1}{G} kicker, destroy target creature with flying.\nWhen this creature enters, if it was kicked with its {2}{U} kicker, draw two cards.",
            power: "2",
            toughness: "2",
            oracleId: "c8fd2232-e499-4889-a2ca-e486ea87d02b",
            layout: "normal",
        },
        expected: {
            name: "Sunscape Battlemage",
            types: ["Creature"],
            subtypes: ["Human", "Wizard"],
            manaCost: { X: 2, W: 1 },
            power: 2,
            toughness: 2,
            oracleText:
                "Kicker {1}{G} and/or {2}{U} (You may pay an additional {1}{G} and/or {2}{U} as you cast this spell.)\nWhen this creature enters, if it was kicked with its {1}{G} kicker, destroy target creature with flying.\nWhen this creature enters, if it was kicked with its {2}{U} kicker, draw two cards.",
            compiledTriggeredAbilities: [
                {
                    id: "sunscape-battlemage-trigger",
                    oracleText:
                        "When this creature enters, if it was kicked with its {1}{G} kicker, destroy target creature with flying.",
                    head: { kind: "entered", scope: "self" },
                    condition: { kind: "kicker-paid", kickerId: "kicker-g" },
                    targetRequirement: {
                        type: "Creature",
                        count: 1,
                        requireAbility: "flying",
                    },
                    effects: [
                        {
                            op: "if",
                            predicate: {
                                left: { additionalCostPaid: "kicker-g" },
                                op: "ge",
                                right: 1,
                            },
                            then: [{ op: "destroy", target: { target: 0 } }],
                        },
                    ],
                },
                {
                    id: "sunscape-battlemage-trigger-2",
                    oracleText:
                        "When this creature enters, if it was kicked with its {2}{U} kicker, draw two cards.",
                    head: { kind: "entered", scope: "self" },
                    condition: { kind: "kicker-paid", kickerId: "kicker-u" },
                    effects: [
                        {
                            op: "if",
                            predicate: {
                                left: { additionalCostPaid: "kicker-u" },
                                op: "ge",
                                right: 1,
                            },
                            then: [
                                { op: "draw", player: "controller", count: 2 },
                            ],
                        },
                    ],
                },
            ],
            kickers: [
                {
                    id: "kicker-g",
                    description: "Kicker {1}{G}",
                    mana: { X: 1, G: 1 },
                },
                {
                    id: "kicker-u",
                    description: "Kicker {2}{U}",
                    mana: { X: 2, U: 1 },
                },
            ],
        },
    },
    // CR 702.33f — the {B} and {G} kicker ids of the per-kicker gate (issue #4571).
    {
        rule: "kicked trigger condition",
        card: {
            name: "Thunderscape Battlemage",
            manaCost: "{2}{R}",
            typeLine: "Creature — Human Wizard",
            oracleText:
                "Kicker {1}{B} and/or {G} (You may pay an additional {1}{B} and/or {G} as you cast this spell.)\nWhen this creature enters, if it was kicked with its {1}{B} kicker, target player discards two cards.\nWhen this creature enters, if it was kicked with its {G} kicker, destroy target enchantment.",
            power: "2",
            toughness: "2",
            oracleId: "9aa66e7d-d5e3-4c48-9c68-b61ff2af0b1a",
            layout: "normal",
        },
        expected: {
            name: "Thunderscape Battlemage",
            types: ["Creature"],
            subtypes: ["Human", "Wizard"],
            manaCost: { X: 2, R: 1 },
            power: 2,
            toughness: 2,
            oracleText:
                "Kicker {1}{B} and/or {G} (You may pay an additional {1}{B} and/or {G} as you cast this spell.)\nWhen this creature enters, if it was kicked with its {1}{B} kicker, target player discards two cards.\nWhen this creature enters, if it was kicked with its {G} kicker, destroy target enchantment.",
            compiledTriggeredAbilities: [
                {
                    id: "thunderscape-battlemage-trigger",
                    oracleText:
                        "When this creature enters, if it was kicked with its {1}{B} kicker, target player discards two cards.",
                    head: { kind: "entered", scope: "self" },
                    condition: { kind: "kicker-paid", kickerId: "kicker-b" },
                    targetRequirement: { type: "player", count: 1 },
                    effects: [
                        {
                            op: "if",
                            predicate: {
                                left: { additionalCostPaid: "kicker-b" },
                                op: "ge",
                                right: 1,
                            },
                            then: [
                                {
                                    op: "choice",
                                    kind: "discard-hand",
                                    player: { target: 0 },
                                    zone: "hand",
                                    count: 2,
                                    prompt: "Discard two cards.",
                                    bind: "$discard1",
                                },
                                {
                                    op: "discard",
                                    player: { target: 0 },
                                    cards: { ref: "$discard1" },
                                },
                            ],
                        },
                    ],
                },
                {
                    id: "thunderscape-battlemage-trigger-2",
                    oracleText:
                        "When this creature enters, if it was kicked with its {G} kicker, destroy target enchantment.",
                    head: { kind: "entered", scope: "self" },
                    condition: { kind: "kicker-paid", kickerId: "kicker-g" },
                    targetRequirement: { type: "Enchantment", count: 1 },
                    effects: [
                        {
                            op: "if",
                            predicate: {
                                left: { additionalCostPaid: "kicker-g" },
                                op: "ge",
                                right: 1,
                            },
                            then: [{ op: "destroy", target: { target: 0 } }],
                        },
                    ],
                },
            ],
            kickers: [
                {
                    id: "kicker-b",
                    description: "Kicker {1}{B}",
                    mana: { X: 1, B: 1 },
                },
                { id: "kicker-g", description: "Kicker {G}", mana: { G: 1 } },
            ],
        },
    },
    // CR 508.1 + CR 613.4c — "it gets +1/+1 until end of turn for each other attacking Kavu": the same scaled-count pump on BOTH stats (the smoke form differs from the +2/+0 power-only one), clearing Kavu Mauler (issue #4571).
    {
        rule: "effect clause",
        card: {
            name: "Kavu Mauler",
            manaCost: "{4}{G}{G}",
            typeLine: "Creature — Kavu",
            oracleText:
                "Trample\nWhenever this creature attacks, it gets +1/+1 until end of turn for each other attacking Kavu.",
            power: "4",
            toughness: "4",
            oracleId: "6ffbcaba-5437-4fb6-a2d6-e94b1e6dc1d2",
            layout: "normal",
        },
        expected: {
            name: "Kavu Mauler",
            types: ["Creature"],
            subtypes: ["Kavu"],
            manaCost: { X: 4, G: 2 },
            power: 4,
            toughness: 4,
            oracleText:
                "Trample\nWhenever this creature attacks, it gets +1/+1 until end of turn for each other attacking Kavu.",
            staticAbilities: ["trample"],
            compiledTriggeredAbilities: [
                {
                    id: "kavu-mauler-trigger",
                    oracleText:
                        "Whenever this creature attacks, it gets +1/+1 until end of turn for each other attacking Kavu.",
                    head: { kind: "attacks" },
                    effects: [
                        {
                            op: "pump",
                            target: { ref: "$source" },
                            power: {
                                count: {
                                    zone: "battlefield",
                                    acrossAllPlayers: true,
                                    filter: {
                                        type: "Creature",
                                        subtype: "Kavu",
                                        isAttacking: true,
                                        excludeSource: true,
                                    },
                                },
                            },
                            toughness: {
                                count: {
                                    zone: "battlefield",
                                    acrossAllPlayers: true,
                                    filter: {
                                        type: "Creature",
                                        subtype: "Kavu",
                                        isAttacking: true,
                                        excludeSource: true,
                                    },
                                },
                            },
                            duration: { phase: "end-of-turn" },
                        },
                    ],
                },
            ],
        },
    },
    // CR 608.2h + CR 119.3 — "Exile target creature. Its controller gains life
    // equal to its power": the recipient is the controller read off the
    // snapshot the exile took, a player parameter that is a `ref` the canned
    // smoke scenario cannot size (issue #4573).
    {
        rule: "effect clause",
        card: {
            oracleId: "b1544f21-7e98-461b-aed5-e748b0168c52",
            name: "Swords to Plowshares",
            manaCost: "{W}",
            typeLine: "Instant",
            oracleText:
                "Exile target creature. Its controller gains life equal to its power.",
            layout: "normal",
        },
        expected: {
            name: "Swords to Plowshares",
            types: ["Instant"],
            manaCost: { W: 1 },
            oracleText:
                "Exile target creature. Its controller gains life equal to its power.",
            effects: [
                { op: "exile", target: { target: 0 }, bind: "$that1" },
                {
                    op: "gainLife",
                    player: { ref: "$that1.controller" },
                    amount: { ref: "$that1.power" },
                },
            ],
            targetRequirement: { type: "Creature", count: 1 },
        },
    },
    // CR 109.4 + CR 608.2h — "Destroy target nonblack creature. Its controller
    // loses 2 life": the loser is the controller read off the snapshot the
    // destroy took, a player parameter that is a `ref` the canned smoke
    // scenario cannot size — the loss twin of Swords to Plowshares' gain.
    {
        rule: "effect clause",
        card: {
            oracleId: "f1eafb69-e7c0-4a22-9e73-6bc32168a7c5",
            name: "Hideous End",
            manaCost: "{1}{B}{B}",
            typeLine: "Instant",
            oracleText:
                "Destroy target nonblack creature. Its controller loses 2 life.",
            layout: "normal",
        },
        expected: {
            name: "Hideous End",
            types: ["Instant"],
            manaCost: { X: 1, B: 2 },
            oracleText:
                "Destroy target nonblack creature. Its controller loses 2 life.",
            effects: [
                { op: "destroy", target: { target: 0 }, bind: "$that1" },
                {
                    op: "loseLife",
                    player: { ref: "$that1.controller" },
                    amount: 2,
                },
            ],
            targetRequirement: {
                type: "Creature",
                count: 1,
                excludeColors: ["B"],
            },
        },
    },
    // CR 101.4 + CR 119.3 — "When this creature enters, each player loses 1
    // life": a `forEach` over the players whose loss names the member,
    // `$each` — a player parameter that is a `ref` the canned smoke scenario
    // cannot size.
    {
        rule: "effect clause",
        card: {
            oracleId: "e4ad4b81-3685-4f95-84c0-755263b9d3b1",
            name: "Maggot Carrier",
            manaCost: "{B}",
            typeLine: "Creature — Zombie",
            oracleText: "When this creature enters, each player loses 1 life.",
            power: "1",
            toughness: "1",
            layout: "normal",
        },
        expected: {
            name: "Maggot Carrier",
            types: ["Creature"],
            subtypes: ["Zombie"],
            manaCost: { B: 1 },
            power: 1,
            toughness: 1,
            oracleText: "When this creature enters, each player loses 1 life.",
            compiledTriggeredAbilities: [
                {
                    id: "maggot-carrier-trigger",
                    oracleText:
                        "When this creature enters, each player loses 1 life.",
                    head: { kind: "entered", scope: "self" },
                    effects: [
                        {
                            op: "forEach",
                            select: { set: "players" },
                            effects: [
                                {
                                    op: "loseLife",
                                    player: { ref: "$each" },
                                    amount: 1,
                                },
                            ],
                        },
                    ],
                },
            ],
        },
    },
    // CR 101.4 + CR 121.1 — "Each player draws two cards": the draw fanned
    // out over the players, its player the iterated `$each`.
    {
        rule: "effect clause",
        card: {
            oracleId: "6d42dff5-97ec-4768-b112-84a3584d0b87",
            name: "Vision Skeins",
            manaCost: "{1}{U}",
            typeLine: "Instant",
            oracleText: "Each player draws two cards.",
            layout: "normal",
        },
        expected: {
            name: "Vision Skeins",
            types: ["Instant"],
            manaCost: { X: 1, U: 1 },
            oracleText: "Each player draws two cards.",
            effects: [
                {
                    op: "forEach",
                    select: { set: "players" },
                    effects: [
                        { op: "draw", player: { ref: "$each" }, count: 2 },
                    ],
                },
            ],
        },
    },
    // CR 101.4 + CR 701.9a — "each player discards a card": every player
    // chooses in APNAP order, then the discards happen together
    // (`simultaneous`), each by the iterated `$each`.
    {
        rule: "effect clause",
        card: {
            oracleId: "4880c976-b417-48e4-98a2-9e5a8da0d758",
            name: "Sibsig Icebreakers",
            manaCost: "{2}{B}",
            typeLine: "Creature — Zombie",
            oracleText:
                "When this creature enters, each player discards a card.",
            power: "2",
            toughness: "3",
            layout: "normal",
        },
        expected: {
            name: "Sibsig Icebreakers",
            types: ["Creature"],
            subtypes: ["Zombie"],
            manaCost: { X: 2, B: 1 },
            power: 2,
            toughness: 3,
            oracleText:
                "When this creature enters, each player discards a card.",
            compiledTriggeredAbilities: [
                {
                    id: "sibsig-icebreakers-trigger",
                    oracleText:
                        "When this creature enters, each player discards a card.",
                    head: { kind: "entered", scope: "self" },
                    effects: [
                        {
                            op: "forEach",
                            select: { set: "players" },
                            simultaneous: true,
                            effects: [
                                {
                                    op: "choice",
                                    kind: "discard-hand",
                                    player: { ref: "$each" },
                                    zone: "hand",
                                    count: 1,
                                    prompt: "Discard a card.",
                                    bind: "$discard1",
                                },
                                {
                                    op: "discard",
                                    player: { ref: "$each" },
                                    cards: { ref: "$discard1" },
                                },
                            ],
                        },
                    ],
                },
            ],
        },
    },
    // CR 101.4 + CR 701.17a — "each player mills three cards": the mill fanned
    // out over the players, its player the iterated `$each`.
    {
        rule: "effect clause",
        card: {
            oracleId: "11776f73-f504-4f19-b5b6-2f58279f8b15",
            name: "Sibsig Host",
            manaCost: "{4}{B}",
            typeLine: "Creature — Zombie",
            oracleText:
                "When this creature enters, each player mills three cards.",
            power: "2",
            toughness: "6",
            layout: "normal",
        },
        expected: {
            name: "Sibsig Host",
            types: ["Creature"],
            subtypes: ["Zombie"],
            manaCost: { X: 4, B: 1 },
            power: 2,
            toughness: 6,
            oracleText:
                "When this creature enters, each player mills three cards.",
            compiledTriggeredAbilities: [
                {
                    id: "sibsig-host-trigger",
                    oracleText:
                        "When this creature enters, each player mills three cards.",
                    head: { kind: "entered", scope: "self" },
                    effects: [
                        {
                            op: "forEach",
                            select: { set: "players" },
                            effects: [
                                {
                                    op: "mill",
                                    player: { ref: "$each" },
                                    count: 3,
                                },
                            ],
                        },
                    ],
                },
            ],
        },
    },
    // CR 510.1 + CR 701.21a — "Whenever this creature deals combat damage to a
    // player, that player sacrifices a creature of their choice": "that
    // player" is the damaged player, `DAMAGE_DEALT.damagedPlayer`, the same
    // referent the "deals damage to a player" head names. Exhibits a
    // sacrifice choice by an `$event` player.
    {
        rule: "trigger head",
        card: {
            oracleId: "2e55fc03-779c-4a71-beb7-aa0ade738c24",
            name: "Demon of Loathing",
            manaCost: "{5}{B}{B}",
            typeLine: "Creature — Demon",
            oracleText:
                "Flying, trample\nWhenever this creature deals combat damage to a player, that player sacrifices a creature of their choice.",
            power: "7",
            toughness: "7",
            layout: "normal",
        },
        expected: {
            name: "Demon of Loathing",
            types: ["Creature"],
            subtypes: ["Demon"],
            manaCost: { X: 5, B: 2 },
            power: 7,
            toughness: 7,
            oracleText:
                "Flying, trample\nWhenever this creature deals combat damage to a player, that player sacrifices a creature of their choice.",
            staticAbilities: ["flying", "trample"],
            compiledTriggeredAbilities: [
                {
                    id: "demon-of-loathing-trigger",
                    oracleText:
                        "Whenever this creature deals combat damage to a player, that player sacrifices a creature of their choice.",
                    head: { kind: "combat-damage-to-player" },
                    effects: [
                        {
                            op: "choice",
                            kind: "sacrifice-permanents",
                            player: { ref: "$event.damagedPlayer" },
                            zone: "battlefield",
                            filter: { type: "Creature" },
                            count: 1,
                            prompt: "Sacrifice a creature.",
                            bind: "$sacrifice1",
                        },
                        { op: "sacrifice", permanents: { ref: "$sacrifice1" } },
                    ],
                },
            ],
        },
    },
    // CR 201.2 + CR 404.1 — "Draw a card, then draw cards equal to the number
    // of cards named {self} in all graveyards": a count over every player's
    // graveyard filtered by an exact name, neither of which the canned smoke
    // scenario can synthesise (issue #4573).
    {
        rule: "effect clause",
        card: {
            oracleId: "1ca25379-d194-4670-a7bf-525ad11cf436",
            name: "Accumulated Knowledge",
            manaCost: "{1}{U}",
            typeLine: "Instant",
            oracleText:
                "Draw a card, then draw cards equal to the number of cards named Accumulated Knowledge in all graveyards.",
            layout: "normal",
        },
        expected: {
            name: "Accumulated Knowledge",
            types: ["Instant"],
            manaCost: { X: 1, U: 1 },
            oracleText:
                "Draw a card, then draw cards equal to the number of cards named Accumulated Knowledge in all graveyards.",
            effects: [
                { op: "draw", player: "controller", count: 1 },
                {
                    op: "draw",
                    player: "controller",
                    count: {
                        count: {
                            zone: "graveyard",
                            acrossAllPlayers: true,
                            filter: { name: "Accumulated Knowledge" },
                        },
                    },
                },
            ],
        },
    },
    // CR 101.4 + CR 701.21a — "Each player chooses from among the permanents
    // they control an artifact, a creature, an enchantment, and a land, then
    // sacrifices the rest": `chooseCategorized` acts on `$each`, which the
    // canned smoke scenario does not model (issue #4573).
    {
        rule: "effect clause",
        card: {
            oracleId: "b0479ca4-e925-4aa7-a4fa-f7e01f899ac5",
            name: "Cataclysm",
            manaCost: "{2}{W}{W}",
            typeLine: "Sorcery",
            oracleText:
                "Each player chooses from among the permanents they control an artifact, a creature, an enchantment, and a land, then sacrifices the rest.",
            layout: "normal",
        },
        expected: {
            name: "Cataclysm",
            types: ["Sorcery"],
            manaCost: { X: 2, W: 2 },
            oracleText:
                "Each player chooses from among the permanents they control an artifact, a creature, an enchantment, and a land, then sacrifices the rest.",
            effects: [
                {
                    op: "forEach",
                    select: { set: "players" },
                    simultaneous: true,
                    effects: [
                        {
                            op: "chooseCategorized",
                            player: { ref: "$each" },
                            zone: "battlefield",
                            categories: [
                                {
                                    label: "Artifact",
                                    filter: { type: "Artifact" },
                                },
                                {
                                    label: "Creature",
                                    filter: { type: "Creature" },
                                },
                                {
                                    label: "Enchantment",
                                    filter: { type: "Enchantment" },
                                },
                                { label: "Land", filter: { type: "Land" } },
                            ],
                            onPicked: "keep",
                            sweep: { action: "sacrifice" },
                            prompt: "Choose an artifact, a creature, an enchantment, and a land to keep; the rest are sacrificed.",
                        },
                    ],
                },
            ],
        },
    },
    // CR 101.4 + CR 701.21a — "Each player chooses from the lands they control a land of each basic land type, then sacrifices the rest": `chooseCategorized` over the five basic land types acts on `$each`, which the canned smoke scenario does not model (issue #5501).
    {
        rule: "effect clause",
        card: {
            oracleId: "4a7b89b2-5fe9-4d39-9d42-3ca78bcf6d40",
            name: "Global Ruin",
            manaCost: "{4}{W}",
            typeLine: "Sorcery",
            oracleText:
                "Each player chooses from the lands they control a land of each basic land type, then sacrifices the rest.",
            layout: "normal",
        },
        expected: {
            name: "Global Ruin",
            types: ["Sorcery"],
            manaCost: { X: 4, W: 1 },
            oracleText:
                "Each player chooses from the lands they control a land of each basic land type, then sacrifices the rest.",
            effects: [
                {
                    op: "forEach",
                    select: { set: "players" },
                    simultaneous: true,
                    effects: [
                        {
                            op: "chooseCategorized",
                            player: { ref: "$each" },
                            zone: "battlefield",
                            categories: [
                                {
                                    label: "Plains",
                                    filter: { subtype: "Plains" },
                                },
                                {
                                    label: "Island",
                                    filter: { subtype: "Island" },
                                },
                                {
                                    label: "Swamp",
                                    filter: { subtype: "Swamp" },
                                },
                                {
                                    label: "Mountain",
                                    filter: { subtype: "Mountain" },
                                },
                                {
                                    label: "Forest",
                                    filter: { subtype: "Forest" },
                                },
                            ],
                            onPicked: "keep",
                            sweep: {
                                filter: { type: "Land" },
                                action: "sacrifice",
                            },
                            prompt: "Choose a land of each basic land type to keep; the rest are sacrificed.",
                        },
                    ],
                },
            ],
        },
    },
    // CR 101.4 — "Each player chooses a land they control of each basic land type. Return those lands to their owners' hands.": the two-sentence bounce, `chooseCategorized` on `$each` (issue #5501).
    {
        rule: "effect clause",
        card: {
            oracleId: "a7be1624-04cc-4ed5-8b05-63b633893dee",
            name: "Planar Overlay",
            manaCost: "{2}{U}",
            typeLine: "Sorcery",
            oracleText:
                "Each player chooses a land they control of each basic land type. Return those lands to their owners' hands.",
            layout: "normal",
        },
        expected: {
            name: "Planar Overlay",
            types: ["Sorcery"],
            manaCost: { X: 2, U: 1 },
            oracleText:
                "Each player chooses a land they control of each basic land type. Return those lands to their owners' hands.",
            effects: [
                {
                    op: "forEach",
                    select: { set: "players" },
                    effects: [
                        {
                            op: "chooseCategorized",
                            player: { ref: "$each" },
                            zone: "battlefield",
                            categories: [
                                {
                                    label: "Plains",
                                    filter: { subtype: "Plains" },
                                },
                                {
                                    label: "Island",
                                    filter: { subtype: "Island" },
                                },
                                {
                                    label: "Swamp",
                                    filter: { subtype: "Swamp" },
                                },
                                {
                                    label: "Mountain",
                                    filter: { subtype: "Mountain" },
                                },
                                {
                                    label: "Forest",
                                    filter: { subtype: "Forest" },
                                },
                            ],
                            onPicked: "returnToHand",
                            prompt: "Choose a land of each basic land type to return to hand.",
                        },
                    ],
                },
            ],
        },
    },
    // CR 701.20a + CR 701.9a — "Each player reveals their hand, chooses one card of each color from it, then discards all other nonland cards": reveal and `chooseCategorized` on `$each` (issue #5501).
    {
        rule: "effect clause",
        card: {
            oracleId: "cd16634e-b894-4cff-9d5b-408932863c1f",
            name: "Noxious Vapors",
            manaCost: "{1}{B}{B}",
            typeLine: "Sorcery",
            oracleText:
                "Each player reveals their hand, chooses one card of each color from it, then discards all other nonland cards.",
            layout: "normal",
        },
        expected: {
            name: "Noxious Vapors",
            types: ["Sorcery"],
            manaCost: { X: 1, B: 2 },
            oracleText:
                "Each player reveals their hand, chooses one card of each color from it, then discards all other nonland cards.",
            effects: [
                {
                    op: "forEach",
                    select: { set: "players" },
                    effects: [
                        {
                            op: "reveal",
                            player: { ref: "$each" },
                            zone: "hand",
                        },
                    ],
                },
                {
                    op: "forEach",
                    select: { set: "players" },
                    effects: [
                        {
                            op: "chooseCategorized",
                            player: { ref: "$each" },
                            zone: "hand",
                            categories: [
                                { label: "White", filter: { color: "W" } },
                                { label: "Blue", filter: { color: "U" } },
                                { label: "Black", filter: { color: "B" } },
                                { label: "Red", filter: { color: "R" } },
                                { label: "Green", filter: { color: "G" } },
                            ],
                            onPicked: "keep",
                            sweep: {
                                filter: { excludeType: "Land" },
                                action: "discard",
                            },
                            prompt: "Choose one card of each color to keep.",
                        },
                    ],
                },
            ],
        },
    },
    // CR 608.2h + CR 119.3 — "Destroy target artifact. It can't be
    // regenerated. That artifact's controller gains life equal to its mana
    // value": the same acted-on controller as Swords to Plowshares, with the
    // amount read off the snapshot's mana value rather than its power
    // (issue #4573).
    {
        rule: "effect clause",
        card: {
            oracleId: "8d6e39b0-a190-40a0-a8e1-ee82f477376f",
            name: "Crumble",
            manaCost: "{G}",
            typeLine: "Instant",
            oracleText:
                "Destroy target artifact. It can't be regenerated. That artifact's controller gains life equal to its mana value.",
            layout: "normal",
        },
        expected: {
            name: "Crumble",
            types: ["Instant"],
            manaCost: { G: 1 },
            oracleText:
                "Destroy target artifact. It can't be regenerated. That artifact's controller gains life equal to its mana value.",
            effects: [
                {
                    op: "destroy",
                    target: { target: 0 },
                    cantBeRegenerated: true,
                    bind: "$that1",
                },
                {
                    op: "gainLife",
                    player: { ref: "$that1.controller" },
                    amount: { ref: "$that1.manaValue" },
                },
            ],
            targetRequirement: { type: "Artifact", count: 1 },
        },
    },
    // CR 120.1 + CR 202.3 + CR 608.2h — "Destroy target artifact. That
    // artifact deals damage equal to its mana value to this creature": the
    // DEALER is the object the destroy acted on, read off its `bind` snapshot
    // (issue #4572), exhibiting the "amount is a runtime snapshot" and
    // "dealDamage lands on $source" card-dependent forms.
    {
        rule: "effect clause",
        card: {
            oracleId: "0afc2d2f-4fdb-440f-9c35-45bf103c0437",
            name: "Goblin Tinkerer",
            manaCost: "{1}{R}",
            typeLine: "Creature — Goblin Artificer",
            oracleText:
                "{R}, {T}: Destroy target artifact. That artifact deals damage equal to its mana value to this creature.",
            power: "1",
            toughness: "2",
            layout: "normal",
        },
        expected: {
            name: "Goblin Tinkerer",
            types: ["Creature"],
            subtypes: ["Goblin", "Artificer"],
            manaCost: { X: 1, R: 1 },
            power: 1,
            toughness: 2,
            oracleText:
                "{R}, {T}: Destroy target artifact. That artifact deals damage equal to its mana value to this creature.",
            activatedAbilities: [
                {
                    id: "goblin-tinkerer-ability",
                    oracleText:
                        "{R}, {T}: Destroy target artifact. That artifact deals damage equal to its mana value to this creature.",
                    cost: { mana: { R: 1 }, tap: true },
                    useStack: true,
                    effects: [
                        {
                            op: "destroy",
                            target: { target: 0 },
                            bind: "$that1",
                        },
                        {
                            op: "dealDamage",
                            amount: { ref: "$that1.manaValue" },
                            to: { ref: "$source" },
                            source: { ref: "$that1" },
                        },
                    ],
                    targetRequirement: { type: "Artifact", count: 1 },
                },
            ],
        },
    },
    // CR 702.8a + CR 603.7a — the Mirage flash permission and its off-timing
    // cleanup sacrifice. Exhibits `delayedTrigger` capturing `$source` and the
    // `sacrifice` of that capture, armed by an entered trigger gated on
    // `castOffSorceryTiming` (issue #5256).
    {
        rule: "flash cast cleanup sacrifice",
        card: {
            oracleId: "2636aafa-83f9-4b72-b729-04e1c3aa0eec",
            name: "Spider Climb",
            manaCost: "{G}",
            typeLine: "Enchantment — Aura",
            oracleText:
                "You may cast this spell as though it had flash. If you cast it any time a sorcery couldn't have been cast, the controller of the permanent it becomes sacrifices it at the beginning of the next cleanup step.\nEnchant creature\nEnchanted creature gets +0/+3 and has reach. (It can block creatures with flying.)",
            layout: "normal",
        },
        expected: {
            name: "Spider Climb",
            types: ["Enchantment"],
            subtypes: ["Aura"],
            manaCost: { G: 1 },
            oracleText:
                "You may cast this spell as though it had flash. If you cast it any time a sorcery couldn't have been cast, the controller of the permanent it becomes sacrifices it at the beginning of the next cleanup step.\nEnchant creature\nEnchanted creature gets +0/+3 and has reach. (It can block creatures with flying.)",
            compiledTriggeredAbilities: [
                {
                    id: "spider-climb-cleanup-sacrifice",
                    oracleText:
                        "If you cast it any time a sorcery couldn't have been cast, the controller of the permanent it becomes sacrifices it at the beginning of the next cleanup step.",
                    head: { kind: "entered", scope: "self" },
                    condition: { kind: "cast-off-sorcery-timing" },
                    effects: [
                        {
                            op: "delayedTrigger",
                            timing: "next-cleanup-step",
                            oracleText:
                                "At the beginning of the next cleanup step, the controller of this permanent sacrifices it.",
                            capture: { $becomes: { ref: "$source" } },
                            effects: [
                                {
                                    op: "sacrifice",
                                    target: { ref: "$becomes" },
                                },
                            ],
                        },
                    ],
                },
            ],
            compiledStaticEffects: [
                { kind: "pt-buff", appliesTo: "host", power: 0, toughness: 3 },
                { kind: "keyword-grant", appliesTo: "host", keyword: "reach" },
            ],
            castAsThoughFlash: true,
            targetRequirement: { type: "Creature", count: 1 },
        },
    },
    // CR 603.7a + CR 111.1 — "Sacrifice it at the beginning of the next end
    // step" after a token is created: the delayed body sacrifices the token
    // `createToken` bound (issue #5256).
    {
        rule: "effect clause",
        card: {
            oracleId: "c5f5b7e5-af1e-4c8a-8d44-3e2152955d4e",
            name: "Tidal Wave",
            manaCost: "{2}{U}",
            typeLine: "Instant",
            oracleText:
                "Create a 5/5 blue Wall creature token with defender. Sacrifice it at the beginning of the next end step.",
            layout: "normal",
        },
        expected: {
            name: "Tidal Wave",
            types: ["Instant"],
            manaCost: { X: 2, U: 1 },
            oracleText:
                "Create a 5/5 blue Wall creature token with defender. Sacrifice it at the beginning of the next end step.",
            effects: [
                {
                    op: "createToken",
                    token: {
                        name: "Wall",
                        types: ["Creature"],
                        subtypes: ["Wall"],
                        power: 5,
                        toughness: 5,
                        colors: ["U"],
                        staticAbilities: ["defender"],
                    },
                    controller: "controller",
                    bind: "$that1",
                },
                {
                    op: "delayedTrigger",
                    timing: "next-end-step",
                    oracleText:
                        "Sacrifice it at the beginning of the next end step.",
                    capture: { $captured: { ref: "$that1" } },
                    effects: [
                        { op: "sacrifice", target: { ref: "$captured" } },
                    ],
                },
            ],
        },
    },
    // CR 603.7a + CR 111.1 — "Exile it at the beginning of the next end step"
    // after a token is created, on an activated ability: the delayed body
    // exiles the token `createToken` bound (issue #5256).
    {
        rule: "effect clause",
        card: {
            oracleId: "650949ca-609b-46c5-bc6b-6f782cdcb6d2",
            name: "Rakdos Guildmage",
            manaCost: "{B/R}{B/R}",
            typeLine: "Creature — Zombie Shaman",
            oracleText:
                "({B/R} can be paid with either {B} or {R}.)\n{3}{B}, Discard a card: Target creature gets -2/-2 until end of turn.\n{3}{R}: Create a 2/1 red Goblin creature token with haste. Exile it at the beginning of the next end step.",
            power: "2",
            toughness: "2",
            layout: "normal",
        },
        expected: {
            name: "Rakdos Guildmage",
            types: ["Creature"],
            subtypes: ["Zombie", "Shaman"],
            manaCost: {
                hybrid: [
                    ["B", "R"],
                    ["B", "R"],
                ],
            },
            power: 2,
            toughness: 2,
            oracleText:
                "({B/R} can be paid with either {B} or {R}.)\n{3}{B}, Discard a card: Target creature gets -2/-2 until end of turn.\n{3}{R}: Create a 2/1 red Goblin creature token with haste. Exile it at the beginning of the next end step.",
            activatedAbilities: [
                {
                    id: "rakdos-guildmage-ability",
                    oracleText:
                        "{3}{B}, Discard a card: Target creature gets -2/-2 until end of turn.",
                    cost: {
                        mana: { X: 3, B: 1 },
                        discardFilter: { filter: {}, count: 1 },
                    },
                    useStack: true,
                    effects: [
                        {
                            op: "pump",
                            target: { target: 0 },
                            power: -2,
                            toughness: -2,
                            duration: { phase: "end-of-turn" },
                        },
                    ],
                    targetRequirement: { type: "Creature", count: 1 },
                },
                {
                    id: "rakdos-guildmage-ability-2",
                    oracleText:
                        "{3}{R}: Create a 2/1 red Goblin creature token with haste. Exile it at the beginning of the next end step.",
                    cost: { mana: { X: 3, R: 1 } },
                    useStack: true,
                    effects: [
                        {
                            op: "createToken",
                            token: {
                                name: "Goblin",
                                types: ["Creature"],
                                subtypes: ["Goblin"],
                                power: 2,
                                toughness: 1,
                                colors: ["R"],
                                staticAbilities: ["haste"],
                            },
                            controller: "controller",
                            bind: "$that1",
                        },
                        {
                            op: "delayedTrigger",
                            timing: "next-end-step",
                            oracleText:
                                "Exile it at the beginning of the next end step.",
                            capture: { $captured: { ref: "$that1" } },
                            effects: [
                                { op: "exile", target: { ref: "$captured" } },
                            ],
                        },
                    ],
                },
            ],
        },
    },
    // CR 701.23a (search) + CR 701.23b (stated quality) + CR 702.34a
    // (flashback) + CR 404.1 (graveyard) + CR 701.24a (shuffle) — "Search
    // target player's library for up to three cards with flashback and put
    // them into that player's graveyard. Then the player shuffles.": the
    // optional range narrowed by a `hasFlashback` filter. Exhibits the
    // runtime-sized `{ min, max }` `choice` count and the `moveZone` out of
    // the target's library the canned generator cannot model.
    {
        rule: "effect clause",
        card: {
            oracleId: "938f48a9-766e-41d3-a425-9c3a6adf675b",
            name: "Quiet Speculation",
            manaCost: "{2}{U}",
            typeLine: "Sorcery",
            oracleText:
                "Search target player's library for up to three cards with flashback and put them into that player's graveyard. Then the player shuffles.",
            layout: "normal",
        },
        expected: {
            name: "Quiet Speculation",
            types: ["Sorcery"],
            manaCost: { X: 2, U: 1 },
            oracleText:
                "Search target player's library for up to three cards with flashback and put them into that player's graveyard. Then the player shuffles.",
            effects: [
                {
                    op: "choice",
                    kind: "search-library",
                    player: "controller",
                    zone: "library",
                    zoneOwnerId: { target: 0 },
                    filter: { hasFlashback: true },
                    count: { min: 0, max: 3 },
                    prompt: "Search that player's library for up to three cards with flashback.",
                    bind: "$found1",
                },
                {
                    op: "moveZone",
                    cards: { ref: "$found1" },
                    player: { target: 0 },
                    from: "library",
                    to: "graveyard",
                },
                {
                    op: "libraryLook",
                    action: "shuffle",
                    player: { target: 0 },
                },
            ],
            targetRequirement: { type: "player", count: 1 },
        },
    },
    // CR 701.23a (search) + CR 701.23b (stated quality) + CR 406.1 (exile) +
    // CR 701.24a (shuffle) — "Search target player's library for a card and
    // exile it. Then that player shuffles.": the controller searches the
    // TARGET player's library and the find is exiled, so its owner is denied
    // it. Exhibits the card-dependent forms the canned generator cannot
    // model: a `choice` sized at RUNTIME by the target's library, and a
    // `moveZone` of the picked cards out of that library (issue #5252).
    {
        rule: "effect clause",
        card: {
            oracleId: "36e937a9-e15e-4404-bcdd-c2b0943a34ad",
            name: "Extract",
            manaCost: "{U}",
            typeLine: "Sorcery",
            oracleText:
                "Search target player's library for a card and exile it. Then that player shuffles.",
            layout: "normal",
        },
        expected: {
            name: "Extract",
            types: ["Sorcery"],
            manaCost: { U: 1 },
            oracleText:
                "Search target player's library for a card and exile it. Then that player shuffles.",
            effects: [
                {
                    op: "choice",
                    kind: "search-library",
                    player: "controller",
                    zone: "library",
                    zoneOwnerId: { target: 0 },
                    count: 1,
                    prompt: "Search that player's library for a card.",
                    bind: "$found1",
                },
                {
                    op: "moveZone",
                    cards: { ref: "$found1" },
                    player: { target: 0 },
                    from: "library",
                    to: "exile",
                },
                {
                    op: "libraryLook",
                    action: "shuffle",
                    player: { target: 0 },
                },
            ],
            targetRequirement: { type: "player", count: 1 },
        },
    },
    // CR 701.23a (search) + CR 701.23b (stated quality) + CR 406.1 (exile) +
    // CR 701.24a (shuffle) — "Search target player's library for up to seven
    // cards and exile them. Then that player shuffles.": the optional range of
    // the target-library search. Exhibits the runtime-sized `{ min, max }`
    // `choice` count the canned generator cannot size (issue #5252).
    {
        rule: "effect clause",
        card: {
            oracleId: "8daed4d8-1a43-4452-85dd-51b320714489",
            name: "Denying Wind",
            manaCost: "{7}{U}{U}",
            typeLine: "Sorcery",
            oracleText:
                "Search target player's library for up to seven cards and exile them. Then that player shuffles.",
            layout: "normal",
        },
        expected: {
            name: "Denying Wind",
            types: ["Sorcery"],
            manaCost: { X: 7, U: 2 },
            oracleText:
                "Search target player's library for up to seven cards and exile them. Then that player shuffles.",
            effects: [
                {
                    op: "choice",
                    kind: "search-library",
                    player: "controller",
                    zone: "library",
                    zoneOwnerId: { target: 0 },
                    count: { min: 0, max: 7 },
                    prompt: "Search that player's library for up to seven cards.",
                    bind: "$found1",
                },
                {
                    op: "moveZone",
                    cards: { ref: "$found1" },
                    player: { target: 0 },
                    from: "library",
                    to: "exile",
                },
                {
                    op: "libraryLook",
                    action: "shuffle",
                    player: { target: 0 },
                },
            ],
            targetRequirement: { type: "player", count: 1 },
        },
    },
    // CR 303.4f + CR 113.6b — "you may return this card from your graveyard to
    // the battlefield attached to that creature": an Aura returning from the
    // graveyard to the host the effect names, the creature the head fired for.
    // Exhibits `moveZone` of `$source` out of the graveyard with `attachTo`.
    {
        rule: "effect clause",
        card: {
            oracleId: "3535daf2-7dce-4fda-92ce-ad2a1ee95197",
            name: "Dragon Breath",
            manaCost: "{1}{R}",
            typeLine: "Enchantment — Aura",
            oracleText:
                "Enchant creature\nEnchanted creature has haste.\n{R}: Enchanted creature gets +1/+0 until end of turn.\nWhen a creature with mana value 6 or greater enters, you may return this card from your graveyard to the battlefield attached to that creature.",
            layout: "normal",
        },
        expected: {
            name: "Dragon Breath",
            types: ["Enchantment"],
            subtypes: ["Aura"],
            manaCost: { X: 1, R: 1 },
            oracleText:
                "Enchant creature\nEnchanted creature has haste.\n{R}: Enchanted creature gets +1/+0 until end of turn.\nWhen a creature with mana value 6 or greater enters, you may return this card from your graveyard to the battlefield attached to that creature.",
            activatedAbilities: [
                {
                    id: "dragon-breath-ability",
                    oracleText:
                        "{R}: Enchanted creature gets +1/+0 until end of turn.",
                    cost: { mana: { R: 1 } },
                    useStack: true,
                    effects: [
                        {
                            op: "pump",
                            target: { ref: "$host" },
                            power: 1,
                            toughness: 0,
                            duration: { phase: "end-of-turn" },
                        },
                    ],
                },
            ],
            compiledTriggeredAbilities: [
                {
                    id: "dragon-breath-trigger",
                    oracleText:
                        "When a creature with mana value 6 or greater enters, you may return this card from your graveyard to the battlefield attached to that creature.",
                    head: {
                        kind: "entered",
                        scope: "any",
                        filter: { types: ["Creature"], manaValueAtLeast: 6 },
                    },
                    zone: "graveyard",
                    effects: [
                        {
                            op: "mayPay",
                            player: "controller",
                            prompt: "Return this card from your graveyard to the battlefield attached to that creature?",
                            bind: "$may1",
                        },
                        {
                            op: "if",
                            predicate: { binding: "$may1" },
                            then: [
                                {
                                    op: "moveZone",
                                    target: { ref: "$source" },
                                    from: "graveyard",
                                    to: "battlefield",
                                    attachTo: { ref: "$event.instanceId" },
                                },
                            ],
                        },
                    ],
                },
            ],
            compiledStaticEffects: [
                { kind: "keyword-grant", appliesTo: "host", keyword: "haste" },
            ],
            targetRequirement: { type: "Creature", count: 1 },
        },
    },
    // CR 603.2 + CR 701.6a + CR 122.1 — "Whenever an opponent casts a spell,
    // counter that spell and put a depletion counter on this enchantment. If
    // there are three or more depletion counters on this enchantment,
    // sacrifice it.": the cast head's `$event.spell` countered with no
    // announcement, and the source's own tally gating its sacrifice. Exhibits
    // `counter` on a spell the canned smoke scenario cannot stage and an `if`
    // reading a runtime tally it does not size.
    {
        rule: "trigger head",
        card: {
            oracleId: "f2fc46e2-5e19-4999-a4cd-1e84697066c1",
            name: "Decree of Silence",
            manaCost: "{6}{U}{U}",
            typeLine: "Enchantment",
            oracleText:
                "Whenever an opponent casts a spell, counter that spell and put a depletion counter on this enchantment. If there are three or more depletion counters on this enchantment, sacrifice it.\nCycling {4}{U}{U} ({4}{U}{U}, Discard this card: Draw a card.)\nWhen you cycle this card, you may counter target spell.",
            layout: "normal",
        },
        expected: {
            name: "Decree of Silence",
            types: ["Enchantment"],
            manaCost: {
                X: 6,
                U: 2,
            },
            oracleText:
                "Whenever an opponent casts a spell, counter that spell and put a depletion counter on this enchantment. If there are three or more depletion counters on this enchantment, sacrifice it.\nCycling {4}{U}{U} ({4}{U}{U}, Discard this card: Draw a card.)\nWhen you cycle this card, you may counter target spell.",
            activatedAbilities: [
                {
                    id: "cycling",
                    oracleText:
                        "Cycling {4}{U}{U} ({4}{U}{U}, Discard this card: Draw a card.)",
                    cost: {
                        mana: {
                            generic: 4,
                            U: 2,
                        },
                        discardThis: true,
                        cyclingCost: true,
                    },
                    activateFromHand: true,
                    useStack: true,
                    effects: [
                        {
                            op: "draw",
                            player: "controller",
                            count: 1,
                        },
                    ],
                },
            ],
            compiledTriggeredAbilities: [
                {
                    id: "decree-of-silence-trigger",
                    oracleText:
                        "Whenever an opponent casts a spell, counter that spell and put a depletion counter on this enchantment. If there are three or more depletion counters on this enchantment, sacrifice it.",
                    head: {
                        kind: "spell-cast",
                        scope: "opponent",
                    },
                    effects: [
                        {
                            op: "counter",
                            target: {
                                ref: "$event.spell",
                            },
                        },
                        {
                            op: "counters",
                            action: "add",
                            counter: "depletion",
                            target: {
                                ref: "$source",
                            },
                            count: 1,
                        },
                        {
                            op: "if",
                            predicate: {
                                left: {
                                    counters: {
                                        of: {
                                            ref: "$source",
                                        },
                                        type: "depletion",
                                    },
                                },
                                op: "ge",
                                right: 3,
                            },
                            then: [
                                {
                                    op: "sacrifice",
                                    target: {
                                        ref: "$source",
                                    },
                                },
                            ],
                        },
                    ],
                },
                {
                    id: "decree-of-silence-trigger-2",
                    oracleText:
                        "When you cycle this card, you may counter target spell.",
                    head: {
                        kind: "cycled",
                    },
                    targetRequirement: {
                        type: "spell",
                        count: 1,
                    },
                    effects: [
                        {
                            op: "mayPay",
                            player: "controller",
                            prompt: "Counter target spell?",
                            bind: "$may1",
                        },
                        {
                            op: "if",
                            predicate: {
                                binding: "$may1",
                            },
                            then: [
                                {
                                    op: "counter",
                                    target: {
                                        target: 0,
                                    },
                                },
                            ],
                        },
                    ],
                },
            ],
        },
    },
    // CR 701.23a (search) + CR 701.20a (reveal) — Land Grant: "Search your
    // library for a Forest card, reveal that card, put it into your hand, then
    // shuffle", behind the reveal-hand alternative cost (CR 118.9). The
    // tutor's `choice` filters on a SUBTYPE, a runtime-sized shape the
    // basic-land fixture above does not exhibit, so the Forest tutor reaches
    // no card without this row.
    {
        rule: "effect clause",
        card: {
            oracleId: "e36f4649-934d-4e8a-bd5f-39f164ea6937",
            name: "Land Grant",
            manaCost: "{1}{G}",
            typeLine: "Sorcery",
            oracleText:
                "If you have no land cards in hand, you may reveal your hand rather than pay this spell's mana cost.\nSearch your library for a Forest card, reveal that card, put it into your hand, then shuffle.",
            layout: "normal",
        },
        expected: {
            name: "Land Grant",
            types: ["Sorcery"],
            manaCost: {
                X: 1,
                G: 1,
            },
            oracleText:
                "If you have no land cards in hand, you may reveal your hand rather than pay this spell's mana cost.\nSearch your library for a Forest card, reveal that card, put it into your hand, then shuffle.",
            effects: [
                {
                    op: "choice",
                    kind: "search-library",
                    player: "controller",
                    zone: "library",
                    filter: {
                        subtype: "Forest",
                    },
                    count: {
                        min: 0,
                        max: 1,
                    },
                    prompt: "Search your library for a Forest card.",
                    bind: "$found1",
                },
                {
                    op: "reveal",
                    player: "controller",
                    cards: {
                        ref: "$found1",
                    },
                },
                {
                    op: "moveZone",
                    cards: {
                        ref: "$found1",
                    },
                    player: "controller",
                    from: "library",
                    to: "hand",
                },
                {
                    op: "libraryLook",
                    action: "shuffle",
                    player: "controller",
                },
            ],
            alternativeCosts: [
                {
                    id: "reveal-hand-no-land-cards",
                    description: "Reveal your hand",
                    condition: {
                        kind: "no-hand-cards",
                        filter: {
                            type: "Land",
                        },
                    },
                    revealHand: true,
                },
            ],
        },
    },
    // CR 608.2c + CR 615.12 + CR 614.9 + CR 603.7a — "that creature" / "the
    // creature" after ONE announced creature target name that target: the
    // regeneration lock, the recipient-bound damage lock and a delayed dies
    // trigger whose body exiles the card from the graveyard. Exhibits
    // `moveZone` of a captured departed object, a zone change the canned smoke
    // scenario does not model.
    {
        rule: "effect clause",
        card: {
            oracleId: "84050a10-e1f1-413e-aa21-5c1f47bb2a64",
            name: "Whippoorwill",
            manaCost: "{G}",
            typeLine: "Creature — Bird",
            oracleText:
                "{G}{G}, {T}: Target creature can't be regenerated this turn. Damage that would be dealt to that creature this turn can't be prevented or dealt instead to another permanent or player. When the creature dies this turn, exile the creature.",
            power: "1",
            toughness: "1",
            layout: "normal",
        },
        expected: {
            name: "Whippoorwill",
            types: ["Creature"],
            subtypes: ["Bird"],
            manaCost: { G: 1 },
            power: 1,
            toughness: 1,
            oracleText:
                "{G}{G}, {T}: Target creature can't be regenerated this turn. Damage that would be dealt to that creature this turn can't be prevented or dealt instead to another permanent or player. When the creature dies this turn, exile the creature.",
            activatedAbilities: [
                {
                    id: "whippoorwill-ability",
                    oracleText:
                        "{G}{G}, {T}: Target creature can't be regenerated this turn. Damage that would be dealt to that creature this turn can't be prevented or dealt instead to another permanent or player. When the creature dies this turn, exile the creature.",
                    cost: { mana: { G: 2 }, tap: true },
                    useStack: true,
                    effects: [
                        { op: "preventRegeneration", target: { target: 0 } },
                        { op: "lockDamage", target: { target: 0 } },
                        {
                            op: "delayedTrigger",
                            timing: "dies",
                            oracleText:
                                "When the creature dies this turn, exile the creature.",
                            watch: { target: 0 },
                            capture: { $captured: { target: 0 } },
                            effects: [
                                {
                                    op: "moveZone",
                                    target: { ref: "$captured" },
                                    from: "graveyard",
                                    to: "exile",
                                },
                            ],
                        },
                    ],
                    targetRequirement: { type: "Creature", count: 1 },
                },
            ],
        },
    },
    // CR 603.3d + CR 701.20a — "that player chooses target player who controls
    // more creatures than they do and is their opponent. The first player may
    // reveal cards … until they reveal a creature card": the head's player
    // digs, behind a cost-free `mayPay`. Exhibits `mayPay` and
    // `revealUntilMatch` on an `$event` player, a recipient the canned smoke
    // scenario cannot pick (issue #5692).
    {
        rule: "effect clause",
        card: {
            oracleId: "cf14de50-d123-400c-862e-2c95fd2aa23f",
            name: "Oath of Druids",
            manaCost: "{1}{G}",
            typeLine: "Enchantment",
            oracleText:
                "At the beginning of each player's upkeep, that player chooses target player who controls more creatures than they do and is their opponent. The first player may reveal cards from the top of their library until they reveal a creature card. If the first player does, that player puts that card onto the battlefield and all other cards revealed this way into their graveyard.",
            layout: "normal",
        },
        expected: {
            name: "Oath of Druids",
            types: ["Enchantment"],
            manaCost: { X: 1, G: 1 },
            oracleText:
                "At the beginning of each player's upkeep, that player chooses target player who controls more creatures than they do and is their opponent. The first player may reveal cards from the top of their library until they reveal a creature card. If the first player does, that player puts that card onto the battlefield and all other cards revealed this way into their graveyard.",
            compiledTriggeredAbilities: [
                {
                    id: "oath-of-druids-trigger",
                    oracleText:
                        "At the beginning of each player's upkeep, that player chooses target player who controls more creatures than they do and is their opponent. The first player may reveal cards from the top of their library until they reveal a creature card. If the first player does, that player puts that card onto the battlefield and all other cards revealed this way into their graveyard.",
                    head: { kind: "phase", phase: "UPKEEP", scope: "each" },
                    targetRequirement: {
                        type: "player",
                        count: 1,
                        playerControlsMoreThan: {
                            type: "Creature",
                            than: "active",
                        },
                    },
                    effects: [
                        {
                            op: "mayPay",
                            player: { ref: "$event.activePlayerId" },
                            prompt: "Reveal cards from the top of your library until you reveal a creature card?",
                            bind: "$revealed",
                        },
                        {
                            op: "if",
                            predicate: { binding: "$revealed" },
                            then: [
                                {
                                    op: "revealUntilMatch",
                                    player: { ref: "$event.activePlayerId" },
                                    filter: { type: "Creature" },
                                    match: "battlefield",
                                    rest: "graveyard",
                                },
                            ],
                        },
                    ],
                },
            ],
        },
    },
    // CR 701.12a + CR 608.2b — "exchange control of this creature
    // and up to one target creature an opponent controls. If you don't or can't
    // make an exchange, sacrifice this creature. This ability still resolves if
    // its target becomes illegal.": the three sentences are one ability. Exhibits
    // `gainControl` and `sacrifice` of `$source`, which the canned smoke scenario
    // does not model.
    {
        rule: "effect clause",
        card: {
            oracleId: "7f06c098-6482-4bf3-a9a1-110d6d5b5703",
            name: "Gilded Drake",
            manaCost: "{1}{U}",
            typeLine: "Creature — Drake",
            oracleText:
                "Flying\nWhen this creature enters, exchange control of this creature and up to one target creature an opponent controls. If you don't or can't make an exchange, sacrifice this creature. This ability still resolves if its target becomes illegal.",
            power: "3",
            toughness: "3",
            layout: "normal",
        },
        expected: {
            name: "Gilded Drake",
            types: ["Creature"],
            subtypes: ["Drake"],
            manaCost: {
                X: 1,
                U: 1,
            },
            power: 3,
            toughness: 3,
            oracleText:
                "Flying\nWhen this creature enters, exchange control of this creature and up to one target creature an opponent controls. If you don't or can't make an exchange, sacrifice this creature. This ability still resolves if its target becomes illegal.",
            staticAbilities: ["flying"],
            compiledTriggeredAbilities: [
                {
                    id: "gilded-drake-trigger",
                    oracleText:
                        "When this creature enters, exchange control of this creature and up to one target creature an opponent controls. If you don't or can't make an exchange, sacrifice this creature. This ability still resolves if its target becomes illegal.",
                    head: {
                        kind: "entered",
                        scope: "self",
                    },
                    resolvesIfTargetsIllegal: true,
                    targetRequirement: {
                        type: "Creature",
                        count: {
                            min: 0,
                            max: 1,
                        },
                        controller: "opponent",
                    },
                    effects: [
                        {
                            op: "if",
                            predicate: {
                                objectMatchesFilter: {
                                    ref: "$source",
                                },
                                filter: {},
                                controlledBy: "controller",
                            },
                            then: [
                                {
                                    op: "if",
                                    predicate: {
                                        targetIsAnother: {
                                            target: 0,
                                        },
                                    },
                                    then: [
                                        {
                                            op: "gainControl",
                                            target: {
                                                ref: "$source",
                                            },
                                            controller: {
                                                controllerOf: {
                                                    target: 0,
                                                },
                                            },
                                        },
                                        {
                                            op: "gainControl",
                                            target: {
                                                target: 0,
                                            },
                                            controller: "controller",
                                        },
                                    ],
                                    else: [
                                        {
                                            op: "sacrifice",
                                            target: {
                                                ref: "$source",
                                            },
                                        },
                                    ],
                                },
                            ],
                        },
                    ],
                },
            ],
        },
    },
    // CR 608.2h + CR 702.29c — "When you cycle this card, you may have it deal
    // X damage to target creature, where X is the number of Goblins on the
    // battlefield": "have it deal" is "it deals" behind a head whose "it" is
    // the source, and the count carries no controller (CR 109.2). Exhibits a
    // `count` over every player's battlefield, a set the canned smoke scenario
    // cannot size (issue #5709).
    {
        rule: "effect clause",
        card: {
            oracleId: "467ea3e3-7767-405a-9d1a-8fa5de696376",
            name: "Gempalm Incinerator",
            manaCost: "{2}{R}",
            typeLine: "Creature — Goblin",
            oracleText:
                "Cycling {1}{R} ({1}{R}, Discard this card: Draw a card.)\nWhen you cycle this card, you may have it deal X damage to target creature, where X is the number of Goblins on the battlefield.",
            power: "2",
            toughness: "1",
            layout: "normal",
        },
        expected: {
            name: "Gempalm Incinerator",
            types: ["Creature"],
            subtypes: ["Goblin"],
            manaCost: {
                X: 2,
                R: 1,
            },
            power: 2,
            toughness: 1,
            oracleText:
                "Cycling {1}{R} ({1}{R}, Discard this card: Draw a card.)\nWhen you cycle this card, you may have it deal X damage to target creature, where X is the number of Goblins on the battlefield.",
            activatedAbilities: [
                {
                    id: "cycling",
                    oracleText:
                        "Cycling {1}{R} ({1}{R}, Discard this card: Draw a card.)",
                    cost: {
                        mana: {
                            generic: 1,
                            R: 1,
                        },
                        discardThis: true,
                        cyclingCost: true,
                    },
                    activateFromHand: true,
                    useStack: true,
                    effects: [
                        {
                            op: "draw",
                            player: "controller",
                            count: 1,
                        },
                    ],
                },
            ],
            compiledTriggeredAbilities: [
                {
                    id: "gempalm-incinerator-trigger",
                    oracleText:
                        "When you cycle this card, you may have it deal X damage to target creature, where X is the number of Goblins on the battlefield.",
                    head: {
                        kind: "cycled",
                    },
                    targetRequirement: {
                        type: "Creature",
                        count: 1,
                    },
                    effects: [
                        {
                            op: "mayPay",
                            player: "controller",
                            prompt: "Have it deal X damage to target creature, where X is the number of Goblins on the battlefield?",
                            bind: "$may1",
                        },
                        {
                            op: "if",
                            predicate: {
                                binding: "$may1",
                            },
                            then: [
                                {
                                    op: "dealDamage",
                                    amount: {
                                        count: {
                                            zone: "battlefield",
                                            acrossAllPlayers: true,
                                            filter: {
                                                subtype: "Goblin",
                                            },
                                        },
                                    },
                                    to: {
                                        target: 0,
                                    },
                                },
                            ],
                        },
                    ],
                },
            ],
        },
    },
    // CR 603.7a — "Return this artifact / it / that card to … at the beginning
    // of the next end step": a delayed trigger whose body is one zone move.
    // Rakalite exhibits the `$source` capture, Liberate the capture of an
    // exiled card's binding, Dragon Mask the capture of the announced target.
    {
        rule: "effect clause",
        card: {
            oracleId: "0fd7c711-3ff4-4691-914f-242e6737066c",
            name: "Rakalite",
            manaCost: "{6}",
            typeLine: "Artifact",
            oracleText:
                "{2}: Prevent the next 1 damage that would be dealt to any target this turn. Return this artifact to its owner's hand at the beginning of the next end step.",
            layout: "normal",
        },
        expected: {
            name: "Rakalite",
            types: ["Artifact"],
            manaCost: { X: 6 },
            oracleText:
                "{2}: Prevent the next 1 damage that would be dealt to any target this turn. Return this artifact to its owner's hand at the beginning of the next end step.",
            activatedAbilities: [
                {
                    id: "rakalite-ability",
                    oracleText:
                        "{2}: Prevent the next 1 damage that would be dealt to any target this turn. Return this artifact to its owner's hand at the beginning of the next end step.",
                    cost: { mana: { X: 2 } },
                    useStack: true,
                    effects: [
                        {
                            op: "preventDamage",
                            mode: "next-n",
                            to: { target: 0 },
                            amount: 1,
                            duration: { phase: "end-of-turn" },
                        },
                        {
                            op: "delayedTrigger",
                            timing: "next-end-step",
                            oracleText:
                                "Return this artifact to its owner's hand at the beginning of the next end step.",
                            capture: { $self: { ref: "$source" } },
                            effects: [
                                {
                                    op: "moveZone",
                                    target: { ref: "$self" },
                                    to: "hand",
                                },
                            ],
                        },
                    ],
                    targetRequirement: { type: "any", count: 1 },
                },
            ],
        },
    },
    {
        rule: "effect clause",
        card: {
            oracleId: "96794470-31ea-478f-b11c-dc8342a508e2",
            name: "Liberate",
            manaCost: "{1}{W}",
            typeLine: "Instant",
            oracleText:
                "Exile target creature you control. Return that card to the battlefield under its owner's control at the beginning of the next end step.",
            layout: "normal",
        },
        expected: {
            name: "Liberate",
            types: ["Instant"],
            manaCost: { X: 1, W: 1 },
            oracleText:
                "Exile target creature you control. Return that card to the battlefield under its owner's control at the beginning of the next end step.",
            effects: [
                { op: "exile", target: { target: 0 }, bind: "$that1" },
                {
                    op: "delayedTrigger",
                    timing: "next-end-step",
                    oracleText:
                        "Return that card to the battlefield under its owner's control at the beginning of the next end step.",
                    capture: { $c: { ref: "$that1" } },
                    effects: [
                        {
                            op: "moveZone",
                            target: { ref: "$c" },
                            from: "exile",
                            to: "battlefield",
                        },
                    ],
                },
            ],
            targetRequirement: {
                type: "Creature",
                count: 1,
                controller: "you",
            },
        },
    },
    {
        rule: "effect clause",
        card: {
            oracleId: "b5109270-b052-489c-951c-d4b21a41ff6f",
            name: "Dragon Mask",
            manaCost: "{3}",
            typeLine: "Artifact",
            oracleText:
                "{3}, {T}: Target creature you control gets +2/+2 until end of turn. Return it to its owner's hand at the beginning of the next end step.",
            layout: "normal",
        },
        expected: {
            name: "Dragon Mask",
            types: ["Artifact"],
            manaCost: { X: 3 },
            oracleText:
                "{3}, {T}: Target creature you control gets +2/+2 until end of turn. Return it to its owner's hand at the beginning of the next end step.",
            activatedAbilities: [
                {
                    id: "dragon-mask-ability",
                    oracleText:
                        "{3}, {T}: Target creature you control gets +2/+2 until end of turn. Return it to its owner's hand at the beginning of the next end step.",
                    cost: { mana: { X: 3 }, tap: true },
                    useStack: true,
                    effects: [
                        {
                            op: "pump",
                            target: { target: 0 },
                            power: 2,
                            toughness: 2,
                            duration: { phase: "end-of-turn" },
                        },
                        {
                            op: "delayedTrigger",
                            timing: "next-end-step",
                            oracleText:
                                "Return it to its owner's hand at the beginning of the next end step.",
                            capture: { $c: { target: 0 } },
                            effects: [
                                {
                                    op: "moveZone",
                                    target: { ref: "$c" },
                                    to: "hand",
                                },
                            ],
                        },
                    ],
                    targetRequirement: {
                        type: "Creature",
                        count: 1,
                        controller: "you",
                    },
                },
            ],
        },
    },
    // CR 608.2c + CR 608.2h + CR 701.23h — "For each creature exiled this
    // way, its controller searches their library for a basic land card. Those
    // players put those cards onto the battlefield tapped, then shuffle.": the
    // exile binds what it moved inside the overload sweep, and one `forEach`
    // over the players runs the search chain for each player who lost a
    // creature. Exhibits `boundCount` over a sweep's captures and Ops acting
    // on `$each`, which the canned smoke scenario does not model.
    {
        rule: "effect clause",
        card: {
            oracleId: "499a4715-6776-461b-bee4-22ed172d455e",
            name: "Winds of Abandon",
            manaCost: "{1}{W}",
            typeLine: "Sorcery",
            oracleText:
                'Exile target creature you don\'t control. For each creature exiled this way, its controller searches their library for a basic land card. Those players put those cards onto the battlefield tapped, then shuffle.\nOverload {4}{W}{W} (You may cast this spell for its overload cost. If you do, change "target" in its text to "each.")',
            layout: "normal",
        },
        expected: {
            name: "Winds of Abandon",
            types: ["Sorcery"],
            manaCost: { X: 1, W: 1 },
            oracleText:
                'Exile target creature you don\'t control. For each creature exiled this way, its controller searches their library for a basic land card. Those players put those cards onto the battlefield tapped, then shuffle.\nOverload {4}{W}{W} (You may cast this spell for its overload cost. If you do, change "target" in its text to "each.")',
            overload: {
                id: "overload",
                description: "Overload {4}{W}{W}",
                mana: { X: 4, W: 2 },
            },
            targetRequirement: {
                type: "Creature",
                count: 1,
                controller: "opponent",
            },
            effects: [
                {
                    op: "forEach",
                    select: { set: "targets" },
                    effects: [
                        {
                            op: "exile",
                            target: { ref: "$each" },
                            bind: "$exiled2",
                        },
                    ],
                },
                {
                    op: "forEach",
                    select: { set: "players" },
                    effects: [
                        {
                            op: "if",
                            predicate: {
                                left: {
                                    boundCount: {
                                        of: { ref: "$exiled2" },
                                        controller: { ref: "$each" },
                                    },
                                },
                                op: "ge",
                                right: 1,
                            },
                            then: [
                                {
                                    op: "choice",
                                    kind: "search-library",
                                    player: { ref: "$each" },
                                    zone: "library",
                                    filter: {
                                        type: "Land",
                                        supertype: "Basic",
                                    },
                                    count: {
                                        min: 0,
                                        max: {
                                            boundCount: {
                                                of: { ref: "$exiled2" },
                                                controller: { ref: "$each" },
                                            },
                                        },
                                    },
                                    prompt: "Search your library for a basic land card for each of your creatures exiled this way.",
                                    bind: "$found1",
                                },
                                {
                                    op: "moveZone",
                                    cards: { ref: "$found1" },
                                    player: { ref: "$each" },
                                    from: "library",
                                    to: "battlefield",
                                    tapped: true,
                                },
                                {
                                    op: "libraryLook",
                                    action: "shuffle",
                                    player: { ref: "$each" },
                                },
                            ],
                        },
                    ],
                },
            ],
        },
    },
    // CR 608.2c + CR 400.7 + CR 701.23a — "Exile all cards from target
    // player's graveyard other than basic land cards. For each card exiled this
    // way, search that player's library for all cards with the same name …":
    // the three sentences fold into one `forEach` over the graveyard. Exhibits
    // the `forEach` construct over a runtime-selected set and `moveZone` by
    // name, which the canned smoke scenario does not model.
    {
        rule: "effect clause",
        card: {
            oracleId: "3abd345a-69a5-486e-ada9-dd1ca0decc28",
            name: "Haunting Echoes",
            manaCost: "{3}{B}{B}",
            typeLine: "Sorcery",
            oracleText:
                "Exile all cards from target player's graveyard other than basic land cards. For each card exiled this way, search that player's library for all cards with the same name as that card and exile them. Then that player shuffles.",
            layout: "normal",
        },
        expected: {
            name: "Haunting Echoes",
            types: ["Sorcery"],
            manaCost: { X: 3, B: 2 },
            oracleText:
                "Exile all cards from target player's graveyard other than basic land cards. For each card exiled this way, search that player's library for all cards with the same name as that card and exile them. Then that player shuffles.",
            effects: [
                {
                    op: "forEach",
                    select: {
                        set: "graveyard",
                        controller: { target: 0 },
                        filter: {
                            any: [
                                { excludeType: "Land" },
                                { excludeSupertype: "Basic" },
                            ],
                        },
                    },
                    effects: [
                        {
                            op: "moveZone",
                            player: { target: 0 },
                            fromZones: ["graveyard"],
                            filter: {
                                name: { ref: "$each.name" },
                                any: [
                                    { excludeType: "Land" },
                                    { excludeSupertype: "Basic" },
                                ],
                            },
                            to: "exile",
                        },
                        {
                            op: "moveZone",
                            player: { target: 0 },
                            fromZones: ["library"],
                            filter: { name: { ref: "$each.name" } },
                            to: "exile",
                        },
                    ],
                },
                { op: "libraryLook", action: "shuffle", player: { target: 0 } },
            ],
            targetRequirement: { type: "player", count: 1 },
        },
    },
    // CR 701.26a + CR 122.1 — "that player taps an untapped artifact, creature,
    // or land they control for each fade counter on this artifact": the choice's
    // size is the source's live counter count and its chooser the head's
    // player, both runtime bindings the canned smoke scenario does not model.
    {
        rule: "effect clause",
        card: {
            oracleId: "c4ea0931-43e0-4214-9e0b-213eee3a7e69",
            name: "Tangle Wire",
            manaCost: "{3}",
            typeLine: "Artifact",
            oracleText:
                "Fading 4 (This artifact enters with four fade counters on it. At the beginning of your upkeep, remove a fade counter from it. If you can't, sacrifice it.)\nAt the beginning of each player's upkeep, that player taps an untapped artifact, creature, or land they control for each fade counter on this artifact.",
            layout: "normal",
        },
        expected: {
            name: "Tangle Wire",
            types: ["Artifact"],
            manaCost: { X: 3 },
            oracleText:
                "Fading 4 (This artifact enters with four fade counters on it. At the beginning of your upkeep, remove a fade counter from it. If you can't, sacrifice it.)\nAt the beginning of each player's upkeep, that player taps an untapped artifact, creature, or land they control for each fade counter on this artifact.",
            staticAbilities: ["fading 4"],
            compiledTriggeredAbilities: [
                {
                    id: "tangle-wire-trigger",
                    oracleText:
                        "At the beginning of each player's upkeep, that player taps an untapped artifact, creature, or land they control for each fade counter on this artifact.",
                    head: { kind: "phase", phase: "UPKEEP", scope: "each" },
                    effects: [
                        {
                            op: "choice",
                            kind: "choose-permanents",
                            player: { ref: "$event.activePlayerId" },
                            zone: "battlefield",
                            filter: {
                                type: ["Artifact", "Creature", "Land"],
                                tapped: false,
                            },
                            count: {
                                counters: {
                                    of: { ref: "$source" },
                                    type: "fade",
                                },
                            },
                            prompt: "Tap an untapped artifact, creature, or land you control.",
                            bind: "$tapped1",
                        },
                        {
                            op: "forEach",
                            select: { set: "bound", ref: "$tapped1" },
                            effects: [
                                {
                                    op: "tapUntap",
                                    action: "tap",
                                    target: { ref: "$each" },
                                },
                            ],
                        },
                    ],
                },
            ],
        },
    },
    // CR 702.34a + CR 107.3a — "Flashback—{1}{U}, Exile X blue cards from your
    // graveyard": the flashback mana rides `flashback`, the caster-announced
    // exile count rides `additionalCosts.flashbackExileFromGraveyard`. Exhibits
    // `lookDistribute` over a runtime X, a look amount the canned smoke
    // scenario does not size.
    {
        rule: "flashback",
        card: {
            oracleId: "9196c8dc-bca6-4c35-949e-8c14a699a41d",
            name: "Flash of Insight",
            manaCost: "{X}{1}{U}",
            typeLine: "Instant",
            oracleText:
                "Look at the top X cards of your library. Put one of them into your hand and the rest on the bottom of your library in any order.\nFlashback—{1}{U}, Exile X blue cards from your graveyard. (You may cast this card from your graveyard for its flashback cost, then exile it. You can't exile Flash of Insight to pay for its own flashback cost.)",
            layout: "normal",
        },
        expected: {
            name: "Flash of Insight",
            types: ["Instant"],
            manaCost: { X: "X", generic: 1, U: 1 },
            oracleText:
                "Look at the top X cards of your library. Put one of them into your hand and the rest on the bottom of your library in any order.\nFlashback—{1}{U}, Exile X blue cards from your graveyard. (You may cast this card from your graveyard for its flashback cost, then exile it. You can't exile Flash of Insight to pay for its own flashback cost.)",
            effects: [
                {
                    op: "lookDistribute",
                    keepTo: "hand",
                    player: "controller",
                    look: { X: true },
                    take: 1,
                },
            ],
            additionalCosts: { flashbackExileFromGraveyard: { color: "U" } },
            flashback: { X: 1, U: 1 },
        },
    },
    // Verb Frames (issue #6557, CR 701.23a) — the search frame's card-type disjunction, revealed, shuffled, then placed on top. Exhibits the runtime-sized `choice` / `moveZone` forms the canned generator does not model.
    {
        rule: "effect clause",
        card: {
            oracleId: "fb81f95c-70f8-4eb7-8d15-15d0ae23ec03",
            name: "Mystical Tutor",
            manaCost: "{U}",
            typeLine: "Instant",
            oracleText:
                "Search your library for an instant or sorcery card, reveal it, then shuffle and put that card on top.",
            layout: "normal",
        },
        expected: {
            name: "Mystical Tutor",
            types: ["Instant"],
            manaCost: {
                U: 1,
            },
            oracleText:
                "Search your library for an instant or sorcery card, reveal it, then shuffle and put that card on top.",
            effects: [
                {
                    op: "choice",
                    kind: "search-library",
                    player: "controller",
                    zone: "library",
                    filter: {
                        type: ["Instant", "Sorcery"],
                    },
                    count: {
                        min: 0,
                        max: 1,
                    },
                    prompt: "Search your library for an instant or sorcery card.",
                    bind: "$found1",
                },
                {
                    op: "reveal",
                    player: "controller",
                    cards: {
                        ref: "$found1",
                    },
                },
                {
                    op: "libraryLook",
                    action: "shuffle",
                    player: "controller",
                },
                {
                    op: "moveZone",
                    cards: {
                        ref: "$found1",
                    },
                    player: "controller",
                    from: "library",
                    to: "library-top",
                },
            ],
        },
    },
    // Verb Frames (issue #6557, CR 701.23a) — the search frame's single card type put onto the battlefield, behind an additional cost. Exhibits the runtime-sized `choice` / `moveZone` forms the canned generator does not model.
    {
        rule: "effect clause",
        card: {
            oracleId: "254878f0-be90-4653-a395-0c41258fceaf",
            name: "Tinker",
            manaCost: "{2}{U}",
            typeLine: "Sorcery",
            oracleText:
                "As an additional cost to cast this spell, sacrifice an artifact.\nSearch your library for an artifact card, put that card onto the battlefield, then shuffle.",
            layout: "normal",
        },
        expected: {
            name: "Tinker",
            types: ["Sorcery"],
            manaCost: {
                X: 2,
                U: 1,
            },
            oracleText:
                "As an additional cost to cast this spell, sacrifice an artifact.\nSearch your library for an artifact card, put that card onto the battlefield, then shuffle.",
            effects: [
                {
                    op: "choice",
                    kind: "search-library",
                    player: "controller",
                    zone: "library",
                    filter: {
                        type: "Artifact",
                    },
                    count: {
                        min: 0,
                        max: 1,
                    },
                    prompt: "Search your library for an artifact card.",
                    bind: "$found1",
                },
                {
                    op: "moveZone",
                    cards: {
                        ref: "$found1",
                    },
                    player: "controller",
                    from: "library",
                    to: "battlefield",
                },
                {
                    op: "libraryLook",
                    action: "shuffle",
                    player: "controller",
                },
            ],
            additionalCosts: {
                sacrificeFilter: {
                    types: ["Artifact"],
                },
            },
        },
    },
    // Verb Frames (issue #6557, CR 701.23a) — the moveZone frame's graveyard destination on a plain 'a card' (mandatory, CR 701.23b). Exhibits the runtime-sized `choice` / `moveZone` forms the canned generator does not model.
    {
        rule: "effect clause",
        card: {
            oracleId: "299fc083-0834-4064-8344-f895aff68867",
            name: "Entomb",
            manaCost: "{B}",
            typeLine: "Instant",
            oracleText:
                "Search your library for a card, put that card into your graveyard, then shuffle.",
            layout: "normal",
        },
        expected: {
            name: "Entomb",
            types: ["Instant"],
            manaCost: {
                B: 1,
            },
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
                    bind: "$found1",
                },
                {
                    op: "moveZone",
                    cards: {
                        ref: "$found1",
                    },
                    player: "controller",
                    from: "library",
                    to: "graveyard",
                },
                {
                    op: "libraryLook",
                    action: "shuffle",
                    player: "controller",
                },
            ],
        },
    },
    // Verb Frames (issue #6557, CR 701.23a) — the 'up to N' quantity with 'them' into the graveyard. Exhibits the runtime-sized `choice` / `moveZone` forms the canned generator does not model.
    {
        rule: "effect clause",
        card: {
            oracleId: "8203c621-a1a0-4865-8c9a-0d4064c86107",
            name: "Buried Alive",
            manaCost: "{2}{B}",
            typeLine: "Sorcery",
            oracleText:
                "Search your library for up to three creature cards, put them into your graveyard, then shuffle.",
            layout: "normal",
        },
        expected: {
            name: "Buried Alive",
            types: ["Sorcery"],
            manaCost: {
                X: 2,
                B: 1,
            },
            oracleText:
                "Search your library for up to three creature cards, put them into your graveyard, then shuffle.",
            effects: [
                {
                    op: "choice",
                    kind: "search-library",
                    player: "controller",
                    zone: "library",
                    filter: {
                        type: "Creature",
                    },
                    count: {
                        min: 0,
                        max: 3,
                    },
                    prompt: "Search your library for up to three creature cards.",
                    bind: "$found1",
                },
                {
                    op: "moveZone",
                    cards: {
                        ref: "$found1",
                    },
                    player: "controller",
                    from: "library",
                    to: "graveyard",
                },
                {
                    op: "libraryLook",
                    action: "shuffle",
                    player: "controller",
                },
            ],
        },
    },
    // Verb Frames (issue #6557, CR 701.23a) — the search frame's colour class. Exhibits the runtime-sized `choice` / `moveZone` forms the canned generator does not model.
    {
        rule: "effect clause",
        card: {
            oracleId: "86cebe2a-95e7-4f22-99cc-e805aeaf347e",
            name: "Merchant Scroll",
            manaCost: "{1}{U}",
            typeLine: "Sorcery",
            oracleText:
                "Search your library for a blue instant card, reveal that card, put it into your hand, then shuffle.",
            layout: "normal",
        },
        expected: {
            name: "Merchant Scroll",
            types: ["Sorcery"],
            manaCost: {
                X: 1,
                U: 1,
            },
            oracleText:
                "Search your library for a blue instant card, reveal that card, put it into your hand, then shuffle.",
            effects: [
                {
                    op: "choice",
                    kind: "search-library",
                    player: "controller",
                    zone: "library",
                    filter: {
                        type: "Instant",
                        color: "U",
                    },
                    count: {
                        min: 0,
                        max: 1,
                    },
                    prompt: "Search your library for a blue instant card.",
                    bind: "$found1",
                },
                {
                    op: "reveal",
                    player: "controller",
                    cards: {
                        ref: "$found1",
                    },
                },
                {
                    op: "moveZone",
                    cards: {
                        ref: "$found1",
                    },
                    player: "controller",
                    from: "library",
                    to: "hand",
                },
                {
                    op: "libraryLook",
                    action: "shuffle",
                    player: "controller",
                },
            ],
        },
    },
    // Verb Frames (issue #6557, CR 701.23a) — the search frame's mana-value ceiling on a subtyped permanent card. Exhibits the runtime-sized `choice` / `moveZone` forms the canned generator does not model.
    {
        rule: "effect clause",
        card: {
            oracleId: "1ea0c775-fde0-4a21-b4c2-8bcec0e4f4f8",
            name: "Rathi Assassin",
            manaCost: "{2}{B}{B}",
            typeLine: "Creature — Phyrexian Zombie Mercenary Assassin",
            oracleText:
                "{1}{B}{B}, {T}: Destroy target tapped nonblack creature.\n{3}, {T}: Search your library for a Mercenary permanent card with mana value 3 or less, put it onto the battlefield, then shuffle.",
            power: "2",
            toughness: "2",
            layout: "normal",
        },
        expected: {
            name: "Rathi Assassin",
            types: ["Creature"],
            subtypes: ["Phyrexian", "Zombie", "Mercenary", "Assassin"],
            manaCost: {
                X: 2,
                B: 2,
            },
            power: 2,
            toughness: 2,
            oracleText:
                "{1}{B}{B}, {T}: Destroy target tapped nonblack creature.\n{3}, {T}: Search your library for a Mercenary permanent card with mana value 3 or less, put it onto the battlefield, then shuffle.",
            activatedAbilities: [
                {
                    id: "rathi-assassin-ability",
                    oracleText:
                        "{1}{B}{B}, {T}: Destroy target tapped nonblack creature.",
                    cost: {
                        mana: {
                            X: 1,
                            B: 2,
                        },
                        tap: true,
                    },
                    useStack: true,
                    effects: [
                        {
                            op: "destroy",
                            target: {
                                target: 0,
                            },
                        },
                    ],
                    targetRequirement: {
                        type: "Creature",
                        count: 1,
                        excludeColors: ["B"],
                        tappedFilter: "tapped",
                    },
                },
                {
                    id: "rathi-assassin-ability-2",
                    oracleText:
                        "{3}, {T}: Search your library for a Mercenary permanent card with mana value 3 or less, put it onto the battlefield, then shuffle.",
                    cost: {
                        mana: {
                            X: 3,
                        },
                        tap: true,
                    },
                    useStack: true,
                    effects: [
                        {
                            op: "choice",
                            kind: "search-library",
                            player: "controller",
                            zone: "library",
                            filter: {
                                type: [
                                    "Artifact",
                                    "Battle",
                                    "Creature",
                                    "Enchantment",
                                    "Land",
                                    "Planeswalker",
                                ],
                                subtype: "Mercenary",
                                manaValueAtMost: 3,
                            },
                            count: {
                                min: 0,
                                max: 1,
                            },
                            prompt: "Search your library for a Mercenary permanent card with mana value 3 or less.",
                            bind: "$found1",
                        },
                        {
                            op: "moveZone",
                            cards: {
                                ref: "$found1",
                            },
                            player: "controller",
                            from: "library",
                            to: "battlefield",
                        },
                        {
                            op: "libraryLook",
                            action: "shuffle",
                            player: "controller",
                        },
                    ],
                },
            ],
        },
    },
    // Verb Frames (issue #6557, CR 701.23a) — the to-top ordering on an activated ability beside a static line. Exhibits the runtime-sized `choice` / `moveZone` forms the canned generator does not model.
    {
        rule: "effect clause",
        card: {
            oracleId: "2c275a85-5a15-46cd-a6e7-add63f9b853d",
            name: "Sterling Grove",
            manaCost: "{G}{W}",
            typeLine: "Enchantment",
            oracleText:
                "Other enchantments you control have shroud. (They can't be the targets of spells or abilities.)\n{1}, Sacrifice this enchantment: Search your library for an enchantment card, reveal it, then shuffle and put that card on top.",
            layout: "normal",
        },
        expected: {
            name: "Sterling Grove",
            types: ["Enchantment"],
            manaCost: {
                W: 1,
                G: 1,
            },
            oracleText:
                "Other enchantments you control have shroud. (They can't be the targets of spells or abilities.)\n{1}, Sacrifice this enchantment: Search your library for an enchantment card, reveal it, then shuffle and put that card on top.",
            activatedAbilities: [
                {
                    id: "sterling-grove-ability",
                    oracleText:
                        "{1}, Sacrifice this enchantment: Search your library for an enchantment card, reveal it, then shuffle and put that card on top.",
                    cost: {
                        mana: {
                            X: 1,
                        },
                        sacrifice: true,
                    },
                    useStack: true,
                    effects: [
                        {
                            op: "choice",
                            kind: "search-library",
                            player: "controller",
                            zone: "library",
                            filter: {
                                type: "Enchantment",
                            },
                            count: {
                                min: 0,
                                max: 1,
                            },
                            prompt: "Search your library for an enchantment card.",
                            bind: "$found1",
                        },
                        {
                            op: "reveal",
                            player: "controller",
                            cards: {
                                ref: "$found1",
                            },
                        },
                        {
                            op: "libraryLook",
                            action: "shuffle",
                            player: "controller",
                        },
                        {
                            op: "moveZone",
                            cards: {
                                ref: "$found1",
                            },
                            player: "controller",
                            from: "library",
                            to: "library-top",
                        },
                    ],
                },
            ],
            compiledStaticEffects: [
                {
                    kind: "keyword-grant",
                    filter: {
                        types: ["Enchantment"],
                        controllerRelation: "you",
                        excludeSource: true,
                    },
                    keyword: "shroud",
                },
            ],
        },
    },
    // Verb Frames (issue #6557, CR 701.23a) — the mana-value ceiling on a card-type disjunction, behind a trigger's may-gate. Exhibits the runtime-sized `choice` / `moveZone` forms the canned generator does not model.
    {
        rule: "effect clause",
        card: {
            oracleId: "47a785ed-8095-4685-8daa-02c4e2b0ffcd",
            name: "Spellseeker",
            manaCost: "{2}{U}",
            typeLine: "Creature — Human Wizard",
            oracleText:
                "When this creature enters, you may search your library for an instant or sorcery card with mana value 2 or less, reveal it, put it into your hand, then shuffle.",
            power: "1",
            toughness: "1",
            layout: "normal",
        },
        expected: {
            name: "Spellseeker",
            types: ["Creature"],
            subtypes: ["Human", "Wizard"],
            manaCost: {
                X: 2,
                U: 1,
            },
            power: 1,
            toughness: 1,
            oracleText:
                "When this creature enters, you may search your library for an instant or sorcery card with mana value 2 or less, reveal it, put it into your hand, then shuffle.",
            compiledTriggeredAbilities: [
                {
                    id: "spellseeker-trigger",
                    oracleText:
                        "When this creature enters, you may search your library for an instant or sorcery card with mana value 2 or less, reveal it, put it into your hand, then shuffle.",
                    head: {
                        kind: "entered",
                        scope: "self",
                    },
                    effects: [
                        {
                            op: "mayPay",
                            player: "controller",
                            prompt: "Search your library for an instant or sorcery card with mana value 2 or less, reveal it, put it into your hand, then shuffle?",
                            bind: "$may2",
                        },
                        {
                            op: "if",
                            predicate: {
                                binding: "$may2",
                            },
                            then: [
                                {
                                    op: "choice",
                                    kind: "search-library",
                                    player: "controller",
                                    zone: "library",
                                    filter: {
                                        type: ["Instant", "Sorcery"],
                                        manaValueAtMost: 2,
                                    },
                                    count: {
                                        min: 0,
                                        max: 1,
                                    },
                                    prompt: "Search your library for an instant or sorcery card with mana value 2 or less.",
                                    bind: "$found1",
                                },
                                {
                                    op: "reveal",
                                    player: "controller",
                                    cards: {
                                        ref: "$found1",
                                    },
                                },
                                {
                                    op: "moveZone",
                                    cards: {
                                        ref: "$found1",
                                    },
                                    player: "controller",
                                    from: "library",
                                    to: "hand",
                                },
                                {
                                    op: "libraryLook",
                                    action: "shuffle",
                                    player: "controller",
                                },
                            ],
                        },
                    ],
                },
            ],
        },
    },
    // CR 400.3 + CR 401.2 — "you may put target card from a graveyard on the bottom of its owner's library": an announced graveyard card pushed onto (the bottom of) its owner's library, the moveZone frame's announced-subject class behind the optional gate (issue #6631).
    {
        rule: "verb frame",
        card: {
            name: "Nantuko Tracer",
            manaCost: "{1}{G}",
            typeLine: "Creature — Insect Druid",
            oracleText:
                "When this creature enters, you may put target card from a graveyard on the bottom of its owner's library.",
            power: "2",
            toughness: "1",
            oracleId: "4fd567cb-0b8e-41dd-a2b7-87a196de294a",
            layout: "normal",
            legalIn: ["premodern", "pauper", "legacy", "vintage", "commander"],
            poolIn: ["premodern", "pauper", "legacy", "vintage", "commander"],
        },
        expected: {
            name: "Nantuko Tracer",
            types: ["Creature"],
            subtypes: ["Insect", "Druid"],
            manaCost: { X: 1, G: 1 },
            power: 2,
            toughness: 1,
            oracleText:
                "When this creature enters, you may put target card from a graveyard on the bottom of its owner's library.",
            compiledTriggeredAbilities: [
                {
                    id: "nantuko-tracer-trigger",
                    oracleText:
                        "When this creature enters, you may put target card from a graveyard on the bottom of its owner's library.",
                    head: { kind: "entered", scope: "self" },
                    targetRequirement: {
                        type: "card",
                        count: 1,
                        zone: "graveyard",
                        controller: "any",
                    },
                    effects: [
                        {
                            op: "mayPay",
                            player: "controller",
                            prompt: "Put target card from a graveyard on the bottom of its owner's library?",
                            bind: "$may1",
                        },
                        {
                            op: "if",
                            predicate: { binding: "$may1" },
                            then: [
                                {
                                    op: "moveZone",
                                    target: { target: 0 },
                                    to: "library",
                                },
                            ],
                        },
                    ],
                },
            ],
        },
    },
    // CR 400.3 — "Put this creature on top of its owner's library": the source moved to position 1 of its owner's library (issue #6631).
    {
        rule: "verb frame",
        card: {
            name: "Wayward Soul",
            manaCost: "{2}{U}{U}",
            typeLine: "Creature — Spirit",
            oracleText:
                "Flying\n{U}: Put this creature on top of its owner's library.",
            power: "3",
            toughness: "2",
            oracleId: "319b4715-c3eb-49bf-b8d2-4d41e601ebe4",
            layout: "normal",
            legalIn: ["premodern", "pauper", "legacy", "vintage", "commander"],
            poolIn: ["premodern", "pauper", "legacy", "vintage", "commander"],
        },
        expected: {
            name: "Wayward Soul",
            types: ["Creature"],
            subtypes: ["Spirit"],
            manaCost: { X: 2, U: 2 },
            power: 3,
            toughness: 2,
            oracleText:
                "Flying\n{U}: Put this creature on top of its owner's library.",
            staticAbilities: ["flying"],
            activatedAbilities: [
                {
                    id: "wayward-soul-ability",
                    oracleText:
                        "{U}: Put this creature on top of its owner's library.",
                    cost: { mana: { U: 1 } },
                    useStack: true,
                    effects: [
                        {
                            op: "moveZone",
                            target: { ref: "$source" },
                            to: "library",
                            position: 1,
                        },
                    ],
                },
            ],
        },
    },
    // CR 401.2 — "Put target attacking creature on the bottom of its owner's library": the battlefield leg's own `"bottom"` position, then the life gain read off the moved object's snapshot (issue #6631).
    {
        rule: "verb frame",
        card: {
            name: "Condemn",
            manaCost: "{W}",
            typeLine: "Instant",
            oracleText:
                "Put target attacking creature on the bottom of its owner's library. Its controller gains life equal to its toughness.",
            oracleId: "377d31b5-0a48-4d5b-91bd-b5a62d4f7899",
            layout: "normal",
            legalIn: ["modern", "legacy", "vintage", "commander"],
            poolIn: ["modern", "legacy", "vintage", "commander"],
        },
        expected: {
            name: "Condemn",
            types: ["Instant"],
            manaCost: { W: 1 },
            oracleText:
                "Put target attacking creature on the bottom of its owner's library. Its controller gains life equal to its toughness.",
            effects: [
                {
                    op: "moveZone",
                    target: { target: 0 },
                    to: "library",
                    position: "bottom",
                    bind: "$that1",
                },
                {
                    op: "gainLife",
                    player: { ref: "$that1.controller" },
                    amount: { ref: "$that1.toughness" },
                },
            ],
            targetRequirement: {
                type: "Creature",
                count: 1,
                combatRoleFilter: ["attacking"],
            },
        },
    },
    // CR 110.5b — "return target land card from your graveyard to the battlefield tapped": the tapped rider on an announced graveyard card (issue #6631).
    {
        rule: "verb frame",
        card: {
            name: "Undergrowth Recon",
            manaCost: "{1}{G}{G}",
            typeLine: "Enchantment",
            oracleText:
                "At the beginning of your upkeep, return target land card from your graveyard to the battlefield tapped.",
            oracleId: "3fbe46fa-88da-439a-994e-c8f1791332a8",
            layout: "normal",
            legalIn: ["modern", "legacy", "vintage", "commander"],
            poolIn: ["modern", "legacy", "vintage", "commander"],
        },
        expected: {
            name: "Undergrowth Recon",
            types: ["Enchantment"],
            manaCost: { X: 1, G: 2 },
            oracleText:
                "At the beginning of your upkeep, return target land card from your graveyard to the battlefield tapped.",
            compiledTriggeredAbilities: [
                {
                    id: "undergrowth-recon-trigger",
                    oracleText:
                        "At the beginning of your upkeep, return target land card from your graveyard to the battlefield tapped.",
                    head: { kind: "phase", phase: "UPKEEP", scope: "your" },
                    targetRequirement: {
                        type: "Land",
                        count: 1,
                        zone: "graveyard",
                        controller: "you",
                    },
                    effects: [
                        {
                            op: "moveZone",
                            target: { target: 0 },
                            to: "battlefield",
                            tapped: true,
                        },
                    ],
                },
            ],
        },
    },
    // CR 400.7e + CR 701.13a — "When this creature dies, exile it": the site's "it" is the source, re-derived in the graveyard by the target shape's default, moved to exile (issue #6631).
    {
        rule: "verb frame",
        card: {
            name: "Cyclopean Mummy",
            manaCost: "{1}{B}",
            typeLine: "Creature — Zombie",
            oracleText: "When this creature dies, exile it.",
            power: "2",
            toughness: "1",
            oracleId: "f5f2c98c-dd89-4b60-83e5-07f5fdc699ef",
            layout: "normal",
            legalIn: ["premodern", "pauper", "legacy", "vintage", "commander"],
            poolIn: ["premodern", "pauper", "legacy", "vintage", "commander"],
        },
        expected: {
            name: "Cyclopean Mummy",
            types: ["Creature"],
            subtypes: ["Zombie"],
            manaCost: { X: 1, B: 1 },
            power: 2,
            toughness: 1,
            oracleText: "When this creature dies, exile it.",
            compiledTriggeredAbilities: [
                {
                    id: "cyclopean-mummy-trigger",
                    oracleText: "When this creature dies, exile it.",
                    head: { kind: "died", scope: "self" },
                    effects: [
                        {
                            op: "moveZone",
                            target: { ref: "$source" },
                            to: "exile",
                        },
                    ],
                },
            ],
        },
    },
    // CR 701.46a — "Adapt N": an `if` gated on the source's own +1/+1
    // counter count, which the canned smoke generator does not size.
    {
        rule: "verb frame",
        card: {
            oracleId: "a0cd19c1-9125-4627-83ba-d42c489b4e7d",
            name: "Aeromunculus",
            manaCost: "{1}{G}{U}",
            typeLine: "Creature — Homunculus Mutant",
            oracleText:
                "Flying\n{2}{G}{U}: Adapt 1. (If this creature has no +1/+1 counters on it, put a +1/+1 counter on it.)",
            power: "2",
            toughness: "3",
            layout: "normal",
        },
        expected: {
            name: "Aeromunculus",
            types: ["Creature"],
            subtypes: ["Homunculus", "Mutant"],
            manaCost: { X: 1, U: 1, G: 1 },
            power: 2,
            toughness: 3,
            oracleText:
                "Flying\n{2}{G}{U}: Adapt 1. (If this creature has no +1/+1 counters on it, put a +1/+1 counter on it.)",
            staticAbilities: ["flying"],
            activatedAbilities: [
                {
                    id: "aeromunculus-ability",
                    oracleText: "{2}{G}{U}: Adapt 1.",
                    cost: { mana: { X: 2, U: 1, G: 1 } },
                    useStack: true,
                    effects: [
                        {
                            op: "if",
                            predicate: {
                                left: {
                                    counters: {
                                        of: { ref: "$source" },
                                        type: "+1/+1",
                                    },
                                },
                                op: "lt",
                                right: 1,
                            },
                            then: [
                                {
                                    op: "counters",
                                    action: "add",
                                    counter: "+1/+1",
                                    target: { ref: "$source" },
                                    count: 1,
                                },
                            ],
                        },
                    ],
                },
            ],
        },
    },
    // CR 400.3 + CR 401.2 — an own permanent returned to its owner's hand (the chooser's `forEach { set: "bound" }`), and two chosen hand cards put on the bottom of the library behind a ", then" chain (issue #6631).
    {
        rule: "verb frame",
        card: {
            name: "Sawtooth Loon",
            manaCost: "{2}{W}{U}",
            typeLine: "Creature — Bird",
            oracleText:
                "Flying\nWhen this creature enters, return a white or blue creature you control to its owner's hand.\nWhen this creature enters, draw two cards, then put two cards from your hand on the bottom of your library.",
            power: "2",
            toughness: "2",
            oracleId: "b917e472-2550-4381-b756-45487c2c187a",
            layout: "normal",
            legalIn: ["premodern", "legacy", "vintage", "commander"],
            poolIn: ["premodern", "legacy", "vintage", "commander"],
        },
        expected: {
            name: "Sawtooth Loon",
            types: ["Creature"],
            subtypes: ["Bird"],
            manaCost: { X: 2, W: 1, U: 1 },
            power: 2,
            toughness: 2,
            oracleText:
                "Flying\nWhen this creature enters, return a white or blue creature you control to its owner's hand.\nWhen this creature enters, draw two cards, then put two cards from your hand on the bottom of your library.",
            staticAbilities: ["flying"],
            compiledTriggeredAbilities: [
                {
                    id: "sawtooth-loon-trigger",
                    oracleText:
                        "When this creature enters, return a white or blue creature you control to its owner's hand.",
                    head: { kind: "entered", scope: "self" },
                    effects: [
                        {
                            op: "choice",
                            kind: "choose-permanents",
                            player: "controller",
                            zone: "battlefield",
                            filter: { type: "Creature", color: ["W", "U"] },
                            count: 1,
                            prompt: "Return a white or blue creature you control to its owner's hand.",
                            bind: "$bounce1",
                        },
                        {
                            op: "forEach",
                            select: { set: "bound", ref: "$bounce1" },
                            effects: [
                                {
                                    op: "moveZone",
                                    target: { ref: "$each" },
                                    to: "hand",
                                },
                            ],
                        },
                    ],
                },
                {
                    id: "sawtooth-loon-trigger-2",
                    oracleText:
                        "When this creature enters, draw two cards, then put two cards from your hand on the bottom of your library.",
                    head: { kind: "entered", scope: "self" },
                    effects: [
                        { op: "draw", player: "controller", count: 2 },
                        {
                            op: "choice",
                            kind: "choose-hand-card",
                            player: "controller",
                            zone: "hand",
                            count: 2,
                            prompt: "Put two cards from your hand on the bottom of your library.",
                            bind: "$picked1",
                        },
                        {
                            op: "moveZone",
                            cards: { ref: "$picked1" },
                            player: "controller",
                            from: "hand",
                            to: "library",
                        },
                    ],
                },
            ],
        },
    },
    // CR 110.5b + CR 603.2 — "you may put a basic land card from your hand onto the battlefield tapped": the chosen-card class, the "may" folded into the pick's 0..1 range (issue #6631).
    {
        rule: "verb frame",
        card: {
            name: "Elvish Pioneer",
            manaCost: "{G}",
            typeLine: "Creature — Elf Druid",
            oracleText:
                "When this creature enters, you may put a basic land card from your hand onto the battlefield tapped.",
            power: "1",
            toughness: "1",
            oracleId: "5f4138e9-5471-467f-a15e-89e9e7929f0c",
            layout: "normal",
            legalIn: [
                "premodern",
                "pauper",
                "modern",
                "legacy",
                "vintage",
                "commander",
            ],
            poolIn: [
                "premodern",
                "pauper",
                "modern",
                "legacy",
                "vintage",
                "commander",
            ],
        },
        expected: {
            name: "Elvish Pioneer",
            types: ["Creature"],
            subtypes: ["Elf", "Druid"],
            manaCost: { G: 1 },
            power: 1,
            toughness: 1,
            oracleText:
                "When this creature enters, you may put a basic land card from your hand onto the battlefield tapped.",
            compiledTriggeredAbilities: [
                {
                    id: "elvish-pioneer-trigger",
                    oracleText:
                        "When this creature enters, you may put a basic land card from your hand onto the battlefield tapped.",
                    head: { kind: "entered", scope: "self" },
                    effects: [
                        {
                            op: "choice",
                            kind: "choose-hand-card",
                            player: "controller",
                            zone: "hand",
                            filter: { type: "Land", supertype: "Basic" },
                            count: { min: 0, max: 1 },
                            prompt: "You may put a basic land card from your hand onto the battlefield tapped.",
                            bind: "$picked",
                        },
                        {
                            op: "moveZone",
                            cards: { ref: "$picked" },
                            player: "controller",
                            from: "hand",
                            to: "battlefield",
                            tapped: true,
                        },
                    ],
                },
            ],
        },
    },
    // CR 404.2 — "exile it, then return the top creature card of your graveyard to the battlefield": a two-frame chain, the graveyard's end card picked positionally (issue #6631).
    {
        rule: "verb frame",
        card: {
            name: "Mistmoon Griffin",
            manaCost: "{3}{W}",
            typeLine: "Creature — Griffin",
            oracleText:
                "Flying\nWhen this creature dies, exile it, then return the top creature card of your graveyard to the battlefield.",
            power: "2",
            toughness: "2",
            oracleId: "7fe9d30f-c778-4769-a3ae-3cb48cd23e07",
            layout: "normal",
            legalIn: ["premodern", "pauper", "legacy", "vintage", "commander"],
            poolIn: ["premodern", "pauper", "legacy", "vintage", "commander"],
        },
        expected: {
            name: "Mistmoon Griffin",
            types: ["Creature"],
            subtypes: ["Griffin"],
            manaCost: { X: 3, W: 1 },
            power: 2,
            toughness: 2,
            oracleText:
                "Flying\nWhen this creature dies, exile it, then return the top creature card of your graveyard to the battlefield.",
            staticAbilities: ["flying"],
            compiledTriggeredAbilities: [
                {
                    id: "mistmoon-griffin-trigger",
                    oracleText:
                        "When this creature dies, exile it, then return the top creature card of your graveyard to the battlefield.",
                    head: { kind: "died", scope: "self" },
                    effects: [
                        {
                            op: "moveZone",
                            target: { ref: "$source" },
                            to: "exile",
                        },
                        {
                            op: "moveZone",
                            target: {
                                zone: "graveyard",
                                position: "top",
                                player: "controller",
                                filter: { type: "Creature" },
                            },
                            to: "battlefield",
                        },
                    ],
                },
            ],
        },
    },
    // CR 404.2 + CR 401.2 — "Put the top card of your graveyard on the bottom of your library": the graveyard's top card pushed onto the library (issue #6631).
    {
        rule: "verb frame",
        card: {
            name: "Soldevi Digger",
            manaCost: "{2}",
            typeLine: "Artifact",
            oracleText:
                "{2}: Put the top card of your graveyard on the bottom of your library.",
            oracleId: "b526962e-be8a-4803-b038-57869bb96751",
            layout: "normal",
            legalIn: ["premodern", "legacy", "vintage", "commander"],
            poolIn: ["premodern", "legacy", "vintage", "commander"],
        },
        expected: {
            name: "Soldevi Digger",
            types: ["Artifact"],
            manaCost: { X: 2 },
            oracleText:
                "{2}: Put the top card of your graveyard on the bottom of your library.",
            activatedAbilities: [
                {
                    id: "soldevi-digger-ability",
                    oracleText:
                        "{2}: Put the top card of your graveyard on the bottom of your library.",
                    cost: { mana: { X: 2 } },
                    useStack: true,
                    effects: [
                        {
                            op: "moveZone",
                            target: {
                                zone: "graveyard",
                                position: "top",
                                player: "controller",
                            },
                            to: "library",
                        },
                    ],
                },
            ],
        },
    },
    // CR 118.12 + CR 701.23a — "you may exile it. If you do, search your library for an enchantment card, put that card onto the battlefield, then shuffle": the exile of the source as the paid cost, gated search frames behind it (issue #6631).
    {
        rule: "verb frame",
        card: {
            name: "Academy Rector",
            manaCost: "{3}{W}",
            typeLine: "Creature — Human Cleric",
            oracleText:
                "When this creature dies, you may exile it. If you do, search your library for an enchantment card, put that card onto the battlefield, then shuffle.",
            power: "1",
            toughness: "2",
            oracleId: "e3c85068-b4b6-40b9-a16c-5c3b2d059ec4",
            layout: "normal",
            legalIn: ["premodern", "legacy", "vintage", "commander"],
            poolIn: ["premodern", "legacy", "vintage", "commander"],
        },
        expected: {
            name: "Academy Rector",
            types: ["Creature"],
            subtypes: ["Human", "Cleric"],
            manaCost: { X: 3, W: 1 },
            power: 1,
            toughness: 2,
            oracleText:
                "When this creature dies, you may exile it. If you do, search your library for an enchantment card, put that card onto the battlefield, then shuffle.",
            compiledTriggeredAbilities: [
                {
                    id: "academy-rector-trigger",
                    oracleText:
                        "When this creature dies, you may exile it. If you do, search your library for an enchantment card, put that card onto the battlefield, then shuffle.",
                    head: { kind: "died", scope: "self" },
                    effects: [
                        {
                            op: "mayPay",
                            player: "controller",
                            prompt: "Exile it?",
                            bind: "$may1",
                        },
                        {
                            op: "if",
                            predicate: { binding: "$may1" },
                            then: [
                                {
                                    op: "moveZone",
                                    target: { ref: "$source" },
                                    to: "exile",
                                    bind: "$did2",
                                },
                                {
                                    op: "if",
                                    predicate: {
                                        boundMatchesFilter: { ref: "$did2" },
                                        filter: {},
                                    },
                                    then: [
                                        {
                                            op: "choice",
                                            kind: "search-library",
                                            player: "controller",
                                            zone: "library",
                                            filter: { type: "Enchantment" },
                                            count: { min: 0, max: 1 },
                                            prompt: "Search your library for an enchantment card.",
                                            bind: "$found3",
                                        },
                                        {
                                            op: "moveZone",
                                            cards: { ref: "$found3" },
                                            player: "controller",
                                            from: "library",
                                            to: "battlefield",
                                        },
                                        {
                                            op: "libraryLook",
                                            action: "shuffle",
                                            player: "controller",
                                        },
                                    ],
                                },
                            ],
                        },
                    ],
                },
            ],
        },
    },
    // CR 400.7e + CR 401.2 — "you may put it on top of its owner's library" behind a dies head: the card sits in a graveyard, so the move is `to: "library-top"` — the one value the graveyard leg repositions with (issue #6631).
    {
        rule: "verb frame",
        card: {
            name: "Avenging Angel",
            manaCost: "{3}{W}{W}",
            typeLine: "Creature — Angel",
            oracleText:
                "Flying\nWhen this creature dies, you may put it on top of its owner's library.",
            power: "3",
            toughness: "3",
            oracleId: "3415a199-05ac-4627-be97-f842eb1415a3",
            layout: "normal",
            legalIn: ["premodern", "legacy", "vintage", "commander"],
            poolIn: ["premodern", "legacy", "vintage", "commander"],
        },
        expected: {
            name: "Avenging Angel",
            types: ["Creature"],
            subtypes: ["Angel"],
            manaCost: { X: 3, W: 2 },
            power: 3,
            toughness: 3,
            oracleText:
                "Flying\nWhen this creature dies, you may put it on top of its owner's library.",
            staticAbilities: ["flying"],
            compiledTriggeredAbilities: [
                {
                    id: "avenging-angel-trigger",
                    oracleText:
                        "When this creature dies, you may put it on top of its owner's library.",
                    head: { kind: "died", scope: "self" },
                    effects: [
                        {
                            op: "mayPay",
                            player: "controller",
                            prompt: "Put it on top of its owner's library?",
                            bind: "$may1",
                        },
                        {
                            op: "if",
                            predicate: { binding: "$may1" },
                            then: [
                                {
                                    op: "moveZone",
                                    target: { ref: "$source" },
                                    to: "library-top",
                                },
                            ],
                        },
                    ],
                },
            ],
        },
    },
    // Issue #1702 — the moveZone frame's chosen card "at random":
    // "return two creature cards at random from your graveyard to the
    // battlefield" lowers to a `selectAtRandom` of the picks in the
    // `choice`'s place, then the same `moveZone` of them.
    {
        rule: "verb frame",
        card: {
            name: "Moldgraf Monstrosity",
            manaCost: "{4}{G}{G}{G}",
            typeLine: "Creature — Insect",
            oracleText:
                "Trample\nWhen this creature dies, exile it, then return two creature cards at random from your graveyard to the battlefield.",
            power: "8",
            toughness: "8",
            oracleId: "3c4d5392-27cf-492e-9ae1-dee330b82223",
            layout: "normal",
        },
        expected: {
            name: "Moldgraf Monstrosity",
            types: ["Creature"],
            subtypes: ["Insect"],
            manaCost: { X: 4, G: 3 },
            power: 8,
            toughness: 8,
            oracleText:
                "Trample\nWhen this creature dies, exile it, then return two creature cards at random from your graveyard to the battlefield.",
            staticAbilities: ["trample"],
            compiledTriggeredAbilities: [
                {
                    id: "moldgraf-monstrosity-trigger",
                    oracleText:
                        "When this creature dies, exile it, then return two creature cards at random from your graveyard to the battlefield.",
                    head: { kind: "died", scope: "self" },
                    effects: [
                        {
                            op: "moveZone",
                            target: { ref: "$source" },
                            to: "exile",
                        },
                        {
                            op: "selectAtRandom",
                            zone: "graveyard",
                            filter: { type: "Creature" },
                            count: 2,
                            bind: "$picked1",
                        },
                        {
                            op: "moveZone",
                            cards: { ref: "$picked1" },
                            player: "controller",
                            from: "graveyard",
                            to: "battlefield",
                        },
                    ],
                },
            ],
        },
    },
    // Verb Frames (issue #6630, CR 701.21a) — the `sacrifice` frame's
    // IMPERATIVE edict, "Sacrifice a creature": the controller's own pick
    // behind an enters head. Exhibits the "sacrifice consumes a choice
    // binding" form the canned smoke scenario cannot answer, on the
    // controller's seat (Diabolic Edict pins the announced player's).
    {
        rule: "effect clause",
        card: {
            oracleId: "b1e6921e-e460-4e58-82b0-d98ee31c279d",
            name: "Accursed Centaur",
            manaCost: "{B}",
            typeLine: "Creature — Zombie Centaur",
            oracleText: "When this creature enters, sacrifice a creature.",
            power: "2",
            toughness: "2",
            layout: "normal",
        },
        expected: {
            name: "Accursed Centaur",
            types: ["Creature"],
            subtypes: ["Zombie", "Centaur"],
            manaCost: { B: 1 },
            power: 2,
            toughness: 2,
            oracleText: "When this creature enters, sacrifice a creature.",
            compiledTriggeredAbilities: [
                {
                    id: "accursed-centaur-trigger",
                    oracleText:
                        "When this creature enters, sacrifice a creature.",
                    head: { kind: "entered", scope: "self" },
                    effects: [
                        {
                            op: "choice",
                            kind: "sacrifice-permanents",
                            player: "controller",
                            zone: "battlefield",
                            filter: { type: "Creature" },
                            count: 1,
                            prompt: "Sacrifice a creature.",
                            bind: "$sacrifice1",
                        },
                        {
                            op: "sacrifice",
                            permanents: { ref: "$sacrifice1" },
                        },
                    ],
                },
            ],
        },
    },
    // Verb Frames (CR 701.21a, CR 603.2) — the `sacrifice` frame's edict
    // read off the phase event's player, "that player sacrifices an artifact
    // of their choice": the seat is the upkeep's owner, `$event.activePlayerId`.
    // Exhibits the `choice` whose player is that runtime event binding, which
    // the canned smoke scenario cannot name (issue #4171).
    {
        rule: "effect clause",
        card: {
            oracleId: "d7c8b636-b7ff-446d-aa51-516e2cfe2730",
            name: "Molder Slug",
            manaCost: "{3}{G}{G}",
            typeLine: "Creature — Slug Beast",
            oracleText:
                "At the beginning of each player's upkeep, that player sacrifices an artifact of their choice.",
            power: "4",
            toughness: "6",
            layout: "normal",
        },
        expected: {
            name: "Molder Slug",
            types: ["Creature"],
            subtypes: ["Slug", "Beast"],
            manaCost: { X: 3, G: 2 },
            power: 4,
            toughness: 6,
            oracleText:
                "At the beginning of each player's upkeep, that player sacrifices an artifact of their choice.",
            compiledTriggeredAbilities: [
                {
                    id: "molder-slug-trigger",
                    oracleText:
                        "At the beginning of each player's upkeep, that player sacrifices an artifact of their choice.",
                    head: { kind: "phase", phase: "UPKEEP", scope: "each" },
                    effects: [
                        {
                            op: "choice",
                            kind: "sacrifice-permanents",
                            player: { ref: "$event.activePlayerId" },
                            zone: "battlefield",
                            filter: { type: "Artifact" },
                            count: 1,
                            prompt: "Sacrifice an artifact.",
                            bind: "$sacrifice1",
                        },
                        {
                            op: "sacrifice",
                            permanents: { ref: "$sacrifice1" },
                        },
                    ],
                },
            ],
        },
    },
    // CR 701.21a + CR 603.2 — the same edict over a type list, "an artifact,
    // creature, or land": a different `choice` filter, hence its own form.
    {
        rule: "effect clause",
        card: {
            oracleId: "d85aa59b-c6aa-4b2f-885c-59d6e5e6e8b9",
            name: "Braids, Cabal Minion",
            manaCost: "{2}{B}{B}",
            typeLine: "Legendary Creature — Human Minion",
            oracleText:
                "At the beginning of each player's upkeep, that player sacrifices an artifact, creature, or land of their choice.",
            power: "2",
            toughness: "2",
            layout: "normal",
        },
        expected: {
            name: "Braids, Cabal Minion",
            types: ["Creature"],
            supertypes: ["Legendary"],
            subtypes: ["Human", "Minion"],
            manaCost: { X: 2, B: 2 },
            power: 2,
            toughness: 2,
            oracleText:
                "At the beginning of each player's upkeep, that player sacrifices an artifact, creature, or land of their choice.",
            compiledTriggeredAbilities: [
                {
                    id: "braids-cabal-minion-trigger",
                    oracleText:
                        "At the beginning of each player's upkeep, that player sacrifices an artifact, creature, or land of their choice.",
                    head: { kind: "phase", phase: "UPKEEP", scope: "each" },
                    effects: [
                        {
                            op: "choice",
                            kind: "sacrifice-permanents",
                            player: { ref: "$event.activePlayerId" },
                            zone: "battlefield",
                            filter: { type: ["Artifact", "Creature", "Land"] },
                            count: 1,
                            prompt: "Sacrifice an artifact, creature, or land.",
                            bind: "$sacrifice1",
                        },
                        {
                            op: "sacrifice",
                            permanents: { ref: "$sacrifice1" },
                        },
                    ],
                },
            ],
        },
    },
    // CR 701.21a + CR 603.2 — the same edict over a colour-qualified
    // permanent, "a green or white permanent": the filter carries a colour
    // list beside the permanent-type list.
    {
        rule: "effect clause",
        card: {
            oracleId: "d0e6203b-cef2-470f-8c79-7b139290e2d5",
            name: "Dystopia",
            manaCost: "{1}{B}{B}",
            typeLine: "Enchantment",
            oracleText:
                "Cumulative upkeep—Pay 1 life. (At the beginning of your upkeep, put an age counter on this permanent, then sacrifice it unless you pay its upkeep cost for each age counter on it.)\nAt the beginning of each player's upkeep, that player sacrifices a green or white permanent of their choice.",
            layout: "normal",
        },
        expected: {
            name: "Dystopia",
            types: ["Enchantment"],
            manaCost: { X: 1, B: 2 },
            oracleText:
                "Cumulative upkeep—Pay 1 life. (At the beginning of your upkeep, put an age counter on this permanent, then sacrifice it unless you pay its upkeep cost for each age counter on it.)\nAt the beginning of each player's upkeep, that player sacrifices a green or white permanent of their choice.",
            compiledTriggeredAbilities: [
                {
                    id: "dystopia-trigger",
                    oracleText:
                        "At the beginning of each player's upkeep, that player sacrifices a green or white permanent of their choice.",
                    head: { kind: "phase", phase: "UPKEEP", scope: "each" },
                    effects: [
                        {
                            op: "choice",
                            kind: "sacrifice-permanents",
                            player: { ref: "$event.activePlayerId" },
                            zone: "battlefield",
                            filter: {
                                type: [
                                    "Artifact",
                                    "Battle",
                                    "Creature",
                                    "Enchantment",
                                    "Land",
                                    "Planeswalker",
                                ],
                                color: ["G", "W"],
                            },
                            count: 1,
                            prompt: "Sacrifice a green or white permanent.",
                            bind: "$sacrifice1",
                        },
                        {
                            op: "sacrifice",
                            permanents: { ref: "$sacrifice1" },
                        },
                    ],
                },
            ],
            cumulativeUpkeep: { life: 1 },
        },
    },
    // CR 701.9a + CR 603.2 — "that player discards a card" off the same
    // phase event: the `choice` is a hand pick (`discard-hand`), the discard
    // consuming its binding.
    {
        rule: "effect clause",
        card: {
            oracleId: "db25d48e-e5eb-4364-9d7a-f9757ee4ccbe",
            name: "Necrogen Mists",
            manaCost: "{2}{B}",
            typeLine: "Enchantment",
            oracleText:
                "At the beginning of each player's upkeep, that player discards a card.",
            layout: "normal",
        },
        expected: {
            name: "Necrogen Mists",
            types: ["Enchantment"],
            manaCost: { X: 2, B: 1 },
            oracleText:
                "At the beginning of each player's upkeep, that player discards a card.",
            compiledTriggeredAbilities: [
                {
                    id: "necrogen-mists-trigger",
                    oracleText:
                        "At the beginning of each player's upkeep, that player discards a card.",
                    head: { kind: "phase", phase: "UPKEEP", scope: "each" },
                    effects: [
                        {
                            op: "choice",
                            kind: "discard-hand",
                            player: { ref: "$event.activePlayerId" },
                            zone: "hand",
                            count: 1,
                            prompt: "Discard a card.",
                            bind: "$discard1",
                        },
                        {
                            op: "discard",
                            player: { ref: "$event.activePlayerId" },
                            cards: { ref: "$discard1" },
                        },
                    ],
                },
            ],
        },
    },
    // Verb Frames (issue #6630, CR 701.21a, CR 101.4, CR 107.3) — the
    // `sacrifice` frame's "X" quantity under "each player": every player
    // picks X of their own lands in APNAP order, the picks sacrificed
    // together. Exhibits the runtime-sized `choice` (`count: { X: true }`)
    // the canned generator does not model.
    {
        rule: "effect clause",
        card: {
            oracleId: "4a3c6d0e-6d77-4434-95f4-737879de026f",
            name: "Tectonic Break",
            manaCost: "{X}{R}{R}",
            typeLine: "Sorcery",
            oracleText: "Each player sacrifices X lands of their choice.",
            layout: "normal",
        },
        expected: {
            name: "Tectonic Break",
            types: ["Sorcery"],
            manaCost: { X: "X", R: 2 },
            oracleText: "Each player sacrifices X lands of their choice.",
            effects: [
                {
                    op: "forEach",
                    select: { set: "players" },
                    simultaneous: true,
                    effects: [
                        {
                            op: "choice",
                            kind: "sacrifice-permanents",
                            player: { ref: "$each" },
                            zone: "battlefield",
                            filter: { type: "Land" },
                            count: { X: true },
                            prompt: "Sacrifice X lands.",
                            bind: "$sacrifice1",
                        },
                        {
                            op: "sacrifice",
                            permanents: { ref: "$sacrifice1" },
                        },
                    ],
                },
            ],
        },
    },
    // Verb Frames (CR 118.12, CR 118.3) — "you may exile N cards from your
    // graveyard" under the `optional` wrapper: a `mayPay` graveyard leg, paid
    // in full or refused, whose `if` reads the payment. Exhibits the bodies the
    // canned generator does not model behind that `if`: an Op acting on the
    // ability's source, and a "When you do" reflexive return.
    {
        rule: "effect clause",
        card: {
            name: "Emeritus of Ideation // Ancestral Recall",
            manaCost: "{3}{U}{U} // {U}",
            typeLine: "Creature — Human Wizard // Instant",
            oracleText: "",
            power: "5",
            toughness: "5",
            oracleId: "24a29be4-5bc2-469b-b2ce-2fb305c3facb",
            layout: "prepare",
            faces: [
                {
                    name: "Emeritus of Ideation",
                    manaCost: "{3}{U}{U}",
                    typeLine: "Creature — Human Wizard",
                    oracleText:
                        "Flying, ward {2}\nThis creature enters prepared.\nWhenever this creature attacks, you may exile eight cards from your graveyard. If you do, this creature becomes prepared.",
                    power: "5",
                    toughness: "5",
                },
                {
                    name: "Ancestral Recall",
                    manaCost: "{U}",
                    typeLine: "Instant",
                    oracleText: "Target player draws three cards.",
                },
            ],
        },
        expected: {
            name: "Emeritus of Ideation",
            types: ["Creature"],
            subtypes: ["Human", "Wizard"],
            manaCost: { X: 3, U: 2 },
            power: 5,
            toughness: 5,
            oracleText:
                "Flying, ward {2}\nThis creature enters prepared.\nWhenever this creature attacks, you may exile eight cards from your graveyard. If you do, this creature becomes prepared.",
            staticAbilities: ["flying", "ward {2}"],
            compiledTriggeredAbilities: [
                {
                    id: "emeritus-of-ideation-trigger",
                    oracleText:
                        "Whenever this creature attacks, you may exile eight cards from your graveyard. If you do, this creature becomes prepared.",
                    head: { kind: "attacks" },
                    effects: [
                        {
                            op: "mayPay",
                            player: "controller",
                            cost: {
                                graveyard: {
                                    action: "exile-chosen",
                                    filter: {},
                                    count: 8,
                                },
                            },
                            prompt: "Exile eight cards from your graveyard?",
                            bind: "$paid2",
                        },
                        {
                            op: "if",
                            predicate: { binding: "$paid2" },
                            then: [
                                {
                                    op: "becomePrepared",
                                    target: { ref: "$source" },
                                },
                            ],
                        },
                    ],
                },
            ],
            entersPrepared: true,
            insetSpell: {
                kind: "prepare",
                name: "Ancestral Recall",
                manaCost: { U: 1 },
                types: ["Instant"],
                oracleText: "Target player draws three cards.",
                effects: [{ op: "draw", player: { target: 0 }, count: 3 }],
                targetRequirement: { type: "player", count: 1 },
            },
        },
    },
    {
        rule: "effect clause",
        card: {
            name: "Aegis Sculptor",
            manaCost: "{3}{U}",
            typeLine: "Creature — Bird Wizard",
            oracleText:
                "Flying\nWard {2} (Whenever this creature becomes the target of a spell or ability an opponent controls, counter it unless that player pays {2}.)\nAt the beginning of your upkeep, you may exile two cards from your graveyard. If you do, put a +1/+1 counter on this creature.",
            power: "2",
            toughness: "3",
            oracleId: "3a75c56a-bdf7-490d-aa41-51d5eb8be46c",
            layout: "normal",
        },
        expected: {
            name: "Aegis Sculptor",
            types: ["Creature"],
            subtypes: ["Bird", "Wizard"],
            manaCost: { X: 3, U: 1 },
            power: 2,
            toughness: 3,
            oracleText:
                "Flying\nWard {2} (Whenever this creature becomes the target of a spell or ability an opponent controls, counter it unless that player pays {2}.)\nAt the beginning of your upkeep, you may exile two cards from your graveyard. If you do, put a +1/+1 counter on this creature.",
            staticAbilities: ["flying", "ward {2}"],
            compiledTriggeredAbilities: [
                {
                    id: "aegis-sculptor-trigger",
                    oracleText:
                        "At the beginning of your upkeep, you may exile two cards from your graveyard. If you do, put a +1/+1 counter on this creature.",
                    head: { kind: "phase", phase: "UPKEEP", scope: "your" },
                    effects: [
                        {
                            op: "mayPay",
                            player: "controller",
                            cost: {
                                graveyard: {
                                    action: "exile-chosen",
                                    filter: {},
                                    count: 2,
                                },
                            },
                            prompt: "Exile two cards from your graveyard?",
                            bind: "$paid2",
                        },
                        {
                            op: "if",
                            predicate: { binding: "$paid2" },
                            then: [
                                {
                                    op: "counters",
                                    action: "add",
                                    counter: "+1/+1",
                                    target: { ref: "$source" },
                                    count: 1,
                                },
                            ],
                        },
                    ],
                },
            ],
        },
    },
    {
        rule: "effect clause",
        card: {
            name: "Young Necromancer",
            manaCost: "{4}{B}",
            typeLine: "Creature — Human Warlock",
            oracleText:
                "When this creature enters, you may exile two cards from your graveyard. When you do, return target creature card from your graveyard to the battlefield.",
            power: "2",
            toughness: "3",
            oracleId: "17455491-c295-4130-99b4-1b5c6ac1cd25",
            layout: "normal",
        },
        expected: {
            name: "Young Necromancer",
            types: ["Creature"],
            subtypes: ["Human", "Warlock"],
            manaCost: { X: 4, B: 1 },
            power: 2,
            toughness: 3,
            oracleText:
                "When this creature enters, you may exile two cards from your graveyard. When you do, return target creature card from your graveyard to the battlefield.",
            compiledTriggeredAbilities: [
                {
                    id: "young-necromancer-trigger",
                    oracleText:
                        "When this creature enters, you may exile two cards from your graveyard. When you do, return target creature card from your graveyard to the battlefield.",
                    head: { kind: "entered", scope: "self" },
                    effects: [
                        {
                            op: "mayPay",
                            player: "controller",
                            cost: {
                                graveyard: {
                                    action: "exile-chosen",
                                    filter: {},
                                    count: 2,
                                },
                            },
                            prompt: "Exile two cards from your graveyard?",
                            bind: "$paid2",
                        },
                        {
                            op: "if",
                            predicate: { binding: "$paid2" },
                            then: [
                                {
                                    op: "reflexiveTrigger",
                                    oracleText:
                                        "When you do, return target creature card from your graveyard to the battlefield.",
                                    targetRequirement: {
                                        type: "Creature",
                                        count: 1,
                                        zone: "graveyard",
                                        controller: "you",
                                    },
                                    effects: [
                                        {
                                            op: "moveZone",
                                            target: { target: 0 },
                                            to: "battlefield",
                                        },
                                    ],
                                },
                            ],
                        },
                    ],
                },
            ],
        },
    },
    // Verb Frames (issue #6630, CR 701.21a, CR 118.12) — the `sacrifice`
    // frame's "another <descriptor>" (the source excluded from the pool,
    // `excludeSource`) under the `optional` wrapper and the `If you do`
    // Composition Rule: the gated pump runs on the sacrifice's bind, the
    // first pick's snapshot. Exhibits the runtime-binding `if` the canned
    // generator does not model.
    {
        rule: "effect clause",
        card: {
            oracleId: "0156bfbc-26bc-4699-a7ff-437f7c043716",
            name: "Brawl-Bash Ogre",
            manaCost: "{2}{B}{R}",
            typeLine: "Creature — Ogre Warrior",
            oracleText:
                "Menace (This creature can't be blocked except by two or more creatures.)\nWhenever this creature attacks, you may sacrifice another creature. If you do, this creature gets +2/+2 until end of turn.",
            power: "3",
            toughness: "3",
            layout: "normal",
        },
        expected: {
            name: "Brawl-Bash Ogre",
            types: ["Creature"],
            subtypes: ["Ogre", "Warrior"],
            manaCost: { X: 2, B: 1, R: 1 },
            power: 3,
            toughness: 3,
            oracleText:
                "Menace (This creature can't be blocked except by two or more creatures.)\nWhenever this creature attacks, you may sacrifice another creature. If you do, this creature gets +2/+2 until end of turn.",
            staticAbilities: ["menace"],
            compiledTriggeredAbilities: [
                {
                    id: "brawl-bash-ogre-trigger",
                    oracleText:
                        "Whenever this creature attacks, you may sacrifice another creature. If you do, this creature gets +2/+2 until end of turn.",
                    head: { kind: "attacks" },
                    effects: [
                        {
                            op: "mayPay",
                            player: "controller",
                            prompt: "Sacrifice another creature?",
                            bind: "$may2",
                        },
                        {
                            op: "if",
                            predicate: { binding: "$may2" },
                            then: [
                                {
                                    op: "choice",
                                    kind: "sacrifice-permanents",
                                    player: "controller",
                                    zone: "battlefield",
                                    filter: {
                                        type: "Creature",
                                        excludeSource: true,
                                    },
                                    count: 1,
                                    prompt: "Sacrifice another creature.",
                                    bind: "$sacrifice1",
                                },
                                {
                                    op: "sacrifice",
                                    permanents: { ref: "$sacrifice1" },
                                    bind: "$did3",
                                },
                                {
                                    op: "if",
                                    predicate: {
                                        boundMatchesFilter: { ref: "$did3" },
                                        filter: {},
                                    },
                                    then: [
                                        {
                                            op: "pump",
                                            target: { ref: "$source" },
                                            power: 2,
                                            toughness: 2,
                                            duration: { phase: "end-of-turn" },
                                        },
                                    ],
                                },
                            ],
                        },
                    ],
                },
            ],
        },
    },
    // Verb Frames (issue #6623, CR 701.23a) — runtime-sized search: the activated / triggered / spell search frame whose filter names a subtype or supertype (or a mana-value ceiling). Exhibits the `choice` form the canned generator does not size.
    {
        rule: "effect clause",
        card: {
            oracleId: "05baf38c-677a-42e3-bb8c-a52a0a478984",
            name: "Ramosian Commander",
            manaCost: "{2}{W}{W}",
            typeLine: "Creature — Human Rebel",
            oracleText:
                "{6}, {T}: Search your library for a Rebel permanent card with mana value 5 or less, put it onto the battlefield, then shuffle.",
            power: "2",
            toughness: "4",
            layout: "normal",
        },
        expected: {
            name: "Ramosian Commander",
            types: ["Creature"],
            subtypes: ["Human", "Rebel"],
            manaCost: { X: 2, W: 2 },
            power: 2,
            toughness: 4,
            oracleText:
                "{6}, {T}: Search your library for a Rebel permanent card with mana value 5 or less, put it onto the battlefield, then shuffle.",
            activatedAbilities: [
                {
                    id: "ramosian-commander-ability",
                    oracleText:
                        "{6}, {T}: Search your library for a Rebel permanent card with mana value 5 or less, put it onto the battlefield, then shuffle.",
                    cost: { mana: { X: 6 }, tap: true },
                    useStack: true,
                    effects: [
                        {
                            op: "choice",
                            kind: "search-library",
                            player: "controller",
                            zone: "library",
                            filter: {
                                type: [
                                    "Artifact",
                                    "Battle",
                                    "Creature",
                                    "Enchantment",
                                    "Land",
                                    "Planeswalker",
                                ],
                                subtype: "Rebel",
                                manaValueAtMost: 5,
                            },
                            count: { min: 0, max: 1 },
                            prompt: "Search your library for a Rebel permanent card with mana value 5 or less.",
                            bind: "$found1",
                        },
                        {
                            op: "moveZone",
                            cards: { ref: "$found1" },
                            player: "controller",
                            from: "library",
                            to: "battlefield",
                        },
                        {
                            op: "libraryLook",
                            action: "shuffle",
                            player: "controller",
                        },
                    ],
                },
            ],
        },
    },
    // Verb Frames (issue #6623, CR 701.23a) — runtime-sized search: the activated / triggered / spell search frame whose filter names a subtype or supertype (or a mana-value ceiling). Exhibits the `choice` form the canned generator does not size.
    {
        rule: "effect clause",
        card: {
            oracleId: "2e7a9ea9-f76c-4c12-950f-c613fa16cfa8",
            name: "Captain Sisay",
            manaCost: "{2}{G}{W}",
            typeLine: "Legendary Creature — Human Soldier",
            oracleText:
                "{T}: Search your library for a legendary card, reveal that card, put it into your hand, then shuffle.",
            power: "2",
            toughness: "2",
            layout: "normal",
        },
        expected: {
            name: "Captain Sisay",
            types: ["Creature"],
            supertypes: ["Legendary"],
            subtypes: ["Human", "Soldier"],
            manaCost: { X: 2, W: 1, G: 1 },
            power: 2,
            toughness: 2,
            oracleText:
                "{T}: Search your library for a legendary card, reveal that card, put it into your hand, then shuffle.",
            activatedAbilities: [
                {
                    id: "captain-sisay-ability",
                    oracleText:
                        "{T}: Search your library for a legendary card, reveal that card, put it into your hand, then shuffle.",
                    cost: { tap: true },
                    useStack: true,
                    effects: [
                        {
                            op: "choice",
                            kind: "search-library",
                            player: "controller",
                            zone: "library",
                            filter: { supertype: "Legendary" },
                            count: { min: 0, max: 1 },
                            prompt: "Search your library for a legendary card.",
                            bind: "$found1",
                        },
                        {
                            op: "reveal",
                            player: "controller",
                            cards: { ref: "$found1" },
                        },
                        {
                            op: "moveZone",
                            cards: { ref: "$found1" },
                            player: "controller",
                            from: "library",
                            to: "hand",
                        },
                        {
                            op: "libraryLook",
                            action: "shuffle",
                            player: "controller",
                        },
                    ],
                },
            ],
        },
    },
    // Verb Frames (issue #6623, CR 701.23a) — runtime-sized search: the activated / triggered / spell search frame whose filter names a subtype or supertype (or a mana-value ceiling). Exhibits the `choice` form the canned generator does not size.
    {
        rule: "effect clause",
        card: {
            oracleId: "4845dc21-7534-4896-b298-4d44cd7a3b27",
            name: "Moggcatcher",
            manaCost: "{2}{R}{R}",
            typeLine: "Creature — Human Mercenary",
            oracleText:
                "{3}, {T}: Search your library for a Goblin permanent card, put it onto the battlefield, then shuffle.",
            power: "2",
            toughness: "2",
            layout: "normal",
        },
        expected: {
            name: "Moggcatcher",
            types: ["Creature"],
            subtypes: ["Human", "Mercenary"],
            manaCost: { X: 2, R: 2 },
            power: 2,
            toughness: 2,
            oracleText:
                "{3}, {T}: Search your library for a Goblin permanent card, put it onto the battlefield, then shuffle.",
            activatedAbilities: [
                {
                    id: "moggcatcher-ability",
                    oracleText:
                        "{3}, {T}: Search your library for a Goblin permanent card, put it onto the battlefield, then shuffle.",
                    cost: { mana: { X: 3 }, tap: true },
                    useStack: true,
                    effects: [
                        {
                            op: "choice",
                            kind: "search-library",
                            player: "controller",
                            zone: "library",
                            filter: {
                                type: [
                                    "Artifact",
                                    "Battle",
                                    "Creature",
                                    "Enchantment",
                                    "Land",
                                    "Planeswalker",
                                ],
                                subtype: "Goblin",
                            },
                            count: { min: 0, max: 1 },
                            prompt: "Search your library for a Goblin permanent card.",
                            bind: "$found1",
                        },
                        {
                            op: "moveZone",
                            cards: { ref: "$found1" },
                            player: "controller",
                            from: "library",
                            to: "battlefield",
                        },
                        {
                            op: "libraryLook",
                            action: "shuffle",
                            player: "controller",
                        },
                    ],
                },
            ],
        },
    },
    // Verb Frames (issue #6623, CR 701.23a) — runtime-sized search: the activated / triggered / spell search frame whose filter names a subtype or supertype (or a mana-value ceiling). Exhibits the `choice` form the canned generator does not size.
    {
        rule: "effect clause",
        card: {
            oracleId: "59e1899f-a9e8-48aa-b3fb-0b7d9fd6859c",
            name: "Seahunter",
            manaCost: "{2}{U}{U}",
            typeLine: "Creature — Human Mercenary",
            oracleText:
                "{3}, {T}: Search your library for a Merfolk permanent card, put it onto the battlefield, then shuffle.",
            power: "2",
            toughness: "2",
            layout: "normal",
        },
        expected: {
            name: "Seahunter",
            types: ["Creature"],
            subtypes: ["Human", "Mercenary"],
            manaCost: { X: 2, U: 2 },
            power: 2,
            toughness: 2,
            oracleText:
                "{3}, {T}: Search your library for a Merfolk permanent card, put it onto the battlefield, then shuffle.",
            activatedAbilities: [
                {
                    id: "seahunter-ability",
                    oracleText:
                        "{3}, {T}: Search your library for a Merfolk permanent card, put it onto the battlefield, then shuffle.",
                    cost: { mana: { X: 3 }, tap: true },
                    useStack: true,
                    effects: [
                        {
                            op: "choice",
                            kind: "search-library",
                            player: "controller",
                            zone: "library",
                            filter: {
                                type: [
                                    "Artifact",
                                    "Battle",
                                    "Creature",
                                    "Enchantment",
                                    "Land",
                                    "Planeswalker",
                                ],
                                subtype: "Merfolk",
                            },
                            count: { min: 0, max: 1 },
                            prompt: "Search your library for a Merfolk permanent card.",
                            bind: "$found1",
                        },
                        {
                            op: "moveZone",
                            cards: { ref: "$found1" },
                            player: "controller",
                            from: "library",
                            to: "battlefield",
                        },
                        {
                            op: "libraryLook",
                            action: "shuffle",
                            player: "controller",
                        },
                    ],
                },
            ],
        },
    },
    // Verb Frames (issue #6623, CR 701.23a) — runtime-sized search: the activated / triggered / spell search frame whose filter names a subtype or supertype (or a mana-value ceiling). Exhibits the `choice` form the canned generator does not size.
    {
        rule: "effect clause",
        card: {
            oracleId: "762d864b-69bc-43ac-af2f-e18186010169",
            name: "Sliver Overlord",
            manaCost: "{W}{U}{B}{R}{G}",
            typeLine: "Legendary Creature — Sliver Mutant",
            oracleText:
                "{3}: Search your library for a Sliver card, reveal that card, put it into your hand, then shuffle.\n{3}: Gain control of target Sliver. (This effect lasts indefinitely.)",
            power: "7",
            toughness: "7",
            layout: "normal",
        },
        expected: {
            name: "Sliver Overlord",
            types: ["Creature"],
            supertypes: ["Legendary"],
            subtypes: ["Sliver", "Mutant"],
            manaCost: { W: 1, U: 1, B: 1, R: 1, G: 1 },
            power: 7,
            toughness: 7,
            oracleText:
                "{3}: Search your library for a Sliver card, reveal that card, put it into your hand, then shuffle.\n{3}: Gain control of target Sliver. (This effect lasts indefinitely.)",
            activatedAbilities: [
                {
                    id: "sliver-overlord-ability",
                    oracleText:
                        "{3}: Search your library for a Sliver card, reveal that card, put it into your hand, then shuffle.",
                    cost: { mana: { X: 3 } },
                    useStack: true,
                    effects: [
                        {
                            op: "choice",
                            kind: "search-library",
                            player: "controller",
                            zone: "library",
                            filter: { subtype: "Sliver" },
                            count: { min: 0, max: 1 },
                            prompt: "Search your library for a Sliver card.",
                            bind: "$found1",
                        },
                        {
                            op: "reveal",
                            player: "controller",
                            cards: { ref: "$found1" },
                        },
                        {
                            op: "moveZone",
                            cards: { ref: "$found1" },
                            player: "controller",
                            from: "library",
                            to: "hand",
                        },
                        {
                            op: "libraryLook",
                            action: "shuffle",
                            player: "controller",
                        },
                    ],
                },
                {
                    id: "sliver-overlord-ability-2",
                    oracleText: "{3}: Gain control of target Sliver.",
                    cost: { mana: { X: 3 } },
                    useStack: true,
                    effects: [
                        {
                            op: "gainControl",
                            target: { target: 0 },
                            controller: "controller",
                        },
                    ],
                    targetRequirement: {
                        type: "Creature",
                        count: 1,
                        subtypeFilter: ["Sliver"],
                    },
                },
            ],
        },
    },
    // Verb Frames (issue #6623, CR 701.23a) — runtime-sized search: the activated / triggered / spell search frame whose filter names a subtype or supertype (or a mana-value ceiling). Exhibits the `choice` form the canned generator does not size.
    {
        rule: "effect clause",
        card: {
            oracleId: "7a838374-fc40-4fb6-9d38-a96f01e7038a",
            name: "Wirewood Herald",
            manaCost: "{1}{G}",
            typeLine: "Creature — Elf",
            oracleText:
                "When this creature dies, you may search your library for an Elf card, reveal that card, put it into your hand, then shuffle.",
            power: "1",
            toughness: "1",
            layout: "normal",
        },
        expected: {
            name: "Wirewood Herald",
            types: ["Creature"],
            subtypes: ["Elf"],
            manaCost: { X: 1, G: 1 },
            power: 1,
            toughness: 1,
            oracleText:
                "When this creature dies, you may search your library for an Elf card, reveal that card, put it into your hand, then shuffle.",
            compiledTriggeredAbilities: [
                {
                    id: "wirewood-herald-trigger",
                    oracleText:
                        "When this creature dies, you may search your library for an Elf card, reveal that card, put it into your hand, then shuffle.",
                    head: { kind: "died", scope: "self" },
                    effects: [
                        {
                            op: "mayPay",
                            player: "controller",
                            prompt: "Search your library for an Elf card, reveal that card, put it into your hand, then shuffle?",
                            bind: "$may2",
                        },
                        {
                            op: "if",
                            predicate: { binding: "$may2" },
                            then: [
                                {
                                    op: "choice",
                                    kind: "search-library",
                                    player: "controller",
                                    zone: "library",
                                    filter: { subtype: "Elf" },
                                    count: { min: 0, max: 1 },
                                    prompt: "Search your library for an Elf card.",
                                    bind: "$found1",
                                },
                                {
                                    op: "reveal",
                                    player: "controller",
                                    cards: { ref: "$found1" },
                                },
                                {
                                    op: "moveZone",
                                    cards: { ref: "$found1" },
                                    player: "controller",
                                    from: "library",
                                    to: "hand",
                                },
                                {
                                    op: "libraryLook",
                                    action: "shuffle",
                                    player: "controller",
                                },
                            ],
                        },
                    ],
                },
            ],
        },
    },
    // Verb Frames (issue #6623, CR 701.23a) — runtime-sized search: the activated / triggered / spell search frame whose filter names a subtype or supertype (or a mana-value ceiling). Exhibits the `choice` form the canned generator does not size.
    {
        rule: "effect clause",
        card: {
            oracleId: "910ff092-7c9d-49d3-a6df-497683e45bbd",
            name: "Cateran Summons",
            manaCost: "{B}",
            typeLine: "Sorcery",
            oracleText:
                "Search your library for a Mercenary card, reveal that card, put it into your hand, then shuffle.",
            layout: "normal",
        },
        expected: {
            name: "Cateran Summons",
            types: ["Sorcery"],
            manaCost: { B: 1 },
            oracleText:
                "Search your library for a Mercenary card, reveal that card, put it into your hand, then shuffle.",
            effects: [
                {
                    op: "choice",
                    kind: "search-library",
                    player: "controller",
                    zone: "library",
                    filter: { subtype: "Mercenary" },
                    count: { min: 0, max: 1 },
                    prompt: "Search your library for a Mercenary card.",
                    bind: "$found1",
                },
                {
                    op: "reveal",
                    player: "controller",
                    cards: { ref: "$found1" },
                },
                {
                    op: "moveZone",
                    cards: { ref: "$found1" },
                    player: "controller",
                    from: "library",
                    to: "hand",
                },
                { op: "libraryLook", action: "shuffle", player: "controller" },
            ],
        },
    },
    // Verb Frames (issue #6623, CR 701.23a) — runtime-sized search: the activated / triggered / spell search frame whose filter names a subtype or supertype (or a mana-value ceiling). Exhibits the `choice` form the canned generator does not size.
    {
        rule: "effect clause",
        card: {
            oracleId: "d74c3871-018a-4450-a613-f67703bb0d72",
            name: "Dragonstorm",
            manaCost: "{8}{R}",
            typeLine: "Sorcery",
            oracleText:
                "Search your library for a Dragon permanent card, put it onto the battlefield, then shuffle.\nStorm (When you cast this spell, copy it for each spell cast before it this turn.)",
            layout: "normal",
        },
        expected: {
            name: "Dragonstorm",
            types: ["Sorcery"],
            manaCost: { X: 8, R: 1 },
            oracleText:
                "Search your library for a Dragon permanent card, put it onto the battlefield, then shuffle.\nStorm (When you cast this spell, copy it for each spell cast before it this turn.)",
            staticAbilities: ["storm"],
            effects: [
                {
                    op: "choice",
                    kind: "search-library",
                    player: "controller",
                    zone: "library",
                    filter: {
                        type: [
                            "Artifact",
                            "Battle",
                            "Creature",
                            "Enchantment",
                            "Land",
                            "Planeswalker",
                        ],
                        subtype: "Dragon",
                    },
                    count: { min: 0, max: 1 },
                    prompt: "Search your library for a Dragon permanent card.",
                    bind: "$found1",
                },
                {
                    op: "moveZone",
                    cards: { ref: "$found1" },
                    player: "controller",
                    from: "library",
                    to: "battlefield",
                },
                { op: "libraryLook", action: "shuffle", player: "controller" },
            ],
        },
    },
    // Verb Frames (issue #6623, CR 701.21a) — the may-sacrifice gate whose "if you do" reads the sacrifice's runtime binding, then a defending-player discard of a fixed count. Exhibits the `if` / `discard` forms the canned generator does not model.
    {
        rule: "effect clause",
        card: {
            oracleId: "43abe1f3-7b92-411a-bf93-e158f949685c",
            name: "Mindstab Thrull",
            manaCost: "{1}{B}{B}",
            typeLine: "Creature — Thrull",
            oracleText:
                "Whenever this creature attacks and isn't blocked, you may sacrifice it. If you do, defending player discards three cards.",
            power: "2",
            toughness: "2",
            layout: "normal",
        },
        expected: {
            name: "Mindstab Thrull",
            types: ["Creature"],
            subtypes: ["Thrull"],
            manaCost: { X: 1, B: 2 },
            power: 2,
            toughness: 2,
            oracleText:
                "Whenever this creature attacks and isn't blocked, you may sacrifice it. If you do, defending player discards three cards.",
            compiledTriggeredAbilities: [
                {
                    id: "mindstab-thrull-trigger",
                    oracleText:
                        "Whenever this creature attacks and isn't blocked, you may sacrifice it. If you do, defending player discards three cards.",
                    head: { kind: "attacks-unblocked" },
                    effects: [
                        {
                            op: "mayPay",
                            player: "controller",
                            prompt: "Sacrifice it?",
                            bind: "$may1",
                        },
                        {
                            op: "if",
                            predicate: { binding: "$may1" },
                            then: [
                                {
                                    op: "sacrifice",
                                    target: { ref: "$source" },
                                    bind: "$did2",
                                },
                                {
                                    op: "if",
                                    predicate: {
                                        boundMatchesFilter: { ref: "$did2" },
                                        filter: {},
                                    },
                                    then: [
                                        {
                                            op: "choice",
                                            kind: "discard-hand",
                                            player: "opponent",
                                            zone: "hand",
                                            count: 3,
                                            prompt: "Discard three cards.",
                                            bind: "$discard3",
                                        },
                                        {
                                            op: "discard",
                                            player: "opponent",
                                            cards: { ref: "$discard3" },
                                        },
                                    ],
                                },
                            ],
                        },
                    ],
                },
            ],
        },
    },
    // Verb Frames (issue #6623, CR 701.21a) — the same may-sacrifice gate with a targeted "if you do" body. The announced target slot adds a form facet, so the targeted shape needs its own fixture.
    {
        rule: "effect clause",
        card: {
            oracleId: "c304777a-39a9-4a2a-8cec-8116afb34c5b",
            name: "Thalakos Deceiver",
            manaCost: "{3}{U}",
            typeLine: "Creature — Thalakos Wizard",
            oracleText:
                "Shadow (This creature can block or be blocked by only creatures with shadow.)\nWhenever this creature attacks and isn't blocked, you may sacrifice it. If you do, gain control of target creature. (This effect lasts indefinitely.)",
            power: "1",
            toughness: "1",
            layout: "normal",
        },
        expected: {
            name: "Thalakos Deceiver",
            types: ["Creature"],
            subtypes: ["Thalakos", "Wizard"],
            manaCost: { X: 3, U: 1 },
            power: 1,
            toughness: 1,
            oracleText:
                "Shadow (This creature can block or be blocked by only creatures with shadow.)\nWhenever this creature attacks and isn't blocked, you may sacrifice it. If you do, gain control of target creature. (This effect lasts indefinitely.)",
            staticAbilities: ["shadow"],
            compiledTriggeredAbilities: [
                {
                    id: "thalakos-deceiver-trigger",
                    oracleText:
                        "Whenever this creature attacks and isn't blocked, you may sacrifice it. If you do, gain control of target creature.",
                    head: { kind: "attacks-unblocked" },
                    targetRequirement: { type: "Creature", count: 1 },
                    effects: [
                        {
                            op: "mayPay",
                            player: "controller",
                            prompt: "Sacrifice it?",
                            bind: "$may1",
                        },
                        {
                            op: "if",
                            predicate: { binding: "$may1" },
                            then: [
                                {
                                    op: "sacrifice",
                                    target: { ref: "$source" },
                                    bind: "$did2",
                                },
                                {
                                    op: "if",
                                    predicate: {
                                        boundMatchesFilter: { ref: "$did2" },
                                        filter: {},
                                    },
                                    then: [
                                        {
                                            op: "gainControl",
                                            target: { target: 0 },
                                            controller: "controller",
                                        },
                                    ],
                                },
                            ],
                        },
                    ],
                },
            ],
        },
    },
    // Verb Frames (issue #6622, CR 701.23a) — the search frame's "with mana value X or less" on a coloured creature card; the hand-written card round-trips `equal`. Exhibits the runtime-sized `choice` / `moveZone` forms the canned generator does not model.
    {
        rule: "effect clause",
        card: {
            oracleId: "0d96b60b-a060-48ee-bb83-93f1c4a10669",
            name: "Green Sun's Zenith",
            manaCost: "{X}{G}",
            typeLine: "Sorcery",
            oracleText:
                "Search your library for a green creature card with mana value X or less, put it onto the battlefield, then shuffle. Shuffle Green Sun's Zenith into its owner's library.",
            layout: "normal",
        },
        expected: {
            effects: [
                {
                    bind: "$found1",
                    count: { max: 1, min: 0 },
                    filter: {
                        color: "G",
                        manaValueAtMost: { X: true },
                        type: "Creature",
                    },
                    kind: "search-library",
                    op: "choice",
                    player: "controller",
                    prompt: "Search your library for a green creature card with mana value X or less.",
                    zone: "library",
                },
                {
                    cards: { ref: "$found1" },
                    from: "library",
                    op: "moveZone",
                    player: "controller",
                    to: "battlefield",
                },
                { action: "shuffle", op: "libraryLook", player: "controller" },
                { op: "shuffleSelfIntoLibrary" },
            ],
            manaCost: { G: 1, X: "X" },
            name: "Green Sun's Zenith",
            oracleText:
                "Search your library for a green creature card with mana value X or less, put it onto the battlefield, then shuffle. Shuffle Green Sun's Zenith into its owner's library.",
            types: ["Sorcery"],
        },
    },
    // Verb Frames (issue #6622, CR 701.23a) — the search frame's "a card named <self>" (CR 201.2), behind a trigger's may-gate; the name literal is one form for every self-naming search (`opSkeleton`). Exhibits the runtime-sized `choice` / `moveZone` forms the canned generator does not model.
    {
        rule: "effect clause",
        card: {
            oracleId: "2e1deb7e-d40d-437e-b817-b66132d2d1d6",
            name: "Avarax",
            manaCost: "{3}{R}{R}",
            typeLine: "Creature — Beast",
            oracleText:
                "Haste\nWhen this creature enters, you may search your library for a card named Avarax, reveal it, put it into your hand, then shuffle.\n{1}{R}: This creature gets +1/+0 until end of turn.",
            power: "3",
            toughness: "3",
            layout: "normal",
        },
        expected: {
            activatedAbilities: [
                {
                    cost: { mana: { R: 1, X: 1 } },
                    effects: [
                        {
                            duration: { phase: "end-of-turn" },
                            op: "pump",
                            power: 1,
                            target: { ref: "$source" },
                            toughness: 0,
                        },
                    ],
                    id: "avarax-ability",
                    oracleText:
                        "{1}{R}: This creature gets +1/+0 until end of turn.",
                    useStack: true,
                },
            ],
            compiledTriggeredAbilities: [
                {
                    effects: [
                        {
                            bind: "$may2",
                            op: "mayPay",
                            player: "controller",
                            prompt: "Search your library for a card named Avarax, reveal it, put it into your hand, then shuffle?",
                        },
                        {
                            op: "if",
                            predicate: { binding: "$may2" },
                            then: [
                                {
                                    bind: "$found1",
                                    count: { max: 1, min: 0 },
                                    filter: { name: "Avarax" },
                                    kind: "search-library",
                                    op: "choice",
                                    player: "controller",
                                    prompt: "Search your library for a card named Avarax.",
                                    zone: "library",
                                },
                                {
                                    cards: { ref: "$found1" },
                                    op: "reveal",
                                    player: "controller",
                                },
                                {
                                    cards: { ref: "$found1" },
                                    from: "library",
                                    op: "moveZone",
                                    player: "controller",
                                    to: "hand",
                                },
                                {
                                    action: "shuffle",
                                    op: "libraryLook",
                                    player: "controller",
                                },
                            ],
                        },
                    ],
                    head: { kind: "entered", scope: "self" },
                    id: "avarax-trigger",
                    oracleText:
                        "When this creature enters, you may search your library for a card named Avarax, reveal it, put it into your hand, then shuffle.",
                },
            ],
            manaCost: { R: 2, X: 3 },
            name: "Avarax",
            oracleText:
                "Haste\nWhen this creature enters, you may search your library for a card named Avarax, reveal it, put it into your hand, then shuffle.\n{1}{R}: This creature gets +1/+0 until end of turn.",
            power: 3,
            staticAbilities: ["haste"],
            subtypes: ["Beast"],
            toughness: 3,
            types: ["Creature"],
        },
    },
    // Verb Frames (issue #6622, CR 701.23a) — the search frame's "with mana value X or less" on an artifact card, the X of the spell's own cost. Exhibits the runtime-sized `choice` / `moveZone` forms the canned generator does not model.
    {
        rule: "effect clause",
        card: {
            oracleId: "42a3855d-25ab-45b3-9e5d-9a0f3da35a05",
            name: "Reshape",
            manaCost: "{X}{U}{U}",
            typeLine: "Sorcery",
            oracleText:
                "As an additional cost to cast this spell, sacrifice an artifact.\nSearch your library for an artifact card with mana value X or less, put it onto the battlefield, then shuffle.",
            layout: "normal",
        },
        expected: {
            additionalCosts: { sacrificeFilter: { types: ["Artifact"] } },
            effects: [
                {
                    bind: "$found1",
                    count: { max: 1, min: 0 },
                    filter: { manaValueAtMost: { X: true }, type: "Artifact" },
                    kind: "search-library",
                    op: "choice",
                    player: "controller",
                    prompt: "Search your library for an artifact card with mana value X or less.",
                    zone: "library",
                },
                {
                    cards: { ref: "$found1" },
                    from: "library",
                    op: "moveZone",
                    player: "controller",
                    to: "battlefield",
                },
                { action: "shuffle", op: "libraryLook", player: "controller" },
            ],
            manaCost: { U: 2, X: "X" },
            name: "Reshape",
            oracleText:
                "As an additional cost to cast this spell, sacrifice an artifact.\nSearch your library for an artifact card with mana value X or less, put it onto the battlefield, then shuffle.",
            types: ["Sorcery"],
        },
    },
    // Verb Frames (issue #6622, CR 701.23a) — the search frame's "any number of" (an open count, clamped to the library) into the graveyard. Exhibits the runtime-sized `choice` / `moveZone` forms the canned generator does not model.
    {
        rule: "effect clause",
        card: {
            oracleId: "46c7f465-304c-4c4b-a1f6-9707706dbf94",
            name: "Iname, Death Aspect",
            manaCost: "{4}{B}{B}",
            typeLine: "Legendary Creature — Spirit",
            oracleText:
                "When Iname enters, you may search your library for any number of Spirit cards, put them into your graveyard, then shuffle.",
            power: "4",
            toughness: "4",
            layout: "normal",
        },
        expected: {
            compiledTriggeredAbilities: [
                {
                    effects: [
                        {
                            bind: "$may2",
                            op: "mayPay",
                            player: "controller",
                            prompt: "Search your library for any number of Spirit cards, put them into your graveyard, then shuffle?",
                        },
                        {
                            op: "if",
                            predicate: { binding: "$may2" },
                            then: [
                                {
                                    bind: "$found1",
                                    count: { max: 9007199254740991, min: 0 },
                                    filter: { subtype: "Spirit" },
                                    kind: "search-library",
                                    op: "choice",
                                    player: "controller",
                                    prompt: "Search your library for any number of Spirit cards.",
                                    zone: "library",
                                },
                                {
                                    cards: { ref: "$found1" },
                                    from: "library",
                                    op: "moveZone",
                                    player: "controller",
                                    to: "graveyard",
                                },
                                {
                                    action: "shuffle",
                                    op: "libraryLook",
                                    player: "controller",
                                },
                            ],
                        },
                    ],
                    head: { kind: "entered", scope: "self" },
                    id: "iname-death-aspect-trigger",
                    oracleText:
                        "When Iname enters, you may search your library for any number of Spirit cards, put them into your graveyard, then shuffle.",
                },
            ],
            manaCost: { B: 2, X: 4 },
            name: "Iname, Death Aspect",
            oracleText:
                "When Iname enters, you may search your library for any number of Spirit cards, put them into your graveyard, then shuffle.",
            power: 4,
            subtypes: ["Spirit"],
            supertypes: ["Legendary"],
            toughness: 4,
            types: ["Creature"],
        },
    },
    // Verb Frames (issue #6622, CR 701.23a) — the search frame's "with mana value X or less" at an {X} activation (CR 107.3). Exhibits the runtime-sized `choice` / `moveZone` forms the canned generator does not model.
    {
        rule: "effect clause",
        card: {
            oracleId: "6b8183bb-20c4-4d45-b944-508a6a874bb3",
            name: "Citanul Flute",
            manaCost: "{5}",
            typeLine: "Artifact",
            oracleText:
                "{X}, {T}: Search your library for a creature card with mana value X or less, reveal it, put it into your hand, then shuffle.",
            layout: "normal",
        },
        expected: {
            activatedAbilities: [
                {
                    cost: { mana: { X: "X" }, tap: true },
                    effects: [
                        {
                            bind: "$found1",
                            count: { max: 1, min: 0 },
                            filter: {
                                manaValueAtMost: { X: true },
                                type: "Creature",
                            },
                            kind: "search-library",
                            op: "choice",
                            player: "controller",
                            prompt: "Search your library for a creature card with mana value X or less.",
                            zone: "library",
                        },
                        {
                            cards: { ref: "$found1" },
                            op: "reveal",
                            player: "controller",
                        },
                        {
                            cards: { ref: "$found1" },
                            from: "library",
                            op: "moveZone",
                            player: "controller",
                            to: "hand",
                        },
                        {
                            action: "shuffle",
                            op: "libraryLook",
                            player: "controller",
                        },
                    ],
                    id: "citanul-flute-ability",
                    oracleText:
                        "{X}, {T}: Search your library for a creature card with mana value X or less, reveal it, put it into your hand, then shuffle.",
                    useStack: true,
                },
            ],
            manaCost: { X: 5 },
            name: "Citanul Flute",
            oracleText:
                "{X}, {T}: Search your library for a creature card with mana value X or less, reveal it, put it into your hand, then shuffle.",
            types: ["Artifact"],
        },
    },
    // CR 701.17a + CR 400.2 — "Mill four cards. You may put a creature card
    // from among them into your hand.": the pick reaches only the cards this
    // mill put into the graveyard (issue #5499). Exhibits the mill's
    // card-dependent forms: the `choice` reads the `bindAll` binding only the
    // mill writes, sized by a runtime range, and the `moveZone` changes zones
    // on an object the generator does not model.
    {
        rule: "from among",
        card: {
            oracleId: "cbf5bd0a-20ef-4dce-9f70-13339d438ff7",
            name: "Eerie Gravestone",
            manaCost: "{2}",
            typeLine: "Artifact",
            oracleText:
                "When this artifact enters, draw a card.\n{1}{B}, Sacrifice this artifact: Mill four cards. You may put a creature card from among them into your hand. (To mill four cards, put the top four cards of your library into your graveyard.)",
            layout: "normal",
        },
        expected: {
            name: "Eerie Gravestone",
            types: ["Artifact"],
            manaCost: { X: 2 },
            oracleText:
                "When this artifact enters, draw a card.\n{1}{B}, Sacrifice this artifact: Mill four cards. You may put a creature card from among them into your hand. (To mill four cards, put the top four cards of your library into your graveyard.)",
            activatedAbilities: [
                {
                    id: "eerie-gravestone-ability",
                    oracleText:
                        "{1}{B}, Sacrifice this artifact: Mill four cards. You may put a creature card from among them into your hand.",
                    cost: { mana: { X: 1, B: 1 }, sacrifice: true },
                    useStack: true,
                    effects: [
                        {
                            op: "mill",
                            player: "controller",
                            count: 4,
                            bindAll: "$milled1",
                        },
                        {
                            op: "choice",
                            kind: "choose-graveyard-card",
                            player: "controller",
                            zone: "graveyard",
                            candidates: [{ ref: "$milled1" }],
                            filter: { type: "Creature" },
                            count: { min: 0, max: 1 },
                            prompt: "You may put a creature card from among the milled cards into your hand.",
                            bind: "$pick2",
                        },
                        {
                            op: "moveZone",
                            cards: { ref: "$pick2" },
                            player: "controller",
                            from: "graveyard",
                            to: "hand",
                        },
                    ],
                },
            ],
            compiledTriggeredAbilities: [
                {
                    id: "eerie-gravestone-trigger",
                    oracleText: "When this artifact enters, draw a card.",
                    head: { kind: "entered", scope: "self" },
                    effects: [{ op: "draw", player: "controller", count: 1 }],
                },
            ],
        },
    },
    // CR 608.2c + CR 701.17a — "Mill seven cards. Then put a creature card from
    // among them onto the battlefield.": the MANDATORY pick (no "You may")
    // reaches only the cards the mill put into the graveyard and enters the
    // battlefield. A prepare layout compiles its second face as an ordinary
    // card (`compileInsetLayout`), so the fixture is Vastlands Scavenger's
    // Bind to Life face. Exhibits the same card-dependent forms as the
    // optional mill pick above: the `choice` reads the `$milled` binding only
    // the mill writes, and the `moveZone` changes zones on an object the
    // generator does not model.
    {
        rule: "from among",
        card: {
            oracleId: "3a97bc8d-bd81-468e-9277-eba4fac11ee0",
            name: "Bind to Life",
            manaCost: "{4}{G}",
            typeLine: "Instant",
            oracleText:
                "Mill seven cards. Then put a creature card from among them onto the battlefield.",
            layout: "normal",
        },
        expected: {
            name: "Bind to Life",
            types: ["Instant"],
            manaCost: { X: 4, G: 1 },
            oracleText:
                "Mill seven cards. Then put a creature card from among them onto the battlefield.",
            effects: [
                {
                    op: "mill",
                    player: "controller",
                    count: 7,
                    bindAll: "$milled1",
                },
                {
                    op: "choice",
                    kind: "choose-graveyard-card",
                    player: "controller",
                    zone: "graveyard",
                    candidates: [{ ref: "$milled1" }],
                    filter: { type: "Creature" },
                    count: 1,
                    prompt: "Put a creature card from among the milled cards onto the battlefield.",
                    bind: "$pick2",
                },
                {
                    op: "moveZone",
                    cards: { ref: "$pick2" },
                    player: "controller",
                    from: "graveyard",
                    to: "battlefield",
                },
            ],
        },
    },
    // CR 701.17a + CR 400.2 + CR 110.4a — the same mill pick over "a permanent
    // card", a type LIST: its `choice` is a different card-dependent form from
    // Eerie Gravestone's single type, and a spell rather than an ability
    // (issue #5499).
    {
        rule: "from among",
        card: {
            oracleId: "46cf0e3e-3c3e-4eb8-a71a-4b4b87744ced",
            name: "Something Worth Saving",
            manaCost: "{1}{G}",
            typeLine: "Instant",
            oracleText:
                "Mill four cards. You may put a permanent card from among them into your hand. You gain 1 life. (To mill four cards, put the top four cards of your library into your graveyard.)",
            layout: "normal",
        },
        expected: {
            name: "Something Worth Saving",
            types: ["Instant"],
            manaCost: { X: 1, G: 1 },
            oracleText:
                "Mill four cards. You may put a permanent card from among them into your hand. You gain 1 life. (To mill four cards, put the top four cards of your library into your graveyard.)",
            effects: [
                {
                    op: "mill",
                    player: "controller",
                    count: 4,
                    bindAll: "$milled1",
                },
                {
                    op: "choice",
                    kind: "choose-graveyard-card",
                    player: "controller",
                    zone: "graveyard",
                    candidates: [{ ref: "$milled1" }],
                    filter: {
                        type: [
                            "Artifact",
                            "Battle",
                            "Creature",
                            "Enchantment",
                            "Land",
                            "Planeswalker",
                        ],
                    },
                    count: { min: 0, max: 1 },
                    prompt: "You may put a permanent card from among the milled cards into your hand.",
                    bind: "$pick2",
                },
                {
                    op: "moveZone",
                    cards: { ref: "$pick2" },
                    player: "controller",
                    from: "graveyard",
                    to: "hand",
                },
                { op: "gainLife", player: "controller", amount: 1 },
            ],
        },
    },
    // CR 701.13a + CR 601.2 + CR 305.1 — "Exile the top card of your library.
    // Until the end of your next turn, you may play that card.": one exile
    // whose card the next sentence grants play of. Exhibits `grantCastFromExile`
    // over a `bindAll` binding, which the canned smoke scenario cannot seed.
    {
        rule: "effect clause",
        card: {
            oracleId: "6344c96a-efa5-4125-8219-d333228391cf",
            name: "Blazing Crescendo",
            manaCost: "{1}{R}",
            typeLine: "Instant",
            oracleText:
                "Target creature gets +3/+1 until end of turn.\nExile the top card of your library. Until the end of your next turn, you may play that card.",
            layout: "normal",
        },
        expected: {
            name: "Blazing Crescendo",
            types: ["Instant"],
            manaCost: { X: 1, R: 1 },
            oracleText:
                "Target creature gets +3/+1 until end of turn.\nExile the top card of your library. Until the end of your next turn, you may play that card.",
            effects: [
                {
                    op: "pump",
                    target: { target: 0 },
                    power: 3,
                    toughness: 1,
                    duration: { phase: "end-of-turn" },
                },
                {
                    op: "exileTopOfLibrary",
                    player: "controller",
                    count: 1,
                    bindAll: "$exiled1",
                },
                {
                    op: "grantCastFromExile",
                    card: { ref: "$exiled1" },
                    player: "controller",
                    window: "until-end-of-your-next-turn",
                    includesLand: true,
                },
            ],
            targetRequirement: { type: "Creature", count: 1 },
        },
    },
    // CR 701.13a + CR 601.2 + CR 305.1 — "Exile the top X cards of your
    // library. Until the end of your next turn, you may play those cards.":
    // the plural grant over every card the exile moved, sized by the spell's
    // X, which the canned smoke scenario cannot size.
    {
        rule: "effect clause",
        card: {
            oracleId: "f4aa0f64-d202-42a1-af62-0e53bbe87782",
            name: "Commune with Lava",
            manaCost: "{X}{R}{R}",
            typeLine: "Instant",
            oracleText:
                "Exile the top X cards of your library. Until the end of your next turn, you may play those cards.",
            layout: "normal",
        },
        expected: {
            name: "Commune with Lava",
            types: ["Instant"],
            manaCost: { X: "X", R: 2 },
            oracleText:
                "Exile the top X cards of your library. Until the end of your next turn, you may play those cards.",
            effects: [
                {
                    op: "exileTopOfLibrary",
                    player: "controller",
                    count: { X: true },
                    bindAll: "$exiled1",
                },
                {
                    op: "grantCastFromExile",
                    card: { ref: "$exiled1" },
                    player: "controller",
                    window: "until-end-of-your-next-turn",
                    includesLand: true,
                },
            ],
        },
    },
    // CR 701.13a + CR 601.2 + CR 305.1 — the same exile-and-play pair inside a triggered ability.
    {
        rule: "effect clause",
        card: {
            oracleId: "09be0f69-9c7f-491f-964d-bfbbc2d4251f",
            name: "Abbot of Keral Keep",
            manaCost: "{1}{R}",
            typeLine: "Creature — Human Monk",
            oracleText:
                "Prowess (Whenever you cast a noncreature spell, this creature gets +1/+1 until end of turn.)\nWhen this creature enters, exile the top card of your library. Until end of turn, you may play that card.",
            power: "2",
            toughness: "1",
            layout: "normal",
        },
        expected: {
            name: "Abbot of Keral Keep",
            types: ["Creature"],
            subtypes: ["Human", "Monk"],
            manaCost: { X: 1, R: 1 },
            power: 2,
            toughness: 1,
            oracleText:
                "Prowess (Whenever you cast a noncreature spell, this creature gets +1/+1 until end of turn.)\nWhen this creature enters, exile the top card of your library. Until end of turn, you may play that card.",
            staticAbilities: ["prowess"],
            compiledTriggeredAbilities: [
                {
                    id: "abbot-of-keral-keep-trigger",
                    oracleText:
                        "When this creature enters, exile the top card of your library. Until end of turn, you may play that card.",
                    head: { kind: "entered", scope: "self" },
                    effects: [
                        {
                            op: "exileTopOfLibrary",
                            player: "controller",
                            count: 1,
                            bindAll: "$exiled1",
                        },
                        {
                            op: "grantCastFromExile",
                            card: { ref: "$exiled1" },
                            player: "controller",
                            window: "this-turn",
                            includesLand: true,
                        },
                    ],
                },
            ],
        },
    },
    // CR 701.13a + CR 601.2 + CR 305.1 — the same exile-and-play pair inside an activated ability.
    {
        rule: "effect clause",
        card: {
            oracleId: "17917b7a-2b2b-4a96-a21e-10cd91375660",
            name: "Dark-Dweller Oracle",
            manaCost: "{1}{R}",
            typeLine: "Creature — Goblin Shaman",
            oracleText:
                "{1}, Sacrifice a creature: Exile the top card of your library. You may play that card this turn. (You still pay its costs. You can play a land this way only if you have an available land play remaining.)",
            power: "2",
            toughness: "2",
            layout: "normal",
        },
        expected: {
            name: "Dark-Dweller Oracle",
            types: ["Creature"],
            subtypes: ["Goblin", "Shaman"],
            manaCost: { X: 1, R: 1 },
            power: 2,
            toughness: 2,
            oracleText:
                "{1}, Sacrifice a creature: Exile the top card of your library. You may play that card this turn. (You still pay its costs. You can play a land this way only if you have an available land play remaining.)",
            activatedAbilities: [
                {
                    id: "dark-dweller-oracle-ability",
                    oracleText:
                        "{1}, Sacrifice a creature: Exile the top card of your library. You may play that card this turn.",
                    cost: {
                        mana: { X: 1 },
                        sacrificeFilter: { types: ["Creature"] },
                    },
                    useStack: true,
                    effects: [
                        {
                            op: "exileTopOfLibrary",
                            player: "controller",
                            count: 1,
                            bindAll: "$exiled1",
                        },
                        {
                            op: "grantCastFromExile",
                            card: { ref: "$exiled1" },
                            player: "controller",
                            window: "this-turn",
                            includesLand: true,
                        },
                    ],
                },
            ],
        },
    },
    // CR 701.23a (search) + CR 406.1 (exile) + CR 701.24a (shuffle) — "Search your library for any number of land cards, exile them, then shuffle" (issue #5253): an open-count `choice` whose find `moveZone`s to exile. Exhibits a runtime-sized `choice` and a `moveZone` on an object the generator does not model.
    {
        rule: "effect clause",
        card: {
            oracleId: "34c66f52-dcbf-4d0a-bf7f-cb294bd93e9c",
            name: "Mana Severance",
            manaCost: "{1}{U}",
            typeLine: "Sorcery",
            oracleText:
                "Search your library for any number of land cards, exile them, then shuffle.",
            layout: "normal",
        },
        expected: {
            name: "Mana Severance",
            types: ["Sorcery"],
            manaCost: { X: 1, U: 1 },
            oracleText:
                "Search your library for any number of land cards, exile them, then shuffle.",
            effects: [
                {
                    op: "choice",
                    kind: "search-library",
                    player: "controller",
                    zone: "library",
                    filter: { type: "Land" },
                    count: { min: 0, max: 9007199254740991 },
                    prompt: "Search your library for any number of land cards.",
                    bind: "$found1",
                },
                {
                    op: "moveZone",
                    cards: { ref: "$found1" },
                    player: "controller",
                    from: "library",
                    to: "exile",
                },
                { op: "libraryLook", action: "shuffle", player: "controller" },
            ],
        },
    },
    // CR 701.23a (search) + CR 205.2a (nonland) + CR 406.1 (exile) — "Search your library for any number of nonland cards, exile them, then shuffle" (issue #5253): the same open-count exile search, on an excluded-type filter.
    {
        rule: "effect clause",
        card: {
            oracleId: "3cfb4977-5b6d-4220-9c54-70920b3087ed",
            name: "Selective Memory",
            manaCost: "{3}{U}",
            typeLine: "Sorcery",
            oracleText:
                "Search your library for any number of nonland cards, exile them, then shuffle.",
            layout: "normal",
        },
        expected: {
            name: "Selective Memory",
            types: ["Sorcery"],
            manaCost: { X: 3, U: 1 },
            oracleText:
                "Search your library for any number of nonland cards, exile them, then shuffle.",
            effects: [
                {
                    op: "choice",
                    kind: "search-library",
                    player: "controller",
                    zone: "library",
                    filter: { excludeType: "Land" },
                    count: { min: 0, max: 9007199254740991 },
                    prompt: "Search your library for any number of nonland cards.",
                    bind: "$found1",
                },
                {
                    op: "moveZone",
                    cards: { ref: "$found1" },
                    player: "controller",
                    from: "library",
                    to: "exile",
                },
                { op: "libraryLook", action: "shuffle", player: "controller" },
            ],
        },
    },
    // CR 701.23a (search) + CR 406.1 (exile) + CR 701.24a (shuffle) — "Search your library for three cards, exile them, then shuffle" (issue #5253): a printed-count `choice` (no quality, so compelled and clamped by the library, CR 609.3) whose find `moveZone`s to exile.
    {
        rule: "effect clause",
        card: {
            oracleId: "541f13aa-a1ed-453a-b719-82daef1be607",
            name: "Manipulate Fate",
            manaCost: "{1}{U}",
            typeLine: "Sorcery",
            oracleText:
                "Search your library for three cards, exile them, then shuffle.\nDraw a card.",
            layout: "normal",
        },
        expected: {
            name: "Manipulate Fate",
            types: ["Sorcery"],
            manaCost: { X: 1, U: 1 },
            oracleText:
                "Search your library for three cards, exile them, then shuffle.\nDraw a card.",
            effects: [
                {
                    op: "choice",
                    kind: "search-library",
                    player: "controller",
                    zone: "library",
                    count: 3,
                    prompt: "Search your library for three cards.",
                    bind: "$found1",
                },
                {
                    op: "moveZone",
                    cards: { ref: "$found1" },
                    player: "controller",
                    from: "library",
                    to: "exile",
                },
                { op: "libraryLook", action: "shuffle", player: "controller" },
                { op: "draw", player: "controller", count: 1 },
            ],
        },
    },
    // CR 701.23a (search) + CR 107.3 (X) + CR 401.4 (order) — "Search your library for X cards, then shuffle and put those cards on top in any order" (issue #5253): a `choice` counting the announced X whose find stacks on top after the shuffle, in pick order.
    {
        rule: "effect clause",
        card: {
            oracleId: "4badd4e0-e5d7-4516-b220-cea2b02c79aa",
            name: "Insidious Dreams",
            manaCost: "{3}{B}",
            typeLine: "Instant",
            oracleText:
                "As an additional cost to cast this spell, discard X cards.\nSearch your library for X cards, then shuffle and put those cards on top in any order.",
            layout: "normal",
        },
        expected: {
            name: "Insidious Dreams",
            types: ["Instant"],
            manaCost: { X: 3, B: 1 },
            oracleText:
                "As an additional cost to cast this spell, discard X cards.\nSearch your library for X cards, then shuffle and put those cards on top in any order.",
            effects: [
                {
                    op: "choice",
                    kind: "search-library",
                    player: "controller",
                    zone: "library",
                    count: { X: true },
                    prompt: "Search your library for X cards.",
                    bind: "$found1",
                },
                { op: "libraryLook", action: "shuffle", player: "controller" },
                {
                    op: "moveZone",
                    cards: { ref: "$found1" },
                    player: "controller",
                    from: "library",
                    to: "library-top",
                },
            ],
            additionalCosts: { discard: { count: "X" } },
        },
    },
    // CR 707.10 + CR 118.12 + CR 701.21a (issue #5604) — Chain of Vapor: the bounced permanent's controller (a `$that1.controller` snapshot read after the permanent left the battlefield) may sacrifice a land to gate a copy of this spell, the runtime binding the canned smoke scenario cannot build.
    {
        rule: "effect clause",
        card: {
            oracleId: "2167ac25-d042-4b48-b770-8b94acc1a965",
            name: "Chain of Vapor",
            manaCost: "{U}",
            typeLine: "Instant",
            oracleText:
                "Return target nonland permanent to its owner's hand. Then that permanent's controller may sacrifice a land of their choice. If the player does, they may copy this spell and may choose a new target for that copy.",
            layout: "normal",
        },
        expected: {
            name: "Chain of Vapor",
            types: ["Instant"],
            manaCost: { U: 1 },
            oracleText:
                "Return target nonland permanent to its owner's hand. Then that permanent's controller may sacrifice a land of their choice. If the player does, they may copy this spell and may choose a new target for that copy.",
            targetRequirement: {
                count: 1,
                excludeTypes: ["Land"],
                type: [
                    "Artifact",
                    "Battle",
                    "Creature",
                    "Enchantment",
                    "Land",
                    "Planeswalker",
                ],
            },
            effects: [
                {
                    op: "moveZone",
                    target: { target: 0 },
                    to: "hand",
                    bind: "$that1",
                },
                {
                    op: "mayPay",
                    player: { ref: "$that1.controller" },
                    cost: {
                        permanent: {
                            action: "sacrifice",
                            count: 1,
                            filter: { types: "Land" },
                        },
                    },
                    prompt: "That permanent's controller may sacrifice a land of their choice?",
                    bind: "$paid2",
                },
                {
                    op: "if",
                    predicate: { binding: "$paid2" },
                    then: [
                        {
                            op: "mayPay",
                            player: { ref: "$that1.controller" },
                            prompt: "They may copy this spell and may choose a new target for that copy?",
                            bind: "$copy3",
                        },
                        {
                            op: "if",
                            predicate: { binding: "$copy3" },
                            then: [
                                {
                                    op: "copyResolvingSpell",
                                    player: { ref: "$that1.controller" },
                                },
                            ],
                        },
                    ],
                },
            ],
        },
    },
    // CR 601.2 + CR 400.7 — "Choose target artifact card in your graveyard. You
    // may cast that card this turn.": exhibits `grantCastFromGraveyard` over an
    // announced graveyard target, which the canned smoke scenario cannot seed.
    {
        rule: "effect clause",
        card: {
            oracleId: "0dc78b1e-581e-4f28-bf35-e2082553d6a9",
            name: "Silas Renn, Seeker Adept",
            manaCost: "{1}{U}{B}",
            typeLine: "Legendary Artifact Creature — Human",
            oracleText:
                "Deathtouch\nWhenever Silas Renn deals combat damage to a player, choose target artifact card in your graveyard. You may cast that card this turn.\nPartner (You can have two commanders if both have partner.)",
            power: "2",
            toughness: "2",
            layout: "normal",
        },
        expected: {
            name: "Silas Renn, Seeker Adept",
            types: ["Artifact", "Creature"],
            supertypes: ["Legendary"],
            subtypes: ["Human"],
            manaCost: {
                X: 1,
                U: 1,
                B: 1,
            },
            power: 2,
            toughness: 2,
            oracleText:
                "Deathtouch\nWhenever Silas Renn deals combat damage to a player, choose target artifact card in your graveyard. You may cast that card this turn.\nPartner (You can have two commanders if both have partner.)",
            staticAbilities: ["deathtouch", "partner"],
            compiledTriggeredAbilities: [
                {
                    id: "silas-renn-seeker-adept-trigger",
                    oracleText:
                        "Whenever Silas Renn deals combat damage to a player, choose target artifact card in your graveyard. You may cast that card this turn.",
                    head: {
                        kind: "combat-damage-to-player",
                    },
                    targetRequirement: {
                        type: "Artifact",
                        count: 1,
                        zone: "graveyard",
                        controller: "you",
                    },
                    effects: [
                        {
                            op: "grantCastFromGraveyard",
                            card: {
                                target: 0,
                            },
                            player: "controller",
                            window: "this-turn",
                        },
                    ],
                },
            ],
        },
    },
    // CR 707.2 + CR 611.2a — "{2}: This artifact becomes a copy of target
    // artifact, creature, enchantment, or land until end of turn.": exhibits
    // `becomeCopy` acting on `$source`, which the canned smoke scenario cannot
    // seed (the permanent it copies is announced at activation).
    {
        rule: "effect clause",
        card: {
            oracleId: "6a84eda1-7e72-4b5a-849f-b6e177565aeb",
            name: "Mirage Mirror",
            manaCost: "{3}",
            typeLine: "Artifact",
            oracleText:
                "{2}: This artifact becomes a copy of target artifact, creature, enchantment, or land until end of turn.",
            layout: "normal",
        },
        expected: {
            name: "Mirage Mirror",
            types: ["Artifact"],
            manaCost: { X: 3 },
            oracleText:
                "{2}: This artifact becomes a copy of target artifact, creature, enchantment, or land until end of turn.",
            activatedAbilities: [
                {
                    id: "mirage-mirror-ability",
                    oracleText:
                        "{2}: This artifact becomes a copy of target artifact, creature, enchantment, or land until end of turn.",
                    cost: { mana: { X: 2 } },
                    useStack: true,
                    effects: [
                        {
                            op: "becomeCopy",
                            target: { ref: "$source" },
                            source: { target: 0 },
                            duration: { phase: "end-of-turn" },
                        },
                    ],
                    targetRequirement: {
                        type: ["Artifact", "Creature", "Enchantment", "Land"],
                        count: 1,
                    },
                },
            ],
        },
    },
    // CR 702.96a — "Overload {2}{W}{W}": the cost rides `overload`, and the body's target slot becomes the `forEach { set: "targets" }` sweep the overloaded cast iterates. Exhibits that sweep, which the smoke scenario cannot build (issue #3274).
    {
        rule: "overload",
        card: {
            oracleId: "b01d61cc-9844-4191-86a0-f2db6d42d6e5",
            name: "Damn",
            manaCost: "{B}{B}",
            typeLine: "Sorcery",
            oracleText:
                'Destroy target creature. A creature destroyed this way can\'t be regenerated.\nOverload {2}{W}{W} (You may cast this spell for its overload cost. If you do, change "target" in its text to "each.")',
            layout: "normal",
        },
        expected: {
            name: "Damn",
            types: ["Sorcery"],
            manaCost: { B: 2 },
            oracleText:
                'Destroy target creature. A creature destroyed this way can\'t be regenerated.\nOverload {2}{W}{W} (You may cast this spell for its overload cost. If you do, change "target" in its text to "each.")',
            overload: {
                id: "overload",
                description: "Overload {2}{W}{W}",
                mana: { X: 2, W: 2 },
            },
            targetRequirement: { type: "Creature", count: 1 },
            effects: [
                {
                    op: "forEach",
                    select: { set: "targets" },
                    effects: [
                        {
                            op: "destroy",
                            target: { ref: "$each" },
                            cantBeRegenerated: true,
                        },
                    ],
                },
            ],
        },
    },
    // CR 702.96a — "Overload {4}{R}": a plain `destroy` of the overload sweep's member. The announced set is not on a seeded board, so `$each` is the form this fixture evidences.
    {
        rule: "overload",
        card: {
            oracleId: "3567c3c8-b3c7-45b7-935b-b1fdbc973720",
            name: "Vandalblast",
            manaCost: "{R}",
            typeLine: "Sorcery",
            oracleText:
                'Destroy target artifact you don\'t control.\nOverload {4}{R} (You may cast this spell for its overload cost. If you do, change "target" in its text to "each.")',
            layout: "normal",
        },
        expected: {
            name: "Vandalblast",
            types: ["Sorcery"],
            manaCost: { R: 1 },
            oracleText:
                'Destroy target artifact you don\'t control.\nOverload {4}{R} (You may cast this spell for its overload cost. If you do, change "target" in its text to "each.")',
            overload: {
                id: "overload",
                description: "Overload {4}{R}",
                mana: { X: 4, R: 1 },
            },
            targetRequirement: {
                type: "Artifact",
                count: 1,
                controller: "opponent",
            },
            effects: [
                {
                    op: "forEach",
                    select: { set: "targets" },
                    effects: [
                        {
                            op: "destroy",
                            target: { ref: "$each" },
                        },
                    ],
                },
            ],
        },
    },
    // CR 603.5 + CR 608.2c + CR 205.3 — "mill four cards, then you may return a non-Avatar creature card or a planeswalker card from your graveyard to your hand": the chain's optional tail, a graveyard pick over the filter's `any` of two card nouns, "non-Avatar" on the creature half only (issue #7721). Exhibits the `choice` of that filter and the `moveZone` of its pick, which the smoke scenario cannot stage.
    {
        rule: "effect clause",
        card: {
            oracleId: "652e87af-7cf0-407f-9fb7-1a630fb8dd47",
            name: "Overlord of the Balemurk",
            manaCost: "{3}{B}{B}",
            typeLine: "Enchantment Creature — Avatar Horror",
            oracleText:
                "Impending 5—{1}{B} (If you cast this spell for its impending cost, it enters with five time counters and isn't a creature until the last is removed. At the beginning of your end step, remove a time counter from it.)\nWhenever this permanent enters or attacks, mill four cards, then you may return a non-Avatar creature card or a planeswalker card from your graveyard to your hand.",
            power: "5",
            toughness: "5",
            layout: "normal",
        },
        expected: {
            name: "Overlord of the Balemurk",
            oracleText:
                "Impending 5—{1}{B} (If you cast this spell for its impending cost, it enters with five time counters and isn't a creature until the last is removed. At the beginning of your end step, remove a time counter from it.)\nWhenever this permanent enters or attacks, mill four cards, then you may return a non-Avatar creature card or a planeswalker card from your graveyard to your hand.",
            manaCost: { B: 2, X: 3 },
            types: ["Enchantment", "Creature"],
            subtypes: ["Avatar", "Horror"],
            power: 5,
            toughness: 5,
            staticAbilities: ["impending 5"],
            impending: {
                id: "impending",
                description: "Impending 5—{1}{B}",
                mana: { B: 1, X: 1 },
            },
            compiledTriggeredAbilities: [
                {
                    id: "overlord-of-the-balemurk-trigger",
                    oracleText:
                        "Whenever this permanent enters or attacks, mill four cards, then you may return a non-Avatar creature card or a planeswalker card from your graveyard to your hand.",
                    head: { kind: "enters-or-attacks" },
                    effects: [
                        { op: "mill", player: "controller", count: 4 },
                        {
                            op: "choice",
                            kind: "choose-graveyard-card",
                            player: "controller",
                            zone: "graveyard",
                            filter: {
                                any: [
                                    {
                                        type: "Creature",
                                        excludeSubtype: "Avatar",
                                    },
                                    { type: "Planeswalker" },
                                ],
                            },
                            count: { min: 0, max: 1 },
                            prompt: "You may return a non-Avatar creature card or a planeswalker card from your graveyard to your hand.",
                            bind: "$picked",
                        },
                        {
                            op: "moveZone",
                            cards: { ref: "$picked" },
                            player: "controller",
                            from: "graveyard",
                            to: "hand",
                        },
                    ],
                },
            ],
        },
    },
    // CR 701.38 (issue #2071) — "Starting with you, each player votes for <a
    // permanent>" (the `vote` frame) and "Exile each permanent with the most
    // votes or tied for most votes" (the `moveZone` frame's vote-winners
    // object), folded into ONE chain by sentence assembly: the second
    // sentence's object is the first's outcome binding. The exile iterates a
    // runtime-chosen set no canned scenario stages, and it is not a target —
    // which is what puts hexproof and protection in reach.
    {
        rule: "verb frame",
        card: {
            oracleId: "acf4d685-a718-42f7-9a7a-dee069ae8db2",
            name: "Council's Judgment",
            manaCost: "{1}{W}{W}",
            typeLine: "Sorcery",
            oracleText:
                "Will of the council — Starting with you, each player votes for a nonland permanent you don't control. Exile each permanent with the most votes or tied for most votes.",
            layout: "normal",
        },
        expected: {
            name: "Council's Judgment",
            types: ["Sorcery"],
            manaCost: { X: 1, W: 2 },
            oracleText:
                "Will of the council — Starting with you, each player votes for a nonland permanent you don't control. Exile each permanent with the most votes or tied for most votes.",
            effects: [
                {
                    op: "vote",
                    candidates: {
                        set: "permanents",
                        zone: "battlefield",
                        controller: "opponent",
                        filter: { excludeType: "Land" },
                    },
                    prompt: "Vote for a nonland permanent you don't control.",
                    bind: "$winners1",
                },
                {
                    op: "forEach",
                    select: { set: "bound", ref: "$winners1" },
                    effects: [{ op: "exile", target: { ref: "$each" } }],
                },
            ],
        },
    },
    // CR 701.21a + CR 608.2b + CR 400.7 (issue #7206) — "Choose target artifact
    // a player controls and target artifact card in that player's graveyard. If
    // both targets are still legal as this ability resolves, that player
    // simultaneously sacrifices the artifact and returns the artifact card to
    // the battlefield.": exhibits `sacrificeAndReturn` over a battlefield
    // target paired with a graveyard-card target, which the canned smoke
    // scenario cannot seed.
    {
        rule: "effect clause",
        card: {
            oracleId: "9fc28e1f-f4ea-4bf8-9442-a36dba3b3b29",
            name: "Goblin Welder",
            manaCost: "{R}",
            typeLine: "Creature — Goblin Artificer",
            oracleText:
                "{T}: Choose target artifact a player controls and target artifact card in that player's graveyard. If both targets are still legal as this ability resolves, that player simultaneously sacrifices the artifact and returns the artifact card to the battlefield.",
            power: "1",
            toughness: "1",
            layout: "normal",
        },
        expected: {
            name: "Goblin Welder",
            types: ["Creature"],
            subtypes: ["Goblin", "Artificer"],
            manaCost: {
                R: 1,
            },
            power: 1,
            toughness: 1,
            oracleText:
                "{T}: Choose target artifact a player controls and target artifact card in that player's graveyard. If both targets are still legal as this ability resolves, that player simultaneously sacrifices the artifact and returns the artifact card to the battlefield.",
            activatedAbilities: [
                {
                    id: "goblin-welder-ability",
                    oracleText:
                        "{T}: Choose target artifact a player controls and target artifact card in that player's graveyard. If both targets are still legal as this ability resolves, that player simultaneously sacrifices the artifact and returns the artifact card to the battlefield.",
                    cost: {
                        tap: true,
                    },
                    useStack: true,
                    effects: [
                        {
                            op: "sacrificeAndReturn",
                            sacrificed: {
                                target: 0,
                            },
                            returned: {
                                target: 1,
                            },
                        },
                    ],
                    targetRequirement: {
                        type: "Artifact",
                        count: 1,
                    },
                    additionalTargetRequirements: [
                        {
                            type: "Artifact",
                            count: 1,
                            zone: "graveyard",
                            controller: "any",
                            zoneOwnerOfPriorPermanentController: true,
                        },
                    ],
                },
            ],
        },
    },
    // CR 701.27a / 712.8e — "Transform this creature.": the `transform` Op
    // on `$source`, which the canned smoke scenario cannot stage (its
    // source has no back face to turn up). The card is a TRANSFORM layout
    // whose back face's colours (green-red, its colour indicator, CR 202.2e)
    // differ from the front face's, as Scryfall's `card_faces` reports them.
    {
        rule: "transform-self",
        card: {
            oracleId: "b06067e7-330e-47de-be59-c2874eedba1d",
            name: "Bonded Herdbeast // Plated Kilnbeast",
            manaCost: "",
            typeLine: "Creature — Beast // Creature — Phyrexian Beast",
            oracleText: "",
            layout: "transform",
            faces: [
                {
                    name: "Bonded Herdbeast",
                    manaCost: "{4}{G}",
                    typeLine: "Creature — Beast",
                    oracleText:
                        "{4}{R/P}: Transform this creature. Activate only as a sorcery. ({R/P} can be paid with either {R} or 2 life.)",
                    power: "4",
                    toughness: "5",
                },
                {
                    name: "Plated Kilnbeast",
                    manaCost: "",
                    typeLine: "Creature — Phyrexian Beast",
                    oracleText:
                        "Menace (This creature can't be blocked except by two or more creatures.)",
                    power: "7",
                    toughness: "5",
                    colors: ["G", "R"],
                },
            ],
        },
        expected: {
            name: "Bonded Herdbeast",
            types: ["Creature"],
            subtypes: ["Beast"],
            manaCost: { X: 4, G: 1 },
            power: 4,
            toughness: 5,
            oracleText:
                "{4}{R/P}: Transform this creature. Activate only as a sorcery. ({R/P} can be paid with either {R} or 2 life.)",
            activatedAbilities: [
                {
                    id: "bonded-herdbeast-ability",
                    oracleText:
                        "{4}{R/P}: Transform this creature. Activate only as a sorcery.",
                    cost: { mana: { X: 4, phyrexian: { R: 1 } } },
                    useStack: true,
                    effects: [{ op: "transform", target: { ref: "$source" } }],
                    sorcerySpeedOnly: true,
                },
            ],
            backFace: {
                name: "Plated Kilnbeast",
                types: ["Creature"],
                subtypes: ["Phyrexian", "Beast"],
                power: 7,
                toughness: 5,
                colors: ["G", "R"],
                staticAbilities: ["menace"],
                oracleText:
                    "Menace (This creature can't be blocked except by two or more creatures.)",
            },
        },
    },
    // CR 701.27e + CR 608.2c — "When this creature transforms into {self}", on the
    // back face it names, over an optional pick from the revealed hand. Exhibits
    // the ranged `choice` and the `if` that reads its binding, neither of which
    // the canned smoke scenario models.
    {
        rule: "trigger head",
        card: {
            oracleId: "a3a56b02-7290-4352-a862-f2de608f2a86",
            name: "Concealing Curtains // Revealing Eye",
            manaCost: "",
            typeLine: "Creature — Wall // Creature — Eye Horror",
            oracleText: "",
            layout: "transform",
            faces: [
                {
                    name: "Concealing Curtains",
                    manaCost: "{B}",
                    typeLine: "Creature — Wall",
                    oracleText:
                        "Defender\n{2}{B}: Transform this creature. Activate only as a sorcery.",
                    power: "0",
                    toughness: "4",
                },
                {
                    name: "Revealing Eye",
                    manaCost: "",
                    typeLine: "Creature — Eye Horror",
                    oracleText:
                        "Menace\nWhen this creature transforms into Revealing Eye, target opponent reveals their hand. You may choose a nonland card from it. If you do, that player discards that card, then draws a card.",
                    power: "3",
                    toughness: "4",
                    colors: ["B"],
                },
            ],
        },
        expected: {
            name: "Concealing Curtains",
            types: ["Creature"],
            subtypes: ["Wall"],
            manaCost: { B: 1 },
            power: 0,
            toughness: 4,
            oracleText:
                "Defender\n{2}{B}: Transform this creature. Activate only as a sorcery.",
            staticAbilities: ["defender"],
            activatedAbilities: [
                {
                    id: "concealing-curtains-ability",
                    oracleText:
                        "{2}{B}: Transform this creature. Activate only as a sorcery.",
                    cost: { mana: { X: 2, B: 1 } },
                    useStack: true,
                    effects: [{ op: "transform", target: { ref: "$source" } }],
                    sorcerySpeedOnly: true,
                },
            ],
            backFace: {
                name: "Revealing Eye",
                types: ["Creature"],
                subtypes: ["Eye", "Horror"],
                power: 3,
                toughness: 4,
                colors: ["B"],
                staticAbilities: ["menace"],
                compiledTriggeredAbilities: [
                    {
                        id: "revealing-eye-trigger",
                        oracleText:
                            "When this creature transforms into Revealing Eye, target opponent reveals their hand. You may choose a nonland card from it. If you do, that player discards that card, then draws a card.",
                        head: { kind: "transforms" },
                        targetRequirement: {
                            type: "player",
                            count: 1,
                            controller: "opponent",
                        },
                        effects: [
                            {
                                op: "reveal",
                                player: { target: 0 },
                                zone: "hand",
                            },
                            {
                                op: "choice",
                                kind: "choose-hand-card",
                                player: "controller",
                                zoneOwnerId: { target: 0 },
                                zone: "hand",
                                filter: { excludeType: "Land" },
                                count: { min: 0, max: 1 },
                                prompt: "You may choose a nonland card from that player's hand.",
                                bind: "$picked1",
                            },
                            {
                                op: "if",
                                predicate: {
                                    picksNonEmpty: { ref: "$picked1" },
                                },
                                then: [
                                    {
                                        op: "discard",
                                        player: { target: 0 },
                                        cards: { ref: "$picked1" },
                                    },
                                    {
                                        op: "draw",
                                        player: { target: 0 },
                                        count: 1,
                                    },
                                ],
                            },
                        ],
                    },
                ],
                oracleText:
                    "Menace\nWhen this creature transforms into Revealing Eye, target opponent reveals their hand. You may choose a nonland card from it. If you do, that player discards that card, then draws a card.",
            },
        },
    },
    // CR 712.14a + CR 603.7a — "exile it at end of combat, then return it to the
    // battlefield transformed under your control": a delayed trigger whose body
    // is `exileAndReturnTransformed` on the captured source. The canned smoke
    // scenario stages neither a runtime binding nor a back face to enter with.
    {
        rule: "exile-return-transformed",
        card: {
            oracleId: "88b18901-50cd-461c-b1bc-be900210be8e",
            name: "Conqueror's Galleon // Conqueror's Foothold",
            manaCost: "",
            typeLine: "Artifact — Vehicle // Land",
            oracleText: "",
            layout: "transform",
            faces: [
                {
                    name: "Conqueror's Galleon",
                    manaCost: "{4}",
                    typeLine: "Artifact — Vehicle",
                    oracleText:
                        "When this Vehicle attacks, exile it at end of combat, then return it to the battlefield transformed under your control.\nCrew 4 (Tap any number of creatures you control with total power 4 or more: This Vehicle becomes an artifact creature until end of turn.)",
                    power: "2",
                    toughness: "10",
                    colors: [],
                },
                {
                    name: "Conqueror's Foothold",
                    manaCost: "",
                    typeLine: "Land",
                    oracleText:
                        "(Transforms from Conqueror's Galleon.)\n{T}: Add {C}.\n{2}, {T}: Draw a card, then discard a card.\n{4}, {T}: Draw a card.\n{6}, {T}: Return target card from your graveyard to your hand.",
                    colors: [],
                },
            ],
        },
        expected: {
            name: "Conqueror's Galleon",
            types: ["Artifact"],
            subtypes: ["Vehicle"],
            manaCost: { X: 4 },
            oracleText:
                "When this Vehicle attacks, exile it at end of combat, then return it to the battlefield transformed under your control.\nCrew 4 (Tap any number of creatures you control with total power 4 or more: This Vehicle becomes an artifact creature until end of turn.)",
            staticAbilities: ["crew 4"],
            activatedAbilities: [
                {
                    id: "conquerors-galleon-crew",
                    oracleText:
                        "Crew 4 (Tap any number of creatures you control with total power 4 or more: This Vehicle becomes an artifact creature until end of turn.)",
                    cost: {
                        tapOtherFilter: {
                            filter: {
                                types: "Creature",
                                controllerRelation: "you",
                            },
                            totalPower: 4,
                        },
                    },
                    useStack: true,
                    animatesSelf: true,
                    effects: [
                        {
                            op: "animate",
                            target: { ref: "$source" },
                            power: 2,
                            toughness: 10,
                            duration: { phase: "end-of-turn" },
                        },
                    ],
                },
            ],
            compiledTriggeredAbilities: [
                {
                    id: "conqueror-s-galleon-trigger",
                    oracleText:
                        "When this Vehicle attacks, exile it at end of combat, then return it to the battlefield transformed under your control.",
                    head: { kind: "attacks" },
                    effects: [
                        {
                            op: "delayedTrigger",
                            timing: "next-end-of-combat",
                            oracleText:
                                "Exile it at end of combat, then return it to the battlefield transformed under your control.",
                            capture: { $self: { ref: "$source" } },
                            effects: [
                                {
                                    op: "exileAndReturnTransformed",
                                    target: { ref: "$self" },
                                    controller: "controller",
                                },
                            ],
                        },
                    ],
                },
            ],
            power: 2,
            toughness: 10,
            backFace: {
                name: "Conqueror's Foothold",
                types: ["Land"],
                activatedAbilities: [
                    {
                        id: "conqueror-s-foothold-mana",
                        oracleText: "{T}: Add {C}.",
                        cost: { tap: true },
                        useStack: false,
                        manaProduced: { C: 1 },
                    },
                    {
                        id: "conqueror-s-foothold-ability-2",
                        oracleText:
                            "{2}, {T}: Draw a card, then discard a card.",
                        cost: { mana: { X: 2 }, tap: true },
                        useStack: true,
                        effects: [
                            { op: "draw", player: "controller", count: 1 },
                            {
                                op: "choice",
                                kind: "choose-hand-card",
                                player: "controller",
                                zone: "hand",
                                count: 1,
                                prompt: "Discard a card.",
                                bind: "$discard1",
                            },
                            {
                                op: "discard",
                                player: "controller",
                                cards: { ref: "$discard1" },
                            },
                        ],
                    },
                    {
                        id: "conqueror-s-foothold-ability-3",
                        oracleText: "{4}, {T}: Draw a card.",
                        cost: { mana: { X: 4 }, tap: true },
                        useStack: true,
                        effects: [
                            { op: "draw", player: "controller", count: 1 },
                        ],
                    },
                    {
                        id: "conqueror-s-foothold-ability-4",
                        oracleText:
                            "{6}, {T}: Return target card from your graveyard to your hand.",
                        cost: { mana: { X: 6 }, tap: true },
                        useStack: true,
                        effects: [
                            {
                                op: "moveZone",
                                target: { target: 0 },
                                to: "hand",
                            },
                        ],
                        targetRequirement: {
                            type: "card",
                            count: 1,
                            zone: "graveyard",
                            controller: "you",
                        },
                    },
                ],
                oracleText:
                    "(Transforms from Conqueror's Galleon.)\n{T}: Add {C}.\n{2}, {T}: Draw a card, then discard a card.\n{4}, {T}: Draw a card.\n{6}, {T}: Return target card from your graveyard to your hand.",
            },
        },
    },
    // CR 406.3 + CR 608.2g + CR 118.9 — "exile cards … until you exile a nonland
    // card. You may cast that card without paying its mana cost": the walk's
    // `bind` names the offered card. Exhibits `revealUntilMatch` on the
    // controller's library and `castDuringResolution`, both a live library
    // and Cast/Decline the canned smoke scenario cannot provision (issue #7354).
    {
        rule: "effect clause",
        card: {
            oracleId: "1448eadb-e8b1-4e8f-9697-3bb919085dab",
            name: "Wanda's Vision",
            manaCost: "{3}{R}{R}",
            typeLine: "Enchantment",
            oracleText:
                "Whenever you cast your second spell each turn, exile cards from the top of your library until you exile a nonland card. You may cast that card without paying its mana cost.",
            layout: "normal",
        },
        expected: {
            name: "Wanda's Vision",
            types: ["Enchantment"],
            manaCost: { X: 3, R: 2 },
            oracleText:
                "Whenever you cast your second spell each turn, exile cards from the top of your library until you exile a nonland card. You may cast that card without paying its mana cost.",
            compiledTriggeredAbilities: [
                {
                    id: "wanda-s-vision-trigger",
                    oracleText:
                        "Whenever you cast your second spell each turn, exile cards from the top of your library until you exile a nonland card. You may cast that card without paying its mana cost.",
                    head: {
                        kind: "spell-cast",
                        scope: "you",
                        nthSpellThisTurn: 2,
                    },
                    effects: [
                        {
                            op: "revealUntilMatch",
                            player: "controller",
                            filter: { excludeType: "Land" },
                            match: "exile",
                            rest: "exile",
                            bind: "$hit1",
                        },
                        {
                            op: "castDuringResolution",
                            player: "controller",
                            card: { ref: "$hit1" },
                            source: "exile",
                            free: true,
                        },
                    ],
                },
            ],
        },
    },
    // CR 205.1b + CR 400.7j — "put target creature card from a graveyard onto
    // the battlefield. It's a <Subtype> …": `addSubtype` on the bound permanent
    // the announced card became, a ref the canned smoke scenario cannot stage.
    {
        rule: "verb frame",
        card: {
            name: "Portal to Phyrexia",
            manaCost: "{9}",
            typeLine: "Artifact",
            oracleText:
                "When this artifact enters, each opponent sacrifices three creatures of their choice.\nAt the beginning of your upkeep, put target creature card from a graveyard onto the battlefield under your control. It's a Phyrexian in addition to its other types.",
            oracleId: "301d1d8e-d3fc-4010-8b29-4724fa0b31cd",
            layout: "normal",
        },
        expected: {
            name: "Portal to Phyrexia",
            types: ["Artifact"],
            manaCost: { X: 9 },
            oracleText:
                "When this artifact enters, each opponent sacrifices three creatures of their choice.\nAt the beginning of your upkeep, put target creature card from a graveyard onto the battlefield under your control. It's a Phyrexian in addition to its other types.",
            compiledTriggeredAbilities: [
                {
                    id: "portal-to-phyrexia-trigger",
                    oracleText:
                        "When this artifact enters, each opponent sacrifices three creatures of their choice.",
                    head: { kind: "entered", scope: "self" },
                    effects: [
                        {
                            op: "choice",
                            kind: "sacrifice-permanents",
                            player: "opponent",
                            zone: "battlefield",
                            filter: { type: "Creature" },
                            count: 3,
                            prompt: "Sacrifice three creatures.",
                            bind: "$sacrifice1",
                        },
                        { op: "sacrifice", permanents: { ref: "$sacrifice1" } },
                    ],
                },
                {
                    id: "portal-to-phyrexia-trigger-2",
                    oracleText:
                        "At the beginning of your upkeep, put target creature card from a graveyard onto the battlefield under your control. It's a Phyrexian in addition to its other types.",
                    head: { kind: "phase", phase: "UPKEEP", scope: "your" },
                    targetRequirement: {
                        type: "Creature",
                        count: 1,
                        zone: "graveyard",
                        controller: "any",
                    },
                    effects: [
                        {
                            op: "moveZone",
                            target: { target: 0 },
                            to: "battlefield",
                            controller: "controller",
                            bind: "$that1",
                        },
                        {
                            op: "addSubtype",
                            target: { ref: "$that1" },
                            subtype: "Phyrexian",
                        },
                    ],
                },
            ],
        },
    },
    // CR 702.33f + CR 603.4 — the per-kicker gate behind "when you cast this spell": the bounce arm reads a kicker id through a body the smoke generator cannot size, so this row clears that form.
    {
        rule: "kicked trigger condition",
        card: {
            name: "Wastescape Battlemage",
            manaCost: "{1}{C}",
            typeLine: "Creature — Eldrazi Wizard",
            oracleText:
                "Kicker {G} and/or {1}{U}\nWhen you cast this spell, if it was kicked with its {G} kicker, exile target artifact or enchantment an opponent controls.\nWhen you cast this spell, if it was kicked with its {1}{U} kicker, return target creature an opponent controls to its owner's hand.",
            power: "2",
            toughness: "2",
            oracleId: "3cc6475d-aae9-4592-a26b-0fbb4269759d",
            layout: "normal",
        },
        expected: {
            name: "Wastescape Battlemage",
            types: ["Creature"],
            subtypes: ["Eldrazi", "Wizard"],
            manaCost: { X: 1, C: 1 },
            power: 2,
            toughness: 2,
            oracleText:
                "Kicker {G} and/or {1}{U}\nWhen you cast this spell, if it was kicked with its {G} kicker, exile target artifact or enchantment an opponent controls.\nWhen you cast this spell, if it was kicked with its {1}{U} kicker, return target creature an opponent controls to its owner's hand.",
            compiledTriggeredAbilities: [
                {
                    id: "wastescape-battlemage-trigger",
                    oracleText:
                        "When you cast this spell, if it was kicked with its {G} kicker, exile target artifact or enchantment an opponent controls.",
                    head: { kind: "spell-cast", scope: "self" },
                    condition: { kind: "kicker-paid", kickerId: "kicker-g" },
                    targetRequirement: {
                        type: ["Artifact", "Enchantment"],
                        count: 1,
                        controller: "opponent",
                    },
                    effects: [
                        {
                            op: "if",
                            predicate: {
                                left: { additionalCostPaid: "kicker-g" },
                                op: "ge",
                                right: 1,
                            },
                            then: [{ op: "exile", target: { target: 0 } }],
                        },
                    ],
                },
                {
                    id: "wastescape-battlemage-trigger-2",
                    oracleText:
                        "When you cast this spell, if it was kicked with its {1}{U} kicker, return target creature an opponent controls to its owner's hand.",
                    head: { kind: "spell-cast", scope: "self" },
                    condition: { kind: "kicker-paid", kickerId: "kicker-u" },
                    targetRequirement: {
                        type: "Creature",
                        count: 1,
                        controller: "opponent",
                    },
                    effects: [
                        {
                            op: "if",
                            predicate: {
                                left: { additionalCostPaid: "kicker-u" },
                                op: "ge",
                                right: 1,
                            },
                            then: [
                                {
                                    op: "moveZone",
                                    target: { target: 0 },
                                    to: "hand",
                                },
                            ],
                        },
                    ],
                },
            ],
            kickers: [
                {
                    id: "kicker-g",
                    description: "Kicker {G}",
                    mana: { G: 1 },
                },
                {
                    id: "kicker-u",
                    description: "Kicker {1}{U}",
                    mana: { X: 1, U: 1 },
                },
            ],
        },
    },
    // CR 714.2b + CR 712.14a — a Saga's final chapter returning it transformed: `exileAndReturnTransformed` on
    // `$source`, which the canned smoke scenario does not stage for a chapter.
    {
        rule: "chapter",
        card: {
            name: "Era of Enlightenment // Hand of Enlightenment",
            manaCost: "",
            typeLine: "Enchantment — Saga // Enchantment Creature — Human Monk",
            oracleText: "",
            oracleId: "a6d646e8-0d84-489b-a46a-3bd5b1141864",
            layout: "transform",
            faces: [
                {
                    name: "Era of Enlightenment",
                    manaCost: "{1}{W}",
                    typeLine: "Enchantment — Saga",
                    oracleText:
                        "(As this Saga enters and after your draw step, add a lore counter.)\nI — Scry 2.\nII — You gain 2 life.\nIII — Exile this Saga, then return it to the battlefield transformed under your control.",
                    colors: ["W"],
                },
                {
                    name: "Hand of Enlightenment",
                    manaCost: "",
                    typeLine: "Enchantment Creature — Human Monk",
                    oracleText: "First strike",
                    power: "2",
                    toughness: "2",
                    colors: ["W"],
                },
            ],
        },
        expected: {
            name: "Era of Enlightenment",
            types: ["Enchantment"],
            subtypes: ["Saga"],
            manaCost: {
                X: 1,
                W: 1,
            },
            oracleText:
                "(As this Saga enters and after your draw step, add a lore counter.)\nI — Scry 2.\nII — You gain 2 life.\nIII — Exile this Saga, then return it to the battlefield transformed under your control.",
            chapterAbilities: [
                {
                    chapters: [1],
                    oracleText: "I — Scry 2.",
                    effects: [
                        {
                            op: "scryReorder",
                            player: "controller",
                            count: 2,
                            destination: "library-bottom",
                        },
                    ],
                },
                {
                    chapters: [2],
                    oracleText: "II — You gain 2 life.",
                    effects: [
                        {
                            op: "gainLife",
                            player: "controller",
                            amount: 2,
                        },
                    ],
                },
                {
                    chapters: [3],
                    oracleText:
                        "III — Exile this Saga, then return it to the battlefield transformed under your control.",
                    effects: [
                        {
                            op: "exileAndReturnTransformed",
                            target: {
                                ref: "$source",
                            },
                            controller: "controller",
                        },
                    ],
                },
            ],
            backFace: {
                name: "Hand of Enlightenment",
                types: ["Enchantment", "Creature"],
                subtypes: ["Human", "Monk"],
                power: 2,
                toughness: 2,
                colors: ["W"],
                staticAbilities: ["first strike"],
                oracleText: "First strike",
            },
        },
    },
    // CR 714.2b + CR 701.23a — a chapter searching for a basic land of one type; the
    // canned generator does not size the search's runtime count.
    {
        rule: "chapter",
        card: {
            name: "The Birth of Meletis",
            manaCost: "{1}{W}",
            typeLine: "Enchantment — Saga",
            oracleText:
                "(As this Saga enters and after your draw step, add a lore counter. Sacrifice after III.)\nI — Search your library for a basic Plains card, reveal it, put it into your hand, then shuffle.\nII — Create a 0/4 colorless Wall artifact creature token with defender.\nIII — You gain 2 life.",
            oracleId: "1ae54fe7-b1d3-4c13-a8ef-f502cf3eb1a0",
            layout: "saga",
        },
        expected: {
            name: "The Birth of Meletis",
            types: ["Enchantment"],
            subtypes: ["Saga"],
            manaCost: {
                X: 1,
                W: 1,
            },
            oracleText:
                "(As this Saga enters and after your draw step, add a lore counter. Sacrifice after III.)\nI — Search your library for a basic Plains card, reveal it, put it into your hand, then shuffle.\nII — Create a 0/4 colorless Wall artifact creature token with defender.\nIII — You gain 2 life.",
            chapterAbilities: [
                {
                    chapters: [1],
                    oracleText:
                        "I — Search your library for a basic Plains card, reveal it, put it into your hand, then shuffle.",
                    effects: [
                        {
                            op: "choice",
                            kind: "search-library",
                            player: "controller",
                            zone: "library",
                            filter: {
                                subtype: "Plains",
                                supertype: "Basic",
                            },
                            count: {
                                min: 0,
                                max: 1,
                            },
                            prompt: "Search your library for a basic Plains card.",
                            bind: "$found1",
                        },
                        {
                            op: "reveal",
                            player: "controller",
                            cards: {
                                ref: "$found1",
                            },
                        },
                        {
                            op: "moveZone",
                            cards: {
                                ref: "$found1",
                            },
                            player: "controller",
                            from: "library",
                            to: "hand",
                        },
                        {
                            op: "libraryLook",
                            action: "shuffle",
                            player: "controller",
                        },
                    ],
                },
                {
                    chapters: [2],
                    oracleText:
                        "II — Create a 0/4 colorless Wall artifact creature token with defender.",
                    effects: [
                        {
                            op: "createToken",
                            token: {
                                name: "Wall",
                                types: ["Artifact", "Creature"],
                                subtypes: ["Wall"],
                                power: 0,
                                toughness: 4,
                                colors: [],
                                staticAbilities: ["defender"],
                            },
                            controller: "controller",
                        },
                    ],
                },
                {
                    chapters: [3],
                    oracleText: "III — You gain 2 life.",
                    effects: [
                        {
                            op: "gainLife",
                            player: "controller",
                            amount: 2,
                        },
                    ],
                },
            ],
        },
    },
    // CR 608.2c + CR 601.2i — the trailing cast gate reads the spells an
    // opponent cast this turn, which the canned smoke scenario (nothing cast
    // before the spell resolves) cannot size; and CR 611.2c — "You and
    // permanents you control gain hexproof from blue …" grants the swept
    // `$each` a hexproof-from keyword it cannot stage.
    {
        rule: "trailing gate",
        card: {
            oracleId: "002965be-a36f-4a09-9ce0-c6535bca1703",
            name: "Veil of Summer",
            manaCost: "{G}",
            typeLine: "Instant",
            oracleText: VEIL_OF_SUMMER_TEXT,
            layout: "normal",
        },
        expected: {
            name: "Veil of Summer",
            types: ["Instant"],
            manaCost: { G: 1 },
            oracleText: VEIL_OF_SUMMER_TEXT,
            effects: [
                {
                    op: "if",
                    predicate: {
                        left: {
                            spellsCastThisTurn: {
                                of: "opponent",
                                colors: ["U", "B"],
                            },
                        },
                        op: "ge",
                        right: 1,
                    },
                    then: [{ op: "draw", player: "controller", count: 1 }],
                },
                { op: "grantSpellCounterImmunity", player: "controller" },
                {
                    op: "grantPlayerKeyword",
                    player: "controller",
                    keyword: "hexproof from blue",
                },
                {
                    op: "grantPlayerKeyword",
                    player: "controller",
                    keyword: "hexproof from black",
                },
                {
                    op: "forEach",
                    select: {
                        set: "permanents",
                        zone: "battlefield",
                        controller: "controller",
                    },
                    effects: [
                        {
                            op: "grantAbility",
                            target: { ref: "$each" },
                            ability: "hexproof from blue",
                            duration: { phase: "end-of-turn" },
                        },
                        {
                            op: "grantAbility",
                            target: { ref: "$each" },
                            ability: "hexproof from black",
                            duration: { phase: "end-of-turn" },
                        },
                    ],
                },
            ],
        },
    },
    // CR 608.2d + CR 613.1f — "your choice of <keyword>, <keyword>, or
    // <keyword>" granted to the SOURCE inside an `optionChoice`, which the
    // canned scenario cannot stage (issue #10344).
    {
        rule: "effect clause",
        card: {
            oracleId: "6cac6f76-f3c6-4b00-a468-166b07853401",
            name: "Shifting Ceratops",
            manaCost: "{2}{G}{G}",
            typeLine: "Creature — Dinosaur",
            oracleText:
                "This spell can't be countered.\nProtection from blue (This creature can't be blocked, targeted, dealt damage, enchanted, or equipped by anything blue.)\n{G}: This creature gains your choice of reach, trample, or haste until end of turn.",
            layout: "normal",
            power: "5",
            toughness: "4",
        },
        expected: {
            name: "Shifting Ceratops",
            types: ["Creature"],
            subtypes: ["Dinosaur"],
            manaCost: { X: 2, G: 2 },
            power: 5,
            toughness: 4,
            oracleText:
                "This spell can't be countered.\nProtection from blue (This creature can't be blocked, targeted, dealt damage, enchanted, or equipped by anything blue.)\n{G}: This creature gains your choice of reach, trample, or haste until end of turn.",
            staticAbilities: ["protection from blue"],
            activatedAbilities: [
                {
                    id: "shifting-ceratops-ability",
                    oracleText:
                        "{G}: This creature gains your choice of reach, trample, or haste until end of turn.",
                    cost: { mana: { G: 1 } },
                    useStack: true,
                    effects: [
                        {
                            op: "optionChoice",
                            prompt: "Choose an ability (Shifting Ceratops).",
                            modes: [
                                {
                                    id: "reach",
                                    label: "Reach",
                                    effects: [
                                        {
                                            op: "grantAbility",
                                            target: { ref: "$source" },
                                            ability: "reach",
                                            duration: { phase: "end-of-turn" },
                                        },
                                    ],
                                },
                                {
                                    id: "trample",
                                    label: "Trample",
                                    effects: [
                                        {
                                            op: "grantAbility",
                                            target: { ref: "$source" },
                                            ability: "trample",
                                            duration: { phase: "end-of-turn" },
                                        },
                                    ],
                                },
                                {
                                    id: "haste",
                                    label: "Haste",
                                    effects: [
                                        {
                                            op: "grantAbility",
                                            target: { ref: "$source" },
                                            ability: "haste",
                                            duration: { phase: "end-of-turn" },
                                        },
                                    ],
                                },
                            ],
                        },
                    ],
                },
            ],
            cantBeCountered: true,
        },
    },
    // CR 400.7 — "each creature you control that entered this turn": a put on
    // a sweep, runtime-selected and acting on `$each` (issue #10344).
    {
        rule: "mass subject",
        card: {
            oracleId: "534e74f6-52f4-4824-9178-cce5e4bcbcc2",
            name: "Raucous Entertainer",
            manaCost: "{1}{G}",
            typeLine: "Creature — Plant Bard",
            oracleText:
                "{1}, {T}: Put a +1/+1 counter on each creature you control that entered this turn.",
            layout: "normal",
            power: "2",
            toughness: "2",
        },
        expected: {
            name: "Raucous Entertainer",
            types: ["Creature"],
            subtypes: ["Plant", "Bard"],
            manaCost: { X: 1, G: 1 },
            power: 2,
            toughness: 2,
            oracleText:
                "{1}, {T}: Put a +1/+1 counter on each creature you control that entered this turn.",
            activatedAbilities: [
                {
                    id: "raucous-entertainer-ability",
                    oracleText:
                        "{1}, {T}: Put a +1/+1 counter on each creature you control that entered this turn.",
                    cost: { mana: { X: 1 }, tap: true },
                    useStack: true,
                    effects: [
                        {
                            op: "forEach",
                            select: {
                                set: "permanents",
                                zone: "battlefield",
                                controller: "controller",
                                filter: {
                                    type: "Creature",
                                    enteredThisTurn: true,
                                },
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
                    ],
                },
            ],
        },
    },
    // CR 608.2d — the rest of the keywords a source's own "your choice of" list
    // names, and the all-board and one-colour reads of the CR 400.7 sweep: the
    // smoke form records the keyword and the selector (issue #10344).
    {
        rule: "effect clause",
        card: {
            oracleId: "1ff93e62-6ae0-4438-a88e-ae6fd7d91e41",
            name: "Butcher of the Horde",
            manaCost: "{1}{R}{W}{B}",
            typeLine: "Creature — Demon",
            oracleText:
                "Flying\nSacrifice another creature: This creature gains your choice of vigilance, lifelink, or haste until end of turn.",
            layout: "normal",
            power: "5",
            toughness: "4",
        },
        expected: {
            name: "Butcher of the Horde",
            types: ["Creature"],
            subtypes: ["Demon"],
            manaCost: { X: 1, W: 1, B: 1, R: 1 },
            power: 5,
            toughness: 4,
            oracleText:
                "Flying\nSacrifice another creature: This creature gains your choice of vigilance, lifelink, or haste until end of turn.",
            staticAbilities: ["flying"],
            activatedAbilities: [
                {
                    id: "butcher-of-the-horde-ability",
                    oracleText:
                        "Sacrifice another creature: This creature gains your choice of vigilance, lifelink, or haste until end of turn.",
                    cost: {
                        sacrificeFilter: {
                            types: ["Creature"],
                            excludeSource: true,
                        },
                    },
                    useStack: true,
                    effects: [
                        {
                            op: "optionChoice",
                            prompt: "Choose an ability (Butcher of the Horde).",
                            modes: [
                                {
                                    id: "vigilance",
                                    label: "Vigilance",
                                    effects: [
                                        {
                                            op: "grantAbility",
                                            target: { ref: "$source" },
                                            ability: "vigilance",
                                            duration: { phase: "end-of-turn" },
                                        },
                                    ],
                                },
                                {
                                    id: "lifelink",
                                    label: "Lifelink",
                                    effects: [
                                        {
                                            op: "grantAbility",
                                            target: { ref: "$source" },
                                            ability: "lifelink",
                                            duration: { phase: "end-of-turn" },
                                        },
                                    ],
                                },
                                {
                                    id: "haste",
                                    label: "Haste",
                                    effects: [
                                        {
                                            op: "grantAbility",
                                            target: { ref: "$source" },
                                            ability: "haste",
                                            duration: { phase: "end-of-turn" },
                                        },
                                    ],
                                },
                            ],
                        },
                    ],
                },
            ],
        },
    },
    {
        rule: "effect clause",
        card: {
            oracleId: "23be5c68-6530-474d-b677-551da4745b3c",
            name: "Assassin Initiate",
            manaCost: "{B}",
            typeLine: "Creature — Human Assassin",
            oracleText:
                "{1}: This creature gains your choice of flying, deathtouch, or lifelink until end of turn.",
            layout: "normal",
            power: "1",
            toughness: "1",
        },
        expected: {
            name: "Assassin Initiate",
            types: ["Creature"],
            subtypes: ["Human", "Assassin"],
            manaCost: { B: 1 },
            power: 1,
            toughness: 1,
            oracleText:
                "{1}: This creature gains your choice of flying, deathtouch, or lifelink until end of turn.",
            activatedAbilities: [
                {
                    id: "assassin-initiate-ability",
                    oracleText:
                        "{1}: This creature gains your choice of flying, deathtouch, or lifelink until end of turn.",
                    cost: { mana: { X: 1 } },
                    useStack: true,
                    effects: [
                        {
                            op: "optionChoice",
                            prompt: "Choose an ability (Assassin Initiate).",
                            modes: [
                                {
                                    id: "flying",
                                    label: "Flying",
                                    effects: [
                                        {
                                            op: "grantAbility",
                                            target: { ref: "$source" },
                                            ability: "flying",
                                            duration: { phase: "end-of-turn" },
                                        },
                                    ],
                                },
                                {
                                    id: "deathtouch",
                                    label: "Deathtouch",
                                    effects: [
                                        {
                                            op: "grantAbility",
                                            target: { ref: "$source" },
                                            ability: "deathtouch",
                                            duration: { phase: "end-of-turn" },
                                        },
                                    ],
                                },
                                {
                                    id: "lifelink",
                                    label: "Lifelink",
                                    effects: [
                                        {
                                            op: "grantAbility",
                                            target: { ref: "$source" },
                                            ability: "lifelink",
                                            duration: { phase: "end-of-turn" },
                                        },
                                    ],
                                },
                            ],
                        },
                    ],
                },
            ],
        },
    },
    {
        rule: "effect clause",
        card: {
            oracleId: "ab42fb8b-c463-45db-b71d-ed847c9abf1f",
            name: "Lunar Avenger",
            manaCost: "{7}",
            typeLine: "Artifact Creature — Golem",
            oracleText:
                "Sunburst (This creature enters with a +1/+1 counter on it for each color of mana spent to cast it.)\nRemove a +1/+1 counter from this creature: This creature gains your choice of flying, first strike, or haste until end of turn.",
            layout: "normal",
            power: "2",
            toughness: "2",
        },
        expected: {
            name: "Lunar Avenger",
            types: ["Artifact", "Creature"],
            subtypes: ["Golem"],
            manaCost: { X: 7 },
            power: 2,
            toughness: 2,
            oracleText:
                "Sunburst (This creature enters with a +1/+1 counter on it for each color of mana spent to cast it.)\nRemove a +1/+1 counter from this creature: This creature gains your choice of flying, first strike, or haste until end of turn.",
            staticAbilities: ["sunburst"],
            activatedAbilities: [
                {
                    id: "lunar-avenger-ability",
                    oracleText:
                        "Remove a +1/+1 counter from this creature: This creature gains your choice of flying, first strike, or haste until end of turn.",
                    cost: { removeCounter: { type: "+1/+1", count: 1 } },
                    useStack: true,
                    effects: [
                        {
                            op: "optionChoice",
                            prompt: "Choose an ability (Lunar Avenger).",
                            modes: [
                                {
                                    id: "flying",
                                    label: "Flying",
                                    effects: [
                                        {
                                            op: "grantAbility",
                                            target: { ref: "$source" },
                                            ability: "flying",
                                            duration: { phase: "end-of-turn" },
                                        },
                                    ],
                                },
                                {
                                    id: "first-strike",
                                    label: "First strike",
                                    effects: [
                                        {
                                            op: "grantAbility",
                                            target: { ref: "$source" },
                                            ability: "first strike",
                                            duration: { phase: "end-of-turn" },
                                        },
                                    ],
                                },
                                {
                                    id: "haste",
                                    label: "Haste",
                                    effects: [
                                        {
                                            op: "grantAbility",
                                            target: { ref: "$source" },
                                            ability: "haste",
                                            duration: { phase: "end-of-turn" },
                                        },
                                    ],
                                },
                            ],
                        },
                    ],
                },
            ],
        },
    },
    {
        rule: "effect clause",
        card: {
            oracleId: "ddcd8a0a-7ac3-4400-a16f-8bb5aa50994e",
            name: "Ezrim, Agency Chief",
            manaCost: "{1}{W}{W}{U}{U}",
            typeLine: "Legendary Creature — Archon Detective",
            oracleText:
                'Flying\nWhen Ezrim enters, investigate twice. (To investigate, create a Clue token. It\'s an artifact with "{2}, Sacrifice this token: Draw a card.")\n{1}, Sacrifice an artifact: Ezrim gains your choice of vigilance, lifelink, or hexproof until end of turn.',
            layout: "normal",
            power: "5",
            toughness: "5",
        },
        expected: {
            name: "Ezrim, Agency Chief",
            types: ["Creature"],
            supertypes: ["Legendary"],
            subtypes: ["Archon", "Detective"],
            manaCost: { X: 1, W: 2, U: 2 },
            power: 5,
            toughness: 5,
            oracleText:
                'Flying\nWhen Ezrim enters, investigate twice. (To investigate, create a Clue token. It\'s an artifact with "{2}, Sacrifice this token: Draw a card.")\n{1}, Sacrifice an artifact: Ezrim gains your choice of vigilance, lifelink, or hexproof until end of turn.',
            staticAbilities: ["flying"],
            activatedAbilities: [
                {
                    id: "ezrim-agency-chief-ability",
                    oracleText:
                        "{1}, Sacrifice an artifact: Ezrim gains your choice of vigilance, lifelink, or hexproof until end of turn.",
                    cost: {
                        mana: { X: 1 },
                        sacrificeFilter: { types: ["Artifact"] },
                    },
                    useStack: true,
                    effects: [
                        {
                            op: "optionChoice",
                            prompt: "Choose an ability (Ezrim, Agency Chief).",
                            modes: [
                                {
                                    id: "vigilance",
                                    label: "Vigilance",
                                    effects: [
                                        {
                                            op: "grantAbility",
                                            target: { ref: "$source" },
                                            ability: "vigilance",
                                            duration: { phase: "end-of-turn" },
                                        },
                                    ],
                                },
                                {
                                    id: "lifelink",
                                    label: "Lifelink",
                                    effects: [
                                        {
                                            op: "grantAbility",
                                            target: { ref: "$source" },
                                            ability: "lifelink",
                                            duration: { phase: "end-of-turn" },
                                        },
                                    ],
                                },
                                {
                                    id: "hexproof",
                                    label: "Hexproof",
                                    effects: [
                                        {
                                            op: "grantAbility",
                                            target: { ref: "$source" },
                                            ability: "hexproof",
                                            duration: { phase: "end-of-turn" },
                                        },
                                    ],
                                },
                            ],
                        },
                    ],
                },
            ],
            compiledTriggeredAbilities: [
                {
                    id: "ezrim-agency-chief-trigger",
                    oracleText: "When Ezrim enters, investigate twice.",
                    head: { kind: "entered", scope: "self" },
                    effects: [
                        {
                            op: "createToken",
                            token: {
                                name: "Clue",
                                types: ["Artifact"],
                                subtypes: ["Clue"],
                                activatedAbilities: [
                                    {
                                        id: "sacrifice-draw",
                                        oracleText:
                                            "{2}, Sacrifice this token: Draw a card.",
                                        cost: {
                                            mana: { generic: 2 },
                                            sacrifice: true,
                                        },
                                        useStack: true,
                                        effects: [
                                            {
                                                op: "draw",
                                                player: "controller",
                                                count: 1,
                                            },
                                        ],
                                    },
                                ],
                            },
                            controller: "controller",
                            count: 2,
                        },
                    ],
                },
            ],
        },
    },
    {
        rule: "mass subject",
        card: {
            oracleId: "b3b5137d-0225-4dba-9231-d235ab0f137c",
            name: "Novijen, Heart of Progress",
            manaCost: "",
            typeLine: "Land",
            oracleText:
                "{T}: Add {C}.\n{G}{U}, {T}: Put a +1/+1 counter on each creature that entered this turn.",
            layout: "normal",
        },
        expected: {
            name: "Novijen, Heart of Progress",
            types: ["Land"],
            oracleText:
                "{T}: Add {C}.\n{G}{U}, {T}: Put a +1/+1 counter on each creature that entered this turn.",
            activatedAbilities: [
                {
                    id: "novijen-heart-of-progress-mana",
                    oracleText: "{T}: Add {C}.",
                    cost: { tap: true },
                    useStack: false,
                    manaProduced: { C: 1 },
                },
                {
                    id: "novijen-heart-of-progress-ability-2",
                    oracleText:
                        "{G}{U}, {T}: Put a +1/+1 counter on each creature that entered this turn.",
                    cost: { mana: { U: 1, G: 1 }, tap: true },
                    useStack: true,
                    effects: [
                        {
                            op: "forEach",
                            select: {
                                set: "permanents",
                                zone: "battlefield",
                                filter: {
                                    type: "Creature",
                                    enteredThisTurn: true,
                                },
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
                    ],
                },
            ],
        },
    },
    {
        rule: "mass subject",
        card: {
            oracleId: "e88027a6-24cc-4a8b-86db-734f26149ea8",
            name: "Oran-Rief, the Vastwood",
            manaCost: "",
            typeLine: "Land",
            oracleText:
                "This land enters tapped.\n{T}: Add {G}.\n{T}: Put a +1/+1 counter on each green creature that entered this turn.",
            layout: "normal",
        },
        expected: {
            name: "Oran-Rief, the Vastwood",
            types: ["Land"],
            oracleText:
                "This land enters tapped.\n{T}: Add {G}.\n{T}: Put a +1/+1 counter on each green creature that entered this turn.",
            activatedAbilities: [
                {
                    id: "oran-rief-the-vastwood-mana",
                    oracleText: "{T}: Add {G}.",
                    cost: { tap: true },
                    useStack: false,
                    manaProduced: { G: 1 },
                },
                {
                    id: "oran-rief-the-vastwood-ability-2",
                    oracleText:
                        "{T}: Put a +1/+1 counter on each green creature that entered this turn.",
                    cost: { tap: true },
                    useStack: true,
                    effects: [
                        {
                            op: "forEach",
                            select: {
                                set: "permanents",
                                zone: "battlefield",
                                filter: {
                                    type: "Creature",
                                    color: "G",
                                    enteredThisTurn: true,
                                },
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
                    ],
                },
            ],
            entersTapped: true,
        },
    },
    // CR 510.2 + CR 608.2h — "deals combat damage to a creature, destroy that
    // creature": the destroyed creature is `DAMAGE_DEALT.damagedPermanent`, a
    // subject the canned smoke scenario does not seed for `destroy`.
    {
        rule: "trigger head",
        card: {
            oracleId: "5b2e1105-5af0-4f34-bfe9-15a2f6881edd",
            name: "Voracious Cobra",
            manaCost: "{2}{R}{G}",
            typeLine: "Creature — Snake",
            oracleText:
                "First strike\nWhenever this creature deals combat damage to a creature, destroy that creature.",
            power: "2",
            toughness: "2",
            layout: "normal",
        },
        expected: {
            name: "Voracious Cobra",
            types: ["Creature"],
            subtypes: ["Snake"],
            manaCost: { X: 2, R: 1, G: 1 },
            power: 2,
            toughness: 2,
            oracleText:
                "First strike\nWhenever this creature deals combat damage to a creature, destroy that creature.",
            staticAbilities: ["first strike"],
            compiledTriggeredAbilities: [
                {
                    id: "voracious-cobra-trigger",
                    oracleText:
                        "Whenever this creature deals combat damage to a creature, destroy that creature.",
                    head: {
                        kind: "damage-dealt",
                        source: "self",
                        recipient: "creature",
                        combat: true,
                    },
                    effects: [
                        {
                            op: "destroy",
                            target: { ref: "$event.damagedPermanent" },
                        },
                    ],
                },
            ],
        },
    },
    // CR 701.19c — the same destroy with its "It can't be regenerated" rider.
    {
        rule: "trigger head",
        card: {
            oracleId: "bf0c85d7-16a0-46a5-a3a6-5591849bef60",
            name: "Dripping Dead",
            manaCost: "{4}{B}{B}",
            typeLine: "Creature — Zombie",
            oracleText:
                "This creature can't block.\nWhenever this creature deals combat damage to a creature, destroy that creature. It can't be regenerated.",
            power: "4",
            toughness: "1",
            layout: "normal",
        },
        expected: {
            name: "Dripping Dead",
            types: ["Creature"],
            subtypes: ["Zombie"],
            manaCost: { X: 4, B: 2 },
            power: 4,
            toughness: 1,
            oracleText:
                "This creature can't block.\nWhenever this creature deals combat damage to a creature, destroy that creature. It can't be regenerated.",
            compiledTriggeredAbilities: [
                {
                    id: "dripping-dead-trigger",
                    oracleText:
                        "Whenever this creature deals combat damage to a creature, destroy that creature. It can't be regenerated.",
                    head: {
                        kind: "damage-dealt",
                        source: "self",
                        recipient: "creature",
                        combat: true,
                    },
                    effects: [
                        {
                            op: "destroy",
                            target: { ref: "$event.damagedPermanent" },
                            cantBeRegenerated: true,
                        },
                    ],
                },
            ],
            compiledStaticEffects: [
                {
                    kind: "block-restriction",
                    id: "dripping-dead-cant-block",
                    oracleText: "This creature can't block.",
                },
            ],
        },
    },
    // CR 122.1 + CR 205.3 — "a +1/+1 counter on it for each other Squirrel
    // and/or Food you control": the counted set filters on subtypes the canned
    // smoke scenario does not model on its `$source`, so the predicted count
    // is a guess there. The same card's "another Squirrel or Food you control
    // enters" is the subtype-narrowed trigger head (issue #10345).
    {
        rule: "for-each",
        card: {
            name: "Honored Dreyleader",
            manaCost: "{2}{G}",
            typeLine: "Creature — Squirrel Warrior",
            oracleText:
                "Trample\nWhen this creature enters, put a +1/+1 counter on it for each other Squirrel and/or Food you control.\nWhenever another Squirrel or Food you control enters, put a +1/+1 counter on this creature.",
            power: "1",
            toughness: "1",
            oracleId: "44bffa3e-4d31-4f9b-829c-e2066ab2f641",
            layout: "normal",
        },
        expected: {
            name: "Honored Dreyleader",
            types: ["Creature"],
            subtypes: ["Squirrel", "Warrior"],
            manaCost: { X: 2, G: 1 },
            power: 1,
            toughness: 1,
            oracleText:
                "Trample\nWhen this creature enters, put a +1/+1 counter on it for each other Squirrel and/or Food you control.\nWhenever another Squirrel or Food you control enters, put a +1/+1 counter on this creature.",
            staticAbilities: ["trample"],
            compiledTriggeredAbilities: [
                {
                    id: "honored-dreyleader-trigger",
                    oracleText:
                        "When this creature enters, put a +1/+1 counter on it for each other Squirrel and/or Food you control.",
                    head: { kind: "entered", scope: "self" },
                    effects: [
                        {
                            op: "counters",
                            action: "add",
                            counter: "+1/+1",
                            target: { ref: "$source" },
                            count: {
                                count: {
                                    zone: "battlefield",
                                    controller: "controller",
                                    filter: {
                                        subtype: ["Squirrel", "Food"],
                                        excludeSource: true,
                                    },
                                },
                            },
                        },
                    ],
                },
                {
                    id: "honored-dreyleader-trigger-2",
                    oracleText:
                        "Whenever another Squirrel or Food you control enters, put a +1/+1 counter on this creature.",
                    head: {
                        kind: "entered",
                        scope: "another-yours",
                        filter: { subtypes: ["Squirrel", "Food"] },
                    },
                    effects: [
                        {
                            op: "counters",
                            action: "add",
                            counter: "+1/+1",
                            target: { ref: "$source" },
                            count: 1,
                        },
                    ],
                },
            ],
        },
    },
    // CR 608.2c + CR 400.7 + CR 205.3 — Splash Portal: "If that creature is a
    // Bird, Frog, Otter, or Rat, draw a card" reads the flickered creature as it
    // is after it returned, a live subtype match on the return's own bind.
    {
        rule: "leading gate",
        card: {
            oracleId: "29b537f5-4d9f-40ed-b38b-e8faa2b5af7d",
            name: "Splash Portal",
            manaCost: "{U}",
            typeLine: "Sorcery",
            oracleText:
                "Exile target creature you control, then return it to the battlefield under its owner's control. If that creature is a Bird, Frog, Otter, or Rat, draw a card.",
            layout: "normal",
        },
        expected: {
            name: "Splash Portal",
            types: ["Sorcery"],
            manaCost: {
                U: 1,
            },
            oracleText:
                "Exile target creature you control, then return it to the battlefield under its owner's control. If that creature is a Bird, Frog, Otter, or Rat, draw a card.",
            effects: [
                {
                    op: "exile",
                    target: {
                        target: 0,
                    },
                    bind: "$that1",
                },
                {
                    op: "moveZone",
                    target: {
                        ref: "$that1",
                    },
                    from: "exile",
                    to: "battlefield",
                    bind: "$that2",
                },
                {
                    op: "if",
                    predicate: {
                        objectMatchesFilter: {
                            ref: "$that2",
                        },
                        filter: {
                            subtype: ["Bird", "Frog", "Otter", "Rat"],
                        },
                    },
                    then: [
                        {
                            op: "draw",
                            player: "controller",
                            count: 1,
                        },
                    ],
                },
            ],
            targetRequirement: {
                type: "Creature",
                count: 1,
                controller: "you",
            },
        },
    },
    // CR 608.2c + CR 118.12a — Dazzling Denial: the one-clause "If you control a
    // Bird, counter that spell unless its controller pays {4} instead".
    {
        rule: "instead if you control",
        card: {
            oracleId: "6d56bd32-f47a-4e54-a88e-b69d16283ea4",
            name: "Dazzling Denial",
            manaCost: "{1}{U}",
            typeLine: "Instant",
            oracleText:
                "Counter target spell unless its controller pays {2}. If you control a Bird, counter that spell unless its controller pays {4} instead.",
            layout: "normal",
        },
        expected: {
            name: "Dazzling Denial",
            types: ["Instant"],
            manaCost: {
                X: 1,
                U: 1,
            },
            oracleText:
                "Counter target spell unless its controller pays {2}. If you control a Bird, counter that spell unless its controller pays {4} instead.",
            effects: [
                {
                    op: "if",
                    predicate: {
                        left: {
                            count: {
                                zone: "battlefield",
                                controller: "controller",
                                filter: {
                                    subtype: "Bird",
                                },
                            },
                        },
                        op: "ge",
                        right: 1,
                    },
                    then: [
                        {
                            op: "mayPay",
                            player: {
                                controllerOf: {
                                    target: 0,
                                },
                            },
                            cost: {
                                X: 4,
                            },
                            prompt: "Pay {4} to prevent your spell from being countered?",
                            bind: "$may2",
                        },
                        {
                            op: "if",
                            predicate: {
                                not: {
                                    binding: "$may2",
                                },
                            },
                            then: [
                                {
                                    op: "counter",
                                    target: {
                                        target: 0,
                                    },
                                },
                            ],
                        },
                    ],
                    else: [
                        {
                            op: "mayPay",
                            player: {
                                controllerOf: {
                                    target: 0,
                                },
                            },
                            cost: {
                                X: 2,
                            },
                            prompt: "Pay {2} to prevent your spell from being countered?",
                            bind: "$may1",
                        },
                        {
                            op: "if",
                            predicate: {
                                not: {
                                    binding: "$may1",
                                },
                            },
                            then: [
                                {
                                    op: "counter",
                                    target: {
                                        target: 0,
                                    },
                                },
                            ],
                        },
                    ],
                },
            ],
            targetRequirement: {
                type: "spell",
                count: 1,
            },
        },
    },
    // CR 608.2c + CR 109.5 — Rabbit Response: "If you control a Rabbit, scry 2",
    // a count of the controller's Rabbits gating the scry as the spell resolves.
    {
        rule: "leading gate",
        card: {
            oracleId: "9f7abd7d-1087-495c-8a52-2a2368cc1032",
            name: "Rabbit Response",
            manaCost: "{2}{W}{W}",
            typeLine: "Instant",
            oracleText:
                "Creatures you control get +2/+1 until end of turn. If you control a Rabbit, scry 2. (Look at the top two cards of your library, then put any number of them on the bottom and the rest on top in any order.)",
            layout: "normal",
        },
        expected: {
            name: "Rabbit Response",
            types: ["Instant"],
            manaCost: {
                X: 2,
                W: 2,
            },
            oracleText:
                "Creatures you control get +2/+1 until end of turn. If you control a Rabbit, scry 2. (Look at the top two cards of your library, then put any number of them on the bottom and the rest on top in any order.)",
            effects: [
                {
                    op: "forEach",
                    select: {
                        set: "permanents",
                        zone: "battlefield",
                        controller: "controller",
                        filter: {
                            type: "Creature",
                        },
                    },
                    effects: [
                        {
                            op: "pump",
                            target: {
                                ref: "$each",
                            },
                            power: 2,
                            toughness: 1,
                            duration: {
                                phase: "end-of-turn",
                            },
                        },
                    ],
                },
                {
                    op: "if",
                    predicate: {
                        left: {
                            count: {
                                zone: "battlefield",
                                controller: "controller",
                                filter: {
                                    subtype: "Rabbit",
                                },
                            },
                        },
                        op: "ge",
                        right: 1,
                    },
                    then: [
                        {
                            op: "scryReorder",
                            player: "controller",
                            count: 2,
                            destination: "library-bottom",
                        },
                    ],
                },
            ],
        },
    },
    // CR 608.2c + CR 118.12 — Take Out the Trash: "If you control a Raccoon, you
    // may discard a card. If you do, draw a card": the gate closes over the fold.
    {
        rule: "leading gate",
        card: {
            oracleId: "e07700e7-218a-45a3-9ee4-de2cc25cdc02",
            name: "Take Out the Trash",
            manaCost: "{1}{R}",
            typeLine: "Instant",
            oracleText:
                "Take Out the Trash deals 3 damage to target creature or planeswalker. If you control a Raccoon, you may discard a card. If you do, draw a card.",
            layout: "normal",
        },
        expected: {
            name: "Take Out the Trash",
            types: ["Instant"],
            manaCost: {
                X: 1,
                R: 1,
            },
            oracleText:
                "Take Out the Trash deals 3 damage to target creature or planeswalker. If you control a Raccoon, you may discard a card. If you do, draw a card.",
            effects: [
                {
                    op: "dealDamage",
                    amount: 3,
                    to: {
                        target: 0,
                    },
                },
                {
                    op: "if",
                    predicate: {
                        left: {
                            count: {
                                zone: "battlefield",
                                controller: "controller",
                                filter: {
                                    subtype: "Raccoon",
                                },
                            },
                        },
                        op: "ge",
                        right: 1,
                    },
                    then: [
                        {
                            op: "mayPay",
                            player: "controller",
                            cost: {
                                hand: {
                                    action: "discard",
                                    requirements: [
                                        {
                                            filter: {},
                                            count: 1,
                                        },
                                    ],
                                },
                            },
                            prompt: "Discard a card?",
                            bind: "$paid1",
                        },
                        {
                            op: "if",
                            predicate: {
                                binding: "$paid1",
                            },
                            then: [
                                {
                                    op: "draw",
                                    player: "controller",
                                    count: 1,
                                },
                            ],
                        },
                    ],
                },
            ],
            targetRequirement: {
                type: ["Creature", "Planeswalker"],
                count: 1,
            },
        },
    },
    // CR 603.6a + CR 110.2 — "Whenever a land enters, … deals 2 damage to
    // that land's controller": the recipient is the entering land's
    // controller (`$event.controllerId`), whom the canned smoke scenario
    // cannot stage. The same form is Manabarbs' "whenever a player taps a land
    // for mana, … deals 1 damage to that player" (CR 106.12).
    {
        rule: "trigger head",
        card: {
            oracleId: "63c1eda1-3e6f-4e9c-adf3-a43164df98bb",
            name: "Ankh of Mishra",
            manaCost: "{2}",
            typeLine: "Artifact",
            oracleText:
                "Whenever a land enters, this artifact deals 2 damage to that land's controller.",
            layout: "normal",
        },
        expected: {
            name: "Ankh of Mishra",
            types: ["Artifact"],
            manaCost: { X: 2 },
            oracleText:
                "Whenever a land enters, this artifact deals 2 damage to that land's controller.",
            compiledTriggeredAbilities: [
                {
                    id: "ankh-of-mishra-trigger",
                    oracleText:
                        "Whenever a land enters, this artifact deals 2 damage to that land's controller.",
                    head: {
                        kind: "entered",
                        scope: "any",
                        filter: { types: ["Land"] },
                    },
                    effects: [
                        {
                            op: "dealDamage",
                            amount: 2,
                            to: { player: { ref: "$event.controllerId" } },
                        },
                    ],
                },
            ],
        },
    },
    // CR 701.26a + CR 110.2 — "Whenever a land enters, tap all lands its
    // controller controls": a sweep over the entering land's controller's
    // battlefield (`$event.controllerId`), a runtime-selected set the canned
    // smoke scenario cannot stage.
    {
        rule: "trigger head",
        card: {
            oracleId: "0e68ee36-9649-490a-8483-fc8bdc23f161",
            name: "Tectonic Instability",
            manaCost: "{2}{R}",
            typeLine: "Enchantment",
            oracleText:
                "Whenever a land enters, tap all lands its controller controls.",
            layout: "normal",
        },
        expected: {
            name: "Tectonic Instability",
            types: ["Enchantment"],
            manaCost: { X: 2, R: 1 },
            oracleText:
                "Whenever a land enters, tap all lands its controller controls.",
            compiledTriggeredAbilities: [
                {
                    id: "tectonic-instability-trigger",
                    oracleText:
                        "Whenever a land enters, tap all lands its controller controls.",
                    head: {
                        kind: "entered",
                        scope: "any",
                        filter: { types: ["Land"] },
                    },
                    effects: [
                        {
                            op: "forEach",
                            select: {
                                set: "permanents",
                                zone: "battlefield",
                                filter: { type: "Land" },
                                controller: { ref: "$event.controllerId" },
                            },
                            effects: [
                                {
                                    op: "tapUntap",
                                    action: "tap",
                                    target: { ref: "$each" },
                                },
                            ],
                        },
                    ],
                },
            ],
        },
    },
    // CR 603.2b + CR 701.21a — "At the beginning of each opponent's upkeep,
    // that player sacrifices a creature of their choice": the sacrificing
    // player is whoever's upkeep it is (`$event.activePlayerId`), a runtime
    // binding the canned smoke scenario cannot stage.
    {
        rule: "trigger head",
        card: {
            oracleId: "9218b56d-aaec-482f-99e9-d95d227bfe25",
            name: "Sheoldred, Whispering One",
            manaCost: "{5}{B}{B}",
            typeLine: "Legendary Creature — Phyrexian Praetor",
            oracleText:
                "Swampwalk (This creature can't be blocked as long as defending player controls a Swamp.)\nAt the beginning of your upkeep, return target creature card from your graveyard to the battlefield.\nAt the beginning of each opponent's upkeep, that player sacrifices a creature of their choice.",
            power: "6",
            toughness: "6",
            layout: "normal",
        },
        expected: {
            name: "Sheoldred, Whispering One",
            types: ["Creature"],
            supertypes: ["Legendary"],
            subtypes: ["Phyrexian", "Praetor"],
            manaCost: { X: 5, B: 2 },
            power: 6,
            toughness: 6,
            oracleText:
                "Swampwalk (This creature can't be blocked as long as defending player controls a Swamp.)\nAt the beginning of your upkeep, return target creature card from your graveyard to the battlefield.\nAt the beginning of each opponent's upkeep, that player sacrifices a creature of their choice.",
            staticAbilities: ["swampwalk"],
            compiledTriggeredAbilities: [
                {
                    id: "sheoldred-whispering-one-trigger",
                    oracleText:
                        "At the beginning of your upkeep, return target creature card from your graveyard to the battlefield.",
                    head: { kind: "phase", phase: "UPKEEP", scope: "your" },
                    targetRequirement: {
                        type: "Creature",
                        count: 1,
                        zone: "graveyard",
                        controller: "you",
                    },
                    effects: [
                        {
                            op: "moveZone",
                            target: { target: 0 },
                            to: "battlefield",
                        },
                    ],
                },
                {
                    id: "sheoldred-whispering-one-trigger-2",
                    oracleText:
                        "At the beginning of each opponent's upkeep, that player sacrifices a creature of their choice.",
                    head: {
                        kind: "phase",
                        phase: "UPKEEP",
                        scope: "opponents",
                    },
                    effects: [
                        {
                            op: "choice",
                            kind: "sacrifice-permanents",
                            player: { ref: "$event.activePlayerId" },
                            zone: "battlefield",
                            filter: { type: "Creature" },
                            count: 1,
                            prompt: "Sacrifice a creature.",
                            bind: "$sacrifice1",
                        },
                        {
                            op: "sacrifice",
                            permanents: { ref: "$sacrifice1" },
                        },
                    ],
                },
            ],
        },
    },
    // CR 303.4b + CR 701.26a — "When this Aura enters, tap enchanted creature": the Aura's own trigger taps its host, named by the text and never announced (CR 115.10), so `tapUntap` acts on `{ ref: "$host" }`; "Enchanted creature doesn't untap during its controller's untap step" (CR 502.3) grants the host the `does-not-untap` marker. Exhibits the tap on `$host`, a target the canned smoke scenario does not seed (issue #4583).
    {
        rule: "effect clause",
        card: {
            name: "Waterknot",
            manaCost: "{1}{U}{U}",
            typeLine: "Enchantment — Aura",
            oracleText:
                "Enchant creature\nWhen this Aura enters, tap enchanted creature.\nEnchanted creature doesn't untap during its controller's untap step.",
            oracleId: "002100cd-1ab1-44da-93a0-1269d47a712a",
            layout: "normal",
        },
        expected: {
            name: "Waterknot",
            types: ["Enchantment"],
            subtypes: ["Aura"],
            manaCost: { X: 1, U: 2 },
            oracleText:
                "Enchant creature\nWhen this Aura enters, tap enchanted creature.\nEnchanted creature doesn't untap during its controller's untap step.",
            compiledTriggeredAbilities: [
                {
                    id: "waterknot-trigger",
                    oracleText:
                        "When this Aura enters, tap enchanted creature.",
                    head: { kind: "entered", scope: "self" },
                    effects: [
                        {
                            op: "tapUntap",
                            action: "tap",
                            target: { ref: "$host" },
                        },
                    ],
                },
            ],
            compiledStaticEffects: [
                {
                    kind: "keyword-grant",
                    appliesTo: "host",
                    keyword: "does-not-untap",
                },
            ],
            targetRequirement: { type: "Creature", count: 1 },
        },
    },
    // CR 303.4b + CR 701.26a — "{U}: Untap enchanted creature": the untap on `$host` from an Aura's activated ability (issue #4583).
    {
        rule: "effect clause",
        card: {
            name: "Freed from the Real",
            manaCost: "{2}{U}",
            typeLine: "Enchantment — Aura",
            oracleText:
                "Enchant creature\n{U}: Tap enchanted creature.\n{U}: Untap enchanted creature.",
            oracleId: "03d32ace-dd99-48c6-bcae-9b915d041aef",
            layout: "normal",
        },
        expected: {
            name: "Freed from the Real",
            types: ["Enchantment"],
            subtypes: ["Aura"],
            manaCost: { X: 2, U: 1 },
            oracleText:
                "Enchant creature\n{U}: Tap enchanted creature.\n{U}: Untap enchanted creature.",
            activatedAbilities: [
                {
                    id: "freed-from-the-real-ability",
                    oracleText: "{U}: Tap enchanted creature.",
                    cost: { mana: { U: 1 } },
                    useStack: true,
                    effects: [
                        {
                            op: "tapUntap",
                            action: "tap",
                            target: { ref: "$host" },
                        },
                    ],
                },
                {
                    id: "freed-from-the-real-ability-2",
                    oracleText: "{U}: Untap enchanted creature.",
                    cost: { mana: { U: 1 } },
                    useStack: true,
                    effects: [
                        {
                            op: "tapUntap",
                            action: "untap",
                            target: { ref: "$host" },
                        },
                    ],
                },
            ],
            targetRequirement: { type: "Creature", count: 1 },
        },
    },
    // CR 303.4b + CR 701.19a — "{B}: Regenerate enchanted creature": `regenerate` on `$host`, beside the pump and keyword grant on the host the activated slot already read (issue #4583).
    {
        rule: "effect clause",
        card: {
            name: "Keldon Mantle",
            manaCost: "{1}{R}",
            typeLine: "Enchantment — Aura",
            oracleText:
                "Enchant creature\n{B}: Regenerate enchanted creature.\n{R}: Enchanted creature gets +1/+0 until end of turn.\n{G}: Enchanted creature gains trample until end of turn.",
            oracleId: "170cc0c4-0fba-4751-8613-e934b0438364",
            layout: "normal",
        },
        expected: {
            name: "Keldon Mantle",
            types: ["Enchantment"],
            subtypes: ["Aura"],
            manaCost: { X: 1, R: 1 },
            oracleText:
                "Enchant creature\n{B}: Regenerate enchanted creature.\n{R}: Enchanted creature gets +1/+0 until end of turn.\n{G}: Enchanted creature gains trample until end of turn.",
            activatedAbilities: [
                {
                    id: "keldon-mantle-ability",
                    oracleText: "{B}: Regenerate enchanted creature.",
                    cost: { mana: { B: 1 } },
                    useStack: true,
                    effects: [{ op: "regenerate", target: { ref: "$host" } }],
                },
                {
                    id: "keldon-mantle-ability-2",
                    oracleText:
                        "{R}: Enchanted creature gets +1/+0 until end of turn.",
                    cost: { mana: { R: 1 } },
                    useStack: true,
                    effects: [
                        {
                            op: "pump",
                            target: { ref: "$host" },
                            power: 1,
                            toughness: 0,
                            duration: { phase: "end-of-turn" },
                        },
                    ],
                },
                {
                    id: "keldon-mantle-ability-3",
                    oracleText:
                        "{G}: Enchanted creature gains trample until end of turn.",
                    cost: { mana: { G: 1 } },
                    useStack: true,
                    effects: [
                        {
                            op: "grantAbility",
                            target: { ref: "$host" },
                            ability: "trample",
                            duration: { phase: "end-of-turn" },
                        },
                    ],
                },
            ],
            targetRequirement: { type: "Creature", count: 1 },
        },
    },
    // CR 303.4b + CR 701.13a — "{2}{W}: Exile enchanted creature": the host is a battlefield permanent, so the `exile` Op acts on `$host` (issue #4583).
    {
        rule: "effect clause",
        card: {
            name: "Cooped Up",
            manaCost: "{1}{W}",
            typeLine: "Enchantment — Aura",
            oracleText:
                "Enchant creature\nEnchanted creature can't attack or block.\n{2}{W}: Exile enchanted creature.",
            oracleId: "3e8bcb44-b875-4fe4-b96f-97a20cbfec93",
            layout: "normal",
        },
        expected: {
            name: "Cooped Up",
            types: ["Enchantment"],
            subtypes: ["Aura"],
            manaCost: { X: 1, W: 1 },
            oracleText:
                "Enchant creature\nEnchanted creature can't attack or block.\n{2}{W}: Exile enchanted creature.",
            activatedAbilities: [
                {
                    id: "cooped-up-ability",
                    oracleText: "{2}{W}: Exile enchanted creature.",
                    cost: { mana: { X: 2, W: 1 } },
                    useStack: true,
                    effects: [{ op: "exile", target: { ref: "$host" } }],
                },
            ],
            compiledStaticEffects: [
                {
                    kind: "attack-restriction",
                    id: "cooped-up-cant-attack",
                    oracleText: "Enchanted creature can't attack or block.",
                },
                {
                    kind: "block-restriction",
                    id: "cooped-up-cant-block",
                    oracleText: "Enchanted creature can't attack or block.",
                },
            ],
            targetRequirement: { type: "Creature", count: 1 },
        },
    },
    // CR 303.4b + CR 400.7 — "{W}: Return enchanted creature to its owner's hand": the moveZone frame's hand return of `$host` (issue #4583).
    {
        rule: "verb frame",
        card: {
            name: "Sun Clasp",
            manaCost: "{1}{W}",
            typeLine: "Enchantment — Aura",
            oracleText:
                "Enchant creature\nEnchanted creature gets +1/+3.\n{W}: Return enchanted creature to its owner's hand.",
            oracleId: "cb8f5ee4-285a-4c37-adcb-514b3e4bdad3",
            layout: "normal",
        },
        expected: {
            name: "Sun Clasp",
            types: ["Enchantment"],
            subtypes: ["Aura"],
            manaCost: { X: 1, W: 1 },
            oracleText:
                "Enchant creature\nEnchanted creature gets +1/+3.\n{W}: Return enchanted creature to its owner's hand.",
            activatedAbilities: [
                {
                    id: "sun-clasp-ability",
                    oracleText:
                        "{W}: Return enchanted creature to its owner's hand.",
                    cost: { mana: { W: 1 } },
                    useStack: true,
                    effects: [
                        {
                            op: "moveZone",
                            target: { ref: "$host" },
                            to: "hand",
                        },
                    ],
                },
            ],
            compiledStaticEffects: [
                { kind: "pt-buff", appliesTo: "host", power: 1, toughness: 3 },
            ],
            targetRequirement: { type: "Creature", count: 1 },
        },
    },
    // CR 303.4b + CR 120.3 — "At the beginning of your upkeep, this Aura deals 4 damage to enchanted creature": the Aura's trigger names its host as the damage recipient (issue #4583).
    {
        rule: "effect clause",
        card: {
            name: "Fatal Attraction",
            manaCost: "{2}{R}",
            typeLine: "Enchantment — Aura",
            oracleText:
                "Enchant creature\nWhen this Aura enters, it deals 2 damage to enchanted creature.\nAt the beginning of your upkeep, this Aura deals 4 damage to enchanted creature.",
            oracleId: "e5d896f0-78ed-4374-bca0-9b1a70cab86c",
            layout: "normal",
        },
        expected: {
            name: "Fatal Attraction",
            types: ["Enchantment"],
            subtypes: ["Aura"],
            manaCost: { X: 2, R: 1 },
            oracleText:
                "Enchant creature\nWhen this Aura enters, it deals 2 damage to enchanted creature.\nAt the beginning of your upkeep, this Aura deals 4 damage to enchanted creature.",
            compiledTriggeredAbilities: [
                {
                    id: "fatal-attraction-trigger",
                    oracleText:
                        "When this Aura enters, it deals 2 damage to enchanted creature.",
                    head: { kind: "entered", scope: "self" },
                    effects: [
                        { op: "dealDamage", amount: 2, to: { ref: "$host" } },
                    ],
                },
                {
                    id: "fatal-attraction-trigger-2",
                    oracleText:
                        "At the beginning of your upkeep, this Aura deals 4 damage to enchanted creature.",
                    head: { kind: "phase", phase: "UPKEEP", scope: "your" },
                    effects: [
                        { op: "dealDamage", amount: 4, to: { ref: "$host" } },
                    ],
                },
            ],
            targetRequirement: { type: "Creature", count: 1 },
        },
    },
    // CR 701.26a + CR 303.4b — "Whenever enchanted creature becomes tapped, this Aura deals 2 damage to that creature's controller": the host-scoped tap head; "that creature" is the host, its controller read off `$host` (issue #4583).
    {
        rule: "trigger head",
        card: {
            name: "Insolence",
            manaCost: "{2}{R}",
            typeLine: "Enchantment — Aura",
            oracleText:
                "Enchant creature\nWhenever enchanted creature becomes tapped, this Aura deals 2 damage to that creature's controller.",
            oracleId: "33a6d78a-a3c7-44f1-8ce9-d6632123fec1",
            layout: "normal",
        },
        expected: {
            name: "Insolence",
            types: ["Enchantment"],
            subtypes: ["Aura"],
            manaCost: { X: 2, R: 1 },
            oracleText:
                "Enchant creature\nWhenever enchanted creature becomes tapped, this Aura deals 2 damage to that creature's controller.",
            compiledTriggeredAbilities: [
                {
                    id: "insolence-trigger",
                    oracleText:
                        "Whenever enchanted creature becomes tapped, this Aura deals 2 damage to that creature's controller.",
                    head: { kind: "tapped", scope: "host" },
                    effects: [
                        {
                            op: "dealDamage",
                            amount: 2,
                            to: { player: { ref: "$host.controller" } },
                        },
                    ],
                },
            ],
            targetRequirement: { type: "Creature", count: 1 },
        },
    },
    // CR 701.26a + CR 608.2h — "Whenever enchanted creature becomes tapped, put a -0/-2 counter on it": behind the host-scoped tap head "it" is the host (issue #4583).
    {
        rule: "trigger head",
        card: {
            name: "Spirit Shackle",
            manaCost: "{B}{B}",
            typeLine: "Enchantment — Aura",
            oracleText:
                "Enchant creature\nWhenever enchanted creature becomes tapped, put a -0/-2 counter on it.",
            oracleId: "ddb770c1-a783-49c9-a36d-2434b8580743",
            layout: "normal",
        },
        expected: {
            name: "Spirit Shackle",
            types: ["Enchantment"],
            subtypes: ["Aura"],
            manaCost: { B: 2 },
            oracleText:
                "Enchant creature\nWhenever enchanted creature becomes tapped, put a -0/-2 counter on it.",
            compiledTriggeredAbilities: [
                {
                    id: "spirit-shackle-trigger",
                    oracleText:
                        "Whenever enchanted creature becomes tapped, put a -0/-2 counter on it.",
                    head: { kind: "tapped", scope: "host" },
                    effects: [
                        {
                            op: "counters",
                            action: "add",
                            counter: "-0/-2",
                            target: { ref: "$host" },
                            count: 1,
                        },
                    ],
                },
            ],
            targetRequirement: { type: "Creature", count: 1 },
        },
    },
    // CR 603.2 + CR 303.4b — "When enchanted creature becomes the target of a spell or ability, destroy that creature. It can't be regenerated.": the host-scoped became-target head; "that creature" is the host (issue #4583).
    {
        rule: "trigger head",
        card: {
            name: "Spinal Graft",
            manaCost: "{1}{B}",
            typeLine: "Enchantment — Aura",
            oracleText:
                "Enchant creature\nEnchanted creature gets +3/+3.\nWhen enchanted creature becomes the target of a spell or ability, destroy that creature. It can't be regenerated.",
            oracleId: "70b5eca0-c61b-4066-ae5f-90948912c04e",
            layout: "normal",
        },
        expected: {
            name: "Spinal Graft",
            types: ["Enchantment"],
            subtypes: ["Aura"],
            manaCost: { X: 1, B: 1 },
            oracleText:
                "Enchant creature\nEnchanted creature gets +3/+3.\nWhen enchanted creature becomes the target of a spell or ability, destroy that creature. It can't be regenerated.",
            compiledTriggeredAbilities: [
                {
                    id: "spinal-graft-trigger",
                    oracleText:
                        "When enchanted creature becomes the target of a spell or ability, destroy that creature. It can't be regenerated.",
                    head: { kind: "became-target", scope: "host" },
                    effects: [
                        {
                            op: "destroy",
                            target: { ref: "$host" },
                            cantBeRegenerated: true,
                        },
                    ],
                },
            ],
            compiledStaticEffects: [
                { kind: "pt-buff", appliesTo: "host", power: 3, toughness: 3 },
            ],
            targetRequirement: { type: "Creature", count: 1 },
        },
    },
    // CR 400.3 — "Put target card from your graveyard on top of your library": a card in YOUR graveyard is yours (CR 404.1), so "your library" is its owner's, and the graveyard card goes on top through `to: "library-top"` (a `moveZone` on an announced graveyard slot the canned generator does not model).
    {
        rule: "effect clause",
        card: {
            oracleId: "797155cd-faf4-4321-8629-c8c352392748",
            name: "Reclaim",
            manaCost: "{G}",
            typeLine: "Instant",
            oracleText:
                "Put target card from your graveyard on top of your library.",
            layout: "normal",
        },
        expected: {
            name: "Reclaim",
            types: ["Instant"],
            manaCost: { G: 1 },
            oracleText:
                "Put target card from your graveyard on top of your library.",
            effects: [
                { op: "moveZone", target: { target: 0 }, to: "library-top" },
            ],
            targetRequirement: {
                type: "card",
                count: 1,
                zone: "graveyard",
                controller: "you",
            },
        },
    },
    // CR 107.3m — the same cast-X read, as a draw count.
    {
        rule: "effect clause",
        card: {
            oracleId: "c7530ecd-e22f-41e7-a76b-de32809901c8",
            name: "Gadwick, the Wizened",
            manaCost: "{X}{U}{U}{U}",
            typeLine: "Legendary Creature — Human Wizard",
            oracleText:
                "When Gadwick enters, draw X cards.\nWhenever you cast a blue spell, tap target nonland permanent an opponent controls.",
            power: "3",
            toughness: "3",
            layout: "normal",
        },
        expected: {
            name: "Gadwick, the Wizened",
            types: ["Creature"],
            supertypes: ["Legendary"],
            subtypes: ["Human", "Wizard"],
            manaCost: { X: "X", U: 3 },
            power: 3,
            toughness: 3,
            oracleText:
                "When Gadwick enters, draw X cards.\nWhenever you cast a blue spell, tap target nonland permanent an opponent controls.",
            compiledTriggeredAbilities: [
                {
                    id: "gadwick-the-wizened-trigger",
                    oracleText: "When Gadwick enters, draw X cards.",
                    head: { kind: "entered", scope: "self" },
                    effects: [
                        {
                            op: "draw",
                            player: "controller",
                            count: { ref: "$source.chosenXOnCast" },
                        },
                    ],
                },
                {
                    id: "gadwick-the-wizened-trigger-2",
                    oracleText:
                        "Whenever you cast a blue spell, tap target nonland permanent an opponent controls.",
                    head: {
                        kind: "spell-cast",
                        scope: "you",
                        filter: { colors: ["U"] },
                    },
                    targetRequirement: {
                        type: [
                            "Artifact",
                            "Battle",
                            "Creature",
                            "Enchantment",
                            "Land",
                            "Planeswalker",
                        ],
                        count: 1,
                        excludeTypes: ["Land"],
                        controller: "opponent",
                    },
                    effects: [
                        {
                            op: "tapUntap",
                            action: "tap",
                            target: { target: 0 },
                        },
                    ],
                },
            ],
        },
    },
    // CR 107.3m — the same cast-X read, as a damage amount to an announced target.
    {
        rule: "effect clause",
        card: {
            oracleId: "4a37f4a0-2869-4f81-b51b-4c3e7e0e0671",
            name: "Ajani's Anguish",
            manaCost: "{X}{R}",
            typeLine: "Enchantment",
            oracleText:
                "When this enchantment enters, it deals X damage to any target.\nCreatures you control have trample.",
            layout: "normal",
        },
        expected: {
            name: "Ajani's Anguish",
            types: ["Enchantment"],
            manaCost: { X: "X", R: 1 },
            oracleText:
                "When this enchantment enters, it deals X damage to any target.\nCreatures you control have trample.",
            compiledTriggeredAbilities: [
                {
                    id: "ajani-s-anguish-trigger",
                    oracleText:
                        "When this enchantment enters, it deals X damage to any target.",
                    head: { kind: "entered", scope: "self" },
                    targetRequirement: { type: "any", count: 1 },
                    effects: [
                        {
                            op: "dealDamage",
                            amount: { ref: "$source.chosenXOnCast" },
                            to: { target: 0 },
                        },
                    ],
                },
            ],
            compiledStaticEffects: [
                {
                    kind: "keyword-grant",
                    filter: { types: ["Creature"], controllerRelation: "you" },
                    keyword: "trample",
                },
            ],
        },
    },
    // CR 107.3m — the card's own enters trigger reads the X its spell was cast with off the source (`$source.chosenXOnCast`), an amount the canned run cannot know. The exile-top form.
    {
        rule: "effect clause",
        card: {
            oracleId: "3c5c227a-335b-4995-9821-d4269a0a233a",
            name: "Hugs, Grisly Guardian",
            manaCost: "{X}{R}{R}{G}{G}",
            typeLine: "Legendary Creature — Badger Warrior",
            oracleText:
                "Trample\nWhen Hugs enters, exile the top X cards of your library. Until the end of your next turn, you may play those cards.\nYou may play an additional land on each of your turns.",
            power: "5",
            toughness: "5",
            layout: "normal",
        },
        expected: {
            name: "Hugs, Grisly Guardian",
            types: ["Creature"],
            supertypes: ["Legendary"],
            subtypes: ["Badger", "Warrior"],
            manaCost: { X: "X", R: 2, G: 2 },
            power: 5,
            toughness: 5,
            oracleText:
                "Trample\nWhen Hugs enters, exile the top X cards of your library. Until the end of your next turn, you may play those cards.\nYou may play an additional land on each of your turns.",
            staticAbilities: ["trample"],
            compiledTriggeredAbilities: [
                {
                    id: "hugs-grisly-guardian-trigger",
                    oracleText:
                        "When Hugs enters, exile the top X cards of your library. Until the end of your next turn, you may play those cards.",
                    head: { kind: "entered", scope: "self" },
                    effects: [
                        {
                            op: "exileTopOfLibrary",
                            player: "controller",
                            count: { ref: "$source.chosenXOnCast" },
                            bindAll: "$exiled1",
                        },
                        {
                            op: "grantCastFromExile",
                            card: { ref: "$exiled1" },
                            player: "controller",
                            window: "until-end-of-your-next-turn",
                            includesLand: true,
                        },
                    ],
                },
            ],
            extraLandDrops: 1,
        },
    },
    // CR 107.3m — the same cast-X read, as damage to a target PLAYER (CR 115.1, a `{ player: { target } }` recipient).
    {
        rule: "effect clause",
        card: {
            oracleId: "273ad15c-366a-4691-978b-d6028b57005a",
            name: "Morlun, Devourer of Spiders",
            manaCost: "{X}{B}{B}",
            typeLine: "Legendary Creature — Vampire Villain",
            oracleText:
                "Lifelink\nMorlun enters with X +1/+1 counters on him.\nWhen Morlun enters, he deals X damage to target opponent.",
            power: "2",
            toughness: "1",
            layout: "normal",
        },
        expected: {
            name: "Morlun, Devourer of Spiders",
            types: ["Creature"],
            supertypes: ["Legendary"],
            subtypes: ["Vampire", "Villain"],
            manaCost: { X: "X", B: 2 },
            power: 2,
            toughness: 1,
            oracleText:
                "Lifelink\nMorlun enters with X +1/+1 counters on him.\nWhen Morlun enters, he deals X damage to target opponent.",
            staticAbilities: ["lifelink"],
            compiledTriggeredAbilities: [
                {
                    id: "morlun-devourer-of-spiders-trigger",
                    oracleText:
                        "When Morlun enters, he deals X damage to target opponent.",
                    head: { kind: "entered", scope: "self" },
                    targetRequirement: {
                        type: "player",
                        count: 1,
                        controller: "opponent",
                    },
                    effects: [
                        {
                            op: "dealDamage",
                            amount: { ref: "$source.chosenXOnCast" },
                            to: { player: { target: 0 } },
                        },
                    ],
                },
            ],
            entersWith: { counters: [{ type: "+1/+1", count: "X" }] },
        },
    },
    // CR 120.3 + CR 702.9a — "<self> deals X damage to each creature with
    // flying and each player": the creature half is a sweep narrowed by the
    // filter's `hasAbility`, a runtime-selected set the canned smoke scenario
    // cannot stage. Clears the bare "each creature with flying" sweep too
    // (Needle Storm): the gate keys the skip on the `forEach` skeleton.
    {
        rule: "mass subject",
        card: {
            oracleId: "9c021685-4017-49c7-9f58-2ae0243361a0",
            name: "Hurricane",
            manaCost: "{X}{G}",
            typeLine: "Sorcery",
            oracleText:
                "Hurricane deals X damage to each creature with flying and each player.",
            layout: "normal",
        },
        expected: {
            name: "Hurricane",
            types: ["Sorcery"],
            manaCost: { X: "X", G: 1 },
            oracleText:
                "Hurricane deals X damage to each creature with flying and each player.",
            effects: [
                {
                    op: "forEach",
                    select: {
                        set: "permanents",
                        zone: "battlefield",
                        filter: { type: "Creature", hasAbility: "flying" },
                    },
                    effects: [
                        {
                            op: "dealDamage",
                            amount: { X: true },
                            to: { ref: "$each" },
                        },
                    ],
                },
                {
                    op: "forEach",
                    select: { set: "players" },
                    effects: [
                        {
                            op: "dealDamage",
                            amount: { X: true },
                            to: { player: { ref: "$each" } },
                        },
                    ],
                },
            ],
        },
    },
    // CR 702.33e + CR 608.2c — "If this spell was kicked, it deals 4 damage to
    // each creature with flying and each player instead": the kicked branch
    // replaces the base sweep whole (`if` … `else`), which the canned smoke
    // scenario — cast unkicked — never runs.
    {
        rule: "kicked instead",
        card: {
            oracleId: "a151c45f-0b9e-41af-90b3-fafa12e3bbce",
            name: "Canopy Surge",
            manaCost: "{1}{G}",
            typeLine: "Sorcery",
            oracleText:
                "Kicker {2} (You may pay an additional {2} as you cast this spell.)\nCanopy Surge deals 1 damage to each creature with flying and each player. If this spell was kicked, it deals 4 damage to each creature with flying and each player instead.",
            layout: "normal",
        },
        expected: {
            name: "Canopy Surge",
            types: ["Sorcery"],
            manaCost: { X: 1, G: 1 },
            oracleText:
                "Kicker {2} (You may pay an additional {2} as you cast this spell.)\nCanopy Surge deals 1 damage to each creature with flying and each player. If this spell was kicked, it deals 4 damage to each creature with flying and each player instead.",
            kickers: [
                { id: "kicker", description: "Kicker {2}", mana: { X: 2 } },
            ],
            effects: [
                {
                    op: "if",
                    predicate: {
                        left: { kickerCount: true },
                        op: "ge",
                        right: 1,
                    },
                    then: [
                        {
                            op: "forEach",
                            select: {
                                set: "permanents",
                                zone: "battlefield",
                                filter: {
                                    type: "Creature",
                                    hasAbility: "flying",
                                },
                            },
                            effects: [
                                {
                                    op: "dealDamage",
                                    amount: 4,
                                    to: { ref: "$each" },
                                },
                            ],
                        },
                        {
                            op: "forEach",
                            select: { set: "players" },
                            effects: [
                                {
                                    op: "dealDamage",
                                    amount: 4,
                                    to: { player: { ref: "$each" } },
                                },
                            ],
                        },
                    ],
                    else: [
                        {
                            op: "forEach",
                            select: {
                                set: "permanents",
                                zone: "battlefield",
                                filter: {
                                    type: "Creature",
                                    hasAbility: "flying",
                                },
                            },
                            effects: [
                                {
                                    op: "dealDamage",
                                    amount: 1,
                                    to: { ref: "$each" },
                                },
                            ],
                        },
                        {
                            op: "forEach",
                            select: { set: "players" },
                            effects: [
                                {
                                    op: "dealDamage",
                                    amount: 1,
                                    to: { player: { ref: "$each" } },
                                },
                            ],
                        },
                    ],
                },
            ],
        },
    },
    // CR 702.33e + CR 701.23a — "If this spell was kicked, instead search your
    // library for up to two basic land cards, put them onto the battlefield,
    // then shuffle": the kicked search replaces the base search whole (`if` …
    // `else`, each branch its own find), which the canned smoke scenario —
    // cast unkicked — never runs. The kicker is a sacrifice (CR 702.33a).
    {
        rule: "kicked instead",
        card: {
            oracleId: "3cbdf37b-7fe3-4791-b33c-8591158b0ce5",
            name: "Primal Growth",
            manaCost: "{2}{G}",
            typeLine: "Sorcery",
            oracleText:
                "Kicker—Sacrifice a creature. (You may sacrifice a creature in addition to any other costs as you cast this spell.)\nSearch your library for a basic land card, put that card onto the battlefield, then shuffle. If this spell was kicked, instead search your library for up to two basic land cards, put them onto the battlefield, then shuffle.",
            layout: "normal",
        },
        expected: {
            name: "Primal Growth",
            types: ["Sorcery"],
            manaCost: { X: 2, G: 1 },
            oracleText:
                "Kicker—Sacrifice a creature. (You may sacrifice a creature in addition to any other costs as you cast this spell.)\nSearch your library for a basic land card, put that card onto the battlefield, then shuffle. If this spell was kicked, instead search your library for up to two basic land cards, put them onto the battlefield, then shuffle.",
            kickers: [
                {
                    id: "kicker",
                    description: "Kicker—Sacrifice a creature",
                    permanent: {
                        action: "sacrifice",
                        filter: { types: ["Creature"] },
                        count: 1,
                    },
                },
            ],
            effects: [
                {
                    op: "if",
                    predicate: {
                        left: { kickerCount: true },
                        op: "ge",
                        right: 1,
                    },
                    then: [
                        {
                            op: "choice",
                            kind: "search-library",
                            player: "controller",
                            zone: "library",
                            filter: { type: "Land", supertype: "Basic" },
                            count: { min: 0, max: 2 },
                            prompt: "Search your library for up to two basic land cards.",
                            bind: "$found2",
                        },
                        {
                            op: "moveZone",
                            cards: { ref: "$found2" },
                            player: "controller",
                            from: "library",
                            to: "battlefield",
                        },
                        {
                            op: "libraryLook",
                            action: "shuffle",
                            player: "controller",
                        },
                    ],
                    else: [
                        {
                            op: "choice",
                            kind: "search-library",
                            player: "controller",
                            zone: "library",
                            filter: { type: "Land", supertype: "Basic" },
                            count: { min: 0, max: 1 },
                            prompt: "Search your library for a basic land card.",
                            bind: "$found1",
                        },
                        {
                            op: "moveZone",
                            cards: { ref: "$found1" },
                            player: "controller",
                            from: "library",
                            to: "battlefield",
                        },
                        {
                            op: "libraryLook",
                            action: "shuffle",
                            player: "controller",
                        },
                    ],
                },
            ],
        },
    },
    // CR 702.33g + CR 601.2d — "If this spell was kicked, prevent the next 6
    // damage this way instead": the kicked budget is swapped into the
    // announcement (`kickedTargetRequirement`) and the shield's `total`
    // mirrors it in the kicked branch, which the canned smoke scenario — cast
    // unkicked — never runs.
    {
        rule: "kicked instead",
        card: {
            oracleId: "ff52f955-98de-4f12-9ec7-f1d73e3edae9",
            name: "Pollen Remedy",
            manaCost: "{W}",
            typeLine: "Instant",
            oracleText:
                "Kicker—Sacrifice a land. (You may sacrifice a land in addition to any other costs as you cast this spell.)\nPrevent the next 3 damage that would be dealt this turn to any number of targets, divided as you choose. If this spell was kicked, prevent the next 6 damage this way instead.",
            layout: "normal",
        },
        expected: {
            name: "Pollen Remedy",
            types: ["Instant"],
            manaCost: { W: 1 },
            oracleText:
                "Kicker—Sacrifice a land. (You may sacrifice a land in addition to any other costs as you cast this spell.)\nPrevent the next 3 damage that would be dealt this turn to any number of targets, divided as you choose. If this spell was kicked, prevent the next 6 damage this way instead.",
            kickers: [
                {
                    id: "kicker",
                    description: "Kicker—Sacrifice a land",
                    permanent: {
                        action: "sacrifice",
                        filter: { types: ["Land"] },
                        count: 1,
                    },
                },
            ],
            effects: [
                {
                    op: "if",
                    predicate: {
                        left: { kickerCount: true },
                        op: "ge",
                        right: 1,
                    },
                    then: [
                        {
                            op: "preventDamage",
                            mode: "next-n-divided",
                            total: 6,
                            duration: { phase: "end-of-turn" },
                        },
                    ],
                    else: [
                        {
                            op: "preventDamage",
                            mode: "next-n-divided",
                            total: 3,
                            duration: { phase: "end-of-turn" },
                        },
                    ],
                },
            ],
            targetRequirement: {
                type: "any",
                count: { min: 1 },
                divideAsChosen: { total: 3, kind: "prevent" },
            },
            kickedTargetRequirement: {
                type: "any",
                count: { min: 1 },
                divideAsChosen: { total: 6, kind: "prevent" },
            },
        },
    },
    // CR 700.2i / 107.18 — a pawprint modal spell (Season of the Burrow): its
    // second mode's "Its controller draws a card" names the exiled permanent's
    // controller through a runtime snapshot (CR 109.4 + CR 608.2h), and its
    // third returns a graveyard card with an entry counter (CR 122.6) — two
    // forms the canned smoke scenario cannot stage.
    {
        rule: "modal spell",
        card: {
            oracleId: "8e013e51-1684-4f58-8fe1-3588b6fbb5b5",
            name: "Season of the Burrow",
            manaCost: "{3}{W}{W}",
            typeLine: "Sorcery",
            oracleText: SEASON_OF_THE_BURROW_TEXT,
            layout: "normal",
        },
        expected: {
            name: "Season of the Burrow",
            types: ["Sorcery"],
            manaCost: {
                X: 3,
                W: 2,
            },
            oracleText: SEASON_OF_THE_BURROW_TEXT,
            modes: [
                {
                    id: "season-of-the-burrow-mode-1",
                    label: "Create a 1/1 white Rabbit creature token",
                    oracleText: "Create a 1/1 white Rabbit creature token.",
                    effects: [
                        {
                            op: "createToken",
                            token: {
                                name: "Rabbit",
                                types: ["Creature"],
                                subtypes: ["Rabbit"],
                                power: 1,
                                toughness: 1,
                                colors: ["W"],
                            },
                            controller: "controller",
                        },
                    ],
                    pawprints: 1,
                },
                {
                    id: "season-of-the-burrow-mode-2",
                    label: "Exile target nonland permanent. Its controller draws a card",
                    oracleText:
                        "Exile target nonland permanent. Its controller draws a card.",
                    effects: [
                        {
                            op: "exile",
                            target: {
                                target: 0,
                            },
                            bind: "$that1",
                        },
                        {
                            op: "draw",
                            player: {
                                ref: "$that1.controller",
                            },
                            count: 1,
                        },
                    ],
                    targetRequirement: {
                        type: [
                            "Artifact",
                            "Battle",
                            "Creature",
                            "Enchantment",
                            "Land",
                            "Planeswalker",
                        ],
                        count: 1,
                        excludeTypes: ["Land"],
                    },
                    pawprints: 2,
                },
                {
                    id: "season-of-the-burrow-mode-3",
                    label: "Return target permanent card with mana value 3 or less from your graveyard to the battlefield with an indestructible counter on it",
                    oracleText:
                        "Return target permanent card with mana value 3 or less from your graveyard to the battlefield with an indestructible counter on it.",
                    effects: [
                        {
                            op: "moveZone",
                            target: {
                                target: 0,
                            },
                            to: "battlefield",
                            entersWithCounters: {
                                indestructible: 1,
                            },
                        },
                    ],
                    targetRequirement: {
                        type: [
                            "Artifact",
                            "Battle",
                            "Creature",
                            "Enchantment",
                            "Land",
                            "Planeswalker",
                        ],
                        count: 1,
                        mvFilter: {
                            max: 3,
                        },
                        zone: "graveyard",
                        controller: "you",
                    },
                    pawprints: 3,
                },
            ],
            modeSelection: {
                min: 1,
                max: 5,
                repeats: true,
                pawprintBudget: 5,
            },
        },
    },
    // CR 608.2d + CR 707.2 — a pawprint modal spell (Season of Weaving): its
    // second mode picks ONE untargeted permanent the controller controls as
    // the effect applies and copies it ("Choose an artifact or creature you
    // control. Create a token that's a copy of it."), a pick routed through
    // `forEach { set: "bound" }` that the canned smoke scenario cannot stage.
    {
        rule: "effect clause",
        card: {
            oracleId: "4b473a42-a0c5-43d5-93f9-c599e963a06b",
            name: "Season of Weaving",
            manaCost: "{4}{U}{U}",
            typeLine: "Sorcery",
            oracleText: SEASON_OF_WEAVING_TEXT,
            layout: "normal",
        },
        expected: {
            name: "Season of Weaving",
            types: ["Sorcery"],
            manaCost: {
                X: 4,
                U: 2,
            },
            oracleText: SEASON_OF_WEAVING_TEXT,
            modes: [
                {
                    id: "season-of-weaving-mode-1",
                    label: "Draw a card",
                    oracleText: "Draw a card.",
                    effects: [
                        {
                            op: "draw",
                            player: "controller",
                            count: 1,
                        },
                    ],
                    pawprints: 1,
                },
                {
                    id: "season-of-weaving-mode-2",
                    label: "Choose an artifact or creature you control. Create a token that's a copy of it",
                    oracleText:
                        "Choose an artifact or creature you control. Create a token that's a copy of it.",
                    effects: [
                        {
                            op: "choice",
                            kind: "choose-permanents",
                            player: "controller",
                            zone: "battlefield",
                            filter: {
                                type: ["Artifact", "Creature"],
                            },
                            count: 1,
                            prompt: "Choose an artifact or creature you control.",
                            bind: "$chosen1",
                        },
                        {
                            op: "forEach",
                            select: {
                                set: "bound",
                                ref: "$chosen1",
                            },
                            effects: [
                                {
                                    op: "createTokenCopy",
                                    source: {
                                        ref: "$each",
                                    },
                                    controller: "controller",
                                },
                            ],
                        },
                    ],
                    pawprints: 2,
                },
                {
                    id: "season-of-weaving-mode-3",
                    label: "Return each nonland, nontoken permanent to its owner's hand",
                    oracleText:
                        "Return each nonland, nontoken permanent to its owner's hand.",
                    effects: [
                        {
                            op: "forEach",
                            select: {
                                set: "permanents",
                                zone: "battlefield",
                                filter: {
                                    excludeType: "Land",
                                    isToken: false,
                                },
                            },
                            effects: [
                                {
                                    op: "moveZone",
                                    target: {
                                        ref: "$each",
                                    },
                                    to: "hand",
                                },
                            ],
                        },
                    ],
                    pawprints: 3,
                },
            ],
            modeSelection: {
                min: 1,
                max: 5,
                repeats: true,
                pawprintBudget: 5,
            },
        },
    },
    // CR 701.20a + CR 202.3 — "<player> reveals a card at random from their
    // hand" then "that card's mana value": the revealed card stays in that
    // hand, so the amount sums the picks binding's mana value IN the hand —
    // a bound card set the canned smoke scenario never binds.
    {
        rule: "effect clause",
        card: {
            oracleId: "cebc1e6d-ab14-4e54-9906-e8a7cf4c2043",
            name: "Planeswalker's Mirth",
            manaCost: "{2}{W}",
            typeLine: "Enchantment",
            oracleText:
                "{3}{W}: Target opponent reveals a card at random from their hand. You gain life equal to that card's mana value.",
            layout: "normal",
        },
        expected: {
            name: "Planeswalker's Mirth",
            types: ["Enchantment"],
            manaCost: { X: 2, W: 1 },
            oracleText:
                "{3}{W}: Target opponent reveals a card at random from their hand. You gain life equal to that card's mana value.",
            activatedAbilities: [
                {
                    id: "planeswalker-s-mirth-ability",
                    oracleText:
                        "{3}{W}: Target opponent reveals a card at random from their hand. You gain life equal to that card's mana value.",
                    cost: { mana: { X: 3, W: 1 } },
                    useStack: true,
                    effects: [
                        {
                            op: "reveal",
                            player: { target: 0 },
                            zone: "hand",
                            random: true,
                            bind: "$revealed",
                        },
                        {
                            op: "gainLife",
                            player: "controller",
                            amount: {
                                sum: {
                                    of: { ref: "$revealed" },
                                    read: "manaValue",
                                    zone: "hand",
                                    player: { target: 0 },
                                },
                            },
                        },
                    ],
                    targetRequirement: {
                        type: "player",
                        count: 1,
                        controller: "opponent",
                    },
                },
            ],
        },
    },
    // CR 701.9a + CR 602.1a — "Discard a card at random, then draw two cards":
    // the random discard is the activated ability's EFFECT (after the colon),
    // followed by a draw that changes the same hand — a delta the canned
    // smoke scenario would have to guess.
    {
        rule: "effect clause",
        card: {
            oracleId: "45964368-ea9e-415f-9faf-870c7bf550d4",
            name: "Ring of Renewal",
            manaCost: "{5}",
            typeLine: "Artifact",
            oracleText:
                "{5}, {T}: Discard a card at random, then draw two cards.",
            layout: "normal",
        },
        expected: {
            name: "Ring of Renewal",
            types: ["Artifact"],
            manaCost: { X: 5 },
            oracleText:
                "{5}, {T}: Discard a card at random, then draw two cards.",
            activatedAbilities: [
                {
                    id: "ring-of-renewal-ability",
                    oracleText:
                        "{5}, {T}: Discard a card at random, then draw two cards.",
                    cost: { mana: { X: 5 }, tap: true },
                    useStack: true,
                    effects: [
                        {
                            op: "discardAtRandom",
                            player: "controller",
                            count: 1,
                        },
                        { op: "draw", player: "controller", count: 2 },
                    ],
                },
            ],
        },
    },
    // CR 701.20a — "that player reveals a card at random from their hand" on
    // a combat-damage trigger: the revealing player is the damaged player the
    // event names, a runtime binding the canned smoke scenario cannot stage.
    {
        rule: "effect clause",
        card: {
            oracleId: "d004b481-a1d5-459d-8282-76baa9d13652",
            name: "Merfolk Spy",
            manaCost: "{U}",
            typeLine: "Creature — Merfolk Rogue",
            oracleText:
                "Islandwalk (This creature can't be blocked as long as defending player controls an Island.)\nWhenever this creature deals combat damage to a player, that player reveals a card at random from their hand.",
            layout: "normal",
            power: "1",
            toughness: "1",
        },
        expected: {
            name: "Merfolk Spy",
            types: ["Creature"],
            subtypes: ["Merfolk", "Rogue"],
            manaCost: { U: 1 },
            power: 1,
            toughness: 1,
            oracleText:
                "Islandwalk (This creature can't be blocked as long as defending player controls an Island.)\nWhenever this creature deals combat damage to a player, that player reveals a card at random from their hand.",
            staticAbilities: ["islandwalk"],
            compiledTriggeredAbilities: [
                {
                    id: "merfolk-spy-trigger",
                    oracleText:
                        "Whenever this creature deals combat damage to a player, that player reveals a card at random from their hand.",
                    head: { kind: "combat-damage-to-player" },
                    effects: [
                        {
                            op: "reveal",
                            player: { ref: "$event.damagedPlayer" },
                            zone: "hand",
                            random: true,
                            bind: "$revealed",
                        },
                    ],
                },
            ],
        },
    },
    // CR 601.2c + CR 701.21a — "Choose two target creatures controlled by the
    // same player." and its sacrifice fate: the pair's controller picks one of
    // the two announced creatures (`candidates`) to sacrifice, and the other
    // (`bindOther`) is bounced. The canned scenario neither answers the
    // `choice` nor stages the bound leftover the `moveZone` reads.
    {
        rule: "effect clause",
        card: {
            oracleId: "68b038ef-71c4-4ca5-9821-57bf85831bb7",
            name: "Barrin's Spite",
            manaCost: "{2}{U}{B}",
            typeLine: "Sorcery",
            oracleText:
                "Choose two target creatures controlled by the same player. Their controller chooses and sacrifices one of them. Return the other to its owner's hand.",
            layout: "normal",
        },
        expected: {
            name: "Barrin's Spite",
            types: ["Sorcery"],
            manaCost: { X: 2, U: 1, B: 1 },
            oracleText:
                "Choose two target creatures controlled by the same player. Their controller chooses and sacrifices one of them. Return the other to its owner's hand.",
            targetRequirement: {
                type: "Creature",
                count: 2,
                sameController: true,
            },
            effects: [
                {
                    op: "choice",
                    kind: "sacrifice-permanents",
                    player: { controllerOf: { target: 0 } },
                    zone: "battlefield",
                    candidates: [{ target: 0 }, { target: 1 }],
                    count: 1,
                    prompt: "Choose which of the two creatures to sacrifice",
                    bind: "$sacrificed",
                    bindOther: "$spared",
                },
                { op: "sacrifice", permanents: { ref: "$sacrificed" } },
                { op: "moveZone", target: { ref: "$spared" }, to: "hand" },
            ],
        },
    },
    // CR 601.2c + CR 701.13a + CR 122.1 — the same pair's exile fate: the
    // spell's controller picks the one exiled (a `forEach` over the bound
    // pick) and the counters go on the other (`bindOther`), neither of which
    // the canned scenario stages.
    {
        rule: "effect clause",
        card: {
            oracleId: "bf044267-92b9-4983-964f-2bc4ecf76bce",
            name: "Cannibalize",
            manaCost: "{1}{B}",
            typeLine: "Sorcery",
            oracleText:
                "Choose two target creatures controlled by the same player. Exile one of those creatures and put two +1/+1 counters on the other.",
            layout: "normal",
        },
        expected: {
            name: "Cannibalize",
            types: ["Sorcery"],
            manaCost: { X: 1, B: 1 },
            oracleText:
                "Choose two target creatures controlled by the same player. Exile one of those creatures and put two +1/+1 counters on the other.",
            targetRequirement: {
                type: "Creature",
                count: 2,
                sameController: true,
            },
            effects: [
                {
                    op: "choice",
                    kind: "choose-permanents",
                    player: "controller",
                    zone: "battlefield",
                    zoneOwnerId: { controllerOf: { target: 0 } },
                    candidates: [{ target: 0 }, { target: 1 }],
                    count: 1,
                    prompt: "Choose which of the two creatures to exile",
                    bind: "$exiled",
                    bindOther: "$other",
                },
                {
                    op: "forEach",
                    select: { set: "bound", ref: "$exiled" },
                    effects: [{ op: "exile", target: { ref: "$each" } }],
                },
                {
                    op: "counters",
                    action: "add",
                    counter: "+1/+1",
                    target: { ref: "$other" },
                    count: 2,
                },
            ],
        },
    },
    // CR 608.2c + CR 608.2h + CR 208.1 — "If that creature had power 2 or less":
    // the gate reads the snapshot the exile-until-leaves Op binds before the
    // move (`$that1.power`), an amount the canned smoke scenario cannot plan.
    {
        rule: "that creature gate",
        card: {
            oracleId: "f76a86f3-568a-40b3-8e2c-f84db4141293",
            name: "Driftgloom Coyote",
            manaCost: "{3}{W}{W}",
            typeLine: "Creature — Elemental Coyote",
            oracleText:
                "When this creature enters, exile target creature an opponent controls until this creature leaves the battlefield. If that creature had power 2 or less, put a +1/+1 counter on this creature.",
            power: "3",
            toughness: "4",
            layout: "normal",
        },
        expected: {
            name: "Driftgloom Coyote",
            types: ["Creature"],
            subtypes: ["Elemental", "Coyote"],
            manaCost: { X: 3, W: 2 },
            power: 3,
            toughness: 4,
            oracleText:
                "When this creature enters, exile target creature an opponent controls until this creature leaves the battlefield. If that creature had power 2 or less, put a +1/+1 counter on this creature.",
            compiledTriggeredAbilities: [
                {
                    id: "driftgloom-coyote-trigger",
                    oracleText:
                        "When this creature enters, exile target creature an opponent controls until this creature leaves the battlefield. If that creature had power 2 or less, put a +1/+1 counter on this creature.",
                    head: { kind: "entered", scope: "self" },
                    targetRequirement: {
                        type: "Creature",
                        count: 1,
                        controller: "opponent",
                    },
                    effects: [
                        {
                            op: "exileWithAttachments",
                            target: { target: 0 },
                            bind: "$that1",
                        },
                        {
                            op: "if",
                            predicate: {
                                left: { ref: "$that1.power" },
                                op: "le",
                                right: 2,
                            },
                            then: [
                                {
                                    op: "counters",
                                    action: "add",
                                    counter: "+1/+1",
                                    target: { ref: "$source" },
                                    count: 1,
                                },
                            ],
                        },
                    ],
                },
                {
                    id: "driftgloom-coyote-trigger-2",
                    oracleText:
                        "When Driftgloom Coyote leaves the battlefield, return the exiled card to the battlefield under its owner's control.",
                    head: { kind: "left", scope: "self" },
                    condition: { kind: "holds-exile-bundle" },
                    effects: [{ op: "returnExiledForSource" }],
                },
            ],
        },
    },
    // CR 601.2a — "If this spell was cast from anywhere other than your hand":
    // the gated counter lands on the token the sentence before created
    // (`$that1`), which the canned smoke scenario cannot stage.
    {
        rule: "leading gate",
        card: {
            oracleId: "43a6de3e-152e-4af1-acec-53405742425c",
            name: "Otterball Antics",
            manaCost: "{1}{U}",
            typeLine: "Sorcery",
            oracleText:
                "Create a 1/1 blue and red Otter creature token with prowess. If this spell was cast from anywhere other than your hand, put a +1/+1 counter on that creature. (Whenever you cast a noncreature spell, a creature with prowess gets +1/+1 until end of turn.)\nFlashback {3}{U} (You may cast this card from your graveyard for its flashback cost. Then exile it.)",
            layout: "normal",
        },
        expected: {
            name: "Otterball Antics",
            types: ["Sorcery"],
            manaCost: { X: 1, U: 1 },
            oracleText:
                "Create a 1/1 blue and red Otter creature token with prowess. If this spell was cast from anywhere other than your hand, put a +1/+1 counter on that creature. (Whenever you cast a noncreature spell, a creature with prowess gets +1/+1 until end of turn.)\nFlashback {3}{U} (You may cast this card from your graveyard for its flashback cost. Then exile it.)",
            effects: [
                {
                    op: "createToken",
                    token: {
                        name: "Otter",
                        types: ["Creature"],
                        subtypes: ["Otter"],
                        power: 1,
                        toughness: 1,
                        colors: ["U", "R"],
                        staticAbilities: ["prowess"],
                    },
                    controller: "controller",
                    bind: "$that1",
                },
                {
                    op: "if",
                    predicate: { castNotFromZone: "hand" },
                    then: [
                        {
                            op: "counters",
                            action: "add",
                            counter: "+1/+1",
                            target: { ref: "$that1" },
                            count: 1,
                        },
                    ],
                },
            ],
            flashback: { X: 3, U: 1 },
        },
    },
    // CR 611.2a + CR 603.7a — "Return target legendary creature card from your
    // graveyard to the battlefield. That creature gains haste. Exile it at the
    // beginning of the next end step." (issue #11116): the returned card is a
    // new object (CR 400.7), so the move binds it, the grant reads the binding
    // with no duration (none printed: indefinite), and the delayed exile
    // captures it. Exhibits the "grantAbility targets a ref" form over a
    // graveyard slot and the delayed body's captured-ref exile, which the
    // canned smoke scenario cannot stage (sets/bok/black.cards.ts).
    {
        rule: "effect clause",
        card: {
            oracleId: "3ea3c681-f0ad-45a2-bc25-2813efd8d560",
            name: "Goryo's Vengeance",
            manaCost: "{1}{B}",
            typeLine: "Instant — Arcane",
            oracleText: GORYOS_VENGEANCE_TEXT,
            layout: "normal",
        },
        expected: {
            name: "Goryo's Vengeance",
            types: ["Instant"],
            subtypes: ["Arcane"],
            manaCost: { X: 1, B: 1 },
            oracleText: GORYOS_VENGEANCE_TEXT,
            effects: [
                {
                    op: "moveZone",
                    target: { target: 0 },
                    to: "battlefield",
                    bind: "$that1",
                },
                {
                    op: "grantAbility",
                    target: { ref: "$that1" },
                    ability: "haste",
                },
                {
                    op: "delayedTrigger",
                    timing: "next-end-step",
                    oracleText:
                        "Exile it at the beginning of the next end step.",
                    capture: { $captured: { ref: "$that1" } },
                    effects: [{ op: "exile", target: { ref: "$captured" } }],
                },
            ],
            targetRequirement: {
                type: "Creature",
                count: 1,
                supertypeFilter: ["Legendary"],
                zone: "graveyard",
                controller: "you",
            },
            splice: {
                subtype: "Arcane",
                cost: { mana: { X: 2, B: 1 } },
                description: "Splice onto Arcane {2}{B}",
            },
        },
    },
    // CR 611.2a + CR 603.7a — "You may put a creature card from your hand onto
    // the battlefield. That creature gains haste. Sacrifice that creature at
    // the beginning of the next end step." (issue #11116): the 0..1 pick's
    // move binds the creature it put there, read by the indefinite grant and
    // captured by the delayed sacrifice. Exhibits the "grantAbility targets a
    // ref" form with no target slot (sets/chk/red.cards.ts).
    {
        rule: "effect clause",
        card: {
            oracleId: "c207aaee-0b67-4520-ad02-2c289228be2a",
            name: "Through the Breach",
            manaCost: "{4}{R}",
            typeLine: "Instant — Arcane",
            oracleText: THROUGH_THE_BREACH_TEXT,
            layout: "normal",
        },
        expected: {
            name: "Through the Breach",
            types: ["Instant"],
            subtypes: ["Arcane"],
            manaCost: { X: 4, R: 1 },
            oracleText: THROUGH_THE_BREACH_TEXT,
            effects: [
                {
                    op: "choice",
                    kind: "choose-hand-card",
                    player: "controller",
                    zone: "hand",
                    filter: { type: "Creature" },
                    count: { min: 0, max: 1 },
                    prompt: "You may put a creature card from your hand onto the battlefield.",
                    bind: "$picked",
                },
                {
                    op: "moveZone",
                    cards: { ref: "$picked" },
                    player: "controller",
                    from: "hand",
                    to: "battlefield",
                    bind: "$that1",
                },
                {
                    op: "grantAbility",
                    target: { ref: "$that1" },
                    ability: "haste",
                },
                {
                    op: "delayedTrigger",
                    timing: "next-end-step",
                    oracleText:
                        "Sacrifice that creature at the beginning of the next end step.",
                    capture: { $captured: { ref: "$that1" } },
                    effects: [
                        { op: "sacrifice", target: { ref: "$captured" } },
                    ],
                },
            ],
            splice: {
                subtype: "Arcane",
                cost: { mana: { X: 2, R: 2 } },
                description: "Splice onto Arcane {2}{R}{R}",
            },
        },
    },
    // CR 107.3 — "Look at twice X cards from the top of your
    // library. Put X cards from among them into your hand and the rest into
    // your graveyard.": exhibits `lookDistribute` over a window SCALED from the
    // announced X and a take of X, both runtime amounts the canned smoke
    // scenario does not size.
    {
        rule: "effect clause",
        card: {
            oracleId: "db8b4869-f898-40ad-bbad-62390a02d1b1",
            name: "Stargaze",
            manaCost: "{X}{B}{B}",
            typeLine: "Sorcery",
            oracleText:
                "Look at twice X cards from the top of your library. Put X cards from among them into your hand and the rest into your graveyard. You lose X life.",
            layout: "normal",
        },
        expected: {
            name: "Stargaze",
            types: ["Sorcery"],
            manaCost: { X: "X", B: 2 },
            oracleText:
                "Look at twice X cards from the top of your library. Put X cards from among them into your hand and the rest into your graveyard. You lose X life.",
            effects: [
                {
                    op: "lookDistribute",
                    keepTo: "hand",
                    player: "controller",
                    look: { scaled: { value: { X: true }, times: 2 } },
                    take: { X: true },
                    destination: "graveyard",
                },
                {
                    op: "loseLife",
                    player: "controller",
                    amount: { X: true },
                },
            ],
        },
    },
    // CR 120.1 + CR 208.1 + CR 608.2h (issue #10361) — "Target creature you
    // control deals damage equal to its power to target creature you don't
    // control": a one-sided bite. The announced dealer is the damage SOURCE and
    // its live power the amount (`$target0.power`), a runtime read the canned
    // smoke scenario does not size.
    {
        rule: "effect clause",
        card: {
            oracleId: "6d5dc34b-3eea-4b77-8db7-94bc30b14c4c",
            name: "Rabid Bite",
            manaCost: "{1}{G}",
            typeLine: "Sorcery",
            oracleText:
                "Target creature you control deals damage equal to its power to target creature you don't control.",
            layout: "normal",
        },
        expected: {
            name: "Rabid Bite",
            types: ["Sorcery"],
            manaCost: { X: 1, G: 1 },
            oracleText:
                "Target creature you control deals damage equal to its power to target creature you don't control.",
            effects: [
                {
                    op: "dealDamage",
                    amount: { ref: "$target0.power" },
                    to: { target: 1 },
                    source: { target: 0 },
                },
            ],
            targetRequirement: {
                type: "Creature",
                count: 1,
                controller: "you",
            },
            additionalTargetRequirements: [
                { type: "Creature", count: 1, controller: "opponent" },
            ],
        },
    },
    // CR 120.1 + CR 208.1 (issue #10361) — the bite at "twice its power":
    // the dealer's live power SCALED by 2, a runtime amount the canned smoke
    // scenario does not size either.
    {
        rule: "effect clause",
        card: {
            oracleId: "efd2a4ca-1bd0-4762-a997-f099326b1746",
            name: "Polliwallop",
            manaCost: "{3}{G}",
            typeLine: "Instant",
            oracleText: POLLIWALLOP_TEXT,
            layout: "normal",
        },
        expected: {
            name: "Polliwallop",
            types: ["Instant"],
            manaCost: { X: 3, G: 1 },
            oracleText: POLLIWALLOP_TEXT,
            staticAbilities: ["affinity for frogs"],
            selfCostReduction: {
                costReduction: {
                    perCount: { X: 1 },
                    countFilter: { subtypes: "Frog" },
                },
            },
            effects: [
                {
                    op: "dealDamage",
                    amount: {
                        scaled: { value: { ref: "$target0.power" }, times: 2 },
                    },
                    to: { target: 1 },
                    source: { target: 0 },
                },
            ],
            targetRequirement: {
                type: "Creature",
                count: 1,
                controller: "you",
            },
            additionalTargetRequirements: [
                { type: "Creature", count: 1, controller: "opponent" },
            ],
        },
    },
]);
