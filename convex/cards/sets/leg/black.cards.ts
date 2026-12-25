// Legends (LEG) — Black (mono-B) cards, split by colour per ADR 0043.
// The registry's `import * as leg from "./sets/leg/index.cards"` resolves through
// leg/index.cards.ts. Modern Scryfall oracle text is authoritative (ADR 0004);
// generic mana is encoded as `X: n` (e.g. {3}{G}{W} → { X: 3, G: 1, W: 1 }).
// Cards are classified by the colour identity of their mana cost (CR 202.2).

import { combatPairKillResolve } from "../../abilities/triggers/combatPairKillTrigger";

import {
    defineCard,
    type DelayedTriggerDef,
    type SpellContext,
} from "../../types";

// ─────────────────────────────────────────────────────────────────────────────
// Black free tranche (#373) — every mono-black Legends card expressible with
// existing primitives (keywords, staticEffects / layer system, trigger
// factories, regeneration shields, prevention shields, reanimation, SpellContext
// methods). Data + resolve() closures only; zero engine change (ADR 0014).
//
// Cards owned by feature clusters (#369 C1–C9) are NOT here:
//   • Nether Void → C8 (cast-tax "counter unless pay" World enchantment).
//   • Cosmic Horror, Mold Demon → C7 (upkeep / ETB pay-or-sacrifice).
//   • Spirit Shackle, Takklemaggot → C5 (named counters: -0/-2, -0/-1).
//   • Wall of Shadows → C6 (can't-be-the-target-of Wall-only spells/abilities).
//   • Lesser Werewolf → C5 (-0/-1 counters on a combatant).
//
// Cards of this set not defined in this file are owned by the Oracle compiler (ADR 0137): their
// compile state and Grammar Gaps (gaps:sync) decide the work.
// ─────────────────────────────────────────────────────────────────────────────

// --- World enchantments with an upkeep trigger (CR 205.4a / 704.5m) --------

// The Abyss — {3}{B} World Enchantment. "At the beginning of each player's
// upkeep, destroy target nonartifact creature that player controls of their
// choice. It can't be regenerated." (CR 603.6a each-player upkeep trigger.)
//
// The World supertype + its SBA shipped in C2 (#379); the world rule needs no
// per-card wiring. The destroy is modelled as an active-player CHOICE rather
// than the standard ability-controller target: the Oracle's "that player ...
// of their choice" names the upkeep's active player as the chooser (overriding
// the CR 603.3d default that the ability's controller picks targets), and the
// legal pool is that player's own nonartifact creatures. `requestChoice` with
// `playerId`/`zoneOwnerId` = the scoped (active) player expresses exactly that
// — no targeted-trigger machinery (which would default the chooser to The
// Abyss's controller) is needed. If the active player controls no nonartifact
// creature the ability does nothing (CR 603.2c — no legal choice).
//
// DIVERGENCE — out of scope for the CR 603.3d targeted-trigger conversion
// (branch fix/targeted-triggers-cr-603-3d): this is a genuine chooser≠controller
// trigger the declarative `targetRequirement` machinery CANNOT express, so the
// resolve()+requestChoice is kept deliberately (not overlooked by the sweep). A
// TriggeredAbility's `targetRequirement` always parks its PendingTarget on — and
// hands priority to — the ABILITY'S CONTROLLER: `raiseTriggerTargetSelection`
// (gre/rules.ts) sets both `pendingTarget.playerId` and `priorityPlayerId` to
// `item.controllerId`, and neither TargetRequirement nor PendingTarget carries a
// chooser≠controller field. The Oracle's "that player … of their choice" makes
// the ACTIVE player the chooser, who may not be The Abyss's controller — a
// declarative targetRequirement would target the active player's creature but
// let the WRONG player pick it. `requestChoice` parked on `scopedPlayerId` (the
// active player) is the only faithful expression.
//
// RE-ASSESSED (ADR 0045 effects[] migration pass): the chooser≠controller half
// above is no longer the binding constraint — a `choice` Op's `player` field
// CAN now be `{ ref: "$event.activePlayerId" }` (the `PHASE_BEGIN` row in
// `EVENT_FIELD_REGISTRY`, ADR 0049, shipped for exactly this `scope: "each"`
// shape). The card is STILL NOT DSL-migratable, for a narrower reason: the
// `destroy` Op's `target` is an `EffectObjectSelector` (an announced slot or a
// SNAPSHOT-family `$binding`, `SNAP_ID`-indexed) — it has no `permanents`-ref
// shape reading a `choice` Op's PICKS-family binding, unlike `sacrifice`'s
// `permanents?: EffectRef`. There is no way to feed the chosen creature id into
// `destroy` declaratively. Blocked on: a picks-ref shape on `destroy` (mirroring
// `sacrifice`'s `permanents` field). Stays resolve().
export const theAbyss = defineCard(() => ({
    id: "86a27d68-3e58-4ade-976d-36381beed451",
    rarity: "rare",
    name: "The Abyss",
    oracleText:
        "At the beginning of each player's upkeep, destroy target nonartifact creature that player controls of their choice. It can't be regenerated.",
    manaCost: { X: 3, B: 1 },
    types: ["Enchantment"],
    supertypes: ["World"],
    triggerDescriptors: [
        {
            id: "the-abyss-upkeep-destroy",
            oracleText:
                "At the beginning of each player's upkeep, destroy target nonartifact creature that player controls of their choice. It can't be regenerated.",
            head: { kind: "phase", phase: "UPKEEP", scope: "each" },
            // What the body does, as the sketch the Bot and the Capability derivator
            // read; never executed.
            // Each upkeep, its player picks one of their nonartifact
            // creatures to lose: the opponent's, then its controller's own.
            aiEffects: [
                {
                    op: "choice",
                    kind: "choose-permanents",
                    player: "opponent",
                    zone: "battlefield",
                    filter: { type: "Creature", excludeType: "Artifact" },
                    count: 1,
                    prompt: "Choose a nonartifact creature you control to destroy.",
                    bind: "$victim",
                },
                {
                    op: "forEach",
                    select: { set: "bound", ref: "$victim" },
                    effects: [
                        {
                            op: "destroy",
                            target: { ref: "$each" },
                            cantBeRegenerated: true,
                        },
                    ],
                },
                {
                    op: "choice",
                    kind: "choose-permanents",
                    player: "controller",
                    zone: "battlefield",
                    filter: { type: "Creature", excludeType: "Artifact" },
                    count: 1,
                    prompt: "Choose a nonartifact creature you control to destroy.",
                    bind: "$own",
                },
                {
                    op: "forEach",
                    select: { set: "bound", ref: "$own" },
                    effects: [
                        {
                            op: "destroy",
                            target: { ref: "$each" },
                            cantBeRegenerated: true,
                        },
                    ],
                },
            ],
            resolve: (ctx, event) => {
                if (event.type !== "PHASE_BEGIN") return;
                // "That player": the player whose upkeep it is.
                const scopedPlayerId = event.activePlayerId;
                // CR 603.2c — only the active player's nonartifact creatures
                // are legal; with none, the ability resolves doing nothing.
                const candidates = ctx.getBattlefieldIds(scopedPlayerId, {
                    types: "Creature",
                    excludeTypes: "Artifact",
                });
                if (candidates.length === 0) return;
                // The active player chooses which of their nonartifact
                // creatures dies ("of their choice").
                const chosen = ctx.requestChoice({
                    playerId: scopedPlayerId,
                    choiceId: "the-abyss-destroy",
                    kind: "sacrifice-permanents",
                    zone: "battlefield",
                    zoneOwnerId: scopedPlayerId,
                    filter: { types: "Creature", excludeTypes: "Artifact" },
                    count: 1,
                    prompt: "Choose a nonartifact creature you control to destroy (The Abyss).",
                });
                if (chosen === undefined) return; // suspended on the choice
                const id = chosen[0];
                if (!id) return;
                // CR 701.19c — "It can't be regenerated."
                ctx.destroy(
                    { type: "permanent", id },
                    { cantBeRegenerated: true }
                );
            },
        },
    ],
}));

