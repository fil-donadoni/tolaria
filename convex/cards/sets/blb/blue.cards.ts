// blb (Bloomburrow) — blue cards (ADR 0043 colour split).

import {
    AURA_AFFECTS_HOST,
    CARD_TYPES,
    defineCard,
    type SpellContext,
} from "../../types";
import { giftCost, giftTriggerParts } from "../../abilities/gift";

// Azure Beastbinder — {1}{U} Creature — Rat Rogue, 1/3, vigilance (Vintage
// Cube FREE: ETB/dies/attack triggers, issue #679). "Vigilance. This creature
// can't be blocked by creatures with power 2 or greater. Whenever this
// creature attacks, up to one target artifact, creature, or planeswalker an
// opponent controls loses all abilities until your next turn. If it's a
// creature, it also has base power and toughness 2/2 until your next turn."
//
// The block restriction is a plain `staticEffects[]` predicate (CR 509.1b,
// layer system, precedent: Argothian Pixies, atq/green.cards.ts — already-shipped
// continuous-effect machinery, not a DSL Op).
//
// TARGETING (CR 603.3d): "up to one target artifact, creature, or planeswalker
// an opponent controls" is a REAL target chosen when the attack trigger is put
// on the stack — declared as a `targetRequirement` on the TriggeredAbility
// (issue #1193 machinery, `raiseTriggerTargetSelection` in gre/rules.ts), NOT a
// resolution-time `requestChoice`. That makes it subject to hexproof /
// protection / ward and fires "becomes the target of an ability" triggers,
// which the old choice-as-target workaround silently skipped. `controller:
// "opponent"` enforces "an opponent controls"; `count 0..1` = "up to one".
//
// PROTOCOL (attack-trigger ability-strip + base-P/T set — no Op skin): the
// resolve() then only applies the announced target's effect.
// `removeStaticAbilities` (predicate closure) and `setBasePT` (a computed
// value locked at resolution) are both documented "stays resolve() by
// design" primitives in the Mechanics Registry (no JSON-expressible form).
// "Until your next turn" maps to the `{ phase: "untap", player: "controller" }`
// DurationSpec (precedent: Orcish Farmer's "until its controller's next untap
// step").
// hand-tail: Whenever this creature attacks, up to one target artifact, creature, or planeswalker an opponent controls loses all abilities until your next turn. If it's a creature, it also has base power and toughness 2/2 until your next turn. (#13481)
export const azureBeastbinder = defineCard(() => ({
    id: "211af1bf-910b-41a5-b928-f378188d1871",
    name: "Azure Beastbinder",
    rarity: "rare",
    oracleText:
        "Vigilance\nThis creature can't be blocked by creatures with power 2 or greater.\nWhenever this creature attacks, up to one target artifact, creature, or planeswalker an opponent controls loses all abilities until your next turn. If it's a creature, it also has base power and toughness 2/2 until your next turn.",
    manaCost: { X: 1, U: 1 },
    types: ["Creature"],
    subtypes: ["Rat", "Rogue"],
    power: 1,
    toughness: 3,
    staticAbilities: ["vigilance"],
    staticEffects: [
        {
            kind: "block-restriction",
            id: "azure-beastbinder-no-power-2-plus",
            side: "attacker" as const,
            // CR 509.1b — can't be blocked by creatures with power 2 or greater.
            predicate: (_self, opponent) => (opponent.power ?? 0) < 2,
            oracleText:
                "Azure Beastbinder can't be blocked by creatures with power 2 or greater.",
        },
    ],
    triggerDescriptors: [
        {
            id: "azure-beastbinder-attack",
            oracleText:
                "Whenever this creature attacks, up to one target artifact, creature, or planeswalker an opponent controls loses all abilities until your next turn. If it's a creature, it also has base power and toughness 2/2 until your next turn.",
            head: { kind: "attacks", scope: "self" },
            // CR 603.3d — "up to one target artifact, creature, or planeswalker
            // an opponent controls": a real target chosen when the trigger is
            // put on the stack (not a resolution-time choice), so it is subject
            // to hexproof / protection / ward and fires "becomes the target"
            // triggers. `controller: "opponent"` = "an opponent controls";
            // `count 0..1` = "up to one".
            targetRequirement: {
                type: ["Artifact", "Creature", "Planeswalker"],
                count: { min: 0, max: 1 },
                controller: "opponent",
            },
            // NOT DSL-migratable (ADR 0045): the `setBasePT` Op (CR 613.4b,
            // issue #1318) now covers the 2/2 base set, but this closure is
            // blocked on TWO other gaps: (1) `removeStaticAbilities` has no Op
            // — the ability-stripping half; (2) the 2/2 set is CONDITIONAL on
            // the target being an opponent's CREATURE (`isCreatureTarget`, an
            // opponent-battlefield scan), which the `if` predicate grammar
            // (boolean-binding / numeric-comparison / count) can't express for
            // an announced target's card-type. Blocked on: a
            // `removeStaticAbilities` Op + a target-is-creature predicate, NOT
            // the setBasePT Op.
            resolve: (ctx: SpellContext) => {
                const target = ctx.targets[0];
                if (!target) return; // "up to one": none chosen / CR 608.2b none legal
                const targetId = target.id;
                const opponentId = ctx.allPlayerIds.find(
                    (p) => p !== ctx.controller
                );
                const isCreatureTarget = opponentId
                    ? new Set(
                          ctx.getBattlefieldIds(opponentId, {
                              types: "Creature",
                          })
                      ).has(targetId)
                    : false;
                const permanent = { type: "permanent" as const, id: targetId };
                const duration = {
                    phase: "untap" as const,
                    player: "controller" as const,
                };
                ctx.removeStaticAbilities(permanent, () => true, duration);
                if (isCreatureTarget) {
                    ctx.setBasePT(permanent, 2, 2, duration);
                }
            },
        },
    ],
}));

