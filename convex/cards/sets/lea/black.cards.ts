// Limited Edition Alpha (LEA), the base set of Magic, split by colour per
// ADR 0043. Every entry is a CardDefinition — LEA is the root set whose cards
// later editions (LEB, 2ED, 3ED, …) reprint via CardPrint, resolving printId →
// definitionId → the shared LEA definition (ADR 0014). Modern Scryfall oracle
// text is authoritative (ADR 0004). Generic mana is encoded as `X: n`
// (e.g. {2}{R} → { X: 2, R: 1 }). Cards are classified by the colour identity
// of their mana cost (CR 202.2); lands and artifacts (no coloured cost) live in
// colorless.ts.

import type { SpellContext, TargetSelection } from "../../types";
import {
    defineCard,
    AURA_AFFECTS_HOST,
    EFFECT_AFFECTS_SELF,
} from "../../types";
import { makeLace } from "./white.cards";
import { announceResolveTimeCastTargets } from "../../../gre/effects/resolveTimeCastTargets";

// Animate Dead — "Enchant creature card in a graveyard. Return enchanted
// creature card to the battlefield under your control and attach Animate Dead
// to it. When Animate Dead leaves the battlefield, that creature's controller
// sacrifices it. Enchanted creature gets -1/-0." (CR 303.4i graveyard-target
// aura, CR 603.10 LTB-trigger last-known-info.) Implementation:
//
//  - targetRequirement zone:"graveyard" controller:"any" → caster picks a
//    Creature card in any graveyard at cast (CR 601.2c).
//  - The aura branch in `finalizeSpellResolution` detects the graveyard-card
//    target, moves the creature onto the caster's battlefield via
//    `putReanimatedOnBattlefield` (CR 400.7), then attaches Animate Dead.
//  - staticEffect pt-buff -1/0 with `AURA_AFFECTS_HOST` predicate applies the
//    -1/-0 to the reanimated creature (CR 611 layer 7c).
//  - triggeredAbility on PERMANENT_LEFT (self) fires when this Aura departs
//    (destroy / exile / return-to-hand). It reads `attachedToBeforeLeave` from
//    the event (CR 603.10) and calls `sacrifice` on the host. If the host has
//    already left the battlefield by then (e.g. lethal damage), sacrifice is a
//    silent no-op (CR 608.2b).
// hand-tail: When this Aura enters, if it's on the battlefield, it loses "enchant creature card in a graveyard" and gains "enchant creature put onto the battlefield with this Aura." (#10)
export const animateDead = defineCard(() => ({
    id: "8fd7861d-925f-4b4c-a4ab-60be6f43d50b",
    rarity: "uncommon",
    name: "Animate Dead",
    oracleText:
        "Enchant creature card in a graveyard\nReturn enchanted creature card to the battlefield under your control and attach Animate Dead to it.\nWhen Animate Dead leaves the battlefield, that creature's controller sacrifices it.\nEnchanted creature gets -1/-0.",
    manaCost: { X: 1, B: 1 },
    types: ["Enchantment"],
    subtypes: ["Aura"],
    targetRequirement: {
        type: "Creature",
        count: 1,
        zone: "graveyard",
        controller: "any",
    },
    // AI shadow (issue #4143, never executed): the reanimation the Aura's
    // resolution runs (`putReanimatedOnBattlefield`) — one recursion unit,
    // the counterweight to the leaves-the-battlefield sacrifice priced below.
    aiEffects: [{ op: "moveZone", target: { target: 0 }, to: "battlefield" }],
    staticEffects: [
        {
            kind: "pt-buff",
            applies: AURA_AFFECTS_HOST,
            power: -1,
            toughness: 0,
        },
    ],
    triggerDescriptors: [
        {
            id: "anim-dead-ltb",
            oracleText:
                "When Animate Dead leaves the battlefield, that creature's controller sacrifices it.",
            head: { kind: "left", scope: "self" },
            // protocol card: needs the departure's `attachedToBeforeLeave`
            // (CR 603.10a last-known information), which no `$event` field
            // row names, so an Effect Script cannot reach the host.
            // Blocked on: an `attachedToBeforeLeave` object-ref selector.
            // AI shadow (issue #4143, never executed): the host's sacrifice
            // when the Aura departs — a cost the permanent's controller pays
            // (a non-announced ref prices as `self-cost`).
            aiEffects: [{ op: "sacrifice", target: { ref: "$source" } }],
            resolve: (ctx, event) => {
                if (event.type !== "PERMANENT_LEFT") return;
                const hostId = event.attachedToBeforeLeave;
                if (!hostId) return;
                ctx.sacrifice(hostId);
            },
        },
    ],
}));

// Out of scope — see ADR 0010
// export const contractFromBelow: CardDefinition = {
//     id: "9853b0ce-4763-4877-9741-f9145a3659c6",
//     name: "Contract from Below",
//     oracleText: "Remove this card from your deck before playing if you're not playing for ante.\nDiscard your hand, ante the top card of your library, then draw seven cards.",
//     manaCost: { B: 1 },
//     types: ["Sorcery"],
// };

// Cursed Land — "Enchant land. At the beginning of the upkeep of enchanted
// land's controller, Cursed Land deals 1 damage to that player." (CR 303.4
// aura attachment, 603.6a phase trigger). Same shape as Farmstead/Feedback —
// trigger fires on the host's controller's upkeep only.
export const cursedLand = defineCard(() => ({
    id: "cf5f3c61-1e54-4eea-bf82-311cfa988e6a",
    rarity: "uncommon",
    name: "Cursed Land",
    oracleText:
        "Enchant land\nAt the beginning of the upkeep of enchanted land's controller, this Aura deals 1 damage to that player.",
    manaCost: { X: 2, B: 2 },
    types: ["Enchantment"],
    subtypes: ["Aura"],
    targetRequirement: { type: "Land", count: 1 },
    triggerDescriptors: [
        {
            id: "cursed-land-upkeep",
            oracleText:
                "At the beginning of the upkeep of enchanted land's controller, Cursed Land deals 1 damage to that player.",
            // CR 303.4 / 603.6a — "that player" is the enchanted permanent's
            // CURRENT controller, read at RESOLVE time: `$host` is the implicit
            // attachment-host snapshot every ability-site script gets
            // (issue #1341), bound by `runEffectScript` on its FRESH entry from
            // the live `ctx.getAttachedToId()` link, which is the moment CR 608.2
            // fixes the ability's subject. `.controller` reads that snapshot's
            // controller slot, so a control change between the trigger firing
            // and its resolution is honoured and a later one is not.
            head: { kind: "phase", phase: "UPKEEP", scope: "host-controller" },
            effects: [
                {
                    op: "dealDamage",
                    amount: 1,
                    to: { player: { ref: "$host.controller" } },
                },
            ],
        },
    ],
}));

export const darkRitual = defineCard(() => ({
    id: "ebb6664d-23ca-456e-9916-afcd6f26aa7f",
    rarity: "common",
    name: "Dark Ritual",
    oracleText: "Add {B}{B}{B}.",
    manaCost: { B: 1 },
    types: ["Instant"],
    effects: [{ op: "addMana", mana: { B: 3 } }],
}));

// Out of scope — see ADR 0010
// export const darkpact: CardDefinition = {
//     id: "e78db688-93a2-47f5-9aa5-9158a72cd973",
//     name: "Darkpact",
//     oracleText: "Remove this card from your deck before playing if you're not playing for ante.\nYou own target card in the ante. Exchange that card with the top card of your library.",
//     manaCost: { B: 3 },
//     types: ["Sorcery"],
// };

// Deathgrip — "{B}, Sacrifice Deathgrip: Counter target green spell." (CR
// 701.6a counter, 202.2 color filter on stack target).
export const deathgrip = defineCard(() => ({
    id: "2371c126-f19a-472a-ba5f-3b1366274ea0",
    rarity: "uncommon",
    name: "Deathgrip",
    oracleText: "{B}{B}: Counter target green spell.",
    manaCost: { B: 2 },
    types: ["Enchantment"],
    activatedAbilities: [
        {
            id: "deathgrip-counter",
            oracleText: "{B}, Sacrifice Deathgrip: Counter target green spell.",
            cost: { mana: { B: 1 }, sacrifice: true },
            useStack: true,
            targetRequirement: {
                type: "spell",
                count: 1,
                colorFilter: "G",
            },
            effects: [{ op: "counter", target: { target: 0 } }],
        },
    ],
}));

export const deathlace = defineCard(() =>
    makeLace({
        id: "6ff1cefc-62cb-4525-b0c5-2b09603b4314",
        rarity: "rare",
        name: "Deathlace",
        oracleText:
            "Target spell or permanent becomes black. (Mana symbols on that permanent remain unchanged.)",
        manaCost: { B: 1 },
        color: "B",
    })
);