// --- Vanilla / keyword creatures (CR 702 — pure data) ---------------------

// --- Activated-ability creatures (CR 605) ----------------------------------

// Hell's Caretaker — "{T}, Sacrifice a creature: Return target creature card
// from your graveyard to the battlefield. Activate only during your upkeep."
// (CR 602.5b activation-window restriction + CR 400.7 reanimation.)
export const hellsCaretaker = defineCard(() => ({
    id: "336b3b8f-d104-4f06-ad4f-c92b8a9038ca",
    rarity: "rare",
    name: "Hell's Caretaker",
    oracleText:
        "{T}, Sacrifice a creature: Return target creature card from your graveyard to the battlefield. Activate only during your upkeep.",
    manaCost: { X: 3, B: 1 },
    types: ["Creature"],
    subtypes: ["Horror"],
    power: 1,
    toughness: 1,
    activatedAbilities: [
        {
            id: "hells-caretaker-reanimate",
            oracleText:
                "{T}, Sacrifice a creature: Return target creature card from your graveyard to the battlefield. Activate only during your upkeep.",
            cost: { tap: true, sacrificeFilter: { types: "Creature" } },
            useStack: true,
            controllerTurnOnly: true,
            activationPhaseRestriction: ["UPKEEP"],
            targetRequirement: {
                type: "Creature",
                count: 1,
                zone: "graveyard",
                controller: "you",
            },
            // Migrated resolve()→effects[] (ADR 0045, #839): return the
            // targeted graveyard creature card to the battlefield under its
            // owner's control (CR 400.7 reanimation).
            effects: [
                { op: "moveZone", target: { target: 0 }, to: "battlefield" },
            ],
        },
    ],
}));

// --- Auras (CR 303 — Enchant land) ----------------------------------------

// Blight — "Enchant land. When enchanted land becomes tapped, destroy it."
// (CR 303.4 host trigger via the tapped factory → CR 701.8 destroy.)
export const blight = defineCard(() => ({
    id: "9ca19b39-4201-463c-bd40-fbffa31c9eda",
    rarity: "uncommon",
    name: "Blight",
    oracleText: "Enchant land\nWhen enchanted land becomes tapped, destroy it.",
    manaCost: { B: 2 },
    types: ["Enchantment"],
    subtypes: ["Aura"],
    targetRequirement: { type: "Land", count: 1 },
    triggerDescriptors: [
        {
            id: "blight-destroy-land",
            oracleText: "When enchanted land becomes tapped, destroy it.",
            // CR 701.26a + CR 303.4b — the aura's own host becoming tapped.
            head: { kind: "tapped", scope: "host" },
            // "destroy it" is the ENCHANTED land (`$host`), not `$source`.
            // protocol card: the smoke sweep cannot seed an enchanted land
            // and its baseline only shrinks, so the script rides as the
            // `aiEffects` shadow, read by the Bot and the Capability rules.
            aiEffects: [{ op: "destroy", target: { ref: "$host" } }],
            resolve: (ctx) => {
                const host = ctx.getAttachedToId();
                if (host) ctx.destroy({ type: "permanent", id: host });
            },
        },
    ],
}));

// Hellfire — "Destroy all nonblack creatures. Hellfire deals X plus 3 damage to
// you, where X is the number of creatures that died this way." (CR 701.7 mass
// destroy filtered on colour + CR 614.5 count of permanents destroyed this way,
// then CR 120.1 damage to caster.)
export const hellfire = defineCard(() => ({
    id: "362f1fe9-20af-434c-9957-7a1a564d89e6",
    rarity: "rare",
    name: "Hellfire",
    oracleText:
        "Destroy all nonblack creatures. Hellfire deals X plus 3 damage to you, where X is the number of creatures that died this way.",
    manaCost: { X: 2, B: 3 },
    types: ["Sorcery"],
    // NOT DSL-migratable (ADR 0045): the damage amount is "the number of
    // creatures that DIED this way" (CR 614.5) — a tally of `ctx.destroy`'s
    // actual per-permanent outcome, not the static cardinality of a
    // declaratively-selected set. The `count` construct only counts a set's
    // size at selection time; it cannot express "how many of these were
    // actually destroyed" (a `forEach` over nonblack creatures would
    // overcount if any is indestructible or holds a regeneration shield).
    // Blocked on: no Op/predicate reads a destroy's success/failure to
    // accumulate a running total. Stays resolve().
    // What the body does, as the sketch the Bot and the Capability derivator
    // read; never executed.
    // The damage to its caster is the 3 it always deals; the X more per creature is left out.
    aiEffects: [
        {
            op: "forEach",
            select: {
                set: "permanents",
                zone: "battlefield",
                filter: { type: "Creature", excludeColor: "B" },
            },
            effects: [{ op: "destroy", target: { ref: "$each" } }],
        },
        { op: "dealDamage", amount: 3, to: { player: "controller" } },
    ],
    resolve: (ctx: SpellContext) => {
        // Colour-aware sweep: `destroyAll` doesn't populate colours, so drive
        // the destroy off the colour-aware id query (CR 202.2). "Nonblack" is
        // the set difference between all creatures and the black ones; tally
        // how many were actually put into a graveyard (CR 614.5).
        let died = 0;
        for (const pid of ctx.allPlayerIds) {
            const black = new Set(
                ctx.getBattlefieldIds(pid, {
                    types: "Creature",
                    colors: "B",
                })
            );
            for (const id of ctx.getBattlefieldIds(pid, {
                types: "Creature",
            })) {
                if (black.has(id)) continue;
                if (ctx.destroy({ type: "permanent", id })) died += 1;
            }
        }
        ctx.dealDamage({ type: "player", id: ctx.caster }, died + 3);
    },
}));

// --- Drain / burn spells ---------------------------------------------------

