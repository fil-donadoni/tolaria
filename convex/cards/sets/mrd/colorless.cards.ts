// mrd (Mirrodin) — colorless cards (ADR 0043 colour split). Modern Scryfall
// oracle text is authoritative (ADR 0004). Lands and colourless artifacts
// (no coloured cost) live here per the colour-split convention.

import type { SpellContext } from "../../types";
import { defineCard, AURA_AFFECTS_HOST } from "../../types";
import { makeTalisman } from "../../abilities";
import { affinityForArtifacts } from "../../abilities/affinity";
import { equipAbility } from "../../abilities/equipment";

const CHROME_MOX_ID = "6a058e68-70af-4a64-859c-c881e5578368";
const CHROME_MOX_COLORS = ["W", "U", "B", "R", "G"] as const;

// Chrome Mox — {0} Artifact (Vintage Cube FREE: ETB/dies/attack triggers,
// issue #679). "Imprint — When this artifact enters, you may exile a
// nonartifact, nonland card from your hand. {T}: Add one mana of any of the
// exiled card's colors." "Imprint" is not a censused mechanic
// (mechanicsRegistry.ts has no `imprint` row) but the card's actual rules
// text needs no such keyword string — it is a plain ETB choice + exile
// (CR 603.6a / 701.13) plus a colour-gated mana ability (CR 605.1a), both
// composable from shipped primitives.
//
// PROTOCOL (own-hand exile, precedent: Ice Cauldron / Elkin Bottle,
// convex/cards/sets/ice/colorless.cards.ts): "you may exile a ... card from your
// hand" has no Effect Script Op skin (the DSL `exile` Op only takes an
// on-battlefield/stack object ref, not a hand-zone choice pick — issue #679
// audit). The ETB composes shipped SpellContext primitives directly:
// `requestChoice(zone:"hand")` + `moveCardById(..., "exile")` (CR 406.2/406.3
// — the imprinted card is exiled FACE UP and both players may read it).
//
// The exiled card's colours are stamped as zero-weight counters
// (`imprint-<color>`) on Chrome Mox's own instance — CR 122 counters are a
// general per-instance numeric store, read back here only while Chrome Mox
// is still on the battlefield (its own mana ability), so this does not hit
// the "counter value unreadable once its holder leaves play" ceiling that
// blocks a leave-triggered reader (see Skyclave Apparition, split out
// separately in znr/white.cards.ts). `getManaChoices` (board-conditional mana
// choices, Fellwar Stone's own mechanism) reads them back to offer exactly
// the exiled card's colours; a card with no colours (or no imprint) offers
// none.
// hand-tail: {T}: Add one mana of any of the exiled card's colors. (#8505)
export const chromeMox = defineCard(() => ({
    id: CHROME_MOX_ID,
    name: "Chrome Mox",
    rarity: "rare",
    oracleText:
        "Imprint — When this artifact enters, you may exile a nonartifact, nonland card from your hand.\n{T}: Add one mana of any of the exiled card's colors.",
    manaCost: {},
    types: ["Artifact"],
    triggerDescriptors: [
        {
            id: "chrome-mox-imprint",
            oracleText:
                "When this artifact enters, you may exile a nonartifact, nonland card from your hand.",
            head: { kind: "entered", scope: "self" },
            resolve: (ctx: SpellContext) => {
                const candidates = ctx
                    .getHandCards(ctx.controller)
                    .filter(
                        (c) =>
                            !c.types.includes("Artifact") &&
                            !c.types.includes("Land")
                    );
                if (candidates.length === 0) return;
                const picks = ctx.requestChoice({
                    playerId: ctx.controller,
                    choiceId: `chrome-mox-imprint-${ctx.sourceInstanceId}`,
                    kind: "choose-hand-card",
                    zone: "hand",
                    count: { min: 0, max: 1 },
                    candidateIds: candidates.map((c) => c.id),
                    prompt: "Chrome Mox: exile a nonartifact, nonland card from your hand (or skip).",
                });
                if (picks === undefined) return; // suspended for the choice
                const cardId = picks[0];
                if (!cardId) return;
                const card = candidates.find((c) => c.id === cardId);
                // CR 406.2 — the imprinted card is exiled FACE UP (Chrome Mox
                // names no face-down exile), so both players can read which
                // colours the Mox now taps for.
                ctx.moveCardById(ctx.controller, cardId, "hand", "exile");
                // CR 111 (issue #791) — pin the imprinted card to the Mox so
                // the board renders it attached to its permanent (Banishing
                // Light treatment) instead of loose in the exile pile. This is
                // what makes "imprint" legible at a glance; the `imprint-*`
                // counters below stay the machine-readable colour store the
                // mana ability reads, and are hidden from the counter badges.
                ctx.linkExileToSource(cardId, ctx.sourceInstanceId);
                for (const color of card?.colors ?? []) {
                    ctx.addCounter(
                        { type: "permanent", id: ctx.sourceInstanceId },
                        `imprint-${color}`,
                        1
                    );
                }
            },
        },
    ],
    activatedAbilities: [
        {
            id: "chrome-mox-mana",
            oracleText: "{T}: Add one mana of any of the exiled card's colors.",
            cost: { tap: true },
            useStack: false,
            canActivate: (source) =>
                CHROME_MOX_COLORS.some(
                    (c) => (source.counters?.[`imprint-${c}`] ?? 0) > 0
                ),
            // CR 106.1 — the real per-activation colour choice is resolved by
            // `getManaChoices` (server + client share the same list, ADR
            // matches Fellwar Stone); `effect` is the required-but-unreached
            // fallback for this choice-ability shape (mirrors Birds of
            // Paradise, lea/green.cards.ts).
            effect: (ctx) => ctx.addMana({ W: 1 }),
            // Fallback / representative list (all five colours) for
            // best-effort callers without a board snapshot (affordability,
            // autoTap) — mirrors Fellwar Stone (drk/colorless.cards.ts). Also
            // load-bearing for `getActivatedManaAbility` (gre/constants.ts),
            // which gates on `manaProduced || manaChoices` and does not look
            // at `getManaChoices` alone; without this static fallback Chrome
            // Mox's mana ability would be invisible to the tap-for-mana
            // pipeline entirely (issue #679 fix). The engine overrides this
            // with `getManaChoices` whenever a board snapshot exists.
            // `canActivate` above (issue #947) is the availability gate every
            // consumer of this static list now consults FIRST — an
            // un-imprinted Mox is excluded before this fallback is ever read,
            // so the "all five colours" shape here is purely representative,
            // never surfaced as a real tap-for-mana option with no imprint.
            manaChoices: CHROME_MOX_COLORS.map((c) => ({ [c]: 1 })),
            getManaChoices: (source) =>
                CHROME_MOX_COLORS.filter(
                    (c) => (source.counters?.[`imprint-${c}`] ?? 0) > 0
                ).map((c) => ({ [c]: 1 })),
        },
    ],
}));

