// TLA — white cards, split by colour per ADR 0043. The registry's
// `import * as tla from "./sets/tla/index.cards"` re-exports this module.
// Cards are classified by the colour identity of their mana cost (CR 202.2):
// lands and colourless artifacts (no coloured cost) live in colorless.ts.

import { defineCard, PERMANENT_TYPES } from "../../types";
import type { EffectTokenSpec, SpellContext } from "../../types";
import { waterbendCost } from "../../abilities/waterbend";

// Aang's Iceberg — {2}{W} Enchantment (Vintage Cube FREE: ETB/dies/attack
// triggers, issue #679). "Flash. When this enchantment enters, exile up to
// one other target nonland permanent until this enchantment leaves the
// battlefield. Waterbend {3}: Sacrifice this enchantment. If you do, scry 2."
//
// O-Ring idiom (precedent: Portable Hole, afr/white.cards.ts; Banishing Light,
// jou/white.ts). TARGETING (CR 603.3d, issue #1193): "up to one other target
// nonland permanent" is a REAL target chosen when the ETB trigger is put on
// the stack — declared as a `targetRequirement` on the TriggeredAbility
// (`raiseTriggerTargetSelection` in gre/rules.ts), NOT a resolution-time
// `requestChoice`. That makes it subject to hexproof / protection / ward and
// fires "becomes the target of an ability" triggers, which the old
// choice-as-target workaround silently skipped. The leave trigger drives the
// return via the shipped exile-and-return bundle (`exileWithAttachments` /
// `returnExiledForSource`, host-only since Aang's Iceberg's own ability
// doesn't carry attachments along).
//
// "Waterbend {3}" is `waterbendCost` (CR 701.67a). Scry composes shipped
// primitives, no dedicated Op (precedent: Preordain, m11/blue.cards.ts).

const AANGS_ICEBERG_ID = "720fbd87-b1c1-4b3b-97a1-46b943b115e3";