// Syphon Soul — "Syphon Soul deals 2 damage to each other player. You gain life
// equal to the damage dealt this way." (CR 120.1 damage to each opponent → CR
// 119.3 lifegain; 2-player so a single opponent contributes 2.)
export const syphonSoul = defineCard(() => ({
    id: "f3020304-7a39-411e-b055-3ade72b4bff8",
    rarity: "common",
    name: "Syphon Soul",
    oracleText:
        "Syphon Soul deals 2 damage to each other player. You gain life equal to the damage dealt this way.",
    manaCost: { X: 2, B: 1 },
    types: ["Sorcery"],
    // "each other player" resolves to the single opponent in this engine's
    // 2-player / solo-2-seat scope (3+ player multiplayer is out of scope):
    // 2 damage to the opponent, gain 2 life (the damage dealt this way).
    effects: [
        { op: "dealDamage", amount: 2, to: { player: "opponent" } },
        { op: "gainLife", player: "controller", amount: 2 },
    ],
}));

// Jovial Evil — "Jovial Evil deals X damage to target opponent, where X is twice
// the number of white creatures that player controls." (CR 202.2 colour count
// snapshot at resolution → CR 120.1 damage.)
export const jovialEvil = defineCard(() => ({
    id: "c993c74c-a574-423b-81c8-96b0a7a6e529",
    rarity: "rare",
    name: "Jovial Evil",
    oracleText:
        "Jovial Evil deals X damage to target opponent, where X is twice the number of white creatures that player controls.",
    manaCost: { X: 2, B: 1 },
    types: ["Sorcery"],
    targetRequirement: { type: "player", count: 1, controller: "opponent" },
    // Migrated resolve()→effects[] (ADR 0045): X = twice the count of white
    // creatures the targeted opponent controls (CR 202.2), via `count`'s
    // `times` multiplier (the same shape Price of Progress uses, exo/red.cards.ts).
    effects: [
        {
            op: "dealDamage",
            amount: {
                count: {
                    zone: "battlefield",
                    controller: { target: 0 },
                    filter: { type: "Creature", color: "W" },
                    times: 2,
                },
            },
            to: { target: 0 },
        },
    ],
}));

// --- Tricks / regeneration utility -----------------------------------------

// Touch of Darkness — "One or more target creatures become black until end of
// turn." (CR 305.7 layer-5 colour override, end-of-turn duration; variable
// target count, CR 601.2c.)
export const touchOfDarkness = defineCard(() => ({
    id: "eda7177f-1354-4008-aaaa-2c8b823ed5e9",
    rarity: "uncommon",
    name: "Touch of Darkness",
    oracleText: "One or more target creatures become black until end of turn.",
    manaCost: { B: 1 },
    types: ["Instant"],
    targetRequirement: { type: "Creature", count: { min: 1 } },
    // Migrated resolve()→effects[] (ADR 0045): `forEach { set: "targets" }`
    // iterates the variable-N announced target set (CR 601.2c), `setColor`
    // overrides each to black until end of turn (layer 5, CR 613.1e).
    effects: [
        {
            op: "forEach",
            select: { set: "targets" },
            effects: [
                {
                    op: "setColor",
                    target: { ref: "$each" },
                    colors: ["B"],
                    duration: { phase: "end-of-turn" },
                },
            ],
        },
    ],
}));

// --- Death triggers (CR 603.2) ---------------------------------------------

// Cyclopean Mummy — "When this creature dies, exile it." (CR 603.2 self death
// trigger → CR 406 exile of the card now in the graveyard.)
export const cyclopeanMummy = defineCard(() => ({
    id: "479ccc50-2d72-4adc-901e-fbd4eef2cf92",
    rarity: "common",
    name: "Cyclopean Mummy",
    oracleText: "When this creature dies, exile it.",
    manaCost: { X: 1, B: 1 },
    types: ["Creature"],
    subtypes: ["Zombie"],
    power: 2,
    toughness: 1,
    triggerDescriptors: [
        {
            id: "cyclopean-mummy-exile",
            oracleText: "When this creature dies, exile it.",
            head: { kind: "died", scope: "self" },
            // NOT DSL-migratable (ADR 0045, #839): the moveZone Op acts on an
            // announced target or the `$source` snapshot (a permanent on the
            // battlefield). This trigger acts on the DIES event's dead-creature
            // payload — a card already in the graveyard — which no Op selector
            // references. Blocked on: a moveZone selector for a leaves-the-
            // battlefield / dies-trigger object. Stays resolve().
            resolve: (ctx, event) => {
                if (event.type !== "CREATURE_DIED") return;
                // The card is in its owner's graveyard by the time the trigger
                // resolves (CR 603.10); move that exact object to exile
                // (CR 406 zone change).
                ctx.moveCardById(
                    event.creatureControllerId,
                    event.creatureInstanceId,
                    "graveyard",
                    "exile"
                );
            },
        },
    ],
}));

// Darkness — "Prevent all combat damage that would be dealt this turn."
// (CR 615 — the global combat-damage prevention used by Fog-style cards.)
export const darkness = defineCard(() => ({
    id: "53b04dab-45b7-418b-a0f0-bcf35145fc53",
    rarity: "common",
    name: "Darkness",
    oracleText: "Prevent all combat damage that would be dealt this turn.",
    manaCost: { B: 1 },
    types: ["Instant"],
    // Migrated resolve()→effects[] (ADR 0045, #845): the "all-combat" mode of
    // preventDamage is a turn-scoped global Fog (CR 615).
    effects: [{ op: "preventDamage", mode: "all-combat" }],
}));

// Cosmic Horror — {3}{B}{B}{B} 7/7 Horror, First strike. Destroy-variant of the
// upkeep tax with a self-damage rider: "At the beginning of your upkeep,
// destroy this creature unless you pay {3}{B}{B}{B}. If this creature is
// destroyed this way, it deals 7 damage to you." CR 603.6a + CR 117.3a +
// CR 701.8 destroy. The self-damage only fires on the destroy branch.
export const cosmicHorror = defineCard(() => ({
    id: "18bc6ac2-19e0-4765-852b-e303a5bb4040",
    rarity: "rare",
    name: "Cosmic Horror",
    oracleText:
        "First strike\nAt the beginning of your upkeep, destroy this creature unless you pay {3}{B}{B}{B}. If this creature is destroyed this way, it deals 7 damage to you.",
    manaCost: { X: 3, B: 3 },
    types: ["Creature"],
    subtypes: ["Horror"],
    power: 7,
    toughness: 7,
    staticAbilities: ["first strike"],
    triggerDescriptors: [
        {
            id: "cosmic-horror-upkeep",
            oracleText:
                "At the beginning of your upkeep, destroy this creature unless you pay {3}{B}{B}{B}. If this creature is destroyed this way, it deals 7 damage to you.",
            head: { kind: "phase", phase: "UPKEEP", scope: "your" },
            // NOT DSL-migratable (ADR 0045): the self-damage rider ("If this
            // creature is destroyed this way, it deals 7 damage to you") is
            // conditioned on `ctx.destroy`'s ACTUAL runtime outcome (it can be
            // prevented by an indestructible/regeneration effect from another
            // card) — the frozen `if` predicate grammar (boolean-binding /
            // numeric-comparison / picksNonEmpty / targetIsAnother /
            // picksMatchFilter) has no form that reads a `destroy` Op's
            // success/failure. Blocked on: a destroy-outcome predicate.
            // Planned-migratable if one is added; stays resolve() until then.
            resolve: (ctx) => {
                const paid = ctx.requestMayPay({
                    playerId: ctx.controller,
                    choiceId: `cosmic-horror-${ctx.sourceInstanceId}`,
                    cost: { X: 3, B: 3 },
                    prompt: "Pay {3}{B}{B}{B} or destroy Cosmic Horror?",
                });
                if (paid === undefined) return; // suspended
                if (paid) return;
                // CR 701.8 destroy; the 7-damage rider only fires if the
                // creature is actually destroyed this way (an indestructible
                // Cosmic Horror survives and deals no damage).
                const destroyed = ctx.destroy({
                    type: "permanent",
                    id: ctx.sourceInstanceId,
                });
                if (destroyed) {
                    ctx.dealDamage({ type: "player", id: ctx.controller }, 7);
                }
            },
        },
    ],
}));

