// Emblem registry (CR 114) — issue #1221.
//
// The central, closure-bearing index of every emblem an effect can create,
// keyed by id. It is the emblem analogue of the card registry: game state
// stores an emblem only by KEY (`EmblemInstance.emblemId`), and the layer
// system / trigger scanner resolve the granted continuous / triggered
// abilities from here at read time. Keeping the closures out of `GameState`
// keeps it JSON-pure and serializable (ADR 0046).
//
// An emblem's abilities affect the game "from outside" the battlefield
// (CR 114.1, 113.6) — a continuous static ability is collected owner-scoped by
// `layers.ts` with the emblem as a source-less virtual source; a triggered
// ability is collected owner-scoped by `triggers.ts`. See ADR 0058 (loyalty
// framework, #700) for the planeswalker ultimates that create them.

import type { EmblemDefinition, GameEvent, PermanentView } from "./types";
import { PERMANENT_TYPES } from "./types";
import { phaseTrigger } from "./abilities/triggers/phaseTrigger";
import {
    isYourRingBearer,
    ringTemptationsOf,
    THE_RING_ABILITY_TEXTS,
    THE_RING_EMBLEM_ID,
    type RingStateView,
} from "./theRing";

const EMBLEM_REGISTRY = new Map<string, EmblemDefinition>();

/** Register an emblem definition. Idempotent per id (last write wins), so
 *  hot-reload / test re-registration is safe. */
export function registerEmblemDefinition(def: EmblemDefinition): void {
    EMBLEM_REGISTRY.set(def.id, def);
}

/** Registers `def` for the SYNCHRONOUS extent of `fn`, then restores whatever
 *  was there before — the emblem twin of `withTemporaryDefinition`
 *  (`cards/registry.ts`) and it exists for the same reason: the node test
 *  projects run `isolate: false`, so a probe emblem left behind leaks into the
 *  shared catalogue and reds the catalogue-wide art guard
 *  (`__tests__/emblemArt.test.ts`) in whatever file happens to run next.
 *
 *  Never call from production code. */
export function withTemporaryEmblemDefinition<T>(
    def: EmblemDefinition,
    fn: () => T
): T {
    const previous = EMBLEM_REGISTRY.get(def.id);
    EMBLEM_REGISTRY.set(def.id, def);
    try {
        return fn();
    } finally {
        if (previous) {
            EMBLEM_REGISTRY.set(def.id, previous);
        } else {
            EMBLEM_REGISTRY.delete(def.id);
        }
    }
}

/** Look up an emblem definition by key, or `undefined` if unregistered. */
export function tryGetEmblemDefinition(
    id: string
): EmblemDefinition | undefined {
    return EMBLEM_REGISTRY.get(id);
}

/** Look up an emblem definition by key. Throws if unregistered — an emblem Op
 *  that names a missing key is a bug, not a silent no-op. */
export function getEmblemDefinition(id: string): EmblemDefinition {
    const def = EMBLEM_REGISTRY.get(id);
    if (!def) {
        throw new Error(`Unknown emblem id: ${id}`);
    }
    return def;
}

/** True if `id` names a registered emblem. */
export function isRegisteredEmblem(id: string): boolean {
    return EMBLEM_REGISTRY.has(id);
}

/** Every registered emblem definition — the catalogue-wide art/registration
 *  guard (`__tests__/emblemArt.test.ts`) sweeps this to assert each emblem
 *  ships with `imagePrintId` and renderable triggered-ability text. */
export function getAllEmblemDefinitions(): EmblemDefinition[] {
    return [...EMBLEM_REGISTRY.values()];
}

// ─────────────────────────────────────────────────────────────────────────
// Shipped emblems
// ─────────────────────────────────────────────────────────────────────────

/** Sorin, Lord of Innistrad −2 emblem (DKA, issue #1221 tracer). A CR 611.2c
 *  owner-scoped anthem (layer 7d `pt-buff`): "Creatures you control get +1/+0."
 *  Reuses the exact Crusade-style predicate (`controllerId` match) with the
 *  emblem's owner as the synthetic source's controller. */
export const SORIN_LORD_OF_INNISTRAD_EMBLEM_ID =
    "sorin-lord-of-innistrad-emblem";