// Thought Shucker — {1}{U} Creature — Rat Rogue, 1/3. "Threshold — {1}{U}: Put
// a +1/+1 counter on this creature and draw a card. Activate only if there are
// seven or more cards in your graveyard and only once."
//
// Threshold is an ability word (CR 207.2c) with no rules meaning, so the
// graveyard clause lives in `activationCondition` (CR 602.1b), the Cephalid
// Coliseum shape. "Only once" is the per-object, per-ability gate CR 702.177a
// defines for exhaust (spent on `exhaustedAbilities`, cleared on re-entry,
// CR 400.7) — the same behaviour reused through `exhaust: true`, the only
// once-per-object cap the engine has; the card prints no Exhaust keyword.
// hand-tail: Threshold — {1}{U}: Put a +1/+1 counter on this creature and draw a card. Activate only if there are seven or more cards in your graveyard and only once. (#13478)
export const thoughtShucker = defineCard(() => ({
    id: "44b0d83b-cc41-4f82-892c-ef6d3293228a",
    name: "Thought Shucker",
    rarity: "common",
    oracleText:
        "Threshold — {1}{U}: Put a +1/+1 counter on this creature and draw a card. Activate only if there are seven or more cards in your graveyard and only once.",
    manaCost: { X: 1, U: 1 },
    types: ["Creature"],
    subtypes: ["Rat", "Rogue"],
    power: 1,
    toughness: 3,
    activatedAbilities: [
        {
            id: "thought-shucker-threshold",
            oracleText:
                "Threshold — {1}{U}: Put a +1/+1 counter on this creature and draw a card. Activate only if there are seven or more cards in your graveyard and only once.",
            cost: { mana: { X: 1, U: 1 } },
            useStack: true,
            // CR 602.1b — "seven or more cards in your graveyard".
            activationCondition: {
                left: {
                    count: { zone: "graveyard", controller: "controller" },
                },
                op: "ge",
                right: 7,
            },
            // "Activate only once" — see the header (CR 702.177a gate).
            exhaust: true,
            effects: [
                {
                    op: "counters",
                    action: "add",
                    counter: "+1/+1",
                    target: { ref: "$source" },
                    count: 1,
                },
                { op: "draw", player: "controller", count: 1 },
            ],
        },
    ],
}));