// Out of scope — see ADR 0010
// export const demonicAttorney: CardDefinition = {
//     id: "fd891fc6-d9d6-494e-ae65-8bea8f44b575",
//     name: "Demonic Attorney",
//     oracleText: "Remove this card from your deck before playing if you're not playing for ante.\nEach player antes the top card of their library.",
//     manaCost: { X: 1, B: 2 },
//     types: ["Sorcery"],
// };

// Demonic Hordes — "{T}: Destroy target land. At the beginning of your
// upkeep, unless you pay {B}{B}{B}, tap this creature and sacrifice a land
// of an opponent's choice." (CR 701.8 destroy, CR 603.6a phase trigger,
// CR 117.3a optional cost.) The novel piece is the cross-player choice on
// decline: the OPPONENT picks which of the controller's lands to sacrifice.
// Implemented via `requestChoice` with `zoneOwnerId: ctx.controller` —
// chooser is the opp, but the candidate set is from controller's
// battlefield.
export const demonicHordes = defineCard(() => ({
    id: "6c9bb8b1-fb79-4b99-ba09-c6e6c860de50",
    rarity: "rare",
    name: "Demonic Hordes",
    oracleText:
        "{T}: Destroy target land.\nAt the beginning of your upkeep, unless you pay {B}{B}{B}, tap this creature and sacrifice a land of an opponent's choice.",
    manaCost: { X: 3, B: 3 },
    types: ["Creature"],
    subtypes: ["Demon"],
    power: 5,
    toughness: 5,
    activatedAbilities: [
        {
            id: "demonic-hordes-destroy-land",
            oracleText: "{T}: Destroy target land.",
            cost: { tap: true },
            useStack: true,
            targetRequirement: { type: "Land", count: 1 },
            effects: [{ op: "destroy", target: { target: 0 } }],
        },
    ],
    triggerDescriptors: [
        {
            id: "demonic-hordes-upkeep",
            oracleText:
                "At the beginning of your upkeep, unless you pay {B}{B}{B}, tap this creature and sacrifice a land of an opponent's choice.",
            // Migrated resolve()→effects[] (ADR 0045): the `choice` Op's
            // `zoneOwnerId` (issue #920/#682) now exposes the cross-player
            // chooser≠owner shape `SpellContext.requestChoice` already
            // supported — `player: "opponent"` picks, `zoneOwnerId:
            // "controller"` names whose battlefield is picked from (see the
            // Op's own doc in mechanicsRegistry.ts, which cites this exact
            // card as the unblocked case).
            head: { kind: "phase", phase: "UPKEEP", scope: "your" },
            effects: [
                {
                    op: "mayPay",
                    player: "controller",
                    cost: { B: 3 },
                    prompt: "Pay {B}{B}{B} to skip Demonic Hordes's upkeep penalty?",
                    bind: "$paid",
                },
                {
                    op: "if",
                    predicate: { not: { binding: "$paid" } },
                    then: [
                        {
                            op: "tapUntap",
                            action: "tap",
                            target: { ref: "$source" },
                        },
                        {
                            op: "choice",
                            kind: "sacrifice-permanents",
                            player: "opponent",
                            zone: "battlefield",
                            zoneOwnerId: "controller",
                            filter: { type: "Land" },
                            count: 1,
                            prompt: "Demonic Hordes: choose a land to sacrifice from opponent's battlefield.",
                            bind: "$picked",
                        },
                        { op: "sacrifice", permanents: { ref: "$picked" } },
                    ],
                },
            ],
        },
    ],
}));

// Demonic Tutor — "Search your library for a card, then shuffle and put that
// card on top." (CR 701.23 for search, CR 701.24 for shuffle). Modern oracle
// text (ADR 0004) is "Search your library for a card, put it into your hand, then
// shuffle." Effect Script: search-library choice (count=1), then move the
// picked card into the caster's hand, then shuffle.
export const demonicTutor = defineCard(() => ({
    id: "711d4d54-5520-4de8-9b93-79902ed8e562",
    rarity: "uncommon",
    name: "Demonic Tutor",
    oracleText:
        "Search your library for a card, put that card into your hand, then shuffle.",
    manaCost: { X: 1, B: 1 },
    types: ["Sorcery"],
    // Migrated resolve()→effects[] (ADR 0045): the `moveZone` Op's second
    // shape (`cards` from a `choice` pick, `from: "library"`) now covers a
    // library-sourced move of a choice-picked card — the exact gap the
    // earlier NOT-DSL-migratable note on this card cited. Same shape as
    // Entomb (ody/black.cards.ts), `to: "hand"` instead of `to: "graveyard"`.
    effects: [
        {
            op: "choice",
            kind: "search-library",
            player: "controller",
            zone: "library",
            count: 1,
            prompt: "Search your library for a card.",
            bind: "$picked",
        },
        {
            op: "moveZone",
            cards: { ref: "$picked" },
            player: "controller",
            from: "library",
            to: "hand",
        },
        { op: "libraryLook", action: "shuffle", player: "controller" },
    ],
}));

// Drain Life — "Drain Life deals X damage to any target. You gain life equal
// to the damage dealt." (CR 107.3 for X, CR 120.1 for damage, CR 118.3 for
// life gain). Two SEPARATE unmodelled clauses, tracked apart because they are
// different capabilities:
//
// "Spend only black mana on X." — CR 107.3a / 601.2h: `xSpendColors: ["B"]`
// owes the announced X as {B} pips, never generic (issue #3811).
//
// DIVERGENCE (tracked-by: #974): the life-gain sub-cap — "you gain life equal
// to the damage dealt, BUT NOT MORE THAN the player's life total / the
// planeswalker's loyalty / the creature's toughness before the damage" — needs
// a damage-DEALT readback no Op surfaces; life gained is exactly X today.
// Shared with Soul Burn (`ice/black.cards.ts`), which models its own {B}-spent cap
// but drops these same three.
//
// Mana cost is {X}{1}{B} (MTGJSON LEA.json, mana value 2) — the fixed {1}
// generic pip alongside the variable {X} uses `generic` (Soul Burn's
// `{X}{2}{B}` shape, ice/black.cards.ts), found missing by the widened
// data/json conformance guard (issue tracking PR #2047's guard gap).
export const drainLife = defineCard(() => ({
    id: "5d077a49-73d4-4958-b42a-31b814e110e8",
    rarity: "common",
    name: "Drain Life",
    oracleText:
        "Spend only black mana on X.\nDrain Life deals X damage to any target. You gain life equal to the damage dealt, but not more life than the player's life total before the damage was dealt, the planeswalker's loyalty before the damage was dealt, or the creature's toughness.",
    manaCost: { X: "X", generic: 1, B: 1, xSpendColors: ["B"] },
    types: ["Sorcery"],
    targetRequirement: { type: "any", count: 1 },
    // Migrated resolve()→effects[] (ADR 0045, #852): X damage to any target
    // (CR 120.1) + gain X life (CR 118.3), both via the chosen-cost `{ X: true }`
    // value member — a thin skin over getX(). The oracle's life-gain sub-cap
    // ("not more than the target's toughness / life total …") was already
    // unmodelled in the closure (same simplification (tracked-by: #974) as Soul Burn); the migration
    // preserves that behaviour exactly (gain X).
    effects: [
        { op: "dealDamage", amount: { X: true }, to: { target: 0 } },
        { op: "gainLife", player: "controller", amount: { X: true } },
    ],
}));

// Evil Presence — "Enchant land. Enchanted land is a Swamp." (CR 305.7
// subtype replacement, CR 303.4 aura). Layer 4 subtype-set replaces the
// host's land types with ["Swamp"], which also changes its mana production
// via getBasicLandMana (Swamp → {B}); CR 305.7 also strips every ability the
// land's rules text generates — the layer-6 ability-loss beside it, the shape
// the compiler lowers this line to (issue #10513).
export const evilPresence = defineCard(() => ({
    id: "0551d66e-8cd4-48f0-aa17-15f26be9d85f",
    rarity: "uncommon",
    name: "Evil Presence",
    oracleText: "Enchant land\nEnchanted land is a Swamp.",
    manaCost: { B: 1 },
    types: ["Enchantment"],
    subtypes: ["Aura"],
    targetRequirement: { type: "Land", count: 1 },
    staticEffects: [
        { kind: "ability-loss", applies: AURA_AFFECTS_HOST },
        {
            kind: "subtype-set",
            applies: AURA_AFFECTS_HOST,
            subtypes: ["Swamp"],
        },
    ],
}));

// Fear — "Enchant creature. Enchanted creature has fear (it can't be blocked
// except by artifact creatures and/or black creatures)." (CR 303.4 aura,
// 702.36b fear). Granted as `fear` keyword on the host; the combat validator
// enforces the artifact-or-black blocker check.
export const fear = defineCard(() => ({
    id: "0cd927be-e63f-4371-a1d8-7a0489cb187e",
    rarity: "common",
    name: "Fear",
    oracleText:
        "Enchant creature (Target a creature as you cast this. This card enters attached to that creature.)\nEnchanted creature has fear. (It can't be blocked except by artifact creatures and/or black creatures.)",
    manaCost: { B: 2 },
    types: ["Enchantment"],
    subtypes: ["Aura"],
    targetRequirement: { type: "Creature", count: 1 },
    staticEffects: [
        {
            kind: "keyword-grant",
            applies: AURA_AFFECTS_HOST,
            keyword: "fear",
        },
    ],
}));