registerEmblemDefinition({
    id: SORIN_LORD_OF_INNISTRAD_EMBLEM_ID,
    name: "Sorin, Lord of Innistrad emblem",
    text: "Creatures you control get +1/+0.",
    // Scryfall print of the emblem card (set `tdka`, layout `emblem`) — the art
    // the command-zone UI renders. Verified all renditions (grid/display/normal)
    // resolve on the Scryfall CDN.
    imagePrintId: "327ddaaf-b6a7-4c80-9b38-5ab68181b3d6",
    staticEffects: [
        {
            kind: "pt-buff",
            // CR 114.3 — "creatures you control": the emblem's owner is the
            // synthetic source's controller, so the standard anthem predicate
            // (target and source share a controller) scopes it correctly.
            applies: (target, source, ctx) =>
                ctx.isCreature(target) &&
                target.controllerId === source.controllerId,
            power: 1,
            toughness: 0,
        },
    ],
});

/** Chandra, Torch of Defiance −7 emblem (KLD, issue #1478 / #1252). The first
 *  TRIGGERED emblem (CR 114.4, 113.3): "Whenever you cast a spell, this emblem
 *  deals 5 damage to any target." Fires on the owner's own SPELL_CAST (CR
 *  603.2 — `self.controllerId` is the emblem's owner, so `casterId ===
 *  self.controllerId` scopes it to "you"); the "any target" (CR 115.4) is
 *  chosen when the trigger goes on the stack via the ability's
 *  `targetRequirement`, rid onto the emblem trigger item as
 *  `inlineTargetRequirement` (`buildEmblemTriggerItem`, triggers.ts). */
export const CHANDRA_TORCH_OF_DEFIANCE_EMBLEM_ID =
    "chandra-torch-of-defiance-emblem";

registerEmblemDefinition({
    id: CHANDRA_TORCH_OF_DEFIANCE_EMBLEM_ID,
    name: "Chandra, Torch of Defiance emblem",
    text: "Whenever you cast a spell, this emblem deals 5 damage to any target.",
    // Scryfall print of the emblem card (set `tkld`, layout `emblem`) — the
    // KLD-era emblem printing matching Chandra's own set, per the token/emblem
    // art rule (the card's own printing where present). Rendered by the
    // command-zone UI.
    imagePrintId: "50ce1db3-417c-4c22-84e5-c463addde476",
    triggeredAbilities: [
        {
            id: "chandra-torch-of-defiance-emblem-cast",
            oracleText:
                "Whenever you cast a spell, this emblem deals 5 damage to any target.",
            event: "SPELL_CAST",
            // CR 603.2 — "you cast a spell": the emblem's owner is the caster.
            matches: (event: GameEvent, self: PermanentView): boolean =>
                event.type === "SPELL_CAST" &&
                event.casterId === self.controllerId,
            targetRequirement: { type: "any", count: 1 },
            effects: [{ op: "dealDamage", amount: 5, to: { target: 0 } }],
        },
    ],
});

/** Jace, Telepath Unbound −9 emblem (ORI, issue #2380). A TRIGGERED emblem
 *  (CR 114.4, 113.3) with a targeted trigger: "Whenever you cast a spell,
 *  target opponent mills five cards." Same seam as the two emblems around it —
 *  fires on the owner's own SPELL_CAST (CR 603.2, `casterId ===
 *  self.controllerId` scopes it to "you") and the target opponent (CR 115.1c)
 *  is chosen when the trigger goes on the stack, via the ability's
 *  `targetRequirement` ridden onto the emblem trigger item as
 *  `inlineTargetRequirement` (`buildEmblemTriggerItem`, triggers.ts). */
export const JACE_TELEPATH_UNBOUND_EMBLEM_ID = "jace-telepath-unbound-emblem";