// Waterspout Warden — {2}{U} Creature — Frog Soldier, 3/2. "Whenever this
// creature attacks, if another creature entered the battlefield under your
// control this turn, this creature gains flying until end of turn."
//
// The intervening-if (CR 603.4) is the `controls` condition over the entry
// stamp (`enteredThisTurn`, CR 400.7) with `excludeSource` for "another": it
// is checked as the attack trigger would trigger and again as it resolves.
// It reads creatures still on the battlefield, so one that entered and then
// left does not count (the engine keeps no per-turn entry tally).
// hand-tail: Whenever this creature attacks, if another creature entered the battlefield under your control this turn, this creature gains flying until end of turn. (#13479)
export const waterspoutWarden = defineCard(() => ({
    id: "35898b39-98e2-405b-8f18-0e054bd2c29e",
    name: "Waterspout Warden",
    rarity: "common",
    oracleText:
        "Whenever this creature attacks, if another creature entered the battlefield under your control this turn, this creature gains flying until end of turn.",
    manaCost: { X: 2, U: 1 },
    types: ["Creature"],
    subtypes: ["Frog", "Soldier"],
    power: 3,
    toughness: 2,
    triggerDescriptors: [
        {
            id: "waterspout-warden-attack",
            oracleText:
                "Whenever this creature attacks, if another creature entered the battlefield under your control this turn, this creature gains flying until end of turn.",
            head: { kind: "attacks", scope: "self" },
            condition: {
                kind: "controls",
                filter: {
                    types: ["Creature"],
                    enteredThisTurn: true,
                    excludeSource: true,
                },
                atLeast: 1,
            },
            effects: [
                {
                    op: "grantAbility",
                    ability: "flying",
                    target: { ref: "$source" },
                    duration: { phase: "end-of-turn" },
                },
            ],
        },
    ],
}));

// Kitnap — {2}{U}{U} Enchantment — Aura, Gift a card (issue #13503).
//
// "Gift a card" — CR 702.174a/b: the cost half is the `giftCost` kicker
// entry, the twin "when this permanent enters, if its gift cost was paid, the
// chosen player draws a card" trigger comes from `giftTriggerParts`.
// "Enchant creature" / "You control enchanted creature." — the Control Magic
// shape (`lea/blue.cards.ts`): CR 303.4 attachment, CR 613.1b layer-2 control.
//
// "When this Aura enters, tap enchanted creature. If the gift wasn't
// promised, put three stun counters on it." — CR 603.6a entry trigger with NO
// target: the creature is named by the Aura's own text, so it is read off
// the attachment (`$host`, CR 115.10), not chosen. The tap is CR 701.26a; the
// stun counters are CR 122.1d, gated at resolution on the gift record
// (CR 702.174k: "the gift was promised" reads the cost's payment record).
// hand-tail: When this Aura enters, tap enchanted creature. If the gift wasn't promised, put three stun counters on it. (#13503)
export const kitnap = defineCard(() => {
    const gift = giftTriggerParts({ cardName: "Kitnap", kind: "card" });
    return {
        id: "085be5d1-fd85-46d1-ad39-a8aa75a06a96",
        name: "Kitnap",
        rarity: "rare",
        manaCost: { X: 2, U: 2 },
        types: ["Enchantment"],
        subtypes: ["Aura"],
        oracleText:
            "Gift a card (You may promise an opponent a gift as you cast this spell. If you do, when it enters, they draw a card.)\nEnchant creature\nWhen this Aura enters, tap enchanted creature. If the gift wasn't promised, put three stun counters on it.\nYou control enchanted creature.",
        kickers: [giftCost("card")],
        targetRequirement: { type: "Creature", count: 1 },
        staticEffects: [
            {
                kind: "control-change",
                applies: AURA_AFFECTS_HOST,
            },
        ],
        triggerDescriptors: [
            {
                id: gift.id,
                oracleText: gift.oracleText,
                head: { kind: "entered", scope: "self" },
                condition: { kind: "kicker-paid", kickerId: gift.costId },
                effects: gift.effects,
                additionalCostTwin: { keyword: "gift", costId: gift.costId },
            },
            {
                id: "kitnap-etb",
                oracleText:
                    "When this Aura enters, tap enchanted creature. If the gift wasn't promised, put three stun counters on it.",
                head: { kind: "entered", scope: "self" },
                effects: [
                    { op: "tapUntap", action: "tap", target: { ref: "$host" } },
                    {
                        op: "if",
                        predicate: {
                            left: { additionalCostPaid: gift.costId },
                            op: "eq",
                            right: 0,
                        },
                        then: [
                            {
                                op: "counters",
                                action: "add",
                                counter: "stun",
                                target: { ref: "$host" },
                                count: 3,
                            },
                        ],
                    },
                ],
            },
        ],
    };
});