export const aangsIceberg = defineCard(() => ({
    id: AANGS_ICEBERG_ID,
    name: "Aang's Iceberg",
    rarity: "rare",
    oracleText:
        "Flash\nWhen this enchantment enters, exile up to one other target nonland permanent until this enchantment leaves the battlefield.\nWaterbend {3}: Sacrifice this enchantment. If you do, scry 2. (While paying a waterbend cost, you can tap your artifacts and creatures to help. Each one pays for {1}.)",
    manaCost: { X: 2, W: 1 },
    types: ["Enchantment"],
    staticAbilities: ["flash"],
    triggerDescriptors: [
        {
            id: "aangs-iceberg-exile",
            oracleText:
                "When this enchantment enters, exile up to one other target nonland permanent until this enchantment leaves the battlefield.",
            head: { kind: "entered", scope: "self" },
            // CR 603.3d — "up to one OTHER target nonland permanent": a real
            // target chosen when the trigger is put on the stack (not a
            // resolution-time choice), so it is subject to hexproof /
            // protection / ward and fires "becomes the target" triggers.
            // `type: PERMANENT_TYPES minus Land` = "nonland permanent" (the
            // Boomerang idiom, ons/blue.cards.ts); `excludeSource` drops Aang's
            // Iceberg itself ("other"); `count 0..1` = "up to one". Any
            // controller's permanent is eligible (no controller restriction).
            targetRequirement: {
                type: [...PERMANENT_TYPES],
                count: { min: 0, max: 1 },
                excludeTypes: "Land",
                excludeSource: true,
            },
            // CR 701.13 / ADR 0028 — host-only exile ("up to one": if no target
            // is chosen, `{ target: 0 }` resolves to nothing and the Op no-ops,
            // CR 608.2b), keyed to `$source`; the paired leave trigger returns it.
            // Op defaults includeAttachments/returnTapped false (host-only).
            effects: [{ op: "exileWithAttachments", target: { target: 0 } }],
        },
        {
            id: "aangs-iceberg-return",
            oracleText:
                "When this enchantment leaves the battlefield, return the exiled card to the battlefield under its owner's control.",
            head: { kind: "left", scope: "self" },
            // CR 610.3 — the return exists only if the exile did: gated on a
            // bundle held under this source, checked once at the departure.
            condition: { kind: "holds-exile-bundle" },
            // CR 603.7a / ADR 0028 — return the bundle keyed to `$source`. The
            // Op needs only `ctx.sourceInstanceId` (which `effects[]` provides),
            // NOT the leaving object's LKI.
            effects: [{ op: "returnExiledForSource" }],
        },
    ],
    activatedAbilities: [
        {
            id: "aangs-iceberg-waterbend",
            oracleText:
                "Waterbend {3}: Sacrifice this enchantment. If you do, scry 2.",
            cost: waterbendCost(3),
            useStack: true,
            // NOT DSL-migratable (ADR 0045): step 1 alone (`ctx.sacrifice`)
            // maps onto the registered `sacrifice` Op, but `effects[]` is a
            // single ordered list for the whole ability — it cannot be
            // migrated piecemeal while step 2 stays blocked. Step 2's scry
            // drives a `kind: "partition"` `requestChoice` (submit = only the
            // BOTTOM-bound ids; the kept top cards stay in their existing
            // order, unreordered). The registered `scryReorder` Op instead
            // raises a `kind: "order-top"` choice, whose submit contract
            // requires EVERY looked-at card to be placed (both the kept-on-
            // top order AND the bottomed remainder) or the engine throws
            // ("order-top must place every looked-at card once",
            // pendingChoiceSubmit.ts) — an observably different choice
            // protocol, not a pure-refactor swap: the existing per-card test
            // submits only the bottomed id and would need editing to satisfy
            // `order-top`'s full-cover requirement, which the playbook
            // forbids (never edit a test to make a migration pass). Blocked
            // on: a `partition`-kind choice Op (not censused/planned) —
            // `scryReorder` is a genuine behavior change here, not a like-
            // for-like skin.
            resolveSteps: [
                (ctx: SpellContext) => {
                    ctx.sacrifice(ctx.sourceInstanceId);
                },
                (ctx: SpellContext) => {
                    const me = ctx.controller;
                    const topIds = ctx.peekLibraryTop(me, 2);
                    if (topIds.length === 0) return;
                    const toBottom = ctx.requestChoice({
                        playerId: me,
                        choiceId: `aangs-iceberg-scry-${ctx.sourceInstanceId}`,
                        kind: "partition",
                        zone: "library",
                        candidateIds: topIds,
                        count: { min: 0, max: topIds.length },
                        prompt: "Scry 2 — choose any number of cards to put on the bottom (the rest stay on top).",
                    });
                    if (toBottom === undefined) return; // suspended on the scry choice
                    const bottomSet = new Set(toBottom);
                    const keptTop = topIds.filter((id) => !bottomSet.has(id));
                    const all = ctx.peekLibraryTop(me, Number.MAX_SAFE_INTEGER);
                    const topSet = new Set(topIds);
                    const middle = all.filter((id) => !topSet.has(id));
                    ctx.reorderLibraryTop(me, [
                        ...keptTop,
                        ...middle,
                        ...toBottom,
                    ]);
                },
            ],
        },
    ],
}));