registerEmblemDefinition({
    id: JACE_TELEPATH_UNBOUND_EMBLEM_ID,
    name: "Jace, Telepath Unbound emblem",
    text: "Whenever you cast a spell, target opponent mills five cards.",
    // Scryfall print of the emblem card (set `tori`, layout `emblem`) — the
    // ORI-era emblem printing matching Jace's own set, per the token/emblem art
    // rule (the card's own printing where present).
    imagePrintId: "458e37b1-a849-41ae-b63c-3e09ffd814e4",
    triggeredAbilities: [
        {
            id: "jace-telepath-unbound-emblem-cast",
            oracleText:
                "Whenever you cast a spell, target opponent mills five cards.",
            event: "SPELL_CAST",
            // CR 603.2 — "you cast a spell": the emblem's owner is the caster.
            matches: (event: GameEvent, self: PermanentView): boolean =>
                event.type === "SPELL_CAST" &&
                event.casterId === self.controllerId,
            targetRequirement: {
                type: "player",
                count: 1,
                controller: "opponent",
            },
            // CR 701.17 — the announced opponent slot mills five. An unfilled
            // slot resolves to undefined and the Op skips (CR 608.2b).
            effects: [{ op: "mill", player: { target: 0 }, count: 5 }],
        },
    ],
});

/** Teferi, Hero of Dominaria −8 emblem (DOM, issue #1726). A TRIGGERED emblem
 *  (CR 114.4, 113.3) with a targeted trigger: "Whenever you draw a card,
 *  exile target permanent an opponent controls." Fires on the owner's own
 *  CARD_DRAWN (CR 603.2 — `self.controllerId` is the emblem's owner); the
 *  target (CR 115.1c) is chosen when the trigger goes on the stack via the
 *  ability's `targetRequirement`, rid onto the emblem trigger item as
 *  `inlineTargetRequirement` (`buildEmblemTriggerItem`, triggers.ts) —
 *  same seam as Chandra, Torch of Defiance's emblem above. A batch draw
 *  ("draw two") emits one CARD_DRAWN per card (CR 121.2 — `emitCardDrawn`
 *  fans out per-card events), so the trigger fires once per card drawn. */
export const TEFERI_HERO_OF_DOMINARIA_EMBLEM_ID =
    "teferi-hero-of-dominaria-emblem";

registerEmblemDefinition({
    id: TEFERI_HERO_OF_DOMINARIA_EMBLEM_ID,
    name: "Teferi, Hero of Dominaria emblem",
    text: "Whenever you draw a card, exile target permanent an opponent controls.",
    // Scryfall print of the emblem card (set `tdom`, layout `emblem`) — the
    // DOM-era emblem printing matching Teferi's own set, per the token/emblem
    // art rule (the card's own printing where present). Verified all
    // renditions (normal/large/png) resolve on the Scryfall CDN.
    imagePrintId: "b82ac152-5df1-46c9-98e9-ad5585f7e799",
    triggeredAbilities: [
        {
            id: "teferi-hero-of-dominaria-emblem-draw",
            oracleText:
                "Whenever you draw a card, exile target permanent an opponent controls.",
            event: "CARD_DRAWN",
            // CR 603.2 — "you draw a card": the emblem's owner is the drawer.
            matches: (event: GameEvent, self: PermanentView): boolean =>
                event.type === "CARD_DRAWN" &&
                event.playerId === self.controllerId,
            targetRequirement: {
                type: [...PERMANENT_TYPES],
                count: 1,
                controller: "opponent",
            },
            effects: [{ op: "exile", target: { target: 0 } }],
        },
    ],
});

/** Tamiyo, Seasoned Scholar −7 emblem (MH3, issue #2385). A STATIC emblem
 *  (CR 114.4, 611.3) — "You have no maximum hand size" — the SAME
 *  `hand-size-override` continuous static effect Library of Leng / Reliquary
 *  Tower carry on a permanent (`StaticHandSizeOverride`, `cards/types.ts`),
 *  reused here on a command-zone source instead of a battlefield one
 *  (`effectiveMaxHandSize`, `gre/phases.ts`, scans `state.emblems` for this
 *  exact kind). Owner-scoped: `appliesTo` omitted defaults to the emblem's
 *  own owner (CR 114.3 "you"), never the `chosen-player` shape Cursed Rack
 *  uses. */
export const TAMIYO_SEASONED_SCHOLAR_EMBLEM_ID =
    "tamiyo-seasoned-scholar-emblem";

registerEmblemDefinition({
    id: TAMIYO_SEASONED_SCHOLAR_EMBLEM_ID,
    name: "Tamiyo, Seasoned Scholar emblem",
    text: "You have no maximum hand size.",
    // Scryfall print of the emblem card (set `tmh3`, layout `emblem`) — the
    // MH3-era emblem printing matching Tamiyo's own set, per the token/emblem
    // art rule (the card's own printing where present).
    imagePrintId: "c88e2bea-9c95-447e-bc9d-7d7f8ea40567",
    staticEffects: [{ kind: "hand-size-override", value: "unlimited" }],
});