// Talisman of Progress / Dominance — {2} artifact mana rocks (Vintage Cube
// free tranche, issue #675, ADR 0041). See `makeTalisman` in
// `convex/cards/abilities/index.ts` for the shared painland-shaped ability.
export const talismanOfProgress = defineCard(() =>
    makeTalisman({
        id: "41ff849e-2439-4690-8aa4-769039b6da4c",
        name: "Talisman of Progress",
        rarity: "uncommon",
        colors: ["W", "U"],
    })
);

export const talismanOfDominance = defineCard(() =>
    makeTalisman({
        id: "991037a2-fea2-49f5-8ace-ebbf9f678cff",
        name: "Talisman of Dominance",
        rarity: "uncommon",
        colors: ["U", "B"],
    })
);

// Aether Spellbomb — {1} Artifact (Vintage Cube FREE misc value/utility,
// issue #687). "{U}, Sacrifice this artifact: Return target creature to its
// owner's hand. {1}, Sacrifice this artifact: Draw a card." Two independent
// activated abilities (CR 602.1), each with a mana + sacrifice-self cost
// (`sacrifice: true`, CR 118.5 / 701.21). The effects compose live Ops only:
// `moveZone` to hand (CR 400.7 bounce) and `draw` (CR 121.1).
export const aetherSpellbomb = defineCard(() => ({
    id: "f3792e8b-4ad7-4e2d-994c-c4eaac0fa55f",
    rarity: "common",
    name: "Aether Spellbomb",
    oracleText:
        "{U}, Sacrifice this artifact: Return target creature to its owner's hand.\n{1}, Sacrifice this artifact: Draw a card.",
    manaCost: { X: 1 },
    types: ["Artifact"],
    activatedAbilities: [
        {
            id: "aether-spellbomb-bounce",
            oracleText:
                "{U}, Sacrifice this artifact: Return target creature to its owner's hand.",
            cost: { mana: { U: 1 }, sacrifice: true },
            useStack: true,
            targetRequirement: { type: "Creature", count: 1 },
            effects: [{ op: "moveZone", target: { target: 0 }, to: "hand" }],
        },
        {
            id: "aether-spellbomb-draw",
            oracleText: "{1}, Sacrifice this artifact: Draw a card.",
            cost: { mana: { X: 1 }, sacrifice: true },
            useStack: true,
            effects: [{ op: "draw", player: "controller", count: 1 }],
        },
    ],
}));