// Appa, Steadfast Guardian — {2}{W}{W} Legendary Creature, 3/4, flash, flying.
// CR 701.65a, issue #3551 — the enter trigger airbends every announced permanent
// (`count: { min: 0 }`, CR 601.2c: "any number of" accepts zero); `forEach
// { set: "targets" }` reads an open-ended count no positional slot can. The cast
// trigger reads the zone off the SPELL_CAST event (CR 601.2a), so a spell cast
// off airbend, or off any other exile permission, makes an Ally.
const APPA_STEADFAST_GUARDIAN_ID = "829d91e9-4878-4e55-a262-ac0d55b65d4e";
/** "1/1 white Ally creature token" — pinned to its TLA token print. */
const ALLY_TOKEN: EffectTokenSpec = {
    name: "Ally",
    types: ["Creature"],
    subtypes: ["Ally"],
    power: 1,
    toughness: 1,
    colors: ["W"],
    imagePrintId: "f842c52a-04b6-4625-ba58-45b043ada340",
};
//
// compiler-gap: "When {self} enters, airbend any number of other target nonland permanents you control." (#2693)
export const appaSteadfastGuardian = defineCard(() => ({
    id: APPA_STEADFAST_GUARDIAN_ID,
    name: "Appa, Steadfast Guardian",
    rarity: "mythic",
    oracleText:
        "Flash\nFlying\nWhen Appa enters, airbend any number of other target nonland permanents you control. (Exile them. While each one is exiled, its owner may cast it for {2} rather than its mana cost.)\nWhenever you cast a spell from exile, create a 1/1 white Ally creature token.",
    manaCost: { X: 2, W: 2 },
    types: ["Creature"],
    supertypes: ["Legendary"],
    subtypes: ["Bison", "Ally"],
    power: 3,
    toughness: 4,
    staticAbilities: ["flash", "flying"],
    triggerDescriptors: [
        {
            id: "appa-steadfast-guardian-airbend",
            oracleText:
                "When Appa enters, airbend any number of other target nonland permanents you control.",
            head: { kind: "entered", scope: "self" },
            targetRequirement: {
                type: [...PERMANENT_TYPES],
                count: { min: 0 },
                excludeTypes: "Land",
                controller: "you",
                excludeSource: true,
            },
            effects: [
                {
                    op: "forEach",
                    select: { set: "targets" },
                    effects: [{ op: "airbend", target: { ref: "$each" } }],
                },
            ],
        },
        {
            id: "appa-steadfast-guardian-ally",
            oracleText:
                "Whenever you cast a spell from exile, create a 1/1 white Ally creature token.",
            // CR 601.2a — the zone the spell was cast from, a fact of the cast.
            head: { kind: "spell-cast", scope: "you", castFromZone: "exile" },
            effects: [
                {
                    op: "createToken",
                    token: ALLY_TOKEN,
                    controller: "controller",
                    count: 1,
                },
            ],
        },
    ],
}));

// Enter the Avatar State — {W} Instant — Lesson (TLA). "Until end of turn,
// target creature you control becomes an Avatar in addition to its other
// types and gains flying, first strike, lifelink, and hexproof."
//
// One Effect Script, one target: the timed subtype add is `addSubtype` with a
// `duration` (a layer-4 registry entry that ends at cleanup, the printed type
// line untouched meanwhile), and each keyword is a duration-scoped
// `grantAbility`. All five share the one announced target.
// hand-tail: Until end of turn, target creature you control becomes an Avatar in addition to its other types and gains flying, first strike, lifelink, and hexproof. (#11595)
export const enterTheAvatarState = defineCard(() => ({
    id: "a8f3d2cb-d073-4df8-8769-49612628a377",
    rarity: "uncommon",
    name: "Enter the Avatar State",
    oracleText:
        "Until end of turn, target creature you control becomes an Avatar in addition to its other types and gains flying, first strike, lifelink, and hexproof. (A creature with hexproof can't be the target of spells or abilities your opponents control.)",
    manaCost: { W: 1 },
    types: ["Instant"],
    subtypes: ["Lesson"],
    targetRequirement: { type: "Creature", count: 1, controller: "you" },
    effects: [
        {
            op: "addSubtype",
            target: { target: 0 },
            subtype: "Avatar",
            duration: { phase: "end-of-turn" },
        },
        {
            op: "grantAbility",
            target: { target: 0 },
            ability: "flying",
            duration: { phase: "end-of-turn" },
        },
        {
            op: "grantAbility",
            target: { target: 0 },
            ability: "first strike",
            duration: { phase: "end-of-turn" },
        },
        {
            op: "grantAbility",
            target: { target: 0 },
            ability: "lifelink",
            duration: { phase: "end-of-turn" },
        },
        {
            op: "grantAbility",
            target: { target: 0 },
            ability: "hexproof",
            duration: { phase: "end-of-turn" },
        },
    ],
}));

const MOMO_FRIENDLY_FLIER_ID = "c472ef84-a632-4ad7-853c-60588a7a4b12";

/** A non-Lemur creature with flying: the spell Momo discounts. */
const isNonLemurFlyingCreature = (c: {
    types: readonly string[];
    subtypes?: readonly string[];
    staticAbilities?: readonly string[];
}): boolean =>
    c.types.includes("Creature") &&
    !(c.subtypes ?? []).includes("Lemur") &&
    (c.staticAbilities ?? []).includes("flying");