// Howl from Beyond — "Target creature gets +X/+0 until end of turn." (CR 107.3
// X cost, 611.1 temp P/T mod). Single-target pump scaled by paid X.
export const howlFromBeyond = defineCard(() => ({
    id: "67ec17e1-174b-4d07-a27f-91a333c4b2fb",
    rarity: "common",
    name: "Howl from Beyond",
    oracleText: "Target creature gets +X/+0 until end of turn.",
    manaCost: { X: "X", B: 1 },
    types: ["Instant"],
    targetRequirement: { type: "Creature", count: 1 },
    // Migrated resolve()→effects[] (ADR 0045, #852): +X/+0 until end of turn
    // (CR 611.1) via the `pump` Op with a chosen-cost `{ X: true }` power amount.
    // A non-permanent target is skipped by the executor (CR 608.2b).
    effects: [
        {
            op: "pump",
            target: { target: 0 },
            power: { X: true },
            toughness: 0,
            duration: { phase: "end-of-turn" },
        },
    ],
}));

// Hypnotic Specter — CR 603 triggered ability on combat/spell damage to an
// opponent. The random discard uses the game's seeded PRNG (CR 701.9a).
export const hypnoticSpecter = defineCard(() => ({
    id: "b43b900f-2d9b-442b-9699-058483604ec9",
    rarity: "uncommon",
    name: "Hypnotic Specter",
    oracleText:
        "Flying\nWhenever this creature deals damage to an opponent, that player discards a card at random.",
    manaCost: { X: 1, B: 2 },
    types: ["Creature"],
    subtypes: ["Specter"],
    power: 2,
    toughness: 2,
    staticAbilities: ["flying"],
    triggerDescriptors: [
        {
            id: "hypnotic-specter-discard",
            oracleText:
                "Whenever Hypnotic Specter deals damage to an opponent, that player discards a card at random.",
            head: {
                kind: "damage-dealt",
                source: "self",
                recipient: "opponent",
            },
            // "That player" is the damaged player the firing event names
            // (`$event.damagedPlayer`, CR 120.3).
            effects: [
                {
                    op: "discardAtRandom",
                    player: { ref: "$event.damagedPlayer" },
                    count: 1,
                },
            ],
        },
    ],
}));

// Lich — multi-replacement enchantment that turns its controller's life
// total into a draw-engine and a sacrifice-engine. CR-faithful clauses:
//
//   1. ETB: lose life equal to current life (CR 614.1 "as ~ enters" is
//      modeled here as a PERMANENT_ENTERED trigger that immediately calls
//      `loseLife`; the lose drops the player to 0, then the lose-game
//      replacement below protects them).
//   2. Lose-game replacement (CR 614 / 104.3): the controller doesn't lose
//      from `life-zero`. Consumed in `checkGameOverSBA`.
//   3. Lifegain replacement (CR 614): "if you would gain life, draw that
//      many cards instead." Consumes the gainLife event and calls
//      `drawCards` via the apply ctx.
//   4. Damage trigger (CR 603): "whenever you're dealt damage, sacrifice
//      that many nontoken permanents. If you can't, you lose the game."
//      Counts non-token permanents controlled by Lich's controller
//      (excluding Lich itself, CR 701.21) and sacrifices that many; falls
//      back to a forced loss via `ctx.loseGame` when the supply runs out.
//   5. LTB trigger (CR 603): when Lich is put into a graveyard from the
//      battlefield, controller loses the game outright. Fires after Lich
//      has left play so its own lose-game replacement no longer protects.
//
// Scope notes: the sacrifice choice is deterministic (battlefield-order
// non-token, non-Lich) rather than player-driven — CR 701.21 says the
// controller picks, but mid-trigger choice requires a richer pendingChoices
// integration than this wave. Documented limitation.
export const lich = defineCard(() => ({
    id: "4250caec-0e37-41be-9ec4-8938deb5f0d0",
    rarity: "rare",
    name: "Lich",
    oracleText:
        "As this enchantment enters, you lose life equal to your life total.\nYou don't lose the game for having 0 or less life.\nIf you would gain life, draw that many cards instead.\nWhenever you're dealt damage, sacrifice that many nontoken permanents. If you can't, you lose the game.\nWhen this enchantment is put into a graveyard from the battlefield, you lose the game.",
    // Modern Scryfall oracle cost is {B}{B}{B}{B} (the Alpha {2}{B}{B} print was
    // superseded by errata).
    manaCost: { B: 4 },
    types: ["Enchantment"],
    // aiValue — the blind `base + MV` worth (8 + 10 × MV 4), kept explicit:
    // the damage trigger's sketch below is for the readers of scripts, and
    // walked as a value it reads as pure self-harm, below that floor, while
    // the card's worth is the life it trades for cards.
    aiValue: 48,
    triggerDescriptors: [
        {
            id: "lich-etb",
            oracleText:
                "As this enchantment enters, you lose life equal to your life total.",
            head: { kind: "entered", scope: "self" },
            // NOT DSL-migratable (ADR 0045): the loseLife amount is "your
            // current life total", a runtime read (`getLife`) the EffectValue
            // grammar (literal | ref | count | X | counters | manaValue |
            // domain | kickerCount | escaped) has no member for.
            // Blocked on: a life-total EffectValue construct.
            resolve: (ctx) => {
                const life = ctx.getLife(ctx.controller);
                if (life > 0) ctx.loseLife(ctx.controller, life);
            },
        },
        {
            id: "lich-damage",
            oracleText:
                "Whenever you're dealt damage, sacrifice that many nontoken permanents. If you can't, you lose the game.",
            head: {
                kind: "damage-taken",
                scope: "player",
                player: { relation: "controller" },
            },
            // NOT DSL-migratable (ADR 0045): the sacrifice count is the
            // triggering damage's `amount`, a runtime event field with no
            // EffectValue form; the "if you can't, lose the game" fallback
            // has no `loseGame` Op (only `winGame` is registered); and the
            // branching (candidates < / == / > amount) has no matching
            // predicate shape either.
            // Blocked on: an event-amount EffectValue + a `loseGame` Op.
            resolve: (ctx, event) => {
                if (event.type !== "DAMAGE_DEALT") return;
                const amount = event.amount;
                if (amount <= 0) return;
                // CR 701.21 — controller picks. Filter to nontoken permanents
                // other than Lich itself (avoids self-sacrifice forcing the
                // LTB-lose trigger to fire spuriously).
                const filter = {
                    isToken: false,
                    excludeInstanceIds: [ctx.sourceInstanceId],
                };
                const candidates = ctx.getBattlefieldIds(
                    ctx.controller,
                    filter
                );
                // "If you can't" — fewer candidates than required → sacrifice
                // all available, then loseGame.
                if (candidates.length < amount) {
                    for (const id of candidates) ctx.sacrifice(id);
                    ctx.loseGame(ctx.controller);
                    return;
                }
                // CR 701.21 player choice — directly pick N permanents to
                // sacrifice. If candidates equal `amount` exactly, there is
                // no meaningful pick: sac all without prompting (saves a
                // round-trip on an empty choice).
                if (candidates.length === amount) {
                    for (const id of candidates) ctx.sacrifice(id);
                    return;
                }
                const sacPicks = ctx.requestChoice({
                    playerId: ctx.controller,
                    choiceId: `lich-${ctx.sourceInstanceId}`,
                    kind: "sacrifice-permanents",
                    zone: "battlefield",
                    filter,
                    count: amount,
                    prompt: `Lich: choose ${amount} permanent${
                        amount === 1 ? "" : "s"
                    } to sacrifice.`,
                });
                if (sacPicks === undefined) return;
                for (const id of sacPicks) ctx.sacrifice(id);
            },
            // The same trigger as a script, for the readers of scripts: as
            // many nontoken permanents of its controller's sacrificed as the
            // damage dealt. The loss when there are too few has no Op.
            aiEffects: [
                {
                    op: "choice",
                    kind: "sacrifice-permanents",
                    player: "controller",
                    zone: "battlefield",
                    filter: { isToken: false },
                    count: { ref: "$event.amount" },
                    prompt: "Lich: choose permanents to sacrifice.",
                    bind: "$sacrificed",
                },
                { op: "sacrifice", permanents: { ref: "$sacrificed" } },
            ],
        },
        {
            id: "lich-ltb",
            oracleText:
                "When this enchantment is put into a graveyard from the battlefield, you lose the game.",
            head: { kind: "left", scope: "self", toZone: ["graveyard"] },
            // NOT DSL-migratable (ADR 0045): no `loseGame` Op is registered
            // in EFFECT_OP_REGISTRY (only `winGame` is).
            // Blocked on: a `loseGame` Op.
            resolve: (ctx, event) => {
                if (event.type !== "PERMANENT_LEFT") return;
                ctx.loseGame(event.controllerId);
            },
        },
    ],
    replacementEffects: [
        {
            id: "lich-no-lose",
            oracleText: "You don't lose the game for having 0 or less life.",
            eventKind: "lose-game",
            appliesTo: (event, self) => {
                if (event.kind !== "lose-game") return false;
                if (event.reason !== "life-zero") return false;
                return event.playerId === self.controllerId;
            },
            replace: () => ({ kind: "consumed" }),
        },
        {
            id: "lich-lifegain",
            oracleText: "If you would gain life, draw that many cards instead.",
            eventKind: "lifegain",
            appliesTo: (event, self) => {
                if (event.kind !== "lifegain") return false;
                return event.playerId === self.controllerId;
            },
            // Out of scope for the #1264 draw-in-closure guard: this
            // `ctx.drawCards` call lives in a REPLACEMENT EFFECT `replace`
            // callback (CR 614), not a `resolve()`/`resolveSteps` closure —
            // the DSL `draw` Op's suspend-capable seam is for spell/ability
            // effect sites, not the synchronous replacement-apply path
            // (ADR 0061 obsoletes #894's "choice inside a synchronous
            // replacement" seam; this callback needs no interactive choice).
            replace: (event, ctx) => {
                if (event.kind !== "lifegain") return { kind: "consumed" };
                ctx.drawCards(event.playerId, event.amount);
                return { kind: "consumed" };
            },
        },
    ],
}));