/** Dack Fayden −6 emblem (CNS, issues #2360 / #1571). A TRIGGERED emblem
 *  (CR 114.4, 113.3) — "Whenever you cast a spell that targets one or more
 *  permanents, gain control of those permanents."
 *
 *  SEAM (issue #2360). The trigger needs the CAST spell's chosen targets, and
 *  `SPELL_CAST` cannot carry them: `SpellCastEvent` has no target field, and an
 *  `EVENT_FIELD_REGISTRY` row (`EventFieldRow`, `mechanicsRegistry.ts`)
 *  resolves an event to EXACTLY ONE id — it structurally cannot express "the
 *  list of permanents this spell targets". `BECAME_TARGET` is the event that
 *  already carries a targeted object (CR 601.2c: "the chosen objects each
 *  become a target of that spell… any abilities that trigger when those
 *  objects become the target of a spell trigger at this point"), and
 *  `EVENT_FIELD_REGISTRY.BECAME_TARGET.targetPermanent` already ships — issue
 *  #1571's "no registry row" premise was obsolete by the time it was worked.
 *
 *  `BECAME_TARGET` is WIDER than the oracle text in two ways, both closed here:
 *
 *  1. SPELL vs ABILITY. `emitBecameTargetEvents` fires for every targeting
 *     source — activated and triggered abilities announce targets too (Ward,
 *     `raiseTriggerTargetSelection`). "Whenever you CAST A SPELL" admits only
 *     the cast path, so `matches` requires `sourceKind === "spell"` (the
 *     explicit producer-declared discriminator added in #2360). Filtering on
 *     `sourceControllerId` alone would steal permanents off the emblem owner's
 *     OWN activated abilities.
 *  2. ONE trigger or N. CR 603.2c — the ability triggers once per occurrence of
 *     its trigger event, and one cast is one event, so paper Dack makes ONE
 *     trigger that gains control of every targeted permanent. `BECAME_TARGET`
 *     fires once PER target, so the shipped mapping is N triggers, one per
 *     targeted permanent, each gaining control of its own. Collapsing them with
 *     `oncePerEventBatch` is NOT available: `buildTriggerItem`
 *     carries a SINGULAR `triggerEvent`, so a collapsed trigger sees only the
 *     FIRST event of the batch and would steal exactly one permanent — wrong in
 *     the other direction. DIVERGENCE (deliberate, documented): a spell
 *     targeting N permanents puts N emblem triggers on the stack instead of 1.
 *     The end state is identical (all N change controller); what differs is the
 *     stack-object count, an extra priority window between the individual
 *     steals, and the granularity of a Stifle (one permanent saved, not all).
 *
 *  `{ ref: "$event.targetPermanent" }` re-checks battlefield presence in
 *  `resolveObjectRef` before `gainControl` acts (CR 608.2b), so a permanent
 *  that left the battlefield between the cast and the trigger's resolution is
 *  skipped rather than crashing. `gainControl` with no `duration` is the
 *  INDEFINITE layer-2 reassignment (CR 613.1b) the oracle text means. */
export const DACK_FAYDEN_EMBLEM_ID = "dack-fayden-emblem";

registerEmblemDefinition({
    id: DACK_FAYDEN_EMBLEM_ID,
    name: "Dack Fayden emblem",
    text: "Whenever you cast a spell that targets one or more permanents, gain control of those permanents.",
    // Scryfall print of the emblem card (set `tcns`, layout `emblem`) — the
    // CNS-era emblem printing matching Dack's own set, per the token/emblem art
    // rule (the card's own printing where present).
    imagePrintId: "f4e0b8d9-4e22-409d-acf1-05afaaac33df",
    triggeredAbilities: [
        {
            id: "dack-fayden-emblem-cast-steal",
            oracleText:
                "Whenever you cast a spell that targets one or more permanents, gain control of those permanents.",
            event: "BECAME_TARGET",
            // CR 601.2c — targets are announced as the spell is cast, and the
            // "became the target" triggers fire at that point. "you cast" is
            // the emblem owner casting (`sourceControllerId`); "a spell" is the
            // fail-closed `sourceKind` discriminator; "permanents" drops player
            // targets (a Shock at the opponent's face steals nothing).
            matches: (event: GameEvent, self: PermanentView): boolean =>
                event.type === "BECAME_TARGET" &&
                event.sourceKind === "spell" &&
                event.sourceControllerId === self.controllerId &&
                event.target.type === "permanent",
            // CR 613.1b — indefinite layer-2 control change (no `duration`).
            effects: [
                {
                    op: "gainControl",
                    target: { ref: "$event.targetPermanent" },
                    controller: "controller",
                },
            ],
        },
    ],
});

