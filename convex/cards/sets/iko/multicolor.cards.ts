// IKO — multicolor cards, split by colour per ADR 0043. The registry's
// `import * as iko from "./sets/iko/index.cards"` re-exports this module.

import type { SpellContext } from "../../types";
import { defineCard, CASTABLE_PERMANENT_TYPES } from "../../types";

// Lutri, the Spellchaser — Companion framework tracer card (issue #1391,
// ADR 0064). "Companion — Each nonland card in your starting deck has a
// different name. Flash. When Lutri enters, if you cast it, copy target
// instant or sorcery spell you control. You may choose new targets for the
// copy." (CR 702.139 Companion, CR 702.8 Flash, CR 603.6a ETB, CR 707.10
// copy-a-spell.) Its companion condition is Singleton (`singleton`,
// gre/companion.ts) — the SAME predicate module `selectCompanion` reads at
// game init to auto-declare it into the slot when the controller's Maindeck
// qualifies.
//
// Printed cost is {1}{U/R}{U/R} — TWO HYBRID U/R pips, declared via
// `manaCost.hybrid` (issue #1338) and payable with mana off either colour of
// land (issues #1738/#1739, PRD #1736, landed #1755) — see Figure of Destiny
// (eve/multicolor.cards.ts) for the reference shape. This closes the divergence
// this card previously shipped under (issue #782, closed), the same gap that
// stubbed Deathrite Shaman (rtr/multicolor.cards.ts).
export const lutri = defineCard(() => ({
    // Kept as a literal (not imported from `gre/companion.ts`'s `LUTRI_ID`):
    // that module imports `tryGetDefinition` from the card registry
    // (`../cards`), which barrel-imports every set INCLUDING this file —
    // importing `LUTRI_ID` back here would form a real import CYCLE
    // (multicolor.ts → gre/companion.ts → cards/index.cards.ts → multicolor.ts).
    // In a circular ES-module load a plain object-literal property (unlike a
    // live named-import binding) SNAPSHOTS whatever value the cycle had
    // reached at that instant — order-dependent and, in one import order,
    // `undefined`. `gre/companion.ts`'s `LUTRI_ID` const is this exact same
    // literal; kept in sync by `convex/cards/__tests__/mechanicsRegistry.test.ts`'s
    // catalogue sweep (the card must resolve to a registered `companion`
    // condition) plus this file's own card test.
    id: "fb1189c9-7842-466e-8238-1e02677d8494",
    rarity: "rare",
    name: "Lutri, the Spellchaser",
    oracleText:
        "Companion — Each nonland card in your starting deck has a different name. (If this card is your chosen companion, you may put it into your hand from outside the game for {3} as a sorcery.)\nFlash\nWhen Lutri enters, if you cast it, copy target instant or sorcery spell you control. You may choose new targets for the copy.",
    manaCost: {
        generic: 1,
        hybrid: [
            ["U", "R"],
            ["U", "R"],
        ],
    },
    types: ["Creature"],
    // CR 205.4a — type line is "Legendary Creature — Elemental Otter"
    // (Scryfall); the legend rule (CR 704.5j) only applies via this
    // supertype.
    supertypes: ["Legendary"],
    subtypes: ["Elemental", "Otter"],
    power: 3,
    toughness: 2,
    // CR 702.139a companion / 702.8 flash — Companion is a Mechanics Registry
    // keyword row (status "implemented", binding gre/companion.ts, Guard A);
    // Flash is the standard instant-speed-casting keyword (already implemented).
    staticAbilities: ["companion", "flash"],
    triggerDescriptors: [
        {
            id: "lutri-etb",
            oracleText:
                "When Lutri enters, if you cast it, copy target instant or sorcery spell you control. You may choose new targets for the copy.",
            head: { kind: "entered", scope: "self" },
            // CR 603.4 — "if you cast it" reads the `wasCast` flag
            // `finalizeSpellResolution` stamps ONLY at the cast-resolution
            // chokepoint (`PermanentEnteredEvent.wasCast`), so a Lutri put
            // onto the battlefield any other way (reanimation, a tutor
            // effect, a flicker) never fires the copy.
            condition: { kind: "was-cast", by: "you" },
            // CR 113 / 114.1 — target an instant or sorcery spell the
            // CONTROLLER of Lutri controls (`controller: "you"`, extended
            // onto spell/ability stack targets alongside the existing
            // battlefield/graveyard/player uses of the same filter — issue
            // #1391). "Up to" is not in the oracle text (a plain "target",
            // not "up to one target"), so `count: 1` — the trigger doesn't
            // go on the stack at all if there is no legal target (CR
            // 603.3c).
            targetRequirement: {
                type: "spell",
                count: 1,
                spellTypeFilter: ["Instant", "Sorcery"],
                controller: "you",
            },
            // protocol card: `copyStackItem`/`requestCopyRetarget` are
            // `SpellContext`-only primitives with NO Effect Script Op
            // wrapper anywhere in the registry (grepped `EFFECT_OP_REGISTRY`
            // for "copy" — zero hits) — copying a spell on the stack is a
            // resolve()-only capability by design across the whole codebase,
            // not a gap specific to this card. Fork (lea/red.cards.ts) is the
            // sole existing precedent and uses the identical shape.
            resolve: (ctx: SpellContext) => {
                const target = ctx.targets[0];
                if (!target || target.type !== "spell") return;
                const copyId = ctx.copyStackItem(target.id);
                if (copyId) ctx.requestCopyRetarget(copyId);
            },
        },
    ],
}));