// Lightning Greaves — {2} Artifact — Equipment (Vintage Cube FREE wave 3,
// issue #1530, parent PRD #1525). "Equipped creature has haste and shroud.
// Equip {0}." Precedent: Skullclamp (`dst/colorless.cards.ts`) proves the Equip
// spine (`attach` Op, sorcery-speed-only targeted activated ability);
// Cori-Steel Cutter (`tdm/red.cards.ts`) proves the `keyword-grant` P/T+keyword
// combo (there: +1/+1, trample, haste, all `AURA_AFFECTS_HOST`-scoped); this
// card's own haste grant is the identical `keyword-grant` shape.
//
// Shroud (CR 702.18) is NOT itself a keyword-grant-only effect — every
// printed-shroud card in this catalogue (Blastoderm, `nem/green.cards.ts`; the
// Mechanics Registry `shroud` row, status "implemented") pairs the
// `staticAbilities: ["shroud"]` reminder string with a `permanent-guard`
// staticEffect (`cantBeTargeted: true`) that `isGuardedAgainst`
// (`gre/permanentGuard.ts`) actually reads. Sterling Grove
// (`inv/multicolor.cards.ts`) is the precedent for a GRANTED (not self-printed)
// shroud: it pairs a `keyword-grant` (the reminder string) with a
// `permanent-guard` (the real enforcement), BOTH scoped by the same
// predicate — here `AURA_AFFECTS_HOST` instead of Sterling Grove's
// enchantment-group filter, since Lightning Greaves grants to its equipped
// HOST specifically (CR 303.4-style attach relationship), not a battlefield-
// wide group. As of issue #959's dynamic-grant bridge, the bare keyword
// string is ALSO independently enforced: `isGuardedAgainst`'s `hasShroud`
// helper reads `staticAbilities` directly (mirroring the existing
// `hasHexproof` bridge for CR 702.11b), so even a hypothetical grant that
// forgot the paired `permanent-guard` staticEffect would still be honoured.
// The explicit `permanent-guard` here is kept anyway — belt-and-braces,
// matching the established per-card pattern — not because the string alone
// is inert.
export const lightningGreaves = defineCard(() => ({
    id: "61a28870-cf78-4323-9d82-cee764067764",
    name: "Lightning Greaves",
    rarity: "uncommon",
    oracleText: "Equipped creature has haste and shroud.\nEquip {0}",
    manaCost: { generic: 2 },
    types: ["Artifact"],
    subtypes: ["Equipment"],
    staticEffects: [
        {
            kind: "keyword-grant",
            applies: AURA_AFFECTS_HOST,
            keyword: "haste",
        },
        {
            kind: "keyword-grant",
            applies: AURA_AFFECTS_HOST,
            keyword: "shroud",
        },
        {
            kind: "permanent-guard",
            id: "lightning-greaves-shroud",
            applies: AURA_AFFECTS_HOST,
            cantBeTargeted: true,
        },
    ],
    activatedAbilities: [
        equipAbility({
            id: "lightning-greaves-equip",
            cost: {},
            oracleText: "Equip {0}",
        }),
    ],
}));