export const lordOfThePit = defineCard(() => ({
    id: "2926777a-4f6e-4965-ba83-22cf7df02602",
    rarity: "rare",
    name: "Lord of the Pit",
    oracleText:
        "Flying, trample\nAt the beginning of your upkeep, sacrifice a creature other than Lord of the Pit. If you can't, Lord of the Pit deals 7 damage to you.",
    manaCost: { X: 4, B: 3 },
    types: ["Creature"],
    subtypes: ["Demon"],
    power: 7,
    toughness: 7,
    staticAbilities: ["flying", "trample"],
    triggerDescriptors: [
        {
            id: "lord-of-the-pit-upkeep",
            oracleText:
                "At the beginning of your upkeep, sacrifice a creature other than Lord of the Pit. If you can't, Lord of the Pit deals 7 damage to you.",
            head: { kind: "phase", phase: "UPKEEP", scope: "your" },
            // NOT DSL-migratable (ADR 0045): "sacrifice a creature OTHER
            // THAN Lord of the Pit" needs a self-exclusion filter on the
            // `choice` Op's battlefield candidates; `EffectCardFilter` (the
            // DSL's JSON-pure filter) has no `excludeInstanceIds` field —
            // only the engine's internal `PermanentFilter` does, and
            // `toPermanentFilter` (gre/effects/interpreter.ts) never maps
            // one in.
            // Blocked on: an `excludeInstanceIds`/self-exclusion member on
            // `EffectCardFilter`.
            resolve: (ctx) => {
                const others = ctx.getBattlefieldIds(ctx.controller, {
                    types: "Creature",
                    excludeInstanceIds: [ctx.sourceInstanceId],
                });
                if (others.length === 0) {
                    ctx.dealDamage({ type: "player", id: ctx.controller }, 7);
                    return;
                }
                const pick = ctx.requestChoice({
                    playerId: ctx.controller,
                    choiceId: ctx.controller,
                    kind: "sacrifice-permanents",
                    zone: "battlefield",
                    filter: {
                        types: "Creature",
                        excludeInstanceIds: [ctx.sourceInstanceId],
                    },
                    count: 1,
                    prompt: "Sacrifice a creature other than Lord of the Pit.",
                });
                if (pick === undefined) return;
                ctx.sacrifice(pick[0]);
            },
            // The same upkeep as a script, for the readers of scripts: a
            // creature of its controller's sacrificed. The script cannot say
            // "other than this one", nor the 7 damage when there is none.
            aiEffects: [
                {
                    op: "choice",
                    kind: "sacrifice-permanents",
                    player: "controller",
                    zone: "battlefield",
                    filter: { type: "Creature" },
                    count: 1,
                    prompt: "Sacrifice a creature other than Lord of the Pit.",
                    bind: "$sacrificed",
                },
                { op: "sacrifice", permanents: { ref: "$sacrificed" } },
            ],
        },
    ],
}));

// Mind Twist — "Target player discards X cards at random." (CR 107.3 X cost,
// 701.8a random discard). Routes through `discardAtRandom` which uses the
// game's seeded PRNG for deterministic replays.
export const mindTwist = defineCard(() => ({
    id: "eee9e106-a248-49d2-b8c8-6bbcd56ce739",
    rarity: "rare",
    name: "Mind Twist",
    oracleText: "Target player discards X cards at random.",
    manaCost: { X: "X", B: 1 },
    types: ["Sorcery"],
    targetRequirement: { type: "player", count: 1 },
    effects: [
        { op: "discardAtRandom", player: { target: 0 }, count: { X: true } },
    ],
}));

// Nether Shadow — "Haste. At the beginning of your upkeep, if this card is in
// your graveyard with three or more creature cards above it, you may put this
// card onto the battlefield." (CR 113.6b graveyard-zone trigger, 603.4
// intervening-if.) The trigger opts into `collectTriggers`' graveyard scan via
// `zone: "graveyard"`; the `graveyard-creature-cards-above` condition counts
// creature cards stacked above Nether Shadow in its owner's graveyard (CR
// 404.2 — index 0 = bottom, last = top).
export const netherShadow = defineCard(() => ({
    id: "f13ad58a-6f9b-420a-bac1-40929f5e616a",
    rarity: "rare",
    name: "Nether Shadow",
    oracleText:
        "Haste\nAt the beginning of your upkeep, if this card is in your graveyard with three or more creature cards above it, you may put this card onto the battlefield.",
    manaCost: { B: 2 },
    types: ["Creature"],
    subtypes: ["Spirit"],
    power: 1,
    toughness: 1,
    staticAbilities: ["haste"],
    triggerDescriptors: [
        {
            id: "nether-shadow-reanimate",
            oracleText:
                "At the beginning of your upkeep, if this card is in your graveyard with three or more creature cards above it, you may put this card onto the battlefield.",
            head: { kind: "phase", phase: "UPKEEP", scope: "your" },
            // CR 113.6b — "if this card is in your graveyard" is the zone the
            // ability functions from; the creature cards above it are the
            // CR 603.4 intervening-if, checked as the step begins and again
            // as the ability resolves.
            zone: "graveyard",
            condition: { kind: "graveyard-creature-cards-above", atLeast: 3 },
            // NOT DSL-migratable (ADR 0045): "put this card onto the
            // battlefield" reanimates the trigger's OWN source while it sits
            // in the graveyard (`zone: "graveyard"` trigger). The generic
            // `$source` object-ref path (`resolveObjectRef`,
            // gre/effects/interpreter.ts) only resolves a battlefield
            // permanent or (via the lookDistribute fallback) a hand card — a
            // graveyard-zone `$source` resolves to neither, so no `moveZone`
            // Op can reach it declaratively.
            // Blocked on: a graveyard-zone `$source` object-ref resolution.
            resolve: (ctx) => {
                const accept = ctx.requestMayPay({
                    playerId: ctx.controller,
                    choiceId: `nether-shadow-${ctx.sourceInstanceId}`,
                    prompt: "Return Nether Shadow to the battlefield?",
                });
                if (accept === undefined) return;
                if (accept) {
                    ctx.returnToBattlefield(
                        ctx.controller,
                        ctx.sourceInstanceId,
                        "graveyard"
                    );
                }
            },
        },
    ],
}));

// Nettling Imp — "{T}: Target non-Wall creature the active player controls
// attacks this combat if able. If it doesn't, destroy it at the beginning of
// the next end step. Activate only before attackers are declared."
// (CR 508.1d, 603.7a, 602.5)
//
// canActivate enforces "only during opponent's turn" (active != controller).
// activationPhaseRestriction enforces "before attackers are declared" (phases
// before DECLARE_ATTACKERS). resolve sets mustAttackThisTurn on the target and
// schedules a delayed end-step trigger that checks hasAttackedThisTurn.
const NETTLING_IMP_ID = "8105973c-a94d-444c-ba20-ab0fa978bee8";