// Lurrus of the Dream-Den — Companion framework (issue #1392, ADR 0064).
// "Companion — Each permanent card in your starting deck has mana value 2 or
// less. Lifelink. Once during each of your turns, you may cast a permanent
// spell with mana value 2 or less from your graveyard." (CR 702.139
// Companion, CR 702.15 Lifelink, CR 702.139/305.1-analog the STATIC
// graveyard-permanent-cast permission below.) Its companion condition is
// `permanentManaValueAtMost2` (`gre/companion.ts`, built on the shared
// `everyPermanent` combinator) — the SAME predicate module `selectCompanion`
// reads at game init to auto-declare it into the slot when the controller's
// Maindeck qualifies.
//
// Printed cost is {1}{W/B}{W/B} — TWO HYBRID W/B pips, declared via
// `manaCost.hybrid` and payable with mana off either colour of
// land (issues #1738/#1739, PRD #1736, landed #1755) — see Figure of Destiny
// (eve/multicolor.cards.ts) for the reference shape. This closes the divergence
// this card previously shipped under (issue #782, closed), the same gap that
// stubbed Deathrite Shaman (rtr/multicolor.cards.ts) and previously narrowed Lutri
// (`lutri` above, same file).
//
// The graveyard-cast ability ("Once during each of your turns, you may cast
// a permanent spell with mana value 2 or less from your graveyard") is a
// STATIC, battlefield-derived permission — a row on the one graveyard play
// permission record (ADR 0093): cast only, permanent card types, mana value
// 2 or less, once per turn (the use keyed to THIS source), during its
// controller's own turn only — read live off the battlefield by the single
// resolver `getGraveyardPlayPermissions` (gre/rules.ts). The same bare
// declarative field as Icetill Explorer's, not an activated/triggered ability
// or an Effect Script Op. Lifelink is a standard implemented keyword
// (Mechanics Registry, CR 702.15).
// hand-tail: Companion — Each permanent card in your starting deck has mana value 2 or less. (#11592)
export const lurrus = defineCard(() => ({
    // Kept as a literal (not imported from `gre/companion.ts`'s `LURRUS_ID`):
    // same import-cycle rationale as `lutri` above (multicolor.ts →
    // gre/companion.ts → cards/index.cards.ts → multicolor.ts). `gre/companion.ts`'s
    // `LURRUS_ID` const is this exact same literal; kept in sync by
    // `convex/cards/__tests__/mechanicsRegistry.test.ts`'s catalogue sweep
    // plus this file's own card test.
    id: "5ad36fb2-c44e-4085-ba0d-54277841ad3a",
    rarity: "rare",
    name: "Lurrus of the Dream-Den",
    oracleText:
        "Companion — Each permanent card in your starting deck has mana value 2 or less. (If this card is your chosen companion, you may put it into your hand from outside the game for {3} as a sorcery.)\nLifelink\nOnce during each of your turns, you may cast a permanent spell with mana value 2 or less from your graveyard.",
    manaCost: {
        generic: 1,
        hybrid: [
            ["W", "B"],
            ["W", "B"],
        ],
    },
    types: ["Creature"],
    // CR 205.4a — type line is "Legendary Creature — Cat Nightmare"
    // (Scryfall); the legend rule (CR 704.5j) only applies via this
    // supertype.
    supertypes: ["Legendary"],
    subtypes: ["Cat", "Nightmare"],
    power: 3,
    toughness: 2,
    // CR 702.139a / 702.15 — Companion and Lifelink are both Mechanics
    // Registry keyword rows with `status: "implemented"` (Guard A).
    staticAbilities: ["companion", "lifelink"],
    graveyardPlayPermission: {
        actions: ["cast"],
        cardTypes: [...CASTABLE_PERMANENT_TYPES],
        maxManaValue: 2,
        oncePerTurn: true,
        yourTurnOnly: true,
    },
}));

