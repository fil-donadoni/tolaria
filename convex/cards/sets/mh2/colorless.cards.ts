// mh2 (Modern Horizons 2) — colorless cards (ADR 0043 colour split). Modern
// Scryfall oracle text is authoritative (ADR 0004). Lands and colourless
// artifacts (no coloured cost) live here per the colour-split convention.

import { defineCard, AURA_AFFECTS_HOST } from "../../types";
import type { SpellContext, StaticKeywordGrant } from "../../types";
import { constructArtifactsYouControlToken } from "../../sharedTokens";
import { equipAbility } from "../../abilities/equipment";
import { MODULAR_TRIGGER_ID } from "../../abilities/modular";

// Yavimaya, Cradle of Growth — "Each land is a Forest in addition to its
// other land types." (CR 305.7, 611 — layer 4 subtype addition.) Same
// `subtype-add` shape as Urborg, Tomb of Yawgmoth
// (`convex/cards/sets/plc/colorless.cards.ts`) — see that card's comment for the
// full rationale. No explicit `activatedAbilities` needed: Yavimaya's own
// effect adds "Forest" to its own live `subtypes`, and the engine's
// basic-land-type mana inference grants the {T}: Add {G} ability for free.
// hand-tail: Each land is a Forest in addition to its other land types. (#8505)
export const yavimayaCradleOfGrowth = defineCard(() => ({
    id: "4e4b6e22-93b2-4896-bba5-0ceaa5d8ea3c",
    rarity: "rare",
    name: "Yavimaya, Cradle of Growth",
    oracleText: "Each land is a Forest in addition to its other land types.",
    manaCost: {},
    supertypes: ["Legendary"],
    types: ["Land"],
    staticEffects: [
        {
            kind: "subtype-add",
            // CR 613.8a clause (b) — the predicate reads the target's card TYPES
            // and nothing else, the same shape as Urborg, Tomb of Yawgmoth's.
            // What makes this effect depend on Blood Moon / Magus of the Moon is
            // the EXISTENCE limb: this land is itself nonbasic, so their subtype
            // replacement takes away "all abilities generated from its rules
            // text" (CR 305.7) and this effect ceases to exist.
            reads: [{ characteristic: "types", values: ["Land"] }],
            applies: (target) => target.types.includes("Land"),
            subtypes: ["Forest"],
        },
    ],
}));

// ───────────────────────────────────────────────────────────────────────────
// Urza's Saga (issue #1884, parent PRD #1878, design record ADR 0078) — the
// first consumer of the Saga framework (CR 715, #1879), of indefinite
// activated-ability grants + granted mana-ability visibility (CR 611.2c /
// 605.1a, #1880) and of `EffectCardFilter.manaCostEquals` (CR 202.3b, #1881).
// ───────────────────────────────────────────────────────────────────────────

/** The Construct chapter II's granted ability makes (CR 111.1 / 707.2) — the
 *  shared "0/0 Construct that gets +1/+1 for each artifact you control" shape
 *  (`cards/sharedTokens.ts`), the other consumer being Urza, Lord High
 *  Artificer's ETB (`sets/mh1/blue.cards.ts`, issue #2371). See that factory's own
 *  doc comment for why the CDA rides a `staticEffectKeys` KEY rather than an
 *  inline closure, and why the art is a per-consumer argument rather than part
 *  of the shared spec.
 *
 *  `imagePrintId` is pinned by hand, not left to the the Card Prints table's Token Prints
 *  lockfile: this spec is handed to `SpellContext.createToken` from a
 *  `resolve()` closure, which the DSL art guard
 *  (`cards/__tests__/tokenPrintLookup.test.ts`, issue #1305) cannot see — the
 *  documented blind spot, same as `sets/ncc/colorless.cards.ts`. The id is the mh2
 *  Construct token print reverse-linked from Urza's Saga's own Scryfall
 *  `all_parts`, so it is this card's own printing's token. */
const URZAS_SAGA_CONSTRUCT_TOKEN = constructArtifactsYouControlToken(
    "a7caaf39-8f16-4f1d-bee6-a45674306319"
);