/** Wrenn and Six −7 emblem (MH1, issue #2358). The first emblem whose granted
 *  ability is a CAST PERMISSION rather than a characteristic or a trigger:
 *  "Instant and sorcery cards in your graveyard have retrace" (CR 702.81a —
 *  "You may cast this card from your graveyard by discarding a land card as an
 *  additional cost to cast it").
 *
 *  Declared as a `grantsRetraceToOwnGraveyard` grant, not a `staticEffects[]`
 *  entry: the layer system (CR 613) computes an object's CHARACTERISTICS, and
 *  neither a cast permission nor an additional cost is one. The grant is swept
 *  by `collectRetraceGrants` (`convex/gre/retrace.ts`) together with the
 *  battlefield-permanent producer of the identical `RetraceGrant` shape — an
 *  emblem is not a permanent (CR 114.1) and would be invisible to a
 *  battlefield-only scan.
 *
 *  Because CR 702.81a never exiles the card, a retraced instant or sorcery is
 *  put into its owner's graveyard as it finishes resolving (CR 608.2m) and is
 *  immediately retraceable again — bounded only by the lands left to discard. */
export const WRENN_AND_SIX_EMBLEM_ID = "wrenn-and-six-emblem";

registerEmblemDefinition({
    id: WRENN_AND_SIX_EMBLEM_ID,
    name: "Wrenn and Six emblem",
    text: "Instant and sorcery cards in your graveyard have retrace.",
    // Scryfall print of the emblem card (set `tmh1`, layout `emblem`) — the
    // card's own printing's emblem, per the token/emblem art rule.
    imagePrintId: "58c8a9fc-755a-4bff-8e13-41fbf4d9e546",
    grantsRetraceToOwnGraveyard: { cardTypes: ["Instant", "Sorcery"] },
});

/** Tezzeret, Cruel Captain −7 emblem (EOE, issue #3229). A TRIGGERED emblem
 *  (CR 114.4, 113.6p) whose trigger is a PHASE trigger rather than a cast/draw
 *  watcher — the first of that shape in the registry: "At the beginning of
 *  combat on your turn, put three +1/+1 counters on target artifact you control.
 *  If it's not a creature, it becomes a 0/0 Robot artifact creature."
 *
 *  Built with the shared `phaseTrigger` factory (CR 507 — the beginning of
 *  combat step) rather than a hand-narrowed `PHASE_BEGIN` predicate: an emblem's
 *  synthetic `self` carries the owner as `controllerId`
 *  (`emblemAsTriggerSelf`, `gre/triggers.ts`), which is exactly what
 *  `resolvePhaseScope`'s `"your"` compares against the active player, so "on
 *  YOUR turn" needs no emblem-specific code. The target (CR 115.1c) is chosen as
 *  the trigger goes on the stack via the ability's `targetRequirement`, ridden
 *  onto the emblem trigger item as `inlineTargetRequirement`
 *  (`buildEmblemTriggerItem`) — the same seam Chandra's and Teferi's emblems use.
 *
 *  ORDER IS LOAD-BEARING. The counters go on FIRST, the animation second, both
 *  inside one resolution: a 0/0 with three +1/+1 counters is a 3/3 (CR 613.4 —
 *  counters apply on top of the layer-7a base set), and state-based actions are
 *  not checked mid-resolution (CR 704.3), so the Robot never exists as a 0/0
 *  that dies. Reversing the two Ops would still end at 3/3, but only because no
 *  SBA runs between them — the printed order is also the safe one, so it is the
 *  one shipped.
 *
 *  "If it's NOT a creature" is an `objectMatchesFilter` predicate (issue #1747)
 *  on the announced slot with `excludeType: "Creature"`, read against the LIVE
 *  layer-materialised type line (CR 613) — an artifact already animated by
 *  something else correctly skips the animation. `animate` with NO `duration` is
 *  the CR 611.2a indefinite change the Oracle text means ("if no duration is
 *  stated, it lasts until the end of the game"); `subtype: "Robot"` is
 *  the creature type, and the Creature card type is what `animate` adds on top of
 *  the printed Artifact (CR 205.1b — "artifact creature" retains the prior
 *  types), so nothing has to re-state "artifact". */