// Mold Demon — {5}{B}{B} 6/6 Fungus Demon. ETB sacrifice-as-cost variant of the
// do-X-unless-you-pay family: "When this creature enters, sacrifice it unless
// you sacrifice two Swamps." Not an upkeep trigger, but the same shape — the
// "pay" is an alternate cost (sacrifice two Swamps, CR 118.3) rather than mana.
// CR 603.6a ETB + CR 701.21 sacrifice. Composes `requestMayPay` (the yes/no
// gate) + a `sacrifice-permanents` `requestChoice` for the Swamp cost.
export const moldDemon = defineCard(() => ({
    id: "649a33aa-7eac-4161-ae1a-fcbc758abccf",
    rarity: "rare",
    name: "Mold Demon",
    oracleText:
        "When this creature enters, sacrifice it unless you sacrifice two Swamps.",
    manaCost: { X: 5, B: 2 },
    types: ["Creature"],
    subtypes: ["Fungus", "Demon"],
    power: 6,
    toughness: 6,
    triggerDescriptors: [
        {
            id: "mold-demon-etb",
            oracleText:
                "When this creature enters, sacrifice it unless you sacrifice two Swamps.",
            head: { kind: "entered", scope: "self" },
            // Migrated resolve()→effects[] (ADR 0045): the unpayable-cost
            // short-circuit (CR 117.3a — fewer than two Swamps means no real
            // choice) is a `count`-vs-literal comparison predicate; the
            // pay-or-sacrifice decision composes `mayPay` + `choice(kind:
            // "sacrifice-permanents")` + `sacrifice`, the same primitives the
            // pre-migration closure called directly. Since the `then` branch
            // only runs with >=2 Swamps present, the `choice`'s exact
            // `count: 2` is always satisfiable — the closure's defensive
            // "picked.length < 2" fallback has no reachable counterpart.
            effects: [
                {
                    op: "if",
                    predicate: {
                        left: {
                            count: {
                                zone: "battlefield",
                                controller: "controller",
                                filter: { subtype: "Swamp" },
                            },
                        },
                        op: "lt",
                        right: 2,
                    },
                    then: [{ op: "sacrifice", target: { ref: "$source" } }],
                    else: [
                        {
                            op: "mayPay",
                            player: "controller",
                            prompt: "Sacrifice two Swamps to keep Mold Demon?",
                            bind: "$moldDemonAccept",
                        },
                        {
                            op: "if",
                            predicate: { binding: "$moldDemonAccept" },
                            then: [
                                {
                                    op: "choice",
                                    kind: "sacrifice-permanents",
                                    player: "controller",
                                    zone: "battlefield",
                                    filter: { subtype: "Swamp" },
                                    count: 2,
                                    prompt: "Sacrifice two Swamps.",
                                    bind: "$moldDemonSwamps",
                                },
                                {
                                    op: "sacrifice",
                                    permanents: { ref: "$moldDemonSwamps" },
                                },
                            ],
                            else: [
                                {
                                    op: "sacrifice",
                                    target: { ref: "$source" },
                                },
                            ],
                        },
                    ],
                },
            ],
        },
    ],
}));

// ═════════════════════════════════════════════════════════════════════════════
// C5 — Named counters + counter-driven triggers (#384, CR 122).
//
// The engine already stored arbitrary named counters on a permanent
// (`CardInstanceState.counters: Record<string, number>`, CR 122.1) and exposed
// the parametric `addCounter` / `removeCounter` / `getCounterCount` primitives
// (CR 122.6) — +1/+1 and -1/-1 ride this same map and remain layer-7d P/T
// modifiers (CR 613.4d) plus the -1/-1 ⇄ +1/+1 annihilation SBA (CR 704.5q).
// This cluster adds the NAMED (non-P/T) counter cards and the upkeep cycles
// that add/remove them, all composed from existing primitives:
//   • "doesn't untap if it has a [kind] counter" = a `keyword-grant` static
//     effect granting `does-not-untap` (read by the untap step, CR 502.1)
//     gated on a counter-count predicate in `applies`.
//   • upkeep add / remove a counter = `phaseTrigger({ phase: "UPKEEP" })`.
//   • counter-gated activations = `canActivate` (CR 602.5b) / `cost.removeCounter`
//     (CR 122.6).
//   • "-0/-2 counter" = a new entry in the layer-7d P/T-counter table.
//   • "the game is a draw" (Divine Intervention) = the new `ctx.drawGame()`
//     primitive (CR 104.4a).
//   • "if ~ started the turn untapped" / "if ~ dealt damage to an opponent this
//     turn" = new turn-scoped per-instance flags (CR 502.1 / 120.3).
//
// Deferred (need a primitive owned by another cluster; documented at the end of
// this section): Glyph of Delusion (tracked-by: #2227). Takklemaggot and
// All Hallow's Eve ship below it.
// ═════════════════════════════════════════════════════════════════════════════