/** Chapter II's granted ability body.
 *
 *  DSL-first exception (ADR 0045, `.claude/rules/gre-development.md`
 *  § DSL-first authoring) — PROTOCOL-LIKE, recorded justification: the token
 *  this creates carries a characteristic-defining P/T (`pt-cda`), which is a
 *  `compute` CLOSURE evaluated at layer-read time. The DSL's token spec
 *  (`EffectTokenSpec`) is a JSON-pure allowlist by construction (ADR 0046,
 *  enforced by `isEffectTokenSpec` in `gre/effects/validate.ts`) and therefore
 *  has no `staticEffects` slot — and cannot get one without breaking the
 *  serializability invariant the whole Effect Script grammar rests on. This is
 *  NOT the "the Op I need doesn't exist yet" case: `createToken` exists and is
 *  used everywhere; what cannot be expressed as JSON is a CDA, by definition.
 *  `TokenSpec.staticEffectKeys` + `SpellContext.createToken` is the shipped
 *  mechanism for exactly this (`ncc/colorless.cards.ts` precedent). */
function createUrzasSagaConstruct(ctx: SpellContext): void {
    ctx.createToken(URZAS_SAGA_CONSTRUCT_TOKEN, ctx.controller, 1);
}

// Urza's Saga — `Enchantment Land — Urza's Saga`. TWO subtypes, not one:
// "Urza's" is a LAND type (CR 205.3i, alongside Mine / Power-Plant / Tower)
// and "Saga" an ENCHANTMENT type (CR 205.3h). Written as the single string
// "Urza's Saga" the card would not be a Saga at all — `isSaga` reads
// `subtypes.includes("Saga")` — so it would get no lore counter, no chapters
// and no CR 715.4 sacrifice, silently, with every server-side test still
// green (ADR 0078 §4).
//
// It is a Land, so CR 305.9 makes it uncastable — already enforced generically
// (every cast branch in `gre/rules.ts` is guarded by `!types.includes("Land")`);
// it reaches the battlefield only through the land drop.
//
// `oracleText` is VERBATIM Scryfall, stale reminder included: printed Saga
// reminder text still says "after your draw step" even on cards printed years
// after the rule became "as a player's precombat main phase begins"
// (CR 715.3c). Reminder text has no rules meaning (CR 207.2) and the engine
// follows the rule, not the reminder (ADR 0078 context §2).
// hand-tail: I — This Saga gains "{T}: Add {C}." (#8505)
export const urzasSaga = defineCard(() => ({
    id: "c1e0f201-42cb-46a1-901a-65bb4fc18f6c",
    rarity: "rare",
    name: "Urza's Saga",
    oracleText:
        "(As this Saga enters and after your draw step, add a lore counter. Sacrifice after III.)\n" +
        'I — This Saga gains "{T}: Add {C}."\n' +
        "II — This Saga gains \"{2}, {T}: Create a 0/0 colorless Construct artifact creature token with 'This token gets +1/+1 for each artifact you control.'\"\n" +
        "III — Search your library for an artifact card with mana cost {0} or {1}, put it onto the battlefield, then shuffle.",
    manaCost: {},
    types: ["Enchantment", "Land"],
    subtypes: ["Urza's", "Saga"],
    // The two abilities chapters I and II GRANT to the Saga itself. They live
    // on `grantTemplates[]`, not `activatedAbilities[]`, so the Saga does not
    // expose them natively — a chapter's `grantAbility` Op names one by id and
    // `grantActivatedAbilityPermanent` attaches it to the target permanent.
    grantTemplates: [
        {
            // Chapter I's grant. A MANA ability (CR 605.1a): `useStack: false`,
            // so it resolves immediately and never uses the stack (CR 605.3a).
            // `manaProduced` is what the unified mana-tap options list
            // (`getManaTapOptionsDetailed`) reads for a tap mana ability — and
            // since #1880 that list walks the POST-LAYER effective ability set,
            // so this GRANTED ability is a real tap option for the auto-tap
            // solver and the castability probe, not just a client menu entry.
            id: "urzas-saga-mana",
            oracleText: "{T}: Add {C}.",
            cost: { tap: true },
            useStack: false,
            effect: (ctx) => {
                ctx.addMana({ C: 1 });
            },
            manaProduced: { C: 1 },
        },
        {
            // Chapter II's grant. Uses the stack (CR 602.2) — an ordinary
            // activated ability, not a mana ability.
            id: "urzas-saga-construct",
            oracleText:
                '{2}, {T}: Create a 0/0 colorless Construct artifact creature token with "This token gets +1/+1 for each artifact you control."',
            cost: { tap: true, mana: { X: 2 } },
            useStack: true,
            resolve: createUrzasSagaConstruct,
        },
    ],
    chapterAbilities: [
        {
            chapters: [1],
            oracleText: 'I — This Saga gains "{T}: Add {C}."',
            // CR 611.2c — the grant is generated by a RESOLVING ability and
            // has no duration clause, so it lasts indefinitely: `duration` is
            // OMITTED, which routes `grantAbility` to
            // `grantActivatedAbilityPermanent` (issue #1880). A duration here
            // would silently expire the Saga's only mana source at end of turn.
            effects: [
                {
                    op: "grantAbility",
                    target: { ref: "$source" },
                    grantedActivatedId: "urzas-saga-mana",
                },
            ],
        },
        {
            chapters: [2],
            oracleText:
                "II — This Saga gains \"{2}, {T}: Create a 0/0 colorless Construct artifact creature token with 'This token gets +1/+1 for each artifact you control.'\"",
            effects: [
                {
                    op: "grantAbility",
                    target: { ref: "$source" },
                    grantedActivatedId: "urzas-saga-construct",
                },
            ],
        },
        {
            chapters: [3],
            oracleText:
                "III — Search your library for an artifact card with mana cost {0} or {1}, put it onto the battlefield, then shuffle.",
            // "with MANA COST {0} or {1}" is CR 202.3b's printed cost, NOT mana
            // value: `manaValueAtMost: 1` would wrongly admit every {X}-cost
            // artifact (Chalice of the Void, Engineered Explosives) and every
            // coloured mana-value-1 one. `manaCostEquals` (issue #1881) is the
            // exact structural match; its array form is OR. `{}` is the real
            // encoding of the printed cost {0} (Ornithopter writes exactly
            // that) and `{ X: 1 }` is the printed cost {1} — a numeric `X` is
            // the fixed generic slot, not a variable {X} marker (which is
            // `X: "X"`). Artifact LANDS are excluded for free:
            // `manaCostForCardFilter` returns `undefined` for a Land (no
            // printed land has a mana cost, CR 202.1) and the filter fails
            // CLOSED on it — which is the real ruling.
            //
            // No `sacrifice` Op: chapter III does NOT sacrifice the Saga.
            // CR 715.4's state-based action does, once the chapter has LEFT
            // the stack (`checkSagaSacrificeSBA`, `gre/sba.ts`).
            effects: [
                {
                    op: "choice",
                    kind: "search-library",
                    player: "controller",
                    zone: "library",
                    filter: {
                        type: "Artifact",
                        manaCostEquals: [{}, { X: 1 }],
                    },
                    // CR 701.23b — a stated quality never compels the find.
                    count: { min: 0, max: 1 },
                    prompt: "Search your library for an artifact card with mana cost {0} or {1}.",
                    bind: "$picked",
                },
                {
                    op: "moveZone",
                    cards: { ref: "$picked" },
                    player: "controller",
                    from: "library",
                    to: "battlefield",
                },
                { op: "libraryLook", action: "shuffle", player: "controller" },
            ],
        },
    ],
}));