// Portent of Calamity — {X}{U} Sorcery. "Reveal the top X cards of your
// library. For each card type, you may exile a card of that type from among
// them. Put the rest into your graveyard. You may cast a spell from among the
// exiled cards without paying its mana cost if you exiled four or more cards
// this way. Then put the rest of the exiled cards into your hand."
//
// One Effect Script, no resolve(): `revealAndCategorize` (CR 701.20a reveal,
// CR 205.2a one card per type, a card with several types is kept for only one
// of them) with `keepTo: "exile"` and `bind` naming the exiled cards, unkept
// ones to the graveyard. "Four or more cards exiled this way" is `setSize` of
// that binding (CR 107.3). "A spell from among" is one `choice` over the
// exiled non-lands (a land is not a spell, CR 305.1) then the free
// `castDuringResolution` (CR 608.2g — the permission lasts only for this
// resolution, and its own Cast/Decline is the "may"). The tail moves the
// bound cards STILL in exile to hand, so the one cast leaves the set on its
// own (CR 400.7).
// hand-tail: Reveal the top X cards of your library. For each card type, you may exile a card of that type from among them. Put the rest into your graveyard. You may cast a spell from among the exiled cards without paying its mana cost if you exiled four or more cards this way. Then put the rest of the exiled cards into your hand. (#13514)
export const portentOfCalamity = defineCard(() => ({
    id: "8599e2dd-9164-4da3-814f-adccef3b9497",
    name: "Portent of Calamity",
    rarity: "rare",
    oracleText:
        "Reveal the top X cards of your library. For each card type, you may exile a card of that type from among them. Put the rest into your graveyard. You may cast a spell from among the exiled cards without paying its mana cost if you exiled four or more cards this way. Then put the rest of the exiled cards into your hand.",
    manaCost: { X: "X", U: 1 },
    types: ["Sorcery"],
    effects: [
        {
            op: "revealAndCategorize",
            player: "controller",
            look: { X: true },
            reveal: "window",
            optional: true,
            destination: "graveyard",
            keepTo: "exile",
            bind: "$exiled",
            prompt: "For each card type, you may exile a card of that type.",
            categories: CARD_TYPES.map((type) => ({
                label: type,
                filter: { type },
            })),
        },
        {
            op: "if",
            predicate: {
                left: { setSize: { of: { ref: "$exiled" } } },
                op: "ge",
                right: 4,
            },
            then: [
                {
                    op: "choice",
                    kind: "choose-exile-card",
                    player: "controller",
                    zone: "exile",
                    candidates: [{ ref: "$exiled" }],
                    filter: { excludeType: "Land" },
                    count: 1,
                    prompt: "Choose a spell to cast without paying its mana cost.",
                    bind: "$free",
                },
                {
                    op: "castDuringResolution",
                    player: "controller",
                    card: { ref: "$free" },
                    source: "exile",
                    free: true,
                },
            ],
        },
        {
            op: "moveZone",
            cards: { ref: "$exiled" },
            player: "controller",
            from: "exile",
            to: "hand",
        },
    ],
}));