// Spirit Shackle — {B}{B} Aura. "Whenever enchanted creature becomes tapped,
// put a -0/-2 counter on it." (CR 701.26a becomes-tapped trigger via the
// tapped-trigger factory; CR 122.1 / 613.4d the -0/-2 counter rides the layer-7d
// P/T pipeline, so the toughness drop is visible the moment the counter lands.)
export const spiritShackle = defineCard(() => ({
    id: "a30bb266-5bd1-4998-ae94-56f0f3354167",
    rarity: "common",
    name: "Spirit Shackle",
    oracleText:
        "Enchant creature\nWhenever enchanted creature becomes tapped, put a -0/-2 counter on it.",
    manaCost: { B: 2 },
    types: ["Enchantment"],
    subtypes: ["Aura"],
    targetRequirement: { type: "Creature", count: 1 },
    triggerDescriptors: [
        {
            id: "spirit-shackle-tap",
            oracleText:
                "Whenever enchanted creature becomes tapped, put a -0/-2 counter on it.",
            // CR 701.26a + CR 303.4b — the aura's own host becoming tapped.
            head: { kind: "tapped", scope: "host" },
            // NOT DSL-migratable (ADR 0045) — RE-ASSESSED: `tappedTrigger` now
            // DOES have an `effects[]` opt-in (it binds only `ctx.controller` /
            // `$source`, the Aura itself), so the stale "no effects[] site"
            // framing no longer applies. The actual blocker persists: the
            // counter target is the permanent that BECAME TAPPED (the aura's
            // host, delivered only via the trigger-event payload), which
            // `effects[]` cannot reach — `$source` resolves to the Aura, not its
            // host, and `PERMANENT_TAPPED` has no `EVENT_FIELD_REGISTRY` row
            // (ADR 0049) to read it via `{ ref: "$event.<field>" }` either.
            // Blocked on: an "attached-to"/host object selector or a
            // PERMANENT_TAPPED event-field row (same gap as Blight, above).
            // Stays resolve().
            resolve: (ctx, event) => {
                if (event.type !== "PERMANENT_TAPPED") return;
                ctx.addCounter(
                    { type: "permanent", id: event.permanentId },
                    "-0/-2",
                    1
                );
            },
        },
    ],
}));

// ─────────────────────────────────────────────────────────────────────────────
// C5 deferred — counter cards needing a primitive owned by another cluster.
// The umbrella tracker (#1213) is retired; each card now owns an issue, and two
// of its former entries turned out not to be gaps at all:
//   • Glyph of Delusion (tracked-by: #2227) — "target creature that target Wall
//     blocked this turn" needs the blocker→attacker pairing to survive past END
//     OF COMBAT (the engine records it, but combat-scoped) AND a cross-slot
//     target restriction filtering one announced slot against another's pick.
//     The named-counter half (glyph counters + does-not-untap + upkeep removal)
//     is expressible today, but neither of those is a counter feature;
//     deferred whole to avoid a partial card.
//   • Voodoo Doll (tracked-by: #2225) — its named-counter core (upkeep pin
//     accrual + end-step self-destruct-and-ping) is fully expressible, and the
//     board-derived cost primitive its "{X}{X}, {T}" activation needs DOES now
//     exist (`cost.manaEqualToCounterCount`, board-fixed and never prompted —
//     Chromatic Armor). The one residual gap is that {X}{X} is TWICE the pin
//     count and that descriptor has no multiplier. Deferred (tracked-by: #2225) until it does,
//     rather than shipping a wrong cost.
// ─────────────────────────────────────────────────────────────────────────────