// Kaldra Compleat (issue #1340, parent PRD #620; closes the #679 Living
// Weapon stub) — Living weapon on the biggest possible statline.
//
//  - Living weapon (CR 702.92a) — the bare keyword, expanded into the
//    shared self-ETB trigger (createToken Germ + `attach`, ADR 0065). The
//    Germ arrives as a 0/0 and is immediately a 5/5 indestructible
//    first-striker, which is the whole point of the card.
//  - "Indestructible" on the line by itself is the EQUIPMENT's own printed
//    keyword (CR 702.12), not a grant — hence `staticAbilities`, separate
//    from the `keyword-grant` that hands indestructible to the host.
//  - The quoted ability inside the grant clause is a granted TRIGGERED
//    ability (CR 702.6d / 611): it lives on `triggeredGrantTemplates[]` and
//    is pushed onto the host by a `triggered-grant` static, the Lavaspur
//    Boots / Energy Flux convention. Kept OFF `triggeredAbilities` so Kaldra
//    Compleat itself (never a creature, never a combat-damage source) can't
//    fire its own copy. Inside the template `self` is the RECIPIENT — the
//    equipped creature — so `source: "self"` in the factory means "the
//    equipped creature dealt the damage", and `$event.damagedPermanent`
//    (ADR 0049) names the creature it damaged. Same shape as Voracious
//    Cobra's destroy trigger (`inv/multicolor.cards.ts`), with `exile` instead.
// hand-tail: Equipped creature gets +5/+5 and has first strike, trample, indestructible, haste, and "Whenever this creature deals combat damage to a creature, exile that creature." (#8505)
export const kaldraCompleat = defineCard(() => ({
    id: "87cc2855-6b14-44dd-a398-7dc2bbae081f",
    name: "Kaldra Compleat",
    rarity: "mythic",
    oracleText:
        'Living weapon\nIndestructible\nEquipped creature gets +5/+5 and has first strike, trample, indestructible, haste, and "Whenever this creature deals combat damage to a creature, exile that creature."\nEquip {7}',
    manaCost: { generic: 7 },
    types: ["Artifact"],
    supertypes: ["Legendary"],
    subtypes: ["Equipment"],
    // CR 702.92a — the bare keyword: `expandEquipmentAttachTokens` builds
    // its Germ trigger at the `getDefinition` seam.
    staticAbilities: ["living weapon", "indestructible"],
    staticEffects: [
        {
            kind: "pt-buff",
            applies: AURA_AFFECTS_HOST,
            power: 5,
            toughness: 5,
        },
        {
            kind: "keyword-grant",
            applies: AURA_AFFECTS_HOST,
            keyword: "first strike",
        },
        {
            kind: "keyword-grant",
            applies: AURA_AFFECTS_HOST,
            keyword: "trample",
        },
        {
            kind: "keyword-grant",
            applies: AURA_AFFECTS_HOST,
            keyword: "indestructible",
        },
        {
            kind: "keyword-grant",
            applies: AURA_AFFECTS_HOST,
            keyword: "haste",
        },
        {
            kind: "triggered-grant",
            applies: AURA_AFFECTS_HOST,
            abilityId: "kaldra-compleat-granted-exile",
        },
    ],
    triggerGrantDescriptors: [
        {
            id: "kaldra-compleat-granted-exile",
            oracleText:
                "Whenever this creature deals combat damage to a creature, exile that creature.",
            // `self` here is the permanent CARRYING the granted ability (the
            // equipped creature) — the damage source the Oracle text means.
            // CR 510 — combat damage only, and only damage dealt to a
            // creature (a planeswalker/battle/player hit does not qualify).
            head: {
                kind: "damage-dealt",
                source: "self",
                recipient: "creature",
                combat: true,
            },
            effects: [
                { op: "exile", target: { ref: "$event.damagedPermanent" } },
            ],
        },
    ],
    activatedAbilities: [
        equipAbility({
            id: "kaldra-compleat-equip",
            cost: { generic: 7 },
            oracleText: "Equip {7}",
        }),
    ],
}));

