// blb (Bloomburrow) — blue cards (ADR 0043 colour split).

import { defineCard, type SpellContext } from "../../types";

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