export const TEZZERET_CRUEL_CAPTAIN_EMBLEM_ID = "tezzeret-cruel-captain-emblem";

registerEmblemDefinition({
    id: TEZZERET_CRUEL_CAPTAIN_EMBLEM_ID,
    name: "Tezzeret, Cruel Captain emblem",
    text: "At the beginning of combat on your turn, put three +1/+1 counters on target artifact you control. If it's not a creature, it becomes a 0/0 Robot artifact creature.",
    // Scryfall print of the emblem card (set `teoe`, layout `emblem`) — the
    // EOE-era emblem printing matching Tezzeret's own set, per the token/emblem
    // art rule (the card's own printing where present).
    imagePrintId: "b97ae026-a3d3-4130-bf6f-aeeb3a1ab520",
    triggeredAbilities: [
        phaseTrigger({
            id: "tezzeret-cruel-captain-emblem-combat",
            oracleText:
                "At the beginning of combat on your turn, put three +1/+1 counters on target artifact you control. If it's not a creature, it becomes a 0/0 Robot artifact creature.",
            phase: "BEGINNING_OF_COMBAT",
            scope: "your",
            targetRequirement: {
                type: "Artifact",
                count: 1,
                controller: "you",
            },
            effects: [
                {
                    op: "counters",
                    action: "add",
                    counter: "+1/+1",
                    target: { target: 0 },
                    count: 3,
                },
                {
                    op: "if",
                    predicate: {
                        objectMatchesFilter: { target: 0 },
                        filter: { excludeType: "Creature" },
                    },
                    then: [
                        {
                            op: "animate",
                            target: { target: 0 },
                            power: 0,
                            toughness: 0,
                            subtype: "Robot",
                        },
                    ],
                },
            ],
        }),
    ],
});

/** Nissa, Who Shakes the World −8 emblem (WAR, issue #3229). A STATIC emblem
 *  (CR 114.4, 611.3) — "Lands you control have indestructible." The same
 *  `keyword-grant` continuous static effect Consecrate Land carries on a
 *  battlefield permanent (`sets/lea/white.cards.ts`), reused here on a command-zone
 *  source, with Sorin's owner-scoped anthem predicate shape: CR 114.3 gives the
 *  emblem no characteristics of its own, so its synthetic source's
 *  `controllerId` is the owner and the standard "target and source share a
 *  controller" comparison is exactly the printed "you control". */
export const NISSA_WHO_SHAKES_THE_WORLD_EMBLEM_ID =
    "nissa-who-shakes-the-world-emblem";

registerEmblemDefinition({
    id: NISSA_WHO_SHAKES_THE_WORLD_EMBLEM_ID,
    name: "Nissa, Who Shakes the World emblem",
    text: "Lands you control have indestructible.",
    // Scryfall print of the emblem card (set `twar`, layout `emblem`) — the
    // WAR-era emblem printing matching Nissa's own set, per the token/emblem art
    // rule (the card's own printing where present).
    imagePrintId: "56b191fe-7a92-4d08-91a4-036699d08bc4",
    staticEffects: [
        {
            kind: "keyword-grant",
            // CR 114.3 — "lands you control": the emblem's owner is the
            // synthetic source's controller, so the anthem predicate scopes it.
            // `target.types` is the LIVE layer-4 type line (Natural Emergence's
            // own land predicate, `sets/pls/multicolor.cards.ts`), so a land animated
            // into a creature keeps the grant — it is still a land (CR 205.1b).
            applies: (target, source) =>
                target.types.includes("Land") &&
                target.controllerId === source.controllerId,
            keyword: "indestructible",
        },
    ],
});