// Nettlecyst (issue #1340, parent PRD #620) — Living weapon with a
// board-scaling buff. The buff is a `pt-buff` `computeFor`
// (CR 613.4c) rather than a flat pair: "+1/+1 for each artifact and/or
// enchantment YOU control" is re-read at stat-read time, and "you" is the
// EQUIPMENT's controller (CR 109.5), not the equipped creature's — the two
// differ once a control-change effect steals the host (the Equipment stays
// attached, CR 301.5c). Nettlecyst counts ITSELF (it is an artifact you
// control), so a lone Nettlecyst on an otherwise empty board makes its Germ
// a 1/1 — CR 604.3's "each" is a live board count with no self-exclusion.
// hand-tail: Equipped creature gets +1/+1 for each artifact and/or enchantment you control. (#8505)
export const nettlecyst = defineCard(() => ({
    id: "4a0bb5dc-75a6-4bd6-81f8-611197fb0fba",
    name: "Nettlecyst",
    rarity: "rare",
    oracleText:
        "Living weapon (When this Equipment enters, create a 0/0 black Phyrexian Germ creature token, then attach this to it.)\nEquipped creature gets +1/+1 for each artifact and/or enchantment you control.\nEquip {2}",
    manaCost: { generic: 3 },
    types: ["Artifact"],
    subtypes: ["Equipment"],
    // CR 702.92a — the bare keyword: `expandEquipmentAttachTokens` builds
    // its Germ trigger at the `getDefinition` seam.
    staticAbilities: ["living weapon"],
    staticEffects: [
        {
            kind: "pt-buff",
            applies: AURA_AFFECTS_HOST,
            computeFor: (source, state) => {
                const n = state.players
                    .flatMap((pl) => pl.battlefield)
                    .filter(
                        (c) =>
                            c.controllerId === source.controllerId &&
                            (c.types.includes("Artifact") ||
                                c.types.includes("Enchantment"))
                    ).length;
                return { power: n, toughness: n };
            },
        },
    ],
    activatedAbilities: [
        equipAbility({
            id: "nettlecyst-equip",
            cost: { generic: 2 },
            oracleText: "Equip {2}",
        }),
    ],
}));