export const nettlingImp = defineCard(() => ({
    id: NETTLING_IMP_ID,
    rarity: "uncommon",
    name: "Nettling Imp",
    oracleText:
        "{T}: Target non-Wall creature the active player controls attacks this combat if able. If it doesn't, destroy it at the beginning of the next end step. Activate only during an opponent's turn, before attackers are declared.",
    manaCost: { X: 2, B: 1 },
    types: ["Creature"],
    subtypes: ["Imp"],
    power: 1,
    toughness: 1,
    activatedAbilities: [
        {
            id: "nettling-imp-force",
            oracleText:
                "{T}: Target non-Wall creature the active player controls attacks this combat if able. If it doesn't, destroy it at the beginning of the next end step.",
            cost: { tap: true },
            useStack: true,
            targetRequirement: {
                type: "Creature",
                count: 1,
                controller: "opponent",
                excludeSubtypes: "Wall",
            },
            activationPhaseRestriction: [
                "UPKEEP",
                "DRAW",
                "PRECOMBAT_MAIN",
                "BEGINNING_OF_COMBAT",
            ],
            canActivate: (source, state) =>
                state.activePlayerId !== source.controllerId,
            // NOT DSL-migratable (ADR 0045): `restrictCombat`'s only
            // restrictions are "cant-attack"/"cant-block" — no "must attack"
            // shape covers `setMustAttackThisTurn`; and the paired delayed
            // trigger's "if it didn't attack this turn" gate has no matching
            // `EffectPredicate` form either (the four are binding /
            // comparison / picks-nonempty / target-is-another).
            // Blocked on: a "must attack" restrictCombat mode + an
            // attacked-this-turn predicate.
            resolve: (ctx: SpellContext) => {
                const target = ctx.targets[0];
                if (!target || target.type !== "permanent") return;
                ctx.setMustAttackThisTurn(target);
                ctx.scheduleDelayedTrigger(
                    NETTLING_IMP_ID,
                    "nettling-imp-destroy",
                    "next-end-step",
                    { targetId: target.id }
                );
            },
        },
    ],
    delayedTriggers: [
        {
            // NOT DSL-migratable (ADR 0045): inseparable from the scheduling
            // ability `resolve()` above (blocked on the missing "must attack"
            // restrictCombat mode + attacked-this-turn predicate) —
            // `scheduleDelayedTrigger` is an imperative primitive here, not
            // the `delayedTrigger` Op, so this body stays a plain
            // `DelayedTriggerDef.resolve`.
            id: "nettling-imp-destroy",
            oracleText:
                "Destroy that creature at the beginning of the next end step if it didn't attack this turn.",
            timing: "next-end-step",
            resolve: (ctx, payload) => {
                const targetId = payload.targetId;
                if (!targetId) return;
                const target = { type: "permanent" as const, id: targetId };
                if (ctx.hasAttackedThisTurn(target)) return;
                ctx.destroy(target);
            },
        },
    ],
}));

// Nightmare — Flying. "Nightmare's power and toughness are each equal to the
// number of Swamps you control." (CR 604.3 CDA, layer 7b). Modeled as a
// pt-cda static effect scoped to the card itself; base 0/0 means the CDA's
// output is the effective stat line. CR 208.2 still applies: if the CDA
// returns 0, the card is a 0/0 and dies to SBA unless otherwise buffed.
export const nightmare = defineCard(() => ({
    id: "b8cdd6a7-f772-4ccb-914f-63f52ed54d6b",
    rarity: "rare",
    name: "Nightmare",
    oracleText:
        "Flying (This creature can't be blocked except by creatures with flying or reach.)\nNightmare's power and toughness are each equal to the number of Swamps you control.",
    manaCost: { X: 5, B: 1 },
    types: ["Creature"],
    subtypes: ["Nightmare", "Horse"],
    power: 0,
    toughness: 0,
    staticAbilities: ["flying"],
    staticEffects: [
        {
            kind: "pt-cda",
            applies: EFFECT_AFFECTS_SELF,
            compute: (source, state) => {
                let swamps = 0;
                for (const player of state.players) {
                    for (const p of player.battlefield) {
                        if (
                            p.controllerId === source.controllerId &&
                            p.subtypes.includes("Swamp")
                        ) {
                            swamps++;
                        }
                    }
                }
                return { power: swamps, toughness: swamps };
            },
        },
    ],
}));

// Paralyze — "Enchant creature. When this Aura enters, tap enchanted
// creature. Enchanted creature doesn't untap during its controller's untap
// step. At the beginning of the upkeep of enchanted creature's controller,
// that player may pay {4}. If the player does, untap the creature."
// (CR 303.4 aura, 502.1 untap restriction, 603.6a upkeep trigger, 611
// keyword-grant). The ETB-tap is executed in the aura's `resolve()` — the
// spell context fires before `finalizeSpellResolution` ETBs the aura
// attached, so tapping the targeted host here is well-defined. The
// keyword-grant publishes `does-not-untap` onto the host via
// `AURA_AFFECTS_HOST`; the host stays tapped through the controller's untap
// step until they pay {4} on upkeep.
export const paralyze = defineCard(() => ({
    id: "be33a155-de26-43d1-88f1-c926f1b7cb7c",
    rarity: "common",
    name: "Paralyze",
    oracleText:
        "Enchant creature\nWhen this Aura enters, tap enchanted creature.\nEnchanted creature doesn't untap during its controller's untap step.\nAt the beginning of the upkeep of enchanted creature's controller, that player may pay {4}. If the player does, untap the creature.",
    manaCost: { B: 1 },
    types: ["Enchantment"],
    subtypes: ["Aura"],
    targetRequirement: { type: "Creature", count: 1 },
    staticEffects: [
        {
            kind: "keyword-grant",
            applies: AURA_AFFECTS_HOST,
            keyword: "does-not-untap",
        },
    ],
    // Migrated resolve()→effects[] (ADR 0045, #842): the aura's ETB tap-the-
    // host effect (CR 603) — tap the announced creature target (slot 0), the
    // future host, before `finalizeSpellResolution` attaches the aura.
    effects: [{ op: "tapUntap", action: "tap", target: { target: 0 } }],
    triggerDescriptors: [
        {
            id: "paralyze-upkeep",
            oracleText:
                "At the beginning of the upkeep of enchanted creature's controller, that player may pay {4}. If the player does, untap the creature.",
            head: { kind: "phase", phase: "UPKEEP", scope: "host-controller" },
            // NOT DSL-migratable (ADR 0045): untaps the enchanted host
            // (`getAttachedTo` — an attached-object target with no selector
            // member), and "that player" pays — the host's controller, not
            // the ability's.
            // Blocked on: attached-object selector + a scoped-player payer.
            resolve: (ctx, event) => {
                // "That player" is the enchanted creature's controller: the
                // head fired on their upkeep, so it is the step's active player.
                if (event.type !== "PHASE_BEGIN") return;
                const hostController = event.activePlayerId;
                const hostId = ctx.getAttachedTo(ctx.sourceInstanceId);
                if (!hostId) return;
                const accept = ctx.requestMayPay({
                    playerId: hostController,
                    choiceId: hostController,
                    cost: { X: 4 },
                    prompt: "Pay {4} to untap the creature paralyzed?",
                });
                if (accept === undefined) return;
                if (accept) {
                    ctx.untap({ type: "permanent", id: hostId });
                }
            },
        },
    ],
}));