// Takklemaggot — {2}{B}{B} Aura. "Enchant creature / At the beginning of the
// upkeep of enchanted creature's controller, put a -0/-1 counter on that
// creature. / When enchanted creature dies, that creature's controller chooses a
// creature that this card could enchant. If the player does, return this card to
// the battlefield under your control attached to that creature. If they don't,
// return this card to the battlefield under your control as a non-Aura
// enchantment. It loses "enchant creature" and gains "At the beginning of that
// player's upkeep, this enchantment deals 1 damage to that player.""
//
// CR 303.4f does not apply: the effect names the host (the chosen creature), so
// the Aura enters already attached through `moveZone.attachTo` and nobody is
// prompted for it. The CHOOSER is the dead creature's controller (`choice.player`,
// read off the death's last-known information, CR 603.10a), while the Aura
// returns under ITS controller's control (`controller: "controller"`).
// Declined: the Aura enters with the whole-line type replacement
// `Enchantment` / no subtype (CR 205.1a), which is also what ends
// "enchant creature" — the clause is an Aura's alone (CR 704.5m stops applying),
// so it needs no `loseAbility`. The granted upkeep trigger freezes the dead
// creature's controller when the grant is made (CR 611.2c).
// The host pool is every creature, not only the ones this Aura could enchant:
// no filter key names that legality yet (tracked-by: #14665).
// hand-tail: "When enchanted creature dies, that creature's controller chooses a creature that this card could enchant. If the player does, return this card to the battlefield under your control attached to that creature. If they don't, return this card to the battlefield under your control as a non-Aura enchantment. It loses "enchant creature" and gains "At the beginning of that player's upkeep, this enchantment deals 1 damage to that player."" (#2228)
export const takklemaggot = defineCard(() => ({
    id: "d8f49b3d-7fcb-4169-9298-cdf7a1dbe3f5",
    rarity: "uncommon",
    name: "Takklemaggot",
    oracleText:
        "Enchant creature\nAt the beginning of the upkeep of enchanted creature's controller, put a -0/-1 counter on that creature.\nWhen enchanted creature dies, that creature's controller chooses a creature that this card could enchant. If the player does, return this card to the battlefield under your control attached to that creature. If they don't, return this card to the battlefield under your control as a non-Aura enchantment. It loses \"enchant creature\" and gains \"At the beginning of that player's upkeep, this enchantment deals 1 damage to that player.\"",
    manaCost: { X: 2, B: 2 },
    types: ["Enchantment"],
    subtypes: ["Aura"],
    targetRequirement: { type: "Creature", count: 1 },
    // CR 611.2c — the template the declined branch grants (`grantedTriggeredId`).
    triggerGrantDescriptors: [
        {
            id: "takklemaggot-bound-upkeep",
            oracleText:
                "At the beginning of that player's upkeep, this enchantment deals 1 damage to that player.",
            head: {
                kind: "phase",
                phase: "UPKEEP",
                scope: { boundPlayer: "$p" },
            },
            effects: [
                { op: "dealDamage", amount: 1, to: { player: { ref: "$p" } } },
            ],
        },
    ],
    triggerDescriptors: [
        {
            id: "takklemaggot-upkeep",
            oracleText:
                "At the beginning of the upkeep of enchanted creature's controller, put a -0/-1 counter on that creature.",
            head: { kind: "phase", phase: "UPKEEP", scope: "host-controller" },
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
        {
            id: "takklemaggot-dies",
            oracleText:
                'When enchanted creature dies, that creature\'s controller chooses a creature that this card could enchant. If the player does, return this card to the battlefield under your control attached to that creature. If they don\'t, return this card to the battlefield under your control as a non-Aura enchantment. It loses "enchant creature" and gains "At the beginning of that player\'s upkeep, this enchantment deals 1 damage to that player."',
            head: { kind: "died", scope: "host" },
            effects: [
                {
                    op: "choice",
                    kind: "choose-permanents",
                    zone: "battlefield",
                    player: { ref: "$event.controllerId" },
                    allControllers: true,
                    filter: { type: "Creature" },
                    count: { min: 0, max: 1 },
                    prompt: "Choose a creature for Takklemaggot to enchant",
                    bind: "$newHost",
                },
                {
                    op: "if",
                    predicate: { picksNonEmpty: { ref: "$newHost" } },
                    // A `choice` binds PICKS, not an object snapshot: iterate
                    // the (single) pick so `$each` names the host.
                    then: [
                        {
                            op: "forEach",
                            select: { set: "bound", ref: "$newHost" },
                            effects: [
                                {
                                    op: "moveZone",
                                    target: { ref: "$source" },
                                    from: "graveyard",
                                    to: "battlefield",
                                    controller: "controller",
                                    attachTo: { ref: "$each" },
                                },
                            ],
                        },
                    ],
                    else: [
                        {
                            op: "moveZone",
                            target: { ref: "$source" },
                            from: "graveyard",
                            to: "battlefield",
                            controller: "controller",
                            entersAs: { types: ["Enchantment"], subtypes: [] },
                            bind: "$returned",
                        },
                        {
                            op: "grantAbility",
                            target: { ref: "$returned" },
                            grantedTriggeredId: "takklemaggot-bound-upkeep",
                            capture: { $p: { ref: "$event.controllerId" } },
                        },
                    ],
                },
            ],
        },
    ],
}));

// All Hallow's Eve — {2}{B}{B} Sorcery. A card that waits in exile carrying
// counters, ticked by its own upkeep trigger from there. CR 608.2n's
// graveyard default is replaced by the spell's own last instruction:
// `exileSelf { withCounters }` puts the card into exile as a NEW object
// (CR 400.7) with the two scream counters on it (CR 122.1), so CR 122.2 never
// strips them. CR 113.6b — the trigger states the zone it functions in
// (`zone: "exile"`), so `collectTriggers` scans its owner's exile for it, and
// `$source` is the exiled card. CR 603.4 — the intervening-if reads the LIVE
// exile pile both when the upkeep begins and as the ability resolves
// (`exiledCardCounterCount`): a card that has left exile, or carries no
// scream counter, does nothing. At zero the card goes to its owner's
// graveyard and every player's creature cards return in ONE batch
// (`forEach { set: "graveyard" } simultaneous`, Twilight's Call's idiom), each
// under its owner's control. Not Suspend (CR 702.62): no time counters, no
// cast from exile, and the `suspend` registry row stays `planned`.
// hand-tail: "Exile {self} with two scream counters on it." (#2226)
// hand-tail: "At the beginning of your upkeep, if this card is exiled with a scream counter on it, remove a scream counter from it. If there are no more scream counters on it, put it into your graveyard and each player returns all creature cards from their graveyard to the battlefield." (#2226)
export const allHallowsEve = defineCard(() => ({
    id: "18787a2d-6688-47e9-94bc-ccf229df823f",
    rarity: "rare",
    name: "All Hallow's Eve",
    oracleText:
        "Exile All Hallow's Eve with two scream counters on it.\nAt the beginning of your upkeep, if this card is exiled with a scream counter on it, remove a scream counter from it. If there are no more scream counters on it, put it into your graveyard and each player returns all creature cards from their graveyard to the battlefield.",
    manaCost: { X: 2, B: 2 },
    types: ["Sorcery"],
    effects: [{ op: "exileSelf", withCounters: { scream: 2 } }],
    triggerDescriptors: [
        {
            id: "all-hallows-eve-scream",
            oracleText:
                "At the beginning of your upkeep, if this card is exiled with a scream counter on it, remove a scream counter from it. If there are no more scream counters on it, put it into your graveyard and each player returns all creature cards from their graveyard to the battlefield.",
            head: { kind: "phase", phase: "UPKEEP", scope: "your" },
            zone: "exile",
            condition: {
                kind: "self-exiled-with-counter",
                counterType: "scream",
            },
            effects: [
                {
                    op: "counters",
                    action: "remove",
                    counter: "scream",
                    target: { ref: "$source" },
                    count: 1,
                },
                {
                    op: "if",
                    predicate: {
                        left: {
                            counters: {
                                of: { ref: "$source" },
                                type: "scream",
                            },
                        },
                        // "no more scream counters" — a literal is a
                        // positive int, so zero is "fewer than one".
                        op: "lt",
                        right: 1,
                    },
                    then: [
                        {
                            op: "moveZone",
                            target: { ref: "$source" },
                            to: "graveyard",
                        },
                        {
                            op: "forEach",
                            select: {
                                set: "graveyard",
                                filter: { type: "Creature" },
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
            ],
        },
    ],
}));

// Pit Scorpion — {2}{B} Creature — Scorpion 1/1. "Whenever this creature deals
// damage to a player, that player gets a poison counter." (modern Oracle, ADR
// 0004). CR 120.3 damage to a player, combat or not, so `damageDealtTrigger`
// carries a player target with NO `isCombat` constraint; "a player" is ANY
// player, its own controller included (`relation: "any"`). CR 122.1f / 704.5c:
// the `addPlayerCounter` Op adds the poison counter to the damaged player read
// off the event (`$event.damagedPlayer`) and the ten-poison loss is the global
// SBA. ONE counter per damage event whatever its amount. This is a plain
// triggered ability, not the Poisonous keyword (CR 702.70).
export const pitScorpion = defineCard(() => ({
    id: "cc564f84-0d6e-4e09-a58d-a694d918cf12",
    rarity: "common",
    name: "Pit Scorpion",
    oracleText:
        "Whenever this creature deals damage to a player, that player gets a poison counter.",
    manaCost: { X: 2, B: 1 },
    types: ["Creature"],
    subtypes: ["Scorpion"],
    power: 1,
    toughness: 1,
    triggerDescriptors: [
        {
            id: "pit-scorpion-poison",
            oracleText:
                "Whenever this creature deals damage to a player, that player gets a poison counter.",
            // CR 120.3 — damage to any player, combat or not.
            head: { kind: "damage-dealt", source: "self", recipient: "player" },
            effects: [
                {
                    op: "addPlayerCounter",
                    player: { ref: "$event.damagedPlayer" },
                    counter: "poison",
                    amount: 1,
                },
            ],
        },
    ],
}));

// ─────────────────────────────────────────────────────────────────────────────
// C8 — Cast-tax "counter unless pay" World enchantments (#385)
//
// Two World enchantments (CR 205.4 World supertype; the world rule SBA shipped
// in C2, #379) that tax every relevant spell as it is cast: a triggered ability
// (CR 603.2 / 601.2i "whenever a player casts a spell") goes on the stack ABOVE
// the cast spell, and on resolution the spell's controller MAY pay a tax
// (CR 117.3a) — paying lets the spell remain on the stack and resolve normally,
// declining (or being unable to pay) counters it (CR 701.6a).
//
// ZERO engine change — this is the SAME composition Force Spike already uses
// (counter target spell unless its controller pays {1}), only fired from a
// SPELL_CAST trigger instead of a targeted instant:
//   spellCastTrigger (CR 601.2i) → ctx.requestMayPay (CR 117.3a, the C7
//   pending-may-pay → submitMayPay path) → ctx.counter on decline (CR 701.6a).
// No new SpellContext primitive, no new GameState field: the pay choice rides
// the existing `pendingChoices` may-pay queue, so serialization is untouched.
//
// Cards shipped here:
//   • Nether Void — "Whenever a player casts a spell, counter it unless that
//     player pays {3}." Flat {3} on every spell, any caster.
//   • In the Eye of Chaos — "Whenever a player casts an instant spell, counter
//     it unless that player pays {X}, where X is its mana value." Restricted to
//     instants; the tax is the cast spell's mana value, read at resolution from
//     the still-on-stack spell (CR 202.3 / 601.2b — getManaValue folds in the
//     chosen X), so an X spell taxes by its total cost on the stack.
//
// NOT a self-counter loop: the trigger filters by spell type, and neither
// enchantment is an instant (In the Eye of Chaos) nor — being a permanent
// already resolved onto the battlefield — on the stack when it fires.
// ─────────────────────────────────────────────────────────────────────────────

// Nether Void — {3}{B} World Enchantment. "Whenever a player casts a spell,
// counter it unless that player pays {3}." (CR 601.2i cast trigger → CR 117.3a
// may-pay billed to the spell's controller → CR 701.6a counter on decline.)
export const netherVoid = defineCard(() => ({
    id: "2e72f8cb-5bc3-4711-9b7c-a6eea9a0beaf",
    rarity: "rare",
    name: "Nether Void",
    oracleText:
        "Whenever a player casts a spell, counter it unless that player pays {3}.",
    manaCost: { X: 3, B: 1 },
    types: ["Enchantment"],
    supertypes: ["World"],
    triggerDescriptors: [
        {
            id: "nether-void-tax",
            oracleText:
                "Whenever a player casts a spell, counter it unless that player pays {3}.",
            head: { kind: "spell-cast", scope: "any" },
            // NOT DSL-migratable (ADR 0045): the ability must counter and bill
            // the tax to THE SPELL THAT CAUSED THIS TRIGGER, but a SPELL_CAST
            // trigger has no target-announcement mechanism naming that spell
            // (unlike Ward's `spellTargetsSelfSource` machinery, which is wired
            // to BECAME_TARGET, not SPELL_CAST) and `SPELL_CAST` has no
            // `EVENT_FIELD_REGISTRY` row (ADR 0049) to read `spell.instanceId` /
            // `spell.casterId` via `{ ref: "$event.<field>" }` either — both
            // `mayPay`'s `player` and `counter`'s `target` need exactly that.
            // Blocked on: a SPELL_CAST event-field row (or an equivalent
            // targeting mechanism) for the causing spell. Stays resolve().
            resolve: (ctx, event) => {
                if (event.type !== "SPELL_CAST") return;
                // CR 117.3a — the spell's controller may pay {3} to keep it;
                // declining (or being unable to pay) counters it (CR 701.6a).
                const paid = ctx.requestMayPay({
                    playerId: event.casterId,
                    choiceId: `nether-void-pay-${event.spellInstanceId}`,
                    cost: { X: 3 },
                    prompt: "Pay {3} or your spell is countered (Nether Void)?",
                });
                if (paid === undefined) return; // suspended on the may-pay
                if (!paid)
                    ctx.counter({ type: "spell", id: event.spellInstanceId });
            },
        },
    ],
}));

// ─────────────────────────────────────────────────────────────────────────────
// Dynamic base-P/T set (layer 7b) with a stated duration (#487, CR 613.4b)
// ─────────────────────────────────────────────────────────────────────────────
//
// Both cards drive a layer-7b *set* (`ctx.setBasePT`) whose value is computed
// at resolution time and LOCKED thereafter (CR 611.2 — the value of "1 plus the
// number of creature cards in your graveyard" / "target creature's P/T" is read
// once when the ability resolves, not continuously recomputed). The set sits in
// sublayer 7b, so later +1/+1 counters (7c) and pump (7d) still stack on top
// (CR 613.4 ordering; see `evaluateLayer` in gre/layers.ts).
//
//   • Wall of Tombstones — INDEFINITE set (no expiry boundary). `setBasePT`
//     with `"indefinite"` pushes a `temporaryPTSet` entry that the cleanup tick
//     never purges; it persists until the source leaves or a later set wins.
//   • Halfdane — set scoped to "until your next upkeep": a `DurationSpec`
//     `{ phase: "upkeep", player: "controller" }`. `tickAllDurations` purges the
//     entry as the controller's NEXT upkeep begins (CR 500.2), reverting the P/T
//     to printed before that upkeep's own trigger re-fires.

// Wall of Tombstones — {1}{B} 0/1 Wall with Defender. "At the beginning of your
// upkeep, change this creature's base toughness to 1 plus the number of creature
// cards in your graveyard." The effect lasts indefinitely (CR 613.4b).
export const wallOfTombstones = defineCard(() => ({
    id: "55da1e86-fe18-486a-b510-f941e6f6e378",
    rarity: "uncommon",
    name: "Wall of Tombstones",
    oracleText:
        "Defender (This creature can't attack.)\nAt the beginning of your upkeep, change this creature's base toughness to 1 plus the number of creature cards in your graveyard. (This effect lasts indefinitely.)",
    manaCost: { X: 1, B: 1 },
    types: ["Creature"],
    subtypes: ["Wall"],
    power: 0,
    toughness: 1,
    staticAbilities: ["defender"],
    triggerDescriptors: [
        {
            id: "wall-of-tombstones-set-toughness",
            oracleText:
                "At the beginning of your upkeep, change this creature's base toughness to 1 plus the number of creature cards in your graveyard.",
            head: { kind: "phase", phase: "UPKEEP", scope: "your" },
            // NOT DSL-migratable (ADR 0045): the `setBasePT` Op (CR 613.4b layer
            // 7b, issue #1318) now ships, BUT it takes a LITERAL toughness. This
            // sets base toughness to "1 PLUS the number of creature cards in the
            // graveyard" — the `EffectValue` grammar is literal / bound-ref /
            // count with only `count`'s fixed `times` MULTIPLIER, no addition of
            // a literal offset to a count. Blocked on: an additive-count value
            // construct, NOT the setBasePT Op. Stays resolve().
            resolve: (ctx) => {
                // CR 611.2 — the count is read once, at resolution, and the
                // resulting set value is locked (it does NOT track the
                // graveyard afterwards).
                const creatureCards = ctx
                    .getGraveyardCards(ctx.controller)
                    .filter((c) => c.types.includes("Creature")).length;
                ctx.setBasePT(
                    { type: "permanent", id: ctx.sourceInstanceId },
                    undefined, // power untouched
                    1 + creatureCards, // 1 + creature cards in graveyard
                    "indefinite"
                );
            },
            // For the readers of scripts, written as a pump by the count
            // the closure sets the base toughness from.
            aiEffects: [
                {
                    op: "pump",
                    target: { ref: "$source" },
                    power: 0,
                    toughness: {
                        count: {
                            zone: "graveyard",
                            controller: "controller",
                            filter: { type: "Creature" },
                        },
                    },
                    duration: { phase: "end-of-turn" },
                },
            ],
        },
    ],
}));

// --- Combat-kill pattern with colour / direction gates (#2124) ---------------

// Abomination — {3}{B}{B} 2/6. "Whenever this creature blocks or becomes
// blocked by a green or white creature, destroy that creature at end of
// combat." (CR 509.1h combat pairing, CR 511.1 end-of-combat step.) The gate
// reads the OTHER creature's live layer-5 colours (CR 202.2, CR 613) captured on
// the BLOCKERS_CONFIRMED event, never a state lookup.
const ABOMINATION_ID = "a69e2cf8-5ecb-485a-92a2-b4e0a7959f1f";

/** CR 603.7a + CR 701.8 — the delayed end-of-combat destroy a combat-kill
 *  trigger schedules on the OTHER creature in the pair
 *  (`combatPairKillResolve`), keyed by `id`. */
function endOfCombatDestroy(id: string): DelayedTriggerDef {
    return {
        id,
        oracleText: "Destroy that creature at end of combat.",
        timing: "next-end-of-combat",
        effects: [{ op: "destroy", target: { ref: "$targetId" } }],
    };
}

// compiler-gap: "Whenever this creature blocks or becomes blocked by a green or white creature, destroy that creature at end of combat." (#1009)
export const abomination = defineCard(() => ({
    id: ABOMINATION_ID,
    rarity: "uncommon",
    name: "Abomination",
    oracleText:
        "Whenever this creature blocks or becomes blocked by a green or white creature, destroy that creature at end of combat.",
    manaCost: { X: 3, B: 2 },
    types: ["Creature"],
    subtypes: ["Horror"],
    power: 2,
    toughness: 6,
    triggerDescriptors: [
        {
            id: "abomination-combat-kill",
            oracleText:
                "Whenever this creature blocks or becomes blocked by a green or white creature, destroy that creature at end of combat.",
            // CR 509.3b / 509.3d — every pair the source is in, on either
            // side, when the creature on the other side is green or white
            // (read off the pair event's colour snapshot).
            head: {
                kind: "blocks-or-becomes-blocked",
                perPair: true,
                objectFilter: { colors: ["G", "W"] },
            },
            // AI-only shadow (never executed): the paired creature is
            // destroyed.
            aiEffects: [{ op: "destroy", target: { ref: "$event.blockerId" } }],
            // protocol card: the creature to destroy is the OTHER side of the
            // pair the event names, captured into a delayed trigger
            // (CR 603.7a) the card declares beside it.
            resolve: combatPairKillResolve({
                cardId: ABOMINATION_ID,
                delayedTriggerId: "abomination-destroy",
                combatant: "self",
            }),
        },
    ],
    delayedTriggers: [endOfCombatDestroy("abomination-destroy")],
}));

// Infernal Medusa — {3}{B}{B} 2/4. TWO Oracle lines, so TWO triggered
// abilities (CR 603.2), each firing on its own direction only (CR 509.1h):
//   • "Whenever this creature blocks a creature, destroy that creature at end
//     of combat." — the OTHER creature is the attacker; no further gate.
//   • "Whenever this creature becomes blocked by a non-Wall creature, destroy
//     that creature at end of combat." — the OTHER creature is a blocker, and
//     the non-Wall gate applies to this line ONLY (a Wall it blocks still dies).
const INFERNAL_MEDUSA_ID = "26a5333f-2761-42b8-ae8b-1d360b109daf";

// compiler-gap: "Whenever this creature blocks a creature, destroy that creature at end of combat." (#1009)
// compiler-gap: "Whenever this creature becomes blocked by a non-Wall creature, destroy that creature at end of combat." (#1009)
export const infernalMedusa = defineCard(() => ({
    id: INFERNAL_MEDUSA_ID,
    rarity: "uncommon",
    name: "Infernal Medusa",
    oracleText:
        "Whenever this creature blocks a creature, destroy that creature at end of combat.\nWhenever this creature becomes blocked by a non-Wall creature, destroy that creature at end of combat.",
    manaCost: { X: 3, B: 2 },
    types: ["Creature"],
    subtypes: ["Gorgon"],
    power: 2,
    toughness: 4,
    triggerDescriptors: [
        {
            id: "infernal-medusa-blocks",
            oracleText:
                "Whenever this creature blocks a creature, destroy that creature at end of combat.",
            // CR 509.3b — one firing per creature the source blocks.
            head: { kind: "blocks", perPair: true },
            // AI-only shadow (never executed): the blocked attacker is
            // destroyed.
            aiEffects: [{ op: "destroy", target: { ref: "$event.blockerId" } }],
            // protocol card: the attacker to destroy is the OTHER side of the
            // pair the event names, captured into a delayed trigger
            // (CR 603.7a) the card declares beside it.
            resolve: combatPairKillResolve({
                cardId: INFERNAL_MEDUSA_ID,
                delayedTriggerId: "infernal-medusa-blocks-destroy",
                combatant: "self",
            }),
        },
        {
            id: "infernal-medusa-blocked",
            oracleText:
                "Whenever this creature becomes blocked by a non-Wall creature, destroy that creature at end of combat.",
            // CR 509.3d — one firing per creature blocking the source, when
            // that blocker is not a Wall (read off the pair event's type-line
            // snapshot).
            head: {
                kind: "becomes-blocked",
                perPair: true,
                objectFilter: { excludeSubtypes: "Wall" },
            },
            // AI-only shadow (never executed): the blocker is destroyed.
            aiEffects: [{ op: "destroy", target: { ref: "$event.blockerId" } }],
            // protocol card: the blocker to destroy is the OTHER side of the
            // pair the event names, captured into a delayed trigger
            // (CR 603.7a) the card declares beside it.
            resolve: combatPairKillResolve({
                cardId: INFERNAL_MEDUSA_ID,
                delayedTriggerId: "infernal-medusa-blocked-destroy",
                combatant: "self",
            }),
        },
    ],
    delayedTriggers: [
        endOfCombatDestroy("infernal-medusa-blocks-destroy"),
        endOfCombatDestroy("infernal-medusa-blocked-destroy"),
    ],
}));

// Vampire Bats — {B} 0/1. "Flying. {B}: This creature gets +1/+0 until end of
// turn. Activate no more than twice each turn." (CR 702.9 flying, CR 602.5
// activation cap.) The cap is the declarative `maxActivationsPerTurn: 2`,
// exactly as Phyrexian Battleflies (inv/black.cards.ts).
export const vampireBats = defineCard(() => ({
    id: "6a6a6f50-7b86-461e-80a7-e35d0e7cf52f",
    rarity: "common",
    name: "Vampire Bats",
    oracleText:
        "Flying\n{B}: This creature gets +1/+0 until end of turn. Activate no more than twice each turn.",
    manaCost: { B: 1 },
    types: ["Creature"],
    subtypes: ["Bat"],
    power: 0,
    toughness: 1,
    staticAbilities: ["flying"],
    activatedAbilities: [
        {
            id: "vampire-bats-pump",
            oracleText:
                "{B}: This creature gets +1/+0 until end of turn. Activate no more than twice each turn.",
            cost: { mana: { B: 1 } },
            useStack: true,
            maxActivationsPerTurn: 2,
            effects: [
                {
                    op: "pump",
                    target: { ref: "$source" },
                    power: 1,
                    toughness: 0,
                    duration: { phase: "end-of-turn" },
                },
            ],
        },
    ],
}));