/** Elspeth, Sun's Champion −7 emblem (THS, issue #15233). A STATIC emblem
 *  (CR 114.4, 611.3): "Creatures you control get +2/+2 and have flying." Two
 *  owner-scoped effects with Sorin's predicate shape (CR 114.3 — the synthetic
 *  source's controller is the emblem's owner): a layer-7c `pt-buff` and a
 *  `keyword-grant`. Both are re-read by the layer pipeline, so a creature that
 *  enters later is covered (CR 611.3a). */
export const ELSPETH_SUNS_CHAMPION_EMBLEM_ID = "elspeth-suns-champion-emblem";

registerEmblemDefinition({
    id: ELSPETH_SUNS_CHAMPION_EMBLEM_ID,
    name: "Elspeth, Sun's Champion emblem",
    text: "Creatures you control get +2/+2 and have flying.",
    // Scryfall print of the emblem card (set `tths`, layout `emblem`).
    imagePrintId: "177c37bd-c53d-43b2-88c4-0b80d17a5744",
    staticEffects: [
        {
            kind: "pt-buff",
            applies: (target, source, ctx) =>
                ctx.isCreature(target) &&
                target.controllerId === source.controllerId,
            power: 2,
            toughness: 2,
        },
        {
            kind: "keyword-grant",
            applies: (target, source, ctx) =>
                ctx.isCreature(target) &&
                target.controllerId === source.controllerId,
            keyword: "flying",
        },
    ],
});

/** Kaito, Bane of Nightmares +1 emblem (DSK, issue #3237): "Ninjas you control
 *  get +1/+1." An owner-scoped layer-7c `pt-buff` (CR 613.4c) with Sorin's
 *  predicate shape (CR 114.3 — the synthetic source's controller is the
 *  emblem's owner). `ctx.hasSubtype` reads the LIVE layer-4 subtype line, so
 *  Kaito himself — a Ninja only while his own conditional static makes him one
 *  — gets the bonus exactly while he is a Ninja creature. */
export const KAITO_BANE_OF_NIGHTMARES_EMBLEM_ID =
    "kaito-bane-of-nightmares-emblem";

registerEmblemDefinition({
    id: KAITO_BANE_OF_NIGHTMARES_EMBLEM_ID,
    name: "Kaito, Bane of Nightmares emblem",
    text: "Ninjas you control get +1/+1.",
    // Scryfall print of the emblem card (set `tdsk`, layout `emblem`) — the
    // DSK emblem printing matching Kaito's own set.
    imagePrintId: "435e707c-2b1d-48a7-ba75-c3c67824b50d",
    staticEffects: [
        {
            kind: "pt-buff",
            applies: (target, source, ctx) =>
                ctx.isCreature(target) &&
                ctx.hasSubtype(target, "Ninja") &&
                target.controllerId === source.controllerId,
            power: 1,
            toughness: 1,
        },
    ],
});

/** Ral, Crackling Wit −10 emblem (BLB). "Instant and sorcery spells you cast
 *  have storm." — a continuous GRANT of Storm (CR 702.40) to the emblem
 *  owner's casts, declared as `grantsStormToOwnSpells` rather than a
 *  `staticEffects[]` row: the storm copy trigger is synthesised at the cast
 *  choke point from the spell, which no layer-6 grant reaches. Instant and
 *  sorcery only (fail-closed on `cardTypes`); the count is the spells cast
 *  before it this turn (CR 702.40a), exactly as for a printed storm. */
export const RAL_CRACKLING_WIT_EMBLEM_ID = "ral-crackling-wit-emblem";

registerEmblemDefinition({
    id: RAL_CRACKLING_WIT_EMBLEM_ID,
    name: "Ral, Crackling Wit emblem",
    text: "Instant and sorcery spells you cast have storm.",
    // Scryfall print of the emblem card (set `tblb`, layout `emblem`) — the
    // BLB-era emblem printing matching Ral's own set.
    imagePrintId: "2c4c9934-fe82-4560-b0bf-0ebc863ff0d1",
    grantsStormToOwnSpells: { cardTypes: ["Instant", "Sorcery"] },
});

// ─────────────────────────────────────────────────────────────────────────
// The Ring (CR 701.54)
// ─────────────────────────────────────────────────────────────────────────