// ─────────────────────────────────────────────────────────────────────────────
// Zirda, the Dawnwaker — the THIRD Vintage Cube companion (with `lutri` and
// `lurrus` above). #1339 shipped the seam this card needed: on triage the
// activated-ability cost-modifier machinery (`StaticCostModifier.costReduction`
// / `minTotalMana`, threaded through `getCostModifiers` into
// `applyCostModifiers`) turned out to be ALREADY wired to the real activation
// path (`convex/game.ts`), exercised by Power Artifact (atq/blue.cards.ts) — the
// stub's comment claiming the seam didn't exist had gone stale. The one
// genuine gap #1339 closed: `appliesToAbility` only ever received the ability's
// SOURCE permanent, never the ability itself, so nothing could express "...
// that aren't mana abilities" — added as its optional fourth argument.
//
// "Abilities you activate that aren't mana abilities cost {2} less to
// activate. This effect can't reduce the mana in that cost to less than one
// mana." (CR 601.2f cost reduction, 118.7 floor, CR 605.1a mana ability —
// `useStack: false`.) Scoped to the ACTIVATOR, not the source's controller
// (`activatorId === effectSource.controllerId`) — CR 602.1a makes "you" the
// player ACTIVATING, which is not the source's controller for an
// `activatableByAnyPlayer` / `activatableByOpponentsOnly` /
// `activatableByEnchantedController` ability (Armageddon Clock, Merseine,
// Clergy of the Holy Nimbus). `getCostModifiers`'s `activatorId` parameter
// exists exactly for this (`gre/state.ts`'s own doc comment on it); Zirda is
// the first caller to actually need it threaded into `appliesToAbility`
// rather than only into the ability's own `cost.selfReduction` arm. No host
// (Power Artifact's Aura scopes via `attachedTo`) — Zirda reduces every
// non-mana ability ITS CONTROLLER activates, board-wide, wherever that
// controller is the one paying. `ability?.useStack === true` fails CLOSED on
// a caller that omits the `ability` argument (rather than `!== false`, which
// would fail open and reduce a mana ability by default).
//
// Its companion condition is `permanentHasActivatedAbility`
// (`gre/companion.ts`, built on the shared `everyPermanent` combinator) — the
// SAME predicate module `selectCompanion` reads at game init to auto-declare
// it into the slot when the controller's maindeck qualifies.
//
// Printed cost is {1}{R/W}{R/W} — TWO HYBRID R/W pips, declared via
// `manaCost.hybrid` (issue #1338) exactly like `lutri`/`lurrus` above, in
// place of the stub's earlier `{ generic: 1, R: 1, W: 1 }` placeholder.
//
// "{1}, {T}: Target creature can't block this turn." reuses the already
// exercised `restrictCombat` Op (`restriction: "cant-block"`, ADR 0053) on an
// announced target — the same shape Stun (tmp/red.cards.ts) exercises — so no new
// Op and no hand-written test beyond the catalogue's static sweep + smoke
// test (per-Op regime, `.claude/rules/gre-development.md`).
//
// hand-tail: "Companion — Each permanent card in your starting deck has an activated ability." (#11592)
// hand-tail: "Abilities you activate that aren't mana abilities cost {2} less to activate. This effect can't reduce the mana in that cost to less than one mana." (#11592)
// hand-tail: "{1}, {T}: Target creature can't block this turn." (#11592)
export const zirda = defineCard(() => ({
    // Kept as a literal (not imported from `gre/companion.ts`'s `ZIRDA_ID`) —
    // same anti-cycle rationale as `lutri`/`lurrus` above (multicolor.ts →
    // gre/companion.ts → cards/index.cards.ts → multicolor.ts).
    id: "1bd8e61c-2ee8-4243-a848-7008810db8a0",
    rarity: "rare",
    name: "Zirda, the Dawnwaker",
    oracleText:
        "Companion — Each permanent card in your starting deck has an activated ability. (If this card is your chosen companion, you may put it into your hand from outside the game for {3} as a sorcery.)\nAbilities you activate that aren't mana abilities cost {2} less to activate. This effect can't reduce the mana in that cost to less than one mana.\n{1}, {T}: Target creature can't block this turn.",
    manaCost: {
        generic: 1,
        hybrid: [
            ["R", "W"],
            ["R", "W"],
        ],
    },
    types: ["Creature"],
    supertypes: ["Legendary"],
    subtypes: ["Elemental", "Fox"],
    power: 3,
    toughness: 3,
    // CR 702.139a — Companion is a Mechanics Registry keyword row with
    // `status: "implemented"` (Guard A).
    staticAbilities: ["companion"],
    staticEffects: [
        {
            kind: "cost-modifier",
            appliesToAbility: (
                _source,
                _ctx,
                effectSource,
                ability,
                activatorId
            ) =>
                !!effectSource &&
                activatorId === effectSource.controllerId &&
                ability?.useStack === true,
            costReduction: { X: 2 },
            minTotalMana: 1,
        },
    ],
    activatedAbilities: [
        {
            id: "zirda-cant-block",
            oracleText: "{1}, {T}: Target creature can't block this turn.",
            cost: { mana: { X: 1 }, tap: true },
            useStack: true,
            targetRequirement: { type: "Creature", count: 1 },
            effects: [
                {
                    op: "restrictCombat",
                    restriction: "cant-block",
                    target: { target: 0 },
                },
            ],
        },
    ],
}));