// Momo, Friendly Flier — {W} Legendary Creature — Lemur Bat Ally (TLA).
// "Flying. The first non-Lemur creature spell with flying you cast during each
// of your turns costs {1} less to cast. Whenever another creature you control
// with flying enters, Momo gets +1/+1 until end of turn."
//
// The discount is a `cost-modifier` static (CR 601.2f). "The first … spell you
// cast during each of your turns" (CR 601.2i) is `onlyIfAnnouncerCastNoSpellThisTurn`:
// it reads the announcer's earlier casts of the turn, so a cast of one of these
// ends it. "During each of your turns" is the source-level `condition`.
// hand-tail: The first non-Lemur creature spell with flying you cast during each of your turns costs {1} less to cast. (#14318)
export const momoFriendlyFlier = defineCard(() => ({
    id: MOMO_FRIENDLY_FLIER_ID,
    name: "Momo, Friendly Flier",
    rarity: "rare",
    oracleText:
        "Flying\nThe first non-Lemur creature spell with flying you cast during each of your turns costs {1} less to cast.\nWhenever another creature you control with flying enters, Momo gets +1/+1 until end of turn.",
    manaCost: { W: 1 },
    types: ["Creature"],
    supertypes: ["Legendary"],
    subtypes: ["Lemur", "Bat", "Ally"],
    power: 1,
    toughness: 1,
    staticAbilities: ["flying"],
    staticEffects: [
        {
            kind: "cost-modifier",
            // "spells YOU cast" reads the caster (the announcer).
            appliesToSpell: (card, _ctx, effectSource, announcerId) =>
                announcerId !== undefined &&
                announcerId === effectSource?.controllerId &&
                isNonLemurFlyingCreature(card),
            // CR 611.3a — "during each of your turns".
            condition: (source, state) =>
                state.activePlayerId === source.controllerId,
            onlyIfAnnouncerCastNoSpellThisTurn: isNonLemurFlyingCreature,
            costReduction: { X: 1 },
        },
    ],
    triggerDescriptors: [
        {
            id: "momo-friendly-flier-pump",
            oracleText:
                "Whenever another creature you control with flying enters, Momo gets +1/+1 until end of turn.",
            head: {
                kind: "entered",
                scope: "another-yours",
                filter: { types: ["Creature"], requireAbility: "flying" },
            },
            effects: [
                {
                    op: "pump",
                    target: { ref: "$source" },
                    power: 1,
                    toughness: 1,
                    duration: { phase: "end-of-turn" },
                },
            ],
        },
    ],
}));

// Avatar's Wrath — {2}{W}{W} Sorcery.
// CR 701.65a — "all other creatures" is every creature but the announced one
// (`excludeTargets`); with no target chosen it is every creature. CR 601.3 /
// 611.2a — the cast lock stands until the caster's next turn.
//
// hand-tail: "Choose up to one target creature, then airbend all other creatures." (#14335)
export const avatarsWrath = defineCard(() => ({
    id: "4811072d-fac0-40dd-a5cf-9694d51b12cf",
    name: "Avatar's Wrath",
    rarity: "rare",
    oracleText:
        "Choose up to one target creature, then airbend all other creatures. (Exile them. While each one is exiled, its owner may cast it for {2} rather than its mana cost.)\nUntil your next turn, your opponents can't cast spells from anywhere other than their hands.\nExile Avatar's Wrath.",
    manaCost: { X: 2, W: 2 },
    types: ["Sorcery"],
    targetRequirement: { type: "Creature", count: { min: 0, max: 1 } },
    effects: [
        {
            op: "forEach",
            select: {
                set: "permanents",
                zone: "battlefield",
                filter: { type: "Creature" },
                excludeTargets: true,
            },
            effects: [{ op: "airbend", target: { ref: "$each" } }],
        },
        {
            op: "restrictCasting",
            player: "opponent",
            fromOutsideHand: true,
            duration: "until-next-turn",
        },
        { op: "exileSelf" },
    ],
}));