/** True when `permanentId` is `playerId`'s Ring-bearer on `state` and the Ring
 *  has tempted them at least `level` times — the gate of each levelled
 *  Ring ability (CR 701.54c). */
function ringBearerAtLevel(
    state: unknown,
    playerId: string,
    permanentId: string,
    level: number
): boolean {
    const view = state as RingStateView | undefined;
    if (!view || ringTemptationsOf(view, playerId) < level) return false;
    for (let i = 0; i < view.players.length; i++) {
        const perm = view.players[i].battlefield.find(
            (c) => c.id === permanentId
        );
        if (perm) return isYourRingBearer(perm, playerId);
    }
    return false;
}

/** CR 701.54c — The Ring. Art: the "The Ring // The Ring Tempts You" helper
 *  card (Tales of Middle-earth tokens `tltr` H13), front face. The
 *  "can't be blocked by creatures with greater power" half of the first
 *  ability is a block restriction, which the combat validator collects for a
 *  Ring-bearer (`collectBlockRestrictions`, `gre/combat.ts`): a
 *  `block-restriction` static applies to its own permanent only, never to a
 *  creature an emblem names. */
registerEmblemDefinition({
    id: THE_RING_EMBLEM_ID,
    name: "The Ring",
    text: THE_RING_ABILITY_TEXTS.join("\n"),
    imagePrintId: "7215460e-8c06-47d0-94e5-d1832d0218af",
    staticEffects: [
        {
            kind: "supertype-set",
            // CR 701.54c — "Your Ring-bearer is legendary": the emblem's
            // owner is the synthetic source's controller.
            applies: (target, source) =>
                isYourRingBearer(target, source.controllerId),
            add: ["Legendary"],
        },
    ],
    triggeredAbilities: [
        {
            id: "the-ring-attacks-loot",
            oracleText: THE_RING_ABILITY_TEXTS[1],
            event: "ATTACKERS_DECLARED",
            // CR 701.54c — two or more temptations.
            matches: (event: GameEvent, self: PermanentView, state): boolean =>
                event.type === "ATTACKERS_DECLARED" &&
                event.attackingPlayerId === self.controllerId &&
                event.attackerIds.some((id) =>
                    ringBearerAtLevel(state, self.controllerId, id, 2)
                ),
            effects: [
                { op: "draw", player: "controller", count: 1 },
                {
                    op: "choice",
                    kind: "choose-hand-card",
                    player: "controller",
                    zone: "hand",
                    count: 1,
                    prompt: "Discard a card.",
                    bind: "$discard",
                },
                {
                    op: "discard",
                    player: "controller",
                    cards: { ref: "$discard" },
                },
            ],
        },
        {
            id: "the-ring-blocked-sacrifice",
            oracleText: THE_RING_ABILITY_TEXTS[2],
            // CR 509.3d — "becomes blocked by a creature": once per blocker.
            event: "BLOCKERS_CONFIRMED",
            // CR 701.54c — three or more temptations.
            matches: (event: GameEvent, self: PermanentView, state): boolean =>
                event.type === "BLOCKERS_CONFIRMED" &&
                event.attackerControllerId === self.controllerId &&
                ringBearerAtLevel(
                    state,
                    self.controllerId,
                    event.attackerId,
                    3
                ),
            effects: [
                {
                    op: "delayedTrigger",
                    timing: "next-end-of-combat",
                    oracleText:
                        "The blocking creature's controller sacrifices it at end of combat.",
                    capture: { $blocker: { ref: "$event.blockerId" } },
                    effects: [{ op: "sacrifice", target: { ref: "$blocker" } }],
                },
            ],
        },
        {
            id: "the-ring-combat-damage-drain",
            oracleText: THE_RING_ABILITY_TEXTS[3],
            event: "DAMAGE_DEALT",
            // CR 701.54c — four or more temptations.
            matches: (event: GameEvent, self: PermanentView, state): boolean =>
                event.type === "DAMAGE_DEALT" &&
                event.isCombat &&
                event.target.type === "player" &&
                event.sourceControllerId === self.controllerId &&
                ringBearerAtLevel(
                    state,
                    self.controllerId,
                    event.sourceInstanceId,
                    4
                ),
            effects: [{ op: "loseLife", player: "opponent", amount: 3 }],
        },
    ],
});