// Scion of Draco — {12} Artifact Creature — Dragon 4/4 (MH2). The cast leg is
// Draco's self-host Domain reduction ({2} per basic land type; CR 601.2f,
// see `convex/cards/sets/pls/colorless.cards.ts`). The last line is five
// colour-conditional keyword grants over every creature its controller
// controls, itself included (CR 611, 613.1f layer 6). Colour is read through
// `ctx.getColors`, so a layer-5 colour change moves the grants with it.
// hand-tail: Each creature you control has vigilance if it's white, hexproof if it's blue, lifelink if it's black, first strike if it's red, and trample if it's green. (#8670)
export const scionOfDraco = defineCard(() => ({
    id: "3e7da55c-7f05-46b2-aa3c-17f8d5df46bb", // MH2 234
    rarity: "mythic",
    name: "Scion of Draco",
    oracleText:
        "Domain — This spell costs {2} less to cast for each basic land type among lands you control.\nFlying\nEach creature you control has vigilance if it's white, hexproof if it's blue, lifelink if it's black, first strike if it's red, and trample if it's green.",
    manaCost: { X: 12 },
    types: ["Artifact", "Creature"],
    subtypes: ["Dragon"],
    power: 4,
    toughness: 4,
    staticAbilities: ["flying"],
    selfCostReduction: {
        costReduction: { perCount: { X: 2 }, countMode: "domain" },
    },
    staticEffects: (
        [
            ["W", "vigilance"],
            ["U", "hexproof"],
            ["B", "lifelink"],
            ["R", "first strike"],
            ["G", "trample"],
        ] as const
    ).map(
        ([color, keyword]): StaticKeywordGrant => ({
            kind: "keyword-grant" as const,
            applies: (target, source, ctx) =>
                target.types.includes("Creature") &&
                target.controllerId === source.controllerId &&
                ctx.getColors(target).includes(color),
            keyword,
        })
    ),
}));

// Zabaz, the Glimmerwasp — Modular 1 (CR 702.43a, the `"modular 1"` keyword
// string expands into its entry clause and its graveyard trigger) and a
// counter-placement replacement (CR 614.1a, "instead") scoped to MODULAR
// TRIGGERS: the `counter-count` descriptor's `byTriggeredAbility` names the
// injected trigger's id, so the bonus applies to counters a modular trigger
// puts on a creature its controller controls — Zabaz's own and any other
// permanent's — and never to the "enters with" half of modular, which is a
// static ability, not a triggered one.
// hand-tail: If a modular triggered ability would put one or more +1/+1 counters on a creature you control, that many plus one +1/+1 counters are put on it instead. (#10590)
export const zabazTheGlimmerwasp = defineCard(() => ({
    id: "8c1cce91-7c81-45d9-bbec-b085e794791d",
    name: "Zabaz, the Glimmerwasp",
    rarity: "rare",
    oracleText:
        "Modular 1\nIf a modular triggered ability would put one or more +1/+1 counters on a creature you control, that many plus one +1/+1 counters are put on it instead.\n{R}: Destroy target artifact you control.\n{W}: Zabaz gains flying until end of turn.",
    manaCost: { X: 1 },
    types: ["Artifact", "Creature"],
    supertypes: ["Legendary"],
    subtypes: ["Insect"],
    power: 0,
    toughness: 0,
    staticAbilities: ["modular 1"],
    compiledReplacements: [
        {
            kind: "counter-count",
            id: "zabaz-the-glimmerwasp-modular-plus-one",
            oracleText:
                "If a modular triggered ability would put one or more +1/+1 counters on a creature you control, that many plus one +1/+1 counters are put on it instead.",
            counterType: "+1/+1",
            controller: "you",
            byTriggeredAbility: MODULAR_TRIGGER_ID,
            outcome: { kind: "modify-count", delta: 1 },
        },
    ],
    activatedAbilities: [
        {
            id: "zabaz-the-glimmerwasp-ability",
            oracleText: "{R}: Destroy target artifact you control.",
            cost: { mana: { R: 1 } },
            useStack: true,
            effects: [{ op: "destroy", target: { target: 0 } }],
            targetRequirement: {
                type: "Artifact",
                count: 1,
                controller: "you",
            },
        },
        {
            id: "zabaz-the-glimmerwasp-ability-2",
            oracleText: "{W}: Zabaz gains flying until end of turn.",
            cost: { mana: { W: 1 } },
            useStack: true,
            effects: [
                {
                    op: "grantAbility",
                    target: { ref: "$source" },
                    ability: "flying",
                    duration: { phase: "end-of-turn" },
                },
            ],
        },
    ],
}));