// ─────────────────────────────────────────────────────────────────────────────
// Yorion, Sky Nomad — the fourth companion (issue #11592). Its condition is
// `deckHasTwentyOverMinimum` (gre/companion.ts, CR 702.139a + 100.2a), keyed by
// the card id below.
//
// "When Yorion enters, exile any number of other nonland permanents you own
// and control. Return those cards to the battlefield at the beginning of the
// next end step." — NOT targeted (CR 701.13 exile, picked on resolution): a
// resolution-time `choice` with `count: { min: 0, max: ∞ }` over the
// controller's battlefield (`excludeSource` = "other", `excludeType: Land` =
// "nonland"), the picks exiled one by one, then a `delayedTrigger` (CR 603.7)
// returning the captured picks together (`simultaneous` — one batch entry,
// CR 603.6a) under their owner's control.
// Battlefield permanents are chosen from the controller's side only, so a
// permanent merely controlled (stolen) is offered although not owned.
// hand-tail: Companion — Your starting deck contains at least twenty cards more than the minimum deck size. (#11592)
// hand-tail: When {self} enters, exile any number of other nonland permanents you own and control. Return those cards to the battlefield at the beginning of the next end step. (#11592)
export const yorion = defineCard(() => ({
    // Literal copy of `gre/companion.ts`'s `YORION_ID` (import-cycle rationale
    // as for `lutri` above).
    id: "275426c4-c14e-47d0-a9d4-24da7f6f6911",
    rarity: "rare",
    name: "Yorion, Sky Nomad",
    oracleText:
        "Companion — Your starting deck contains at least twenty cards more than the minimum deck size. (If this card is your chosen companion, you may put it into your hand from outside the game for {3} as a sorcery.)\nFlying\nWhen Yorion enters, exile any number of other nonland permanents you own and control. Return those cards to the battlefield at the beginning of the next end step.",
    manaCost: {
        generic: 3,
        hybrid: [
            ["W", "U"],
            ["W", "U"],
        ],
    },
    types: ["Creature"],
    supertypes: ["Legendary"],
    subtypes: ["Bird", "Serpent"],
    power: 4,
    toughness: 5,
    staticAbilities: ["companion", "flying"],
    triggerDescriptors: [
        {
            id: "yorion-etb",
            oracleText:
                "When Yorion enters, exile any number of other nonland permanents you own and control. Return those cards to the battlefield at the beginning of the next end step.",
            head: { kind: "entered", scope: "self" },
            effects: [
                {
                    op: "choice",
                    kind: "choose-permanents",
                    player: "controller",
                    zone: "battlefield",
                    filter: { excludeType: "Land", excludeSource: true },
                    count: { min: 0, max: Number.MAX_SAFE_INTEGER },
                    prompt: "Exile any number of other nonland permanents you own and control.",
                    bind: "$picked",
                },
                {
                    op: "forEach",
                    select: { set: "bound", ref: "$picked" },
                    effects: [{ op: "exile", target: { ref: "$each" } }],
                },
                {
                    op: "delayedTrigger",
                    timing: "next-end-step",
                    oracleText:
                        "Return those cards to the battlefield at the beginning of the next end step.",
                    capture: {
                        $c: { select: { set: "bound", ref: "$picked" } },
                    },
                    effects: [
                        {
                            op: "forEach",
                            select: { set: "bound", ref: "$c" },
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
    ],
}));