// Frogmite — {4} Artifact Creature — Frog, 2/2 (MRD 172). "Affinity for
// artifacts (This spell costs {1} less to cast for each artifact you
// control.)" Modern Scryfall oracle text is authoritative (ADR 0004).
//
// The Affinity KEYWORD (CR 702.41, PRD #702 / ADR 0063) in its purest form:
// the card has no other rules text at all. `affinityForArtifacts()` spreads
// both the `staticAbilities` reminder string and the `selfCostReduction` that
// enforces it (see `convex/cards/abilities/affinity.ts`).
//
// Frogmite is the card that proves a spell NEVER counts ITSELF: affinity
// functions while the spell is on the stack (702.41a), and
// `resolveCostReductionGeneric` counts the announcing player's BATTLEFIELD, so
// the Frogmite being cast is not among the artifacts it counts. With four
// other artifacts out it costs {0} — there is no `minTotalMana` floor
// (CR 601.2f lets a reduction reach zero).
export const frogmite = defineCard(() => ({
    id: "ff504dcb-2eb8-4b3c-a8b9-29697739b649", // MRD 172
    name: "Frogmite",
    rarity: "common",
    oracleText:
        "Affinity for artifacts (This spell costs {1} less to cast for each artifact you control.)",
    manaCost: { X: 4 },
    types: ["Artifact", "Creature"],
    subtypes: ["Frog"],
    power: 2,
    toughness: 2,
    ...affinityForArtifacts(),
}));

// Chalice of the Void — {X}{X} Artifact. "This artifact enters with X charge
// counters on it." (CR 614.1c / 107.3m — the grammar already reads this line,
// `entersWith.counters` with the cast X) + "Whenever a player casts a spell
// with mana value equal to the number of charge counters on this artifact,
// counter that spell."
//
// The trigger is an ordinary any-caster SPELL_CAST ability (CR 603.2). The
// "mana value equal to" clause is part of the TRIGGER EVENT, so it is decided
// when the spell is cast (a `matches`-time condition), not on resolution: a
// Chalice removed in response still counters the spell (CR 113.7a, the trigger
// is independent of its source once on the stack). The spell's mana value is the
// stack value, X included (CR 202.3e), carried on `SpellCastEvent.spellManaValue`
// by the one emitter. The counter is read off the artifact at that same moment;
// an absent tally is zero (Chalice cast for X=0 counters {0}-value spells).
// The counter itself is the shared `$event.spell` stack-object Op shape
// (Decree of Silence, scg/blue.cards.ts).
// hand-tail: Whenever a player casts a spell with mana value equal to the number of charge counters on this artifact, counter that spell. (#8851)
export const chaliceOfTheVoid = defineCard(() => ({
    id: "1a02ca71-5e39-4a5f-aaba-a1e3e10a6a3e",
    name: "Chalice of the Void",
    rarity: "rare",
    oracleText:
        "This artifact enters with X charge counters on it.\nWhenever a player casts a spell with mana value equal to the number of charge counters on this artifact, counter that spell.",
    manaCost: { X: "X", xFactor: 2 },
    types: ["Artifact"],
    entersWith: { counters: [{ type: "charge", count: "X" }] },
    triggerDescriptors: [
        {
            id: "chalice-of-the-void-counter",
            oracleText:
                "Whenever a player casts a spell with mana value equal to the number of charge counters on this artifact, counter that spell.",
            head: { kind: "spell-cast", scope: "any" },
            // CR 603.2 — part of the trigger event, tested once as the spell
            // is cast: its mana value equals the charge counters on this
            // artifact at that moment.
            // compiler-gap: a spell with mana value equal to the number of charge counters on this artifact (#12798)
            narrow: (event, self) =>
                event.type === "SPELL_CAST" &&
                event.spellManaValue !== undefined &&
                event.spellManaValue === (self.counters?.charge ?? 0),
            effects: [{ op: "counter", target: { ref: "$event.spell" } }],
        },
    ],
}));