// Pestilence — "At the beginning of the end step, if no creatures are on the
// battlefield, sacrifice this enchantment.\n{B}: This enchantment deals 1
// damage to each creature and each player." (modern Scryfall Oracle; CR 603.6a
// phase trigger, 603.4 intervening-if, 120.3 damage to each). The pre-Oracle
// Alpha printing had an upkeep "sacrifice unless pay {B}" clause and gated the
// activated ability on a creature being in play — both removed in the modern
// Oracle (issue #960). The end-step trigger fires on EVERY end step (unqualified
// "the end step" → scope "each") and its intervening-if re-checks "no creatures
// on the battlefield" at trigger AND resolve time (CR 603.4); the activated
// ability now has no activation restriction (CR 602.5a).
export const pestilence = defineCard(() => ({
    id: "d42a6350-b16b-4e10-a273-e6cbb55dcb7a",
    rarity: "common",
    name: "Pestilence",
    oracleText:
        "At the beginning of the end step, if no creatures are on the battlefield, sacrifice this enchantment.\n{B}: This enchantment deals 1 damage to each creature and each player.",
    manaCost: { X: 2, B: 2 },
    types: ["Enchantment"],
    triggerDescriptors: [
        {
            id: "pestilence-end-step-sac",
            oracleText:
                "At the beginning of the end step, if no creatures are on the battlefield, sacrifice this enchantment.",
            head: { kind: "phase", phase: "END_STEP", scope: "each" },
            // CR 603.4 intervening-if — "if no creatures are on the
            // battlefield" (each player controls none) is checked as the
            // step begins and again immediately before resolve. A creature
            // entering between trigger and resolve fizzles the sacrifice.
            condition: {
                kind: "controls",
                player: "each-player",
                filter: { types: ["Creature"] },
                atMost: 0,
            },
            // Self-sacrifice via the implicit $source (CR 701.21).
            effects: [{ op: "sacrifice", target: { ref: "$source" } }],
        },
    ],
    activatedAbilities: [
        {
            id: "pestilence-damage",
            oracleText:
                "{B}: Pestilence deals 1 damage to each creature and each player.",
            cost: { mana: { B: 1 } },
            useStack: true,
            // dealDamageToEach(1, creatures+players) → forEach-per-set
            // (CR 120.3). Deal 1 to each creature, then 1 to each player.
            effects: [
                {
                    op: "forEach",
                    select: {
                        set: "permanents",
                        zone: "battlefield",
                        filter: { type: "Creature" },
                    },
                    effects: [
                        { op: "dealDamage", amount: 1, to: { ref: "$each" } },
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
}));

// Plague Rats — "Plague Rats's power and toughness are each equal to the
// number of creatures named Plague Rats on the battlefield." (CR 604.3 CDA,
// 207.2 name match). Same pt-cda shape as Nightmare; counts every Plague
// Rats across both battlefields, regardless of controller.
export const plagueRats = defineCard(() => ({
    id: "b3724e40-0622-4aee-9334-6c9fff88bcd5",
    rarity: "common",
    name: "Plague Rats",
    oracleText:
        "Plague Rats's power and toughness are each equal to the number of creatures named Plague Rats on the battlefield.",
    manaCost: { X: 2, B: 1 },
    types: ["Creature"],
    subtypes: ["Rat"],
    power: 0,
    toughness: 0,
    staticEffects: [
        {
            kind: "pt-cda",
            applies: EFFECT_AFFECTS_SELF,
            compute: (_source, state) => {
                let count = 0;
                for (const player of state.players) {
                    for (const p of player.battlefield) {
                        const cardId = (p.card as { id?: string }).id;
                        if (cardId === "b3724e40-0622-4aee-9334-6c9fff88bcd5") {
                            count++;
                        }
                    }
                }
                return { power: count, toughness: count };
            },
        },
    ],
}));

// Raise Dead — "Return target creature card from your graveyard to your hand."
// (CR 400.7 zone change, 608.2b illegal target → no-op). Mirrors Regrowth's
// targeting shape but constrained to Creature cards.
export const raiseDead = defineCard(() => ({
    id: "ce07bede-2219-427c-a61a-56518751de42",
    rarity: "common",
    name: "Raise Dead",
    oracleText: "Return target creature card from your graveyard to your hand.",
    manaCost: { B: 1 },
    types: ["Sorcery"],
    targetRequirement: {
        type: "Creature",
        count: 1,
        zone: "graveyard",
        controller: "you",
    },
    // Migrated resolve()→effects[] (ADR 0045, #839): return the targeted
    // graveyard creature card to its owner's hand (CR 400.7).
    effects: [{ op: "moveZone", target: { target: 0 }, to: "hand" }],
}));

// Sacrifice — "As an additional cost to cast this spell, sacrifice a
// creature. Add an amount of {B} equal to the sacrificed creature's mana
// value." (CR 118.8 / 601.2f additional cost, CR 202.3 mana value, CR 605
// mana ability surrogate.) The engine validates ≥1 creature available at
// announcement and the player picks the target via selectAdditionalCost
// before mana payment can complete. The sacrificed creature's mana value
// is snapshotted on the stack item for the resolve.
export const sacrifice = defineCard(() => ({
    id: "12164aee-6a27-4246-8d15-2d6dd20d92e9",
    rarity: "uncommon",
    name: "Sacrifice",
    oracleText:
        "As an additional cost to cast this spell, sacrifice a creature.\nAdd an amount of {B} equal to the sacrificed creature's mana value.",
    manaCost: { B: 1 },
    types: ["Instant"],
    additionalCosts: {
        sacrificeFilter: { types: "Creature" },
    },
    // The value model's reading, `{ sacrificed: { read: "manaValue" } }`:
    // the {B} amount is the cost-sacrificed creature's last-known mana value
    // (CR 608.2h). The same script could run as `effects`, but the smoke
    // sweep's generator pays no additional sacrifice cost, so such a site
    // would be a new unguarded skip in a baseline that only shrinks
    // (tracked-by: #13597).
    resolve: (ctx: SpellContext) => {
        const mv = ctx.getAdditionalSacrificeMv();
        if (mv === undefined || mv <= 0) return;
        ctx.addMana({ B: mv });
    },
    aiEffects: [
        {
            op: "addMana",
            mana: { B: { sacrificed: { read: "manaValue" } } },
        },
    ],
}));

// Scavenging Ghoul — "At the beginning of each end step, put a corpse counter
// on this creature for each creature that died this turn. / Remove a corpse
// counter from this creature: Regenerate this creature." (CR 603.6a end-step
// trigger, CR 122.1 counter, CR 701.19a regenerate). The deaths-this-turn
// tally is maintained on `GameState.deathsThisTurn` and reset on advanceTurn.
export const scavengingGhoul = defineCard(() => ({
    id: "426984e0-88e1-4a2d-9a1c-798b95864df3",
    rarity: "uncommon",
    name: "Scavenging Ghoul",
    oracleText:
        "At the beginning of each end step, put a corpse counter on this creature for each creature that died this turn.\nRemove a corpse counter from this creature: Regenerate this creature.",
    manaCost: { X: 3, B: 1 },
    types: ["Creature"],
    subtypes: ["Zombie"],
    power: 2,
    toughness: 2,
    triggerDescriptors: [
        {
            id: "scavenging-ghoul-corpse",
            oracleText:
                "At the beginning of each end step, put a corpse counter on this creature for each creature that died this turn.",
            head: { kind: "phase", phase: "END_STEP", scope: "each" },
            // NOT DSL-migratable (ADR 0045): planned-migratable, blocked on a
            // value construct. The counter count is "for each creature that
            // died this turn" (`getDeathsThisTurn`), a running game tally the
            // `count` grammar (battlefield/graveyard card sets only) cannot
            // express. Stays resolve() until a deaths-this-turn value member
            // exists.
            resolve: (ctx) => {
                const n = ctx.getDeathsThisTurn();
                if (n <= 0) return;
                ctx.addCounter(
                    { type: "permanent", id: ctx.sourceInstanceId },
                    "corpse",
                    n
                );
            },
        },
    ],
    activatedAbilities: [
        {
            id: "scavenging-ghoul-regenerate",
            oracleText:
                "Remove a corpse counter from this creature: Regenerate this creature.",
            cost: { removeCounter: { type: "corpse", count: 1 } },
            useStack: true,
            // Migrated resolve()→effects[] (ADR 0045, #846): a self-regenerate
            // shield on the source (CR 701.19a) via the implicit $source.
            effects: [{ op: "regenerate", target: { ref: "$source" } }],
        },
    ],
}));

// Sengir Vampire — flying, 4/4. "Whenever a creature dealt damage by this
// creature this turn dies, put a +1/+1 counter on this creature." (CR 603.2
// death trigger, CR 122.1 +1/+1 counter, layer 7d).
export const sengirVampire = defineCard(() => ({
    id: "510840f4-7c0e-4b47-8ebf-23c20cac4bd9",
    rarity: "uncommon",
    name: "Sengir Vampire",
    oracleText:
        "Flying (This creature can't be blocked except by creatures with flying or reach.)\nWhenever a creature dealt damage by this creature this turn dies, put a +1/+1 counter on this creature.",
    manaCost: { X: 3, B: 2 },
    types: ["Creature"],
    subtypes: ["Vampire"],
    power: 4,
    toughness: 4,
    staticAbilities: ["flying"],
    triggerDescriptors: [
        {
            id: "sengir-vampire-counter",
            oracleText:
                "Whenever a creature dealt damage by this creature this turn dies, put a +1/+1 counter on this creature.",
            // CR 603.2 + CR 120.1 — "a creature dealt damage by this creature
            // this turn" is part of the trigger event, read off the death's
            // damage record (`CREATURE_DIED.damagedBySources`) as it occurs.
            // "A creature" is any creature, this one included (CR 603.10a).
            head: { kind: "died", scope: "any", damagedBySourceThisTurn: true },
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
}));

// Simulacrum — "You gain life equal to the damage dealt to you this turn.
// Simulacrum deals damage to target creature you control equal to the damage
// dealt to you this turn." (CR 120.3 per-turn damage tally, read via
// `getDamageDealtThisTurn`.) Not strictly a replacement effect — included
// in the gap-U batch because it consumes the damage-tracking infrastructure
// installed alongside the replacement framework.
//
// `controller: "you"` enforces the "creature you control" restriction at
// target selection (CR 109.3 via `getLegalTargets`).
export const simulacrum = defineCard(() => ({
    id: "35c3a78d-cc79-4187-929a-8aa1d1469990",
    rarity: "uncommon",
    name: "Simulacrum",
    oracleText:
        "You gain life equal to the damage dealt to you this turn. Simulacrum deals damage to target creature you control equal to the damage dealt to you this turn.",
    manaCost: { X: 1, B: 1 },
    types: ["Instant"],
    targetRequirement: { type: "Creature", count: 1, controller: "you" },
    // NOT DSL-migratable (ADR 0045): both amounts are "damage dealt to you
    // this turn", a runtime read the EffectValue grammar (literal|ref|count)
    // cannot express. Blocked on: a per-turn-damage-tally value construct.
    resolve: (ctx: SpellContext) => {
        const t = ctx.targets[0];
        if (!t || t.type !== "permanent") return;
        const damage = ctx.getDamageDealtThisTurn(ctx.caster);
        if (damage <= 0) return;
        ctx.gainLife(ctx.caster, damage);
        ctx.dealDamage(t, damage);
    },
}));

// Sinkhole — "Destroy target land." (CR 701.8). Targeting uses the generic
// Land type filter; resolution delegates to the shared destroy primitive.
export const sinkhole = defineCard(() => ({
    id: "04b31611-9053-4eaf-b392-21bb644fef5f",
    rarity: "common",
    name: "Sinkhole",
    oracleText: "Destroy target land.",
    manaCost: { B: 2 },
    types: ["Sorcery"],
    targetRequirement: { type: "Land", count: 1 },
    effects: [{ op: "destroy", target: { target: 0 } }],
}));

// Unholy Strength — "Enchanted creature gets +2/+1." Mirror of Holy Strength.
export const unholyStrength = defineCard(() => ({
    id: "90563f90-0127-4164-b43b-f0321dc63a1d",
    rarity: "common",
    name: "Unholy Strength",
    oracleText: "Enchant creature\nEnchanted creature gets +2/+1.",
    manaCost: { B: 1 },
    types: ["Enchantment"],
    subtypes: ["Aura"],
    targetRequirement: { type: "Creature", count: 1 },
    staticEffects: [
        {
            kind: "pt-buff",
            applies: AURA_AFFECTS_HOST,
            power: 2,
            toughness: 1,
        },
    ],
}));

// Warp Artifact — "Enchant artifact. At the beginning of the upkeep of
// enchanted artifact's controller, Warp Artifact deals 1 damage to that
// player." Mirror of Cursed Land/Feedback, hosting on Artifact instead.
export const warpArtifact = defineCard(() => ({
    id: "9e5e07a2-fbdf-4c4c-996a-fce40bab5de5",
    rarity: "rare",
    name: "Warp Artifact",
    oracleText:
        "Enchant artifact\nAt the beginning of the upkeep of enchanted artifact's controller, this Aura deals 1 damage to that player.",
    manaCost: { B: 2 },
    types: ["Enchantment"],
    subtypes: ["Aura"],
    targetRequirement: { type: "Artifact", count: 1 },
    triggerDescriptors: [
        {
            id: "warp-artifact-upkeep",
            oracleText:
                "At the beginning of the upkeep of enchanted artifact's controller, Warp Artifact deals 1 damage to that player.",
            // CR 303.4 / 603.6a — "that player" is the enchanted artifact's
            // current controller, read through the implicit `$host` snapshot
            // exactly as Cursed Land above; see that card for the bind-timing
            // note.
            head: { kind: "phase", phase: "UPKEEP", scope: "host-controller" },
            effects: [
                {
                    op: "dealDamage",
                    amount: 1,
                    to: { player: { ref: "$host.controller" } },
                },
            ],
        },
    ],
}));

// Weakness — "Enchanted creature gets -2/-1." Negative pt-buff aura. Lethal
// at -1 toughness if base + buffs ≤ 1; SBA 704.5g sweeps the resulting
// 0-toughness creature on the next checkpoint.
export const weakness = defineCard(() => ({
    id: "36ca06a1-9b9a-49a2-9c47-9b72228621bc",
    rarity: "common",
    name: "Weakness",
    oracleText: "Enchant creature\nEnchanted creature gets -2/-1.",
    manaCost: { B: 1 },
    types: ["Enchantment"],
    subtypes: ["Aura"],
    targetRequirement: { type: "Creature", count: 1 },
    staticEffects: [
        {
            kind: "pt-buff",
            applies: AURA_AFFECTS_HOST,
            power: -2,
            toughness: -1,
        },
    ],
}));

// Word of Command — "Look at target opponent's hand and choose a card from it.
// You control that player until Word of Command finishes resolving. The player
// plays that card if able. …" (CR 608.2, ADR 0037 Acting Player). The control
// aspect is modelled by scoped choice-routing, NOT a general control-a-player
// subsystem: WoC's controller is the *Acting Player* who answers every prompt,
// while the controlled opponent stays the controller of whatever card is
// played (it is their card, played under their control from their hand, and it
// counts against their resources — CR 305.2 land drop, "mana only from lands
// that player controls"). Slice 1 (#576) implemented the LAND branch; slice 2
// (#577) adds the spell branch ("if the chosen card is cast as a spell …").
//
// Resolution (single suspending step):
//   1. The Acting Player (WoC's controller) looks at the target opponent's hand
//      — grant Card Knowledge (`knownTo` the controller) over every hand card.
//   2. The Acting Player picks one card via a resolve-time Pending Choice
//      (`choose-hand-card`, `zoneOwnerId` = opponent, `actingPlayerId` =
//      controller). Suspends until submitted.
//   3. If the chosen card is a LAND: the opponent PLAYS it under their control
//      "if able" — `playLandForPlayer` consumes the opponent's one-land-per-turn
//      drop (CR 305.2). Land drop already spent, or not the opponent's turn
//      (CR 305.3: the instruction is ignored) → not played.
//   4. Otherwise (a non-land card): the opponent CASTS it as their spell via
//      `castChosenSpell` (castById = opponent, actingPlayerId = controller, CR
//      601), mana auto-tapped only from the opponent's lands; unpayable → not
//      played (#577). This slice supports a NON-targeted spell; targeted / X /
//      modal casts route the extra choices to the controller in later slices
//      (#578-#580).
export const wordOfCommand = defineCard(() => ({
    id: "96c21429-98d3-416b-be00-6aa9c4c5a006",
    rarity: "rare",
    name: "Word of Command",
    oracleText:
        "Look at target opponent's hand and choose a card from it. You control that player until Word of Command finishes resolving. The player plays that card if able. While doing so, the player can activate mana abilities only if they're from lands that player controls and only if mana they produce is spent to activate other mana abilities of lands the player controls and/or to play that card. If the chosen card is cast as a spell, you control the player while that spell is resolving.",
    manaCost: { B: 2 },
    types: ["Instant"],
    // CR 115 — "target opponent". A player target restricted to an opponent of
    // the caster (the relationship filter is honored for player targets here).
    targetRequirement: { type: "player", count: 1, controller: "opponent" },
    resolve: (ctx: SpellContext) => {
        const target = ctx.targets[0];
        if (!target || target.type !== "player") return;
        const opponentId = target.id;
        const controllerId = ctx.controller; // the Acting Player (ADR 0037)

        // "Look at target opponent's hand" — grant Card Knowledge of every card
        // in the opponent's hand to the Acting Player (ADR 0026 knownTo).
        const handIds = ctx.getHandIds(opponentId);
        ctx.markKnown(opponentId, handIds, controllerId);

        // Nothing to choose if the opponent's hand is empty — WoC simply
        // resolves with no effect (CR 608.2b — instructions become impossible).
        if (handIds.length === 0) return;

        // The Acting Player chooses one card from the opponent's hand. The
        // chooser (`playerId`) is the controller; the zone belongs to the
        // opponent (`zoneOwnerId`); `actingPlayerId` records the controlled-cast
        // routing (ADR 0037). Suspends until submitted.
        const picked = ctx.requestChoice({
            playerId: controllerId,
            choiceId: controllerId,
            actingPlayerId: controllerId,
            kind: "choose-hand-card",
            zone: "hand",
            zoneOwnerId: opponentId,
            count: 1,
            prompt: "Choose a card from the opponent's hand for them to play.",
        });
        if (picked === undefined) return; // suspend — resumes on submit
        const chosenId = picked[0];
        if (!chosenId) return;

        // "The player plays that card if able." Determine the chosen card's
        // characteristics from the opponent's hand (CR 108.1).
        const handCard = ctx
            .getHandCards(opponentId)
            .find((c) => c.id === chosenId);
        if (!handCard) return; // no longer in hand (CR 608.2b)

        if (handCard.types.includes("Land")) {
            // LAND branch — play it under the opponent's control, counting
            // toward their one-land-per-turn drop (CR 305.2). Already spent →
            // not played ("if able").
            ctx.playLandForPlayer(opponentId, chosenId);
            return;
        }

        // SPELL branch — cast the chosen non-land card as the opponent's spell
        // (CR 601): `castById` = opponent, `actingPlayerId` = controller, so the
        // resulting stack item is the opponent's spell while the Acting Player
        // keeps deciding. Mana is auto-tapped ONLY from the opponent's lands;
        // unpayable from those lands → not played ("if able").
        //
        // The Acting Player (controller) makes EVERY cast decision for the
        // controlled opponent's spell, consuming the opponent's resources
        // (ADR 0037): the mode (CR 700.2c), the value of X (CR 107.3), any
        // additional sacrifice cost (CR 118.8), and the targets (CR 601.2c).
        // Each pick is a resolve-time Pending Choice routed to the controller;
        // the resolve step re-runs after every submit, reading prior picks back
        // (so the choiceIds must be stable). Any pick that is unmeetable from
        // the opponent's resources means the card is NOT played ("if able").

        // FACE (CR 709.3 / 712.11b / 715.3) — a split half, an Adventure or a
        // modal back face is announced first: every decision below is asked of
        // that subject alone. Nothing castable → not played ("if able").
        const face = ctx.requestCastFace({
            chooserId: controllerId,
            casterId: opponentId,
            cardInstanceId: chosenId,
            sourceZone: "hand",
            choiceId: `${controllerId}:face`,
        });
        if (face === undefined) return; // suspend — resume on submit
        if (!face.cast) return;
        const faceId = face.alternativeCostId;

        // MODE (#579, CR 700.2c) — for a modal spell the controller chooses
        // exactly one mode; its target requirement and resolution drive the
        // rest of the cast (CR 700.2d). Non-modal cards return an empty list.
        const modes = ctx.getCardModes(opponentId, chosenId, faceId);
        let chosenModeId: string | undefined;
        if (modes.length > 0) {
            const pickedMode = ctx.requestOptionChoice({
                playerId: controllerId,
                choiceId: `${controllerId}:mode`,
                actingPlayerId: controllerId,
                options: modes,
                prompt: "Choose a mode for the opponent's spell.",
            });
            if (pickedMode === undefined) return; // suspend — resume on submit
            chosenModeId = pickedMode;
        }

        // X (#579, CR 107.3) — for a spell with a variable {X} the controller
        // chooses X. The legal range is 0..maxAffordable from the opponent's
        // lands ONLY (the oracle's mana restriction): values the opponent
        // cannot pay are not offered, so "if able" falls out — if even X=0 is
        // unpayable, `castChosenSpell` below returns false and nothing happens.
        let chosenX: number | undefined;
        if (ctx.cardHasXCost(opponentId, chosenId, faceId)) {
            const maxX = ctx.getMaxAffordableX(
                opponentId,
                chosenId,
                chosenModeId,
                faceId
            );
            const xOptions = Array.from({ length: maxX + 1 }, (_, n) => ({
                id: String(n),
                label: `X = ${n}`,
            }));
            const pickedX = ctx.requestOptionChoice({
                playerId: controllerId,
                choiceId: `${controllerId}:x`,
                actingPlayerId: controllerId,
                options: xOptions,
                prompt: "Choose the value of X for the opponent's spell.",
            });
            if (pickedX === undefined) return; // suspend — resume on submit
            chosenX = Number(pickedX);
        }

        // ADDITIONAL COST — sacrifice (#579, CR 118.8). For a spell with a
        // sacrifice additional cost the controller picks a matching permanent
        // on the CONTROLLED OPPONENT's battlefield; it is sacrificed on commit.
        // No matching permanent → the cost is unmeetable, the spell is NOT
        // played ("if able", CR 118.8 / 601.2f).
        // Issue #3808 — the cost's COUNT rides with its filter ("sacrifice
        // five lands", Gaea's Balance): naming such a card must charge all
        // five of the opponent's lands, not one of them.
        const sacrificeCost = ctx.getCardSacrificeCost(
            opponentId,
            chosenId,
            faceId
        );
        let additionalSacrificeIds: string[] | undefined;
        if (sacrificeCost) {
            const candidateIds = ctx.getBattlefieldIds(
                opponentId,
                sacrificeCost.filter
            );
            // unmeetable — not played (CR 601.2h, partial payments)
            if (candidateIds.length < sacrificeCost.count) return;
            const pickedSac = ctx.requestChoice({
                playerId: controllerId,
                choiceId: `${controllerId}:sacrifice`,
                actingPlayerId: controllerId,
                kind: "choose-permanents",
                zone: "battlefield",
                zoneOwnerId: opponentId,
                filter: sacrificeCost.filter,
                candidateIds,
                count: sacrificeCost.count,
                prompt:
                    sacrificeCost.count === 1
                        ? "Choose a permanent for the opponent to sacrifice."
                        : `Choose ${sacrificeCost.count} permanents for the opponent to sacrifice.`,
            });
            if (pickedSac === undefined) return; // suspend — resume on submit
            if (pickedSac.length !== sacrificeCost.count) return;
            additionalSacrificeIds = pickedSac;
        }

        // TARGETED spell (#578, CR 601.2c) — the Acting Player announces
        // every target the spell requires, group by group (issue #9536): for a
        // MODAL spell the chosen mode's requirement (CR 700.2c), otherwise the
        // card-level one, then each `additionalTargetRequirements` group. The
        // candidates are the ones a normal cast offers, with the controlled
        // opponent as the spell's caster (CR 601): for an "any target" spell
        // (Lightning Bolt) that places no restriction, so the controller may
        // aim the opponent's Bolt at the opponent themselves — the classic
        // Word of Command line. A required target with no legal choice → the
        // spell is NOT played ("if able", CR 601.2c).
        const announced = announceResolveTimeCastTargets(ctx, {
            chooserId: controllerId,
            casterId: opponentId,
            cardInstanceId: chosenId,
            modeId: chosenModeId,
            alternativeCostId: faceId,
            chosenX,
            choiceId: `${controllerId}:target`,
            actingPlayerId: controllerId,
            subject: "the opponent's spell",
        });
        if (announced === "suspend") return; // suspend — resume on submit
        if (announced === "unfillable" || announced === "abort") return;
        const chosenTargets: TargetSelection[] | undefined =
            announced.length > 0 ? announced : undefined;

        // `castChosenSpell` handles mana payment (including X) + the additional
        // sacrifice + stack placement + cast triggers, and is a no-op (returns
        // false) when the spell can't be paid for / its additional cost can't
        // be met from the opponent's resources. The Acting Player's targets, X,
        // mode and sacrifice all ride onto the resulting stack item.
        ctx.castChosenSpell(opponentId, chosenId, controllerId, {
            targets: chosenTargets,
            chosenX,
            chosenModeIds: chosenModeId ? [chosenModeId] : undefined,
            additionalSacrificeIds,
            ...(faceId !== undefined ? { alternativeCostId: faceId } : {}),
        });
    },
}));

// Zombie Master — "Other Zombie creatures you control have swampwalk. Other
// Zombies have '{B}: Regenerate this creature.'" (CR 611, 702.13c landwalk,
// 113.1 granted activated ability). Two lord-style static effects:
// keyword-grant (swampwalk) + activated-grant (regen). Master itself is
// excluded via the `target.id !== source.id` predicate. No pt-buff — the
// original LEA text and current Oracle both omit it. The granted regen
// template lives on `grantTemplates` so Zombie Master itself does NOT expose
// it as a native activated ability.
export const zombieMaster = defineCard(() => ({
    id: "3d4255a0-d445-4c00-b936-bbf07851e1c8",
    rarity: "rare",
    name: "Zombie Master",
    oracleText:
        'Other Zombie creatures have swampwalk. (They can\'t be blocked as long as defending player controls a Swamp.)\nOther Zombies have "{B}: Regenerate this permanent."',
    manaCost: { X: 1, B: 2 },
    types: ["Creature"],
    subtypes: ["Zombie"],
    power: 2,
    toughness: 3,
    staticEffects: [
        {
            kind: "keyword-grant",
            applies: (target, source, ctx) =>
                ctx.isCreature(target) &&
                target.id !== source.id &&
                ctx.hasSubtype(target, "Zombie"),
            keyword: "swampwalk",
        },
        {
            kind: "activated-grant",
            applies: (target, source, ctx) =>
                ctx.isCreature(target) &&
                target.id !== source.id &&
                ctx.hasSubtype(target, "Zombie"),
            abilityId: "zombie-master-regenerate",
        },
    ],
    grantTemplates: [
        {
            id: "zombie-master-regenerate",
            oracleText: "{B}: Regenerate this creature.",
            cost: { mana: { B: 1 } },
            useStack: true,
            // Migrated resolve()→effects[] (ADR 0045, #846): the granted
            // self-regenerate shield on the bearer (CR 701.19a) via $source.
            effects: [{ op: "regenerate", target: { ref: "$source" } }],
        },
    ],
}));

// Terror — {1}{B} Instant. "Destroy target nonartifact, nonblack creature.
// It can't be regenerated." (CR 701.8, 701.19c, 202.2, 205)
export const terror = defineCard(() => ({
    id: "21004958-2c7e-4a55-bc80-411c4d780106",
    rarity: "common",
    name: "Terror",
    oracleText:
        "Destroy target nonartifact, nonblack creature. It can't be regenerated.",
    manaCost: { X: 1, B: 1 },
    types: ["Instant"],
    targetRequirement: {
        type: "Creature",
        count: 1,
        excludeTypes: "Artifact",
        excludeColors: "B",
    },
    // Migrated resolve()→effects[] (ADR 0045, PRD #795, re-assessed): the
    // earlier marker's blocker (a "can't be regenerated" option on `destroy`)
    // has shipped — `cantBeRegenerated` (ADR 0053) is a direct passthrough of
    // `SpellContext.destroy`'s existing option, same shape as Tunnel
    // (lea/red.cards.ts).
    effects: [
        { op: "destroy", target: { target: 0 }, cantBeRegenerated: true },
    ],
}));
