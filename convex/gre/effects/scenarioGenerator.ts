// Canned-scenario auto-test generator for DSL cards (ADR 0045 testing regime,
// issue #804). For every DSL-only Effect Script in the catalogue this derives a
// SMOKE TEST with zero per-card authoring: it builds a canned GameState that
// satisfies the script's requirements (targets, zones, library depth, count
// sets), executes the script through the REAL resolution path
// (`resolveTopOfStack` — the same seam an imperative card flows through, ADR
// 0045 "one execution path"), and asserts the outcomes the script ITSELF
// declares (damage dealt, cards drawn, life changed, permanents destroyed /
// exiled…).
//
// This is the per-card execution safety net that catches transcription
// mistakes a schema-valid script can still contain: wrong recipient, wrong
// zone, wrong player. Static validation (`validate.ts`) proves the script is
// well-formed; this proves it does what its Ops say.
//
// Design (ADR 0045 §"Testing shifts from per-card to per-Op"):
//   - Requirement analysis walks the Ops and returns a SCENARIO SPEC (how many
//     player / permanent targets, how deep a library, which count sets to
//     populate) OR an explicit SKIP with a reason — a script the generator
//     cannot faithfully set up is REPORTED, never silently passed.
//   - An Op the generator never scenario-izes is ONE row of `SCENARIO_SKIPS`
//     (code + reason); every other Op has an analyser branch and an assertor
//     (`OP_ASSERTORS`, keyed PER OP KIND). The union is split between the two
//     at type level, so a newly-added Op kind cannot ship with neither.
//   - The scenario is deterministic and self-contained: two fixed players, a
//     bank of vanilla bears for targets / library / zones, no RNG.
//
// The generator itself is unit-tested in
// `convex/gre/effects/__tests__/scenarioGenerator.test.ts`; the catalogue sweep
// that RUNS it over every DSL card lives in
// `convex/cards/__tests__/effectScriptSmoke.test.ts`.

import type {
    ActivatedAbility,
    CardDefinition,
    Color,
    EffectCardFilter,
    EffectChoiceCount,
    EffectChoiceCountRange,
    EffectCountSpec,
    EffectMoveZone,
    EffectNegatedValue,
    EffectDepartedObjectSelector,
    EffectObjectSelector,
    EffectOp,
    EffectPlayerRef,
    EffectPredicate,
    EffectSignedValue,
    EffectValue,
    GameEvent,
    GameEventType,
    ManaCost,
    PermanentLeftEvent,
    PermanentView,
    TargetRequirement,
    TargetSelection,
    TriggeredAbility,
} from "../../cards/types";
import {
    BASIC_LAND_SUBTYPES,
    isChoiceCountRange,
    PERMANENT_TYPES,
} from "../../cards/types";
import type { TriggerHead } from "../../cards/compiledTriggers";
import type {
    CardInstanceState,
    GameState,
    PlayerState,
    StackItem,
} from "../state";
import { EFFECT_OP_REGISTRY } from "../../cards/mechanicsRegistry";
import { getEventFieldRow } from "../../cards/eventFields";
// issue #4451 — the amount fields, derived from the tagged Op Schema.
import { AMOUNT_KEYS } from "./validate";
import { OPTION_CHOICE_ID } from "./interpreter";
import { SOURCE_CHOSEN_X_ON_CAST_REF } from "./targetRef";
import { classLevelOf } from "../../cards/abilities/classLevels";
import {
    applyCreatureTypeReplacement,
    applyLandTypeReplacement,
    LAND_SUBTYPE_MANA,
    manaValue as costManaValue,
} from "../constants";
import { printedCardColors } from "../../cards/colors";
import { getEffectiveColors } from "../../cards/effectiveColors";
import {
    CREATURE_SUBTYPES,
    LAND_SUBTYPES,
} from "../../oracle/grammar/shared/subtypes";
import { COLORED_MANA_COLORS } from "../manaColors";
import { hasPrepareSpell } from "../prepare";
import { presentedDefId } from "../copy";
import { STATIC_EFFECT_CTX, getEffectivePT } from "../layers";
import { hasKeywordAbility, keywordDenotes } from "../hexproofQuality";
import { readPlayerCounters } from "../playerCounters";
import {
    playerHasRestriction,
    playerRestrictionIsGameLong,
} from "../playerRestrictions";
import { isFaceDownExile } from "../faceDown";
import { registerTokenDefinition } from "../../cards";
import { exileWithAttachments } from "../state";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import {
    seededSpellViolation,
    seedStackSpell,
    stackSpellSeedFor,
    type StackSpellSeed,
} from "./scenarioStackSpell";
import { planHandPickReads } from "./scenarioHandPickReads";
import { planSacrificeFind } from "./scenarioSacrificeFind";

/** The two fixed seats every generated scenario uses: p1 casts, p2 is the
 *  opponent / target owner. CR 102.2 — a two-player game. */
export const CASTER_ID = "p1";
export const OPPONENT_ID = "p2";

/** The instance id of the SOURCE permanent a scenario seeds when an ability
 *  script acts on `{ ref: "$source" }` (issue #3831). It carries the HOST
 *  card's own kind (issue #3879) and sits on the caster's battlefield; the
 *  caller pushes the ability's stack item under this same id, which is what
 *  binds `$source` to it (CR 113.7 — an ability's source is the object that
 *  created it; `seedSourceBindings` in `interpreter.ts` snapshots
 *  `sourceInstanceId`, i.e. the stack item's id). */
export const SOURCE_PERMANENT_ID = "gen-source";

/** The instance id of the permanent a scenario seeds as the object a trigger's
 *  firing event names, when a triggered-ability script acts on an
 *  `{ ref: "$event.<field>" }` subject (ADR 0049). A filler creature on the
 *  caster's battlefield; `Scenario.triggerEvent` names it, and the caller
 *  pushes that event on the trigger's stack item, which is where the
 *  interpreter resolves `$event` refs from (`SpellContext.triggerEvent`). */
export const EVENT_SUBJECT_PERMANENT_ID = "gen-event-subject";

/** Where a script is hosted. Only an ABILITY has a source permanent for
 *  `$source` to name (CR 113.7); a spell's `$source` is the spell itself on
 *  the stack, which the canned scenario does not model — so a spell-site
 *  `$source` subject stays a card-dependent skip. */
/** The creature the seeded source Aura is attached to when an Op acts on
 *  `$host` (CR 303.4). */
export const HOST_PERMANENT_ID = "gen-source-host";

export type SmokeSite = "spell" | "ability";

/**
 * What the planner must know about an ability's SOURCE to seed it faithfully
 * (issue #3879). Both halves were previously assumed rather than read, and each
 * assumption was a fail-open:
 *
 * - **Kind.** The source used to be the generic filler creature whatever the
 *   real card was, so an Op whose primitive refuses a non-creature subject
 *   (`setExileOnDeath` / `setDamageLockThisTurn` /
 *   `setTargetCantBeRegeneratedThisTurn` all return early on one) was proven
 *   against a creature it would never see. The host definition's own card
 *   types / subtypes / P/T (CR 205, CR 208.1) come in here instead.
 * - **Zone at resolution.** The source used to be assumed on the battlefield.
 *   A trigger head that fires on the source's OWN death or departure
 *   (CR 603.10) resolves with the source already gone, and an effect reading
 *   it then uses last known information (CR 608.2h): `$source` binds to
 *   nothing and the Op does nothing. Same for an ability activated from a
 *   graveyard or a hand (CR 113.6). `false` here makes `$source` unmodelled,
 *   exactly as at a spell site — a card-dependent skip.
 */
export interface SmokeSourceSpec {
    /** The host definition's card types — the type line the card is printed
     *  with (CR 205.1). */
    readonly types: readonly CardInstanceState["types"][number][];
    readonly subtypes?: readonly string[];
    readonly power?: number;
    readonly toughness?: number;
    /** The host's printed colours (CR 105.2 / 202.2: its mana cost and colour
     *  indicator), so a colour-setting Op on `$source` starts from the colour
     *  the card really has. Absent or empty is colourless. */
    readonly colors?: readonly Color[];
    /** The host's printed mana value (CR 202.3), read off the mana cost the
     *  caller gave; an empty cost is 0. Absent where the definition names no
     *  cost at all, and the seeded source then keeps the generic {C}. A sweep
     *  that must know whether its own source is a member reads this. */
    readonly manaValue?: number;
    /** The host's printed keyword abilities (`staticAbilities`). The seeded
     *  source carries only the ones a `loseAbility` on `$source` removes
     *  (`Requirements.sourceKeywords`), so every other scenario seeds the
     *  same keywordless permanent it always did. */
    readonly keywords?: readonly string[];
    readonly onBattlefieldAtResolution: boolean;
    /** The zone the source's OWN departure from the battlefield moved it to,
     *  when that departure is what fired the triggered ability; absent for
     *  every other host. CR 603.6c / 603.10a — a leaves-the-battlefield
     *  ability looks back in time: "for each +1/+1 counter on this
     *  permanent" reads the counters it left with, which the firing event
     *  carries. Present only with `onBattlefieldAtResolution: false`. */
    readonly departedTo?: PermanentLeftEvent["toZone"];
    /** CR 113.6b — the ability functions from its card's OWN graveyard or hand
     *  (an ability activated from there, a trigger scanned there), so the card
     *  sits in that zone of its owner's when the ability resolves. Present only
     *  with `onBattlefieldAtResolution: false` and no `departedTo`. */
    readonly resolvesFrom?: SmokeSourceZone;
    /** The host's printed back face. The seeded source carries it only where
     *  the script turns it to that face (`analyseSourceTransform`). */
    readonly backFace?: CardDefinition["backFace"];
}

/** The zones off the battlefield an ability's own card can be seeded in. */
export type SmokeSourceZone = "graveyard" | "hand";

/** Where a script is hosted, and — at an ability site — what its source is and
 *  where. Passed as ONE descriptor rather than a widening list of positional
 *  flags, so a new fact about the host arrives without another argument.
 *
 *  `xAnnounced` (issue #4022): whether the host's stack item carries an
 *  announced {X}. CR 107.3a — X is announced as part of casting a spell or
 *  activating an ability, so a spell and an activated ability carry one; a
 *  triggered ability has no cost to announce it in, and a granted ability's
 *  kind is not on the definition. Only an announcing host lets the scenario
 *  announce X; elsewhere a chosen-cost X amount stays a card-dependent skip. */
export type SmokeHost =
    | {
          readonly site: "spell";
          readonly xAnnounced: boolean;
          /** CR 601.2f — the spell pays a permanent sacrifice as an additional
           *  cost (`additionalCosts.sacrificeFilter`), so its stack item
           *  carries an `additionalSacrificeSnapshot` to read back. */
          readonly paysSacrificeCost?: true;
          /** CR 611.2c — a GRANTED trigger's bindings (`$p`) that name a
           *  player its grant froze (`TriggeredAbility.payloadBindings`): the
           *  scenario freezes the opponent under each (`grantPayload`). */
          readonly payloadPlayers?: readonly string[];
      }
    | {
          readonly site: "ability";
          readonly source: SmokeSourceSpec;
          readonly xAnnounced: boolean;
          /** CR 602.2b — the ability pays a permanent sacrifice as a cost
           *  (`cost.sacrificeFilter`), so its stack item carries an
           *  `additionalSacrificeSnapshot` to read back. */
          readonly paysSacrificeCost?: true;
          /** The event types a TRIGGERED host fires on (CR 603.2) — what an
           *  `$event.<field>` ref is read off at resolution. Absent for an
           *  activated ability, whose stack item carries no firing event, so
           *  an `$event` subject stays unmodelled there. */
          readonly triggerEvents?: readonly GameEventType[];
          /** CR 610.3 / ADR 0028 — the host's card arms an exile-and-return
           *  bundle in one of its own scripts (`exileWithAttachments`), so a
           *  `returnExiledForSource` of the same card has a bundle to return.
           *  Absent: nothing the card does is known to arm one, and the
           *  return stays a card-paired skip. */
          readonly armsExileBundle?: true;
          /** CR 601.2c — the ability announces "target Equipment you control"
           *  then "target creature you control"
           *  (`announcesEquipmentThenCreature`). */
          readonly announcesEquipmentThenCreature?: true;
      };

/** CR 115.1 / 601.2c — whether an ability announces exactly the pair the
 *  canned run can seed for an `attach` of one target to another: first an
 *  Equipment the caster controls, then a creature the caster controls. */
export function announcesEquipmentThenCreature(
    requirement: TargetRequirement | undefined,
    additionalGroups: readonly TargetRequirement[] | undefined
): boolean {
    if (requirement === undefined || additionalGroups?.length !== 1)
        return false;
    const second = additionalGroups[0]!;
    return (
        requirement.controller === "you" &&
        requirement.subtypeFilter === "Equipment" &&
        second.controller === "you" &&
        [second.type].flat().every((type) => type === "Creature")
    );
}

/** The host of a spell-site script — the fail-closed default: no source
 *  permanent, so a `$source` subject is a card-dependent skip. A spell
 *  announces its X as it is cast (CR 107.3a). */
export const SPELL_HOST: SmokeHost = Object.freeze({
    site: "spell" as const,
    xAnnounced: true,
});

/** The host of a GRANT template's script: the permanent that received the
 *  grant is not on the granting definition (issue #3879), and neither is
 *  whether the granted ability announces an X — fail-closed on both. */
export const GRANTED_ABILITY_HOST: SmokeHost = Object.freeze({
    site: "spell" as const,
    xAnnounced: false,
});

/** CR 113.6b — an ability that states which zones it functions in functions
 *  only from those zones, and these two flags are how a definition states it:
 *  an ability activated from a GRAVEYARD or a HAND does not resolve with its
 *  source on the battlefield.
 *  Read off the two declarative flags the engine itself dispatches on, so the
 *  planner and `activateAbility` cannot disagree. */
export function activatedAbilitySourceOnBattlefield(
    ability: Pick<
        ActivatedAbility,
        "activateFromGraveyard" | "activateFromHand"
    >
): boolean {
    return (
        ability.activateFromGraveyard !== true &&
        ability.activateFromHand !== true
    );
}

/** CR 113.6b — the zone off the battlefield an activated ability's card is in
 *  when it resolves: its owner's graveyard or hand, the one the ability is
 *  activated from. Undefined for a battlefield ability, for one that functions
 *  from both zones (nothing says which the card is in), and for one whose cost
 *  discards its own card (Cycling, CR 702.29a): that card has left the hand
 *  before the ability resolves. */
export function activatedAbilitySourceZone(
    ability: Pick<
        ActivatedAbility,
        "activateFromGraveyard" | "activateFromHand"
    > & { cost?: Pick<ActivatedAbility["cost"], "discardThis"> }
): SmokeSourceZone | undefined {
    const fromHand = ability.activateFromHand === true;
    if (ability.activateFromGraveyard === true)
        return fromHand ? undefined : "graveyard";
    return fromHand && ability.cost?.discardThis !== true ? "hand" : undefined;
}

/** CR 303.4c / 704.5m — whether a triggered ability is an Aura's "when
 *  enchanted creature dies": once the creature is gone the Aura is put into
 *  its owner's graveyard, before the trigger resolves. An Equipment's twin
 *  stays on the battlefield (CR 704.5n). Read off the Trigger Head, so an
 *  ability no descriptor built answers false. */
export function auraHostDeathTrigger(
    ability: Pick<TriggeredAbility, "head">,
    definition: { subtypes?: readonly string[] }
): boolean {
    return (
        ability.head?.kind === "died" &&
        ability.head.scope === "host" &&
        definition.subtypes?.includes("Aura") === true
    );
}

/** CR 113.6b — a hand-authored triggered ability scanned in its card's own
 *  graveyard (`zone: "graveyard"`), so that card sits there as it resolves. */
export function triggeredAbilitySourceZone(
    ability: Pick<TriggeredAbility, "zone">
): SmokeSourceZone | undefined {
    return ability.zone === "graveyard" ? "graveyard" : undefined;
}

/** CR 603.10 / 608.2h — a HAND-AUTHORED triggered ability whose source
 *  functions from somewhere other than the battlefield. The three declarative
 *  zone flags on `TriggeredAbility` are the only structured statement such an
 *  ability makes about where its source is; a self-death head carries no flag
 *  and is not decidable here (the COMPILED twin below is, and it is the one
 *  the Oracle gate goes through). A self leaves-the-battlefield head is read
 *  off its `matches` closure by `triggeredAbilitySourceDeparture`, which
 *  `abilityHost` takes beside this. */
export function triggeredAbilitySourceOnBattlefield(
    ability: Pick<
        TriggeredAbility,
        "zone" | "functionsFromStack" | "functionsFromOwnDiscard"
    >
): boolean {
    return (
        ability.zone === undefined &&
        ability.functionsFromStack !== true &&
        ability.functionsFromOwnDiscard !== true
    );
}

/**
 * Whether the source of a COMPILED triggered ability is still on the
 * battlefield when that ability resolves — the mechanism that replaces the
 * prose note the Oracle gate used to carry (issue #3879).
 *
 * Exhaustive over `TriggerHead["kind"]` as a `Record`, so a head the
 * grammar learns tomorrow is a TYPE ERROR here rather than a silent
 * "battlefield". Only a head keyed on the source's OWN departure answers
 * `false`: CR 603.10 makes it a leaves-the-battlefield trigger that looks back
 * in time, so the ability resolves with its source gone and `$source` reads
 * last known information (CR 608.2h).
 *
 * `died` with a scope that merely INCLUDES the source among many ("whenever a
 * creature dies", scope `any`) stays `true`: the case the card is about is
 * another creature dying with the source still there, which is exactly what
 * the canned scenario seeds.
 */
const COMPILED_TRIGGER_SOURCE_SURVIVES: Record<
    TriggerHead["kind"],
    (head: TriggerHead) => boolean
> = {
    entered: () => true,
    // CR 603.2 — either half may be the event the ability resolves for, so
    // the source is known to stand only when it stands behind both.
    union: (head) =>
        head.kind === "union" &&
        head.heads.every((half) => compiledTriggerSourceOnBattlefield(half)),
    // `self` is the source itself dying. `host` is an Aura's "whenever
    // enchanted creature dies": the creature dies, the now-unattached Aura is
    // put into its owner's graveyard by the attachment SBA (CR 704.5m), and
    // the trigger resolves with its own source gone too.
    died: (head) =>
        !("scope" in head && (head.scope === "self" || head.scope === "host")),
    // CR 603.6c — a `self` scope is the source's own departure, the case
    // this paragraph names. Every other scope ("this creature or another
    // creature you control leaves the battlefield without dying", "a creature
    // an opponent controls leaves") is about ANOTHER permanent leaving with
    // the source still there.
    left: (head) => "scope" in head && head.scope !== "self",
    // CR 603.6a / 603.6c — the line fires on both; the ENTRY half, with the
    // source on the battlefield, is the one a canned scenario seeds.
    "enters-or-leaves": () => true,
    // CR 603.6a / 701.21a — likewise the entry half of the enters-or-sacrifice
    // line.
    "enters-or-sacrificed": () => true,
    // CR 701.21a — the source watches ANOTHER permanent (a land) sacrificed;
    // a `self` scope is the source's own sacrifice.
    sacrificed: (head) => !("scope" in head && head.scope === "self"),
    // CR 701.23a — the source watches an opponent search, and stays put.
    "library-searched": () => true,
    // CR 702.174c — the source watches its controller give a gift.
    "gift-given": () => true,
    // CR 702.33d — the source watches a player kick a spell, and stays put.
    "spell-kicked": () => true,
    // CR 701.17a + CR 113.6k — a self mill is the source's own trip to the
    // graveyard; every other scope watches another card milled.
    "card-milled": (head) => !("scope" in head && head.scope === "self"),
    // CR 700.14 — the source watches its controller pay for a spell.
    expend: () => true,
    // CR 701.61a — the source watches its controller forage.
    foraged: () => true,
    // CR 700.13 — the source watches its controller commit a crime.
    "crime-committed": () => true,
    // CR 601.2c — the source watches any player choose targets.
    "targets-chosen": () => true,
    // CR 606.2 — the source watches its controller activate a loyalty
    // ability.
    "loyalty-ability-activated": () => true,
    "counters-put": () => true,
    // CR 119.3 — the source watches its controller's life total change.
    "life-gained": () => true,
    "life-gained-or-lost": () => true,
    // CR 603.6c — a SELF graveyard exit is the source's own departure; the
    // non-self form (Sacred Ground's land) watches ANOTHER permanent leave
    // while the source stays.
    "left-to-graveyard": (head) => !("scope" in head && head.scope === "self"),
    // CR 603.6c — "from anywhere" is never a leaves-the-battlefield ability;
    // the source watches OTHER cards reach a graveyard and is still in play,
    // except in the self form, whose source is the card in the graveyard.
    "graveyard-entry": (head) => !("scope" in head && head.scope === "self"),
    // CR 113.6k — the source IS the milled card and functions from the
    // graveyard it landed in, never from the battlefield.
    "library-to-graveyard": () => false,
    attacks: () => true,
    // CR 508.3a / 509.3a — the source watches OTHER creatures declare; nothing
    // in either event moves it.
    "attacks-or-blocks": () => true,
    // CR 509.3a — the source was declared a blocker where it stands.
    blocks: () => true,
    // CR 603.6a / 508.3a — the source entered or attacked and is on the
    // battlefield as the trigger is put on the stack.
    "enters-or-attacks": () => true,
    // CR 603.6a / 603.2b — the source entered, or is on the battlefield as
    // its controller's upkeep begins.
    "enters-or-upkeep": () => true,
    "combat-damage-to-player": () => true,
    // CR 120.3 — the source is the DAMAGE dealer or recipient, and it is still
    // on the battlefield when the trigger is put on the stack.
    "damage-dealt": () => true,
    "damage-taken": () => true,
    // CR 509.1h — the attacker is still attacking when the block graph is final.
    "attacks-unblocked": () => true,
    // CR 509.3c — and a blocked one stays an attacking creature.
    "becomes-blocked": () => true,
    // CR 509.3a / 509.3c — the source was declared a blocker, or became
    // blocked, where it stands.
    "blocks-or-becomes-blocked": () => true,
    // CR 708.8 — the source was turned face up where it stands.
    "turned-face-up": () => true,
    // CR 701.37a — the source watches a permanent become monstrous where it
    // stands, no zone change.
    "became-monstrous": () => true,
    // CR 701.27a — the source turned over where it stands, no zone change.
    transforms: () => true,
    // CR 709.5h — the source was given a door's designation where it stands.
    "door-unlocked": () => true,
    // CR 701.3a — the source itself became attached; it stays on the
    // battlefield.
    "became-attached": () => true,
    // CR 603.8 — the source is on the battlefield with the power that triggers.
    "power-reached": () => true,
    // CR 717.2a — the level is gained by this permanent's own bar resolving.
    "class-level-gained": () => true,
    // CR 701.26a — the source just became tapped and is still on the battlefield.
    tapped: () => true,
    // CR 605.1b — the Aura's host is tapped for mana while the source stays put.
    "tapped-for-mana": () => true,
    // CR 603.2 — the source is the targeted permanent, still where it stands.
    "became-target": () => true,
    // CR 702.29c — the cycled card functions from the zone it was discarded
    // to, the same departure `activatedAbilitySourceOnBattlefield` names.
    cycled: () => false,
    phase: () => true,
    // CR 113.6k — "when you cast this spell": the source is the spell on the
    // stack, never a permanent, when the ability resolves.
    "spell-cast": (head) => !("scope" in head && head.scope === "self"),
    // CR 121.1 / 701.9 / 119.3 — the source watches a player draw, discard
    // or lose life; nothing in the event moves it.
    "card-drawn": () => true,
    "card-discarded": () => true,
    "life-lost": () => true,
    // CR 701.26b — the source untapped, or watched a permanent untap, where
    // it stands.
    untapped: () => true,
    // CR 701.43c — only a permanent on the battlefield can be exerted, and
    // the head watches the source's own exert or one of yours where it
    // stands.
    exerted: () => true,
    // CR 111.1 — the source watches tokens enter.
    "tokens-created": () => true,
    // CR 400.7 — the source watches OTHER cards change zones.
    "cards-exiled": () => true,
    "cards-put-into-library": () => true,
    "card-left-graveyard": () => true,
    // CR 602.2 — an activated ability's source stays where it stands.
    "ability-activated": () => true,
    // CR 122.6 — a counter is put on a permanent that stays on the
    // battlefield.
    "counter-added": () => true,
    // CR 122.1 — the last counter leaves the source where it stands; nothing
    // in the removal moves it.
    "counter-removed": () => true,
    // CR 603.8 — the source is on the battlefield in the state that triggers.
    state: () => true,
};

/** The zones a permanent's departure may move it to, in the order the probe
 *  below tries them (CR 603.6c). */
const DEPARTURE_ZONES: readonly PermanentLeftEvent["toZone"][] = [
    "graveyard",
    "exile",
    "hand",
    "library",
];

/** The id the departure probe gives the host's own permanent, and the one it
 *  gives some other permanent leaving. Never on any board. */
const DEPARTURE_PROBE_SELF_ID = "gen-departure-probe-self";
const DEPARTURE_PROBE_OTHER_ID = "gen-departure-probe-other";

/**
 * CR 603.6c / 603.10a — the zone a HAND-AUTHORED triggered ability's own
 * source departed to when that departure is what fires it ("When this
 * permanent is put into a graveyard from the battlefield"), or undefined.
 *
 * A hand-authored head states its scope only inside its `matches` closure, so
 * the closure is asked: a `PERMANENT_LEFT`-only ability that fires on its own
 * permanent leaving and on no other permanent leaving is a self departure.
 * One that also fires on another permanent ("whenever a creature leaves"), a
 * multi-event head, or a closure that needs a state view the probe does not
 * build (it throws) answers undefined — the host stays as
 * `triggeredAbilitySourceOnBattlefield` decides it.
 */
export function triggeredAbilitySourceDeparture(
    ability: Pick<TriggeredAbility, "event" | "matches">,
    definition: {
        types: readonly CardInstanceState["types"][number][];
        subtypes?: readonly string[];
    }
): PermanentLeftEvent["toZone"] | undefined {
    const events = asList<GameEventType>(ability.event);
    if (events.length !== 1 || events[0] !== "PERMANENT_LEFT") return;
    const self: PermanentView = {
        id: DEPARTURE_PROBE_SELF_ID,
        controllerId: CASTER_ID,
        ownerId: CASTER_ID,
        types: [...definition.types],
        subtypes: [...(definition.subtypes ?? [])],
        isTapped: false,
        card: {},
    };
    const leaving = (
        instanceId: string,
        toZone: PermanentLeftEvent["toZone"]
    ): PermanentLeftEvent => ({
        type: "PERMANENT_LEFT",
        instanceId,
        controllerId: CASTER_ID,
        ownerId: CASTER_ID,
        types: definition.types,
        subtypes: definition.subtypes ?? [],
        wasAura: false,
        toZone,
    });
    let found: PermanentLeftEvent["toZone"] | undefined;
    try {
        for (let i = 0; i < DEPARTURE_ZONES.length; i++) {
            const zone = DEPARTURE_ZONES[i];
            if (ability.matches(leaving(DEPARTURE_PROBE_OTHER_ID, zone), self))
                return;
            if (
                found === undefined &&
                ability.matches(leaving(DEPARTURE_PROBE_SELF_ID, zone), self)
            )
                found = zone;
        }
    } catch {
        return;
    }
    return found;
}

export function compiledTriggerSourceOnBattlefield(head: TriggerHead): boolean {
    return COMPILED_TRIGGER_SOURCE_SURVIVES[head.kind](head);
}

/** The ability-site host for a script hosted by `definition`, given where that
 *  ability's source is at resolution. The ONE constructor both the Oracle gate
 *  and the catalogue sweep go through, so neither can seed a source the other
 *  would not. */
export function abilityHost(
    definition: {
        types: readonly CardInstanceState["types"][number][];
        subtypes?: readonly string[];
        power?: number;
        toughness?: number;
        manaCost?: ManaCost;
        colorIndicator?: Color[];
        staticAbilities?: CardDefinition["staticAbilities"];
        activatedAbilities?: readonly { effects?: readonly EffectOp[] }[];
        triggeredAbilities?: readonly { effects?: readonly EffectOp[] }[];
        triggerDescriptors?: readonly { effects?: readonly EffectOp[] }[];
        backFace?: CardDefinition["backFace"];
    },
    onBattlefieldAtResolution: boolean,
    /** An ACTIVATED ability announces its X (CR 107.3a); a triggered one does
     *  not. Defaults to the fail-closed `false`. */
    xAnnounced = false,
    /** A TRIGGERED ability's `event` (CR 603.2); omitted for any other
     *  ability, which leaves `$event` subjects unmodelled. */
    triggerEvents?: GameEventType | readonly GameEventType[],
    /** Where the source's own departure put it, when that departure fired
     *  the ability (`triggeredAbilitySourceDeparture`). Implies the source
     *  is not on the battlefield at resolution, whatever the second
     *  argument says. */
    departedTo?: PermanentLeftEvent["toZone"],
    /** The zone off the battlefield the source's card resolves from
     *  (`activatedAbilitySourceZone` / `triggeredAbilitySourceZone`). Ignored
     *  for a source on the battlefield or one whose departure fired the
     *  ability. Omitted, fail-closed: the source's zone stays unmodelled. */
    resolvesFrom?: SmokeSourceZone,
    /** The ability's cost sacrifices a permanent (`cost.sacrificeFilter`):
     *  the cost-sacrifice snapshot is then modelled. */
    paysSacrificeCost = false
): SmokeHost {
    const onBattlefield = onBattlefieldAtResolution && departedTo === undefined;
    return {
        site: "ability",
        xAnnounced,
        ...(paysSacrificeCost ? { paysSacrificeCost: true as const } : {}),
        ...(armsExileBundle(definition) ? { armsExileBundle: true } : {}),
        ...(triggerEvents === undefined
            ? {}
            : {
                  triggerEvents:
                      typeof triggerEvents === "string"
                          ? [triggerEvents]
                          : triggerEvents,
              }),
        source: {
            types: definition.types,
            ...(definition.subtypes === undefined
                ? {}
                : { subtypes: definition.subtypes }),
            ...(definition.power === undefined
                ? {}
                : { power: definition.power }),
            ...(definition.toughness === undefined
                ? {}
                : { toughness: definition.toughness }),
            ...hostColors(definition),
            ...(definition.manaCost === undefined
                ? {}
                : { manaValue: costManaValue(definition.manaCost) }),
            ...(definition.staticAbilities === undefined ||
            definition.staticAbilities.length === 0
                ? {}
                : { keywords: definition.staticAbilities }),
            ...(definition.backFace === undefined
                ? {}
                : { backFace: definition.backFace }),
            onBattlefieldAtResolution: onBattlefield,
            ...(departedTo === undefined ? {} : { departedTo }),
            ...(resolvesFrom !== undefined &&
            !onBattlefield &&
            departedTo === undefined
                ? { resolvesFrom }
                : {}),
        },
    };
}

/** CR 610.3 / ADR 0028 — whether any of the definition's own ability scripts
 *  exiles with `exileWithAttachments`, at any depth: the Op that arms the
 *  bundle a paired `returnExiledForSource` returns. */
function armsExileBundle(definition: {
    activatedAbilities?: readonly { effects?: readonly EffectOp[] }[];
    triggeredAbilities?: readonly { effects?: readonly EffectOp[] }[];
    triggerDescriptors?: readonly { effects?: readonly EffectOp[] }[];
}): boolean {
    const abilities = [
        ...(definition.activatedAbilities ?? []),
        ...(definition.triggeredAbilities ?? []),
        ...(definition.triggerDescriptors ?? []),
    ];
    return abilities.some((ability) => {
        const effects = ability.effects ?? [];
        return effects
            .concat(nestedOps(effects))
            .some((op) => op.op === "exileWithAttachments");
    });
}

/** CR 105.2 / 202.2 — the printed colours a host definition gives the
 *  permanent it makes, as the `SmokeSourceSpec.colors` field (omitted when
 *  colourless, so a colourless host's spec is unchanged). */
function hostColors(definition: {
    manaCost?: ManaCost;
    colorIndicator?: Color[];
    staticAbilities?: CardDefinition["staticAbilities"];
}): { colors?: readonly Color[] } {
    const colors = printedCardColors(definition, definition.manaCost);
    return colors.length === 0 ? {} : { colors };
}

/** A vanilla creature used as a filler target / library card / zone occupant.
 *  Toughness is high (8) so a smoke-test damage Op leaves observable marked
 *  damage (CR 120.3) instead of killing the creature and moving it out from
 *  under a follow-up assertion — sized above the largest single-target
 *  `dealDamage` amount in the catalogue (Mine Collapse's 5, issue #690).
 *  Registered lazily by callers — the generator itself only references the
 *  id. */
export const FILLER_CARD_ID = "gen-scenario-filler";

/** The stable subtype the filler card carries, so a `count` set filtered by
 *  subtype can be satisfied by spawning filler cards. */
export const FILLER_SUBTYPE = "Bear";

/** The ONE canonical filler `CardDefinition` — every caller that needs
 *  `FILLER_CARD_ID` registered (the catalogue sweep and the generator's own
 *  unit tests) MUST register this exact object, not a hand-copied literal.
 *  `registerTokenDefinition` keys a single shared, non-isolated registry
 *  (`convex/cards/index.ts`) by id; under the node Vitest project's
 *  `isolate: false` (perf lever, see `vitest.config.ts`), test files sharing
 *  a worker share that registry too. Two divergent literals for the same id
 *  raced on module-load order — whichever file's top-level
 *  `registerTokenDefinition` ran last in the worker won, silently swapping
 *  the filler's toughness out from under whichever test happened to run
 *  after it. That's exactly how issue #690's toughness-8 fix regressed: a
 *  second, stale toughness-5 copy in `scenarioGenerator.test.ts` kept
 *  overwriting it depending on file ordering (issue #926 test-isolation
 *  fallout). A single exported constant makes the two call sites incapable
 *  of disagreeing. */
export const FILLER_CARD_DEFINITION: CardDefinition = {
    id: FILLER_CARD_ID,
    name: FILLER_CARD_ID,
    rarity: "common",
    manaCost: { G: 1 },
    types: ["Creature"],
    subtypes: [FILLER_SUBTYPE],
    power: 2,
    toughness: 8,
};

/** How many cards to seed for an open-ended library draw and for each count
 *  set — comfortably above any single card's declared amount so the outcome is
 *  never clamped by an empty zone. */
const LIBRARY_DEPTH = 8;
const COUNT_SET_SIZE = 3;
/** The opponent's count set size where a players sweep counts each player's
 *  own zone (`controller: { ref: "$each" }`): distinct from `COUNT_SET_SIZE`
 *  and non-zero, so a count read off the wrong player's zone mispredicts. */
const EACH_OPPONENT_COUNT_SET_SIZE = 1;
/** The value the canned scenario announces for {X} (CR 107.3a) when a script
 *  reads the chosen-cost X (issue #4022). Distinct from `COUNT_SET_SIZE` and
 *  from the small literals scripts print, so an assertion that read X off the
 *  wrong source would mispredict; below the filler's toughness and
 *  `LIBRARY_DEPTH`, so no outcome is clamped. */
const SMOKE_CHOSEN_X = 4;

/** CR 607.2d — the colour a seeded source chose as it entered: not the {G} the
 *  seeded tap produced, so the two cannot be confused. */
const SMOKE_CHOSEN_COLOR = "U";

/** The mana a converge scenario records as spent to cast the spell: two
 *  colours (CR 105.1) plus colourless that must not count. */
const SMOKE_NOTED_MANA_SPENT = { W: 1, U: 1, C: 2 } as const;
const SMOKE_COLORS_SPENT = 2;
/** How many counters of a read type the canned scenario seeds on the ability's
 *  `$source` when a script's amount reads that count (issue #5265). Distinct
 *  from `COUNT_SET_SIZE` and `SMOKE_CHOSEN_X`, so an assertion that read the
 *  amount off the wrong source would mispredict; below the filler's toughness
 *  and `LIBRARY_DEPTH`, so no outcome is clamped. */
const SMOKE_SOURCE_COUNTERS = 6;
/** CR 603.10a — the id of the object a departure event names when it is not
 *  the source (`departedObjectEvent`). It is on no board. */
const DEPARTED_OBJECT_ID = "smoke-departed";
/** The speed the canned scenario gives the caster when a script's amount reads
 *  it (CR 702.179f). A speed a player can have (CR 702.179e: max speed is 4)
 *  and distinct from `COUNT_SET_SIZE`, `SMOKE_CHOSEN_X` and
 *  `SMOKE_SOURCE_COUNTERS`, so an assertion that read the amount off the wrong
 *  source would mispredict. */
const SMOKE_CONTROLLER_SPEED = 2;
/** The basic lands the canned scenario gives the caster when a script's amount
 *  reads the controller's Domain (CR 305.6): one of each basic land type plus
 *  a second Forest, so the read is 5 while the land count is 6 — an
 *  assertion that counted lands rather than distinct basic land types would
 *  mispredict. 5 is also distinct from `SMOKE_CHOSEN_X`, `COUNT_SET_SIZE` and
 *  `SMOKE_CONTROLLER_SPEED`. */
const SMOKE_DOMAIN_LANDS: readonly string[] = [
    ...BASIC_LAND_SUBTYPES,
    "Forest",
];
const SMOKE_CONTROLLER_DOMAIN = new Set(SMOKE_DOMAIN_LANDS).size;
/** The last-known characteristics the canned scenario snapshots for the
 *  permanent sacrificed to pay a cost (CR 608.2h). Pairwise distinct, so a
 *  read off the wrong characteristic mispredicts. */
const SMOKE_SACRIFICED_SNAPSHOT = Object.freeze({
    mv: 3,
    power: 5,
    toughness: 7,
});
/** The life total a branch world gives a seat whose life an `if` compares
 *  (CR 119.3): above the starting 20 every other seat keeps, so "has more life
 *  than you" holds in the world that raises one side only. */
const SMOKE_RAISED_LIFE = 27;
/** How many filler cards the canned scenario seeds in the hand of a player an
 *  Op discards from at random (CR 701.9b). Above `SMOKE_CHOSEN_X` and the small
 *  literals scripts print, so the discard is never clamped by an emptied hand,
 *  and distinct from the other seeded sizes, so an assertion that read the
 *  count off the wrong source would mispredict. */
const SMOKE_HAND_SIZE = 7;
/** The magnitude the canned scenario's firing event carries when a triggered
 *  script reads a NUMBER `$event.<field>` ("you lose that much life", CR
 *  120.3). Distinct from the other seeded sizes, so an assertion that read the
 *  amount off the wrong source would mispredict; below the filler's toughness
 *  and `LIBRARY_DEPTH`, so no outcome is clamped. */
const SMOKE_EVENT_AMOUNT = 5;
/** The amount the canned controller nominates and pays for a variable mana
 *  payment (`payVariableMana`, CR 107.3f): the whole floating pool
 *  `floatingMana` seeds, so the payment is affordable and empties it. */
const SMOKE_VARIABLE_PAYMENT = 2;

/** A scenario the generator built for one Effect Script: the pre-resolution
 *  state, the announced targets to push with the stack item, and the number of
 *  target slots (so the caller knows the target requirement to register). */
export interface Scenario {
    state: GameState;
    targets: TargetSelection[];
    /** Ids of the filler permanents created as announced permanent targets,
     *  indexed by target slot — assertors reading a destroy/exile outcome look
     *  the permanent up by these. */
    targetPermanentIds: Record<number, string>;
    /** The announced permanent slot each `bind` name snapshots
     *  (`recordSlotBinding`); absent when no analysed Op binds one. The
     *  `delayedTrigger` assertor predicts a `$b.controller` capture from it. */
    slotBindings?: Readonly<Record<string, number>>;
    /** The one token each `createToken` binding names (`recordMadeToken`);
     *  absent when none. Read by the `attach` assertor. */
    madeTokens?: Readonly<Record<string, CreateTokenOp["token"]>>;
    /** The announced graveyard-card slot each `bind` of a modelled
     *  `moveZone` to the battlefield names (`returnedSlotBindings`); absent
     *  when none. The `delayedTrigger` assertor pins a capture of one to the
     *  returned card's id. */
    returnedSlotBindings?: Readonly<Record<string, number>>;
    /** Ids of the filler cards seeded in the opponent's graveyard as announced
     *  graveyard-card targets, indexed by target slot; absent when no slot is
     *  one. The `moveZone` assertor looks the moved card up by these. */
    targetGraveyardCardIds?: Record<number, string>;
    /** Ids of the spells seeded on the stack as announced spell targets
     *  (CR 405.1), indexed by target slot; absent when no slot is one. The
     *  `counter` assertor looks the countered spell up by these. */
    targetSpellIds?: Record<number, string>;
    /** The seeded source permanent (`SOURCE_PERMANENT_ID`) when an ability
     *  script acts on `$source`; absent otherwise. The caller pushes the stack
     *  item under this id instead of placing a source of its own. */
    sourcePermanentId?: string;
    /** The seeded creature the source Aura enchants (`HOST_PERMANENT_ID`) when
     *  an Op acts on `$host`; absent otherwise. */
    hostPermanentId?: string;
    /** The kind that seeded source was hydrated from — the host card's own
     *  (issue #3879). Present exactly when `sourcePermanentId` is, and what
     *  `predictAmount` reads to know whether a count set counts it. */
    sourceSpec?: SmokeSourceSpec;
    /** The value announced for {X} when the script reads the chosen-cost X
     *  (issue #4022); absent otherwise. The caller snapshots it onto the stack
     *  item as `chosenX`, the field `getX()` reads at resolution. */
    chosenX?: number;
    /** The mana a converge script's cast paid (CR 207.2c); absent otherwise.
     *  The caller snapshots it onto the stack item as `notedManaSpent`, which
     *  `{ colorsSpentToCast }` reads at resolution. */
    notedManaSpent?: Readonly<Record<string, number>>;
    /** The firing event of a triggered-ability script that acts on an
     *  `$event.<field>` subject or reads a NUMBER `$event.<field>`; absent
     *  otherwise. The caller pushes the
     *  script as a TRIGGERED stack item carrying it as `triggerEvent`, the
     *  field `$event` refs resolve from (ADR 0049). */
    triggerEvent?: GameEvent;
    /** The seeded permanent that event names (`EVENT_SUBJECT_PERMANENT_ID`)
     *  and the one `$event.<field>` ref it answers; present only with
     *  `triggerEvent`, and never together with `eventAmount`. */
    eventSubject?: { readonly ref: string; readonly permanentId: string };
    /** The NUMBER `$event.<field>` ref the script reads and the magnitude the
     *  firing event carries for it (`SMOKE_EVENT_AMOUNT`); present only with
     *  `triggerEvent`. What `predictAmount` answers that ref with. */
    eventAmount?: { readonly ref: string; readonly amount: number };
    /** The PLAYER `$event.<field>` ref the script reads and the player the
     *  firing event names for it; present only with `triggerEvent`. */
    eventPlayer?: { readonly ref: string; readonly playerId: string };
    /** The players a granted trigger's grant froze, by binding without its `$`
     *  (CR 611.2c, `grantPayloadOf`); present only with `triggerEvent`. The
     *  caller pushes it as the trigger item's `delayedPayload`, which
     *  resolution re-binds. */
    grantPayload?: Readonly<Record<string, string>>;
    /** The per-Kicker payment record a branch scenario announces (CR 702.33),
     *  keyed by Kicker id; absent when the scenario casts unkicked. The caller
     *  snapshots it onto the stack item as `kickerPayments`, which
     *  `{ kickerCount }` / `{ additionalCostPaid }` read at resolution. */
    kickerPayments?: Readonly<Record<string, number>>;
    /** The last-known characteristics of the permanent sacrificed to pay the
     *  host's cost, when an amount reads them (CR 608.2h); absent otherwise.
     *  The caller snapshots it onto the stack item as
     *  `additionalSacrificeSnapshot`. */
    additionalSacrificeSnapshot?: Readonly<{
        mv: number;
        power: number;
        toughness: number;
    }>;
    /** The counters seeded on the source permanent, by type, when an amount
     *  reads a `$source` counter count (issue #5265); absent otherwise. */
    sourceCounters?: Readonly<Record<string, number>>;
    /** CR 107.3m — the X the seeded source permanent was cast with, stamped
     *  on it as `chosenXOnCast` when an amount reads `$source.chosenXOnCast`;
     *  absent otherwise. What `predictAmount` answers that ref with. */
    sourceChosenXOnCast?: number;
    /** How many of those counters the script removes from the source, by type
     *  (issue #14547); absent when it removes none. Every read the scenario
     *  admits follows the removal, so `predictAmount` subtracts it. */
    sourceCounterRemovals?: Readonly<Record<string, number>>;
    /** The speed seeded on the caster when an amount reads the controller's
     *  speed (CR 702.179f); absent otherwise. */
    controllerSpeed?: number;
    /** The Domain the seeded basic lands give the caster when an amount reads
     *  the controller's Domain (CR 305.6); absent otherwise. */
    controllerDomain?: number;
    /** The seeded boards of the script's `forEach` sweeps, one row per Op;
     *  absent when it has none. Read by the `forEach` assertor. */
    sweeps?: readonly SeededSweep[];
    /** How many sweep seats each battlefield count set also counts, keyed by
     *  the spec's JSON (`countedSweepSeats`); absent when none. What
     *  `predictAmount` adds to the bank. */
    countedSweepSeats?: Readonly<Record<string, number>>;
    /** The seeded pools of the script's forced random picks, by binding;
     *  absent when it has none. Read by the `moveZone` assertor. */
    randomPools?: Readonly<Record<string, SeededRandomPool>>;
    /** The canned answers to the script's discard picks, by binding; absent
     *  when it has none. When the resolution suspends on one, the caller
     *  submits its `picks` through the real submit path and resumes; the
     *  `discard` assertor reads the hand they were picked from. */
    choiceAnswers?: Readonly<Record<string, SeededChoiceAnswer>>;
    /** The seeded zones of the script's zone-card picks, by binding; absent
     *  when it has none. Read by the `moveZone` and `libraryLook` assertors;
     *  the canned answer itself is in `choiceAnswers`. */
    zonePicks?: Readonly<Record<string, SeededZonePick>>;
    /** The hand reveals that are part of a pick (`revealsBeforePick`). */
    prePickReveals?: ReadonlySet<EffectOp>;
    /** The canned answers to the script's costless `mayPay`s, by binding
     *  (the may-pay's `choiceId`); absent when it has none. When the
     *  resolution suspends on one, the caller submits the answer through the
     *  real may-pay submit path and resumes. */
    mayPayAnswers?: Readonly<Record<string, boolean>>;
    /** The canned amounts nominated and paid for the script's controller
     *  `payVariableMana`s, by binding (the number pick's `choiceId`); absent
     *  when it has none. When the resolution suspends on one, the caller
     *  submits the amount through the real number-pick submit path and
     *  resumes; `predictAmount` answers a ref to the binding with it. */
    variablePayments?: Readonly<Record<string, number>>;
    /** The fillers seeded in each graveyard a whole-zone `moveZone` exiles,
     *  by player; absent when the script exiles none. Read by the `moveZone`
     *  assertor. */
    exiledGraveyards?: Readonly<Record<string, readonly string[]>>;
    /** The players whose whole graveyard a `moveZone` puts into their library
     *  and a `libraryLook` shuffle then reorders (`analyseGraveyardExile`,
     *  `analyseLibraryLook`); absent when the script shuffles none. Read by
     *  the `libraryLook` assertor. */
    shuffledGraveyards?: readonly string[];
    /** The bundles armed before resolution for a `returnExiledForSource`
     *  (`armHeldBundles`); absent when the script returns none. */
    heldBundles?: SeededHeldBundles;
    /** What the script's announced slots hold (drives the synthetic card's
     *  `targetRequirement`): a player, a battlefield permanent, a card in a
     *  graveyard, a spell on the stack, or nothing announced. */
    targetKind: "player" | "permanent" | "graveyard-card" | "spell" | "none";
}

/** The generator's verdict for one script: either a runnable scenario +
 *  assertions, or an explicit skip carrying a human-readable reason. A skip is
 *  surfaced by the sweep (never silently green — ADR 0045 / issue #804). */
export type Plan =
    | {
          kind: "run";
          scenario: Scenario;
          assertions: Assertion[];
          /** Which `if` branches this plan realises, when the script has one
           *  (`planSmokeBranches`); absent for a branch-free script. */
          branch?: string;
      }
    | {
          kind: "skip";
          /** The first skip's reason — the legible one-liner the sweep prints. */
          reason: string;
          /** EVERY skip the script raised, nested bodies included — see
           *  `planSmokeTest` for why the first one alone is not enough. */
          skips: SmokeSkip[];
      };

/**
 * ADR 0105 § 7.1 — the two classes of smoke skip.
 *
 * - `op-covered`: the skip is caused by the Op's OWN mechanism (it suspends for
 *   a decision, it registers a dormant shield, its outcome lands at a later
 *   step, it draws a random bit, …), identical for every card that uses the
 *   Op. The Op's permanent test is the evidence — the per-Op regime of
 *   ADR 0045 — so the skip does not withhold a Compiled Definition.
 * - `card-dependent`: the skip is caused by what the CARD's clause feeds the Op
 *   (a `$each` subject, a `$source` one the site does not seed — see
 *   `SmokeSite` — a runtime amount, a cast-time X, an object or zone the
 *   canned scenario does not seed). No Op test can speak for it; the
 *   Oracle compiler withholds the card until the emitting Grammar Rule carries
 *   a golden fixture for that form (`convex/oracle/gates.ts`).
 *
 * When a reason could be read either way it is `card-dependent`: a wrong
 * `op-covered` ships an unproven card, a wrong `card-dependent` only waits for
 * a fixture.
 */
export type SmokeSkipClass = "op-covered" | "card-dependent";

/** Every skip reason's category. A new skip site names one of these; a new
 *  category is added HERE, where `SMOKE_SKIP_CLASS` forces it to be classed. */
export const SMOKE_SKIP_CODES = [
    // ── op-covered ──
    "suspends-for-input",
    "dormant-shield",
    "later-outcome",
    "randomness",
    "visibility-only",
    "untapped-seed",
    "runtime-branch",
    "op-own-tests",
    // ── card-dependent ──
    "source-or-each-subject",
    "runtime-amount",
    "unannounced-x",
    "target-slot-shape",
    "choice-binding",
    "unmodelled-object-or-zone",
    "unanalysed",
    "no-assertable-outcome",
    "card-paired-mechanism",
] as const;

export type SmokeSkipCode = (typeof SMOKE_SKIP_CODES)[number];

/** The exhaustive classification — a `Record`, so a code with no class is a
 *  type error rather than a silent default. */
export const SMOKE_SKIP_CLASS: Record<SmokeSkipCode, SmokeSkipClass> = {
    "suspends-for-input": "op-covered",
    "dormant-shield": "op-covered",
    "later-outcome": "op-covered",
    randomness: "op-covered",
    "visibility-only": "op-covered",
    "untapped-seed": "op-covered",
    "runtime-branch": "op-covered",
    "op-own-tests": "op-covered",
    "source-or-each-subject": "card-dependent",
    "runtime-amount": "card-dependent",
    "unannounced-x": "card-dependent",
    "target-slot-shape": "card-dependent",
    "choice-binding": "card-dependent",
    "unmodelled-object-or-zone": "card-dependent",
    unanalysed: "card-dependent",
    "no-assertable-outcome": "card-dependent",
    // The Op's outcome depends on how the CARD pairs it — with an earlier
    // arming Op (`returnExiledForSource`, `unattach`, a captured binding) or
    // with a per-card pile protocol (`divideIntoPiles`) — so no Op test can
    // vouch for a given card's pairing.
    "card-paired-mechanism": "card-dependent",
};

/**
 * What stands behind a smoke skip — whether anything ELSE proves the clause
 * the canned run did not.
 *
 * - `op-test`: an `op-covered` skip. The Op's own permanent test is the
 *   evidence (the per-Op regime of ADR 0045), and the catalogue sweep checks
 *   it exists: some test outside the sweep authors a script with that Op.
 * - `unguarded`: a `card-dependent` skip. The only test that could speak for
 *   it is a per-card one, which a DSL card on exercised Ops is never owed —
 *   so a reason saying "covered by the card's own per-card test" names a
 *   guard that usually does not exist. The sweep counts every such site in a
 *   baseline that only shrinks, and a new one reds it.
 */
export type SmokeSkipGuard = "op-test" | "unguarded";

/** The guard every skip code relies on, derived from its class. */
export function smokeSkipGuard(code: SmokeSkipCode): SmokeSkipGuard {
    return SMOKE_SKIP_CLASS[code] === "op-covered" ? "op-test" : "unguarded";
}

/** One reason a script could not be scenario-ized. */
export interface SmokeSkip {
    readonly code: SmokeSkipCode;
    readonly reason: string;
    /** The Op being analysed when the skip was raised; absent for a
     *  script-level skip (target-slot layout, no assertable outcome). */
    readonly op?: EffectOp;
}

/** One derived declared-outcome check: a label (for a legible failure) and a
 *  predicate over the POST-resolution state. Built from a single Op before the
 *  script runs, capturing the expected delta. */
export interface Assertion {
    label: string;
    check: (post: GameState) => { ok: boolean; detail?: string };
}

/** A player Op parameter the generator can set up a scenario for. Refs and
 *  bound players require a snapshot the generator does not model, so a script
 *  using them for a PLAYER position is skipped (its outcome would be
 *  unpredictable without simulating the bind). Relative and target players are
 *  fine. */
function resolveScenarioPlayer(
    ref: EffectPlayerRef,
    req: Requirements
): string | "target" | "ref" {
    if (ref === "controller") return CASTER_ID;
    if (ref === "opponent") return OPPONENT_ID;
    if ("target" in ref) return "target"; // a targeted player slot
    // A player `$event.<field>` the seeded firing event names (ADR 0049).
    if ("ref" in ref && eventPlayerFor(req, ref.ref) !== undefined)
        return EVENT_PLAYER_ID;
    // A player the host's grant froze (CR 611.2c, `grantPayloadOf`).
    if ("ref" in ref && payloadPlayersOf(req.host).includes(ref.ref))
        return OPPONENT_ID;
    // CR 702.5d — "enchanted player": an Aura source seeded attached to the
    // opponent (never to its controller, so a body acting on the controller
    // instead is seen).
    if (
        "ref" in ref &&
        ref.ref === "$host" &&
        seedableSource(req)?.subtypes?.includes("Aura") === true
    ) {
        req.hostPlayer = true;
        req.sourceSubject = true;
        return OPPONENT_ID;
    }
    // CR 102.2 — the other seat of a resolved player (`opponentOf`, two-player).
    if ("opponentOf" in ref) {
        const inner = resolveScenarioPlayer(ref.opponentOf, req);
        if (inner === CASTER_ID) return OPPONENT_ID;
        if (inner === OPPONENT_ID) return CASTER_ID;
    }
    // `$b.controller` of a binding an earlier Op snapshotted from an announced
    // permanent slot (`recordSlotBinding`): the canned setup puts every
    // permanent target under the opponent, and the snapshot keeps that
    // controller after the object leaves (CR 608.2h).
    if ("ref" in ref && boundSlotControllerOf(req, ref.ref) !== undefined)
        return OPPONENT_ID;
    // `{ controllerOf }` / `{ ownerOf }` — a targeted object's player, unknown
    // until the object is set up; any other `{ ref }` — a runtime binding.
    return "ref";
}

/** The bindings of a granted trigger's frozen player payload; none for any
 *  other host. */
function payloadPlayersOf(host: SmokeHost): readonly string[] {
    return (host.site === "spell" && host.payloadPlayers) || [];
}

/** CR 611.2c — what a granted trigger's stack item carries when the grant
 *  froze a player: the opponent under every binding (stored without the `$`,
 *  as a grant's payload is), and the upkeep of that player as the firing
 *  event (CR 603.2b). Frozen on the opponent, never on the ability's
 *  controller, so a body acting on the controller instead is seen. */
function grantPayloadOf(
    host: SmokeHost
): Pick<Scenario, "grantPayload" | "triggerEvent"> {
    const bindings = payloadPlayersOf(host);
    if (bindings.length === 0) return {};
    return {
        grantPayload: Object.fromEntries(
            bindings.map((name) => [name.replace(/^\$/, ""), OPPONENT_ID])
        ),
        triggerEvent: {
            type: "PHASE_BEGIN",
            phase: "UPKEEP",
            activePlayerId: OPPONENT_ID,
        },
    };
}

/** The announced permanent slot whose snapshot a `$b.controller` player ref
 *  reads, or undefined when `ref` names no such binding. */
function boundSlotControllerOf(
    req: Requirements,
    ref: string
): number | undefined {
    if (!ref.endsWith(".controller")) return undefined;
    return req.slotBindings.get(ref.slice(0, -".controller".length));
}

/** Reads player id for the ASSERTION (post-run) — same rules, but a targeted
 *  player is always the opponent in the generator's canned setup (the only
 *  player we announce as a target), and so are the player a seeded firing
 *  event names (`EVENT_PLAYER_ID`) and the one a grant froze
 *  (`grantPayloadOf`). Called only for refs the analysis
 *  accepted, so every other ref never reaches it. */
function assertionPlayerId(ref: EffectPlayerRef): string {
    if (ref === "controller") return CASTER_ID;
    if (typeof ref === "object" && "opponentOf" in ref)
        return assertionPlayerId(ref.opponentOf) === CASTER_ID
            ? OPPONENT_ID
            : CASTER_ID;
    return OPPONENT_ID; // "opponent", { target }, an $event or frozen player: p2
}

function findPlayer(state: GameState, id: string) {
    return state.players.find((p) => p.id === id)!;
}

/** Spawns `n` filler creatures owned/controlled by `owner` in `zone`, using the
 *  generic filler card (the target / library filler). */
function spawnFiller(
    owner: string,
    zone: CardInstanceState["zone"],
    n: number,
    prefix: string
): CardInstanceState[] {
    return spawnMatching(FILLER_CARD_ID, owner, zone, n, prefix);
}

/** CR 305.6 — the caster's basic lands that size a controller-Domain read,
 *  one per `SMOKE_DOMAIN_LANDS` row. Beside a battlefield count set, a sweep or
 *  a permanent pick, those lands would also be counted, swept or offered, and
 *  the predicted outcome would be a guess: skip-with-reason. */
function seedDomainLands(
    req: Requirements
): { cards: CardInstanceState[] } | { skip: SmokeSkip[] } {
    if (
        req.countSets.some((spec) => spec.zone === "battlefield") ||
        req.sweeps.length > 0 ||
        req.choicePermanents.size > 0
    ) {
        return {
            skip: [
                {
                    code: "runtime-amount",
                    reason: "amount reads the controller's Domain beside a battlefield count, sweep or pick that would also see the seeded basic lands — the predicted outcome would be a guess",
                },
            ],
        };
    }
    return {
        cards: SMOKE_DOMAIN_LANDS.map((subtype, i) =>
            makeInstance(
                zonePickCardId({ type: "Land", subtype, supertype: "Basic" }),
                {
                    id: `gen-domain-land-${i}`,
                    controllerId: CASTER_ID,
                    ownerId: CASTER_ID,
                    zone: "battlefield",
                }
            )
        ),
    };
}

function spawnMatching(
    cardId: string,
    owner: string,
    zone: CardInstanceState["zone"],
    n: number,
    prefix: string
): CardInstanceState[] {
    return Array.from({ length: n }, (_, i) =>
        makeInstance(cardId, {
            id: `${prefix}-${owner}-${i}`,
            controllerId: owner,
            ownerId: owner,
            zone,
        })
    );
}

/** The filter clauses `countFillerId` builds a matching card from. */
interface CountFillerFilter {
    type?: string | string[];
    subtype?: string | string[] | { ref: string };
    powerAtLeast?: number;
    powerAtMost?: number;
    color?: EffectCardFilter["color"];
}

/** CR 105.2 — a filter's printed colour list (`[]` for none); undefined for a
 *  colour read as the effect resolves (the mana spent, a sacrificed card's),
 *  which no seeded card can be built to match. */
function literalFilterColors(
    color: EffectCardFilter["color"]
): readonly string[] | undefined {
    if (color === undefined) return [];
    if (typeof color === "string" || Array.isArray(color))
        return asList<string>(color);
    return undefined;
}

/** CR 105.2 — the colour of a count filler: the filter's first listed colour
 *  (a colour list is an OR), or none for a filter that names no colour. */
function countFillerColor(filter: CountFillerFilter): string | undefined {
    return literalFilterColors(filter.color)?.[0];
}

/** CR 105.2 — the colour of the decoy a count that ignored a colour clause
 *  would read: the first colour the filter leaves out, or colourless when it
 *  lists all five (CR 105.2c). Undefined for a filter with no colour clause. */
function outsideColor(filter: CountFillerFilter): string | null | undefined {
    const colors = literalFilterColors(filter.color) ?? [];
    if (colors.length === 0) return undefined;
    return COLORED_MANA_COLORS.find((c) => !colors.includes(c)) ?? null;
}

/** CR 208.1 — the power of a creature filler: 1, or the nearest one inside the
 *  filter's bounds. */
function countFillerPower(filter: CountFillerFilter): number {
    const atLeast = Math.max(1, filter.powerAtLeast ?? 1);
    return Math.min(atLeast, filter.powerAtMost ?? atLeast);
}

/** CR 208.1 — a power one step outside the filter's bounds, for the decoy a
 *  count that ignored them would read. Undefined for a filter with none. */
function outsidePowerBounds(filter: CountFillerFilter): number | undefined {
    if (filter.powerAtMost !== undefined) return filter.powerAtMost + 1;
    if (filter.powerAtLeast !== undefined) return filter.powerAtLeast - 1;
    return undefined;
}

/** The type and subtype the count filler for a filter is hydrated from. */
function countFillerKind(filter: CountFillerFilter): {
    type: string;
    subtype: string;
} {
    // issue #677 — `type`/`subtype` may be an OR-array; a single representative
    // filler matching the FIRST value is enough for a canned scenario's count.
    const type =
        (Array.isArray(filter.type) ? filter.type[0] : filter.type) ??
        "Creature";
    // issue #3721 — a `{ ref }` subtype names a `chooseCreatureType` binding,
    // so there is no literal to build a filler for. Falls back to the generic
    // filler subtype; the script carrying such a filter also carries the
    // suspending Op, which `analyseOp` skips wholesale, so this branch only
    // keeps the type honest rather than serving a live scenario.
    const literalSubtype =
        typeof filter.subtype === "object" && !Array.isArray(filter.subtype)
            ? undefined
            : filter.subtype;
    const subtype =
        (Array.isArray(literalSubtype) ? literalSubtype[0] : literalSubtype) ??
        FILLER_SUBTYPE;
    return { type, subtype };
}

/** Registers (idempotently) and returns the id of a filler card whose card
 *  DEFINITION satisfies a count set's filter. Both count branches read the
 *  definition's `types` / `subtypes` (`getGraveyardCards` reads the definition,
 *  `getBattlefieldIds` matches live instance state hydrated from it), so the
 *  seeded set is counted only when the definition matches — a generic vanilla
 *  bear would silently count as zero against a "for each Shrine" filter. */
function countFillerId(
    filter: CountFillerFilter,
    power = countFillerPower(filter),
    color: string | null = countFillerColor(filter) ?? null
): string {
    const { type, subtype } = countFillerKind(filter);
    const id = `gen-count-filler-${type}-${subtype}${power === 1 ? "" : `-power${power}`}${color === null ? "" : `-${color}`}`;
    registerTokenDefinition({
        id,
        name: id,
        rarity: "common",
        // CR 202.2 — a card's colour is read off its mana cost.
        manaCost: { [color ?? "C"]: 1 },
        types: [type as CardInstanceState["types"][number]],
        subtypes: [subtype],
        ...(type === "Creature" ? { power, toughness: 1 } : {}),
    });
    return id;
}

/** A count set's supertype-exclusion decoy ("nonbasic land", CR 205.4c): the
 *  filler's own type and subtype plus the first excluded supertype, so it
 *  passes every clause but the exclusion. The filler carries no supertype and
 *  is counted; seeded beside it, the decoy makes the exclusion observable — a
 *  count that ignored it would read one more. A power bound ("with power 4 or
 *  greater", CR 208.1) gets the same decoy one step outside it, and a colour
 *  clause ("blue creature", CR 105.2) one of a colour the filter leaves out.
 *  None for a filter with none of these. */
function countDecoyId(filter: EffectCountSpec["filter"]): string | undefined {
    if (filter === undefined) return undefined;
    const power = outsidePowerBounds(filter);
    if (power !== undefined) return countFillerId(filter, power);
    const color = outsideColor(filter);
    if (color !== undefined)
        return countFillerId(filter, countFillerPower(filter), color);
    const excluded = asList<string>(filter.excludeSupertype)[0];
    if (excluded === undefined) return undefined;
    return zonePickCardId({ ...countFillerKind(filter), supertype: excluded });
}

/** A state clause of a count filter, as the instance state of a permanent that
 *  meets it and of one that differs in that clause alone. */
interface CountBankFlag {
    readonly key: string;
    readonly holds: Partial<CardInstanceState>;
    readonly fails: Partial<CardInstanceState>;
}

/** The state clauses of a count filter a seeded permanent carries on itself,
 *  not on its definition: its combat role (CR 508.1k), its tapped status
 *  (CR 110.5), being a token (CR 111.1) and a keyword (CR 702.1). */
function countBankFlags(
    filter: EffectCountSpec["filter"]
): readonly CountBankFlag[] {
    const flags: CountBankFlag[] = [];
    if (filter === undefined) return flags;
    const { isAttacking, tapped, isToken, hasAbility } = filter;
    if (isAttacking !== undefined)
        flags.push({
            key: "role",
            holds: { isAttacking },
            fails: { isAttacking: !isAttacking },
        });
    if (tapped !== undefined)
        flags.push({
            key: "tapped",
            holds: { isTapped: tapped },
            fails: { isTapped: !tapped },
        });
    if (isToken === true)
        flags.push({
            key: "token",
            holds: { isToken: true },
            fails: { isToken: undefined },
        });
    if (hasAbility !== undefined)
        flags.push({
            key: "ability",
            holds: { staticAbilities: [hasAbility] },
            fails: { staticAbilities: [] },
        });
    return flags;
}

/** Registers (idempotently) and returns the id of the card DEFINITION the
 *  seeded SOURCE permanent is hydrated from: the host card's own types,
 *  subtypes and P/T (issue #3879). Keyed on the kind itself, so two hosts of
 *  the same kind share one registration and two of different kinds can never
 *  collide — the `countFillerId` pattern, one object over. */
function sourceCardId(
    source: SmokeSourceSpec,
    /** The host keywords the seeded source carries (`sourceKeywords`). */
    keywords: readonly string[] = [],
    /** The back face the seeded source turns to, when the script transforms
     *  it (`analyseSourceTransform`). */
    backFace?: SmokeSourceSpec["backFace"]
): string {
    const types = source.types.slice();
    const subtypes = (source.subtypes ?? []).slice();
    // The two groups are separated by `|`, never by the same `-` that joins
    // within a group: `types:["Creature"] subtypes:["Wall","X"]` and
    // `types:["Creature","Wall"] subtypes:["X"]` are different kinds and must
    // not mint one id (last registration would win).
    const colors = (source.colors ?? []).slice();
    // The colours ride on a colour indicator (CR 202.2e), never on the cost:
    // the cost is generic mana worth the host's printed mana value
    // (CR 202.3), or the {C} of a source whose host gave no cost.
    const printed = source.manaValue;
    const id = `gen-source-${types.join("-")}|${subtypes.join("-")}|${source.power ?? "x"}/${source.toughness ?? "x"}${colors.length === 0 ? "" : `|${colors.join("")}`}${printed === undefined ? "" : `|mv${printed}`}${keywords.length === 0 ? "" : `|kw:${keywords.join(",")}`}${backFace === undefined ? "" : `|back:${backFace.name}`}`;
    registerTokenDefinition({
        id,
        name: id,
        rarity: "common",
        ...(backFace === undefined ? {} : { backFace }),
        manaCost:
            printed === undefined
                ? { C: 1 }
                : printed === 0
                  ? {}
                  : { generic: printed },
        types,
        subtypes,
        ...(colors.length === 0 ? {} : { colorIndicator: colors }),
        ...(source.power === undefined ? {} : { power: source.power }),
        ...(source.toughness === undefined
            ? {}
            : { toughness: source.toughness }),
        ...(keywords.length === 0 ? {} : { staticAbilities: [...keywords] }),
    });
    return id;
}

/** The card the seeded `$event` subject is: the filler creature, carrying
 *  the keywords a `loseAbility` on it removes (none: the filler itself). */
function eventSubjectCardId(keywords: readonly string[] = []): string {
    if (keywords.length === 0) return FILLER_CARD_ID;
    const id = `${FILLER_CARD_ID}|kw:${keywords.join(",")}`;
    registerTokenDefinition({
        ...FILLER_CARD_DEFINITION,
        id,
        name: id,
        staticAbilities: [...keywords],
    });
    return id;
}

// --- Requirement analysis ---------------------------------------------------

/** Accumulated scenario requirements gathered while walking the Ops. */
interface Requirements {
    /** Announced target slots the script reads, keyed by slot index; value is
     *  the kind that slot must be. A slot read as both is a conflict. */
    targetSlots: Map<number, SlotKind>;
    /** How many Op arguments read each announced slot — a slot a `moveZone`
     *  moves is modelled only when nothing else reads it (`movedSlots`). */
    slotReads: Map<number, number>;
    /** The announced slots a `moveZone` moves, and the Op that moves each
     *  (`analyseMoveZone`). */
    movedSlots: Map<number, MoveZoneOp>;
    /** The zone the host's announced requirement puts its object in
     *  (`announcedSlotZone`); absent when the caller did not say, which keeps
     *  every announced-slot `moveZone` a skip (fail-closed). */
    slotZone?: AnnouncedSlotZone;
    /** The card types the host's announced requirement names
     *  (`announcedTargetTypes`); absent when the caller did not say, which
     *  keeps a "destroyed this way" target sweep a skip (fail-closed). */
    announcedTypes?: readonly string[];
    /** The host's announced requirement when it names a spell on the stack
     *  (`announcedSpellRequirement`); absent when the caller did not say,
     *  which keeps every `counter` a skip (fail-closed). */
    announcedSpell?: TargetRequirement;
    /** Whose permanent the host's announced requirement admits
     *  (`announcedSlotController`); absent when the caller did not say, which
     *  keeps every `attach` a skip (fail-closed). */
    announcedController?: TargetRequirement["controller"];
    /** The announced permanent slots seeded on the CASTER's battlefield
     *  instead of the opponent's (`analyseAttach`: Equip's "creature you
     *  control", CR 702.6a). */
    casterSlots: Set<number>;
    /** The announced permanent slots seeded as a non-creature Equipment
     *  instead of the filler creature (`analyseAttach`). */
    equipmentSlots: Set<number>;
    /** The spell `analyseCounter` seeds on the stack for the announced spell
     *  slots, derived from `announcedSpell`. */
    stackSpellSeed?: StackSpellSeed;
    /** Players who must be able to draw (need a stocked library). */
    drawingPlayers: Set<string>;
    /** Players whose mana pool is seeded with floating mana, so an Op that
     *  empties it has an outcome to observe (`drainManaPool`). */
    floatingManaPlayers: Set<string>;
    /** Players an Op discards from at random: their hand is seeded with
     *  `SMOKE_HAND_SIZE` filler cards (`discardAtRandom`). */
    discardingPlayers: Set<string>;
    /** Players a script that only mills mills (`recordSeededMill`, a players
     *  sweep's `mill` body) or exile all but the bottom of
     *  (`exileAllButBottom`): their library is stocked with `LIBRARY_DEPTH`
     *  filler cards for the Op to take. */
    millingPlayers: Set<string>;
    /** Players whose graveyard-bound cards an Op redirects this turn
     *  (`armGraveyardRedirect`): a discard of theirs never reaches the
     *  graveyard the assertion reads. */
    redirectedPlayers: Set<string>;
    /** Count sets to populate so a `count` value is non-zero. */
    countSets: EffectCountSpec[];
    /** Every reason the script cannot be scenario-ized; empty when it can. */
    skips: SmokeSkip[];
    /** The host of the script — whether `$source` names a permanent, what that
     *  permanent IS, and whether it is still on the battlefield at resolution
     *  (issue #3879). */
    host: SmokeHost;
    /** An Op acts on `$source`: seed the source permanent. */
    sourceSubject: boolean;
    /** Whether an Op acts on `$host`: the source is then seeded attached to a
     *  filler creature the opponent controls. */
    hostSubject: boolean;
    /** CR 702.5d — a player Op names `$host`: the source Aura is seeded
     *  attached to the opponent, who is then "enchanted player". */
    hostPlayer?: true;
    /** The `moveZone` that moves `$source` itself (`analyseSourceMove`),
     *  modelled only when nothing else reads the source (`settleSourceMove`). */
    movedSource?: MoveZoneOp;
    /** How many places in the whole script name `$source` (a ref or a
     *  `$source.<field>` read), counted once before the Ops are analysed. */
    sourceRefCount: number;
    /** The reveals of a whole hand the script's very next Op picks a card
     *  from (`revealsBeforePick`): part of the pick, asserting nothing. */
    prePickReveals: ReadonlySet<EffectOp>;
    /** How many top-level Ops the whole script has. */
    scriptLength: number;
    /** The top-level Ops of the script: an Op nested in a container may not
     *  run, or runs once per iteration under a scoped choice id. */
    topLevelOps: ReadonlySet<EffectOp>;
    /** The bindings of the controller `payVariableMana`s the canned run
     *  answers (`admitVariablePayment`). */
    variablePayments: Set<string>;
    /** The tap state an Op drives `$source` to. An untap seeds the source
     *  tapped, so the untap has an outcome to observe. */
    sourceTapAction?: "tap" | "untap";
    /** The host keywords a `loseAbility` on `$source` removes: the seeded
     *  source carries them, so the removal has something to remove. */
    sourceKeywords?: string[];
    /** The keywords a `loseAbility` on the `$event` subject removes: the
     *  seeded subject carries them (`eventSubjectCardId`). */
    eventSubjectKeywords?: string[];
    /** An amount reads the chosen-cost X: announce `SMOKE_CHOSEN_X`. */
    readsChosenX?: boolean;
    /** An amount reads the X the seeded source was cast with
     *  (`$source.chosenXOnCast`): stamp `SMOKE_CHOSEN_X` on it. */
    readsSourceChosenX?: boolean;
    /** An `addMana` adds "of the chosen color": the seeded source stored
     *  `SMOKE_CHOSEN_COLOR` as it entered (CR 607.2d). */
    readsSourceChosenColor?: boolean;
    /** An amount reads the colours of mana spent to cast: record a payment. */
    readsColorsSpent?: boolean;
    /** An amount reads the controller's speed: seed `SMOKE_CONTROLLER_SPEED`. */
    readsControllerSpeed?: boolean;
    /** An amount reads the controller's Domain: seed `SMOKE_DOMAIN_LANDS`. */
    readsControllerDomain?: boolean;
    /** An amount reads the cost-sacrificed permanent: seed
     *  `SMOKE_SACRIFICED_SNAPSHOT`. */
    readsCostSacrifice?: boolean;
    /** Seats whose life total a branch world raises to `SMOKE_RAISED_LIFE`
     *  (`seedOperand`). */
    raisedLife?: Set<string>;
    /** Counter types an amount reads off `$source`: seeded on the source —
     *  or, at a self-departure host, on the firing event. */
    sourceCounterReads: Set<string>;
    /** The bindings of the costless controller `mayPay`s the canned
     *  controller accepts (`analyseMayPay`). */
    mayPayAccepts: Set<string>;
    /** An amount reads the counters a source that has LEFT the battlefield
     *  departed with (`departedSource`): the firing event carries them. */
    sourceDepartureRead?: boolean;
    /** Counter types an amount reads off ANOTHER object whose departure fired
     *  the ability (`{ departed: true }`, CR 603.10a). */
    departedCounterReads: Set<string>;
    /** Counter types an Op of the same script puts on `$source` — a read of
     *  one of them would see a count the static prediction cannot size. */
    sourceCounterWrites: Set<string>;
    /** Counters an Op of the script removes from `$source`, by type
     *  (`analyseCounterRemoval`): seeded like a read, and subtracted from
     *  every read that follows. */
    sourceCounterRemovals: Map<string, number>;
    /** The `forEach` sweeps the scenario seeds a board for. */
    sweeps: SweepPlan[];
    /** Whether a `forEach` may be planned at all. False on the nested walk of
     *  a skipped script: its Ops never run, so nothing there is proven. */
    sweepsRun: boolean;
    /** Whether a `sacrifice` of `$source` may be modelled: true only when
     *  that Op is the script's one reference to its source
     *  (`soleSourceSacrifice`), since nothing can read a source the script
     *  has already put in the graveyard. */
    sourceSacrificeAdmitted: boolean;
    /** The forced `selectAtRandom` picks, by binding (`analyseSelectAtRandom`). */
    randomPicks: Map<string, RandomPick>;
    /** The discard choices and the discards of their picks, by binding
     *  (`analyseChoice`). */
    choiceDiscards: Map<string, ChoiceDiscard>;
    /** The permanent picks and the `forEach` acting on their picks, by
     *  binding (`analyseChoice`, `analysePickAction`). */
    choicePermanents: Map<string, ChoicePermanentPick>;
    /** Set when an `if` of the script asks the subtype of the permanent its
     *  own pick sacrificed. */
    askedPick?: AskedPick;
    /** The zone-card picks and the `moveZone` of their picks, by binding
     *  (`analyseZonePick`, `analyseZonePickMove`). */
    zonePicks: Map<string, ChoiceZonePick>;
    /** The players whose whole graveyard a `moveZone` exiles
     *  (`analyseGraveyardExile`): their graveyard is seeded with
     *  `GRAVEYARD_EXILE_SIZE` fillers the assertion follows into exile. */
    exiledGraveyards: Set<string>;
    /** The players in `exiledGraveyards` whose graveyard goes into their
     *  library rather than exile, and the subset a `libraryLook` shuffle then
     *  reorders. */
    libraryGraveyards: Set<string>;
    shuffledGraveyards: Set<string>;
    /** The bindings of the script's `pick-source` choices (`analyseChoice`):
     *  the refs a chosen-source prevention shield may read as its `source`
     *  without a card-dependent skip (`isChosenSourceShieldSource`). */
    pickSourceBindings: Set<string>;
    /** The bindings of the script's `moveZone`s of `$source`
     *  (`analyseMoveZone`): an "if you do" gate over one asks only whether the
     *  move happened, which the move's own analysis already decides
     *  (`isSourceMoveGate`). */
    sourceMoveBindings: Set<string>;
    /** The bindings of the script's modelled zone-pick `moveZone`s onto the
     *  battlefield (`analyseZonePickMove`): the permanents the pick put there,
     *  which a later untap may name (`isPickedPermanentUntap`). */
    pickMoveBindings: Set<string>;
    /** The bindings of the script's `sacrifice`s of any `permanents` ref
     *  ("you may sacrifice a creature. If you do, …"): an "if you do" gate
     *  over one asks only whether the sacrifice happened, which the
     *  sacrifice's own analysis already decides — a modelled pick, or its own
     *  skip (`isSourceMoveGate`). */
    pickSacrificeBindings: Set<string>;
    /** The script's `mill` Ops, whose `bindAll` bindings are the refs a
     *  land-inclusive graveyard play grant may name as its `card` without a
     *  card-dependent skip (`isMilledCardGrant`). */
    milledOps: EffectOp[];
    /** The bindings that hold the cards an `exileTopOfLibrary` of the script
     *  exiled: its `bindAll`, and each `delayedTrigger` list capture of one
     *  (`exiledTopBindings`). A play grant may name one as its `card`, and a
     *  `setSize` one as its set, without a card-dependent skip. */
    exiledTopBindings: ReadonlySet<string>;
    /** The `bind` of each `choose-graveyard-card` choice whose candidates are
     *  a preceding `mill`'s `bindAll` ("mill four cards. You may put a
     *  permanent card from among them into your hand"): the refs the moving
     *  `moveZone` may read without a card-dependent skip
     *  (`isMilledPickMove`). */
    milledPickBindings: Set<string>;
    /** The `mill`s a later pick from among the milled cards may run, by their
     *  `bindAll` (`recordMilledSet`): held without a skip until a pick claims
     *  one (`analyseMilledZonePick`), raised back at settlement otherwise. */
    pendingMills: Map<string, PendingMill>;
    /** The `$event.<field>` subject an Op acts on, and the firing event built
     *  to name the seeded permanent there (`eventSubjectFor`). */
    eventSubject?: EventSubject;
    /** The NUMBER `$event.<field>` an amount reads, and the firing event built
     *  to carry `SMOKE_EVENT_AMOUNT` there (`eventAmountFor`). */
    eventAmount?: EventSubject;
    /** The NUMBER `$event.<field>` that is the live power of `eventSubject`
     *  (`EVENT_SUBJECT_POWER_FIELDS`): predicted as the filler's power. */
    eventSubjectPower?: string;
    /** The PLAYER `$event.<field>` a player parameter reads, and the firing
     *  event built to name `EVENT_PLAYER_ID` there (`eventPlayerFor`). */
    eventPlayer?: EventSubject;
    /** The hand count sets, by the player whose hand is banked
     *  (`settleHandCounts`). */
    handCounts: HandCount[];
    /** The tokens the script itself makes, by the binding naming each
     *  (`recordMadeToken`). */
    madeTokens: Map<string, CreateTokenOp["token"]>;
    /** The `exileAndReturnTransformed` of `$source` the run models
     *  (`analyseSourceTransform`). */
    sourceTransform?: SourceTransformOp;
    /** The `bind` names an analysed Op snapshots an announced permanent slot
     *  under, by binding (`recordSlotBinding`) — what a delayed trigger's
     *  `$b.controller` capture is predicted from. */
    slotBindings: Map<string, number>;
    /** The `bind` names a modelled slot `moveZone` to the battlefield puts the
     *  announced card under (CR 400.7: the object it became), by binding —
     *  what a next-end-step delayed trigger's capture is predicted from
     *  (`returnedSlotCaptures`). */
    returnedSlotBindings: Map<string, number>;
    /** A `returnExiledForSource` the scenario pairs with a bundle it arms
     *  (`analyseBundleReturn`). */
    returnsHeldBundle?: true;
    /** The Op `analyseOp` is walking — stamped on each skip it raises. */
    currentOp?: EffectOp;
}

function skipBecause(
    req: Requirements,
    code: SmokeSkipCode,
    reason: string
): void {
    req.skips.push(
        req.currentOp === undefined
            ? { code, reason }
            : { code, reason, op: req.currentOp }
    );
}

/** Every Op and construct name the Effect Script DSL knows — what separates a
 *  nested Op from a comparison predicate's `op: "gt"`. */
const EFFECT_OP_NAMES: ReadonlySet<string> = new Set(
    EFFECT_OP_REGISTRY.map((row) => row.op)
);

function isEffectOp(node: unknown): node is EffectOp {
    return (
        typeof node === "object" &&
        node !== null &&
        !Array.isArray(node) &&
        EFFECT_OP_NAMES.has(String((node as { op?: unknown }).op))
    );
}

/** CR 609.7a — a chosen-source prevention shield's `source`
 *  (`preventDamage` `"next-from-source"` / `"all-from-chosen-source"`) that
 *  names the binding of one of the script's own `pick-source` choices is the
 *  Op's authored form, not a card-dependent subject. The pair is already
 *  skipped as op-covered — the choice suspends for input, the shield is
 *  dormant — and the Op's own tests author exactly that pair, so the ref adds
 *  no skip of its own. The validator admits any bare picks ref there, so the
 *  provenance is checked HERE: a source bound by any other Op
 *  (`selectAtRandom`, a `bindAll`, a non-source choice) stays walked,
 *  fail-closed. */
function isChosenSourceShieldSource(
    op: EffectOp,
    key: string,
    req: Requirements
): boolean {
    return (
        op.op === "preventDamage" &&
        key === "source" &&
        (op.mode === "next-from-source" ||
            op.mode === "all-from-chosen-source") &&
        req.pickSourceBindings.has(op.source.ref)
    );
}

/** CR 608.2c — "you may exile it. If you do, <body>": an `else`-less `if`
 *  whose predicate asks only whether the binding of a PRECEDING `moveZone` of
 *  `$source` holds anything (`boundMatchesFilter` with an empty filter). Its
 *  truth is the move's outcome: where the canned run models the move the
 *  branch planner replaces the gate by its body
 *  (`flattenNestedSacrificeGates`), and where it does not the move raises its
 *  own skip. So the ref is not a runtime binding of its own. The same holds
 *  for a PRECEDING `sacrifice` of a `permanents` binding ("you may sacrifice
 *  a creature. If you do, …"): the branch planner decides the gate where it
 *  models the pick (`sacrificedAnyRead`), and the sacrifice raises its own
 *  skip where it does not. A binding from any other Op, a filter or an
 *  `else` stays walked, fail-closed. */
function isSourceMoveGate(op: EffectOp, req: Requirements): boolean {
    if (op.op !== "if" || op.else !== undefined) return false;
    const p = op.predicate;
    return (
        "boundMatchesFilter" in p &&
        holdsOnlyKeys(p, ["boundMatchesFilter", "filter"]) &&
        holdsOnlyKeys(p.boundMatchesFilter, ["ref"]) &&
        Object.keys(p.filter).length === 0 &&
        (req.sourceMoveBindings.has(p.boundMatchesFilter.ref) ||
            req.pickSacrificeBindings.has(p.boundMatchesFilter.ref))
    );
}

function isMilledBinding(ref: string, req: Requirements): boolean {
    return req.milledOps.some((m) => m.op === "mill" && m.bindAll === ref);
}

/** CR 701.13a — the bindings of `effects` that hold the cards the script itself
 *  exiled off a library: every `exileTopOfLibrary` `bindAll`, and every
 *  `delayedTrigger` capture freezing one ("each of those cards that are still
 *  exiled", CR 603.7c). */
function exiledTopBindings(effects: readonly EffectOp[]): ReadonlySet<string> {
    const found = new Set<string>();
    const opList = effects.concat(nestedOps(effects));
    // One Op alone has no other Op to name its binding.
    if (opList.length < 2) return found;
    for (let i = 0; i < opList.length; i++) {
        const op = opList[i]!;
        if (op.op === "exileTopOfLibrary" && op.bindAll !== undefined)
            found.add(op.bindAll);
    }
    for (let i = 0; i < opList.length; i++) {
        const op = opList[i]!;
        if (op.op !== "delayedTrigger") continue;
        const captures = Object.entries(op.capture ?? {});
        for (let j = 0; j < captures.length; j++) {
            const [name, source] = captures[j]!;
            if (
                typeof source === "object" &&
                "select" in source &&
                source.select.set === "bound" &&
                found.has(source.select.ref)
            )
                found.add(name);
        }
    }
    return found;
}

/** CR 601.2 + CR 305.1 — a `grantCastFromExile` whose `card` is what the same
 *  script's `exileTopOfLibrary` exiled: the authored "exile the top N cards.
 *  You may play them" pair, covered by the Ops' own tests. A ref bound by any
 *  other Op (a choice's pick) stays walked, fail-closed. */
function isExiledTopGrant(op: EffectOp, req: Requirements): boolean {
    return (
        op.op === "grantCastFromExile" &&
        op.card !== undefined &&
        "ref" in op.card &&
        req.exiledTopBindings.has(op.card.ref)
    );
}

/** CR 701.17a — a `choose-graveyard-card` choice whose every candidate is the
 *  `bindAll` of a PRECEDING `mill` of the same script: "mill N cards. You may
 *  put a … card from among them into your hand". The canned run runs the one
 *  shape it can seed (`analyseMilledZonePick`); every other one is covered by
 *  the `mill` Op's interpreter tests. A candidate bound by any other Op stays
 *  walked, fail-closed. */
function isMilledPickChoice(op: EffectOp, req: Requirements): boolean {
    return (
        op.op === "choice" &&
        op.kind === "choose-graveyard-card" &&
        op.player === "controller" &&
        op.zoneOwnerId === undefined &&
        op.candidates !== undefined &&
        op.candidates.length > 0 &&
        op.candidates.every(
            (candidate) =>
                "ref" in candidate && isMilledBinding(candidate.ref, req)
        )
    );
}

/** CR 400.7 — the `moveZone` of a milled-pick choice's picks
 *  (`isMilledPickChoice`), graveyard to hand or battlefield: unless the
 *  canned run answers the pick (`analyseZonePickMove`), it is never made. */
function isMilledPickMove(op: EffectOp, req: Requirements): boolean {
    return (
        op.op === "moveZone" &&
        "cards" in op &&
        "ref" in op.cards &&
        req.milledPickBindings.has(op.cards.ref) &&
        op.player === "controller" &&
        op.from === "graveyard" &&
        (op.to === "hand" || op.to === "battlefield")
    );
}

/** A `mill` held without its skip (`recordMilledSet`), by its `bindAll`. */
interface PendingMill {
    readonly op: Extract<EffectOp, { op: "mill" }>;
    /** How many cards it mills: a literal count. */
    readonly count: number;
    /** Where its skip would sit in `Requirements.skips`. */
    readonly skipAt: number;
    /** Set once a pick from among the milled cards claims it. */
    claimed: boolean;
}

/** The skips a milled pick raises when the canned run cannot answer it — the
 *  ones the form raised before it was modelled. Spelled once, and never
 *  reworded: `smokeSkipForm` hashes the reason. */
const MILLED_PICK_CHOICE_SKIP: ScenarioSkipRow = {
    code: "op-own-tests",
    reason: `Op "choice" picks from the cards a preceding mill bound (CR 701.17a) — covered by the Op's interpreter tests`,
};
const MILLED_PICK_MOVE_SKIP: ScenarioSkipRow = {
    code: "op-own-tests",
    reason: `Op "moveZone" moves the pick made from the cards a preceding mill bound (CR 400.7) — covered by the Op's interpreter tests`,
};

/** The most cards a milled pick's `mill` may take: a literal count the seeded
 *  library holds. */
const MILLED_PICK_MAX_COUNT = 10;

/**
 * CR 701.17a — "mill N cards" by the controller, naming the milled cards
 * (`bindAll`) for a later pick from among them: held WITHOUT the `mill` row's
 * skip, so the real mill runs once `analyseMilledZonePick` claims it. A mill
 * no pick claims raises that skip back at its own position at settlement
 * (`settleZonePicks`). Only a top-level walk that settles holds one; any
 * other shape — a computed count, another player, a `bind` or a repeat —
 * returns false and keeps the row's skip.
 */
function recordMilledSet(
    op: Extract<EffectOp, { op: "mill" }>,
    req: Requirements
): boolean {
    // `in` reads no field: the op/skip snapshot's bare stub stays a skip.
    if (!req.sweepsRun || !("bindAll" in op)) return false;
    if (
        !holdsOnlyKeys(op, ["player", "count", "bindAll"]) ||
        op.player !== "controller" ||
        op.bindAll === undefined ||
        req.pendingMills.has(op.bindAll) ||
        typeof op.count !== "number" ||
        !Number.isInteger(op.count) ||
        op.count < 1 ||
        op.count > MILLED_PICK_MAX_COUNT
    )
        return false;
    req.pendingMills.set(op.bindAll, {
        op,
        count: op.count,
        skipAt: req.skips.length,
        claimed: false,
    });
    return true;
}

/**
 * CR 701.17a — a top-level "<player> mills N cards", alone or beside Ops that
 * move no card (`MILL_COMPANION_OPS`): held WITHOUT the `mill` row's skip, so
 * the real mill runs on a library seeded `LIBRARY_DEPTH` deep and
 * `seededMillAssertion` reads the top N cards into the graveyard. Only for the
 * controller, an opponent, a targeted player or the firing event's player, and
 * a count the scenario sizes (`isSeededMillCount`). Any other shape — a
 * binding, a runtime player or amount — returns false and keeps the row's
 * skip, whose argument walk still names a runtime count.
 */
function recordSeededMill(
    op: Extract<EffectOp, { op: "mill" }>,
    req: Requirements
): boolean {
    // `in` reads no field: the op/skip snapshot's bare stub stays a skip.
    if (
        !req.sweepsRun ||
        !req.topLevelOps.has(op) ||
        !millStandsAlone(op, req) ||
        !("player" in op) ||
        !("count" in op) ||
        !holdsOnlyKeys(op, ["player", "count"]) ||
        !isSeededMillPlayer(op.player, req) ||
        !isSeededMillCount(op.count, req)
    )
        return false;
    analysePlayer(op.player, req, false);
    analyseValue(op.count, req);
    req.millingPlayers.add(assertionPlayerId(op.player));
    return true;
}

/** The Ops a seeded mill may sit beside: they change a life total or a counter
 *  tally, so none moves a card into or out of the library and graveyard the
 *  mill's assertion reads, nor a permanent a mill count counts. An allowlist,
 *  so a new Op stays out until it is read. */
const MILL_COMPANION_OPS: ReadonlySet<EffectOp["op"]> = new Set([
    "gainLife",
    "loseLife",
    "dealDamage",
    "counters",
]);

/** Whether the script's other Ops neither disturb what `op` mills nor read the
 *  graveyard it fills. */
function millStandsAlone(op: EffectOp, req: Requirements): boolean {
    return [...req.topLevelOps].every(
        (other) =>
            other === op ||
            (MILL_COMPANION_OPS.has(other.op) &&
                !JSON.stringify(other).includes('"graveyard"'))
    );
}

/** The players a seeded mill names: the controller, an opponent, a targeted
 *  player, or the player the seeded firing event names (`eventPlayerFor`,
 *  "whenever an opponent casts a spell, that player mills …") — each one
 *  seat of the canned scenario. */
function isSeededMillPlayer(
    player: EffectPlayerRef,
    req: Requirements
): boolean {
    if (player === "controller" || player === "opponent") return true;
    if (typeof player !== "object") return false;
    if ("target" in player) return holdsOnlyKeys(player, ["target"]);
    return (
        "ref" in player &&
        holdsOnlyKeys(player, ["ref"]) &&
        eventPlayerFor(req, player.ref) !== undefined
    );
}

/** A mill count the scenario sizes: a literal the seeded library holds, or any
 *  amount `analyseValue` raises no skip on — an announced X (CR 107.3a), a
 *  count set, the firing event's number. Asked of a scratch record, so a
 *  refused count leaves nothing behind. */
function isSeededMillCount(count: EffectValue, req: Requirements): boolean {
    if (typeof count === "number")
        return Number.isInteger(count) && count >= 1 && count <= LIBRARY_DEPTH;
    const probe = emptyRequirements(req.host);
    analyseValue(count, probe);
    return probe.skips.length === 0;
}

/** CR 701.17a — the top `count` cards of the seeded library left it and are in
 *  its owner's graveyard, and nothing else left it. Null for any Op but a
 *  seeded mill (`recordSeededMill`). */
function seededMillAssertion(
    op: EffectOp,
    scenario: Scenario,
    pre: GameState
): Assertion | null {
    if (op.op !== "mill" || op.bindAll !== undefined) return null;
    const count = predictAmount(op.count, scenario);
    if (count === null) return null;
    const pid = assertionPlayerId(op.player);
    return libraryMillAssertion(`mill ${count}`, [pid], count, pre);
}

/** CR 701.17a — each of `pids` had the top `count` cards of its pre-resolution
 *  library (read off `pre` now, top first: resolution mutates it) put into its
 *  graveyard; the rest of the library stayed. */
function libraryMillAssertion(
    label: string,
    pids: readonly string[],
    count: number,
    pre: GameState
): Assertion {
    const before = new Map(
        pids.map((pid) => [pid, findPlayer(pre, pid).library.map((c) => c.id)])
    );
    const libraryIds = (pid: string): readonly string[] => before.get(pid)!;
    return {
        label: `${label} puts the top ${count} library card(s) of [${pids.join(", ")}] into the graveyard`,
        check: (post) => {
            const bad = pids.filter((pid) => {
                const ids = libraryIds(pid);
                const owner = findPlayer(post, pid);
                const graveyard = new Set(owner.graveyard.map((c) => c.id));
                const library = owner.library.map((c) => c.id);
                return (
                    !ids.slice(0, count).every((id) => graveyard.has(id)) ||
                    library.join() !== ids.slice(count).join()
                );
            });
            return {
                ok: bad.length === 0,
                detail: `library/graveyard wrong for [${bad.join(", ")}]`,
            };
        },
    };
}

/** CR 305.1 — a `grantCastFromGraveyard { includesLand }` whose `card` is the
 *  `bindAll` of a PRECEDING `mill` of the same script: the authored "mill a
 *  card. You may play that card" pair, covered by the Op's own tests. A ref
 *  bound by any other Op stays walked, fail-closed. */
function isMilledCardGrant(
    op: EffectOp,
    key: string,
    req: Requirements
): boolean {
    return (
        op.op === "grantCastFromGraveyard" &&
        op.includesLand === true &&
        key === "card" &&
        "ref" in op.card &&
        isMilledBinding(op.card.ref, req)
    );
}

/** CR 701.26b — an untap of the permanent a recorded zone pick's `moveZone`
 *  put onto the battlefield ("put it onto the battlefield tapped … untap that
 *  land"): the ref names the pick's own move, whose analysis already decides
 *  it, and the untap raises its own `untapped-seed` skip. A ref bound by any
 *  other Op stays walked, fail-closed. */
function isPickedPermanentUntap(op: EffectOp, req: Requirements): boolean {
    return (
        op.op === "tapUntap" &&
        op.action === "untap" &&
        "ref" in op.target &&
        req.pickMoveBindings.has(op.target.ref)
    );
}

/** Whether an amount node is a `totalPower` value (CR 208.1). */
function isTotalPowerValue(node: object): boolean {
    return "totalPower" in node;
}

/**
 * ADR 0105 § 7.1 — what an `op-covered` skip must NOT hide: the card-dependent
 * parts of the Op's OWN arguments. An op-covered branch of `analyseOp` stops
 * at the Op's mechanism ("registers a dormant shield") and returns before it
 * reads the subject or the amount, so "Regenerate this creature" and
 * "Regenerate target creature" raise the same op-covered skip — yet the first
 * acts on `$source`, which is exactly what ADR 0105 § 7.1 names as
 * card-dependent. This walk reads those arguments back, fail-closed: any
 * runtime amount and any object ref is card-dependent. Nested Op arrays are
 * left to `nestedOps`, which analyses each nested Op on its own.
 */
function analyseOwnArguments(op: EffectOp, req: Requirements): void {
    const walk = (node: unknown, key: string | null): void => {
        if (Array.isArray(node)) {
            for (let i = 0; i < node.length; i++) {
                const child = node[i];
                if (!isEffectOp(child)) walk(child, key);
            }
            return;
        }
        if (node === null || typeof node !== "object") return;
        if (key !== null && AMOUNT_KEYS.has(key)) {
            // CR 208.1 — a total power an `if` compares only picks the branch:
            // the value's own interpreter test reads it off a gate, and the
            // branches' Ops name their own reasons.
            if (op.op === "if" && isTotalPowerValue(node)) {
                skipBecause(
                    req,
                    "op-own-tests",
                    `Op "if" compares the total power of a player's creatures — covered by the value's own interpreter test`
                );
                return;
            }
            // A `choice` count's optional `{ min, max }` range is not itself
            // an amount: `min` is always a literal and only `max` may be
            // computed. Read the ceiling back as the amount — a literal one
            // sizes nothing; a computed one keeps its own named reason.
            if (
                op.op === "choice" &&
                isChoiceCountRange(node as EffectChoiceCount)
            ) {
                walk((node as EffectChoiceCountRange).max, key);
                return;
            }
            // Fail-closed: a non-numeric amount is card-dependent whatever
            // its shape. `analyseValue` names the reason when it knows the
            // value; an object it does not know (it may throw on one — it is
            // written for well-typed amount sites) gets the generic reason.
            const before = req.skips.length;
            try {
                analyseValue(node as EffectValue, req);
            } catch {
                req.skips.length = before;
            }
            // An exile of as many cards as a count set the bank sizes, or of
            // an announced {X} (CR 107.3a): the number is known, and what the
            // exile does with it is the Op's own tests'. So is a look at the
            // top X cards, X a count the text defines (CR 107.3c): the pick
            // over them is the look-distribute's own suspension skip.
            if (
                req.skips.length === before &&
                (op.op === "exileTopOfLibrary" || op.op === "lookDistribute") &&
                ("count" in node || ("X" in node && req.host.xAnnounced))
            )
                return;
            // CR 118.3a — so is a payment of {1} per member of a count set
            // ("pay {1} for each artifact they control"): the tally is the
            // bank's, and the pay/skip decision is the `mayPay` suspension's
            // own skip.
            if (
                req.skips.length === before &&
                op.op === "mayPay" &&
                key === "genericEqualTo" &&
                "count" in node
            )
                return;
            if (req.skips.length === before)
                skipBecause(
                    req,
                    "runtime-amount",
                    `Op "${op.op}" reads a runtime "${key}" amount — the canned generator does not size it`
                );
            return;
        }
        // CR 603.3d — a target group announced later: its `count` says how many
        // targets, not how much of anything, so it is no amount to size.
        if (key === "targetRequirement") {
            const { count: _targets, ...filters } = node as TargetRequirement;
            walk(filters, null);
            return;
        }
        const record = node as Record<string, unknown>;
        if (typeof record.ref === "string") {
            // The exile-bound activated-ability grant target is named by the
            // Op's own `op-own-tests` skip (`analyseOp`); do not re-read it
            // as a card-dependent runtime binding.
            if (
                op.op === "grantAbility" &&
                key === "target" &&
                op.grantedActivatedId !== undefined &&
                op.duration === undefined &&
                record.ref !== "$source" &&
                record.ref !== "$each"
            )
                return;
            // A player `$event.<field>` the seeded firing event names
            // (`eventPlayerFor`, ADR 0049) is a seat of the canned scenario,
            // not a runtime binding.
            const eventPlayer = eventPlayerFor(req, record.ref);
            if (eventPlayer !== undefined) {
                recordEventPlayer(req, eventPlayer);
                return;
            }
            // So is the object it names (`eventSubjectFor`): "that creature
            // explores" acts on the permanent the seeded event entered.
            const subject: EffectObjectSelector = { ref: record.ref };
            if (eventSubjectFor(req, subject) !== undefined) {
                recordSubject(req, subject);
                return;
            }
            if (record.ref === "$source" || record.ref === "$each")
                skipBecause(
                    req,
                    "source-or-each-subject",
                    `Op "${op.op}" acts on ${record.ref} — covered by the card's own per-card test`
                );
            else
                skipBecause(
                    req,
                    "runtime-amount",
                    `Op "${op.op}" reads ref "${record.ref}" — depends on a runtime binding`
                );
            return;
        }
        const entries2 = Object.entries(record);
        for (let i = 0; i < entries2.length; i++) {
            const [child, value] = entries2[i];
            if (!isEffectOp(value)) walk(value, child);
        }
    };
    const entries2 = Object.entries(op);
    for (let i = 0; i < entries2.length; i++) {
        const [key, value] = entries2[i];
        if (key === "op" || isEffectOp(value)) continue;
        // CR 603.7: a delayed trigger's `capture` only records the objects its
        // future body refers to; nothing acts on them at resolution, so a
        // `$source` there is not a subject the canned scenario must seed.
        if (op.op === "delayedTrigger" && key === "capture") continue;
        // CR 603.3d — nor is its `targetRequirement`: those targets are
        // announced when the ability triggers, so its count sizes nothing here.
        if (op.op === "delayedTrigger" && key === "targetRequirement") continue;
        if (isChosenSourceShieldSource(op, key, req)) continue;
        if (key === "predicate" && isSourceMoveGate(op, req)) continue;
        if (isMilledCardGrant(op, key, req)) continue;
        if (key === "target" && isPickedPermanentUntap(op, req)) continue;
        if (key === "card" && isExiledTopGrant(op, req)) continue;
        if (key === "candidates" && isMilledPickChoice(op, req)) continue;
        if (key === "cards" && isMilledPickMove(op, req)) continue;
        walk(value, key);
    }
}

/** Analyse one Op; when its own analyser raised only op-covered skips, read
 *  its arguments back so an op-covered mechanism cannot hide them. */
function analyseOpFully(op: EffectOp, req: Requirements): void {
    const before = req.skips.length;
    req.currentOp = op;
    if (req.prePickReveals.has(op) || isZonePickReveal(op, req)) {
        req.currentOp = undefined;
        return;
    }
    countZonePickReads(op, req);
    analyseOp(op, req);
    recordSlotBinding(op, req);
    const raised = req.skips.slice(before);
    if (
        raised.length > 0 &&
        raised.every((skip) => SMOKE_SKIP_CLASS[skip.code] === "op-covered")
    )
        analyseOwnArguments(op, req);
    req.currentOp = undefined;
}

/** A signed amount (`pump`'s P/T, CR 613.4c): a `negate` wraps a plain value
 *  the analysis reads exactly as it reads the unsigned one. */
function analyseSignedValue(value: EffectSignedValue, req: Requirements): void {
    analyseValue(isNegatedValue(value) ? value.negate : value, req);
}

function isNegatedValue(value: EffectSignedValue): value is EffectNegatedValue {
    return typeof value === "object" && "negate" in value;
}

/** `predictAmount` for a signed amount: the plain value's prediction, its
 *  opposite under a `negate`. */
function predictSignedAmount(
    value: EffectSignedValue,
    scenario: Scenario
): number | null {
    if (!isNegatedValue(value)) return predictAmount(value, scenario);
    const magnitude = predictAmount(value.negate, scenario);
    return magnitude === null ? null : -magnitude;
}

function analyseValue(
    value: EffectValue,
    req: Requirements,
    /** The value is a players sweep's amount (`playerBodyOutcome`), so a count
     *  set's `$each` controller names the iterated player, whose zone the
     *  filler seeds on both sides (`isEachPlayerCount`). */
    eachIsPlayer = false
): void {
    if (typeof value === "number") return;
    if ("ref" in value) {
        // CR 120.3 — "that much" reads the magnitude the firing event carries.
        // At a triggered host the scenario builds that event itself, so it
        // knows the number; elsewhere the ref names a runtime snapshot.
        const eventAmount = eventAmountFor(req, value.ref);
        if (eventAmount !== undefined) {
            recordEventAmount(req, eventAmount);
            return;
        }
        // CR 208.1 — the power of the event's own object: seeding that object
        // (the filler) is what fixes the amount.
        // CR 107.3f — the amount a controller nomination paid: the canned
        // run answers it (`admitVariablePayment`), so it knows the number.
        if (req.variablePayments.has(value.ref)) return;
        if (readsSourceChosenX(req, value.ref)) return;
        const powerOf = eventSubjectPowerOf(req, value.ref);
        if (powerOf !== undefined && eventSubjectFor(req, { ref: powerOf })) {
            recordSubject(req, { ref: powerOf });
            req.eventSubjectPower = value.ref;
            return;
        }
        skipBecause(
            req,
            "runtime-amount",
            `numeric ref "${value.ref}" — amount depends on a runtime snapshot`
        );
        return;
    }
    // Chosen-cost X (issue #852): the amount is whatever was announced for {X}
    // — CR 107.3a, "While a spell is on the stack, any X in its mana cost …
    // equals the announced value." The canned scenario pushes the spell
    // without a cast, so it announces `SMOKE_CHOSEN_X` itself: the caller
    // snapshots it onto the stack item as `chosenX`, which `getX()` reads
    // (issue #4022). Only at a host whose stack item carries an announced X:
    // a triggered or granted ability's reads 0 in the live engine, so
    // announcing one there would assert an outcome the game never produces.
    if ("X" in value) {
        if (req.host.xAnnounced) {
            req.readsChosenX = true;
            return;
        }
        skipBecause(
            req,
            "unannounced-x",
            `amount is chosen-cost X at a site that announces no {X} — a triggered or granted ability's stack item carries none`
        );
        return;
    }
    // counters (issue #1015): the amount reads the LIVE count of a counter
    // type on a selected permanent — CR 608.2h, "If the effect requires
    // information from a specific object, including the source of the ability
    // itself, the effect uses the current information of that object". At an
    // ability site whose source is still a permanent at resolution, the
    // scenario seeds `SMOKE_SOURCE_COUNTERS` of the read type on `$source`
    // and predicts that count (issue #5265). A sacrifice cost is not paid by
    // the canned run, so the read is the live count the engine's last-known
    // re-read would return. An announced target or a `$each` member carries no
    // seeded counters: skip-with-reason — the construct's interpreter test is
    // the behavioural guarantor (per DSL-first authoring, new-construct regime).
    if ("counters" in value) {
        // CR 603.10a — the departed object: the source itself when its own
        // departure fired the ability, else another object the scenario names
        // only on the firing event.
        if ("departed" in value.counters.of) {
            if (departedSource(req) !== undefined) {
                req.sourceDepartureRead = true;
                req.sourceCounterReads.add(value.counters.type);
            } else req.departedCounterReads.add(value.counters.type);
            return;
        }
        if (
            isSourceRef(value.counters.of) &&
            seedableSource(req) !== undefined
        ) {
            req.sourceSubject = true;
            req.sourceCounterReads.add(value.counters.type);
            return;
        }
        // CR 603.10a / 608.2h — a leaves-the-battlefield ability reading its
        // OWN departed source ("for each +1/+1 counter on this permanent")
        // reads the counters it left with: the scenario builds the departure
        // event carrying `SMOKE_SOURCE_COUNTERS` of the read type.
        if (
            isSourceRef(value.counters.of) &&
            departedSource(req) !== undefined
        ) {
            req.sourceDepartureRead = true;
            req.sourceCounterReads.add(value.counters.type);
            return;
        }
        skipBecause(
            req,
            "runtime-amount",
            `amount reads a permanent's "${value.counters.type}" counter count — the canned generator does not pre-seed counters`
        );
        return;
    }
    // kickerCount (CR 702.33): the amount reads how many times the spell was
    // kicked, a cast-time decision the canned generator (which casts unkicked)
    // can't reproduce. Skip-with-reason — the per-card / interpreter test is the
    // behavioural guarantor (per DSL-first authoring, new-construct regime).
    if ("kickerCount" in value) {
        skipBecause(
            req,
            "runtime-amount",
            `amount reads the spell's kicker count — the canned generator casts unkicked`
        );
        return;
    }
    // colorsSpentToCast (issue #7211, CR 105.1 / 207.2c Converge): the amount
    // reads how many colours of mana paid for the cast — a payment record the
    // canned generator never takes (it does not drive the cast-payment seam).
    // Skip-with-reason — the value member's own interpreter test is the
    // behavioural guarantor (new-construct regime).
    if ("colorsSpentToCast" in value) {
        if (req.host.xAnnounced) {
            req.readsColorsSpent = true;
            return;
        }
        skipBecause(
            req,
            "runtime-amount",
            `amount reads the colours of mana spent at a site that is not a cast spell — a triggered or granted ability's stack item carries no payment`
        );
        return;
    }
    // additionalCostPaid (CR 702.33, ADR 0079): the amount reads whether ONE named
    // Kicker was paid — the same cast-time decision `kickerCount` reads, so the
    // canned generator (which casts unkicked) can't reproduce it either.
    if ("additionalCostPaid" in value) {
        skipBecause(
            req,
            "runtime-amount",
            `amount reads whether the "${value.additionalCostPaid}" kicker was paid — the canned generator casts unkicked`
        );
        return;
    }
    // spellKickerCount (CR 702.33d): the amount reads a TARGETED spell's kicker
    // count — a cast-time decision of a spell the canned generator never casts.
    if ("spellKickerCount" in value) {
        skipBecause(
            req,
            "runtime-amount",
            "amount reads a targeted spell's kicker count — the canned generator casts no kicked spell"
        );
        return;
    }
    // manaValue (CR 202.3): the amount reads a selected object's mana value. The
    // canned generator's filler permanents have no controlled mana value the
    // predictor can size a declared outcome against; skip-with-reason — the
    // per-card / interpreter test is the behavioural guarantor. A sweep's own
    // `manaValue($each)` guard never reaches here: `planSweep` seeds those.
    if ("manaValue" in value) {
        skipBecause(
            req,
            "runtime-amount",
            `amount reads a selected object's mana value — not faithfully sizable in a canned scenario`
        );
        return;
    }
    // domain (CR 305.6): the amount reads a PLAYER's Domain, the basic land
    // types among the lands they control. The caster's lands are seeded
    // (`SMOKE_DOMAIN_LANDS`) and the read predicted; any other player's would
    // need a seat this read cannot name before an announcement —
    // skip-with-reason, the value member's own test is the guarantor.
    if ("domain" in value) {
        if (value.domain.of === "controller") {
            req.readsControllerDomain = true;
            return;
        }
        skipBecause(
            req,
            "runtime-amount",
            `amount reads the Domain of a player other than the controller — the canned generator seeds the caster's lands only`
        );
        return;
    }
    // devotion (CR 700.5, issue #2070): the amount reads a PLAYER's devotion
    // to a colour (mana symbols of that colour among controlled permanents'
    // costs). The canned generator's filler board has no colour-costed
    // permanents the predictor can size a declared outcome against;
    // skip-with-reason — the value member's own interpreter test is the
    // behavioural guarantor (per DSL-first authoring, new-construct regime).
    if ("devotion" in value) {
        skipBecause(
            req,
            "runtime-amount",
            `amount reads a player's devotion to a colour — the canned generator does not seed costed permanents to size it`
        );
        return;
    }
    // escaped (CR 702.138b, issue #695): a 0/1 read of whether a permanent
    // escaped. The canned generator casts spells from hand, never via escape, so
    // it can't set an escaped=1 outcome; skip-with-reason — the value member's
    // own interpreter test is the behavioural guarantor (new-construct regime).
    if ("escaped" in value) {
        skipBecause(
            req,
            "runtime-amount",
            `amount reads a permanent's escaped flag — the canned generator does not cast via escape`
        );
        return;
    }
    // abilityResolutionCount (CR 122 / 603.3, issue #1189): the amount reads
    // how many times the CURRENTLY RESOLVING triggered ability has resolved
    // this turn — meaningless outside a live trigger sequence the canned
    // single-shot generator doesn't simulate (and every real consumer lives
    // inside an `if` predicate anyway, which already skips unconditionally
    // below). Skip-with-reason — the value member's own interpreter test
    // (across the nested if/else-if/else combo) is the behavioural guarantor
    // (new-construct regime).
    if ("abilityResolutionCount" in value) {
        skipBecause(
            req,
            "runtime-amount",
            `amount reads the resolving triggered ability's per-turn resolution count — not modelled by the canned single-shot generator`
        );
        return;
    }
    // lifeGainedThisTurn (CR 119.3, issue #1457): the amount reads how much
    // life a player has gained this turn. The canned generator opens a fresh
    // turn and never gains life before the spell resolves, so it cannot size a
    // declared outcome; skip-with-reason — the value member's own interpreter
    // test is the behavioural guarantor (new-construct regime).
    if ("lifeGainedThisTurn" in value) {
        skipBecause(
            req,
            "runtime-amount",
            `amount reads a player's life gained this turn — the canned generator does not gain life before resolving`
        );
        return;
    }
    // lifeLostThisTurn (CR 119.3 / 119.4, issue #3237): the life-gain twin —
    // the canned generator opens a fresh turn and loses no life before the
    // spell resolves, so it cannot size a declared outcome; skip-with-reason.
    if ("lifeLostThisTurn" in value) {
        skipBecause(
            req,
            "runtime-amount",
            `amount reads a player's life lost this turn — the canned generator does not lose life before resolving`
        );
        return;
    }
    // cardsDrawnThisTurn (CR 121.1, issue #3240): the amount reads how many
    // cards a player has drawn this turn. The canned generator opens a fresh
    // turn and never draws before the spell resolves, so it cannot size a
    // declared outcome; skip-with-reason — the value member's own interpreter
    // test is the behavioural guarantor (new-construct regime).
    if ("cardsDrawnThisTurn" in value) {
        skipBecause(
            req,
            "runtime-amount",
            `amount reads a player's cards drawn this turn — the canned generator does not draw before resolving`
        );
        return;
    }
    // spellsCastThisTurn (CR 601.2i): the canned generator casts nothing
    // before the spell resolves, so it cannot size a declared outcome; the
    // value member's own interpreter test is the behavioural guarantor.
    if ("spellsCastThisTurn" in value) {
        skipBecause(
            req,
            "runtime-amount",
            `amount reads the spells a player cast this turn — the canned generator casts nothing before resolving`
        );
        return;
    }
    // nontokenCreaturesToGraveyardThisTurn (CR 700.4): the amount reads how many nontoken
    // creatures went to a player's graveyard this turn. The canned generator
    // opens a fresh turn with no deaths, so it cannot size a declared outcome;
    // skip-with-reason — the value member's own interpreter test is the
    // behavioural guarantor (new-construct regime).
    if ("nontokenCreaturesToGraveyardThisTurn" in value) {
        skipBecause(
            req,
            "runtime-amount",
            `amount reads nontoken creatures put into a graveyard this turn — the canned generator kills nothing before resolving`
        );
        return;
    }
    // creaturesDiedUnderControlThisTurn (CR 700.4): the amount reads how many
    // creatures died under a player's control this turn. The canned generator
    // opens a fresh turn with no deaths, so it cannot size a declared outcome;
    // skip-with-reason — the value member's own interpreter test is the
    // behavioural guarantor (new-construct regime).
    // sacrificedThisTurn (CR 701.21a): the canned turn holds no sacrifice.
    if ("sacrificedThisTurn" in value) {
        skipBecause(
            req,
            "runtime-amount",
            `amount reads the permanents a player sacrificed this turn — the canned generator sacrifices nothing before resolving`
        );
        return;
    }
    if ("creaturesDiedUnderControlThisTurn" in value) {
        skipBecause(
            req,
            "runtime-amount",
            `amount reads creatures that died under a player's control this turn — the canned generator kills nothing before resolving`
        );
        return;
    }
    // creaturesExiledUnderControlThisTurn (CR 406.2): same shape, nothing is
    // exiled by the canned turn.
    if ("creaturesExiledUnderControlThisTurn" in value) {
        skipBecause(
            req,
            "runtime-amount",
            `amount reads creatures exiled under a player's control this turn — the canned generator exiles nothing before resolving`
        );
        return;
    }
    // opponentsAttackedThisCombat (CR 702.121a): the amount reads the combat's declaration.
    // The canned generator declares no attackers, so it cannot size a declared
    // outcome; skip-with-reason — the value member's own test is the behavioural
    // guarantor (new-construct regime).
    if ("opponentsAttackedThisCombat" in value) {
        skipBecause(
            req,
            "runtime-amount",
            `amount reads the opponents attacked this combat — the canned generator declares no attackers`
        );
        return;
    }
    // speed (CR 702.179f): the amount reads a player's speed. The caster's is
    // seeded (`SMOKE_CONTROLLER_SPEED`) and predicted; any other player's
    // would need a seat this read cannot name before an announcement —
    // skip-with-reason, the value member's own test is the guarantor.
    if ("speed" in value) {
        if (value.speed.of === "controller") {
            req.readsControllerSpeed = true;
            return;
        }
        skipBecause(
            req,
            "runtime-amount",
            `amount reads the speed of a player other than the controller — the canned generator seeds the caster's only`
        );
        return;
    }
    // greatestPower (CR 208.1): the amount reads the live power of the
    // controller's biggest matching creature, which the canned board does not
    // size for the declared outcome — skip-with-reason, the value member's own
    // interpreter test is the behavioural guarantor (new-construct regime).
    if ("greatestPower" in value) {
        skipBecause(
            req,
            "runtime-amount",
            `amount reads the greatest power among a player's creatures — the canned generator stages no creature to size it`
        );
        return;
    }
    // greatestManaValue (CR 202.3): the amount reads the largest mana value in
    // a player's graveyard, which the canned board does not stock to size the
    // declared outcome — skip-with-reason, the value member's own interpreter
    // test is the behavioural guarantor (new-construct regime).
    if ("greatestManaValue" in value) {
        skipBecause(
            req,
            "runtime-amount",
            `amount reads the greatest mana value among the cards in a player's graveyard — the canned generator stocks no graveyard to size it`
        );
        return;
    }
    // totalPower (CR 208.1): the same set, summed — same reason.
    if ("totalPower" in value) {
        skipBecause(
            req,
            "runtime-amount",
            `amount reads the total power of a player's creatures — the canned generator stages no creature to size it`
        );
        return;
    }
    // lifeTotal (CR 119.3): as an AMOUNT it is read when its Op runs, after
    // whatever life an earlier Op of the script gained or lost, which the
    // predictor does not replay — skip-with-reason. As an `if` operand the
    // branch planner reads it off the board instead (`branchOperand`).
    if ("lifeTotal" in value) {
        skipBecause(
            req,
            "runtime-amount",
            `amount reads a player's life total — the canned generator does not predict a life total an earlier Op may change`
        );
        return;
    }
    // unspentMana (CR 701.10f): the amount reads the player's mana pool, which
    // the canned generator leaves empty: nothing to size — skip-with-reason.
    if ("unspentMana" in value) {
        skipBecause(
            req,
            "runtime-amount",
            `amount reads a player's unspent mana — the canned generator floats none to size it`
        );
        return;
    }
    // playerCounters (CR 122.1, issue #1969): the amount reads how many
    // counters of one kind a PLAYER has. The canned generator builds a fresh
    // board and never seeds poison / energy / experience on either player, so
    // the value is always 0 there and no declared outcome can be sized off it;
    // skip-with-reason — the value member's own interpreter test is the
    // behavioural guarantor (new-construct regime).
    if ("playerCounters" in value) {
        skipBecause(
            req,
            "runtime-amount",
            `amount reads a player's counters of one kind — the canned generator does not seed player counters`
        );
        return;
    }
    // difference (issue #2006): `from` minus `minus`. The filler seeds ONE
    // count set at COUNT_SET_SIZE and the predictor reads that fixed size back,
    // so a TWO-operand amount has no faithful prediction here — and a hand
    // operand (the shape this member exists for) is a zone the generator does
    // not own at all (see the `hand` skip below). Skip-with-reason — the
    // member's own interpreter test is the behavioural guarantor (per
    // DSL-first authoring, new-construct regime).
    if ("difference" in value) {
        skipBecause(
            req,
            "runtime-amount",
            `amount is a difference of two values — the canned predictor sizes exactly one count set, not an arithmetic combination`
        );
        return;
    }
    // plus (issue #12359): `value` plus `add`, both TERMINALS. A literal plus
    // ONE count set is modelled: the count operand is analysed as the amount
    // itself (the filler seeds its set) and `predictAmount` adds the literal
    // to its size. Two counts would need two independently sized sets, which
    // the one-set COUNT_SET_SIZE contract does not cover — skip-with-reason;
    // the member's own interpreter test is the behavioural guarantor.
    if ("plus" in value) {
        const { value: left, add: right } = value.plus;
        const counts = [left, right].filter((v) => typeof v !== "number");
        if (counts.length > 1) {
            skipBecause(
                req,
                "runtime-amount",
                `amount is a sum of two counts — the canned predictor sizes exactly one count set`
            );
            return;
        }
        counts.forEach((operand) => analyseValue(operand, req, eachIsPlayer));
        return;
    }
    // scaled (issue #2366): a fixed multiplier times a terminal — X, a
    // literal, or a count. The predictor sizes only a bare amount — a bare
    // announced X or one unscaled count set — so neither operand's
    // multiplied total is a fresh magnitude `predictAmount`'s fixed
    // COUNT_SET_SIZE contract doesn't cover either. Skip-with-reason —
    // the member's own interpreter test is the behavioural guarantor
    // (new-grammar-member regime, matching `difference`'s own skip above).
    if ("scaled" in value) {
        const operand = value.scaled.value;
        // The size of a set the script itself fixed, times a literal: the
        // canned run never exiles the cards, but nothing about the amount
        // depends on the card beyond that Op.
        if (
            typeof operand === "object" &&
            "setSize" in operand &&
            req.exiledTopBindings.has(operand.setSize.of.ref)
        ) {
            skipBecause(
                req,
                "op-own-tests",
                "amount scales the number of cards an exileTopOfLibrary of the script exiled — covered by the Ops' interpreter tests"
            );
            return;
        }
        skipBecause(
            req,
            "runtime-amount",
            `amount is a scaled (multiplied) terminal — the canned predictor sizes exactly one unscaled count set`
        );
        return;
    }
    // divide (issue #2385): a terminal divided by a fixed divisor. Same
    // unmodelable-magnitude reason as `scaled` — the quotient is a fresh
    // number `predictAmount`'s fixed COUNT_SET_SIZE contract doesn't cover.
    // Skip-with-reason — the member's own interpreter test is the
    // behavioural guarantor (new-grammar-member regime).
    if ("divide" in value) {
        // CR 107.1a — a quotient of the seeded cost-sacrifice snapshot is a
        // number the scenario knows, so `predictAmount` divides it itself.
        const operand = value.divide.value;
        if (
            typeof operand === "object" &&
            "sacrificed" in operand &&
            !operand.sacrificed.of &&
            req.host.paysSacrificeCost === true
        ) {
            analyseValue(operand, req, eachIsPlayer);
            return;
        }
        skipBecause(
            req,
            "runtime-amount",
            `amount is a divided terminal — the canned predictor sizes exactly one undivided count set`
        );
        return;
    }
    // sacrificed (issue #2375): a characteristic of the permanent sacrificed
    // to PAY this spell/ability's additional cost, read as last known
    // information off the stack item's `additionalSacrificeSnapshot`
    // (CR 601.2f / 608.2h). The canned generator pushes the stack item
    // directly and never walks the cost-payment path, so no snapshot is ever
    // attached and the value would resolve `undefined` — a silently wrong
    // prediction rather than an honest one. Skip-with-reason, exactly as the
    // other post-`X` grammar members above; the member's own interpreter test
    // is the behavioural guarantor (new-grammar-member regime).
    if ("sacrificed" in value) {
        // CR 601.2f / 608.2h — a host that pays a sacrifice as a cost gets the
        // snapshot seeded onto its stack item, so the cost form is modelled.
        if (!value.sacrificed.of && req.host.paysSacrificeCost === true) {
            req.readsCostSacrifice = true;
            return;
        }
        skipBecause(
            req,
            "runtime-amount",
            value.sacrificed.of
                ? `amount reads the ${value.sacrificed.read} of a permanent a PRECEDING sacrifice Op snapshotted — the canned generator never runs that Op, so the binding is never captured`
                : `amount reads the cost-sacrificed permanent's ${value.sacrificed.read} — the host pays no sacrifice cost, so no snapshot exists to read`
        );
        return;
    }
    // sum (CR 122 / 404, issue #3243): the total of one characteristic across a
    // SET of cards a PRECEDING Op bound (a `mill` `bindAll`, a `choice` `bind`).
    // The canned generator pushes one stack item and predicts one amount — it
    // never runs the preceding Op, so the binding is never captured and the
    // value would resolve to its empty-set 0, sizing a declared outcome at
    // nothing. Skip-with-reason, exactly as the other post-`X` grammar members
    // above; the member's own interpreter test is the behavioural guarantor
    // (new-grammar-member regime).
    if ("sum" in value) {
        skipBecause(
            req,
            "runtime-amount",
            `amount sums the ${value.sum.read} of a bound card set — the canned generator never runs the Op that binds it`
        );
        return;
    }
    // setSize (CR 107.3 / 118.12, issue #3244): the SIZE of a set a preceding
    // Op bound — `sum`'s reason exactly: the canned generator never runs the
    // binding Op, so the value would resolve to its empty-set 0.
    if ("setSize" in value) {
        skipBecause(
            req,
            "runtime-amount",
            "amount counts a bound set — the canned generator never runs the Op that binds it"
        );
        return;
    }
    // boundCount (CR 701.23h): the captures of an earlier forEach body's
    // binding — the same reason again, one construct further away.
    if ("boundCount" in value) {
        skipBecause(
            req,
            "runtime-amount",
            "amount counts an earlier forEach's per-iteration captures — the canned generator never runs that sweep"
        );
        return;
    }
    // The same set read twice (a pump's power AND toughness, "for each …") is
    // ONE set the filler banks once; a second bank would double the count.
    const key = JSON.stringify(value.count);
    if (!req.countSets.some((spec) => JSON.stringify(spec) === key))
        req.countSets.push(value.count);
    // A count set's own controller may itself be a ref — unmodelable, save the
    // iterated player of a players sweep, whose zone is seeded on each side,
    // and the player the seeded firing event names, whose zone is banked.
    const c = value.count.controller;
    const eventController =
        typeof c === "object" && c !== null && "ref" in c
            ? eventPlayerFor(req, c.ref)
            : undefined;
    if (eventController !== undefined) recordEventPlayer(req, eventController);
    else if (
        typeof c === "object" &&
        c !== null &&
        "ref" in c &&
        !(eachIsPlayer && isEachPlayerCount(value))
    ) {
        skipBecause(
            req,
            "runtime-amount",
            `count set controller is a ref "${c.ref}"`
        );
    }
    // A targeted player's zone: the slot is announced as the opponent, the
    // player whose zone the count filler banks.
    if (typeof c === "object" && c !== null && "target" in c)
        recordSlot(req, c.target, "player");
    // issue #985 — the filler seeds ONE player's zone with cards matched by
    // type/subtype only. An `acrossAllPlayers` scope over a per-player zone
    // (every graveyard, every hand) or a `name` filter (an exact printed name
    // the filler doesn't synthesize) can't be faithfully sized here;
    // skip-with-reason so a hand-written test is the behavioural guarantor
    // (per DSL-first authoring, new-construct regime). The battlefield is one
    // zone between the players (CR 403.1): the bank on one seat is the whole
    // set, provided nothing else seeded matches (`crossPlayerCountCollision`).
    if (value.count.acrossAllPlayers && value.count.zone !== "battlefield") {
        skipBecause(
            req,
            "runtime-amount",
            `count set spans all players' zones — not faithfully sizable in a canned scenario`
        );
    }
    // issue #783 — the MIN-across-players sibling of `acrossAllPlayers`, and
    // the same reason: the filler seeds ONE player's zone, so the other
    // player's (unseeded, therefore 0) count would be the minimum and the
    // predicted amount would be wrong rather than skipped. Skip-with-reason —
    // the construct's hand-written interpreter test is the guarantor.
    if (value.count.smallestAcrossPlayers) {
        skipBecause(
            req,
            "runtime-amount",
            `count set takes the SMALLEST count across all players' zones — not faithfully sizable in a canned scenario`
        );
    }
    // issue #783 — a LIBRARY count set. The library is also the zone the
    // generator seeds for DRAWING players at a fixed depth, so its size is not
    // a free variable the count filler owns; predicting COUNT_SET_SIZE there
    // would be a silently wrong assertion (the generator's contract is an
    // explicit skip with a reason, never a silent pass).
    if (value.count.zone === "library") {
        skipBecause(
            req,
            "runtime-amount",
            `count set counts a LIBRARY — the canned generator's library depth is owned by the draw filler, not the count filler`
        );
    }
    // CR 402.3 — a HAND count set: the hand's size is public, and the count
    // filler banks COUNT_SET_SIZE cards there. Sizable only when nothing else
    // in the script seeds or changes that hand; `settleHandCounts` decides
    // once every Op is read.
    if (value.count.zone === "hand") {
        req.handCounts.push({
            owner:
                value.count.controller === "controller"
                    ? CASTER_ID
                    : OPPONENT_ID,
            skipAt: req.skips.length,
            op: req.currentOp,
        });
    }
    if (value.count.filter?.name !== undefined) {
        skipBecause(
            req,
            "runtime-amount",
            `count set filters by card name "${value.count.filter.name}" — filler doesn't synthesize an exact name`
        );
    }
    // CR 105.2 — a colour read as the effect resolves has no printed value
    // to colour the filler with.
    if (
        value.count.filter?.color !== undefined &&
        literalFilterColors(value.count.filter.color) === undefined
    ) {
        skipBecause(
            req,
            "runtime-amount",
            `count set filters by a colour read on resolution — the filler is seeded with a printed colour`
        );
    }
    // The bank sizes a plain cardinality: a spec that counts something else
    // (`countTypes`, distinct card types — CR 205.2a) or a narrowed set
    // (`picks`, a preceding Op's binding) would not read COUNT_SET_SIZE.
    const unsized = Object.keys(value.count).filter(
        (key) => !COUNT_SPEC_SIZED_KEYS.has(key)
    );
    if (unsized.length > 0)
        skipBecause(
            req,
            "runtime-amount",
            `count set reads ${unsized.join(", ")} — the filler banks a plain card count`
        );
    // A filter on something the filler neither is hydrated with nor is seeded
    // with (a supertype, a mana value) would count a seeded card the engine
    // does not, and mispredict instead of skipping. An allowlist, so a new
    // filter field is unmodelled until the filler learns it. `name` raised its
    // own reason above.
    const filter = value.count.filter;
    if (filter !== undefined) {
        const unmodelled = Object.keys(filter).filter(
            (key) => !COUNT_FILTER_SEEDED_KEYS.has(key)
        );
        if (unmodelled.length > 0)
            skipBecause(
                req,
                "runtime-amount",
                `count set filters by ${unmodelled.join(", ")} — the filler models only a card type and subtype`
            );
    }
}

/** The count-set filter fields `countFillerId` seeds a matching card for, or
 *  that raise their own skip in `analyseValue`. A `color` clause colours the
 *  filler through its mana cost (CR 202.2), beside one decoy of another colour. A filler is a nontoken card
 *  with no supertype, so `isToken: false` and `excludeSupertype` match it too
 *  (the latter beside a `countDecoyId` it must not count); `excludeSource` drops only the source,
 *  which no banked filler is (a seeded source is `sourceContributesTo`'s).
 *  A state clause (`isAttacking`, `tapped`, `isToken`, `hasAbility`) is seeded
 *  on the bank itself, beside one decoy in the other state
 *  (`countBankFlags`). A power
 *  bound sizes the filler (`countFillerPower`) in a script that changes no
 *  power (`changesPower`). */
const COUNT_FILTER_SEEDED_KEYS: ReadonlySet<string> = new Set([
    "type",
    "subtype",
    "excludeSource",
    "isAttacking",
    "tapped",
    "isToken",
    "hasAbility",
    "name",
    "excludeSupertype",
    "color",
    "powerAtLeast",
    "powerAtMost",
]);

/** The Ops that leave every creature's power, and which creatures a seat
 *  controls, as they were (CR 613.4, CR 208.1). An allowlist: an Op it does not
 *  name may move a creature across a power bound the script counts by. */
const POWER_NEUTRAL_OPS: ReadonlySet<EffectOp["op"]> = new Set([
    "dealDamage",
    "gainLife",
    "loseLife",
    "draw",
    "addMana",
    "exileTopOfLibrary",
    "grantCastFromExile",
    "delayedTrigger",
]);

/** Whether some count set bounded by power is read by a script with an Op that
 *  could change what it counts: its size is then no longer the seeded one. */
function powerCountDisturbed(
    countSets: readonly (EffectCountSpec | undefined)[],
    effects: readonly EffectOp[]
): boolean {
    return (
        countSets.some(
            (spec) =>
                spec?.filter !== undefined &&
                outsidePowerBounds(spec.filter) !== undefined
        ) &&
        effects
            .concat(nestedOps(effects))
            .some((op) => !POWER_NEUTRAL_OPS.has(op.op))
    );
}

/** The `EffectCountSpec` fields under which the count is a plain cardinality
 *  the filler bank sizes (or that raise their own skip in `analyseValue`). An
 *  allowlist, so a new spec field is unmodelled until the bank learns it. */
const COUNT_SPEC_SIZED_KEYS: ReadonlySet<string> = new Set([
    "zone",
    "controller",
    "acrossAllPlayers",
    "smallestAcrossPlayers",
    "filter",
    "times",
]);

function analysePlayer(
    ref: EffectPlayerRef,
    slotUse: Requirements,
    forDraw: boolean
): void {
    // `{ ref: "$each" }` — only reachable inside a forEach body the sweep
    // planner did not seed; the player twin of the object `$each` skip.
    if (isEachRef(ref)) {
        skipBecause(
            slotUse,
            "source-or-each-subject",
            `player ref "$each" — recipient depends on a forEach iteration`
        );
        return;
    }
    const resolved = resolveScenarioPlayer(ref, slotUse);
    if (resolved === "ref") {
        skipBecause(
            slotUse,
            "runtime-amount",
            `player parameter is a ref — recipient depends on a runtime snapshot`
        );
        return;
    }
    const eventRef = eventPlayerRefOf(ref);
    if (eventRef !== undefined)
        recordEventPlayer(slotUse, eventPlayerFor(slotUse, eventRef)!);
    if (resolved === "target") {
        // A targeted player slot — record it as a player slot.
        const slot = (ref as { target: number }).target;
        recordSlot(slotUse, slot, "player");
        if (forDraw) slotUse.drawingPlayers.add(OPPONENT_ID);
        return;
    }
    if (forDraw) slotUse.drawingPlayers.add(resolved);
}

function recordSlot(req: Requirements, slot: number, kind: SlotKind): void {
    req.slotReads.set(slot, (req.slotReads.get(slot) ?? 0) + 1);
    const existing = req.targetSlots.get(slot);
    if (existing && existing !== kind) {
        skipBecause(
            req,
            "target-slot-shape",
            `target slot ${slot} is read as both ${existing} and ${kind}`
        );
        return;
    }
    req.targetSlots.set(slot, kind);
}

function isSourceRef(
    selector: EffectObjectSelector | EffectDepartedObjectSelector
): boolean {
    return "ref" in selector && selector.ref === "$source";
}

function isHostRef(selector: EffectObjectSelector): boolean {
    return "ref" in selector && selector.ref === "$host";
}

/** CR 303.4 — whether `selector` is the creature the script's own Aura
 *  enchants, tapped by the script or given counters by it: the scenario
 *  attaches the seeded source to a filler creature. An Equipment's host stays unmodelled. */
function hostSubjectModelled(
    req: Requirements,
    selector: EffectObjectSelector
): boolean {
    return (
        isHostRef(selector) &&
        seedableSource(req)?.subtypes?.includes("Aura") === true &&
        (req.currentOp?.op === "tapUntap" ||
            (req.currentOp?.op === "counters" &&
                req.currentOp.action === "add"))
    );
}

/** The source spec of the script's host, when it has one that the canned
 *  scenario can seed: an ability site whose source is still on the battlefield
 *  at resolution. Undefined at a spell site and for a source that has left
 *  (issue #3879). */
function seedableSource(req: Requirements): SmokeSourceSpec | undefined {
    if (req.host.site !== "ability") return undefined;
    return req.host.source.onBattlefieldAtResolution
        ? req.host.source
        : undefined;
}

/** Where the canned run seeds the host's own source: on the battlefield, or
 *  in its owner's graveyard or hand (`SmokeSourceSpec.resolvesFrom`).
 *  Undefined where `$source` names nothing the run can seed. */
function seededSourceZone(
    req: Requirements
): "battlefield" | SmokeSourceZone | undefined {
    if (req.host.site !== "ability") return undefined;
    return seedableSource(req) === undefined
        ? req.host.source.resolvesFrom
        : "battlefield";
}

/** CR 107.3m — `$source.chosenXOnCast` reads the X the source permanent was
 *  cast with, a snapshot on the permanent itself (CR 400.7d). Where the run
 *  seeds that permanent it stamps `SMOKE_CHOSEN_X` on it, so it knows the
 *  number; records that read and returns true. A source the run does not seed
 *  on the battlefield (a spell, a departed source) returns false. */
function readsSourceChosenX(req: Requirements, ref: string): boolean {
    if (
        ref !== SOURCE_CHOSEN_X_ON_CAST_REF ||
        seedableSource(req) === undefined
    )
        return false;
    req.sourceSubject = true;
    req.readsSourceChosenX = true;
    return true;
}

/** The source spec of a host whose source's own departure fired it
 *  (`SmokeSourceSpec.departedTo`); undefined for any other host. */
function departedSource(req: Requirements): SmokeSourceSpec | undefined {
    if (req.host.site !== "ability") return undefined;
    return req.host.source.departedTo === undefined
        ? undefined
        : req.host.source;
}

/** An `$event.<field>` subject the scenario seeds: the ref it answers and the
 *  firing event built to name the seeded permanent. */
interface EventSubject {
    readonly ref: string;
    readonly event: GameEvent;
    /** The field is read against the resolving ability's source
     *  (`SOURCE_RELATIVE_EVENT_FIELDS`): the source must be seeded. */
    readonly readsSource?: boolean;
}

/** The `$event` object fields whose `EVENT_FIELD_REGISTRY` row resolves
 *  against the resolving ability's own source (CR 509.3b / 509.3d — the pair
 *  complement): the event names the subject only when the stack item is
 *  pushed under `SOURCE_PERMANENT_ID`, so the source is seeded with it. */
const SOURCE_RELATIVE_EVENT_FIELDS: ReadonlySet<string> = new Set([
    "otherCombatant",
]);

/**
 * The firing events the canned scenario can build, per event type and
 * `$event` OBJECT field: each names `subjectId` — the seeded filler creature —
 * as the object that field reads (ADR 0049). A row is admitted only where the
 * event can name a creature the caster controls, because that is what the
 * filler is; `eventSubjectFor` round-trips every build through the field's own
 * `EVENT_FIELD_REGISTRY` row, so a row that names nothing is a skip. The
 * host's Trigger Head is NOT read: a head whose scope or filter the filler
 * fails (an opponent's creature, a token, a land) still runs against it.
 */
const EVENT_SUBJECT_BUILDERS: Partial<
    Record<
        GameEventType,
        Readonly<Record<string, (subjectId: string) => GameEvent>>
    >
> = {
    // CR 603.2 — "whenever another creature enters" fires once per entering
    // permanent, the event naming it.
    PERMANENT_ENTERED: {
        instanceId: (subjectId) => ({
            type: "PERMANENT_ENTERED",
            instanceId: subjectId,
            controllerId: CASTER_ID,
            cardId: FILLER_CARD_ID,
            types: FILLER_CARD_DEFINITION.types.slice(),
        }),
    },
    // CR 508.3a — "whenever a creature attacks" fires once per declared
    // attacker, each firing a single-attacker declaration naming its own.
    ATTACKERS_DECLARED: {
        combatant: (subjectId) => ({
            type: "ATTACKERS_DECLARED",
            attackingPlayerId: CASTER_ID,
            attackerIds: [subjectId],
        }),
        // CR 506.5 — "whenever a creature attacks alone" fires on a
        // declaration of exactly one attacker, the creature it names.
        soleAttacker: (subjectId) => ({
            type: "ATTACKERS_DECLARED",
            attackingPlayerId: CASTER_ID,
            attackerIds: [subjectId],
        }),
    },
    // CR 701.26a — "whenever a creature or land becomes tapped" fires once per
    // permanent tapped, the event naming it.
    PERMANENT_TAPPED: {
        permanentId: (subjectId) => ({
            type: "PERMANENT_TAPPED",
            permanentId: subjectId,
            controllerId: CASTER_ID,
            permanentTypes: FILLER_CARD_DEFINITION.types.slice(),
            permanentSubtypes: [],
            forMana: false,
        }),
    },
    // CR 509.3a — "whenever a creature blocks" fires for the creature declared
    // as a blocker, one event per blocker.
    BLOCKER_DECLARED: {
        combatant: (subjectId) => ({
            type: "BLOCKER_DECLARED",
            blockerId: subjectId,
            blockerControllerId: CASTER_ID,
            blockerTypes: FILLER_CARD_DEFINITION.types,
            blockerSubtypes: FILLER_CARD_DEFINITION.subtypes ?? [],
        }),
    },
    // CR 509.3c — "whenever a creature becomes blocked" fires for the blocked
    // attacker, one event per attacker.
    ATTACKER_BLOCKED: {
        combatant: (subjectId) => ({
            type: "ATTACKER_BLOCKED",
            attackerId: subjectId,
            attackerControllerId: CASTER_ID,
            attackerTypes: FILLER_CARD_DEFINITION.types,
            attackerSubtypes: FILLER_CARD_DEFINITION.subtypes ?? [],
        }),
    },
    // CR 509.3b + CR 509.3d — "whenever this creature blocks or becomes
    // blocked by a creature" fires once per blocking pair. "That creature" is
    // the pair's other member, read against the resolving ability's source:
    // the pair names the seeded source as the attacker and the subject as
    // its blocker (`SOURCE_RELATIVE_EVENT_FIELDS`).
    BLOCKERS_CONFIRMED: {
        otherCombatant: (subjectId) => ({
            type: "BLOCKERS_CONFIRMED",
            attackerId: SOURCE_PERMANENT_ID,
            attackerControllerId: CASTER_ID,
            attackerTypes: ["Creature"],
            attackerSubtypes: [],
            blockerId: subjectId,
            blockerControllerId: CASTER_ID,
            blockerTypes: FILLER_CARD_DEFINITION.types,
            blockerSubtypes: FILLER_CARD_DEFINITION.subtypes ?? [],
        }),
    },
    // CR 509.1h — "whenever a creature you control attacks and isn't
    // blocked" fires for the unblocked attacker, one event per attacker.
    ATTACKER_UNBLOCKED: {
        combatant: (subjectId) => ({
            type: "ATTACKER_UNBLOCKED",
            attackerId: subjectId,
            attackerControllerId: CASTER_ID,
            attackerTypes: FILLER_CARD_DEFINITION.types,
            attackerSubtypes: FILLER_CARD_DEFINITION.subtypes ?? [],
        }),
    },
    // CR 510.2 — "whenever a creature you control deals combat damage to a
    // player" names the creature that dealt it.
    DAMAGE_DEALT: {
        damageSource: (subjectId) => ({
            type: "DAMAGE_DEALT",
            sourceInstanceId: subjectId,
            sourceControllerId: CASTER_ID,
            target: { type: "player", id: OPPONENT_ID },
            amount: SMOKE_EVENT_AMOUNT,
            isCombat: true,
        }),
    },
    // CR 701.3a — "whenever this Equipment becomes attached to a creature"
    // names the creature the source became attached to.
    PERMANENT_ATTACHED: {
        hostPermanent: (subjectId) => ({
            type: "PERMANENT_ATTACHED",
            attachmentId: SOURCE_PERMANENT_ID,
            controllerId: CASTER_ID,
            host: { type: "permanent", id: subjectId },
            hostTypes: FILLER_CARD_DEFINITION.types,
        }),
    },
};

/** The event subject the scenario seeds for `selector`, when it is an
 *  `$event.<field>` ref at a triggered host one of whose event types has a
 *  builder for that field; undefined otherwise — an activated or spell host,
 *  an uncensused field, a non-object family. */
function eventSubjectFor(
    req: Requirements,
    selector: EffectObjectSelector
): EventSubject | undefined {
    if (!("ref" in selector) || !selector.ref.startsWith("$event.")) return;
    if (req.host.site !== "ability") return;
    const field = selector.ref.slice("$event.".length);
    const typeList = req.host.triggerEvents ?? [];
    for (let i = 0; i < typeList.length; i++) {
        const type = typeList[i];
        const build = EVENT_SUBJECT_BUILDERS[type]?.[field];
        const row = getEventFieldRow(type, field);
        if (build === undefined || row?.family !== "object") continue;
        const event = build(EVENT_SUBJECT_PERMANENT_ID);
        // A source-relative field names the subject only against the seeded
        // source: no seedable source, no subject.
        const readsSource = SOURCE_RELATIVE_EVENT_FIELDS.has(field);
        if (readsSource && seedableSource(req) === undefined) continue;
        const named = row.resolve(
            event,
            readsSource ? SOURCE_PERMANENT_ID : undefined
        );
        if (named !== EVENT_SUBJECT_PERMANENT_ID) continue;
        return { ref: selector.ref, event, readsSource };
    }
    return undefined;
}

/** The two objects a seeded `DAMAGE_DEALT` names: ids on no board. The
 *  host's head says which side of the damage its own source was on ("deals
 *  damage" / "is dealt damage") and the generator does not read the head, so
 *  the event names neither side rather than assert the wrong one. Nothing
 *  reads them. */
const EVENT_DAMAGE_SOURCE_ID = "gen-damage-source";
const EVENT_DAMAGE_RECIPIENT_ID = "gen-damage-recipient";

/** The permanent a seeded COUNTER_ADDED event names (on no board). */
const EVENT_COUNTERED_PERMANENT_ID = "gen-countered-permanent";

/** The event types whose player builder is verified to seed the smoke amount
 *  in its number fields too, so ONE event answers a player read and an amount
 *  read. Opt-in: a damage event's player builder is deliberately not here. */
const EVENT_TYPES_ANSWERING_PLAYER_AND_AMOUNT: ReadonlySet<string> = new Set([
    "CREATURE_DIED",
    "SPELL_CAST",
]);

/** A `CREATURE_DIED` the scenario seeds: a creature on no board, controlled by
 *  `controllerId`, whose last-known power and toughness are as given. */
function creatureDiedEvent(
    controllerId: string,
    power: number,
    toughness: number
): GameEvent {
    return {
        type: "CREATURE_DIED",
        creatureInstanceId: EVENT_DAMAGE_RECIPIENT_ID,
        creatureControllerId: controllerId,
        creatureOwnerId: controllerId,
        creatureTypes: ["Creature"],
        creaturePower: power,
        creatureToughness: toughness,
        damagedBySources: [],
    } as GameEvent;
}

/**
 * The firing events the canned scenario can build to carry a NUMBER
 * `$event.<field>` (ADR 0049), per event type and field: each puts `amount`
 * in that field. Only the magnitude is read — a script reading one of the
 * event's OBJECT or PLAYER fields goes through `eventSubjectFor` or a
 * player-ref skip, neither of which has a row for these types — so the other
 * fields only keep the event well-formed, naming objects on no board.
 */
const EVENT_AMOUNT_BUILDERS: Partial<
    Record<
        GameEventType,
        Readonly<Record<string, (amount: number) => GameEvent>>
    >
> = {
    // CR 120.3 — damage dealt to a permanent; "that much" is its amount.
    DAMAGE_DEALT: {
        amount: (amount) => ({
            type: "DAMAGE_DEALT",
            sourceInstanceId: EVENT_DAMAGE_SOURCE_ID,
            sourceControllerId: OPPONENT_ID,
            target: { type: "permanent", id: EVENT_DAMAGE_RECIPIENT_ID },
            amount,
            isCombat: false,
        }),
    },
    // CR 202.3e — "that spell's mana value": the number snapshotted on the cast
    // event. The spell is an id on no stack, as `EVENT_SPELL_ID` names it.
    SPELL_CAST: {
        spellManaValue: (amount) => ({
            type: "SPELL_CAST",
            casterId: CASTER_ID,
            spellInstanceId: EVENT_SPELL_ID,
            spellCardId: EVENT_SPELL_ID,
            spellTypes: ["Sorcery"],
            spellSubtypes: [],
            spellColors: [],
            spellManaValue: amount,
        }),
    },
    // CR 603.10a — "that creature's toughness / power": the last-known value
    // the death event recorded.
    CREATURE_DIED: {
        power: (amount) => creatureDiedEvent(CASTER_ID, amount, amount),
        toughness: (amount) =>
            creatureDiedEvent(CASTER_ID, SMOKE_EVENT_AMOUNT, amount),
    },
    // CR 119.3 — "whenever you gain life, … that much": the life the event
    // gained, gained by the source's controller.
    LIFE_GAINED: {
        amount: (amount) => ({
            type: "LIFE_GAINED",
            playerId: CASTER_ID,
            amount,
        }),
    },
    // CR 122.6 — "whenever you put one or more counters on a creature you
    // control, … that much": the count the counter event added, put by the
    // source's controller on a creature it controls (an id on no board).
    COUNTER_ADDED: {
        added: (amount) => ({
            type: "COUNTER_ADDED",
            instanceId: EVENT_COUNTERED_PERMANENT_ID,
            controllerId: CASTER_ID,
            placedBy: CASTER_ID,
            counterType: "+1/+1",
            added: amount,
            total: amount,
            types: ["Creature"],
            subtypes: [],
        }),
    },
};

/**
 * CR 208.1 — NUMBER `$event` fields that are the live power of the object an
 * OBJECT field of the same event names ("have it deal damage equal to its
 * power"): the field, keyed by event type, and the object field it reads.
 * One seeded event answers both reads, since the seeded subject is the filler
 * and the amount is the filler's printed power.
 */
const EVENT_SUBJECT_POWER_FIELDS: Partial<
    Record<GameEventType, Readonly<Record<string, string>>>
> = {
    ATTACKER_UNBLOCKED: { combatantPower: "combatant" },
};

/** The object `$event` ref whose live power `ref` reads, when the host is a
 *  trigger on an event with such a pair; undefined otherwise. */
function eventSubjectPowerOf(
    req: Requirements,
    ref: string
): string | undefined {
    if (!ref.startsWith("$event.")) return;
    if (req.host.site !== "ability") return;
    const field = ref.slice("$event.".length);
    const typeList = req.host.triggerEvents ?? [];
    for (let i = 0; i < typeList.length; i++) {
        const subject = EVENT_SUBJECT_POWER_FIELDS[typeList[i]]?.[field];
        if (subject !== undefined) return `$event.${subject}`;
    }
    return undefined;
}

/** The event amount the scenario seeds for `ref`, when it is a NUMBER
 *  `$event.<field>` at a triggered host one of whose event types has a builder
 *  for that field; undefined otherwise. The magnitude is fixed when the event
 *  happens, so a source that has left by resolution reads the same number.
 *  Every build round-trips through the field's own `EVENT_FIELD_REGISTRY` row,
 *  so a builder that put the number anywhere else is a skip. */
function eventAmountFor(
    req: Requirements,
    ref: string
): EventSubject | undefined {
    if (!ref.startsWith("$event.")) return;
    if (req.host.site !== "ability") return;
    const field = ref.slice("$event.".length);
    const typeList = req.host.triggerEvents ?? [];
    for (let i = 0; i < typeList.length; i++) {
        const type = typeList[i];
        const build = EVENT_AMOUNT_BUILDERS[type]?.[field];
        const row = getEventFieldRow(type, field);
        if (build === undefined || row?.family !== "number") continue;
        const event = build(SMOKE_EVENT_AMOUNT);
        if (row.resolve(event) !== String(SMOKE_EVENT_AMOUNT)) continue;
        return { ref, event };
    }
    return undefined;
}

/** Records an amount `eventAmountFor` accepted. One stack item carries one
 *  firing event, so a second `$event` number field is a skip here and an
 *  object `$event` subject alongside it one in `buildScenario`. */
function recordEventAmount(req: Requirements, eventAmount: EventSubject): void {
    if (
        req.eventAmount !== undefined &&
        req.eventAmount.ref !== eventAmount.ref
    ) {
        skipBecause(
            req,
            "runtime-amount",
            `amounts read two different $event fields (${req.eventAmount.ref}, ${eventAmount.ref}) — the canned scenario seeds one`
        );
        return;
    }
    req.eventAmount = eventAmount;
}

/** The player a seeded firing event names for a PLAYER `$event.<field>`: the
 *  seat that is NOT the resolving controller, so a ref the interpreter
 *  resolved to the controller instead mispredicts. */
const EVENT_PLAYER_ID = OPPONENT_ID;

/** The spell a seeded `SPELL_CAST` names: an id on no stack. Nothing reads it —
 *  a script reading `$event.spell` has no builder here. */
const EVENT_SPELL_ID = "gen-event-spell";
/** The tapped permanent a seeded PERMANENT_TAPPED event names (on no board). */
const EVENT_TAPPED_PERMANENT_ID = "gen-tapped-permanent";

/**
 * The firing events the canned scenario can build to name a PLAYER
 * `$event.<field>` (ADR 0049), per event type and field: each names `playerId`
 * there. Every other field only keeps the event well-formed, naming objects on
 * no board; `eventPlayerFor` round-trips every build through the field's own
 * `EVENT_FIELD_REGISTRY` row.
 */
const EVENT_PLAYER_BUILDERS: Partial<
    Record<
        GameEventType,
        Readonly<Record<string, (playerId: string) => GameEvent>>
    >
> = {
    // CR 601.2i — "whenever a player casts a spell, that player …": the
    // player who cast it.
    SPELL_CAST: {
        caster: (playerId) => ({
            type: "SPELL_CAST",
            casterId: playerId,
            spellInstanceId: EVENT_SPELL_ID,
            spellCardId: FILLER_CARD_ID,
            spellTypes: FILLER_CARD_DEFINITION.types,
            spellSubtypes: FILLER_CARD_DEFINITION.subtypes ?? [],
            spellColors: [],
            spellManaValue: SMOKE_EVENT_AMOUNT,
        }),
    },
    // CR 120.3 — "whenever ~ deals damage to a player, that player …": the
    // damaged player. Like `EVENT_AMOUNT_BUILDERS`' row, the source is an id
    // on no board.
    DAMAGE_DEALT: {
        damagedPlayer: (playerId) => ({
            type: "DAMAGE_DEALT",
            sourceInstanceId: EVENT_DAMAGE_SOURCE_ID,
            sourceControllerId: CASTER_ID,
            target: { type: "player", id: playerId },
            amount: SMOKE_EVENT_AMOUNT,
            isCombat: true,
        }),
    },
    // CR 106.12 + CR 605.4a — "that player" / "its controller" behind a
    // tapped-for-mana head: the tapped permanent's controller. The permanent
    // is an id on no board; it produced one {G}.
    PERMANENT_TAPPED: {
        controllerId: (playerId) => ({
            type: "PERMANENT_TAPPED",
            permanentId: EVENT_TAPPED_PERMANENT_ID,
            controllerId: playerId,
            permanentTypes: ["Land"],
            permanentSubtypes: ["Forest"],
            forMana: true,
            manaProduced: { G: 1 },
        }),
    },
    // CR 701.23a — "whenever an opponent searches their library, that player
    // …": the player who searched.
    LIBRARY_SEARCHED: {
        playerId: (playerId) => ({
            type: "LIBRARY_SEARCHED",
            playerId,
            libraryOwnerId: playerId,
        }),
    },
    // CR 121.1 — "whenever an opponent / a player draws a card, that player
    // …": the player who drew. One card, their first draw this turn.
    CARD_DRAWN: {
        playerId: (playerId) => ({
            type: "CARD_DRAWN",
            playerId,
            count: 1,
            drawIndexThisTurn: 0,
            isTurnBasedDrawStepDraw: false,
        }),
    },
    // CR 603.10a — "that creature's controller": the player who controlled
    // the creature as it died. Power and toughness carry the smoke amount, so
    // a script that also reads one of them runs on this same event.
    CREATURE_DIED: {
        controllerId: (playerId) =>
            creatureDiedEvent(playerId, SMOKE_EVENT_AMOUNT, SMOKE_EVENT_AMOUNT),
    },
    // CR 603.2b / 503.1a — "at the beginning of each player's upkeep, … that
    // player": the active player of the step that began. The step is read by
    // the trigger's own `matches`, never by its effects, so any step serves.
    PHASE_BEGIN: {
        activePlayerId: (playerId) => ({
            type: "PHASE_BEGIN",
            phase: "UPKEEP",
            activePlayerId: playerId,
        }),
    },
};

/** The `$event.<field>` ref a player selector reads, through any number of
 *  `opponentOf` wrappers; undefined for any other selector. */
function eventPlayerRefOf(ref: EffectPlayerRef): string | undefined {
    if (typeof ref !== "object") return undefined;
    if ("opponentOf" in ref) return eventPlayerRefOf(ref.opponentOf);
    if ("ref" in ref && ref.ref.startsWith("$event.")) return ref.ref;
    return undefined;
}

/** The firing event the scenario seeds for the PLAYER `$event.<field>` `ref`,
 *  naming `EVENT_PLAYER_ID`, when it is read at a triggered host one of whose
 *  event types has a builder for that field; undefined otherwise. */
function eventPlayerFor(
    req: Requirements,
    ref: string
): EventSubject | undefined {
    if (!ref.startsWith("$event.")) return;
    if (req.host.site !== "ability") return;
    const field = ref.slice("$event.".length);
    const typeList = req.host.triggerEvents ?? [];
    for (let i = 0; i < typeList.length; i++) {
        const type = typeList[i];
        const build = EVENT_PLAYER_BUILDERS[type]?.[field];
        const row = getEventFieldRow(type, field);
        if (build === undefined || row?.family !== "player") continue;
        const event = build(EVENT_PLAYER_ID);
        if (row.resolve(event) !== EVENT_PLAYER_ID) continue;
        return { ref, event };
    }
    return undefined;
}

/** Records a player `eventPlayerFor` accepted. One stack item carries one
 *  firing event: a second `$event` player field is a skip here, an object
 *  subject or an amount beside it one in `buildScenario`. */
function recordEventPlayer(req: Requirements, eventPlayer: EventSubject): void {
    if (
        req.eventPlayer !== undefined &&
        req.eventPlayer.ref !== eventPlayer.ref
    ) {
        skipBecause(
            req,
            "runtime-amount",
            `players read two different $event fields (${req.eventPlayer.ref}, ${eventPlayer.ref}) — the canned scenario seeds one`
        );
        return;
    }
    req.eventPlayer = eventPlayer;
}

/** True when the canned scenario can seed the object `selector` names: an
 *  announced target slot, at an ability site whose source is on the
 *  battlefield at resolution the ability's own source permanent (issue
 *  #3831 / #3879), or at a triggered host the object its firing event names
 *  (`eventSubjectFor`). `$each` (a runtime-selected `forEach` member), a
 *  spell-site `$source` and a `$source` that is no longer a permanent when the
 *  ability resolves (CR 608.2h) are not modelled. */
function subjectModelled(
    req: Requirements,
    selector: EffectObjectSelector
): boolean {
    return (
        "target" in selector ||
        (isSourceRef(selector) && seedableSource(req) !== undefined) ||
        hostSubjectModelled(req, selector) ||
        eventSubjectFor(req, selector) !== undefined
    );
}

/**
 * Ops whose subject must be a CREATURE for the canned run to prove anything.
 *
 * No CR rule makes these primitives creature-only — the Oracle sentences they
 * were written for say "that creature", and `setExileOnDeath`,
 * `setDamageLockThisTurn` and `setTargetCantBeRegeneratedThisTurn`
 * (`gre/state.ts`) each encode that by returning early on a permanent whose
 * card types do not include Creature. `pump` is here for a different reason:
 * its assertion is a power/toughness read, and only a creature card has power
 * and toughness (CR 208.1).
 *
 * Against the generic filler creature every one of them looked green whatever
 * the real host was (issue #3879). With the host's own kind seeded, a
 * non-creature host is a card-dependent skip instead: the Op would do nothing,
 * so there is no outcome for the canned run to prove.
 */
const OPS_REQUIRING_A_CREATURE_SUBJECT: ReadonlySet<string> = new Set([
    "exileOnDeath",
    "lockDamage",
    "preventRegeneration",
    "pump",
]);

/** Records the permanent subject of an Op `subjectModelled` accepted. The
 *  skip REASONS at the call sites still read "targets $source/$each" although
 *  only `$each` (or a spell site) can reach them: `smokeSkipForm` hashes the
 *  reason, so rewording one invalidates every golden fixture whose form it
 *  spells (ADR 0137). */
function recordSubject(
    req: Requirements,
    selector: EffectObjectSelector
): void {
    if ("target" in selector) {
        recordSlot(req, selector.target, "permanent");
        return;
    }
    if (isHostRef(selector)) {
        req.hostSubject = true;
        req.sourceSubject = true;
        return;
    }
    const eventSubject = eventSubjectFor(req, selector);
    if (eventSubject !== undefined) {
        // One seeded event names one object: a second `$event` field would
        // need an event naming two, which no builder makes.
        if (
            req.eventSubject !== undefined &&
            req.eventSubject.ref !== eventSubject.ref
        ) {
            skipBecause(
                req,
                "source-or-each-subject",
                `Ops act on two different $event subjects (${req.eventSubject.ref}, ${eventSubject.ref}) — the canned scenario seeds one firing event naming one object`
            );
            return;
        }
        req.eventSubject = eventSubject;
        if (eventSubject.readsSource === true) req.sourceSubject = true;
        return;
    }
    // The ONE funnel every accepted `$source` subject goes through, which is
    // why the kind check lives here rather than in each Op's branch: a branch
    // that forgot it would seed a source its Op cannot act on. A skip recorded
    // here aborts the plan in `buildScenario`, exactly like any other.
    const source = seedableSource(req);
    const op = req.currentOp;
    if (source === undefined || op === undefined) {
        // Unreachable while every call site is gated by `subjectModelled` —
        // and a skip rather than an acceptance, because in a fail-closed
        // module the branch that cannot answer must be the one that withholds.
        skipBecause(
            req,
            "source-or-each-subject",
            "a $source subject reached the scenario with no seeded source"
        );
        return;
    }
    if (
        OPS_REQUIRING_A_CREATURE_SUBJECT.has(op.op) &&
        !source.types.includes("Creature")
    ) {
        skipBecause(
            req,
            "source-or-each-subject",
            `Op "${op.op}" acts on a $source its host makes a non-creature (${source.types.join("/")}) — the primitive refuses it, so the canned run has no outcome to assert`
        );
        return;
    }
    req.sourceSubject = true;
}

/** The seeded permanent an Op's subject names in the built scenario, or
 *  undefined when the scenario seeded none for it (`$each`, a spell-site
 *  `$source` — skipped upstream in `analyseOp`). */
function subjectPermanentId(
    scenario: Scenario,
    selector: EffectObjectSelector
): string | undefined {
    if ("target" in selector)
        return scenario.targetPermanentIds[selector.target];
    if ("ref" in selector && selector.ref === scenario.eventSubject?.ref)
        return scenario.eventSubject.permanentId;
    if (isHostRef(selector)) return scenario.hostPermanentId;
    return isSourceRef(selector) ? scenario.sourcePermanentId : undefined;
}

/** A skip row: the one reason `analyseOp` gives for an Op it never
 *  scenario-izes, whatever the Op's arguments. */
interface ScenarioSkipRow {
    readonly code: SmokeSkipCode;
    readonly reason: string;
}

/**
 * Issue #4450 — every Op the canned generator NEVER scenario-izes, one
 * reviewable row each: the skip it raises before reading any argument.
 * `analyseOp` consults it before its switch, whose `never` runs over the
 * remaining Ops (`ScenarioAnalysedOp`), and `OP_ASSERTORS` is keyed over the
 * same remainder — so a new Op of the union reds `check:ts` until it has
 * either a row here or both an analyser branch and an assertor, and an Op
 * with a row AND a branch reds too. The committed run/skip snapshot
 * (`__tests__/scenarioOpDisposition.json`) is what a moved row changes.
 */
const SCENARIO_SKIPS = {
    // CR 601.2d — the per-target split is chosen at ANNOUNCEMENT and
    // snapshotted onto the stack item's `targetAmounts`. The auto-
    // scenario has no way to populate that multi-target division, so it
    // cannot faithfully assert the per-target outcome. Covered by the
    // hand-written interpreter test instead (skip-only, like exile).
    dealDamageDividedAsChosen: {
        code: "target-slot-shape",
        reason: "dealDamageDividedAsChosen — announced multi-target division cannot be scenario-ized",
    },
    // CR 601.2d — the counters twin of the row above: the same announced
    // multi-target split the scenario cannot populate. Covered by the Op's
    // hand-written interpreter test.
    distributeCountersAsChosen: {
        code: "target-slot-shape",
        reason: "distributeCountersAsChosen — announced multi-target division cannot be scenario-ized",
    },
    // CR 122.1 (issue #14340) — the outcome is the kinds the permanent carries,
    // which the canned generator never seeds, and several suspend for a pick.
    // Covered by the Op's hand-written interpreter test
    // (`removeAnyCounter.test.ts`).
    removeAnyCounter: {
        code: "op-own-tests",
        reason: `Op "removeAnyCounter" reads the counter kinds on its permanent, which the canned generator never seeds — covered by the Op's interpreter test`,
    },
    // CR 122.5 / 122.8 (issue #11428) — the outcome is the counters the
    // SOURCE carried (a move) or left the battlefield with (a put, read off
    // the departure event), and the canned generator seeds neither: its
    // filler permanents carry no counters and it fires no departure. Covered
    // by the Op's hand-written interpreter test (`moveCounters.test.ts`).
    moveCounters: {
        code: "op-own-tests",
        reason: `Op "moveCounters" reads counters on its source / departed object that the canned generator never seeds — covered by the Op's interpreter test`,
    },
    // CR 500.7 (issue #686) — scheduling an extra turn mutates
    // `state.extraTurns`, a queue the turn-advance machinery (not the
    // stack-resolution scenario harness) later drains — not a
    // same-step observable outcome this generator can size a
    // deterministic assertion against. Covered instead by the Op's
    // own hand-written interpreter test plus Time Warp's card test
    // (tmp/__tests__/blue.test.ts).
    extraTurn: {
        code: "later-outcome",
        reason: `Op "extraTurn" mutates a turn-boundary queue, not a same-step outcome — covered by hand-written tests`,
    },
    // CR 724.1 (issue #8446) — a Turn Control is recorded pending and only
    // takes effect when the turn-advance machinery (not the stack-resolution
    // scenario harness) starts the controlled player's next turn — a later
    // outcome, like `extraTurn`. Covered by the Op's hand-written interpreter
    // + wire-format tests and the lifecycle tests
    // (`gre/__tests__/turnControl.test.ts`).
    controlNextTurn: {
        code: "later-outcome",
        reason: `Op "controlNextTurn" records a control that starts at a later turn boundary, not a same-step outcome — covered by hand-written tests`,
    },
    // CR 500.8 (issue #2886) — queueing an extra combat phase mutates
    // `state.extraPhases`, drained by the PHASE-advance machinery (not
    // the stack-resolution scenario harness) at a LATER END_OF_COMBAT
    // exit — not a same-step observable outcome this generator can
    // size a deterministic assertion against. Same explicit skip
    // `extraTurn` takes; covered instead by the Op's own hand-written
    // interpreter + wire-format tests and the extra-phase seam tests
    // (`gre/__tests__/extraPhases.test.ts`).
    extraCombat: {
        code: "later-outcome",
        reason: `Op "extraCombat" mutates a turn-structure queue, not a same-step outcome — covered by hand-written tests`,
    },
    // CR 614.10 (issue #1957) — skipping a turn mutates the target
    // player's pending-skip COUNT, drained by the turn-advance
    // machinery (not the stack-resolution scenario harness) at a
    // LATER turn boundary — not a same-step observable outcome this
    // generator can size a deterministic assertion against. Covered
    // instead by the Op's own hand-written interpreter test plus
    // Waterspout Elemental's card test (pls/__tests__/blue.test.ts).
    skipNextTurn: {
        code: "later-outcome",
        reason: `Op "skipNextTurn" mutates a turn-boundary count, not a same-step outcome — covered by hand-written tests`,
    },
    // CR 603.7a / 701.13 / ADR 0028 — the exile half moves the target
    // into an `exileHeld` exile-and-return BUNDLE, not the plain exile
    // zone the generator's board-delta assertion models; and the
    // OBSERVABLE outcome (the host coming back re-attached with its
    // noted counters) only manifests when the SOURCE later leaves /
    // untaps and the paired `returnExiledForSource` fires — a second
    // step the canned single-resolution generator does not sequence.
    // Explicit skip — the exile/return round-trip is covered by the
    // Op's own hand-written interpreter + card tests (per-Op regime).
    exileWithAttachments: {
        code: "later-outcome",
        reason: `Op "exileWithAttachments" arms an exile-and-return bundle whose observable outcome needs a later source-leaves/untaps return — covered by the Op's interpreter tests`,
    },
    // CR 608.2 (issue #1097) — redirects the RESOLVING spell's own
    // destination from graveyard to exile. The canned generator's
    // assertion vocabulary (battlefield/graveyard/life/counter deltas)
    // has no hook for "where did the resolving spell card itself
    // land" — same rationale as `shuffleSelfIntoLibrary` below, just a
    // different destination zone. Explicit skip — covered by the Op's
    // own interpreter tests (per-Op regime).
    exileSelf: {
        code: "op-own-tests",
        reason: `Op "exileSelf" redirects the resolving spell's own destination to exile — covered by the Op's interpreter tests`,
    },
    // CR 608.2h / 400.7 (issue #2384) — the pair's whole point is that
    // the write and the read happen in TWO SEPARATE resolutions of two
    // DIFFERENT abilities of the same source, arbitrarily far apart. A
    // canned scenario resolves one stack item, so it can neither set up
    // the earlier ability nor observe a later one — there is no
    // same-resolution outcome to assert. Explicit skip; covered by the
    // Ops' own hand-written interpreter tests (per-Op regime).
    captureBinding: {
        code: "card-paired-mechanism",
        reason: `Op "captureBinding" spans two separate resolutions of the same source's abilities — covered by the Op's interpreter tests`,
    },
    recallCapturedBinding: {
        code: "card-paired-mechanism",
        reason: `Op "recallCapturedBinding" spans two separate resolutions of the same source's abilities — covered by the Op's interpreter tests`,
    },
    // CR 701.3d (ADR 0065, issue #1311) — no target, but its outcome
    // (clearing $source's own attachedTo + restoring its Creature
    // type) is only observable if a PRIOR attach already ran in the
    // same script, which the generator doesn't sequence. Explicit
    // skip — covered by the Op's own interpreter + card tests.
    unattach: {
        code: "card-paired-mechanism",
        reason: `Op "unattach" only has an observable outcome after a prior attach — covered by hand-written interpreter/card tests`,
    },
    // CR 400.11b — `bringFromOutsideGame` suspends for the "you may" pick
    // over the hidden outside-the-game pool, which a canned scenario cannot
    // submit (and its scenario state carries no sideboard). Execution
    // coverage is the Op's own interpreter + wire-format tests.
    bringFromOutsideGame: {
        code: "suspends-for-input",
        reason: `Op "bringFromOutsideGame" suspends for a pick from outside the game — covered by hand-written tests`,
    },
    // `grantCastFromExile` (issue #1156, Dauthi Voidwalker) consumes
    // a `choice(zone: "exile")` Op's picks binding (the exiled card
    // chosen) — without the choice's submitted picks the outcome is
    // undefined in a canned scenario, same skip rationale as
    // `discard`/`sacrifice`.
    grantCastFromExile: {
        code: "choice-binding",
        reason: `Op "grantCastFromExile" consumes a choice binding — covered by the card's own suspension/resume tests`,
    },
    // `grantCastFromGraveyard` (issue #1344, Malcolm; issue #1650,
    // Emry) names its card either through a choice's picks binding
    // (undefined without the choice's submitted picks) or through an
    // announced graveyard-card target slot; and its OUTCOME is a cast
    // PERMISSION stamped on a graveyard card — not a
    // battlefield/life/hand-count delta the canned generator asserts.
    // Same skip rationale as `grantCastFromExile`/`discard`.
    grantCastFromGraveyard: {
        code: "choice-binding",
        reason: `Op "grantCastFromGraveyard" grants a cast permission off a choice binding or a graveyard target — covered by the card's own tests`,
    },
    // `grantFlashback` (issue #4756, Snapcaster Mage) reads an announced
    // GRAVEYARD-card target slot, which the canned generator never seeds (it
    // seeds battlefield permanents and players — the `moveZone` rationale),
    // and its outcome is a cast PERMISSION stamped on that graveyard card,
    // not a battlefield/life/hand-count delta. Card-dependent by the slot's
    // zone: a golden fixture exhibiting the form (`GOLDEN_FIXTURES`,
    // Snapcaster Mage) clears it; the Op's permanent test is the
    // interpreter suite plus the wire-format assertion.
    grantFlashback: {
        code: "unmodelled-object-or-zone",
        reason: `Op "grantFlashback" grants flashback to a graveyard-card target the canned generator does not seed — covered by the Op's own tests and its golden fixture`,
    },
    // `reveal` (issue #920 / #682) stamps `knownTo` on hidden cards —
    // an information-visibility change, not a battlefield/life/hand-
    // count outcome the canned generator's assertions model. In every
    // shipped card it also precedes a `choice(zoneOwnerId: …)` Op,
    // which already forces a skip on its own — so this row never
    // needs to carry the skip alone in practice, but is explicit for
    // exhaustiveness (a reveal-only script would hit this row).
    reveal: {
        code: "visibility-only",
        reason: `Op "reveal" changes card visibility (knownTo) — not a state change the canned generator asserts`,
    },
    // `lookRandomHand` (Urza's Bauble) grants PRIVATE knowledge of a
    // random hand card to the looker — an information-visibility change
    // (like `reveal`), not a battlefield/life/hand-count outcome the
    // canned generator's assertions model. Explicit skip for
    // exhaustiveness; execution coverage is the Op's interpreter tests.
    lookRandomHand: {
        code: "visibility-only",
        reason: `Op "lookRandomHand" changes card visibility (knownTo) — not a state change the canned generator asserts`,
    },
    // `lookHand` (issue #2383, Elite Spellbinder) grants PRIVATE
    // knowledge of a WHOLE hand to the looker — the same
    // information-visibility change as `lookRandomHand` above and
    // `reveal` before it, not a battlefield/life/hand-count outcome the
    // canned generator's assertions model. Explicit skip for
    // exhaustiveness; execution coverage is the Op's interpreter tests.
    lookHand: {
        code: "visibility-only",
        reason: `Op "lookHand" changes card visibility (knownTo) — not a state change the canned generator asserts`,
    },
    // CR 107.3f (issue #1701) — a `payVariableMana` Op suspends
    // resolution for a live amount nomination. The canned controller
    // answers its own top-level payment (`admitVariablePayment`); any
    // other payer or a nested one keeps this skip, and the Op's own
    // interpreter tests drive the nominate → pay → bound-value round
    // trip and the amount-0 decline.
    payVariableMana: {
        code: "suspends-for-input",
        reason: `Op "payVariableMana" suspends for a variable mana-payment nomination — covered by the Op's interpreter tests`,
    },
    // CR 107.1c (issue #1421) — the bare nomination suspends for the
    // same reason its paying sibling above does: the canned generator
    // has no way to answer a live "choose a number" prompt. Explicit
    // skip; execution coverage is the Op's own interpreter tests,
    // which drive the nominate → bound-value round trip, the
    // authored-range clamp and the open-ended shape.
    chooseNumber: {
        code: "suspends-for-input",
        reason: `Op "chooseNumber" suspends for a numeric nomination — covered by the Op's interpreter tests`,
    },
    // A life bidding (issue #15477) suspends once per bid for a live
    // `number-pick`; the canned generator cannot answer the rounds.
    bidLife: {
        code: "suspends-for-input",
        reason: `Op "bidLife" suspends for a number-pick bid each round — covered by the Op's interpreter tests`,
    },
    // CR 701.38 (issue #2071) — a vote suspends once per voter for a live
    // `choose-permanents` pick; the canned generator cannot cast the votes.
    // Execution coverage is the Op's interpreter tests (turn order, the
    // public prompt, the tie, the single-candidate auto-vote, the empty set)
    // and the pure `tallyVotes` suite.
    vote: {
        code: "suspends-for-input",
        reason: `Op "vote" suspends once per voter for a permanent pick — covered by the Op's interpreter tests`,
    },
    // CR 701.61a — `forage` suspends for the half pick (and the card pick
    // behind it); a canned scenario cannot answer either. Covered by the Op's
    // interpreter tests.
    forage: {
        code: "suspends-for-input",
        reason: `Op "forage" suspends for the half pick and the graveyard or Food pick — covered by the Op's interpreter tests`,
    },
    // A `scryReorder` Op suspends resolution for a live order-top drag
    // decision (issue #885) — a canned scenario cannot submit the
    // ordering, so the script is reported as an explicit skip;
    // execution coverage comes from the Op's own interpreter tests and
    // the migrated cards' suspension/resume tests (per-Op regime).
    scryReorder: {
        code: "suspends-for-input",
        reason: `Op "scryReorder" suspends for a look/reorder-top choice — covered by the Op's interpreter tests and the card's suspension/resume tests`,
    },
    // CR 701.13 (issue #3235) — exiles the top N library cards. Same
    // disposition as `mill` below and for the same reason: the canned
    // generator seeds only a minimal filler library, so there is no
    // meaningful before/after library→exile delta to assert without
    // inventing a deck. A DELIBERATE, surfaced skip; execution coverage
    // is the Op's own interpreter tests.
    exileTopOfLibrary: {
        code: "op-own-tests",
        reason: `Op "exileTopOfLibrary" moves top-of-library cards to exile — covered by the Op's interpreter tests`,
    },
    // `mill` (issue #885) moves the top N library cards to a graveyard.
    // The canned generator seeds only a minimal filler library and does
    // not model milling a TARGET player's deck, so rather than
    // mis-assert a graveyard delta it reports an explicit skip;
    // execution coverage is the Op's own interpreter tests.
    mill: {
        code: "op-own-tests",
        reason: `Op "mill" moves top-of-library cards to the graveyard — covered by the Op's interpreter tests`,
    },
    // `revealTopAndRoute` routes the revealed top card(s) by their own
    // characteristics. The canned generator seeds only a minimal filler
    // library and cannot provision a KNOWN top card matching (or
    // deliberately missing) a route's filter, so every destination is
    // unpredictable from here — asserting any delta would mis-assert.
    // Reported as an explicit skip; execution coverage is the Op's own
    // interpreter tests, which drive both the matching and the
    // fallback branch.
    revealTopAndRoute: {
        code: "op-own-tests",
        reason: `Op "revealTopAndRoute" routes the revealed top card by its characteristics — the canned generator cannot provision a known top card; covered by the Op's interpreter tests`,
    },
    // `revealUntilMatch` reveals from the top UNTIL a card matching the
    // filter appears, so the size of the revealed prefix — and whether
    // there is a match at all — is decided entirely by the library the
    // generator seeds. The canned generator seeds only a minimal filler
    // library and cannot provision a KNOWN library composition, so both
    // the prefix length and every destination are unpredictable from
    // here and any delta would be a mis-assertion. Reported as an
    // explicit skip; execution coverage is the Op's own interpreter
    // tests, which drive the match, the no-match and the empty-library
    // branches.
    revealUntilMatch: {
        code: "op-own-tests",
        reason: `Op "revealUntilMatch" reveals a prefix whose size depends on the library composition — the canned generator cannot provision a known library; covered by the Op's interpreter tests`,
    },
    // `randomExileToHand` (CR 400.7, issue #1947) picks a RANDOM
    // card from a source-linked exile pile. The canned generator
    // does not provision a linked exile pile with known contents,
    // so which card (if any) gets picked is unpredictable from
    // here — reported as an explicit skip; execution coverage is
    // the Op's own interpreter tests.
    randomExileToHand: {
        code: "randomness",
        reason: `Op "randomExileToHand" picks a random card from a source-linked exile pile — the canned generator does not provision the pile; covered by the Op's interpreter tests`,
    },
    // A `lookDistribute` Op suspends resolution for a live look-distribute
    // pick (issue #984) — a canned scenario cannot submit the
    // hand/bottom choice, so the script is reported as an explicit skip;
    // execution coverage comes from the Op's own interpreter tests and
    // the migrated cards' suspension/resume tests (per-Op regime).
    lookDistribute: {
        code: "suspends-for-input",
        reason: `Op "lookDistribute" suspends for a look-distribute pick — covered by the Op's interpreter tests`,
    },
    // CR 702.75a (issue #783) — same shape as `lookDistribute`: the Op
    // suspends on a live look-distribute pick that a canned scenario
    // cannot submit, and its outcome (a FACE-DOWN exile whose identity
    // is per-viewer) is not a state delta the generator asserts.
    // Explicit skip; execution coverage is the Op's own interpreter
    // tests plus the wire-format both-viewpoints assertion.
    hideaway: {
        code: "suspends-for-input",
        reason: `Op "hideaway" suspends for a look-distribute pick and exiles face down — covered by the Op's interpreter tests`,
    },
    // CR 701.34a (issue #10532) — proliferate waits on a live
    // choose-permanents pick (which permanents and players get a counter)
    // that a canned scenario cannot submit. Explicit skip; execution coverage
    // is the Op's own interpreter tests plus the wire-format assertion.
    proliferate: {
        code: "suspends-for-input",
        reason: `Op "proliferate" suspends for a choose-permanents pick of the permanents and players to proliferate — covered by the Op's interpreter tests`,
    },
    // CR 701.62a (issue #2072) — manifest dread waits on a live
    // look-distribute pick (which card to manifest) that a canned
    // scenario cannot submit, and its outcome is a FACE-DOWN permanent whose
    // identity is per-viewer. Explicit skip; execution coverage is the Op's
    // own interpreter tests plus the wire-format both-viewpoints assertion.
    // CR 701.54 — the Ring tempts: an emblem and a designation, read by the
    // Ring's own tests (`gre/__tests__/ringTempts.test.ts`).
    ringTempts: {
        code: "suspends-for-input",
        reason: `Op "ringTempts" suspends for a Ring-bearer pick among several creatures and writes an emblem and a designation — covered by the Op's interpreter tests`,
    },
    manifestDread: {
        code: "suspends-for-input",
        reason: `Op "manifestDread" suspends for a look-distribute pick and manifests face down — covered by the Op's interpreter tests`,
    },
    // CR 701.58a (issue #11962) — cloak puts the top card of a library onto
    // the battlefield FACE DOWN: the canned generator seeds only a minimal
    // filler library, and the outcome is a face-down permanent whose identity
    // is per-viewer. Explicit skip; execution coverage is the Op's own
    // interpreter tests plus the wire-format both-viewpoints assertion.
    cloak: {
        code: "op-own-tests",
        reason: `Op "cloak" puts the top library card onto the battlefield face down — covered by the Op's interpreter tests`,
    },
    // Same shape as `lookDistribute` (issue #1364): the Op suspends on a
    // live categorized look-distribute pick, which a canned scenario
    // cannot submit. Explicit skip; execution coverage is the Op's own
    // interpreter tests plus the categorizedPick matching unit tests.
    revealAndCategorize: {
        code: "suspends-for-input",
        reason: `Op "revealAndCategorize" suspends for a categorized look-distribute pick — covered by the Op's interpreter tests`,
    },
    // Same shape (issue #1945): the Op suspends on a live
    // choose-categorized pick from the chooser's hand/battlefield,
    // which a canned scenario cannot submit (a forced pick may
    // auto-resolve, but the discard/sacrifice sweep — issue #3712 —
    // and the CR 101.4 simultaneous split still need a live board the
    // canned scenario does not model). Explicit skip; execution
    // coverage is the Op's own interpreter tests plus the
    // categorizedPick matching unit tests.
    chooseCategorized: {
        code: "suspends-for-input",
        reason: `Op "chooseCategorized" suspends for a choose-categorized pick — covered by the Op's interpreter tests`,
    },
    // `moveSpellFromStack` (issue #2605) targets a SPELL on the stack,
    // same as `counter`: the canned generator seeds only players and
    // battlefield permanents, never a second spell to move, so it is
    // reported as an explicit skip rather than silently unhandled.
    // Execution is proved by the Op's own interpreter tests.
    moveSpellFromStack: {
        code: "op-own-tests",
        reason: `Op "moveSpellFromStack" targets a spell on the stack — covered by the Op's interpreter tests`,
    },
    // `copyResolvingSpell` (CR 707.10) copies the resolving spell and raises a
    // `copy-retarget` selection; the canned generator answers no pending
    // target, so it is an explicit skip.
    copyResolvingSpell: {
        code: "op-own-tests",
        reason: `Op "copyResolvingSpell" copies the resolving spell onto the stack — covered by the Op's interpreter tests`,
    },
    // `copySpell` (CR 707.10) targets a SPELL on the stack and may raise a
    // `copy-retarget` selection; the canned generator seeds no second spell
    // and answers no pending target, so it is an explicit skip.
    copySpell: {
        code: "op-own-tests",
        reason: `Op "copySpell" copies a target or event spell on the stack — covered by the Op's interpreter tests`,
    },
    // `retarget` (CR 115.7a) targets a SPELL on the stack and raises a
    // `retarget` selection for a player; the canned generator seeds no second
    // spell and answers no pending target, so it is an explicit skip.
    // Execution is proved by the Op's own interpreter tests.
    retarget: {
        code: "op-own-tests",
        reason: `Op "retarget" targets a spell on the stack — covered by the Op's interpreter tests`,
    },
    // `gainControlOfSpell` (CR 112.2) targets a SPELL on the stack, the same
    // reason as `retarget`: the canned generator seeds no second spell.
    gainControlOfSpell: {
        code: "op-own-tests",
        reason: `Op "gainControlOfSpell" targets a spell on the stack — covered by the Op's interpreter tests`,
    },
    // The `if` construct branches on a runtime predicate (issue #806).
    // The taken branch — and thus the observable outcome — depends on
    // a live may-pay outcome or a runtime snapshot the generator does
    // not model, so it is reported as an explicit skip; branch
    // execution is proved by the card's own tests.
    if: {
        code: "runtime-branch",
        reason: `construct "if" branches on a runtime predicate — covered by the construct's interpreter tests`,
    },
    // `setCardTypes` (issue #2361) REPLACES a permanent's card types
    // (CR 205.1a layer 4). Same rationale as a targeted `animate` (its
    // `analyseOp` branch): it
    // changes the target's basic "kind" mid-scenario, which the canned
    // generator's target-seeding (one stable kind per slot) does not
    // model — a permanent that stops being an artifact and starts
    // being a creature is re-binned by the SBA pass the check runs
    // after. Explicit skip — the Op is new (per-Op regime,
    // `.claude/rules/gre-development.md`) and earns its own
    // hand-written interpreter + wire-format tests.
    setCardTypes: {
        code: "op-own-tests",
        reason: `Op "setCardTypes" changes a permanent's card types (CR 205.1a) — covered by the Op's own interpreter + wire-format tests`,
    },
    // `addCardType` (issue #3725) ADDS a card type (CR 205.1b layer 4). Same
    // rationale as `setCardTypes` above: it changes the target's kind
    // mid-scenario, which the canned generator's one-kind-per-slot seeding
    // does not model. The Op earns its own interpreter + wire-format tests.
    addCardType: {
        code: "op-own-tests",
        reason: `Op "addCardType" adds a card type to a permanent (CR 205.1b) — covered by the Op's own interpreter + wire-format tests`,
    },
    // `addTextChange` (issue #2763) rewrites a colour word or basic land type
    // in the target's text (CR 612.1, layer 3). The canned filler's text uses
    // no such word, so the Op would skip without a prompt and the only
    // outcome left to assert is "nothing changed" — vacuous. The Op earns its
    // own interpreter + wire-format tests on a target whose text has the words.
    addTextChange: {
        code: "op-own-tests",
        reason: `Op "addTextChange" changes words in an object's text (CR 612.1) — the canned filler has none, so it is covered by the Op's own interpreter + wire-format tests`,
    },
    // `loseAllAbilities` (issue #2361) strips a permanent's abilities
    // indefinitely (CR 613.1f layer 6). The canned generator seeds a
    // VANILLA filler creature at a permanent slot, so the only outcome
    // it could assert is that an already-empty ability set is still
    // empty — a vacuous assertion, which is worse than no assertion.
    // Explicit skip — the Op is new (per-Op regime) and earns its own
    // hand-written interpreter + wire-format tests, run against a
    // permanent that actually HAS abilities to lose.
    loseAllAbilities: {
        code: "op-own-tests",
        reason: `Op "loseAllAbilities" strips abilities (CR 613.1f) — the canned filler has none, so it is covered by the Op's own interpreter + wire-format tests`,
    },
    // `loseAllAbilitiesWhileSourceRemains` (issue #1562) strips a
    // permanent's abilities for as long as the resolving source
    // remains (CR 613.1f layer 6). Same rationale as
    // `loseAllAbilities` immediately above (the canned filler has no
    // abilities to lose), PLUS its `target` is an ANNOUNCED SLOT that
    // must resolve to an "ability" stack object (CR 113.7a — the
    // counter-then-rider template), a shape the canned generator's
    // permanent-slot seeding does not produce either. Explicit skip —
    // the Op is new (per-Op regime) and earns its own hand-written
    // interpreter + wire-format tests, run against a permanent that
    // actually has abilities to lose.
    loseAllAbilitiesWhileSourceRemains: {
        code: "op-own-tests",
        reason: `Op "loseAllAbilitiesWhileSourceRemains" strips abilities (CR 613.1f) for a source-tied duration — covered by the Op's own interpreter + wire-format tests`,
    },
    // CR 603.12 — the Op's only same-resolution outcome is a QUEUED
    // trigger; the body's effects land only after the reflexive
    // ability is placed on the stack, its targets are announced
    // (CR 603.3d) and both players pass priority — none of which a
    // canned single-resolution scenario reaches. Explicit skip:
    // queueing, capture round-trip and body execution are covered by
    // the Op's own interpreter tests (per-Op regime).
    reflexiveTrigger: {
        code: "later-outcome",
        reason: `Op "reflexiveTrigger" resolves on a separate stack object after a priority round — covered by the Op's interpreter tests`,
    },
    // CR 608.2 / 701.24 (issue #898) — redirects the RESOLVING
    // spell's own destination from graveyard to a shuffled library.
    // Same rationale as `libraryLook`: a shuffle is a seeded-PRNG
    // randomization with no deterministic same-resolution outcome the
    // canned generator can assert (which library slot the card lands
    // in is unwitnessed). Explicit skip — covered by the Op's own
    // interpreter tests (per-Op regime).
    // CR 608.2n — redirects the RESOLVING spell's own destination from
    // graveyard to its owner's hand: the same "where did the resolving
    // spell card itself land" hole as `exileSelf` above. Explicit skip —
    // covered by the Op's own interpreter tests (per-Op regime).
    returnSelfToHand: {
        code: "op-own-tests",
        reason: `Op "returnSelfToHand" redirects the resolving spell's own destination to its owner's hand — covered by the Op's interpreter tests`,
    },
    shuffleSelfIntoLibrary: {
        code: "randomness",
        reason: `Op "shuffleSelfIntoLibrary" shuffles the resolving spell into a library (seeded-PRNG randomization) — covered by the Op's interpreter tests`,
    },
    // CR 614.9 (issue #3810) — a redirection shield sits DORMANT until
    // a later damage event tests it, exactly as `preventDamage`'s
    // shields do: the canned scenario only resolves the spell and
    // never subsequently deals damage, so the shield has no
    // same-resolution outcome the generator can assert. Explicit skip;
    // registration, the points-budget split and CR 614.9's dead
    // destination are covered by the Op's own interpreter tests
    // (per-Op regime).
    redirectDamage: {
        code: "dormant-shield",
        reason: `Op "redirectDamage" registers a dormant shield (no same-resolution damage event) — covered by the Op's interpreter tests`,
    },
    // CR 615 (issue #845) — a prevention shield sits DORMANT until a
    // later damage event tests it; the canned scenario only resolves
    // the spell (it never subsequently deals damage), so the shield's
    // effect has no same-resolution outcome the generator can assert.
    // Explicit skip — shield registration and consumption are covered
    // by the Op's own interpreter tests (per-Op regime).
    preventDamage: {
        code: "dormant-shield",
        reason: `Op "preventDamage" registers a dormant shield (no same-resolution damage event) — covered by the Op's interpreter tests`,
    },
    // CR 701.27 / 712 (issue #1210) — flips a permanent between its
    // front/back printed characteristic sets. The canned generator's
    // assertion vocabulary is numeric (damage/life/counts); a
    // characteristic swap (name/types/P-T/abilities all changing at
    // once, off a `backFace` spec the generator has no notion of) has
    // no same-resolution outcome it can assert generically. Explicit
    // skip — covered by the Op's own interpreter tests (per-Op
    // regime).
    // CR 709.5f/5g — needs a permanent split card on the battlefield, and the
    // canned generator seeds a plain permanent: the Op would find no half to
    // choose and the run would assert nothing.
    unlockHalf: {
        code: "op-own-tests",
        reason: `Op "unlockHalf" swaps a permanent split card's lock state — the canned permanent has no halves; covered by the Op's interpreter tests`,
    },
    lockHalf: {
        code: "op-own-tests",
        reason: `Op "lockHalf" swaps a permanent split card's lock state — the canned permanent has no halves; covered by the Op's interpreter tests`,
    },
    transform: {
        code: "op-own-tests",
        reason: `Op "transform" swaps a permanent's printed characteristic set (front/back) — covered by the Op's interpreter tests`,
    },
    // CR 712 / 400.7 / 306.5b (issue #2380) — exiles a permanent and
    // returns it showing its back face. Same reason as `transform`
    // above (a characteristic swap the numeric assertion vocabulary
    // cannot express), plus one more: the canned generator seeds a
    // plain permanent with no `backFace`, so the scripted flip would
    // have nothing to flip INTO and the run would assert nothing.
    // CR 701.42a (issue #3341) — needs both halves of a registered meld pair
    // on one battlefield; the canned generator seeds neither half.
    meld: {
        code: "op-own-tests",
        reason: `Op "meld" needs a real meld pair on the battlefield — covered by the Op's own interpreter tests`,
    },
    // Explicit skip — covered by the Op's own interpreter tests
    // (per-Op regime).
    exileAndReturnTransformed: {
        code: "op-own-tests",
        reason: `Op "exileAndReturnTransformed" swaps a permanent's printed characteristic set across a CR 400.7 zone change — covered by the Op's interpreter tests`,
    },
    // CR 707.2 + CR 111.1 (issue #1459) — creates token COPIES of a
    // RUNTIME source permanent (an announced target slot or a `ref` to
    // a permanent bound earlier in the same script). The canned
    // generator seeds neither an announced-target source nor a bound
    // copyable permanent, so it cannot set up a determinate source to
    // assert the resulting copy's copiable characteristics against.
    // Explicit skip — covered by the Op's own interpreter + wire-format
    // tests (both source shapes + count; per-Op regime,
    // `.claude/rules/gre-development.md`).
    createTokenCopy: {
        code: "op-own-tests",
        reason: `Op "createTokenCopy" copies a runtime source permanent (announced target / ref) the canned generator does not model — covered by the Op's interpreter tests`,
    },
    // CR 726.1 (issue #1199) — crowning the monarch is a GLOBAL
    // designation (`GameState.monarchId`), not a per-permanent /
    // per-player-resource outcome the canned generator's assertion
    // vocabulary models (battlefield/graveyard/life/counter deltas).
    // Explicit skip — covered by the Op's own interpreter tests
    // (per-Op regime).
    becomeMonarch: {
        code: "op-own-tests",
        reason: `Op "becomeMonarch" sets the global monarch designation — covered by the Op's interpreter tests`,
    },
    // CR 613.1b (issue #848) — a control change flips a permanent to a
    // new controller and (for a "for as long as" duration) installs a
    // conditional-control SBA. The canned generator seeds no permanent
    // under another player to steal, and the conditional durations only
    // hold while the SOURCE is tapped / controlled — state the generator
    // does not construct — so there is no same-resolution outcome it can
    // faithfully assert. Explicit skip — the control change and its
    // conditional revert are covered by the Op's own interpreter tests
    // (per-Op regime).
    gainControl: {
        code: "op-own-tests",
        reason: `Op "gainControl" changes control of a permanent (and installs a conditional-control SBA) — covered by the Op's interpreter tests`,
    },
    // CR 700.2 / 601.2b (issue #849) — a modal "choose one" enqueues an
    // `option-pick` Pending Choice and SUSPENDS; which mode runs (and so
    // what outcome to assert) depends on a LIVE player pick the canned
    // generator cannot make. Explicit skip — the mode selection and each
    // branch's execution are covered by the Op's own interpreter tests
    // (per-Op regime). (Mirrors the `choice` / `mayPay` suspending-Op
    // skip.)
    optionChoice: {
        code: "suspends-for-input",
        reason: `Op "optionChoice" suspends on a live mode pick (CR 700.2) — covered by the Op's interpreter tests`,
    },
    // CR 705 (issue #851) — a coin flip draws a RANDOM bit from the
    // seeded PRNG and PAUSES for the reveal; which branch runs (and so
    // what outcome to assert) is non-deterministic across seeds and
    // suspends for the reveal ack the canned generator cannot make.
    // Explicit skip — the flip, both branches, and the no-re-roll
    // resume are covered by the Op's own interpreter tests (per-Op
    // regime; mirrors the seeded-PRNG `libraryLook` skip and the
    // suspending `optionChoice` skip).
    coinFlip: {
        code: "suspends-for-input",
        reason: `Op "coinFlip" draws a random bit and suspends for the reveal (CR 705) — covered by the Op's interpreter tests`,
    },
    // CR 705 (issue #3813, ADR 0144) — a series of RANDOM bits from the
    // seeded PRNG; the number of flips, and so every count it binds,
    // differs across seeds, so a canned run has no fixed outcome to
    // assert. Explicit skip, the `coinFlip` reasoning — the series
    // and its bindings are covered by the Op's own interpreter tests.
    coinFlipSeries: {
        code: "randomness",
        reason: `Op "coinFlipSeries" draws random bits (CR 705) — covered by the Op's interpreter tests`,
    },
    // CR 104.2a (issue #1066) — sets `state.gameOver` directly. The
    // canned generator's post-resolution assertions (board/life
    // deltas) assume the game keeps running; a decided game is a
    // qualitatively different post-state the generator doesn't model.
    // Explicit skip — the Op's own interpreter test (plus Coalition
    // Victory's card-level predicate test) is the behavioural
    // guarantor. Coalition Victory's script is ALSO wrapped in `if`,
    // which already skips unconditionally (see the `if` row
    // above), so this row is defensive/for-completeness.
    winGame: {
        code: "op-own-tests",
        reason: `Op "winGame" sets state.gameOver — covered by the Op's own interpreter test`,
    },
    loseGame: {
        code: "op-own-tests",
        reason: `Op "loseGame" sets state.gameOver — covered by the Op's own interpreter test`,
    },
    // CR 701.21a / 608.2b (issue #7206) — needs TWO announced slots of
    // different zones (a battlefield permanent and a graveyard card of the
    // same player) and an all-or-nothing gate on both; the canned generator
    // seeds neither a graveyard-card target nor a second slot. Explicit skip
    // — the Op's own interpreter test covers both-legal and either-illegal.
    sacrificeAndReturn: {
        code: "unmodelled-object-or-zone",
        reason: `Op "sacrificeAndReturn" pairs a battlefield target with a graveyard-card target of the same player — covered by the Op's own interpreter test`,
    },
    // ADR 0053 (pile division, issue #1067) — a TWO-PLAYER divide-
    // then-choose interaction: the divider partitions the object set,
    // then a DIFFERENT player picks a pile, both suspending for a live
    // decision the canned generator cannot make (mirrors the
    // suspending `choice` / `mayPay` / `optionChoice` skips). Explicit
    // skip — each of the six pile cards has its own hand-written
    // interpreter + wire-format test (the Op's per-Op test regime,
    // `.claude/rules/gre-development.md`).
    divideIntoPiles: {
        code: "card-paired-mechanism",
        reason: `Op "divideIntoPiles" suspends for two DIFFERENT players' picks (ADR 0053) — covered by hand-written per-card tests`,
    },
    // CR 508.1a / 509.1b (ADR 0053) — sets a turn-scoped can't-attack/
    // can't-block flag whose only observable effect is at a LATER
    // declare-attackers/declare-blockers step, which the canned
    // single-resolution generator doesn't model (it asserts board/life
    // deltas immediately after resolution, not a later combat step).
    // Explicit skip — covered by the Op's own interpreter test plus
    // Fight or Flight / Stand or Fall's hand-written combat tests.
    restrictCombat: {
        code: "later-outcome",
        reason: `Op "restrictCombat" only manifests at a later combat step — covered by hand-written tests`,
    },
    // CR 401.4 (issue #1046) — a suspending `choose-hand-card` pick
    // over the caster's hand whose ORDER the player controls (the
    // pick order becomes the resulting top-of-library order); the
    // canned single-resolution generator cannot drive a live pick.
    // Explicit skip — the suspend/resume, pick-order-preserving
    // top-placement, checkpoint (an earlier Op never re-runs on
    // resume) and wire-format assertions are covered by the Op's own
    // interpreter tests (per-Op regime; mirrors the suspending
    // `choice` / `scryReorder` / `lookDistribute` skips).
    putBack: {
        code: "suspends-for-input",
        reason: `Op "putBack" suspends for a live hand pick (CR 401.4) — covered by the Op's interpreter tests`,
    },
    // CR 201.3 / 202.3 (issue #1085) — a `nameCard` Op suspends
    // resolution for a live open-ended name choice — a canned
    // scenario cannot submit a name, so the script is reported as an
    // explicit skip; execution coverage comes from the Op's own
    // interpreter tests (mirrors the suspending `choice` / `mayPay`
    // skips).
    nameCard: {
        code: "suspends-for-input",
        reason: `Op "nameCard" suspends for a live card-name choice (CR 201.4) — covered by the Op's interpreter tests`,
    },
    // CR 701.20a / 401.4 (issue #1085) — a filter-driven library
    // reveal-and-split. In every shipped card it follows a
    // `nameCard` Op and filters on that Op's chosen-name binding
    // (Desperate Research), which already forces a skip on its own;
    // the generator also has no minimal-filler-library model that
    // guarantees a deterministic filter match/no-match split (mirrors
    // the `mill` skip rationale — "moves top-of-library cards
    // somewhere, not modelable against the generator's filler
    // library"). Explicit skip for exhaustiveness.
    digMatchingToHand: {
        code: "op-own-tests",
        reason: `Op "digMatchingToHand" depends on a filter match against library contents — covered by the Op's interpreter tests`,
    },
    // CR 702.85a (issue #3216) — the cascade keyword's whole triggered
    // ability. It needs a spell ON THE STACK to read its own mana-value
    // threshold from (`ctx.sourceInstanceId`), a stacked library whose
    // top few cards straddle that threshold, AND a live Cast/Decline
    // for the card the walk stops on — none of which the canned
    // single-resolution generator models (it inherits
    // `castDuringResolution`'s own suspension wholesale, since that is
    // literally the Op it runs for the middle clause). Explicit skip;
    // execution coverage is the Op's own interpreter tests (hit / no
    // hit / decline / land skipped / random bottom / empty library).
    cascade: {
        code: "suspends-for-input",
        reason: `Op "cascade" needs its own spell on the stack for the CR 702.85a threshold and suspends for a live Cast/Decline — covered by the Op's interpreter tests`,
    },
    // CR 608.2g (issues #1477 / #1961) — offers the controller a live
    // Cast/Decline (or Play/Decline, for the `includesLand` land
    // branch) of a selected card and, on accept, plays it inline during
    // resolution (a suspending `option-pick`, then the cast card's own
    // suspending target/mode/X picks). The canned single-resolution
    // generator cannot drive those live decisions — nor build the CR 607
    // linked exile the `{ exiledWithSource: true }` selector reads — so
    // the script is an explicit skip; execution coverage comes from the
    // Op's own interpreter tests (cast / play-land / decline /
    // silent-pass) — mirrors the suspending `choice` / `optionChoice` /
    // `nameCard` skips (per-Op regime,
    // `.claude/rules/gre-development.md`).
    castDuringResolution: {
        code: "suspends-for-input",
        reason: `Op "castDuringResolution" suspends for a live Cast/Decline + the played card's own picks (CR 608.2g) — covered by the Op's interpreter tests`,
    },
    // CR 508.1c (issue #1283) — a turn-scoped player-wide "can't be
    // attacked except by flying/islandwalk" flag whose only observable
    // effect is at a LATER declare-attackers step, which the canned
    // single-resolution generator doesn't model. Every shipped consumer
    // (Island Sanctuary) additionally wraps this Op in an `optionChoice`
    // mode, which already forces a skip on its own. Explicit skip for
    // exhaustiveness — covered by the Op's own interpreter test plus
    // Island Sanctuary's hand-written combat test.
    restrictAttackers: {
        code: "later-outcome",
        reason: `Op "restrictAttackers" only manifests at a later declare-attackers step — covered by hand-written tests`,
    },
    // CR 702.16b/e/i (issue #674) — protection from everything is a
    // GLOBAL player-scoped designation (`GameState.
    // playerProtectionFromEverything`), not a per-permanent /
    // per-player-resource delta the canned generator's assertion
    // vocabulary models (battlefield / graveyard / life / counter).
    // Its observable effects — an untargetable player, prevented
    // damage — only manifest against a LATER spell or damage event.
    // Explicit skip, mirroring `becomeMonarch`; covered by the Op's
    // own interpreter tests plus The One Ring's hand-written tests.
    // CR 611.2a — a player's until-end-of-turn keyword only manifests against
    // a LATER spell's targeting, like the protection designation above.
    grantPlayerKeyword: {
        code: "op-own-tests",
        reason: `Op "grantPlayerKeyword" grants a player keyword that only bars a later spell's targeting — covered by the Op's interpreter tests`,
    },
    // CR 611.2c — the turn-scoped counter immunity only manifests against a
    // LATER instruction to counter a spell.
    grantSpellCounterImmunity: {
        code: "op-own-tests",
        reason: `Op "grantSpellCounterImmunity" makes a player's spells uncounterable this turn, which only manifests against a later counter — covered by the Op's interpreter tests`,
    },
    setProtectionFromEverything: {
        code: "op-own-tests",
        reason: `Op "setProtectionFromEverything" sets a global player-scoped protection designation — covered by the Op's interpreter tests`,
    },
    // CR 119.4 / 121.1 (issue #1283) — a suspending ranged `choose-
    // hand-card` pick over a "drawn this turn" candidate pool the
    // canned single-resolution generator cannot drive a live answer
    // for. Every shipped consumer (Sylvan Library) additionally wraps
    // this Op in an `optionChoice` mode, which already forces a skip
    // on its own. Explicit skip for exhaustiveness — covered by the
    // Op's own interpreter tests (per-Op regime) plus Sylvan
    // Library's hand-written per-card tests.
    rangedTopdeck: {
        code: "suspends-for-input",
        reason: `Op "rangedTopdeck" suspends for a live ranged hand pick (CR 119.4) — covered by the Op's interpreter tests`,
    },
    // CR 701.44 (issue #2376) — Explore reveals the top card of the
    // exploring permanent's controller's library and branches on
    // whether it is a LAND. The canned generator seeds only a minimal
    // filler library and cannot provision a KNOWN top card, so which
    // branch runs is unpredictable from here (the same reason
    // `revealTopAndRoute` skips); and the nonland branch additionally
    // SUSPENDS for a live order-top keep-or-bin answer no canned
    // single-resolution scenario can submit (the same reason
    // `scryReorder` skips). Explicit skip; execution coverage is the
    // Op's own interpreter tests, which drive both branches and the
    // empty-library no-op.
    explore: {
        code: "suspends-for-input",
        reason: `Op "explore" reveals an unprovisionable top card and suspends on the nonland branch's keep-or-bin choice — covered by the Op's interpreter tests`,
    },
    // CR 205.3m (issue #3721) — SUSPENDS for a live creature-type pick
    // out of a ~280-option list, which a canned single-resolution
    // scenario cannot submit (the same reason `nameCard` skips, and
    // the same reason: the answer is the whole point, and every card
    // that asks for it reads it back through a filter ref). Explicit
    // skip; execution coverage is the Op's own interpreter tests,
    // which drive the suspend, the resume and the unresolvable-chooser
    // no-op.
    chooseCreatureType: {
        code: "suspends-for-input",
        reason: `Op "chooseCreatureType" suspends for a live creature-type choice (CR 205.3m) — covered by the Op's interpreter tests`,
    },
    // CR 205.3i — the land-type sibling of the row above, skipped for the
    // identical reason.
    chooseLandType: {
        code: "suspends-for-input",
        reason: `Op "chooseLandType" suspends for a live land-type choice (CR 205.3i) — covered by the Op's interpreter tests`,
    },
} as const satisfies Partial<Record<EffectOp["op"], ScenarioSkipRow>>;

type ScenarioSkippedOp = keyof typeof SCENARIO_SKIPS;

/** The Ops `analyseOp` really analyses — its switch is exhaustive over these. */
type ScenarioAnalysedOp = Exclude<EffectOp, { op: ScenarioSkippedOp }>;

function isScenarioSkipped(
    op: EffectOp
): op is Extract<EffectOp, { op: ScenarioSkippedOp }> {
    return Object.prototype.hasOwnProperty.call(SCENARIO_SKIPS, op.op);
}

/** The skip a `returnExiledForSource` the generator cannot pair raises.
 *  Spelled once and never reworded: `smokeSkipForm` hashes the reason. */
const BUNDLE_RETURN_SKIP_REASON = `Op "returnExiledForSource" only has an observable outcome after a prior exileWithAttachments armed a bundle — covered by the Op's interpreter tests`;

/**
 * CR 610.3 / 610.3c — the return half of an exile-until-leaves pair: every
 * bundle keyed to the source comes back to the battlefield under its owner's
 * control. It has an outcome only after the card's own `exileWithAttachments`
 * armed a bundle (`SmokeHost.armsExileBundle`), so the scenario arms one
 * through that same primitive (`armHeldBundles`), keyed to the seeded source:
 * on the battlefield, or gone when its own leaving fired the return
 * (CR 603.10a). A card that arms nothing, or a source the run cannot key,
 * keeps the card-paired skip.
 */
function analyseBundleReturn(req: Requirements): void {
    const host = req.host;
    const keyed =
        host.site === "ability" &&
        host.armsExileBundle === true &&
        (host.source.onBattlefieldAtResolution ||
            host.source.departedTo !== undefined);
    if (!keyed) {
        skipBecause(req, "card-paired-mechanism", BUNDLE_RETURN_SKIP_REASON);
        return;
    }
    req.returnsHeldBundle = true;
    if (seedableSource(req) !== undefined) req.sourceSubject = true;
}

/** The skip a `mayPay` the generator does not answer raises. Spelled once and
 *  never reworded: `smokeSkipForm` hashes the reason. */
const MAY_PAY_SKIP_REASON = `Op "mayPay" suspends for a Pay/Skip decision — covered by the Op's own suspension/resume tests`;

/**
 * CR 608.2d — a `mayPay` with NO cost is a bare "you may" its controller
 * answers while the effect is applied. The canned controller accepts, so the
 * stored binding is true and an `if` gated on it takes its `then`
 * (`branchPredicateHolds`); the caller submits the answer through the real
 * may-pay submit path. A cost to pay, or another player answering, stays the
 * suspension skip: nothing in the canned scenario pays it.
 */
function analyseMayPay(
    op: Extract<EffectOp, { op: "mayPay" }>,
    req: Requirements
): void {
    if (op.cost === undefined && op.player === "controller") {
        req.mayPayAccepts.add(op.bind);
        return;
    }
    skipBecause(req, "suspends-for-input", MAY_PAY_SKIP_REASON);
}

/**
 * CR 107.3f — "you may pay {X}" where nothing defines X: the controller
 * nominates the amount as the ability resolves and pays it (CR 608.2g), and a
 * later Op reads the binding as the amount paid. Held WITHOUT the
 * `payVariableMana` row's skip when the controller pays and the Op is on the
 * top-level walk: the canned controller nominates `SMOKE_VARIABLE_PAYMENT`
 * out of a seeded floating pool, the caller submits it through the real
 * number-pick path, and `predictAmount` answers the binding with it. Another
 * payer, a nested Op (it may not run, or asks once per iteration), or a
 * script with another top-level mana Op (a second payment the seeded pool
 * cannot cover, a mana add or drain that moves the pool the assertion reads)
 * returns false and keeps the row's skip.
 */
function admitVariablePayment(
    op: Extract<EffectOp, { op: "payVariableMana" }>,
    req: Requirements
): boolean {
    // `in` reads no field: the op/skip snapshot's bare stub stays a skip.
    if (
        !req.sweepsRun ||
        !req.topLevelOps.has(op) ||
        !("player" in op) ||
        !("bind" in op) ||
        !holdsOnlyKeys(op, ["player", "prompt", "bind"]) ||
        op.player !== "controller" ||
        [...req.topLevelOps].some(
            (other) => other !== op && /mana/i.test(other.op)
        )
    )
        return false;
    req.variablePayments.add(op.bind);
    req.floatingManaPlayers.add(assertionPlayerId(op.player));
    return true;
}

/** CR 107.3f — the canned amount was paid out of the payer's floating
 *  pool, which held exactly that much. Null for any Op but an admitted
 *  `payVariableMana` (`admitVariablePayment`). */
function variablePaymentAssertion(
    op: EffectOp,
    scenario: Scenario,
    pre: GameState
): Assertion | null {
    if (op.op !== "payVariableMana") return null;
    const amount = scenario.variablePayments?.[op.bind];
    if (amount === undefined) return null;
    const pid = assertionPlayerId(op.player);
    const pool = (p: Pick<PlayerState, "manaPool">) =>
        Object.values(p.manaPool).reduce((sum, n) => sum + (n ?? 0), 0);
    const before = pool(findPlayer(pre, pid));
    return {
        label: `payVariableMana pays ${amount} out of ${pid}'s pool`,
        check: (post) => {
            const after = pool(findPlayer(post, pid));
            return {
                ok: before - after === amount,
                detail: `pool ${before} → ${after}`,
            };
        },
    };
}

/** The skip a `sacrifice` the generator does not model raises. Spelled once:
 *  `smokeSkipForm` hashes the reason, so a golden fixture's form names it. */
const SACRIFICE_SKIP_REASON = `Op "sacrifice" consumes a choice binding — covered by the card's own suspension/resume tests`;

/** The op-covered skip every `becomeCopy` form the canned run cannot observe
 *  raises. Spelled once, and never reworded: `smokeSkipForm` hashes the
 *  reason, so a golden fixture's form names it. */
const BECOME_COPY_SKIP_REASON = `Op "becomeCopy" copies one runtime permanent onto another (identical canned fillers, phase-boundary revert) — covered by the Op's interpreter tests`;

/**
 * CR 707.2 — `becomeCopy` in the one form the canned run can observe: one of
 * its two objects is the ability's own seeded source, the other an announced
 * permanent slot ("this land becomes a copy of target artifact"). The source is
 * hydrated from the HOST's own kind and the slot from the generic filler, so
 * the two present different definitions, and the copy shows at resolution as
 * the recipient presenting the copied definition (the assertor reads it).
 *
 * Every other form raises the op-covered skip above, so `analyseOpFully` reads
 * its arguments back and a `$source` the site cannot seed stays card-dependent:
 * - two announced slots, or `$source` on both sides: the same object kind on
 *   both, so the copy changes nothing the assertion could tell apart;
 * - a `duration` (CR 611.2a): a timed copy records its own revert ledger, and
 *   the boundary that ends it is a phase the canned run never reaches — the
 *   Op's interpreter tests own it;
 * - an `except` clause (CR 707.9): the copy's copiable values are the source's
 *   AS MODIFIED, which the assertion would have to re-derive.
 */
function analyseBecomeCopy(
    op: Extract<EffectOp, { op: "becomeCopy" }>,
    req: Requirements
): void {
    // CR 607.2a / 611.2b — a linked exile pile the canned run never fills, or
    // an attachment duration it never sets up: the Op's interpreter tests.
    if ("exiledWithSource" in op.source || op.forAsLongAs !== undefined) {
        skipBecause(req, "op-own-tests", BECOME_COPY_SKIP_REASON);
        return;
    }
    const other = isSourceRef(op.target)
        ? op.source
        : isSourceRef(op.source)
          ? op.target
          : undefined;
    if (
        op.duration !== undefined ||
        op.except !== undefined ||
        seedableSource(req) === undefined ||
        other === undefined ||
        !("target" in other)
    ) {
        skipBecause(req, "op-own-tests", BECOME_COPY_SKIP_REASON);
        return;
    }
    recordSubject(req, op.target);
    recordSubject(req, op.source);
}

type AttachOp = Extract<EffectOp, { op: "attach" }>;

/** The code every `attach` form the canned scenario does not model still
 *  raises — the one the Op's former whole-Op skip carried (issue #11530), so
 *  a site that keeps skipping keeps the guard status it had. */
const ATTACH_SKIP_CODE = "unmodelled-object-or-zone";

/**
 * CR 702.6a / 701.3a (issue #11530) — Equip's shape: "attach this permanent
 * to target creature you control". Modelled: the announced slot's filler
 * creature is seeded on the CASTER's battlefield, the only side the
 * requirement admits; the source is seeded as the host's own kind; the
 * assertor reads the source's `attachedTo` after resolution.
 *
 * Every other form keeps a skip:
 * - an explicit `attachment` (issue #3248) — the attached object is not
 *   `$source`;
 * - a `ref` target (a reanimated card) — the object does not exist before
 *   the script runs — unless it names the one creature token the script itself
 *   created (`recordMadeToken`), which the assertor finds by its kind;
 * - a requirement whose controller is not "you", or unknown — nothing says
 *   which battlefield the creature may sit on;
 * - a host that is no Equipment, or an Equipment that is also a creature
 *   (CR 301.5c: only reconfigure lets it equip, and the seeded source
 *   carries no reconfigure static) — the attach would do nothing
 *   (CR 701.3b) or the SBA would undo it (CR 704.5n).
 */
function analyseAttach(op: AttachOp, req: Requirements): void {
    const skip = (why: string): void =>
        skipBecause(req, ATTACH_SKIP_CODE, `Op "attach" ${why}`);
    if (op.attachment !== undefined) {
        // "Attach target Equipment you control to up to one target creature
        // you control": both objects are announced, both seeded on the
        // caster's battlefield.
        if (
            req.host.site === "ability" &&
            req.host.announcesEquipmentThenCreature === true &&
            "target" in op.attachment &&
            op.attachment.target === 0 &&
            "target" in op.target &&
            op.target.target === 1
        ) {
            recordSlot(req, 0, "permanent");
            recordSlot(req, 1, "permanent");
            req.casterSlots.add(0).add(1);
            req.equipmentSlots.add(0);
            return;
        }
        skip(
            "attaches an object other than $source — the canned scenario seeds no second attachable object"
        );
        return;
    }
    const source = seedableSource(req);
    const equips =
        source !== undefined &&
        (source.subtypes ?? []).includes("Equipment") &&
        !source.types.includes("Creature");
    if (
        equips &&
        "ref" in op.target &&
        req.madeTokens.has(op.target.ref) &&
        holdsOnlyKeys(op, ["target"])
    ) {
        req.sourceSubject = true;
        return;
    }
    if (!("target" in op.target)) {
        skip(
            `attaches to ${JSON.stringify(op.target)} — an object the script itself names, not an announced slot the canned scenario seeds`
        );
        return;
    }
    if (req.announcedController !== "you") {
        skip(
            "targets a creature its host's requirement does not fix as the controller's — the canned scenario cannot tell which battlefield to seed it on"
        );
        return;
    }
    if (!equips) {
        skip(
            "attaches a $source that is no non-creature Equipment on the battlefield — the seeded source could not equip (CR 301.5c)"
        );
        return;
    }
    recordSlot(req, op.target.target, "permanent");
    req.casterSlots.add(op.target.target);
    req.sourceSubject = true;
}

/** CR 111.1 — records the binding of a top-level `createToken` that makes
 *  exactly one fixed-size creature under the caster's control, so a later
 *  `attach` to it names an object the assertor can find (`tokenMatcher`). */
function recordMadeToken(op: CreateTokenOp, req: Requirements): void {
    if (
        op.bind !== undefined &&
        req.topLevelOps.has(op) &&
        op.count === undefined &&
        op.controller === "controller" &&
        op.attachTo === undefined &&
        op.token.types.includes("Creature") &&
        typeof op.token.power === "number" &&
        typeof op.token.toughness === "number"
    )
        req.madeTokens.set(op.bind, op.token);
}

/** CR 701.3a — the source ends attached to the one token of the bound kind.
 *  Null when the binding names no recorded token. */
function attachToMadeTokenAssertion(
    ref: string,
    scenario: Scenario
): Assertion | null {
    const token = scenario.madeTokens?.[ref];
    const sourceId = scenario.sourcePermanentId;
    if (token === undefined || sourceId === undefined) return null;
    const isToken = tokenMatcher(token);
    return {
        label: `attach source ${sourceId} to the ${token.name} token ${ref}`,
        check: (post) => {
            const board = findPlayer(post, CASTER_ID).battlefield;
            const attachedTo = board.find((c) => c.id === sourceId)?.attachedTo;
            const made = board.filter(isToken);
            return {
                ok: made.length === 1 && attachedTo === made[0]!.id,
                detail: `attachedTo ${attachedTo}, matching tokens [${made.map((c) => c.id).join(", ")}]`,
            };
        },
    };
}

/** The counter a source that will come back transformed is seeded with: the
 *  object that returns is a new one, so it has none (CR 400.7). */
const TRANSFORM_WITNESS_COUNTER = "charge";

type SourceTransformOp = Extract<EffectOp, { op: "exileAndReturnTransformed" }>;

/**
 * CR 712.11a — "exile it, then return it to the battlefield transformed under
 * its owner's control": the one form the canned run reads back moves `$source`
 * itself, seeded with the host's OWN back face, when nothing else in the script
 * names the source (it comes back a new object, CR 400.7). True when it took the Op;
 * false leaves the Op's table skip.
 */
function analyseSourceTransform(
    op: SourceTransformOp,
    req: Requirements
): boolean {
    // `in` reads no field: the op/skip snapshot's bare stub stays a skip.
    if (!("target" in op) || !isSourceRef(op.target)) return false;
    if (!holdsOnlyKeys(op, ["target", "controller"])) return false;
    if (op.controller !== undefined && op.controller !== "controller")
        return false;
    if (!req.topLevelOps.has(op) || req.sourceRefCount !== 1) return false;
    if (seedableSource(req)?.backFace === undefined) return false;
    req.sourceTransform = op;
    req.sourceSubject = true;
    return true;
}

/** A count set or sweep sized on boards the source leaves and re-enters as
 *  another kind would be a guess: it raises the skip the Op's own argument
 *  walk gives a `$source` it does not model. */
function settleSourceTransform(req: Requirements): void {
    const op = req.sourceTransform;
    if (
        op === undefined ||
        (req.sweeps.length === 0 && req.countSets.length === 0)
    )
        return;
    req.skips.push({
        code: "source-or-each-subject",
        reason: `Op "${op.op}" acts on $source — covered by the card's own per-card test`,
        op,
    });
}

/** The source is on its owner's battlefield as a new object showing its back
 *  face: that face's type line and printed size, no seeded counter. Null for any other Op. */
function sourceTransformAssertion(
    op: EffectOp,
    scenario: Scenario
): Assertion | null {
    const back = scenario.sourceSpec?.backFace;
    const sourceId = scenario.sourcePermanentId;
    if (
        op.op !== "exileAndReturnTransformed" ||
        back === undefined ||
        sourceId === undefined
    )
        return null;
    return {
        label: `source ${sourceId} returns transformed as "${back.name}"`,
        check: (post) => {
            const card = findPlayer(post, CASTER_ID).battlefield.find(
                (c) => c.id === sourceId
            );
            return {
                ok:
                    card?.transformed === true &&
                    (card.counters?.[TRANSFORM_WITNESS_COUNTER] ?? 0) === 0 &&
                    sameMembers(card.types, back.types) &&
                    sameMembers(card.subtypes, back.subtypes ?? []) &&
                    card.power === back.power &&
                    card.toughness === back.toughness,
                detail: `transformed ${card?.transformed}, ${card?.types.join(" ")} ${card?.power}/${card?.toughness}`,
            };
        },
    };
}

type CreateTokenCopyOp = Extract<EffectOp, { op: "createTokenCopy" }>;

/**
 * CR 707.2 — "create a token that's a copy of it": the one form the canned run
 * reads back copies `$source`, a creature permanent the scenario seeds, once,
 * under the controller, excepting at most its base power and toughness. True
 * when it took the Op; false leaves the Op's table skip.
 */
function analyseSourceTokenCopy(
    op: CreateTokenCopyOp,
    req: Requirements
): boolean {
    // `in` reads no field: the op/skip snapshot's bare stub stays a skip.
    if (!("source" in op) || !("ref" in op.source)) return false;
    if (op.source.ref !== "$source" || op.controller !== "controller")
        return false;
    if (!holdsOnlyKeys(op, ["source", "controller", "except"])) return false;
    if (
        op.except !== undefined &&
        !holdsOnlyKeys(op.except, ["basePower", "baseToughness"])
    )
        return false;
    if (seedableSource(req)?.types.includes("Creature") !== true) return false;
    // CR 603.10a — a self-death trigger copies the source's last-known values,
    // yet its host reads as on the battlefield here: only an enters trigger or
    // an activated ability (no firing event) has a live source to copy.
    if (
        req.host.site === "ability" &&
        req.host.triggerEvents?.some((e) => e !== "PERMANENT_ENTERED") === true
    )
        return false;
    req.sourceSubject = true;
    return true;
}

type SelectAtRandomOp = Extract<EffectOp, { op: "selectAtRandom" }>;
type MoveZoneOp = Extract<EffectOp, { op: "moveZone" }>;

/** The skip every `selectAtRandom` the canned run cannot force raises. Spelled
 *  once, and never reworded: `smokeSkipForm` hashes the reason. */
const SELECT_AT_RANDOM_SKIP = {
    code: "randomness",
    reason: `Op "selectAtRandom" binds a random subset of a zone pool and moves nothing — covered by the Op's interpreter tests`,
} as const;

/** The skip every `moveZone` form the canned run does not model raises — the
 *  outcome of a bounce, a reanimation or an exile-from-graveyard depends on
 *  the zone the object starts in, which an announced slot or a binding does
 *  not tell the planner. Spelled once, and never reworded: `smokeSkipForm`
 *  hashes the reason, so a golden fixture's form names it. */
const MOVE_ZONE_SKIP = {
    code: "unmodelled-object-or-zone",
    reason: `Op "moveZone" changes zones on an object/zone the canned generator does not model — covered by the card's own per-card test`,
} as const;

/** What an announced target slot holds in the canned scenario. */
type SlotKind = "player" | "permanent" | "graveyard-card" | "spell";

/** The zone a host's announced requirement puts its object in — the two zones
 *  `TargetRequirement.zone` names. */
export type AnnouncedSlotZone =
    | "battlefield"
    | "graveyard"
    | "battlefield-first-group";

/** CR 115.1 / 601.2c — where the object an announced slot names IS: on the
 *  battlefield unless the requirement says it is a card in a graveyard. The
 *  caller passes the HOST's requirement (the spell's, the ability's); with no
 *  requirement at all there is no announced object to place, so the answer
 *  is undefined and every announced-slot `moveZone` stays a skip. So it is
 *  for a requirement that can name no permanent (a player, a spell on the
 *  stack), and for a host announcing more than one target group: the zone is
 *  read off the first group only, which says nothing about a later slot. */
/** The card types a host's ONE announced requirement names ("X target
 *  artifacts and/or creatures"), or undefined for a requirement naming no card
 *  type (a player, "any", a spell) or a host announcing more than one. */
export function announcedTargetTypes(
    requirement: TargetRequirement | undefined,
    additional: readonly TargetRequirement[] | undefined
): readonly string[] | undefined {
    if (requirement === undefined || (additional?.length ?? 0) > 0)
        return undefined;
    const types = asList<string>(requirement.type as string | string[]);
    return types.length > 0 &&
        types.every((t) => (PERMANENT_TYPES as readonly string[]).includes(t))
        ? types
        : undefined;
}

export function announcedSlotZone(
    requirement: Pick<TargetRequirement, "zone" | "type"> | undefined,
    additionalGroups?: readonly unknown[]
): AnnouncedSlotZone | undefined {
    if (requirement === undefined) return undefined;
    const types: readonly string[] = [requirement.type].flat();
    if (types.every((type) => type === "player" || type === "spell"))
        return undefined;
    const zone = requirement.zone ?? "battlefield";
    // CR 601.2c — a host announcing several groups places only its FIRST
    // group's object: slot 0 sits on the battlefield, a later slot says
    // nothing (`isModelledSlotMove`'s caller keeps those a skip).
    if (additionalGroups !== undefined && additionalGroups.length > 0) {
        if (zone === "battlefield") return "battlefield-first-group";
        // Every group naming a graveyard card places one there, whichever slot
        // a `moveZone` reads (CR 601.2c: each group announces its own target).
        return (
            additionalGroups as readonly Pick<TargetRequirement, "zone">[]
        ).every((group) => group.zone === "graveyard")
            ? zone
            : undefined;
    }
    return zone;
}

/** CR 115.1a — the host's ONE announced requirement when it names only a spell
 *  on the stack ("counter target spell"), else undefined: a requirement that
 *  also admits a permanent or a player, or a host announcing more than one
 *  group, says nothing certain about what slot 0 holds. */
export function announcedSpellRequirement(
    requirement: TargetRequirement | undefined,
    additionalGroups?: readonly unknown[]
): TargetRequirement | undefined {
    if (requirement === undefined) return undefined;
    if (additionalGroups !== undefined && additionalGroups.length > 0)
        return undefined;
    const types: readonly string[] = [requirement.type].flat();
    return types.every((type) => type === "spell") ? requirement : undefined;
}

/** CR 115.1 — whose permanent the host's ONE announced requirement admits
 *  ("target creature YOU control", CR 702.6a), or undefined for a requirement
 *  that names no controller or a host announcing more than one group: then
 *  nothing says which battlefield slot 0 may sit on, and an Op that needs to
 *  know (`attach`) stays a skip. */
export function announcedSlotController(
    requirement: TargetRequirement | undefined,
    additionalGroups?: readonly unknown[]
): TargetRequirement["controller"] | undefined {
    if (requirement === undefined) return undefined;
    if (additionalGroups !== undefined && additionalGroups.length > 0)
        return undefined;
    return requirement.controller;
}

type CounterOp = Extract<EffectOp, { op: "counter" }>;

/** A `counter` the canned scenario cannot aim: an `$event` stack-object ref
 *  (a cast trigger that counters the spell it fired on announces no target)
 *  or a host whose requirement
 *  the caller did not pass. */
const COUNTER_SKIP: ScenarioSkipRow = {
    code: "unmodelled-object-or-zone",
    reason: `Op "counter" targets a spell on the stack — covered by the card's own resolution test`,
};

/** CR 701.6a — "counter target spell": the announced slot holds a spell the
 *  scenario seeds on the stack, one the host's own requirement admits
 *  (`stackSpellSeedFor`). `bind` only snapshots it for a later Op, whose own
 *  analysis decides whether it can read that; `bindSource` names a countered
 *  ABILITY's permanent (CR 113.7), which a seeded spell never has. */
function analyseCounter(op: CounterOp, req: Requirements): void {
    const spell = req.announcedSpell;
    if (!("target" in op.target) || spell === undefined) {
        skipBecause(req, COUNTER_SKIP.code, COUNTER_SKIP.reason);
        return;
    }
    if (op.bindSource !== undefined) {
        skipBecause(
            req,
            "unmodelled-object-or-zone",
            `Op "counter" binds the countered ability's source — the canned generator seeds a spell, never an ability`
        );
        return;
    }
    const seed = stackSpellSeedFor(spell);
    if ("unmodelled" in seed) {
        skipBecause(
            req,
            "unmodelled-object-or-zone",
            `Op "counter" cannot be aimed: ${seed.unmodelled}`
        );
        return;
    }
    req.stackSpellSeed = seed;
    recordSlot(req, op.target.target, "spell");
}

type SlotMoveZoneOp = MoveZoneOp & { target: { target: number } };

/** The destinations an announced-slot `moveZone` is modelled to, by the zone
 *  its object starts in. A battlefield permanent goes to a hand or a library
 *  through the LTB-aware primitives, and to exile or a graveyard nowhere: the
 *  executor refuses those (they are `exile` / `destroy`), so the canned run
 *  models them anyway and a script naming one fails rather than skipping. A
 *  graveyard card goes anywhere but back to its graveyard. */
const SLOT_MOVE_DESTINATIONS: Record<
    Exclude<AnnouncedSlotZone, "battlefield-first-group">,
    ReadonlySet<SlotMoveZoneOp["to"]>
> = {
    battlefield: new Set([
        "hand",
        "library",
        "library-top",
        "exile",
        "graveyard",
    ]),
    graveyard: new Set([
        "hand",
        "library",
        "library-top",
        "exile",
        "battlefield",
    ]),
};

/** The fields an announced-slot `moveZone` may carry for the canned run to
 *  model it, by starting zone. `bind` only names the moved object for a later
 *  Op (whose own analysis decides whether it can read it); `linkToSource`
 *  stamps a link no assertion reads. Anything else (`entersAs`, `attachTo`,
 *  `entersWithCounters`, `from`, `attacking`) keeps the Op's skip. */
const SLOT_MOVE_KEYS: Record<
    Exclude<AnnouncedSlotZone, "battlefield-first-group">,
    readonly string[]
> = {
    battlefield: ["target", "to", "bind", "position"],
    graveyard: ["target", "to", "bind", "controller", "tapped", "linkToSource"],
};

/** A library position the canned run can resolve without a runtime read: a
 *  literal slot, the bottom, or a literal count of cards above it. */
function isLiteralLibraryPosition(position: unknown): boolean {
    return (
        position === undefined ||
        position === "bottom" ||
        typeof position === "number" ||
        (typeof position === "object" &&
            position !== null &&
            holdsOnlyKeys(position, ["beneathTop"]) &&
            typeof (position as { beneathTop?: unknown }).beneathTop ===
                "number")
    );
}

/** The announced-slot `moveZone` the canned run models: "return target
 *  creature to its owner's hand", "put target permanent into its owner's
 *  library", "return target creature card from a graveyard to the
 *  battlefield", "exile target card from a graveyard" (CR 400.7). The slot's
 *  object is seeded in the zone the host's requirement names, and the
 *  assertion reads it in the destination. */
function isModelledSlotMove(
    op: MoveZoneOp,
    announced: AnnouncedSlotZone
): op is SlotMoveZoneOp {
    const zone =
        announced === "battlefield-first-group" ? "battlefield" : announced;
    if (!("target" in op) || typeof op.target !== "object") return false;
    if (!holdsOnlyKeys(op.target, ["target"]) || !("target" in op.target))
        return false;
    if (typeof op.target.target !== "number") return false;
    if (!holdsOnlyKeys(op, SLOT_MOVE_KEYS[zone])) return false;
    if (!SLOT_MOVE_DESTINATIONS[zone].has(op.to)) return false;
    const fields = op as {
        position?: unknown;
        controller?: unknown;
        tapped?: unknown;
        linkToSource?: unknown;
    };
    if (!isLiteralLibraryPosition(fields.position)) return false;
    if (
        fields.position !== undefined &&
        op.to !== "library" &&
        op.to !== "library-top"
    )
        return false;
    if (
        fields.controller !== undefined &&
        fields.controller !== "controller" &&
        fields.controller !== "opponent"
    )
        return false;
    if (
        (fields.controller !== undefined || fields.tapped !== undefined) &&
        op.to !== "battlefield"
    )
        return false;
    if (fields.linkToSource !== undefined && op.to !== "exile") return false;
    return true;
}

/** The literal characteristics a forced pick's pool is hydrated from — the
 *  two `countFillerId` can build a matching card for. */
interface RandomPickFilter {
    readonly type?: string | string[];
    readonly subtype?: string | string[];
}

/** A `selectAtRandom` the canned run can force, keyed in
 *  `Requirements.randomPicks` by its binding. */
interface RandomPick {
    readonly op: SelectAtRandomOp;
    readonly count: number;
    readonly filter: RandomPickFilter;
    /** Where the pick's skip would sit in `Requirements.skips`, so a pick that
     *  falls back to it keeps the order the script raised its skips in. */
    readonly skipAt: number;
    /** The `moveZone` that moves the picked cards, and its skip position. */
    movedBy?: { readonly op: MoveZoneOp; readonly skipAt: number };
}

/** The seeded pool of a forced pick: `count + 1` matching cards in the
 *  caster's graveyard, plus one that does not match when the pick filters. */
export interface SeededRandomPool {
    readonly ids: readonly string[];
    readonly count: number;
    readonly decoyId?: string;
}

/** The pick's filter when a seeded card can satisfy it — literal card types
 *  and subtypes only — or null. No filter is the empty filter. */
function randomPickFilter(
    filter: SelectAtRandomOp["filter"]
): RandomPickFilter | null {
    if (filter === undefined) return {};
    if (!holdsOnlyKeys(filter, ["type", "subtype"])) return null;
    const literal = (value: unknown): boolean =>
        value === undefined ||
        typeof value === "string" ||
        (Array.isArray(value) &&
            value.length > 0 &&
            value.every((entry) => typeof entry === "string"));
    const { type, subtype } = filter as { type?: unknown; subtype?: unknown };
    return literal(type) && literal(subtype)
        ? (filter as RandomPickFilter)
        : null;
}

/**
 * "Return a Zombie card at random from your graveyard to your hand"
 * (Ghoulraiser): a `selectAtRandom` over the controller's graveyard whose
 * picks a `moveZone` then moves (CR 608.2c — the pick, then the move). The
 * canned run forces it: the graveyard is seeded with `count + 1` cards that
 * match the filter, so whichever `count` the seeded PRNG draws, exactly that
 * many leave and one stays — the assertion reads the counts, never which card.
 * A card that does not match is seeded beside them when the pick filters, and
 * must stay.
 *
 * Every other form keeps the Op's skip: another zone or owner, a library
 * window, a computed count, a filter on a characteristic the seeded card does
 * not carry, or a second pick in the same script (two pools in one graveyard).
 * A pick nothing moves raises it too (`settleRandomPicks`): a binding is not
 * an outcome.
 */
function analyseSelectAtRandom(op: SelectAtRandomOp, req: Requirements): void {
    const filter = randomPickFilter(op.filter);
    if (
        op.zone !== "graveyard" ||
        (op.zoneOwnerId !== undefined && op.zoneOwnerId !== "controller") ||
        op.top !== undefined ||
        typeof op.count !== "number" ||
        op.count < 1 ||
        filter === null ||
        req.randomPicks.size > 0
    ) {
        skipBecause(
            req,
            SELECT_AT_RANDOM_SKIP.code,
            SELECT_AT_RANDOM_SKIP.reason
        );
        return;
    }
    req.randomPicks.set(op.bind, {
        op,
        count: op.count,
        filter,
        skipAt: req.skips.length,
    });
}

/** CR 400.7 — `moveZone` in the forms the canned run models: the picks of a
 *  forced `selectAtRandom` (`analyseSelectAtRandom`) moved from the
 *  controller's graveyard to their hand, the picks of an answered zone-card
 *  choice (`analyseZonePickMove`), and an announced slot's object moved
 *  out of the zone the host's requirement names (`isModelledSlotMove`). Every
 *  other form keeps the Op's skip. */
function analyseMoveZone(op: MoveZoneOp, req: Requirements): void {
    if (
        "target" in op &&
        typeof op.target === "object" &&
        "ref" in op.target &&
        isSourceRef(op.target) &&
        op.bind !== undefined
    )
        req.sourceMoveBindings.add(op.bind);
    if (analyseZonePickMove(op, req)) return;
    if (isMilledPickMove(op, req)) {
        skipBecause(
            req,
            MILLED_PICK_MOVE_SKIP.code,
            MILLED_PICK_MOVE_SKIP.reason
        );
        return;
    }
    const pick =
        op.to === "hand" && "cards" in op && "ref" in op.cards
            ? req.randomPicks.get(op.cards.ref)
            : undefined;
    if (
        pick !== undefined &&
        pick.movedBy === undefined &&
        "cards" in op &&
        op.from === "graveyard" &&
        op.player === "controller" &&
        holdsOnlyKeys(op, ["cards", "player", "from", "to"])
    ) {
        pick.movedBy = { op, skipAt: req.skips.length };
        return;
    }
    const zone = req.slotZone;
    if (
        zone !== undefined &&
        isModelledSlotMove(op, zone) &&
        // a later group's slot is not the one `slotZone` places
        (zone !== "battlefield-first-group" || op.target.target === 0)
    ) {
        const slot = op.target.target;
        recordSlot(
            req,
            slot,
            zone === "graveyard" ? "graveyard-card" : "permanent"
        );
        req.movedSlots.set(slot, op);
        if (
            zone === "graveyard" &&
            op.to === "battlefield" &&
            typeof op.bind === "string"
        )
            req.returnedSlotBindings.set(op.bind, slot);
        return;
    }
    if (analyseSourceMove(op, req)) return;
    if (analyseGraveyardExile(op, req)) return;
    const sweep = graveyardSweepPlan(op);
    if (sweep !== null) {
        if (req.sweepsRun) req.sweeps.push(sweep);
        else
            skipBecause(
                req,
                "op-own-tests",
                `Op "moveZone" sweeps a graveyard the canned run seeds — its shape is proven where it runs`
            );
        return;
    }
    skipBecause(req, MOVE_ZONE_SKIP.code, MOVE_ZONE_SKIP.reason);
}

/** The `$source` moves the canned run models, by the zone the source is in
 *  at resolution: the fields each may carry and where it may go. A
 *  battlefield source goes to its owner's hand or library through the
 *  LTB-aware primitives (exile and the graveyard are `exile` / `sacrifice`);
 *  a graveyard source returns to the battlefield or its owner's hand; a hand
 *  source goes to the battlefield, the one destination the executor takes a
 *  hand card to, and only when the script declares `from: "hand"`. `bind`
 *  is left out: it names the moved object for a later Op, which would read a
 *  new object (CR 400.7). Anything else (`entersAs`, `attachTo`,
 *  `controller`, `attacking`) keeps the Op's skip. */
const SOURCE_MOVE_SHAPES: Record<
    "battlefield" | SmokeSourceZone,
    {
        readonly keys: readonly string[];
        readonly to: ReadonlySet<MoveZoneOp["to"]>;
    }
> = {
    battlefield: {
        keys: ["target", "to", "position"],
        to: new Set(["hand", "library", "library-top"]),
    },
    graveyard: {
        keys: ["target", "to", "from", "tapped"],
        to: new Set(["hand", "battlefield", "exile"]),
    },
    hand: {
        keys: ["target", "to", "from", "tapped"],
        to: new Set(["battlefield"]),
    },
};

/** CR 400.7 — "return this card to its owner's hand", "put this artifact on
 *  top of its owner's library", "return this card from your graveyard to the
 *  battlefield", "put this card from your hand onto the battlefield": a
 *  `moveZone` of `$source` itself, at a host whose source the canned run
 *  seeds (`seededSourceZone`). The assertion reads the card in
 *  its destination. Whether anything else reads the moved source is settled
 *  once the whole script is read (`settleSourceMove`). False for any other
 *  form, which keeps `analyseMoveZone`'s own walk. */
function analyseSourceMove(op: MoveZoneOp, req: Requirements): boolean {
    if (!("target" in op) || typeof op.target !== "object") return false;
    if (!("ref" in op.target) || !isSourceRef(op.target)) return false;
    if (!holdsOnlyKeys(op.target, ["ref"])) return false;
    const zone = seededSourceZone(req);
    if (zone === undefined) return false;
    const shape = SOURCE_MOVE_SHAPES[zone];
    if (!holdsOnlyKeys(op, shape.keys) || !shape.to.has(op.to)) return false;
    const fields = op as {
        position?: unknown;
        from?: unknown;
        tapped?: unknown;
    };
    // A literal slot or the bottom: the slot the assertion reads it at.
    if (
        fields.position !== undefined &&
        (op.to !== "library" ||
            (fields.position !== "bottom" &&
                typeof fields.position !== "number"))
    )
        return false;
    // The executor follows `$source` into a graveyard unasked, into a hand
    // only where the script declares it.
    if (fields.from !== zone && (zone === "hand" || fields.from !== undefined))
        return false;
    if (
        fields.tapped !== undefined &&
        (op.to !== "battlefield" || typeof fields.tapped !== "boolean")
    )
        return false;
    // One stack item moves its source once; a second move of it follows a
    // new object (CR 400.7).
    if (req.movedSource !== undefined) return false;
    req.movedSource = op;
    if (zone === "battlefield") req.sourceSubject = true;
    return true;
}

/**
 * A `$source` move is modelled only where its prediction is a fact about the
 * move alone: nothing else in the script names `$source` (an Op acting on it
 * after the move would act on a new object, CR 400.7, which the canned
 * prediction does not follow — and one before it is not this form's to
 * prove), and no count set, sweep or hand count is sized on boards the moved
 * card enters or leaves. A source moved out of its owner's hand is modelled
 * only as the whole script: every other hand Op (a draw, a random discard, a
 * pick) predicts its outcome from the seeded hand, which would hold it.
 * Either case keeps the Op's own skip.
 */
function settleSourceMove(req: Requirements): void {
    const op = req.movedSource;
    if (op === undefined) return;
    if (
        req.sourceRefCount <= 1 &&
        (seededSourceZone(req) !== "hand" || req.scriptLength === 1) &&
        req.sweeps.length === 0 &&
        req.countSets.length === 0 &&
        req.handCounts.length === 0
    )
        return;
    req.skips.push({
        code: MOVE_ZONE_SKIP.code,
        reason: MOVE_ZONE_SKIP.reason,
        op,
    });
}

/** How many places in `node` name the ability's source: a `$source` ref or a
 *  `$source.<field>` read, at any depth. */
function countSourceRefs(node: unknown): number {
    if (typeof node === "string")
        return node === "$source" || node.startsWith("$source.") ? 1 : 0;
    if (Array.isArray(node))
        return node.reduce<number>((n, child) => n + countSourceRefs(child), 0);
    if (typeof node !== "object" || node === null) return 0;
    return Object.values(node).reduce<number>(
        (n, child) => n + countSourceRefs(child),
        0
    );
}

/** CR 400.7 — "exile all cards that are black or red from <a player's>
 *  graveyard": a filter-only `moveZone` out of ONE graveyard into exile is a
 *  sweep over the cards its filter fixes. It is seeded like a `forEach` over
 *  permanents — members, one bystander per filter clause, and the scoped-out
 *  graveyard holding the same members as bystanders — in graveyards instead
 *  of on boards. Null for any other `moveZone` shape. */
function graveyardSweepPlan(op: MoveZoneOp): SweepPlan | null {
    if (!("fromZones" in op) || !("filter" in op)) return null;
    if (!holdsOnlyKeys(op, ["player", "fromZones", "filter", "to"]))
        return null;
    if (op.fromZones.length !== 1 || op.fromZones[0] !== "graveyard")
        return null;
    if (op.to !== "exile") return null;
    if (op.player !== "controller" && op.player !== "opponent") return null;
    const specs = sweepFilterSpecs(op.filter);
    if (specs === null) return null;
    const seat = op.player === "controller" ? CASTER_ID : OPPONENT_ID;
    return {
        op,
        outcome: { kind: "exile" },
        seats: sweepSeats({ set: "permanents", specs, seats: [seat] }, null),
        excludesSource: false,
    };
}

/** The skip every `choice` the canned run cannot answer raises. Spelled once,
 *  and never reworded: `smokeSkipForm` hashes the reason. */
const CHOICE_SKIP: ScenarioSkipRow = {
    code: "suspends-for-input",
    reason: `Op "choice" suspends for player input — covered by the Op's own suspension/resume tests`,
};

/** The skip every `discard` the canned run does not model raises: the picks
 *  of a choice it cannot answer, a hand filter, or the whole hand. Spelled
 *  once, and never reworded: `smokeSkipForm` hashes the reason. */
const DISCARD_SKIP: ScenarioSkipRow = {
    code: "choice-binding",
    reason: `Op "discard" consumes a choice binding, a hand filter, or discards the whole hand — covered by the card's own suspension/resume or per-card test`,
};

type ChoiceOp = Extract<EffectOp, { op: "choice" }>;
type DiscardOp = Extract<EffectOp, { op: "discard" }>;

/** A `choice(kind: "discard-hand")` paired with the `discard` of its picks,
 *  keyed in `Requirements.choiceDiscards` by its binding. */
interface ChoiceDiscard {
    readonly choice: ChoiceOp;
    readonly count: number;
    /** False when the canned run does not answer this choice: the chooser is
     *  a runtime ref, or another pick already took the script's one answer.
     *  The choice raised its skip at once; the discard of its picks names the
     *  ref as its blocker, or raises its own skip. */
    readonly modelled: boolean;
    /** Where the choice's skip would sit in `Requirements.skips`. */
    readonly skipAt: number;
    /** The `discard` of the picks, and its skip position. */
    discardedBy?: { readonly op: DiscardOp; readonly skipAt: number };
}

/** The seeded candidates of an answered pick — the chooser's hand for a
 *  discard pick, their battlefield for a permanent pick: `count + 1` filler
 *  cards, of which the canned answer is the last `count`. */
export interface SeededChoiceAnswer {
    readonly playerId: string;
    readonly candidateIds: readonly string[];
    readonly picks: readonly string[];
    /** True for a hand-discard pick: its picks leave the chooser's hand, which
     *  a `draw` by the same player must account for. */
    readonly discardsFromHand?: true;
    /** True when the answer stands only if the engine offers exactly
     *  `candidateIds`: a pick from among the milled cards
     *  (`analyseMilledZonePick`), which a pick over the whole graveyard would
     *  widen. Otherwise the choice stays pending, and the move's assertion
     *  reads that. */
    readonly exactCandidates?: true;
    /** The seat the engine must ask for the answer to stand, where the script
     *  names a chooser the pick itself does not give away (`planAuraReturn`);
     *  otherwise the choice stays pending. `playerId` cannot say it: for a
     *  pick out of another player's zone it is the zone's owner. */
    readonly askedOf?: string;
}

/**
 * "Defending player discards a card" (CR 701.9b — the affected player chooses
 * which, CR 608.2d — while the effect applies): a `choice(kind:
 * "discard-hand")` over the chooser's own hand for a literal count, whose
 * picks a `discard` by the same player then moves (CR 701.9a). The canned run
 * answers it: the chooser's hand is seeded with `count + 1` fillers, and the
 * caller submits the last `count` through the real submit path when the
 * resolution suspends (`scenario.choiceAnswers`). So the discard's assertion
 * reads exactly which cards left: the answered ones in the graveyard, the one
 * left over still in hand.
 *
 * Every other `choice` keeps the Op's skip: another zone or kind, a computed or
 * ranged count, a filter, a different zone owner, a second pick in the script.
 * A runtime-ref chooser keeps it too, but is recorded, so a discard of its
 * picks names the ref rather than the binding as what holds it.
 */
function analyseChoice(op: ChoiceOp, req: Requirements): void {
    if (op.kind === "pick-source") req.pickSourceBindings.add(op.bind);
    if (isMilledPickChoice(op, req)) {
        req.milledPickBindings.add(op.bind);
        if (analyseMilledZonePick(op, req)) return;
        skipBecause(
            req,
            MILLED_PICK_CHOICE_SKIP.code,
            MILLED_PICK_CHOICE_SKIP.reason
        );
        return;
    }
    if (analyseZonePick(op, req)) return;
    const permanentCount = permanentPickCount(op, req);
    if (permanentCount !== null) {
        analysePlayer(op.player, req, false);
        req.choicePermanents.set(op.bind, {
            choice: op,
            count: permanentCount,
            type: permanentPickType(op.filter)!,
            skipAt: req.skips.length,
        });
        return;
    }
    const pairable =
        (op.kind === "discard-hand" || op.kind === "choose-hand-card") &&
        op.zone === "hand" &&
        typeof op.count === "number" &&
        Number.isInteger(op.count) &&
        op.count >= 1 &&
        holdsOnlyKeys(op, [
            "kind",
            "player",
            "zone",
            "count",
            "prompt",
            "bind",
        ]);
    const modelled =
        pairable &&
        resolveScenarioPlayer(op.player, req) !== "ref" &&
        ![...req.choiceDiscards.values()].some((pick) => pick.modelled);
    if (!modelled) skipBecause(req, CHOICE_SKIP.code, CHOICE_SKIP.reason);
    if (!pairable) return;
    if (modelled) analysePlayer(op.player, req, false);
    req.choiceDiscards.set(op.bind, {
        choice: op,
        count: op.count as number,
        modelled,
        skipAt: req.skips.length,
    });
}

/** CR 701.9a — a `choose-hand-card` pick that only a `discard` reads is a hand
 *  discard pick, not a zone pick for a `moveZone` to move: the compiler reads
 *  "discard a card" into that form (`choose-hand-card` + `discard`), and
 *  `analyseZonePick` claimed it before the discard was seen. Hands it back to
 *  `analyseChoice`'s paired form, at the position its skip would have had,
 *  when that form would model it; otherwise the zone pick stands and settles
 *  (and skips) as before. */
function reclaimHandPickForDiscard(op: DiscardOp, req: Requirements): void {
    if (op.cards === undefined) return;
    const bind = op.cards.ref;
    const pick = req.zonePicks.get(bind);
    if (
        pick === undefined ||
        pick.zone !== "hand" ||
        pick.movedBy !== undefined ||
        pick.reads !== 1 ||
        pick.deferred.length > 0 ||
        pick.sizedBy !== undefined ||
        Object.keys(pick.filter).length > 0 ||
        typeof pick.choice.count !== "number" ||
        !Number.isInteger(pick.choice.count) ||
        pick.choice.count < 1 ||
        resolveScenarioPlayer(pick.choice.player, req) === "ref" ||
        [...req.choiceDiscards.values()].some((other) => other.modelled)
    )
        return;
    req.zonePicks.delete(bind);
    analysePlayer(pick.choice.player, req, false);
    req.choiceDiscards.set(bind, {
        choice: pick.choice,
        count: pick.choice.count,
        modelled: true,
        skipAt: pick.skipAt,
    });
}

/** CR 701.9a — `discard` in the one form the canned run models: the picks of
 *  a recorded discard choice (`analyseChoice`), by the player who chose them.
 *  Every other form keeps the Op's skip. */
function analyseDiscard(op: DiscardOp, req: Requirements): void {
    reclaimHandPickForDiscard(op, req);
    const pick =
        op.cards === undefined
            ? undefined
            : req.choiceDiscards.get(op.cards.ref);
    if (
        pick === undefined ||
        pick.discardedBy !== undefined ||
        !holdsOnlyKeys(op, ["player", "cards"]) ||
        JSON.stringify(op.player) !== JSON.stringify(pick.choice.player)
    ) {
        skipBecause(req, DISCARD_SKIP.code, DISCARD_SKIP.reason);
        return;
    }
    pick.discardedBy = { op, skipAt: req.skips.length };
    if (pick.modelled) return;
    // The binding is the shape the run answers; what holds this pair is the
    // chooser, a runtime ref the canned scenario does not resolve.
    if (resolveScenarioPlayer(op.player, req) === "ref")
        analysePlayer(op.player, req, false);
    else skipBecause(req, DISCARD_SKIP.code, DISCARD_SKIP.reason);
}

/** Whether another part of the script changes the chooser's hand or reads
 *  their graveyard, so the seeded hand is no longer what the discard sees or
 *  the predicted delta is no longer the only one: a random discard, a
 *  redirected graveyard, a count set over a hand or graveyard, a forced pick
 *  over the caster's graveyard. A DRAW is not one (CR 121.1 then CR 701.9a —
 *  "draw a card, then discard a card"): the canned answer names seeded filler
 *  cards, so the drawn ones are only ever kept, and the `draw` and `discard`
 *  assertors each account for the other's delta. */
function chooserHandTouchedElsewhere(
    req: Requirements,
    playerId: string
): boolean {
    return (
        req.discardingPlayers.has(playerId) ||
        req.redirectedPlayers.has(playerId) ||
        req.countSets.some(
            (spec) => spec.zone === "hand" || spec.zone === "graveyard"
        ) ||
        (playerId === CASTER_ID && req.randomPicks.size > 0)
    );
}

/** Settles the script's discard picks once every Op is read: a modelled pick
 *  nothing discards, or whose chooser's hand another part of the script
 *  touches, raises the choice's skip (and its discard's) at the position it
 *  would have had. An unmodelled pick already raised its own. */
function settleChoiceDiscards(req: Requirements): void {
    if (req.choiceDiscards.size === 0) return;
    const raised: SmokeSkip[][] = [];
    req.choiceDiscards.forEach((pick, bind) => {
        if (
            pick.modelled &&
            pick.discardedBy !== undefined &&
            !chooserHandTouchedElsewhere(
                req,
                assertionPlayerId(pick.choice.player)
            )
        )
            return;
        req.choiceDiscards.delete(bind);
        if (!pick.modelled) return;
        raised[pick.skipAt] = (raised[pick.skipAt] ?? []).concat([
            { ...CHOICE_SKIP, op: pick.choice },
        ]);
        if (pick.discardedBy === undefined) return;
        const at = pick.discardedBy.skipAt;
        raised[at] = (raised[at] ?? []).concat([
            { ...DISCARD_SKIP, op: pick.discardedBy.op },
        ]);
    });
    // Later positions first, so an earlier insertion point stays valid.
    for (let at = raised.length - 1; at >= 0; at--)
        if (raised[at] !== undefined) req.skips.splice(at, 0, ...raised[at]!);
}

/** "If you sacrifice an Island this way": a script whose `if` asks what its own
 *  pick was. `subtype` is the one the candidates carry in the branch world
 *  where the answer is yes; absent, they carry the filler's. */
interface AskedPick {
    readonly subtype?: string | undefined;
}

/** A `choice(kind: "choose-permanents")` the canned run answers, keyed in
 *  `Requirements.choicePermanents` by its binding. */
interface ChoicePermanentPick {
    readonly choice: ChoiceOp;
    /** The seat that picks, for one seat's pick of a players `forEach`
     *  (`analyseEachPlayerPermanentPick`); absent, the choice's own player. */
    readonly playerId?: string;
    /** The skips the construct raises when no pick is modelled, raised in
     *  place of the choice's and its action's own if the pick fails to
     *  settle; held by the first seat of a players `forEach` only, the other
     *  seats carry an empty list. */
    readonly fallback?: readonly SmokeSkip[];
    /** How many permanents the canned answer picks. */
    readonly count: number;
    /** The card type the seeded candidates carry: the filter's, else the
     *  filler's own (a creature). */
    readonly type: PermanentPickType;
    /** Where the choice's skip would sit in `Requirements.skips`. */
    readonly skipAt: number;
    /** The Op acting on the picks — a `forEach` over the binding or a
     *  `sacrifice` of it — the zone it leaves them in, the skip it raises if
     *  the pick fails to settle, and that skip's position. */
    actedBy?: {
        readonly op: ForEachOp | SacrificeOp;
        readonly outcome: PickOutcome;
        readonly skip: ScenarioSkipRow;
        readonly skipAt: number;
    };
}

/** The card types a seeded permanent pick's candidates can be built as: the
 *  permanent types (`PERMANENT_TYPES`) a bare card of that type survives on
 *  the battlefield as — no loyalty or defense for a state-based action to read
 *  (CR 704.5i, CR 704.5v). */
const PERMANENT_PICK_TYPES = [
    "Creature",
    "Artifact",
    "Enchantment",
    "Land",
] as const;

type PermanentPickType = (typeof PERMANENT_PICK_TYPES)[number];

/** The card type a permanent pick's filter admits candidates of: an
 *  unfiltered pick's is the filler's (a creature), a `{ type }` filter naming
 *  one permanent type its own, and a `{ type }` list ("an artifact or
 *  creature" — the interpreter admits a card of ANY listed type) the first
 *  listed one a candidate can be built as, either with or without
 *  `excludeSource`. Undefined for any other filter. */
function permanentPickType(
    filter: ChoiceOp["filter"]
): PermanentPickType | undefined {
    if (filter === undefined) return "Creature";
    // "A nontoken creature": every seeded candidate is a card, so the clause
    // admits them all and the rest of the filter decides.
    if ((filter as { isToken?: unknown }).isToken === false) {
        const { isToken: _nontoken, ...rest } = filter as Record<
            string,
            unknown
        >;
        return permanentPickType(rest as ChoiceOp["filter"]);
    }
    // "Other nonland permanents": the filler creature passes, and the source
    // is never among the seeded candidates.
    if (
        holdsOnlyKeys(filter, ["excludeType", "excludeSource"]) &&
        !asList<string>(
            filter.excludeType as string | string[] | undefined
        ).includes("Creature")
    )
        return "Creature";
    // "Another creature or artifact": `excludeSource` beside the type drops
    // only the source, never among the seeded candidates either.
    if (!holdsOnlyKeys(filter, ["type", "excludeSource"])) return undefined;
    const type = (filter as { type?: unknown }).type;
    const listed: readonly unknown[] = Array.isArray(type) ? type : [type];
    return listed.find((t): t is PermanentPickType =>
        PERMANENT_PICK_TYPES.some((candidate) => candidate === t)
    );
}

/** How many permanents the canned answer picks out of a pick's count, or
 *  null: an exact count that many, a literal `{ min, max }` range ("any
 *  number of lands") up to `ZONE_PICK_CAP` — never fewer than its `min`,
 *  never none. */
function literalPickCount(count: EffectChoiceCount): number | null {
    if (typeof count === "number")
        return Number.isInteger(count) && count >= 1 ? count : null;
    if (!isChoiceCountRange(count)) return null;
    const range = count as EffectChoiceCountRange;
    if (typeof range.min !== "number" || typeof range.max !== "number")
        return null;
    const answer = Math.min(range.max, ZONE_PICK_CAP);
    return answer >= 1 && answer >= range.min ? answer : null;
}

/** What a pick's `forEach` body does to each picked permanent, read back off
 *  the zone it leaves it in: exile (CR 406.2), destroy — its owner's
 *  graveyard (CR 701.8a) — or a return to its owner's hand. */
type PickOutcome = "exile" | "graveyard" | "hand";

/**
 * "Target opponent exiles a creature they control", "sacrifice any number of
 * lands" (CR 608.2d — the affected player chooses while the effect applies):
 * a `choice(kind: "choose-permanents")` or `"sacrifice-permanents"` over the chooser's
 * own battlefield (no `allControllers`) for a literal count or range (`literalPickCount`),
 * unfiltered or filtered to one permanent type (`permanentPickType`), whose
 * picks one `forEach` over the binding then exiles, destroys or returns to
 * hand, or one `sacrifice` of the binding puts into their owner's graveyard
 * (CR 701.21a).
 *
 * The canned run answers it as it answers a discard pick: the
 * chooser's battlefield is seeded with `count + 1` permanents of that type,
 * the last `count` are submitted, and the action's assertion reads that
 * exactly those left and the one left over stayed. Returns the answer's
 * count, or null.
 *
 * Every other such choice keeps the Op's skip, and a pick no
 * modelled action acts on raises it at settlement
 * (`settleChoicePermanents`).
 */
function permanentPickCount(op: ChoiceOp, req: Requirements): number | null {
    const count = literalPickCount(op.count);
    const modelled =
        (op.kind === "choose-permanents" ||
            op.kind === "sacrifice-permanents") &&
        op.zone === "battlefield" &&
        count !== null &&
        permanentPickType(op.filter) !== undefined &&
        holdsOnlyKeys(op, [
            "kind",
            "player",
            "zone",
            "filter",
            "count",
            "prompt",
            "bind",
        ]) &&
        !isEachRef(op.player) &&
        resolveScenarioPlayer(op.player, req) !== "ref" &&
        req.choicePermanents.size === 0 &&
        ![...req.choiceDiscards.values()].some((pick) => pick.modelled);
    return modelled ? count : null;
}

/** The outcome of a pick's `forEach` body, or null for a body the canned run
 *  does not read back: anything but ONE `exile` / `destroy` / `moveZone` to
 *  hand of `$each`, with no further argument. */
function pickBodyOutcome(op: ForEachOp): PickOutcome | null {
    if (op.effects.length !== 1 || !holdsOnlyKeys(op, ["select", "effects"]))
        return null;
    const body = op.effects[0]!;
    switch (body.op) {
        case "exile":
            return isEachRef(body.target) && holdsOnlyKeys(body, ["target"])
                ? "exile"
                : null;
        case "destroy":
            return isEachRef(body.target) && holdsOnlyKeys(body, ["target"])
                ? "graveyard"
                : null;
        case "moveZone":
            return "target" in body &&
                isEachRef(body.target) &&
                body.to === "hand" &&
                holdsOnlyKeys(body, ["target", "to"])
                ? "hand"
                : null;
        default:
            return null;
    }
}

/** A `forEach` over the binding of a recorded permanent pick, with a body
 *  `pickBodyOutcome` reads: the pick's action. True when it took the
 *  `forEach`; false leaves the construct to `analyseForEach`'s own walk. */
function analysePickAction(op: ForEachOp, req: Requirements): boolean {
    if (op.select.set !== "bound") return false;
    const pick = req.choicePermanents.get(op.select.ref);
    if (pick === undefined || pick.actedBy !== undefined) return false;
    const outcome = pickBodyOutcome(op);
    if (outcome === null) return false;
    pick.actedBy = {
        op,
        outcome,
        skip: FOR_EACH_UNMODELLED,
        skipAt: req.skips.length,
    };
    return true;
}

/** CR 701.21a — a `sacrifice` of a recorded permanent pick's binding
 *  ("sacrifice any number of lands"): each picked permanent goes from the
 *  battlefield to its owner's graveyard. A `bind` of the sacrificed permanent
 *  is taken only where an `if` the planner can decide reads it. True when it took the
 *  Op; false leaves it to the `sacrifice` case's own walk. */
function analysePickSacrifice(op: SacrificeOp, req: Requirements): boolean {
    if (
        op.permanents === undefined ||
        !("ref" in op.permanents) ||
        !holdsOnlyKeys(
            op,
            req.askedPick === undefined
                ? ["permanents"]
                : ["permanents", "bind"]
        )
    )
        return false;
    const pick = req.choicePermanents.get(op.permanents.ref);
    if (pick === undefined || pick.actedBy !== undefined) return false;
    pick.actedBy = {
        op,
        outcome: "graveyard",
        skip: { code: "choice-binding", reason: SACRIFICE_SKIP_REASON },
        skipAt: req.skips.length,
    };
    return true;
}

/** "Sacrifice ANOTHER creature": the pick never offers the ability's source, so
 *  a source seeded for a later Op is no candidate of it. */
function pickSparesSource({ choice }: ChoicePermanentPick): boolean {
    const filter = choice.filter as { excludeSource?: unknown } | undefined;
    return filter?.excludeSource === true;
}

/** Whether another part of the script seeds or moves a permanent the
 *  chooser's battlefield holds: a sweep, a permanent target slot, a seeded
 *  source the pick could take (`pickSparesSource`) or `$event` subject, a
 *  battlefield count set. The pick's candidates would then not be the seeded
 *  ones alone. */
function chooserBoardTouchedElsewhere(
    pick: ChoicePermanentPick,
    req: Requirements
): boolean {
    return (
        req.sweeps.length > 0 ||
        (req.sourceSubject && !pickSparesSource(pick)) ||
        req.eventSubject !== undefined ||
        [...req.targetSlots.values()].some((kind) => kind === "permanent") ||
        req.countSets.some((spec) => spec.zone === "battlefield")
    );
}

/** Settles the script's permanent picks once every Op is read: a pick no
 *  modelled `forEach` acts on, or whose chooser's board another part of the
 *  script touches, raises the choice's skip (and its `forEach`'s) at the
 *  position it would have had. */
function settleChoicePermanents(req: Requirements): void {
    if (req.choicePermanents.size === 0) return;
    const raised: SmokeSkip[][] = [];
    req.choicePermanents.forEach((pick, bind) => {
        if (
            pick.actedBy !== undefined &&
            !chooserBoardTouchedElsewhere(pick, req)
        )
            return;
        req.choicePermanents.delete(bind);
        if (pick.fallback !== undefined) {
            raised[pick.skipAt] = (raised[pick.skipAt] ?? []).concat(
                pick.fallback
            );
            return;
        }
        raised[pick.skipAt] = (raised[pick.skipAt] ?? []).concat([
            { ...CHOICE_SKIP, op: pick.choice },
        ]);
        if (pick.actedBy === undefined) return;
        const at = pick.actedBy.skipAt;
        raised[at] = (raised[at] ?? []).concat([
            { ...pick.actedBy.skip, op: pick.actedBy.op },
        ]);
    });
    // Later positions first, so an earlier insertion point stays valid.
    for (let at = raised.length - 1; at >= 0; at--)
        if (raised[at] !== undefined) req.skips.splice(at, 0, ...raised[at]!);
}

/** The skip every `libraryLook` the canned run does not model raises: a
 *  shuffle is a seeded-PRNG randomization (CR 701.24a) with no order to
 *  witness, a look a knowledge grant with no board outcome. Only the "then
 *  shuffle" of a library a modelled search took cards out of is read back
 *  (`analyseLibraryLook`). Spelled once, and never reworded: `smokeSkipForm`
 *  hashes the reason. */
const LIBRARY_LOOK_SKIP: ScenarioSkipRow = {
    code: "randomness",
    reason: `Op "libraryLook" shuffles a library (seeded-PRNG randomization) or privately looks at its top cards (a knowledge grant with no board outcome) — covered by the Op's interpreter tests`,
};

/** The zone each zone-card choice kind picks out of — the three kinds a later
 *  `moveZone` of their picks moves out of that zone. */
const ZONE_PICK_KINDS = {
    "search-library": "library",
    "choose-hand-card": "hand",
    "choose-graveyard-card": "graveyard",
} as const;

type ZonePickZone = (typeof ZONE_PICK_KINDS)[keyof typeof ZONE_PICK_KINDS];

/** How many cards the canned answer takes from a ranged count ("up to two",
 *  "any number"): more than one, so a mover of one card alone mispredicts. */
const ZONE_PICK_CAP = 2;

/** The filter clauses a seeded card can be built to pass and a decoy to fail:
 *  literal card types, subtypes, a supertype, and excluded card types — or an
 *  `any` list of such clauses, a card passing when one of them admits it. */
interface ZonePickFilter {
    readonly type?: string | readonly string[];
    readonly subtype?: string | readonly string[];
    readonly supertype?: string;
    readonly excludeType?: string | readonly string[];
    readonly any?: readonly ZonePickFilter[];
}

/** The characteristics a seeded zone-pick card is hydrated from. */
interface ZonePickCardSpec {
    readonly type: string;
    readonly subtype: string;
    readonly supertype?: string;
}

type CardsMoveZoneOp = Extract<MoveZoneOp, { cards: unknown }>;
type LibraryLookOp = Extract<EffectOp, { op: "libraryLook" }>;

/** A zone-card `choice` the canned run answers, keyed in
 *  `Requirements.zonePicks` by its binding. */
interface ChoiceZonePick {
    readonly choice: ChoiceOp;
    readonly zone: ZonePickZone;
    readonly playerId: string;
    /** How many cards the canned answer picks. */
    readonly answerCount: number;
    /** The permanent pick whose size caps this one (`setSize`). */
    readonly sizedBy?: string;
    readonly filter: ZonePickFilter;
    /** Where the choice's skip would sit in `Requirements.skips`. */
    readonly skipAt: number;
    /** How many Ops of the script read the binding: the mover alone, or the
     *  pick is another Op's too. */
    reads: number;
    /** The `moveZone` of the picks. */
    movedBy?: CardsMoveZoneOp;
    /** The "then shuffle" of a searched library. */
    shuffledBy?: LibraryLookOp;
    /** The skips the mover and the shuffle would have raised, in the order
     *  the script reads them — two can share one insertion point. */
    readonly deferred: SmokeSkip[][];
    /** The `mill` whose cards the pick is made from among
     *  (`analyseMilledZonePick`). */
    readonly milled?: PendingMill;
}

/** The seeded zone of an answered zone-card pick: the picks (the last
 *  `answerCount` of `answerCount + 1` matching cards), the matching card left
 *  over, and — when the pick filters — a card the filter refuses. */
export interface SeededZonePick {
    readonly playerId: string;
    readonly zone: ZonePickZone;
    readonly picks: readonly string[];
    readonly leftoverIds: readonly string[];
    readonly decoyId?: string;
    /** Where the `moveZone` puts the picks. */
    readonly to: CardsMoveZoneOp["to"];
    /** Whether the searched library is shuffled after the search. */
    readonly shuffled: boolean;
    /** A pick from among the cards a `mill` just put there
     *  (`analyseMilledZonePick`): every card the mill takes, top first, and
     *  the card the filter admits that sat in the graveyard before it. */
    readonly milled?: SeededMilledSet;
}

/** The seeded library top a milled pick's `mill` takes, and the earlier
 *  graveyard card the pick must not reach. */
export interface SeededMilledSet {
    /** The `mill`'s `bindAll`. */
    readonly bindAll: string;
    readonly ids: readonly string[];
    readonly priorId: string;
}

/** A literal filter value: a string or a non-empty string list. */
function isLiteralFilterValue(value: unknown): boolean {
    return (
        value === undefined ||
        typeof value === "string" ||
        (Array.isArray(value) &&
            value.length > 0 &&
            value.every((entry) => typeof entry === "string"))
    );
}

/** The card type a seeded matching card carries: the filter's first named
 *  type, else the first permanent type no `excludeType` clause refuses. */
function zonePickFillerType(filter: ZonePickFilter): string | undefined {
    const excluded = new Set(asList<string>(filter.excludeType));
    const named = asList<string>(filter.type);
    const candidates =
        named.length > 0
            ? named
            : ["Creature", "Artifact", "Enchantment", "Land"];
    return candidates.find((type) => !excluded.has(type));
}

/** The pick's filter when a seeded card can pass it and a decoy fail it —
 *  literal types, subtypes, a supertype, excluded types; or an `any` list of
 *  such clauses ("a basic land card or Planet card") none of which admits
 *  every card, with a decoy every clause refuses (`anyFilterDecoySpec`) — or
 *  null. No filter is the empty filter: every card in the zone is a
 *  candidate. */
function zonePickFilter(
    filter: EffectCardFilter | undefined
): ZonePickFilter | null {
    if (filter === undefined) return {};
    if ("any" in filter) {
        if (!holdsOnlyKeys(filter, ["any"]) || !Array.isArray(filter.any))
            return null;
        const clauses = filter.any.map(literalZonePickFilter);
        if (
            clauses.length === 0 ||
            clauses.some(
                (clause) => clause === null || Object.keys(clause).length === 0
            )
        )
            return null;
        const any = clauses as ZonePickFilter[];
        return anyFilterDecoySpec(any) === undefined ? null : { any };
    }
    return literalZonePickFilter(filter);
}

/** One literal clause set of a zone pick's filter (`zonePickFilter`), or
 *  null. */
function literalZonePickFilter(
    filter: EffectCardFilter
): ZonePickFilter | null {
    if (!holdsOnlyKeys(filter, ["type", "subtype", "supertype", "excludeType"]))
        return null;
    const fields = filter as Record<string, unknown>;
    if (
        !isLiteralFilterValue(fields.type) ||
        !isLiteralFilterValue(fields.subtype) ||
        !isLiteralFilterValue(fields.excludeType) ||
        (fields.supertype !== undefined && typeof fields.supertype !== "string")
    )
        return null;
    const zoneFilter = filter as ZonePickFilter;
    return zonePickFillerType(zoneFilter) === undefined ? null : zoneFilter;
}

/** How the canned answer sizes a pick: how many cards it takes, and the
 *  firing event's amount a computed ceiling reads (`eventAmountFor`). */
interface ZonePickSize {
    readonly answerCount: number;
    readonly eventAmount?: EventSubject;
    /** The permanent pick whose size the ceiling reads (`setSize`). */
    readonly sizedBy?: string;
}

/** How many cards the canned answer picks, or null: an exact count picks that
 *  many, a literal `{ min, max }` range up to `ZONE_PICK_CAP` (never fewer than
 *  its `min`, never none). A computed ceiling the scenario sizes is answered
 *  whole — a ceiling resolved any lower refuses the submit: the firing event's
 *  amount ("search for up to that many land cards", CR 120.3) at a host whose
 *  event the scenario builds, the X a seeded source was cast with ("search
 *  for up to X basic land cards", CR 107.3m), or the size of a recorded
 *  permanent pick (`setSize`, "sacrifice any number of lands, then search for
 *  up to that many") — the count its canned answer picks. Every other computed count
 *  sizes nothing. */
function zonePickSize(
    count: EffectChoiceCount,
    req: Requirements
): ZonePickSize | null {
    const literal = literalPickCount(count);
    if (literal !== null) return { answerCount: literal };
    if (!isChoiceCountRange(count)) return null;
    const range = count as EffectChoiceCountRange;
    if (typeof range.min !== "number" || typeof range.max === "number")
        return null;
    const ceiling = range.max;
    const sizedBy = permanentPickSized(ceiling, req);
    if (sizedBy !== undefined) {
        const answerCount = req.choicePermanents.get(sizedBy)!.count;
        return range.min > answerCount ? null : { answerCount, sizedBy };
    }
    if (
        "ref" in ceiling &&
        range.min <= SMOKE_CHOSEN_X &&
        readsSourceChosenX(req, ceiling.ref)
    )
        return { answerCount: SMOKE_CHOSEN_X };
    const eventAmount =
        "ref" in ceiling ? eventAmountFor(req, ceiling.ref) : undefined;
    if (eventAmount === undefined || range.min > SMOKE_EVENT_AMOUNT)
        return null;
    return { answerCount: SMOKE_EVENT_AMOUNT, eventAmount };
}

/** The binding of the recorded permanent pick a `setSize` ceiling reads
 *  (CR 608.2c — the later instruction reads the earlier one's result), or
 *  undefined for any other ceiling. */
function permanentPickSized(
    ceiling: unknown,
    req: Requirements
): string | undefined {
    if (
        typeof ceiling !== "object" ||
        ceiling === null ||
        !holdsOnlyKeys(ceiling, ["setSize"])
    )
        return undefined;
    const size = (ceiling as { setSize?: unknown }).setSize;
    if (
        typeof size !== "object" ||
        size === null ||
        !holdsOnlyKeys(size, ["of"])
    )
        return undefined;
    const of = (size as { of?: unknown }).of;
    if (typeof of !== "object" || of === null || !holdsOnlyKeys(of, ["ref"]))
        return undefined;
    const ref = (of as { ref?: unknown }).ref;
    return typeof ref === "string" && req.choicePermanents.has(ref)
        ? ref
        : undefined;
}

/**
 * "Search your library for a basic land card" (CR 701.23a — the searcher finds
 * a card matching the description), "put a Goblin permanent card from your
 * hand", "return a card from your graveyard": a `choice` of kind
 * `search-library`, `choose-hand-card` or `choose-graveyard-card` over the
 * chooser's own zone (CR 608.2d — chosen while the effect applies), for a
 * literal count — or one capped by the firing event's amount (`zonePickSize`)
 * — whose picks one `moveZone` of the same player then moves out of that zone
 * (CR 400.7). The canned run answers it as it answers a discard
 * pick: the zone is seeded with `answerCount + 1` cards the filter admits and
 * one it refuses, the last `answerCount` are submitted, and the `moveZone`
 * assertion reads that exactly those arrived and the rest stayed.
 *
 * Every other shape keeps the Op's skip: another kind, a zone owner other than
 * the chooser, a runtime chooser, a computed count the scenario cannot size, a
 * filter clause a seeded
 * card cannot be built to satisfy, candidates, categories, a second pick in
 * the script — and, at settlement (`settleZonePicks`), a pick nothing moves,
 * one another Op also reads, or one whose zones another part of the script
 * changes.
 */
function analyseZonePick(op: ChoiceOp, req: Requirements): boolean {
    if (!Object.prototype.hasOwnProperty.call(ZONE_PICK_KINDS, op.kind))
        return false;
    const zone = ZONE_PICK_KINDS[op.kind as keyof typeof ZONE_PICK_KINDS];
    if (op.zone !== zone) return false;
    if (
        !holdsOnlyKeys(op, [
            "kind",
            "player",
            "zoneOwnerId",
            "zone",
            "filter",
            "count",
            "prompt",
            "bind",
        ])
    )
        return false;
    if (op.player !== "controller" && op.player !== "opponent") return false;
    // CR 701.20a — a pick from another player's zone: only the controller's
    // pick from the announced player's hand, which the canned run seats as
    // the opponent.
    const owner = op.zoneOwnerId;
    if (
        owner !== undefined &&
        !(
            op.player === "controller" &&
            zone === "hand" &&
            typeof owner === "object" &&
            "target" in owner
        )
    )
        return false;
    const size = zonePickSize(op.count, req);
    const filter = zonePickFilter(op.filter);
    if (size === null || filter === null || req.zonePicks.size > 0)
        return false;
    if (size.eventAmount !== undefined)
        recordEventAmount(req, size.eventAmount);
    if (typeof owner === "object" && "target" in owner)
        recordSlot(req, owner.target, "player");
    req.zonePicks.set(op.bind, {
        choice: op,
        zone,
        playerId: assertionPlayerId(owner ?? op.player),
        answerCount: size.answerCount,
        ...(size.sizedBy === undefined ? {} : { sizedBy: size.sizedBy }),
        filter,
        skipAt: req.skips.length,
        reads: 0,
        deferred: [],
    });
    return true;
}

/**
 * CR 701.17a — "mill three cards. You may put a land card from among them
 * into your hand": a `choose-graveyard-card` choice by the controller whose
 * one candidate is the `bindAll` of a held `mill` (`recordMilledSet`), for a
 * literal count, with a filter a seeded card can pass and — when it filters —
 * a card can fail. The canned run seeds the library top the mill takes: cards
 * the filter refuses, then `answerCount + 1` it admits; and one card it admits
 * in the graveyard BEFORE the mill, the card a pick over the whole graveyard
 * would reach. The answer is the last milled cards the filter admits, and the
 * answerer submits it only when the engine offers exactly the milled cards
 * the filter admits (`SeededChoiceAnswer.exactCandidates`). The pick then
 * settles as any zone pick (`settleZonePicks`); if it fails, the mill's skip
 * and its own come back at their positions.
 *
 * Every other shape returns false and keeps the form's op-covered skip: a
 * mill too short to hold the answer, a card left over and a refused card;
 * another key, filter or count; a second pick in the script.
 */
function analyseMilledZonePick(op: ChoiceOp, req: Requirements): boolean {
    const only = op.candidates?.length === 1 ? op.candidates[0] : undefined;
    const mill =
        only !== undefined && "ref" in only
            ? req.pendingMills.get(only.ref)
            : undefined;
    if (mill === undefined || mill.claimed) return false;
    if (
        op.zone !== "graveyard" ||
        !holdsOnlyKeys(op, [
            "kind",
            "player",
            "zone",
            "candidates",
            "filter",
            "count",
            "prompt",
            "bind",
        ]) ||
        req.zonePicks.size > 0
    )
        return false;
    const size = zonePickSize(op.count, req);
    const filter = zonePickFilter(op.filter);
    if (
        size === null ||
        filter === null ||
        size.eventAmount !== undefined ||
        size.sizedBy !== undefined
    )
        return false;
    const refused = zonePickDecoySpec(filter) === undefined ? 0 : 1;
    if (mill.count < size.answerCount + 1 + refused) return false;
    mill.claimed = true;
    req.zonePicks.set(op.bind, {
        choice: op,
        zone: "graveyard",
        playerId: CASTER_ID,
        answerCount: size.answerCount,
        filter,
        skipAt: req.skips.length,
        reads: 0,
        deferred: [],
        milled: mill,
    });
    return true;
}

/** The destinations a zone pick's `moveZone` is read back in: the owner's
 *  hand, graveyard or exile, the top of their library, or the battlefield. */
const ZONE_PICK_DESTINATIONS: ReadonlySet<string> = new Set([
    "hand",
    "graveyard",
    "exile",
    "library-top",
    "battlefield",
]);

/** CR 400.7 — the `moveZone` of a recorded zone pick's cards
 *  (`analyseZonePick`), by its chooser, out of the zone it picked from, to a
 *  destination the assertion reads: "tapped" and "under <a player's> control"
 *  (CR 110.2a) onto the battlefield only, a linked exile into exile only. True
 *  when it took the Op; false leaves it to `analyseMoveZone`'s own walk. */
function analyseZonePickMove(op: MoveZoneOp, req: Requirements): boolean {
    if (!("cards" in op) || !("ref" in op.cards)) return false;
    const pick = req.zonePicks.get(op.cards.ref);
    if (pick === undefined || pick.movedBy !== undefined) return false;
    if (op.from !== pick.zone || op.to === pick.zone) return false;
    const holder = pick.choice.zoneOwnerId ?? pick.choice.player;
    if (JSON.stringify(op.player) !== JSON.stringify(holder)) return false;
    if (!ZONE_PICK_DESTINATIONS.has(op.to)) return false;
    if (
        !holdsOnlyKeys(op, [
            "cards",
            "player",
            "from",
            "to",
            "tapped",
            "controller",
            "linkToSource",
            "bind",
        ])
    )
        return false;
    if (
        (op.tapped !== undefined || op.controller !== undefined) &&
        op.to !== "battlefield"
    )
        return false;
    if (
        op.controller !== undefined &&
        op.controller !== "controller" &&
        op.controller !== "opponent"
    )
        return false;
    if (op.linkToSource !== undefined && op.to !== "exile") return false;
    if (op.to === "library-top" && pick.zone !== "library") return false;
    pick.movedBy = op;
    if (op.bind !== undefined && op.to === "battlefield")
        req.pickMoveBindings.add(op.bind);
    deferZonePickSkip(
        pick,
        req,
        pick.milled === undefined
            ? { ...MOVE_ZONE_SKIP, op }
            : { ...MILLED_PICK_MOVE_SKIP, op }
    );
    return true;
}

/** CR 701.24a — `libraryLook` in the one form the canned run reads back: the
 *  "then shuffle" of the library a recorded search picked from, by the same
 *  player. A shuffle only reorders, so the library still holds every card the
 *  search left in it. Every other form keeps the Op's skip. */
function analyseLibraryLook(op: LibraryLookOp, req: Requirements): void {
    const pick = [...req.zonePicks.values()].find(
        (candidate) =>
            candidate.zone === "library" &&
            candidate.shuffledBy === undefined &&
            candidate.choice.player === op.player
    );
    // CR 701.24a — the "then shuffle" of a graveyard just put into the same
    // player's library: the library holds those cards and the ones it had.
    if (
        pick === undefined &&
        op.action === "shuffle" &&
        holdsOnlyKeys(op, ["action", "player"]) &&
        typeof op.player === "string" &&
        req.libraryGraveyards.has(assertionPlayerId(op.player)) &&
        !req.shuffledGraveyards.has(assertionPlayerId(op.player))
    ) {
        req.shuffledGraveyards.add(assertionPlayerId(op.player));
        return;
    }
    if (
        op.action !== "shuffle" ||
        pick === undefined ||
        !holdsOnlyKeys(op, ["action", "player"])
    ) {
        skipBecause(req, LIBRARY_LOOK_SKIP.code, LIBRARY_LOOK_SKIP.reason);
        return;
    }
    pick.shuffledBy = op;
    deferZonePickSkip(pick, req, { ...LIBRARY_LOOK_SKIP, op });
}

/** The seats a players `forEach` visits in the canned two-player game. */
const EACH_PLAYER_SEATS: readonly string[] = [CASTER_ID, OPPONENT_ID];

/** The key one seat's pick of a players `forEach` is recorded under
 *  (`analyseEachPlayerZonePick`), in `Requirements.zonePicks`,
 *  `Scenario.zonePicks` and `Scenario.choiceAnswers`: the authored binding and
 *  the searching seat. The engine scopes each iteration's choice id
 *  (`scopedContext`), so the canned answerer reads a live id back to this key
 *  through `unscopedBindingName` and the asking player. */
export function eachPlayerAnswerKey(bind: string, playerId: string): string {
    return `${bind}#each:${playerId}`;
}

/**
 * "Each player searches their library for a basic land card, puts it onto the
 * battlefield, then shuffles" (CR 701.23a, CR 608.2c): a players `forEach`
 * whose body is one seat's zone-card `choice` on `$each`, the `moveZone` of its
 * picks by that seat out of the zone it picked from, and, for a library, an
 * optional "then shuffle" of that seat's library. Each seat is a zone pick of
 * its own (`analyseZonePick`), keyed by `eachPlayerAnswerKey`: its zone is
 * seeded, its search answered and its move read back, so a body that served
 * one seat only mispredicts.
 *
 * Every other shape keeps the construct's own walk: a simultaneous walk (CR
 * 101.4), a chooser, mover or shuffler other than `$each`, a count the
 * scenario cannot size without an event or an earlier pick, a destination the
 * shuffle would reorder (the top of the library), a fourth Op, a second pick
 * in the script — and, at settlement (`settleZonePicks`), a pick another Op
 * also reads or whose zones another part of the script touches, which raises
 * the skips the construct would have raised, after each seat's choice skip.
 */
function analyseEachPlayerZonePick(op: ForEachOp, req: Requirements): boolean {
    if (!req.sweepsRun || req.zonePicks.size > 0) return false;
    if (
        op.select.set !== "players" ||
        !holdsOnlyKeys(op.select, ["set"]) ||
        !holdsOnlyKeys(op, ["select", "effects"])
    )
        return false;
    const [choice, move, shuffle, ...rest] = op.effects;
    if (
        rest.length > 0 ||
        choice?.op !== "choice" ||
        move?.op !== "moveZone" ||
        !Object.prototype.hasOwnProperty.call(ZONE_PICK_KINDS, choice.kind)
    )
        return false;
    const zone = ZONE_PICK_KINDS[choice.kind as keyof typeof ZONE_PICK_KINDS];
    if (
        choice.zone !== zone ||
        !isEachRef(choice.player) ||
        !holdsOnlyKeys(choice, [
            "kind",
            "player",
            "zone",
            "filter",
            "count",
            "prompt",
            "bind",
        ])
    )
        return false;
    const size = zonePickSize(choice.count, req);
    const filter = zonePickFilter(choice.filter);
    if (
        size === null ||
        filter === null ||
        size.eventAmount !== undefined ||
        size.sizedBy !== undefined
    )
        return false;
    if (
        !("cards" in move) ||
        !("ref" in move.cards) ||
        move.cards.ref !== choice.bind ||
        move.from !== zone ||
        !isEachRef(move.player) ||
        move.to === "library-top" ||
        !ZONE_PICK_DESTINATIONS.has(move.to) ||
        !holdsOnlyKeys(move, ["cards", "player", "from", "to", "tapped"]) ||
        (move.tapped !== undefined && move.to !== "battlefield")
    )
        return false;
    if (
        shuffle !== undefined &&
        (shuffle.op !== "libraryLook" ||
            shuffle.action !== "shuffle" ||
            zone !== "library" ||
            !isEachRef(shuffle.player) ||
            !holdsOnlyKeys(shuffle, ["action", "player"]))
    )
        return false;
    // The skips the construct raises when no pick is modelled, raised back at
    // settlement if a pick fails (`settleZonePicks`). The probe walks with no
    // sweep, so it cannot come back here.
    const probe = emptyRequirements(req.host);
    probe.sweepsRun = false;
    probe.currentOp = req.currentOp;
    analyseForEach(op, probe);
    const fallback: SmokeSkip[][] = [];
    fallback[req.skips.length] = probe.skips;
    for (let i = 0; i < EACH_PLAYER_SEATS.length; i++) {
        const playerId = EACH_PLAYER_SEATS[i]!;
        req.zonePicks.set(eachPlayerAnswerKey(choice.bind, playerId), {
            choice,
            zone,
            playerId,
            answerCount: size.answerCount,
            filter,
            skipAt: req.skips.length,
            // The mover in the body; any later read of the binding counts on.
            reads: 1,
            movedBy: move,
            ...(shuffle === undefined ? {} : { shuffledBy: shuffle }),
            deferred: i === 0 ? fallback : [],
        });
    }
    return true;
}

/**
 * "Each player sacrifices a nontoken creature of their choice" (CR 701.21a;
 * CR 101.4 — under `simultaneous`, every seat chooses in APNAP order, then the
 * sacrifices happen at once): a players `forEach` whose body is one seat's
 * permanent pick on `$each` (`permanentPickCount`'s shapes, kind
 * `sacrifice-permanents` or `choose-permanents`) and the `sacrifice` of its
 * picks. Each seat is a permanent pick of its own, keyed by
 * `eachPlayerAnswerKey`: its battlefield is seeded with `count + 1`
 * candidates, its pick answered, and its sacrifice read back, so a body that
 * served one seat only mispredicts.
 *
 * Every other shape keeps the construct's own walk: a chooser or sacrificed
 * binding other than the seat's own, a count or filter `permanentPickCount`
 * refuses, a third Op, another pick in the script — and, at settlement
 * (`settleChoicePermanents`), a board another part of the script touches,
 * which raises the skips the construct would have raised.
 */
function analyseEachPlayerPermanentPick(
    op: ForEachOp,
    req: Requirements
): boolean {
    if (
        !req.sweepsRun ||
        req.choicePermanents.size > 0 ||
        [...req.choiceDiscards.values()].some((pick) => pick.modelled)
    )
        return false;
    if (
        op.select.set !== "players" ||
        !holdsOnlyKeys(op.select, ["set"]) ||
        !holdsOnlyKeys(op, ["select", "effects", "simultaneous"])
    )
        return false;
    const [choice, sacrifice, ...rest] = op.effects;
    if (
        rest.length > 0 ||
        choice?.op !== "choice" ||
        sacrifice?.op !== "sacrifice" ||
        (choice.kind !== "sacrifice-permanents" &&
            choice.kind !== "choose-permanents") ||
        choice.zone !== "battlefield" ||
        !isEachRef(choice.player) ||
        !holdsOnlyKeys(choice, [
            "kind",
            "player",
            "zone",
            "filter",
            "count",
            "prompt",
            "bind",
        ]) ||
        sacrifice.permanents === undefined ||
        !("ref" in sacrifice.permanents) ||
        sacrifice.permanents.ref !== choice.bind ||
        !holdsOnlyKeys(sacrifice, ["permanents"])
    )
        return false;
    const count = literalPickCount(choice.count);
    const type = permanentPickType(choice.filter);
    if (count === null || type === undefined) return false;
    // The skips the construct raises when no pick is modelled, raised back at
    // settlement if the pick fails. The probe walks with no sweep, so it
    // cannot come back here.
    const probe = emptyRequirements(req.host);
    probe.sweepsRun = false;
    probe.currentOp = req.currentOp;
    analyseForEach(op, probe);
    for (let i = 0; i < EACH_PLAYER_SEATS.length; i++) {
        const playerId = EACH_PLAYER_SEATS[i]!;
        req.choicePermanents.set(eachPlayerAnswerKey(choice.bind, playerId), {
            choice,
            playerId,
            fallback: i === 0 ? probe.skips : [],
            count,
            type,
            skipAt: req.skips.length,
            actedBy: {
                op: sacrifice,
                outcome: "graveyard",
                skip: { code: "choice-binding", reason: SACRIFICE_SKIP_REASON },
                skipAt: req.skips.length,
            },
        });
    }
    return true;
}

/** Records the skip an Op of a zone pick would raise if the pick fails to
 *  settle, at the position it would have had. */
function deferZonePickSkip(
    pick: ChoiceZonePick,
    req: Requirements,
    skip: SmokeSkip
): void {
    const at = req.skips.length;
    pick.deferred[at] = (pick.deferred[at] ?? []).concat([skip]);
}

/** CR 701.20a — "search your library for a card, reveal it, put it into your
 *  hand": a `reveal` of a recorded zone pick's cards, by the pick's own chooser,
 *  only stamps who knows them (visibility); it moves and counts nothing, so it
 *  is not a second read of the pick and leaves the pick's `moveZone` modelled. */
function isZonePickReveal(op: EffectOp, req: Requirements): boolean {
    if (op.op !== "reveal" || !("cards" in op)) return false;
    const pick = req.zonePicks.get(op.cards.ref);
    return (
        pick !== undefined &&
        pick.movedBy === undefined &&
        pick.zone === "library" &&
        op.player === pick.choice.player &&
        holdsOnlyKeys(op, ["op", "player", "cards"])
    );
}

/** CR 701.20a — "target opponent reveals their hand. You choose a card from
 *  it": the reveals of an announced player's hand whose next Op is the
 *  controller's pick from that same hand. The reveal only shows cards; the
 *  pick's `moveZone` is what the canned run reads. */
function revealsBeforePick(
    effects: readonly EffectOp[]
): ReadonlySet<EffectOp> {
    return new Set(
        effects.filter((op, i) => {
            const next = effects[i + 1];
            return (
                op.op === "reveal" &&
                "zone" in op &&
                op.zone === "hand" &&
                typeof op.player === "object" &&
                "target" in op.player &&
                next?.op === "choice" &&
                next.zone === "hand" &&
                typeof next.zoneOwnerId === "object" &&
                "target" in next.zoneOwnerId &&
                next.zoneOwnerId.target === op.player.target
            );
        })
    );
}

/** Counts the recorded zone picks `op` reads (`ChoiceZonePick.reads`). */
function countZonePickReads(op: EffectOp, req: Requirements): void {
    if (req.zonePicks.size === 0) return;
    const text = JSON.stringify(op);
    req.zonePicks.forEach((pick) => {
        if (
            text.includes(
                JSON.stringify({ ref: pick.choice.bind }).slice(1, -1)
            )
        )
            pick.reads++;
    });
}

/** Whether a count set reads a zone the pick takes cards from or puts them
 *  in. A count of another zone — the lands on the battlefield a "more lands
 *  than you" gate compares (CR 109.5) — is seeded where the search never
 *  looks (CR 701.23a) and reads nothing the move changes. */
function countSetTouchesPick(
    spec: EffectCountSpec,
    pick: ChoiceZonePick
): boolean {
    const to = pick.movedBy?.to;
    const destination =
        to === undefined || to.startsWith("library") ? "library" : to;
    return spec.zone === pick.zone || spec.zone === destination;
}

/** Whether another part of the script seeds, fills or reads a zone the pick
 *  takes cards from or puts them in, so the seeded zones are no longer what
 *  the choice sees or the moved cards no longer the only change: a draw, a
 *  discard, a redirected graveyard, a count set over either zone
 *  (`countSetTouchesPick`), a sweep, another answered or
 *  forced pick — save the permanent pick whose size caps this one, which
 *  takes its picks off the battlefield before the search and leaves the
 *  library alone — an exiled graveyard, a sacrificed source, a graveyard-card
 *  target slot. */
function zonePickTouchedElsewhere(
    req: Requirements,
    pick: ChoiceZonePick
): boolean {
    const otherPermanentPick = [...req.choicePermanents.keys()].some(
        (bind) => bind !== pick.sizedBy || pick.zone !== "library"
    );
    return (
        req.drawingPlayers.size > 0 ||
        req.discardingPlayers.size > 0 ||
        req.redirectedPlayers.size > 0 ||
        req.countSets.some((spec) => countSetTouchesPick(spec, pick)) ||
        req.handCounts.length > 0 ||
        req.sweeps.length > 0 ||
        req.randomPicks.size > 0 ||
        req.choiceDiscards.size > 0 ||
        otherPermanentPick ||
        req.exiledGraveyards.size > 0 ||
        req.sourceSacrificeAdmitted ||
        [...req.targetSlots.values()].includes("graveyard-card")
    );
}

/** Settles the script's zone picks once every Op is read — after the
 *  permanent picks (`settleChoicePermanents`): a pick no modelled `moveZone`
 *  moves, one another Op also reads, one whose zones another part of the
 *  script touches, or one capped by a permanent pick that failed to settle,
 *  raises the choice's skip (and its mover's and shuffle's) at the position
 *  it would have had. A held mill (`recordMilledSet`) no settled pick claims
 *  raises the `mill` row's skip at its own position, ahead of any skip raised
 *  there. */
function settleZonePicks(req: Requirements): void {
    if (req.zonePicks.size === 0 && req.pendingMills.size === 0) return;
    const raised: SmokeSkip[][] = [];
    req.zonePicks.forEach((pick, bind) => {
        if (
            pick.movedBy !== undefined &&
            pick.reads === 1 &&
            (pick.sizedBy === undefined ||
                req.choicePermanents.has(pick.sizedBy)) &&
            !zonePickTouchedElsewhere(req, pick)
        )
            return;
        req.zonePicks.delete(bind);
        if (pick.milled !== undefined) pick.milled.claimed = false;
        const own =
            pick.milled === undefined ? CHOICE_SKIP : MILLED_PICK_CHOICE_SKIP;
        raised[pick.skipAt] = (raised[pick.skipAt] ?? []).concat([
            { ...own, op: pick.choice },
        ]);
        pick.deferred.forEach((skips, at) => {
            raised[at] = (raised[at] ?? []).concat(skips);
        });
    });
    const mills = [...req.pendingMills.values()].reverse();
    for (let i = 0; i < mills.length; i++) {
        const mill = mills[i]!;
        if (mill.claimed) continue;
        raised[mill.skipAt] = [
            { ...SCENARIO_SKIPS.mill, op: mill.op },
            ...(raised[mill.skipAt] ?? []),
        ];
    }
    req.pendingMills.clear();
    // Later positions first, so an earlier insertion point stays valid.
    for (let at = raised.length - 1; at >= 0; at--)
        if (raised[at] !== undefined) req.skips.splice(at, 0, ...raised[at]!);
}

/** Registers (idempotently) and returns the id of the card definition a
 *  seeded zone-pick card is hydrated from — `countFillerId`'s pattern, with a
 *  supertype. */
function zonePickCardId(spec: ZonePickCardSpec): string {
    const id = `gen-zone-pick-${spec.type}-${spec.subtype}-${spec.supertype ?? "none"}`;
    registerTokenDefinition({
        id,
        name: id,
        rarity: "common",
        manaCost: { C: 1 },
        types: [spec.type as CardInstanceState["types"][number]],
        subtypes: [spec.subtype],
        ...(spec.supertype === undefined
            ? {}
            : {
                  supertypes: [
                      spec.supertype as NonNullable<
                          CardDefinition["supertypes"]
                      >[number],
                  ],
              }),
        ...(spec.type === "Creature" ? { power: 1, toughness: 1 } : {}),
    });
    return id;
}

/** The characteristics of the cards the pick's filter admits: one per clause
 *  of an `any` filter, in clause order, else the one card a literal filter
 *  admits. */
function zonePickMatchSpecs(filter: ZonePickFilter): ZonePickCardSpec[] {
    return filter.any === undefined
        ? [zonePickMatchSpec(filter)]
        : filter.any.map(zonePickMatchSpec);
}

/** The characteristics of a card a literal filter admits. */
function zonePickMatchSpec(filter: ZonePickFilter): ZonePickCardSpec {
    const subtype = asList<string>(filter.subtype)[0] ?? FILLER_SUBTYPE;
    return {
        type: zonePickFillerType(filter)!,
        subtype,
        ...(filter.supertype === undefined
            ? {}
            : { supertype: filter.supertype }),
    };
}

/** The characteristics of a card the pick's filter refuses — failing its
 *  first clause: a type it does not name, a subtype it does not name, no
 *  supertype, an excluded type — or undefined for an unfiltered pick, where
 *  every card is a candidate. */
function zonePickDecoySpec(
    filter: ZonePickFilter
): ZonePickCardSpec | undefined {
    if (filter.any !== undefined) return anyFilterDecoySpec(filter.any);
    const match = zonePickMatchSpec(filter);
    if (filter.type !== undefined) {
        const named = new Set(asList<string>(filter.type));
        const type = ["Land", "Artifact", "Enchantment", "Creature"].find(
            (candidate) => !named.has(candidate)
        )!;
        return { type, subtype: "Gen-Decoy" };
    }
    if (filter.subtype !== undefined)
        return { type: match.type, subtype: "Gen-Decoy" };
    if (filter.supertype !== undefined)
        return { type: match.type, subtype: match.subtype };
    if (filter.excludeType !== undefined)
        return {
            type: asList<string>(filter.excludeType)[0]!,
            subtype: "Gen-Decoy",
        };
    return undefined;
}

/** The characteristics of a card every clause of an `any` filter refuses —
 *  a card of one permanent type, with no supertype and a subtype no clause
 *  names, so it fails every clause naming a subtype or a supertype, and the
 *  type is one no other clause names and none excludes — or undefined when no
 *  type is refused by every clause. */
function anyFilterDecoySpec(
    clauses: readonly ZonePickFilter[]
): ZonePickCardSpec | undefined {
    const refuses = (clause: ZonePickFilter, type: string): boolean =>
        clause.subtype !== undefined ||
        clause.supertype !== undefined ||
        (clause.type !== undefined &&
            !asList<string>(clause.type).includes(type)) ||
        (clause.excludeType !== undefined &&
            asList<string>(clause.excludeType).includes(type));
    const type = ["Land", "Artifact", "Enchantment", "Creature"].find(
        (candidate) => clauses.every((clause) => refuses(clause, candidate))
    );
    return type === undefined ? undefined : { type, subtype: "Gen-Decoy" };
}

/** Seeds each settled zone pick's zone and records its canned answer: the
 *  decoy first (a library's top), then `answerCount + 1` matching cards — at
 *  least one per clause of an `any` filter, cycling through them in clause
 *  order — the last `answerCount` of them the answer, so a mover that took
 *  the zone's first card, or the top of the library, mispredicts. */
function seedZonePicks(
    req: Requirements,
    zoneOf: (playerId: string, zone: ZonePickZone) => CardInstanceState[],
    choiceAnswers: Record<string, SeededChoiceAnswer>
): Record<string, SeededZonePick> | undefined {
    if (req.zonePicks.size === 0) return undefined;
    const seeded: Record<string, SeededZonePick> = {};
    req.zonePicks.forEach((pick, bind) => {
        const prefix = `gen-zone-pick-${bind.replace(/^\$/, "")}`;
        if (pick.milled !== undefined) {
            const { zonePick, matchIds } = seedMilledPick(
                req,
                pick,
                prefix,
                zoneOf
            );
            seeded[bind] = zonePick;
            choiceAnswers[bind] = {
                playerId: pick.playerId,
                candidateIds: matchIds,
                picks: zonePick.picks,
                exactCandidates: true,
            };
            return;
        }
        const decoySpec = zonePickDecoySpec(pick.filter);
        const decoy =
            decoySpec === undefined
                ? undefined
                : makeInstance(zonePickCardId(decoySpec), {
                      id: `${prefix}-decoy`,
                      controllerId: pick.playerId,
                      ownerId: pick.playerId,
                      zone: pick.zone,
                  });
        const specs = zonePickMatchSpecs(pick.filter);
        const matching = Array.from(
            { length: Math.max(pick.answerCount + 1, specs.length) },
            (_, i) =>
                makeInstance(zonePickCardId(specs[i % specs.length]!), {
                    id: `${prefix}-${pick.playerId}-${i}`,
                    controllerId: pick.playerId,
                    ownerId: pick.playerId,
                    zone: pick.zone,
                })
        );
        const zone = zoneOf(pick.playerId, pick.zone);
        if (decoy !== undefined) zone.push(decoy);
        zone.push(...matching);
        const ids = matching.map((card) => card.id);
        choiceAnswers[bind] = {
            playerId: pick.playerId,
            candidateIds: ids,
            picks: ids.slice(-pick.answerCount),
        };
        seeded[bind] = {
            playerId: pick.playerId,
            zone: pick.zone,
            picks: ids.slice(-pick.answerCount),
            leftoverIds: ids.slice(0, ids.length - pick.answerCount),
            ...(decoy === undefined ? {} : { decoyId: decoy.id }),
            to: pick.movedBy!.to,
            shuffled: pick.shuffledBy !== undefined,
        };
    });
    return seeded;
}

/** The subtype a milled pick's admitted cards carry: the one an `if` of the
 *  script asks of the pick in this branch world (`AskedPick`), when the
 *  pick's own filter names no subtype it would then refuse. */
function milledMatchSpecs(
    filter: ZonePickFilter,
    asked: AskedPick | undefined
): ZonePickCardSpec[] {
    const specs = zonePickMatchSpecs(filter);
    const subtype = asked?.subtype;
    if (
        subtype === undefined ||
        filter.subtype !== undefined ||
        filter.any !== undefined
    )
        return specs;
    return specs.map((spec) => ({ ...spec, subtype }));
}

/**
 * CR 701.17a — seeds a milled pick (`analyseMilledZonePick`): the top of the
 * chooser's library is the mill's count of cards — those the filter refuses
 * first, then `answerCount + 1` it admits — and the graveyard holds one card
 * the filter admits before the mill runs. The answer is the last
 * `answerCount` milled cards the filter admits; every other card, the earlier
 * one included, must stay in the graveyard. Returns the seeded pick and the
 * milled cards the filter admits — exactly the candidates the engine owes.
 */
function seedMilledPick(
    req: Requirements,
    pick: ChoiceZonePick,
    prefix: string,
    zoneOf: (playerId: string, zone: ZonePickZone) => CardInstanceState[]
): { zonePick: SeededZonePick; matchIds: string[] } {
    const milled = pick.milled!;
    const card = (spec: ZonePickCardSpec, id: string, zone: ZonePickZone) =>
        makeInstance(zonePickCardId(spec), {
            id,
            controllerId: pick.playerId,
            ownerId: pick.playerId,
            zone,
        });
    const matchCount = pick.answerCount + 1;
    const decoySpec = zonePickDecoySpec(pick.filter);
    const specs = milledMatchSpecs(pick.filter, req.askedPick);
    // An unfiltered pick admits every card: all of the milled cards match.
    const admitted = decoySpec === undefined ? milled.count : matchCount;
    const refused = Array.from({ length: milled.count - admitted }, (_, i) =>
        card(decoySpec!, `${prefix}-milled-refused-${i}`, "library")
    );
    const matching = Array.from({ length: admitted }, (_, i) =>
        card(specs[i % specs.length]!, `${prefix}-milled-match-${i}`, "library")
    );
    const prior = card(
        zonePickMatchSpecs(pick.filter)[0]!,
        `${prefix}-prior`,
        "graveyard"
    );
    const top = refused.concat(matching);
    zoneOf(pick.playerId, "library").unshift(...top);
    zoneOf(pick.playerId, "graveyard").push(prior);
    const matchIds = matching.map((c) => c.id);
    const picks = matchIds.slice(-pick.answerCount);
    const zonePick: SeededZonePick = {
        playerId: pick.playerId,
        zone: "graveyard",
        picks,
        leftoverIds: top
            .map((c) => c.id)
            .filter((id) => !picks.includes(id))
            .concat([prior.id]),
        to: pick.movedBy!.to,
        shuffled: false,
        milled: {
            bindAll: milled.op.bindAll!,
            ids: top.map((c) => c.id),
            priorId: prior.id,
        },
    };
    return { zonePick, matchIds };
}

/** CR 701.17a — the `mill` of a seeded milled pick: the library's top cards
 *  all left it, and every one the pick did not take, with the card already
 *  in the graveyard, is in the graveyard. Null for any other `mill`. */
function milledPickMillAssertion(
    op: EffectOp,
    scenario: Scenario
): Assertion | null {
    if (op.op !== "mill" || op.bindAll === undefined) return null;
    const pick = Object.values(scenario.zonePicks ?? {}).find(
        (seeded) => seeded.milled?.bindAll === op.bindAll
    );
    if (pick?.milled === undefined) return null;
    const { ids, priorId } = pick.milled;
    const kept = ids.filter((id) => !pick.picks.includes(id));
    return {
        label: `mill ${ids.length} puts player ${pick.playerId}'s top ${ids.length} library cards into their graveyard`,
        check: (post) => {
            const owner = findPlayer(post, pick.playerId);
            const library = new Set(owner.library.map((c) => c.id));
            const graveyard = new Set(owner.graveyard.map((c) => c.id));
            const left = ids.every((id) => !library.has(id));
            const there = kept
                .concat([priorId])
                .every((id) => graveyard.has(id));
            return {
                ok: left && there,
                detail: `milled card(s) ${left ? "left" : "still in"} the library; the cards not picked ${there ? "are" : "are not all"} in the graveyard`,
            };
        },
    };
}

/** CR 400.7 — the picks of an answered zone-card choice arrived where the
 *  `moveZone` put them (on the battlefield, under the stated controller and
 *  tapped as stated, CR 110.2a; on top of the library in pick order), left the
 *  zone they were picked from, and the matching card left over and the card
 *  the filter refuses both stayed there. Null for any other `moveZone`. */
function zonePickMoveAssertion(
    op: MoveZoneOp,
    scenario: Scenario
): Assertion | null {
    if (!("cards" in op) || !("ref" in op.cards)) return null;
    const pick = scenario.zonePicks?.[op.cards.ref];
    return pick === undefined ? null : seededZonePickAssertion(op, pick);
}

/** CR 608.2c — a players `forEach`'s search, move and shuffle
 *  (`analyseEachPlayerZonePick`): every seat's answered picks arrived where
 *  the body's `moveZone` put them and the rest stayed, each read as one zone
 *  pick (`seededZonePickAssertion`). Null for any other `forEach`. */
function eachPlayerZonePickAssertion(
    op: ForEachOp,
    scenario: Scenario
): Assertion | null {
    const [choice, move] = op.effects;
    if (choice?.op !== "choice" || move?.op !== "moveZone") return null;
    const parts: Assertion[] = [];
    for (let i = 0; i < EACH_PLAYER_SEATS.length; i++) {
        const pick =
            scenario.zonePicks?.[
                eachPlayerAnswerKey(choice.bind, EACH_PLAYER_SEATS[i]!)
            ];
        if (pick === undefined) return null;
        parts.push(seededZonePickAssertion(move, pick));
    }
    return {
        label: `each player's ${parts.map((part) => part.label).join("; ")}`,
        check: (post) => {
            const results = parts.map((part) => part.check(post));
            return {
                ok: results.every((result) => result.ok),
                detail: results.map((result) => result.detail).join("; "),
            };
        },
    };
}

/** The assertion of one answered zone pick moved by `op`
 *  (`zonePickMoveAssertion`). */
function seededZonePickAssertion(
    op: MoveZoneOp,
    pick: SeededZonePick
): Assertion {
    const stayers = pick.leftoverIds.concat(
        pick.decoyId === undefined ? [] : [pick.decoyId]
    );
    const controllerId =
        "controller" in op && op.controller !== undefined
            ? assertionPlayerId(op.controller)
            : pick.playerId;
    const tapped = "tapped" in op && op.tapped === true;
    return {
        label: `moveZone puts ${pick.picks.length} chosen card(s) from player ${pick.playerId}'s ${pick.zone} to ${op.to}`,
        check: (post) => {
            const owner = findPlayer(post, pick.playerId);
            const ids = (cards: readonly CardInstanceState[]): string[] =>
                cards.map((c) => c.id);
            const source = ids(owner[pick.zone]);
            let arrived: boolean;
            if (op.to === "battlefield") {
                const board = findPlayer(post, controllerId).battlefield;
                arrived = pick.picks.every((id) => {
                    const card = board.find((c) => c.id === id);
                    return card !== undefined && card.isTapped === tapped;
                });
            } else if (op.to === "library-top") {
                arrived =
                    JSON.stringify(source.slice(0, pick.picks.length)) ===
                    JSON.stringify(pick.picks);
            } else {
                const dest = ids(
                    owner[op.to as "hand" | "graveyard" | "exile"]
                );
                arrived = pick.picks.every((id) => dest.includes(id));
            }
            const left =
                op.to === "library-top" ||
                pick.picks.every((id) => !source.includes(id));
            const stayed = stayers.every((id) => source.includes(id));
            return {
                ok: arrived && left && stayed,
                detail: `chosen card(s) ${arrived ? "arrived" : "missing"} in ${op.to}${op.to === "battlefield" ? ` (controller ${controllerId}, tapped ${tapped})` : ""}, ${left ? "gone from" : "still in"} the ${pick.zone}; the card(s) not chosen ${stayed ? "stayed" : "moved"}`,
            };
        },
    };
}

/** CR 406.2 — "exile <a player's> graveyard": a whole-zone `moveZone` out of
 *  one graveyard into exile, for a player the canned run resolves. The
 *  player's graveyard is seeded with `GRAVEYARD_EXILE_SIZE` fillers and the
 *  assertion follows every one into exile. False for any other shape, which
 *  keeps `analyseMoveZone`'s own walk. */
function analyseGraveyardExile(op: MoveZoneOp, req: Requirements): boolean {
    if (!("from" in op) || "target" in op || "cards" in op) return false;
    if (op.from !== "graveyard") return false;
    if (op.to !== "exile" && op.to !== "library") return false;
    if (!holdsOnlyKeys(op, ["player", "from", "to"])) return false;
    if (isEachRef(op.player)) return false;
    if (resolveScenarioPlayer(op.player, req) === "ref") return false;
    const pid = assertionPlayerId(op.player);
    if (req.exiledGraveyards.has(pid)) return false;
    analysePlayer(op.player, req, false);
    req.exiledGraveyards.add(pid);
    if (op.to === "library") req.libraryGraveyards.add(pid);
    return true;
}

/** How many filler cards an exiled graveyard is seeded with. */
const GRAVEYARD_EXILE_SIZE = 2;

/** A hand count set, and where its skip would sit in `Requirements.skips`. */
interface HandCount {
    readonly owner: string;
    readonly skipAt: number;
    readonly op?: EffectOp;
}

const HAND_COUNT_SKIP: ScenarioSkipRow = {
    code: "runtime-amount",
    reason: `count set counts a HAND another part of the script seeds or changes — the banked count would not be the one read`,
};

/** Whether another part of the script puts cards in `playerId`'s hand or
 *  takes them out, so a count banked there is no longer COUNT_SET_SIZE: a
 *  draw, a discard's seeded hand, a forced pick moved to the caster's hand, a
 *  sweep that bounces, a second hand count set banked in the same hand. */
function handTouchedElsewhere(req: Requirements, playerId: string): boolean {
    return (
        req.drawingPlayers.has(playerId) ||
        req.discardingPlayers.has(playerId) ||
        [...req.choiceDiscards.values()].some(
            (pick) => assertionPlayerId(pick.choice.player) === playerId
        ) ||
        (playerId === CASTER_ID && req.randomPicks.size > 0) ||
        req.sweeps.some((plan) => plan.outcome.kind === "bounce") ||
        req.handCounts.filter((count) => count.owner === playerId).length > 1
    );
}

/** Settles the script's hand count sets once every Op is read: a count whose
 *  hand another part of the script touches raises its skip at the position it
 *  would have had. */
function settleHandCounts(req: Requirements): void {
    const raised = req.handCounts.filter((count) =>
        handTouchedElsewhere(req, count.owner)
    );
    // Later positions first, so an earlier insertion point stays valid.
    const countList = raised.reverse();
    for (let i = 0; i < countList.length; i++) {
        const count = countList[i];
        req.skips.splice(
            count.skipAt,
            0,
            count.op === undefined
                ? { ...HAND_COUNT_SKIP }
                : { ...HAND_COUNT_SKIP, op: count.op }
        );
    }
}

/** Whether another part of the script feeds the caster's graveyard, so a
 *  forced pick's pool is no longer the seeded one: a count set banked there, a
 *  discard of the caster's seeded hand, a sweep over a seeded board, the
 *  source sacrificed. */
function graveyardFedElsewhere(req: Requirements): boolean {
    return (
        req.countSets.some((spec) => spec.zone === "graveyard") ||
        req.discardingPlayers.has(CASTER_ID) ||
        [...req.choiceDiscards.values()].some(
            (pick) => assertionPlayerId(pick.choice.player) === CASTER_ID
        ) ||
        req.sweeps.length > 0 ||
        req.sourceSacrificeAdmitted
    );
}

/** Settles the script's forced picks once every Op is read: a pick nothing
 *  moves, or whose graveyard another part of the script feeds, raises the
 *  Op's skip (and its mover's) at the position it would have had. */
function settleRandomPicks(req: Requirements): void {
    if (req.randomPicks.size === 0) return;
    const raised: SmokeSkip[][] = [];
    const fed = graveyardFedElsewhere(req);
    req.randomPicks.forEach((pick, bind) => {
        if (pick.movedBy !== undefined && !fed) return;
        req.randomPicks.delete(bind);
        raised[pick.skipAt] = (raised[pick.skipAt] ?? []).concat([
            { ...SELECT_AT_RANDOM_SKIP, op: pick.op },
        ]);
        if (pick.movedBy === undefined) return;
        const at = pick.movedBy.skipAt;
        raised[at] = (raised[at] ?? []).concat([
            { ...MOVE_ZONE_SKIP, op: pick.movedBy.op },
        ]);
    });
    // Later positions first, so an earlier insertion point stays valid.
    for (let at = raised.length - 1; at >= 0; at--)
        if (raised[at] !== undefined) req.skips.splice(at, 0, ...raised[at]!);
}

/** The skip every `animate` the canned scenario does not run raises: a
 *  targeted animation turns the slot's seeded filler into something its
 *  one-kind-per-slot seeding never modelled, and the canonical targeted caller
 *  (Earthbend N) names a LAND, not the filler creature. Unchanged wording, so
 *  the forms it spells keep their hash (`smokeSkipForm`, ADR 0137). */
const ANIMATE_OWN_TESTS_REASON = `Op "animate" changes a permanent's basic kind (CR 205.1a/611.1) — covered by the Op's own interpreter + wire-format tests`;

/**
 * `animate` on the ability's own source — "This land becomes a 2/1 red Warrior
 * creature with first strike until end of turn. It's still a land." CR 205.1b:
 * the permanent becomes a creature and retains its prior types; CR 613.4b: the
 * stated P/T is its base, set in layer 7b; CR 611.2a: it lasts as stated.
 * The scenario seeds the source with the host's own type line
 * (`SmokeSourceSpec`), so the animation acts on exactly the kind of permanent
 * the card puts it on, and the outcome — a creature with that base P/T, the
 * added types, subtype, colours and keywords — reads off the board right after
 * resolution.
 *
 * Every other subject keeps the op-covered skip (`ANIMATE_OWN_TESTS_REASON`),
 * whose argument walk still names a `$source` the scenario cannot seed. Within
 * the source form, what the run could not predict is card-dependent:
 * - a base P/T that is not a declared literal pair: a runtime value is a
 *   CR 608.2h snapshot, and an omitted pair leaves a land 0/0;
 * - a granted quoted static (`grantedStaticId`): its template lives on the
 *   host definition, which the seeded source does not carry.
 *
 * A base toughness below 1 is run, not skipped (CR 704.5f): the sweep
 * resolves no state-based actions, so the check reads the effective P/T.
 */
function analyseAnimate(
    op: Extract<EffectOp, { op: "animate" }>,
    req: Requirements
): void {
    if (!isSourceRef(op.target) || !subjectModelled(req, op.target)) {
        skipBecause(req, "op-own-tests", ANIMATE_OWN_TESTS_REASON);
        return;
    }
    if (typeof op.power !== "number" || typeof op.toughness !== "number") {
        skipBecause(
            req,
            "runtime-amount",
            `Op "animate" sets a base P/T on $source that is not a declared literal pair — the canned generator does not predict it`
        );
        return;
    }
    if (op.grantedStaticId !== undefined) {
        skipBecause(
            req,
            "unmodelled-object-or-zone",
            `Op "animate" grants a quoted static from the host's templates — the seeded $source carries none`
        );
        return;
    }
    recordSubject(req, op.target);
}

/** The skip every `loseAbility` the canned scenario does not run raises: an
 *  announced slot seeds the vanilla filler, so the only outcome left to assert
 *  is that a keyword it never had is still absent. Unchanged wording, so the
 *  forms it spells keep their hash (`smokeSkipForm`, ADR 0137). */
const LOSE_ABILITY_OWN_TESTS_REASON = `Op "loseAbility" removes one keyword (CR 613.1f) — the canned filler has none, so it is covered by the Op's own interpreter + wire-format tests`;

/**
 * `loseAbility` on the ability's own source — "This creature loses flying until
 * end of turn." CR 613.1f: the removal applies in layer 6, and with a stated
 * duration it lasts at least until end of turn (CR 611.2a), so it reads right
 * after resolution. The seeded source carries the host's printed keywords that
 * the Op names (`sourceKeywords`), so the run removes a keyword the permanent
 * really has. On a trigger's `$event` subject ("that creature loses first
 * strike") the seeded subject carries the keyword the Op names
 * (`eventSubjectKeywords`) — the trigger's own wording says nothing of what
 * the other creature prints, so the run gives it what the Op removes.
 *
 * Every other form keeps the op-covered skip (`LOSE_ABILITY_OWN_TESTS_REASON`),
 * whose argument walk still names a `$source` the scenario cannot seed: an
 * announced slot or `$each` (the filler has no keyword), a source not on the
 * battlefield, and a host that does not print the keyword (nothing to lose).
 */
function analyseLoseAbility(
    op: Extract<EffectOp, { op: "loseAbility" }>,
    req: Requirements
): void {
    if (eventSubjectFor(req, op.target) !== undefined) {
        // "That creature loses first strike": the subject the firing event
        // names is seeded carrying the keyword, so the loss is observable.
        const seeded = new Set(req.eventSubjectKeywords ?? []);
        seeded.add(op.ability);
        req.eventSubjectKeywords = [...seeded];
        recordSubject(req, op.target);
        return;
    }
    const source = seedableSource(req);
    const printed = (source?.keywords ?? []).filter((kw) =>
        keywordDenotes(kw, op.ability)
    );
    if (
        !isSourceRef(op.target) ||
        !subjectModelled(req, op.target) ||
        printed.length === 0
    ) {
        skipBecause(req, "op-own-tests", LOSE_ABILITY_OWN_TESTS_REASON);
        return;
    }
    const seeded = new Set(req.sourceKeywords ?? []);
    for (let i = 0; i < printed.length; i++) seeded.add(printed[i]);
    req.sourceKeywords = [...seeded];
    recordSubject(req, op.target);
}

/** Walks a single Op, recording what the scenario must provide. Unknown Op
 *  kinds (no analyser branch) force a skip so a new Op cannot silently pass. */
/** The `later-outcome` skip every `delayedTrigger` form the canned run cannot
 *  observe raises. Spelled once, and never reworded: `smokeSkipForm` hashes
 *  the reason, so a golden fixture's form names it. */
const DELAYED_TRIGGER_SKIP_REASON = `Op "delayedTrigger" fires at a future phase boundary — covered by the Op's interpreter tests`;

/** CR 603.7a — the instance-scoped "this object" timings the canned run can
 *  observe: the watched object is an announced permanent, so the queued
 *  instance names it. Every other timing (a phase boundary, a combat or
 *  player-scoped watch) keeps the `later-outcome` skip. */
const MODELLED_DELAYED_TIMINGS: ReadonlySet<string> = new Set([
    "dies",
    "leaves-battlefield",
    "leaves-battlefield-indefinite",
]);

type DelayedTriggerOp = Extract<EffectOp, { op: "delayedTrigger" }>;

/** One `delayedTrigger` capture the canned run predicts: the payload `key`
 *  (the binding name less its `$`, as the executor stores it) holds the
 *  announced permanent in `slot` (`read: "id"`) or that permanent's
 *  controller (`read: "controller"`). */
interface DelayedCapture {
    readonly name: string;
    readonly key: string;
    readonly slot: number;
    readonly read: "id" | "controller";
}

/** The Ops whose `bind` snapshots the announced object they act on, and the
 *  selector naming it. */
function boundSubjectOf(op: EffectOp): EffectObjectSelector | undefined {
    switch (op.op) {
        case "dealDamage":
            return "target" in op.to ? op.to : undefined;
        case "destroy":
        case "exile":
        case "tapUntap":
            return op.target;
        default:
            return undefined;
    }
}

/** Records the announced permanent slot an analysed Op's `bind` snapshots
 *  (CR 608.2h — the snapshot is the object as it last existed). */
function recordSlotBinding(op: EffectOp, req: Requirements): void {
    if (!("bind" in op) || typeof op.bind !== "string") return;
    const subject = boundSubjectOf(op);
    if (subject === undefined || !("target" in subject)) return;
    if (req.targetSlots.get(subject.target) !== "permanent") return;
    req.slotBindings.set(op.bind, subject.target);
}

/** Every capture of a `delayedTrigger` as a predicted payload row, or null
 *  when one is a shape the canned run does not predict (a literal, a list
 *  `select`, `$source`, an `$event` field, an unbound or non-slot binding). */
function delayedTriggerCaptures(
    op: DelayedTriggerOp,
    slotBindings: Readonly<Record<string, number>> | ReadonlyMap<string, number>
): DelayedCapture[] | null {
    const slotOf = (name: string): number | undefined =>
        slotBindings instanceof Map
            ? slotBindings.get(name)
            : (slotBindings as Readonly<Record<string, number>>)[name];
    const captures: DelayedCapture[] = [];
    const entries2 = Object.entries(op.capture ?? {});
    for (let i = 0; i < entries2.length; i++) {
        const [name, source] = entries2[i];
        const key = name.slice(1);
        if (typeof source !== "object") return null;
        if ("target" in source) {
            captures.push({ name, key, slot: source.target, read: "id" });
            continue;
        }
        if (!("ref" in source)) return null;
        const match = /^(\$[A-Za-z0-9_]+)\.controller$/.exec(source.ref);
        const slot = match === null ? undefined : slotOf(match[1]!);
        if (slot === undefined) return null;
        captures.push({ name, key, slot, read: "controller" });
    }
    return captures;
}

/** A body Op with each bare capture ref replaced by the modelled shape the
 *  pinned payload stands for: a captured controller reads as the opponent
 *  (the filler slots' controller), a captured permanent as its announced
 *  slot. Any other ref — a property read, a non-capture binding — stays, so
 *  its own card-dependent skip is still raised. */
function withCapturesModelled(
    op: EffectOp,
    captures: readonly DelayedCapture[]
): EffectOp {
    const byName = new Map(captures.map((capture) => [capture.name, capture]));
    const walk = (node: unknown): unknown => {
        if (Array.isArray(node)) return node.map(walk);
        if (node === null || typeof node !== "object") return node;
        const record = node as Record<string, unknown>;
        const keys = Object.keys(record);
        if (keys.length === 1 && typeof record.ref === "string") {
            const capture = byName.get(record.ref);
            if (capture === undefined) return node;
            return capture.read === "controller"
                ? "opponent"
                : { target: capture.slot };
        }
        return Object.fromEntries(keys.map((key) => [key, walk(record[key])]));
    };
    return walk(op) as EffectOp;
}

/**
 * "Exile any number of … Return those cards to the battlefield at the
 * beginning of the next end step": a delayed trigger watching nothing, whose
 * captures freeze the picks a modelled `forEach` just exiled, and whose body
 * only puts them back. The queued instance is as predictable as the picks.
 * Null for any other shape.
 */
function returnedPickCaptures(
    op: DelayedTriggerOp,
    req: Requirements
): { key: string; ref: string }[] | null {
    if (
        op.timing !== "next-end-step" ||
        !holdsOnlyKeys(op, ["timing", "oracleText", "capture", "effects"])
    )
        return null;
    const captures: { key: string; ref: string }[] = [];
    const entries2 = Object.entries(op.capture ?? {});
    for (let i = 0; i < entries2.length; i++) {
        const [name, source] = entries2[i]!;
        if (typeof source !== "object" || !("select" in source)) return null;
        const select = source.select;
        if (select.set !== "bound") return null;
        const pick = req.choicePermanents.get(select.ref);
        if (pick?.actedBy?.outcome !== "exile") return null;
        captures.push({ key: name.slice(1), ref: select.ref });
    }
    const body = op.effects[0];
    if (captures.length !== 1 || op.effects.length !== 1) return null;
    if (body?.op !== "forEach" || body.select.set !== "bound") return null;
    if (body.select.ref !== `$${captures[0]!.key}`) return null;
    const move = body.effects[0];
    if (body.effects.length !== 1 || move?.op !== "moveZone") return null;
    if (!("target" in move) || !isEachRef(move.target)) return null;
    const returns =
        "from" in move && move.from === "exile" && move.to === "battlefield";
    return returns ? captures : null;
}

/** CR 603.7a — the instance `returnedPickCaptures` predicts is queued, its
 *  payload holding the answered picks. */
function returnedPickAssertion(
    op: DelayedTriggerOp,
    scenario: Scenario
): Assertion | null {
    const entries2 = Object.entries(op.capture ?? {});
    const source = entries2[0]?.[1];
    if (typeof source !== "object" || !("select" in source)) return null;
    const select = source.select;
    if (select.set !== "bound") return null;
    const answer = scenario.choiceAnswers?.[select.ref];
    if (answer === undefined) return null;
    const key = entries2[0]![0].slice(1);
    const want = [...answer.picks].sort().join(",");
    return {
        label: `delayedTrigger "${op.timing}" queued, $${key} = [${want}]`,
        check: (post) => {
            const queued = (post.delayedTriggers ?? []).find(
                (t) => t.timing === op.timing && t.oracleText === op.oracleText
            );
            const held = queued?.payload[key];
            const got = Array.isArray(held) ? [...held].sort().join(",") : "";
            return { ok: got === want, detail: `payload [${got}]` };
        },
    };
}

/** The body Ops a returned-slot delayed trigger may hold: each acts on one
 *  captured object and nothing else ("sacrifice that creature", "exile it"),
 *  so whatever it does happens at the end step the canned run never reaches. */
const RETURNED_SLOT_BODY_OPS: ReadonlySet<EffectOp["op"]> = new Set([
    "sacrifice",
    "exile",
]);

/**
 * "Return target creature card from your graveyard to the battlefield.
 * Sacrifice that creature at the beginning of the next end step": a delayed
 * trigger watching nothing, each capture a bare ref to the object a modelled
 * slot `moveZone` just put onto the battlefield, and a body that only acts on
 * a capture. The queued instance is as predictable as the returned card: the
 * capture names it. Each capture as its payload key and announced slot, or
 * null for any other shape.
 */
function returnedSlotCaptures(
    op: DelayedTriggerOp,
    returned: Readonly<Record<string, number>> | ReadonlyMap<string, number>
): { key: string; slot: number }[] | null {
    if (
        op.timing !== "next-end-step" ||
        !holdsOnlyKeys(op, ["timing", "oracleText", "capture", "effects"])
    )
        return null;
    const slotOf = (name: string): number | undefined =>
        returned instanceof Map
            ? returned.get(name)
            : (returned as Readonly<Record<string, number>>)[name];
    const captures: { key: string; slot: number }[] = [];
    const names = new Set<string>();
    const entries2 = Object.entries(op.capture ?? {});
    for (let i = 0; i < entries2.length; i++) {
        const [name, source] = entries2[i]!;
        if (typeof source !== "object" || !holdsOnlyKeys(source, ["ref"]))
            return null;
        if (!("ref" in source)) return null;
        const slot = slotOf(source.ref);
        if (slot === undefined) return null;
        captures.push({ key: name.slice(1), slot });
        names.add(name);
    }
    if (captures.length === 0 || op.effects.length === 0) return null;
    const actsOnCapture = (body: EffectOp): boolean =>
        RETURNED_SLOT_BODY_OPS.has(body.op) &&
        holdsOnlyKeys(body, ["target"]) &&
        "target" in body &&
        typeof body.target === "object" &&
        body.target !== null &&
        holdsOnlyKeys(body.target, ["ref"]) &&
        names.has((body.target as { ref?: string }).ref ?? "");
    return op.effects.every(actsOnCapture) ? captures : null;
}

/** The `bind` of each top-level `moveZone` putting an announced slot's object
 *  onto the battlefield, read off the script alone — whether or not the
 *  planner models that move. */
function movedSlotBindings(effects: readonly EffectOp[]): Map<string, number> {
    const found = new Map<string, number>();
    for (let i = 0; i < effects.length; i++) {
        const op = effects[i]!;
        if (
            op.op === "moveZone" &&
            op.to === "battlefield" &&
            typeof op.bind === "string" &&
            "target" in op &&
            typeof op.target === "object" &&
            holdsOnlyKeys(op.target, ["target"]) &&
            "target" in op.target &&
            typeof op.target.target === "number"
        )
            found.set(op.bind, op.target.target);
    }
    return found;
}

/** Whether a top-level Op is a `returnedSlotCaptures` delayed trigger over a
 *  move of the same script. Its body acts only on the returned object, at the
 *  end step: the container's `later-outcome` skip is that body's whole
 *  outcome, so the skipped script's nested walk does not read it as a clause
 *  of its own. */
function returnsMovedSlotLater(
    op: EffectOp,
    effects: readonly EffectOp[]
): boolean {
    return (
        op.op === "delayedTrigger" &&
        returnedSlotCaptures(op, movedSlotBindings(effects)) !== null
    );
}

/** CR 603.7a — the instance `returnedSlotCaptures` predicts is queued, each
 *  payload value the id of the card its slot's move returned. */
function returnedSlotAssertion(
    op: DelayedTriggerOp,
    scenario: Scenario
): Assertion | null {
    const captures = returnedSlotCaptures(
        op,
        scenario.returnedSlotBindings ?? {}
    );
    if (captures === null) return null;
    const expected: Record<string, string | undefined> = {};
    for (let i = 0; i < captures.length; i++) {
        const capture = captures[i]!;
        expected[capture.key] = scenario.targetGraveyardCardIds?.[capture.slot];
    }
    const want = JSON.stringify(expected, Object.keys(expected).sort());
    return {
        label: `delayedTrigger "${op.timing}" queued, payload ${want}`,
        check: (post) => {
            const queued = (post.delayedTriggers ?? []).find(
                (t) => t.timing === op.timing && t.oracleText === op.oracleText
            );
            if (!queued) return { ok: false, detail: "no queued instance" };
            const got = JSON.stringify(
                queued.payload,
                Object.keys(queued.payload).sort()
            );
            return {
                ok: got === want,
                detail: `payload ${got}, expected ${want}`,
            };
        },
    };
}

/**
 * CR 603.7a — a delayed triggered ability is created as the spell or ability
 * resolves; its body happens later, when the trigger event occurs. The one
 * outcome a canned single resolution can observe is the queued instance, so
 * the form modelled is the one whose instance is fully predictable: an
 * instance-scoped timing watching an announced permanent, every capture an
 * announced permanent or the controller an earlier `bind` snapshotted
 * (CR 608.2h). The assertor pins the instance — timing, watched object and
 * each payload value; the body's firing and re-binding are the Op's own
 * interpreter tests.
 *
 * The body is still read, each capture ref standing in as the shape its
 * pinned payload value has (`withCapturesModelled`): whatever card-dependent
 * clause is left (a `$source` subject, a computed amount, an unmodelled zone)
 * is raised here, so the container never hides it.
 */
function analyseDelayedTrigger(op: DelayedTriggerOp, req: Requirements): void {
    if (returnedPickCaptures(op, req) !== null) return;
    if (returnedSlotCaptures(op, req.returnedSlotBindings) !== null) return;
    const captures = delayedTriggerCaptures(op, req.slotBindings);
    if (
        !MODELLED_DELAYED_TIMINGS.has(op.timing) ||
        op.targetPlayer !== undefined ||
        op.blockerColors !== undefined ||
        op.watch === undefined ||
        !("target" in op.watch) ||
        captures === null
    ) {
        skipBecause(req, "later-outcome", DELAYED_TRIGGER_SKIP_REASON);
        return;
    }
    recordSlot(req, op.watch.target, "permanent");
    for (let i = 0; i < captures.length; i++) {
        const capture = captures[i];
        if (capture.read === "id") recordSlot(req, capture.slot, "permanent");
    }
    const nested = emptyRequirements(SPELL_HOST);
    nested.sweepsRun = false;
    const body = op.effects.concat(nestedOps(op.effects));
    for (let i = 0; i < body.length; i++) {
        const before = nested.skips.length;
        analyseOpFully(withCapturesModelled(body[i], captures), nested);
        const raised = nested.skips.slice(before);
        for (let j = 0; j < raised.length; j++) {
            if (SMOKE_SKIP_CLASS[raised[j].code] === "card-dependent")
                req.skips.push(raised[j]);
        }
    }
}

/** The three Ops that SET one characteristic of a permanent outright: its
 *  colours (CR 105.3, layer 5), its subtypes (CR 205.1a / 305.7, layer 4), its
 *  base power and toughness (CR 613.4b, layer 7b). */
type CharacteristicSetOp = Extract<
    EffectOp,
    { op: "setColor" | "setSubtype" | "setBasePT" }
>;

/** The skip a characteristic set the canned run does not model raises — the
 *  reason each Op's former `SCENARIO_SKIPS` row gave, so its form (and every
 *  golden fixture that spells it, ADR 0137) is unchanged, and the argument
 *  read-back (`analyseOwnArguments`) still names a `$each` subject or a
 *  runtime list exactly as before. */
const CHARACTERISTIC_SET_SKIP_REASON: Record<
    CharacteristicSetOp["op"],
    string
> = {
    setBasePT: `Op "setBasePT" sets base P/T (CR 613.4b) — covered by the Op's own interpreter + wire-format tests`,
    setColor: `Op "setColor" is new — covered by the Op's own interpreter + wire-format tests`,
    setSubtype: `Op "setSubtype" is new — covered by the Op's own interpreter + wire-format tests`,
};

/**
 * A characteristic set on a modelled subject (an announced slot, the seeded
 * `$source`, the `$event` object) is asserted by reading the characteristic
 * back through the layer system after resolution (`OP_ASSERTORS`). Modelled
 * only where the value is printed in the script: a subtype list read from a
 * choice or a ref keeps its skip, as does a set lasting "for as long as" the
 * resolving permanent remains (CR 611.2b — the canned source may not be that
 * permanent), and a base P/T set on a `$source` its host makes a non-creature
 * (CR 208.1 — only a creature's P/T is read).
 */
function analyseCharacteristicSet(
    op: CharacteristicSetOp,
    req: Requirements
): void {
    const modelled =
        subjectModelled(req, op.target) &&
        (op.op !== "setSubtype" ||
            (Array.isArray(op.subtypes) && op.whileSourceRemains !== true)) &&
        (op.op !== "setBasePT" ||
            !isSourceRef(op.target) ||
            seedableSource(req)?.types.includes("Creature") === true);
    if (!modelled || characteristicSetIsVacuous(op, req)) {
        skipBecause(req, "op-own-tests", CHARACTERISTIC_SET_SKIP_REASON[op.op]);
        return;
    }
    recordSubject(req, op.target);
}

/** What the canned scenario seeds as the subject of `selector` before the
 *  script runs: the host's own kind for `$source`, the filler creature for an
 *  announced slot and for the `$event` object. */
function seededSubjectKind(
    req: Requirements,
    selector: EffectObjectSelector
): {
    types: readonly string[];
    subtypes: readonly string[];
    colors: readonly string[];
    power?: number;
    toughness?: number;
} {
    const source = isSourceRef(selector) ? seedableSource(req) : undefined;
    if (source !== undefined)
        return {
            types: source.types,
            subtypes: source.subtypes ?? [],
            colors: source.colors ?? [],
            power: source.power,
            toughness: source.toughness,
        };
    const filler = FILLER_CARD_DEFINITION;
    return {
        types: filler.types,
        subtypes: filler.subtypes ?? [],
        colors: printedCardColors(filler, filler.manaCost),
        power: filler.power,
        toughness: filler.toughness,
    };
}

/** True when the set would leave the seeded subject as it already is — the
 *  filler is a green 2/8 Bear, so "becomes green" on an announced slot would
 *  read the same applied or not, and a canned run proving nothing is worse
 *  than the skip. */
function characteristicSetIsVacuous(
    op: CharacteristicSetOp,
    req: Requirements
): boolean {
    const seeded = seededSubjectKind(req, op.target);
    switch (op.op) {
        case "setColor":
            return sameMembers(seeded.colors, op.colors);
        case "setSubtype":
            return (
                !Array.isArray(op.subtypes) ||
                sameMembers(
                    seeded.subtypes,
                    subtypesAfterSet(op, op.subtypes, seeded)
                )
            );
        case "setBasePT":
            return (
                (op.power === undefined || op.power === seeded.power) &&
                (op.toughness === undefined ||
                    op.toughness === seeded.toughness)
            );
    }
}

/** CR 205.1a / 305.7 — the subtype line a `setSubtype` with the printed
 *  `subtypes` list leaves on a permanent of `kind`: a declared creature family
 *  replaces only the creature types, a set on a land only its land types, any
 *  other set the whole line (the layer-4 walk in `gre/layers2to5.ts`). */
function subtypesAfterSet(
    op: Extract<EffectOp, { op: "setSubtype" }>,
    subtypes: readonly string[],
    kind: { types: readonly string[]; subtypes: readonly string[] }
): string[] {
    const list =
        op.family === "creature"
            ? subtypes.filter((s) => CREATURE_SUBTYPES.has(s))
            : op.family === "land"
              ? subtypes.filter((s) => LAND_SUBTYPES.has(s))
              : subtypes;
    return [
        ...new Set(
            op.family === "creature"
                ? applyCreatureTypeReplacement(kind.subtypes, list)
                : kind.types.includes("Land")
                  ? applyLandTypeReplacement(kind.subtypes, list)
                  : list
        ),
    ];
}

/** CR 122.1 / 609.3 — a fixed number of counters removed from a `$source`
 *  still on the battlefield: the scenario seeds `SMOKE_SOURCE_COUNTERS` of the
 *  type on it and asserts the tally left (issue #14547). A later read of that
 *  count is the seed less the removal. A read that came first, or a second
 *  change to the same count, has no single static answer: it is marked as a
 *  write, which `buildScenario` skips. Every other removal keeps its skip. */
function analyseCounterRemoval(
    op: Extract<EffectOp, { op: "counters" }>,
    req: Requirements
): void {
    if (
        !isSourceRef(op.target) ||
        seedableSource(req) === undefined ||
        typeof op.count !== "number"
    ) {
        skipBecause(
            req,
            "unmodelled-object-or-zone",
            `Op "counters" removes counters the canned generator does not pre-seed — covered by the card's own per-card test`
        );
        return;
    }
    recordSubject(req, op.target);
    if (
        req.sourceCounterReads.has(op.counter) ||
        req.sourceCounterRemovals.has(op.counter)
    )
        req.sourceCounterWrites.add(op.counter);
    req.sourceCounterRemovals.set(
        op.counter,
        Math.min(op.count, SMOKE_SOURCE_COUNTERS)
    );
}

function analyseOp(op: EffectOp, req: Requirements): void {
    // CR 607.2a — `grantCastFromExile { exiledWithSource }` reads the linked
    // exile pile a preceding `moveZone { linkToSource }` filled, not a choice's
    // picks: the canned run builds no such pile, so the grant reaches nothing
    // it can assert. The Op's interpreter tests own the outcome; this form is
    // op-covered, unlike the choice-binding form the Op's table row names.
    if (
        op.op === "grantCastFromExile" &&
        op.card !== undefined &&
        "exiledWithSource" in op.card
    ) {
        skipBecause(
            req,
            "op-own-tests",
            `Op "grantCastFromExile" reads the linked exile of its source (CR 607.2a), a pile the canned run never fills — covered by the Op's interpreter tests`
        );
        return;
    }
    // The same grant over the cards this script exiled off a library: the
    // canned run never exiles them, so no permission is stamped to assert.
    // Which cards it reaches is fixed by the script, not by a pick.
    if (isExiledTopGrant(op, req)) {
        skipBecause(
            req,
            "op-own-tests",
            `Op "grantCastFromExile" grants a permission off the cards a preceding exileTopOfLibrary bound (CR 601.2) — covered by the Op's interpreter tests`
        );
        return;
    }
    // CR 305.1 / 116.2a — `grantCastFromGraveyard { includesLand }` is the
    // "you may PLAY that card this turn" form over a card a preceding `mill`
    // `bindAll` put into the graveyard: the canned run never runs the mill, so
    // the binding is empty and no permission is stamped to assert. The Op's own
    // interpreter tests (graveyardLandPlayGrant.test.ts) own the outcome; this
    // form is op-covered, unlike the choice-binding form the Op's table row
    // names.
    if (
        op.op === "grantCastFromGraveyard" &&
        op.includesLand === true &&
        "ref" in op.card &&
        isMilledBinding(op.card.ref, req)
    ) {
        skipBecause(
            req,
            "op-own-tests",
            `Op "grantCastFromGraveyard" with includesLand grants a PLAY permission off a card a preceding mill bound (CR 305.1) — covered by the Op's interpreter tests`
        );
        return;
    }
    if (op.op === "createTokenCopy" && analyseSourceTokenCopy(op, req)) return;
    if (op.op === "payVariableMana" && admitVariablePayment(op, req)) return;
    if (
        op.op === "exileAndReturnTransformed" &&
        analyseSourceTransform(op, req)
    )
        return;
    if (isScenarioSkipped(op)) {
        // `mill` is a table row; its `bindAll` is what a later land-inclusive
        // grant may name (`isMilledCardGrant`). Recorded without reading a
        // field: the op/skip snapshot probes this branch with a bare stub.
        if (op.op === "mill") req.milledOps.push(op);
        // A mill a pick from among its cards may claim holds its skip back.
        if (op.op === "mill" && recordMilledSet(op, req)) return;
        if (op.op === "mill" && recordSeededMill(op, req)) return;
        const row: ScenarioSkipRow = SCENARIO_SKIPS[op.op];
        skipBecause(req, row.code, row.reason);
        return;
    }
    switch (op.op) {
        case "forEach":
            analyseForEach(op, req);
            return;
        case "returnExiledForSource":
            analyseBundleReturn(req);
            return;
        case "attach":
            analyseAttach(op, req);
            return;
        case "counter":
            analyseCounter(op, req);
            return;
        case "dealDamage":
            analyseValue(op.amount, req);
            if ("player" in op.to) {
                analysePlayer(op.to.player, req, false);
            } else if ("target" in op.to) {
                recordSlot(req, op.to.target, "permanent");
            } else if ("attackTargetOf" in op.to) {
                // CR 506.2 (issue #3244) — the recipient is whatever the
                // creature is attacking, and the canned generator declares no
                // combat.
                skipBecause(
                    req,
                    "unmodelled-object-or-zone",
                    "recipient is the player or planeswalker a creature is attacking — the canned generator declares no combat"
                );
            } else if (eventSubjectFor(req, op.to) !== undefined) {
                // The object a trigger's firing event names ("deals 4 damage
                // to that creature"): the seeded filler creature.
                recordSubject(req, op.to);
            } else {
                // `{ ref: "$each" }` — only reachable inside a forEach body,
                // which `analyseForEach` reads itself; this is the nested walk
                // of a skipped script.
                skipBecause(
                    req,
                    "source-or-each-subject",
                    `object ref "${op.to.ref}" — recipient depends on a forEach iteration`
                );
            }
            return;
        case "delayedTrigger":
            analyseDelayedTrigger(op, req);
            return;
        case "dealDamageToEach":
            analyseValue(op.amount, req);
            // A creature half sweeps whatever the scenario's boards hold, which
            // the canned fixtures do not size per script; the Op's own test
            // (`dealDamageToEach.test.ts`) pins that half. A players-only
            // script is asserted by its life deltas.
            if (op.creatures !== undefined) {
                skipBecause(
                    req,
                    "unmodelled-object-or-zone",
                    "creature half sweeps every creature on the boards, which the canned generator does not size per script"
                );
            }
            return;
        case "draw":
            analysePlayer(op.player, req, true);
            analyseValue(op.count, req);
            return;
        case "gainLife":
        case "loseLife":
        case "addPlayerCounter":
            analysePlayer(op.player, req, false);
            analyseSignedValue(op.amount, req);
            return;
        case "restrictCasting":
            // CR 601.3a (issue #1057) — a turn-scoped cast lock on a player; the
            // deterministic outcome is the player id (with its optional
            // cardTypes filter, issue #1124) landing in
            // state.cannotCastSpellsThisTurn (asserted below).
            analysePlayer(op.player, req, false);
            return;
        case "grantCastTiming":
            // CR 601.3b (Teferi +1) — a per-player "cast as though flash" grant;
            // the deterministic outcome is the player id landing in
            // state.castTimingFlashGrants (asserted below).
            analysePlayer(op.player, req, false);
            return;
        case "reduceSpellCostThisTurn":
            // CR 601.2f / 514.2 (issue #3340, Urza +2) — a floating turn-scoped
            // cost reduction on the named player's casts; the deterministic
            // outcome is the entry landing in state.spellCostReductionsThisTurn
            // (asserted below).
            analysePlayer(op.player, req, false);
            return;
        case "grantSpellManaSubstitution":
            // CR 609.4b / 118.14 (issue #2890, North Star) — a per-player
            // one-shot "spend mana as though any type/color" grant; the
            // deterministic outcome is the player id landing in
            // state.spellManaSubstitutionGrants (asserted below).
            analysePlayer(op.player, req, false);
            return;
        case "grantManaSubstitution":
            // CR 609.4b / 514.2 (issue #3811, False Dawn) — a per-player
            // until-end-of-turn "spend `from` mana as though any color" grant;
            // the deterministic outcome is the entry landing in
            // state.manaSubstitutionGrantsThisTurn (asserted below).
            analysePlayer(op.player, req, false);
            return;
        case "replaceManaProductionColor":
            // CR 614.1a / 514.2 (issue #3811, False Dawn) — a per-player
            // until-end-of-turn production-colour replacement; the
            // deterministic outcome is the colour landing in
            // state.manaProductionColorThisTurn (asserted below).
            analysePlayer(op.player, req, false);
            return;
        case "restrictActivation":
            // CR 602.1 / 605.1a (issue #1124) — a turn-scoped ability-activation
            // lock on a player; the deterministic outcome is the player id
            // landing in state.cannotActivateAbilitiesThisTurn (asserted below).
            analysePlayer(op.player, req, false);
            return;
        case "restrictLandPlay":
            // CR 305.1 / 101.2 (issue #2145) — a turn-scoped land-play lock on
            // a player; the deterministic outcome is the player id landing in
            // state.cannotPlayLandsThisTurn (asserted below).
            analysePlayer(op.player, req, false);
            return;
        case "restrictLifeGain":
            // CR 119.7 / 611.2a (issue #3239) — a game-long life-gain lock on
            // a player, or a "this turn" one (CR 514.2, issue #11229); the
            // deterministic outcome is a `cantGainLife` entry landing in
            // state.playerRestrictions (asserted below).
            analysePlayer(op.player, req, false);
            return;
        case "grantExtraLandDrops":
            // CR 305.2 (issue #7220) — turn-scoped additional land plays for
            // a player; the deterministic outcome is the player's grant
            // landing in state.extraLandDropsThisTurn (asserted below).
            analysePlayer(op.player, req, false);
            return;
        case "grantOutsideGamePlays":
            // CR 400.11b (issue #9473) — turn-scoped plays from outside the
            // game for a player; the deterministic outcome is the player's
            // count growing in state.outsideGamePlaysThisTurn (asserted
            // below).
            analysePlayer(op.player, req, false);
            return;
        case "skipDrawStepThisTurn":
            // CR 504.1 (issue #1097 — Elfhame Sanctuary) — a one-shot
            // draw-step-skip flag on a player; the deterministic outcome is
            // the player id landing in state.skipDrawStepThisTurn (asserted
            // below). The shipped card always wraps this Op behind a
            // `mayPay`, which already skips the WHOLE script upstream — this
            // case only fires for a hypothetical future card that uses the
            // Op bare.
            analysePlayer(op.player, req, false);
            return;
        case "grantGraveyardPlay":
            // CR 305.1-analog / 601 (issue #1149) — a turn-scoped graveyard
            // play/cast permission grant on a player; the deterministic
            // outcome is the player id (with its actions/maxManaValue) landing
            // in state.graveyardPlayPermissionThisTurn (asserted below).
            analysePlayer(op.player, req, false);
            return;
        case "armGraveyardRedirect":
            // CR 614 (issue #1145 / #1149) — a turn-scoped graveyard-bound
            // redirect grant on a player; the deterministic outcome is the
            // player id landing in state.graveyardBoundRedirectThisTurn
            // (asserted below).
            analysePlayer(op.player, req, false);
            if (resolveScenarioPlayer(op.player, req) !== "ref")
                req.redirectedPlayers.add(assertionPlayerId(op.player));
            return;
        case "addMana":
            // CR 106.1 (issue #850) — mana added to a player's pool is a
            // deterministic same-resolution outcome. The default recipient is
            // the resolving controller (a ritual); a ref player is unmodelable
            // (analysePlayer records the skip).
            analysePlayer(op.player ?? "controller", req, false);
            // A computed per-colour amount is analysed like any other numeric
            // position (the same skip reasons, the same seeded reads).
            {
                const amountList = Object.values(op.mana);
                for (let i = 0; i < amountList.length; i++) {
                    const amount = amountList[i];
                    analyseValue(amount, req);
                }
            }
            // CR 607.2d — the colour is the source's own stored choice, which
            // only a source this run seeds on the battlefield can carry.
            if (op.mana.chosen !== undefined) {
                if (seedableSource(req) === undefined)
                    skipBecause(
                        req,
                        "unmodelled-object-or-zone",
                        `Op "addMana" reads the color a source this run does not seed chose`
                    );
                else {
                    req.sourceSubject = true;
                    req.readsSourceChosenColor = true;
                }
            }
            return;
        case "addManaOfProducedType": {
            // CR 106.1b + CR 605.4a — the Op reads the mana the FIRING tap
            // produced, so the scenario fires a seeded tap event (one {G})
            // even when the recipient is the controller and no `$event`
            // field names it. A host that fires no tap has none to seed.
            const recipient = op.player ?? "controller";
            analysePlayer(recipient, req, false);
            if (req.eventPlayer === undefined) {
                const tap = eventPlayerFor(req, "$event.controllerId");
                if (tap === undefined)
                    skipBecause(
                        req,
                        "unmodelled-object-or-zone",
                        `Op "addManaOfProducedType" reads a tap event this host does not fire`
                    );
                else recordEventPlayer(req, tap);
            }
            return;
        }
        case "drainManaPool": {
            // CR 106.4 (issue #5260) — the pool empties. The recipient is
            // seeded with floating mana so the emptying is observable; a ref
            // player is unmodelable (analysePlayer records the skip).
            analysePlayer(op.player, req, false);
            if (resolveScenarioPlayer(op.player, req) !== "ref")
                req.floatingManaPlayers.add(assertionPlayerId(op.player));
            return;
        }
        case "sacrifice":
            // CR 701.21a — "sacrifice this permanent": its controller moves the
            // ability's own source from the battlefield to its owner's
            // graveyard. Modelled only where the seeded source is still a
            // permanent the caster controls and nothing else in the script
            // reads it (`sourceSacrificeAdmitted`) — or the picks of a
            // recorded permanent pick (`analysePickSacrifice`); every other
            // shape (another `choice` Op's picks, an announced target, a
            // snapshot binding) is the card's own test.
            if (
                req.sourceSacrificeAdmitted &&
                op.permanents === undefined &&
                op.target !== undefined &&
                isSourceRef(op.target) &&
                subjectModelled(req, op.target)
            ) {
                recordSubject(req, op.target);
                return;
            }
            if (op.permanents !== undefined && op.bind !== undefined)
                req.pickSacrificeBindings.add(op.bind);
            if (analysePickSacrifice(op, req)) return;
            skipBecause(req, "choice-binding", SACRIFICE_SKIP_REASON);
            return;
        case "choice":
            analyseChoice(op, req);
            return;
        case "libraryLook":
            analyseLibraryLook(op, req);
            return;
        case "mayPay":
            analyseMayPay(op, req);
            return;
        case "discard":
            analyseDiscard(op, req);
            return;
        case "discardAtRandom":
            // CR 701.9b — a random discard. WHICH cards go is the seeded PRNG's
            // pick, but HOW MANY is the script's count, and every card of the
            // seeded hand is the same filler: the hand-to-graveyard delta is
            // deterministic, so the count (an announced X included) is sized.
            analysePlayer(op.player, req, false);
            analyseValue(op.count, req);
            if (resolveScenarioPlayer(op.player, req) === "ref") return;
            // One seeded hand serves one hand-size assertion, read off the
            // pre-resolution state: a second discard from the same hand would
            // see the first one's remainder. Not on the nested walk of a
            // skipped script: nothing there runs, and two branches of one `if`
            // each discarding are not two discards.
            if (
                req.sweepsRun &&
                req.discardingPlayers.has(assertionPlayerId(op.player))
            ) {
                skipBecause(
                    req,
                    "runtime-amount",
                    `Op "discardAtRandom" discards twice from one hand — the predicted hand size would be a guess`
                );
                return;
            }
            req.discardingPlayers.add(assertionPlayerId(op.player));
            return;
        case "destroy":
        case "airbend":
        case "exile":
            if ("target" in op.target) {
                recordSlot(req, op.target.target, "permanent");
            } else if (
                op.op === "destroy" &&
                eventSubjectFor(req, op.target) !== undefined
            ) {
                // CR 701.8a — "destroy that creature": the object the firing
                // event names is the seeded filler subject.
                recordSubject(req, op.target);
            } else {
                // `{ ref: "$each" }` — forEach-body only; see the forEach
                // `SCENARIO_SKIPS` row.
                skipBecause(
                    req,
                    "source-or-each-subject",
                    `object ref "${op.target.ref}" — target depends on a forEach iteration`
                );
            }
            return;
        case "animate":
            analyseAnimate(op, req);
            return;
        case "loseAbility":
            analyseLoseAbility(op, req);
            return;
        case "pump":
            // `pump` (issue #840) adds a temporary P/T buff (CR 613.4c). The
            // generator asserts it on an announced permanent slot or a
            // seedable `$source` (it seeds a permanent there and reads the
            // effective P/T delta after resolution). A non-literal amount goes
            // through `analyseValue` like every other amount (`counters`'
            // pattern): a seeded count set, an announced X or an event amount
            // is predicted, anything else raises that value's own skip. A
            // `$each` (or spell-site `$source`) target is not modelled — skip
            // and let the card's own per-card test cover it.
            if (!subjectModelled(req, op.target)) {
                skipBecause(
                    req,
                    "source-or-each-subject",
                    `Op "pump" targets $source/$each — covered by the card's own per-card test`
                );
                return;
            }
            analyseSignedValue(op.power, req);
            analyseSignedValue(op.toughness, req);
            recordSubject(req, op.target);
            return;
        case "counters":
            // `counters` (issue #841) puts/removes counters (CR 122). The
            // generator can assert a FIXED-count ADD on an announced permanent
            // slot or a trigger's `$event` object (it seeds a filler creature
            // there and reads the counter tally after resolution). A
            // non-literal count goes through `analyseValue` like every other
            // amount (issue #5267): a chosen-cost X at an announcing host
            // (CR 107.3a — "{X}{X}, {T}: Put X charge counters"), a seeded
            // count set or event amount is predicted; anything else raises
            // that value's own skip. A `$each` (or spell-site `$source`)
            // target is not modelled — skip and let the card's own per-card
            // test cover it. A `remove` needs counters to take: see
            // `analyseCounterRemoval`.
            if (op.action !== "add") {
                analyseCounterRemoval(op, req);
                return;
            }
            if (!subjectModelled(req, op.target)) {
                skipBecause(
                    req,
                    "source-or-each-subject",
                    `Op "counters" targets $source/$each — covered by the card's own per-card test`
                );
                return;
            }
            analyseValue(op.count, req);
            recordSubject(req, op.target);
            if (isSourceRef(op.target)) req.sourceCounterWrites.add(op.counter);
            return;
        case "setColor":
        case "setSubtype":
        case "setBasePT":
            analyseCharacteristicSet(op, req);
            return;
        case "setLevel":
            // `setLevel` (issue #3234) sets a permanent's class level
            // (CR 717.2a). The generator can assert it on an announced
            // permanent slot (it seeds a filler permanent there — level 1 by
            // CR 717.2d, since nothing seeds a level — and reads the level
            // after resolution) and, since a class level bar is printed on the
            // Class it levels (CR 717.2a), on an ability's own `$source` —
            // against the generic filler permanent, which is what that proves
            // and all it proves: the level lands, not that a Class card's own
            // bar reads right (Stormchaser's Talent's per-card test and the
            // Op's interpreter test stay the behavioural guarantors). A `$each`
            // (or spell-site `$source`) target is not modelled.
            if (!subjectModelled(req, op.target)) {
                skipBecause(
                    req,
                    "source-or-each-subject",
                    `Op "setLevel" targets $source/$each — covered by the Op's interpreter test and the card's own per-card test`
                );
                return;
            }
            recordSubject(req, op.target);
            return;
        case "monstrosity":
            // `monstrosity` (issue #3217, CR 701.37a) puts N +1/+1 counters on
            // a not-yet-monstrous permanent and makes it monstrous. Modelled
            // exactly like `setLevel`: an announced permanent slot or an
            // ability's own `$source`, against the generic filler permanent
            // (never monstrous — nothing seeds the designation). A `$each`
            // target or a `ref`/`count` N (Monstrosity X) is not modelled.
            if (!subjectModelled(req, op.target)) {
                skipBecause(
                    req,
                    "source-or-each-subject",
                    `Op "monstrosity" targets $each — covered by the Op's interpreter test`
                );
                return;
            }
            if (typeof op.count !== "number") {
                skipBecause(
                    req,
                    "runtime-amount",
                    `Op "monstrosity" uses a ref/count N the canned generator does not model — covered by the Op's interpreter test`
                );
                return;
            }
            recordSubject(req, op.target);
            return;
        // `becomeSolved` (CR 720.3a) — the same shape, the solved designation.
        case "becomeSolved":
        case "becomeSaddled":
            // `becomeSaddled` (CR 702.171a) stamps the saddled designation.
            // Modelled like `monstrosity`: an announced permanent slot or an
            // ability's own `$source`, against the generic filler permanent
            // (never saddled — nothing seeds the designation).
            if (!subjectModelled(req, op.target)) {
                skipBecause(
                    req,
                    "source-or-each-subject",
                    `Op "${op.op}" targets $each — covered by the Op's interpreter test`
                );
                return;
            }
            recordSubject(req, op.target);
            return;
        case "becomePrepared":
            // `becomePrepared` (issue #3689, CR 723.3a) gives a permanent the
            // prepared designation. Modelled like `monstrosity`: an announced
            // permanent slot or an ability's own `$source`, against the
            // generic filler permanent — which has no prepare spell, so what
            // the canned run proves is CR 723.3a's refusal (no designation,
            // no exiled copy). The gaining half is the Op's interpreter test.
            if (!subjectModelled(req, op.target)) {
                skipBecause(
                    req,
                    "source-or-each-subject",
                    `Op "becomePrepared" targets $each — covered by the Op's interpreter test`
                );
                return;
            }
            recordSubject(req, op.target);
            return;
        case "tapUntap":
            // `tapUntap` (issue #842) taps/untaps a permanent (CR 701.26). The
            // generator can assert a TAP on an announced permanent slot or on
            // an ability's own source (it seeds a filler permanent there —
            // untapped by default — and reads its tap state after resolution),
            // and an UNTAP of the source, which it then seeds tapped (issue
            // #3831). An untap of an announced slot (the canned generator
            // seeds untapped permanents, so there is nothing to observe) or a
            // `$each` target is not modelled — skip and let the card's own
            // per-card test cover it.
            if (op.action !== "tap" && !isSourceRef(op.target)) {
                skipBecause(
                    req,
                    "untapped-seed",
                    `Op "tapUntap" untaps a permanent the canned generator already seeds untapped — covered by the Op's interpreter tests`
                );
                return;
            }
            if (!subjectModelled(req, op.target)) {
                skipBecause(
                    req,
                    "source-or-each-subject",
                    `Op "tapUntap" targets $source/$each — covered by the card's own per-card test`
                );
                return;
            }
            if (isSourceRef(op.target)) {
                // One seeded tap state serves one final-state assertion: a
                // script that both taps and untaps its source is order-
                // dependent, which the canned run does not model.
                if (
                    req.sourceTapAction !== undefined &&
                    req.sourceTapAction !== op.action
                ) {
                    skipBecause(
                        req,
                        "source-or-each-subject",
                        `Op "tapUntap" both taps and untaps $source — the canned run asserts one final tap state`
                    );
                    return;
                }
                req.sourceTapAction = op.action;
            }
            recordSubject(req, op.target);
            return;
        case "becomeCopy":
            analyseBecomeCopy(op, req);
            return;
        case "selectAtRandom":
            analyseSelectAtRandom(op, req);
            return;
        case "moveZone":
            analyseMoveZone(op, req);
            return;
        case "skipNextUntap":
            // `skipNextUntap` (PRD #795, CR 302.6/502.1) arms a one-shot
            // "doesn't untap next untap step" flag on a permanent. The
            // generator can assert it on an announced permanent slot (it seeds
            // a filler creature there and reads `skipNextUntap` after
            // resolution). A `$each` (or spell-site `$source`) target is not modelled — skip
            // and let the card's own per-card test cover it.
            if (!subjectModelled(req, op.target)) {
                skipBecause(
                    req,
                    "source-or-each-subject",
                    `Op "skipNextUntap" targets $source/$each — covered by the card's own per-card test`
                );
                return;
            }
            recordSubject(req, op.target);
            return;
        case "returnToHandAtNextUntap":
            // `returnToHandAtNextUntap` (issue #5509, CR 502.3) marks a
            // permanent for the controller's next untap step. Assertable on an
            // announced permanent slot (a filler creature is seeded there and
            // the mark is read after resolution); a `$each` / spell-site
            // `$source` subject is skipped, covered by the Op's own test.
            if (!subjectModelled(req, op.target)) {
                skipBecause(
                    req,
                    "source-or-each-subject",
                    `Op "returnToHandAtNextUntap" targets $source/$each — covered by the Op's own permanent test`
                );
                return;
            }
            recordSubject(req, op.target);
            return;
        case "grantAbility":
            // `grantAbility` (issue #843) grants a keyword static ability to a
            // permanent for a duration (CR 611.2a / 613.1f). The generator can
            // assert a grant on an announced permanent slot (it seeds a filler
            // creature there and reads its `staticAbilities` after resolution).
            // A keyword grant on `$each` reaches here only outside a planned
            // sweep (`permanentBodyOutcome` reads the keyword back off every
            // member); that, and a spell-site `$source`, is not modelled.
            //
            // CR 611.2a — an INDEFINITE activated-ability grant to a card an
            // earlier Op BOUND (`revealUntilMatch` into exile): the recipient
            // is a card in exile named by a binding, a form no canned
            // scenario seeds. The Op's exile-recipient leg is covered by its
            // own test (`trk/__tests__/red.test.ts`).
            if (
                op.grantedActivatedId !== undefined &&
                op.duration === undefined &&
                "ref" in op.target &&
                !isSourceRef(op.target) &&
                op.target.ref !== "$each"
            ) {
                skipBecause(
                    req,
                    "op-own-tests",
                    `Op "grantAbility" grants an activated ability to a card an earlier Op bound in exile — covered by the Op's exile-recipient tests`
                );
                return;
            }
            if (!subjectModelled(req, op.target)) {
                skipBecause(
                    req,
                    "source-or-each-subject",
                    `Op "grantAbility" targets $source/$each — covered by the card's own per-card test`
                );
                return;
            }
            recordSubject(req, op.target);
            return;
        case "addSubtype":
            // `addSubtype` (issue #1194) adds a subtype to a permanent
            // INDEFINITELY (CR 613.1d layer 4). The generator can assert an
            // add on an announced permanent slot (it seeds a filler creature
            // there and reads `subtypes` after resolution). A `$each` (or
            // spell-site `$source`) target is not modelled — skip and let the card's own
            // per-card test cover it.
            if (!subjectModelled(req, op.target)) {
                skipBecause(
                    req,
                    "source-or-each-subject",
                    `Op "addSubtype" targets $source/$each — covered by the card's own per-card test`
                );
                return;
            }
            // CR 303.4 / 704.5m — a grant that makes the target an AURA is not
            // scenarioizable: the canned scenario attaches it to nothing, so
            // the attachment SBA correctly bins it before the check can read
            // its subtypes. The observable outcome there is the attachment
            // itself, which needs the effect's own `attach` leg.
            if (op.subtype === "Aura" || op.enchantRestriction) {
                skipBecause(
                    req,
                    "unmodelled-object-or-zone",
                    `Op "addSubtype" grants the Aura subtype (CR 303.4) — attachment is not modelled by the canned scenario`
                );
                return;
            }
            recordSubject(req, op.target);
            return;
        case "regenerate":
            // CR 701.19a (issue #846) — a regeneration shield is a replacement
            // effect that sits DORMANT until a later destroy event consumes it;
            // the canned scenario never destroys anything afterwards, so the
            // shield's CONSUMPTION is the Op's own interpreter tests (per-Op
            // regime). Its REGISTRATION is observable in the same resolution —
            // the shield count on the permanent rises by one — so the generator
            // asserts that on an announced permanent slot or on an ability's
            // own source (issue #3831: "Regenerate this creature"). A `$each`
            // target is not modelled.
            if (!subjectModelled(req, op.target)) {
                skipBecause(
                    req,
                    "source-or-each-subject",
                    `Op "regenerate" targets $source/$each — covered by the card's own per-card test`
                );
                return;
            }
            recordSubject(req, op.target);
            return;
        case "phaseOut":
            // CR 702.26b (issue #4573) — the permanent leaves the battlefield
            // silently into a phased-out bundle; observable in the same
            // resolution on an announced permanent slot or an ability's own
            // source. A `$each` target is not modelled.
            if (!subjectModelled(req, op.target)) {
                skipBecause(
                    req,
                    "source-or-each-subject",
                    `Op "phaseOut" targets $source/$each — covered by the card's own per-card test`
                );
                return;
            }
            recordSubject(req, op.target);
            return;
        case "fight":
            // CR 701.14a (issue #2013) — both combatants must be seeded
            // permanents (an announced slot, or the ability's own source) for
            // the mutual damage to be observable; a `$each` / bound combatant
            // is the card's own test.
            if (
                !subjectModelled(req, op.creature) ||
                !subjectModelled(req, op.other)
            ) {
                skipBecause(
                    req,
                    "source-or-each-subject",
                    `Op "fight" names a $each/bound combatant — covered by the card's own per-card test`
                );
                return;
            }
            recordSubject(req, op.creature);
            recordSubject(req, op.other);
            return;
        case "preventRegeneration":
            // `preventRegeneration` (CR 701.19c, issue #1283) sets an IMMEDIATE
            // `cantBeRegeneratedThisTurn` flag on the target creature,
            // observable in the same resolution. The generator can assert it on an announced
            // permanent slot (it seeds a filler creature there and reads the
            // flag after resolution). A `$each` (or spell-site `$source`) target is not
            // modelled — skip and let the card's own per-card test cover it.
            if (!subjectModelled(req, op.target)) {
                skipBecause(
                    req,
                    "source-or-each-subject",
                    `Op "preventRegeneration" targets $source/$each — covered by the card's own per-card test`
                );
                return;
            }
            recordSubject(req, op.target);
            return;
        case "exileOnDeath":
            // `exileOnDeath` (CR 614.1a, issue #1095) sets an IMMEDIATE
            // `exileOnDeath` flag on the target creature — like
            // `preventRegeneration` right above, the outcome is observable in
            // the same resolution, so the generator asserts it on an announced
            // permanent slot or on an ability's own source. A `$each` (or spell-site `$source`) target is not modelled — skip and let
            // the card's own per-card test cover it.
            if (!subjectModelled(req, op.target)) {
                skipBecause(
                    req,
                    "source-or-each-subject",
                    `Op "exileOnDeath" targets $source/$each — covered by the card's own per-card test`
                );
                return;
            }
            recordSubject(req, op.target);
            return;
        case "exileOnLeave":
            // `exileOnLeave` (CR 614.1a, issue #8165) sets an IMMEDIATE flag,
            // observable in the same resolution, on any permanent subject.
            if (!subjectModelled(req, op.target)) {
                skipBecause(
                    req,
                    "source-or-each-subject",
                    `Op "exileOnLeave" targets $source/$each — covered by the card's own per-card test`
                );
                return;
            }
            recordSubject(req, op.target);
            return;
        case "lockDamage":
            // `lockDamage` (CR 615.12 / 614.9, issue #2231) sets an IMMEDIATE
            // `damageLockThisTurn` flag on the target creature — the same shape
            // as `exileOnDeath` right above, observable in the same resolution.
            // A `$each` (or spell-site `$source`) target is not modelled — skip and let the
            // card's own per-card test cover it.
            if (!subjectModelled(req, op.target)) {
                skipBecause(
                    req,
                    "source-or-each-subject",
                    `Op "lockDamage" targets $source/$each — covered by the card's own per-card test`
                );
                return;
            }
            recordSubject(req, op.target);
            return;
        case "suppressDamagePrevention":
            // `suppressDamagePrevention` (CR 615.12, issue #3303) — the
            // GAME-scoped sibling of `lockDamage` right above. It has no fields
            // at all, so there is nothing to seed and no slot to record: it
            // sets `state.damageUnpreventableThisTurn` in the SAME resolution,
            // which its `OP_ASSERTORS` entry reads straight off the post-state.
            // No skip is owed — unlike `becomeMonarch` / `winGame`, this global
            // flag needs no seeded board to be observable.
            return;
        case "markAssignsNoCombatDamage":
            // `markAssignsNoCombatDamage` (CR 510.1c, issue #1283) pushes a
            // combat-only, id-scoped entry onto the IMMEDIATE
            // `state.sourcePreventionShields` list (observable in the same
            // resolution). The generator asserts it
            // on an announced permanent slot (seeds a filler creature there and
            // reads the array after resolution). A `$each` (or spell-site `$source`) target is
            // not modelled — skip and let the card's own per-card test cover it.
            if (!subjectModelled(req, op.target)) {
                skipBecause(
                    req,
                    "source-or-each-subject",
                    `Op "markAssignsNoCombatDamage" targets $source/$each — covered by the card's own per-card test`
                );
                return;
            }
            recordSubject(req, op.target);
            return;
        case "createToken":
            // createToken (issue #847) creates token permanents on the
            // controller's battlefield — a deterministic same-resolution
            // outcome the generator asserts directly (it seeds no tokens, so
            // the post-run token count IS the created count). A runtime
            // `count` goes through the shared amount analysis, exactly like
            // any other Op's amount: what it models (an announced X, CR
            // 107.3a; counters on `$source`, CR 608.2h; a count set; the
            // firing event's magnitude) it seeds and `predictAmount` reads
            // back, and what it does not model it skips under its own
            // reason. A targeted player (CR 111.2 — "target opponent creates
            // …") is the announced slot, seeded as the opponent; so is a
            // player the seeded firing event names ("that player creates …",
            // `eventPlayerFor`). Any other ref controller is not modelled —
            // skip and let the card's own per-card test cover it.
            recordMadeToken(op, req);
            if (op.count !== undefined && typeof op.count !== "number")
                analyseValue(op.count, req);
            // CR 702.5d — "enchanted player creates …": `$host` as a player,
            // the opponent the seeded Aura is attached to.
            if (
                typeof op.controller === "object" &&
                ("target" in op.controller ||
                    ("ref" in op.controller &&
                        (op.controller.ref === "$host" ||
                            eventPlayerFor(req, op.controller.ref) !==
                                undefined)))
            )
                analysePlayer(op.controller, req, false);
            else if (
                op.controller !== "controller" &&
                op.controller !== "opponent"
            ) {
                skipBecause(
                    req,
                    "runtime-amount",
                    `Op "createToken" controller is a targeted/ref player the canned generator does not model — covered by the card's own per-card test`
                );
                return;
            }
            // CR 303.4i — an Aura token is created only when the object it
            // enters attached to is there, so that object is seeded.
            if (op.attachTo !== undefined) {
                if (!subjectModelled(req, op.attachTo)) {
                    skipBecause(
                        req,
                        "source-or-each-subject",
                        `Op "createToken" attaches the token to a $source/$each the canned generator does not seed — covered by the Op's interpreter tests`
                    );
                    return;
                }
                recordSubject(req, op.attachTo);
            }
            return;
        case "emblem":
            // CR 114 (issue #1221) — creating an emblem appends one command-zone
            // object owned by the resolved controller, a deterministic
            // same-resolution outcome (the canned scenario seeds no emblems).
            // A targeted / ref owner is not modelled — skip and let the card's
            // own per-card test cover it.
            if (
                op.controller !== undefined &&
                op.controller !== "controller" &&
                op.controller !== "opponent"
            ) {
                skipBecause(
                    req,
                    "runtime-amount",
                    `Op "emblem" controller is a targeted/ref player the canned generator does not model — covered by the card's own per-card test`
                );
                return;
            }
            return;
        default: {
            // Exhaustiveness guard: a registered Op with no analyser branch is
            // a skip, not a silent pass.
            const _never: never = op;
            void _never;
            skipBecause(
                req,
                "unanalysed",
                `no scenario analyser for Op "${(op as EffectOp).op}"`
            );
        }
    }
}

// --- Scenario construction --------------------------------------------------

/** Builds the canned GameState + announced targets satisfying `req`, or the
 *  skips that say why a requirement cannot be met. */
/** Seeds each forced pick's pool into the caster's graveyard
 *  (`analyseSelectAtRandom`): `count + 1` cards hydrated to match the filter,
 *  and — when the pick filters — one card of a type it does not name. */
function seedRandomPools(
    req: Requirements,
    graveyard: CardInstanceState[]
): Record<string, SeededRandomPool> | undefined {
    if (req.randomPicks.size === 0) return undefined;
    const pools: Record<string, SeededRandomPool> = {};
    req.randomPicks.forEach((pick, bind) => {
        const prefix = `gen-pick-${bind.replace(/^\$/, "")}`;
        const pool = spawnMatching(
            countFillerId(pick.filter),
            CASTER_ID,
            "graveyard",
            pick.count + 1,
            prefix
        );
        graveyard.push(...pool);
        const decoy = randomPickDecoy(pick.filter, `${prefix}-decoy`);
        if (decoy !== undefined) graveyard.push(decoy);
        pools[bind] = {
            ids: pool.map((card) => card.id),
            count: pick.count,
            ...(decoy === undefined ? {} : { decoyId: decoy.id }),
        };
    });
    return pools;
}

/**
 * CR 603.6c / 603.10a — the firing event of a self leaves-the-battlefield
 * ability whose script reads the counters its source departed with: a
 * `PERMANENT_LEFT` naming the source (`SOURCE_PERMANENT_ID`, the id the caller
 * pushes the stack item's `triggerSourceId` under) carrying the seeded counts
 * as `countersBeforeLeave`. The source itself is on no board — it left, and
 * what it became is a new object (CR 400.7) — so the engine answers the read
 * from the event (CR 608.2h). Undefined when the script reads no such count;
 * a skip when something else would also need the source or the one firing
 * event (CR 603.2), or a count set or sweep would be sized around a source
 * that is not there.
 */
function departureEvent(
    req: Requirements,
    sourceCounters: Readonly<Record<string, number>> | undefined,
    sourcePermanentId: string | undefined,
    otherEventRead: { readonly ref: string } | undefined,
    sweepCount: number
): { event: PermanentLeftEvent } | { skip: SmokeSkip[] } | undefined {
    const source = departedSource(req);
    if (
        req.sourceDepartureRead !== true ||
        source === undefined ||
        sourceCounters === undefined
    )
        return undefined;
    const clash =
        sourcePermanentId !== undefined
            ? "a seeded $source permanent"
            : otherEventRead !== undefined
              ? `the firing event ${otherEventRead.ref} reads`
              : req.countSets.length > 0 || sweepCount > 0
                ? "a count set or sweep sized around the source"
                : undefined;
    if (clash !== undefined)
        return {
            skip: [
                {
                    code: "runtime-amount",
                    reason: `amount reads the counters a departed $source left with beside ${clash} — the canned scenario builds one departure`,
                },
            ],
        };
    return {
        event: {
            type: "PERMANENT_LEFT",
            instanceId: SOURCE_PERMANENT_ID,
            controllerId: CASTER_ID,
            ownerId: CASTER_ID,
            types: source.types,
            subtypes: source.subtypes ?? [],
            wasAura: false,
            toZone: source.departedTo!,
            countersBeforeLeave: sourceCounters,
        },
    };
}

/**
 * CR 603.10a — the firing event of an ability whose script reads the counters
 * ANOTHER object left the battlefield with (`{ departed: true }` on a host
 * whose own source did not depart): a creature's `PERMANENT_LEFT` carrying the
 * seeded counts. The object is on no board — the engine answers from the event
 * (CR 608.2h). A skip when something else would need the one firing event, or
 * a count set or sweep would be sized around it.
 */
function departedObjectEvent(
    req: Requirements,
    otherEventRead: { readonly ref: string } | undefined,
    sweepCount: number
): { event: PermanentLeftEvent } | { skip: SmokeSkip[] } | undefined {
    if (req.departedCounterReads.size === 0) return undefined;
    const clash =
        otherEventRead !== undefined
            ? `the firing event ${otherEventRead.ref} reads`
            : req.countSets.length > 0 || sweepCount > 0
              ? "a count set or sweep sized around the departed object"
              : undefined;
    if (clash !== undefined)
        return {
            skip: [
                {
                    code: "runtime-amount",
                    reason: `amount reads the counters a departed object left with beside ${clash} — the canned scenario builds one departure`,
                },
            ],
        };
    return {
        event: {
            type: "PERMANENT_LEFT",
            instanceId: DEPARTED_OBJECT_ID,
            controllerId: CASTER_ID,
            ownerId: CASTER_ID,
            types: ["Creature"],
            subtypes: [],
            wasAura: false,
            toZone: "graveyard",
            countersBeforeLeave: Object.fromEntries(
                [...req.departedCounterReads].map((type) => [
                    type,
                    SMOKE_SOURCE_COUNTERS,
                ])
            ),
        },
    };
}

/** A caster-graveyard card a filtering pick must pass over: a type the filter
 *  does not name, with a subtype no filter names. None for an unfiltered pick —
 *  every card is in its pool. */
function randomPickDecoy(
    filter: RandomPickFilter,
    id: string
): CardInstanceState | undefined {
    if (filter.type === undefined && filter.subtype === undefined)
        return undefined;
    const named = new Set(
        filter.type === undefined ? [] : [filter.type].flat()
    );
    const type = ["Land", "Artifact", "Enchantment"].find(
        (candidate) => !named.has(candidate)
    )!;
    return makeInstance(countFillerId({ type, subtype: "Gen-Decoy" }), {
        id,
        controllerId: CASTER_ID,
        ownerId: CASTER_ID,
        zone: "graveyard",
    });
}

function raisedLife(req: Requirements, seat: string): { life?: number } {
    return req.raisedLife?.has(seat) ? { life: SMOKE_RAISED_LIFE } : {};
}

/** The bundles a scenario arms before a `returnExiledForSource` resolves, by
 *  the id of the card each holds and its owner. */
export interface SeededHeldBundles {
    /** Held by the seeded source: the return puts it back. */
    readonly returnedId: string;
    /** Held by another source: the return leaves it in exile. */
    readonly keptId: string;
    readonly ownerId: string;
}

const HELD_BUNDLE_RETURNED_ID = "gen-held-returned";
const HELD_BUNDLE_KEPT_ID = "gen-held-kept";
const HELD_BUNDLE_OTHER_SOURCE_ID = "gen-held-other-source";

/**
 * CR 610.3 / 701.13a — what the card's own exile half did before its return
 * resolves: the opponent's filler creature, controlled by the caster, exiled
 * through the same `exileWithAttachments` primitive the Op calls, in a bundle
 * keyed to the seeded source; and an opponent's filler held by another
 * source, which "each permanent exiled with it" never names. The returned
 * card's last controller is not its owner, so "under its owner's control"
 * (CR 610.3c) has a wrong answer to tell apart.
 */
function armHeldBundles(state: GameState): SeededHeldBundles {
    const caster = findPlayer(state, CASTER_ID);
    const opponent = findPlayer(state, OPPONENT_ID);
    caster.battlefield.push(
        makeInstance(FILLER_CARD_ID, {
            id: HELD_BUNDLE_RETURNED_ID,
            controllerId: CASTER_ID,
            ownerId: OPPONENT_ID,
            zone: "battlefield",
        })
    );
    opponent.battlefield.push(
        makeInstance(FILLER_CARD_ID, {
            id: HELD_BUNDLE_KEPT_ID,
            controllerId: OPPONENT_ID,
            ownerId: OPPONENT_ID,
            zone: "battlefield",
        })
    );
    const arm = (id: string, sourceId: string): void => {
        exileWithAttachments(state, id, {
            sourceId,
            returnTapped: false,
            includeAttachments: false,
        });
    };
    arm(HELD_BUNDLE_RETURNED_ID, SOURCE_PERMANENT_ID);
    arm(HELD_BUNDLE_KEPT_ID, HELD_BUNDLE_OTHER_SOURCE_ID);
    return {
        returnedId: HELD_BUNDLE_RETURNED_ID,
        keptId: HELD_BUNDLE_KEPT_ID,
        ownerId: OPPONENT_ID,
    };
}

/** CR 610.3c — the source's bundle came back: its card on its owner's
 *  battlefield under its owner's control and out of exile, no bundle keyed to
 *  the source left; the other source's card still exiled and held. */
function heldBundleAssertion(scenario: Scenario): Assertion | null {
    const held = scenario.heldBundles;
    if (held === undefined) return null;
    const { returnedId, keptId, ownerId } = held;
    return {
        label: `returnExiledForSource returns the card exiled with $source under its owner's control, and leaves another source's card exiled`,
        check: (post) => {
            const exiled = (id: string): boolean =>
                post.players.some((p) => p.exile.some((c) => c.id === id));
            const back = findPlayer(post, ownerId).battlefield.find(
                (c) => c.id === returnedId
            );
            const bundles = post.exileHeld ?? [];
            const bad = [
                back?.controllerId === ownerId ? [] : [`${returnedId} back`],
                exiled(returnedId) ? [`${returnedId} still exiled`] : [],
                bundles.some((b) => b.sourceId === SOURCE_PERMANENT_ID)
                    ? ["$source still holds a bundle"]
                    : [],
                exiled(keptId) && bundles.some((b) => b.hostId === keptId)
                    ? []
                    : [`${keptId} released`],
            ].flat();
            return { ok: bad.length === 0, detail: bad.join(", ") };
        },
    };
}

function buildScenario(req: Requirements): Scenario | { skip: SmokeSkip[] } {
    settleChoiceDiscards(req);
    settleChoicePermanents(req);
    settleZonePicks(req);
    settleRandomPicks(req);
    settleHandCounts(req);
    settleSlotMoves(req);
    settleSourceMove(req);
    settleSourceTransform(req);
    if (req.skips.length > 0) return { skip: req.skips };

    // A permanent target lives on the OPPONENT's battlefield (so destroy/exile
    // outcomes are observable on p2 and never hit the caster's own board) —
    // except a `casterSlots` one, whose requirement admits only the caster's
    // own creature (CR 702.6a). Such a slot is modelled for its one reader
    // on an otherwise unsized board: another Op's assertor sizes its outcome
    // on the opponent's board, and a count set or sweep over the caster's
    // battlefield is sized without the seeded creature.
    // oxlint-disable-next-line tolaria/no-for-of -- a Set with an early exit, which forEach cannot take (issue #10126)
    for (const slot of req.casterSlots) {
        if (
            (req.slotReads.get(slot) ?? 0) <= 1 &&
            req.countSets.length === 0 &&
            req.sweeps.length === 0
        )
            continue;
        return {
            skip: [
                {
                    code: "target-slot-shape",
                    reason: `target slot ${slot} sits on the caster's battlefield, beside another Op reading it or a count set or sweep sizing that board — the prediction would be a guess`,
                },
            ],
        };
    }
    const targetPermanentIds: Record<number, string> = {};
    const targetBattlefield: CardInstanceState[] = [];
    const targets: TargetSelection[] = [];
    let sawPlayerSlot = false;
    let sawPermanentSlot = false;
    let sawGraveyardSlot = false;
    const targetGraveyardCardIds: Record<number, string> = {};
    const oppGraveyard: CardInstanceState[] = [];
    const targetSpellIds: Record<number, string> = {};

    // Target slots must be contiguous from 0 for the announce order to line up
    // (CR 601.2c). The generator only ever produces a single-slot script in the
    // catalogue today, but handle multiple defensively.
    const maxSlot = Math.max(-1, ...req.targetSlots.keys());
    for (let slot = 0; slot <= maxSlot; slot++) {
        const kind = req.targetSlots.get(slot);
        if (!kind) {
            return {
                skip: [
                    {
                        code: "target-slot-shape",
                        reason: `target slots are not contiguous (missing ${slot})`,
                    },
                ],
            };
        }
        if (kind === "player") {
            sawPlayerSlot = true;
            targets[slot] = { type: "player", id: OPPONENT_ID };
        } else if (kind === "spell") {
            // CR 405.1 — a spell on the stack, seeded once the state exists
            // (below): it sits beneath the item the caller pushes on top.
            const spellId = `gen-tgt-spell-${slot}`;
            targetSpellIds[slot] = spellId;
            targets[slot] = { type: "spell", id: spellId };
        } else if (kind === "graveyard-card") {
            // A card in a graveyard, owned by the opponent like the
            // permanent slots, so its move is observable on p2.
            sawGraveyardSlot = true;
            const cardId = `gen-tgt-gy-${slot}`;
            targetGraveyardCardIds[slot] = cardId;
            oppGraveyard.push(
                makeInstance(FILLER_CARD_ID, {
                    id: cardId,
                    controllerId: OPPONENT_ID,
                    ownerId: OPPONENT_ID,
                    zone: "graveyard",
                })
            );
            targets[slot] = {
                type: "graveyard-card",
                id: cardId,
                playerId: OPPONENT_ID,
            };
        } else {
            sawPermanentSlot = true;
            const permId = `gen-tgt-${slot}`;
            targetPermanentIds[slot] = permId;
            const seat = req.casterSlots.has(slot) ? CASTER_ID : OPPONENT_ID;
            const cardId = req.equipmentSlots.has(slot)
                ? sweepCardId(SWEEP_EQUIPMENT_SPEC)
                : FILLER_CARD_ID;
            targetBattlefield.push(
                makeInstance(cardId, {
                    id: permId,
                    controllerId: seat,
                    ownerId: seat,
                    zone: "battlefield",
                })
            );
            targets[slot] = { type: "permanent", id: permId };
        }
    }
    const sawSpellSlot = Object.keys(targetSpellIds).length > 0;
    if (
        sawSpellSlot &&
        (sawPlayerSlot || sawPermanentSlot || sawGraveyardSlot)
    ) {
        return {
            skip: [
                {
                    code: "target-slot-shape",
                    reason: "script mixes spell target slots with player, permanent or graveyard-card ones",
                },
            ],
        };
    }
    if (sawGraveyardSlot && (sawPlayerSlot || sawPermanentSlot)) {
        return {
            skip: [
                {
                    code: "target-slot-shape",
                    reason: "script mixes graveyard-card target slots with player or permanent ones",
                },
            ],
        };
    }

    // A hand another Op of the same script also fills (a draw) holds more
    // than the seeded cards at the discard, and a redirected graveyard never
    // receives them: the predicted delta would be a guess.
    // oxlint-disable-next-line tolaria/no-for-of -- a Map/Set with an early exit, which forEach cannot take (issue #10126)
    for (const pid of req.discardingPlayers) {
        if (!req.drawingPlayers.has(pid) && !req.redirectedPlayers.has(pid))
            continue;
        return {
            skip: [
                {
                    code: "runtime-amount",
                    reason: `Op "discardAtRandom" discards from a hand or into a graveyard another Op of the same script changes — the predicted delta would be a guess`,
                },
            ],
        };
    }
    // A settled discard pick's chooser holds `count + 1` cards, and the canned
    // answer is the last `count` of them (`analyseChoice`): an engine that
    // ignored the answer and discarded from the front of the hand mispredicts. Its hand is no
    // random discard's: `settleChoiceDiscards` gave up the pick otherwise.
    const choiceAnswers: Record<string, SeededChoiceAnswer> = {};
    const answeredHands = new Map<string, CardInstanceState[]>();
    req.choiceDiscards.forEach((pick, bind) => {
        const pid = assertionPlayerId(pick.choice.player);
        const hand = spawnFiller(
            pid,
            "hand",
            pick.count + 1,
            `gen-pick-${bind.replace(/^\$/, "")}`
        );
        answeredHands.set(pid, hand);
        choiceAnswers[pick.choice.bind] = {
            playerId: pid,
            candidateIds: hand.map((card) => card.id),
            picks: hand.slice(1).map((card) => card.id),
            discardsFromHand: true,
        };
    });
    // A sweep paying mana asks one mode pick per destroyed member.
    req.sweeps.forEach((sweep) => {
        if (sweep.payoff?.kind !== "mana") return;
        choiceAnswers[OPTION_CHOICE_ID] = {
            playerId: CASTER_ID,
            candidateIds: [],
            picks: [sweep.payoff.optionId],
        };
    });
    const seededHand = (pid: string): CardInstanceState[] =>
        req.discardingPlayers.has(pid)
            ? spawnFiller(pid, "hand", SMOKE_HAND_SIZE, "gen-hand")
            : (answeredHands.get(pid) ?? []);
    const p1Hand = seededHand(CASTER_ID);
    const p2Hand = seededHand(OPPONENT_ID);

    // Libraries for drawing players.
    const stocked = (pid: string): boolean =>
        req.drawingPlayers.has(pid) || req.millingPlayers.has(pid);
    const p1Library = stocked(CASTER_ID)
        ? spawnFiller(CASTER_ID, "library", LIBRARY_DEPTH, "gen-lib")
        : [];
    const p2Library = stocked(OPPONENT_ID)
        ? spawnFiller(OPPONENT_ID, "library", LIBRARY_DEPTH, "gen-lib")
        : [];

    // Count sets: populate the requested zone for the requested controller so
    // the count is a fixed, known size (COUNT_SET_SIZE).
    const p1Bf = targetBattlefield
        .filter((c) => c.controllerId === CASTER_ID)
        .slice();
    const p2Bf = targetBattlefield
        .filter((c) => c.controllerId === OPPONENT_ID)
        .slice();
    const p1Gy: CardInstanceState[] = [];
    const p2Gy: CardInstanceState[] = oppGraveyard.slice();
    const specList = req.countSets;
    // Each battlefield bank by the spec that sized it — object identity, as
    // two specs banked on one seat mint the same ids.
    const banks = new Map<EffectCountSpec, ReadonlySet<CardInstanceState>>();
    for (let i = 0; i < specList.length; i++) {
        const spec = specList[i];
        // Seed cards whose DEFINITION satisfies the filter, so the count is a
        // known non-zero size (an unfiltered set counts the generic filler).
        const fillerId = spec.filter
            ? countFillerId(spec.filter)
            : FILLER_CARD_ID;
        // A players sweep's `$each` count reads each seat's own zone: both are
        // seeded, at different sizes (`EACH_OPPONENT_COUNT_SET_SIZE`).
        const seats: [string, number][] = isEachRef(spec.controller)
            ? [
                  [CASTER_ID, COUNT_SET_SIZE],
                  [OPPONENT_ID, EACH_OPPONENT_COUNT_SET_SIZE],
              ]
            : [
                  [
                      // A battlefield-wide set is banked on the caster's seat,
                      // the active player whose creatures attack (CR 508.1k).
                      spec.controller === "controller" || spec.acrossAllPlayers
                          ? CASTER_ID
                          : OPPONENT_ID,
                      COUNT_SET_SIZE,
                  ],
              ];
        // A supertype exclusion seeds one decoy per seat beside the bank —
        // only when no sibling count set could count it as well.
        const decoyId =
            specList.length === 1 ? countDecoyId(spec.filter) : undefined;
        // A clause about a permanent's state is the bank's own flag; one decoy
        // per clause, in the other state, sits beside it, so a count that
        // ignored the clause reads one more.
        const flags = countBankFlags(spec.filter);
        for (let k = 0; k < seats.length; k++) {
            const [owner, size] = seats[k]!;
            const bank = spawnMatching(
                fillerId,
                owner,
                spec.zone,
                size,
                `gen-cnt-${spec.zone}`
            );
            if (flags.length > 0) {
                const holdsAll = flags.map((flag) => flag.holds);
                bank.forEach((card) =>
                    holdsAll.forEach((state) => Object.assign(card, state))
                );
                if (specList.length === 1)
                    flags.forEach((flag) =>
                        bank.push(
                            ...spawnMatching(
                                fillerId,
                                owner,
                                spec.zone,
                                1,
                                `gen-cnt-${flag.key}-decoy-${spec.zone}`
                            ).map((card) =>
                                Object.assign(card, ...holdsAll, flag.fails)
                            )
                        )
                    );
            }
            if (decoyId !== undefined)
                bank.push(
                    ...spawnMatching(
                        decoyId,
                        owner,
                        spec.zone,
                        1,
                        `gen-cnt-decoy-${spec.zone}`
                    )
                );
            // Bank the filler in the zone the spec actually names. The `else` that
            // used to catch everything-but-battlefield pushed a `zone: "library"`
            // spec's bank into the GRAVEYARD (issue #783 review), so the predicted
            // count could never match the real one. `analyseValue` now
            // skip-with-reasons a library count set outright, but the branch is
            // explicit here too so this filler can never again seed the wrong zone.
            if (spec.zone === "battlefield") {
                (owner === CASTER_ID ? p1Bf : p2Bf).push(...bank);
                banks.set(spec, new Set([...(banks.get(spec) ?? []), ...bank]));
            } else if (spec.zone === "graveyard") {
                (owner === CASTER_ID ? p1Gy : p2Gy).push(...bank);
            } else if (spec.zone === "hand") {
                (owner === CASTER_ID ? p1Hand : p2Hand).push(...bank);
            } else {
                (owner === CASTER_ID ? p1Library : p2Library).push(...bank);
            }
        }
    }

    const randomPools = seedRandomPools(req, p1Gy);
    const zonePicks = seedZonePicks(
        req,
        (pid, zone) => {
            const caster = pid === CASTER_ID;
            if (zone === "library") return caster ? p1Library : p2Library;
            if (zone === "hand") return caster ? p1Hand : p2Hand;
            return caster ? p1Gy : p2Gy;
        },
        choiceAnswers
    );

    // CR 113.7 — the source of an activated or triggered ability is the object
    // whose ability it is: a permanent the caster controls, untapped and past
    // summoning sickness (its cost is not what the smoke run proves). Tapped
    // when an Op untaps it, so the untap has an outcome to observe.
    //
    // It is hydrated from the HOST card's own kind (issue #3879), not from the
    // generic filler creature: an Op whose primitive reads what the permanent
    // IS — `setExileOnDeath` and `setDamageLockThisTurn` refuse a permanent
    // whose type line has no Creature (CR 205.1), `setLevel` writes a class
    // level bar (CR 717.2a) — is then
    // proven against the permanent the card actually has. A host whose kind the
    // Op refuses outright never reaches here: `recordSubject` skipped it.
    //
    // It is pushed AFTER the count-set banks, and that ordering is now
    // invisible: `predictAmount` adds the source to a count set it really
    // contributes to (`sourceContributesTo` below), instead of predicting the
    // bank size and reading one more.
    let sourcePermanentId: string | undefined;
    // CR 702.21a — a seeded spell that must target the countering ability's
    // own permanent (ward) needs that permanent on the battlefield even when
    // no Op acts on `$source`; a host whose kind the planner does not know (a
    // granted ability) is stood in for by the filler.
    const spellSeed = sawSpellSlot ? req.stackSpellSeed : undefined;
    const targetsSource = spellSeed?.targetsSource === true;
    const source =
        seedableSource(req) ?? (targetsSource ? STAND_IN_SOURCE : undefined);
    const seededCounterTypes = new Set([
        ...req.sourceCounterReads,
        ...req.sourceCounterRemovals.keys(),
    ]);
    // A count the same script changes before reading it would resolve to the
    // seed plus whatever the Op put on — the static prediction reads the seed.
    // A lone removal is no such write: its amount is known, and subtracted.
    // oxlint-disable-next-line tolaria/no-for-of -- a Map/Set with an early exit, which forEach cannot take (issue #10126)
    for (const type of seededCounterTypes) {
        if (!req.sourceCounterWrites.has(type)) continue;
        return {
            skip: [
                {
                    code: "runtime-amount",
                    reason: `amount reads a $source "${type}" counter count an Op of the same script changes — the predicted count would be a guess`,
                },
            ],
        };
    }
    const sourceCounters =
        seededCounterTypes.size === 0
            ? undefined
            : Object.fromEntries(
                  [...seededCounterTypes].map((type) => [
                      type,
                      SMOKE_SOURCE_COUNTERS,
                  ])
              );
    // A sweep's reveals walk libraries it stocks itself (`seedRevealLibraries`):
    // beside a library another Op stocks, the walk would stop elsewhere.
    const reveals = req.sweeps.some((plan) => plan.payoff?.kind === "reveal");
    if (reveals && p1Library.length + p2Library.length > 0) {
        return {
            skip: [
                {
                    code: "runtime-amount",
                    reason: `construct "forEach" reveals from a library another Op of the same script stocks — the predicted walk would be a guess`,
                },
            ],
        };
    }
    // CR 601.2c — a sweep over the announced targets announces its own
    // members; beside a fixed `{ target: N }` slot the announce order would
    // be two Ops' guess.
    const announcing = req.sweeps.some((plan) =>
        plan.seats.some((seat) => seat.announced === true)
    );
    if (announcing && targets.length > 0) {
        return {
            skip: [
                {
                    code: "target-slot-shape",
                    reason: `construct "forEach" iterates the announced targets beside a fixed target slot — the canned scenario announces one or the other`,
                },
            ],
        };
    }
    const boards: SweepBoards = {
        p1Bf,
        p2Bf,
        p1Gy,
        p2Gy,
        p1Lib: p1Library,
        p2Lib: p2Library,
        targets,
    };
    const sweeps: SeededSweep[] = [];
    req.sweeps.forEach((plan, index) =>
        sweeps.push(seedSweep(plan, index, boards, req.sweeps, sweeps))
    );
    if (announcing) sawPermanentSlot = true;
    if ((req.sourceSubject || targetsSource) && source !== undefined) {
        const specList2 = req.countSets;
        for (let i = 0; i < specList2.length; i++) {
            const spec = specList2[i];
            if (sourceContributesTo(source, spec) !== "undecidable") continue;
            return {
                skip: [
                    {
                        code: "runtime-amount",
                        reason: `count set filters on a characteristic the seeded $source does not model — the predicted count would be a guess`,
                    },
                ],
            };
        }
        if (
            req.hostSubject &&
            (req.countSets.length > 0 || req.sweeps.length > 0)
        ) {
            return {
                skip: [
                    {
                        code: "runtime-amount",
                        reason: `a count set or sweep would also see the seeded $host creature — the predicted outcome would be a guess`,
                    },
                ],
            };
        }
        if (req.hostSubject) {
            p2Bf.push(
                makeInstance(FILLER_CARD_ID, {
                    id: HOST_PERMANENT_ID,
                    controllerId: OPPONENT_ID,
                    ownerId: OPPONENT_ID,
                    zone: "battlefield",
                    isSummoningSick: false,
                })
            );
        }
        sourcePermanentId = SOURCE_PERMANENT_ID;
        p1Bf.push(
            makeInstance(
                sourceCardId(
                    source,
                    req.sourceKeywords,
                    req.sourceTransform === undefined
                        ? undefined
                        : source.backFace
                ),
                {
                    id: SOURCE_PERMANENT_ID,
                    controllerId: CASTER_ID,
                    ownerId: CASTER_ID,
                    zone: "battlefield",
                    isSummoningSick: false,
                    isTapped: req.sourceTapAction === "untap",
                    ...(req.hostSubject
                        ? { attachedTo: HOST_PERMANENT_ID }
                        : req.hostPlayer === true
                          ? { attachedTo: OPPONENT_ID }
                          : {}),
                    ...(sourceCounters === undefined
                        ? {}
                        : { counters: sourceCounters }),
                    // Lost on the way through exile (CR 400.7).
                    ...(req.sourceTransform === undefined
                        ? {}
                        : { counters: { [TRANSFORM_WITNESS_COUNTER]: 1 } }),
                    ...(req.readsSourceChosenX === true
                        ? { chosenXOnCast: SMOKE_CHOSEN_X }
                        : {}),
                    ...(req.readsSourceChosenColor === true
                        ? { chosenModeId: SMOKE_CHOSEN_COLOR }
                        : {}),
                }
            )
        );
    }
    // CR 113.6b — a source that resolves from its owner's graveyard or hand
    // and moves itself out of it is seeded there, the host card's own kind, under
    // the id the stack item is pushed with. Only its move reads it
    // (`settleSourceMove`), so nothing else sees the seeded card.
    const offBattlefieldSeed =
        (req.movedSource === undefined &&
            !req.sweeps.some((plan) => plan.includesSource === true)) ||
        req.host.site !== "ability"
            ? undefined
            : req.host.source;
    const seedZone = offBattlefieldSeed?.resolvesFrom;
    if (offBattlefieldSeed !== undefined && seedZone !== undefined) {
        sourcePermanentId = SOURCE_PERMANENT_ID;
        (seedZone === "hand" ? p1Hand : p1Gy).push(
            makeInstance(sourceCardId(offBattlefieldSeed), {
                id: SOURCE_PERMANENT_ID,
                controllerId: CASTER_ID,
                ownerId: CASTER_ID,
                zone: seedZone,
            })
        );
    }

    // ADR 0049 — the object a trigger's firing event names: a filler creature
    // the caster controls, untapped (combat state is not what the run proves).
    // A count set or a filter sweep would see it too, and their predictions
    // are sized without it — fail-closed rather than guess. A sweep over the
    // announced targets never does.
    const eventSubject = req.eventSubject;
    const eventAmount = req.eventAmount;
    // One stack item carries one firing event (CR 603.2): an object subject
    // and an amount would each need their own.
    if (eventSubject !== undefined && eventAmount !== undefined) {
        return {
            skip: [
                {
                    code: "source-or-each-subject",
                    reason: `the script reads both ${eventSubject.ref} and ${eventAmount.ref} — the canned scenario builds one firing event for one of them`,
                },
            ],
        };
    }
    const eventPlayer = req.eventPlayer;
    const otherEventRead = eventSubject ?? eventAmount;
    // One firing event can carry a player AND an amount when the player's
    // builder seeds the smoke amount in the amount's field too (a death's
    // controller and toughness): the same event answers both reads.
    const oneEventForBoth =
        eventPlayer !== undefined &&
        eventAmount !== undefined &&
        eventSubject === undefined &&
        eventPlayer.event.type === eventAmount.event.type &&
        EVENT_TYPES_ANSWERING_PLAYER_AND_AMOUNT.has(eventPlayer.event.type) &&
        getEventFieldRow(
            eventPlayer.event.type,
            eventAmount.ref.slice("$event.".length)
        )?.resolve(eventPlayer.event) === String(SMOKE_EVENT_AMOUNT);
    if (
        eventPlayer !== undefined &&
        otherEventRead !== undefined &&
        !oneEventForBoth
    ) {
        return {
            skip: [
                {
                    code: "source-or-each-subject",
                    reason: `the script reads both ${eventPlayer.ref} and ${otherEventRead.ref} — the canned scenario builds one firing event for one of them`,
                },
            ],
        };
    }
    const departure = departureEvent(
        req,
        sourceCounters,
        sourcePermanentId,
        otherEventRead ?? eventPlayer,
        sweeps.length
    );
    if (departure !== undefined && "skip" in departure) return departure;
    if (departure !== undefined) sourcePermanentId = SOURCE_PERMANENT_ID;
    const departedObject = departedObjectEvent(
        req,
        otherEventRead ?? eventPlayer,
        sweeps.length
    );
    if (departedObject !== undefined && "skip" in departedObject)
        return departedObject;
    // CR 603.10a — a return fired by its source's own leaving keys the bundle
    // to a source that is on no battlefield: seeded by id alone.
    if (req.returnsHeldBundle === true) sourcePermanentId = SOURCE_PERMANENT_ID;
    if (eventSubject !== undefined) {
        // A sweep over the announced targets reads only the seats it seeded
        // by id, never the unannounced subject (CR 601.2c).
        const sweepSeesSubject = req.sweeps.some(
            (plan) =>
                plan.op.op !== "forEach" || plan.op.select.set !== "targets"
        );
        if (req.countSets.length > 0 || sweepSeesSubject) {
            return {
                skip: [
                    {
                        code: "runtime-amount",
                        reason: `a count set or sweep would also see the seeded ${eventSubject.ref} permanent — the predicted outcome would be a guess`,
                    },
                ],
            };
        }
        p1Bf.push(
            makeInstance(eventSubjectCardId(req.eventSubjectKeywords), {
                id: EVENT_SUBJECT_PERMANENT_ID,
                controllerId: CASTER_ID,
                ownerId: CASTER_ID,
                zone: "battlefield",
                isSummoningSick: false,
            })
        );
    }

    // A pick's chooser holds `count + 1` permanents of the pick's type; the
    // canned answer is the last `count` of them (`permanentPickCount`), so an
    // engine that ignored the answer and took the first permanent mispredicts.
    req.choicePermanents.forEach((pick, bind) => {
        const pid = pick.playerId ?? assertionPlayerId(pick.choice.player);
        const board = spawnMatching(
            pick.type === "Creature"
                ? FILLER_CARD_ID
                : zonePickCardId({
                      type: pick.type,
                      subtype: req.askedPick?.subtype ?? FILLER_SUBTYPE,
                  }),
            pid,
            "battlefield",
            pick.count + 1,
            `gen-pick-${pick.choice.bind.replace(/^\$/, "")}`
        );
        (pid === CASTER_ID ? p1Bf : p2Bf).push(...board);
        choiceAnswers[bind] = {
            playerId: pid,
            candidateIds: board.map((card) => card.id),
            picks: board.slice(1).map((card) => card.id),
        };
    });
    // CR 406.2 — an exiled graveyard holds only its seeded fillers: beside
    // another Op that fills, redirects, counts or picks from that graveyard
    // (a destroyed pick lands there too), what leaves it would not be the
    // seeded cards alone.
    const exiledGraveyards: Record<string, readonly string[]> = {};
    // oxlint-disable-next-line tolaria/no-for-of -- a Map/Set with an early exit, which forEach cannot take (issue #10126)
    for (const pid of req.exiledGraveyards) {
        const graveyard = pid === CASTER_ID ? p1Gy : p2Gy;
        if (
            graveyard.length > 0 ||
            req.discardingPlayers.has(pid) ||
            req.redirectedPlayers.has(pid) ||
            req.countSets.some((spec) => spec.zone === "graveyard") ||
            req.sweeps.length > 0 ||
            [...req.choiceDiscards.values()].some(
                (pick) => assertionPlayerId(pick.choice.player) === pid
            ) ||
            [...req.choicePermanents.values()].some(
                (pick) =>
                    pick.actedBy?.outcome === "graveyard" &&
                    (pick.playerId ?? assertionPlayerId(pick.choice.player)) ===
                        pid
            )
        )
            return { skip: [MOVE_ZONE_SKIP] };
        const seeded = spawnFiller(
            pid,
            "graveyard",
            GRAVEYARD_EXILE_SIZE,
            "gen-gy-exile"
        );
        graveyard.push(...seeded);
        exiledGraveyards[pid] = seeded.map((card) => card.id);
    }

    if (req.readsControllerDomain === true) {
        const lands = seedDomainLands(req);
        if ("skip" in lands) return lands;
        p1Bf.push(...lands.cards);
    }

    const seatCounts = countedSweepSeats(req, sweeps, [...p1Bf, ...p2Bf]);
    const collision = crossPlayerCountCollision(
        req,
        [...p1Bf, ...p2Bf].filter(
            (card) => seatCounts?.seatIds.has(card.id) !== true
        ),
        banks
    );
    if (collision !== undefined) return { skip: [collision] };

    const state = makeState({
        stack: stackSpells(spellSeed, targetSpellIds),
        players: [
            makePlayer(CASTER_ID, {
                hand: p1Hand,
                library: p1Library,
                battlefield: p1Bf,
                graveyard: p1Gy,
                ...floatingMana(req, CASTER_ID),
                ...(req.readsControllerSpeed
                    ? { speed: SMOKE_CONTROLLER_SPEED }
                    : {}),
                ...raisedLife(req, CASTER_ID),
            }),
            makePlayer(OPPONENT_ID, {
                hand: p2Hand,
                library: p2Library,
                battlefield: p2Bf,
                graveyard: p2Gy,
                ...floatingMana(req, OPPONENT_ID),
                ...raisedLife(req, OPPONENT_ID),
            }),
        ],
    });

    if (spellSeed !== undefined)
        assertSeededSpellsLegal(req, state, targetSpellIds);
    const heldBundles =
        req.returnsHeldBundle === true ? armHeldBundles(state) : undefined;

    return {
        state,
        targets,
        targetPermanentIds,
        ...grantPayloadOf(req.host),
        ...(sawGraveyardSlot ? { targetGraveyardCardIds } : {}),
        ...(sawSpellSlot ? { targetSpellIds } : {}),
        ...(sourcePermanentId === undefined
            ? {}
            : {
                  sourcePermanentId,
                  ...(req.hostSubject
                      ? { hostPermanentId: HOST_PERMANENT_ID }
                      : {}),
                  sourceSpec:
                      source ?? offBattlefieldSeed ?? departedSource(req)!,
              }),
        ...(departure === undefined ? {} : { triggerEvent: departure.event }),
        ...(departedObject === undefined
            ? {}
            : { triggerEvent: departedObject.event }),
        ...(req.readsChosenX ? { chosenX: SMOKE_CHOSEN_X } : {}),
        ...(req.readsColorsSpent
            ? { notedManaSpent: { ...SMOKE_NOTED_MANA_SPENT } }
            : {}),
        ...(eventSubject === undefined
            ? {}
            : {
                  triggerEvent: eventSubject.event,
                  eventSubject: {
                      ref: eventSubject.ref,
                      permanentId: EVENT_SUBJECT_PERMANENT_ID,
                  },
                  ...(req.eventSubjectPower === undefined
                      ? {}
                      : {
                            eventAmount: {
                                ref: req.eventSubjectPower,
                                amount: FILLER_CARD_DEFINITION.power ?? 0,
                            },
                        }),
              }),
        ...(eventAmount === undefined
            ? {}
            : {
                  triggerEvent: eventAmount.event,
                  eventAmount: {
                      ref: eventAmount.ref,
                      amount: SMOKE_EVENT_AMOUNT,
                  },
              }),
        ...(eventPlayer === undefined
            ? {}
            : {
                  triggerEvent: eventPlayer.event,
                  eventPlayer: {
                      ref: eventPlayer.ref,
                      playerId: EVENT_PLAYER_ID,
                  },
              }),
        ...(sourceCounters === undefined ? {} : { sourceCounters }),
        ...(req.readsSourceChosenX === true && sourcePermanentId !== undefined
            ? { sourceChosenXOnCast: SMOKE_CHOSEN_X }
            : {}),
        ...(req.sourceCounterRemovals.size === 0
            ? {}
            : {
                  sourceCounterRemovals: Object.fromEntries(
                      req.sourceCounterRemovals
                  ),
              }),
        ...(req.readsControllerSpeed
            ? { controllerSpeed: SMOKE_CONTROLLER_SPEED }
            : {}),
        ...(req.readsControllerDomain === true
            ? { controllerDomain: SMOKE_CONTROLLER_DOMAIN }
            : {}),
        ...(req.readsCostSacrifice
            ? { additionalSacrificeSnapshot: SMOKE_SACRIFICED_SNAPSHOT }
            : {}),
        ...(sweeps.length === 0 ? {} : { sweeps }),
        ...(seatCounts === undefined ||
        Object.keys(seatCounts.counts).length === 0
            ? {}
            : { countedSweepSeats: seatCounts.counts }),
        ...(randomPools === undefined ? {} : { randomPools }),
        ...(zonePicks === undefined ? {} : { zonePicks }),
        ...(req.prePickReveals.size === 0
            ? {}
            : { prePickReveals: req.prePickReveals }),
        ...(Object.keys(choiceAnswers).length === 0 ? {} : { choiceAnswers }),
        ...(req.mayPayAccepts.size === 0
            ? {}
            : {
                  mayPayAnswers: Object.fromEntries(
                      [...req.mayPayAccepts].map((bind) => [bind, true])
                  ),
              }),
        ...(req.variablePayments.size === 0
            ? {}
            : {
                  variablePayments: Object.fromEntries(
                      [...req.variablePayments].map((bind) => [
                          bind,
                          SMOKE_VARIABLE_PAYMENT,
                      ])
                  ),
              }),
        ...(Object.keys(exiledGraveyards).length === 0
            ? {}
            : { exiledGraveyards }),
        ...(req.shuffledGraveyards.size === 0
            ? {}
            : { shuffledGraveyards: [...req.shuffledGraveyards] }),
        ...(heldBundles === undefined ? {} : { heldBundles }),
        ...(req.madeTokens.size === 0
            ? {}
            : { madeTokens: Object.fromEntries(req.madeTokens) }),
        ...(req.slotBindings.size === 0
            ? {}
            : { slotBindings: Object.fromEntries(req.slotBindings) }),
        ...(req.returnedSlotBindings.size === 0
            ? {}
            : {
                  returnedSlotBindings: Object.fromEntries(
                      req.returnedSlotBindings
                  ),
              }),
        // A script mixing player and permanent slots is announced as `any`
        // (CR 115.4: "any target" admits both), so the `permanent` kind.
        targetKind:
            sawPlayerSlot && !sawPermanentSlot
                ? "player"
                : sawPermanentSlot
                  ? "permanent"
                  : sawGraveyardSlot
                    ? "graveyard-card"
                    : sawSpellSlot
                      ? "spell"
                      : "none",
    };
}

/** The source a ward-shaped seed targets when the host's own kind is unknown
 *  (a granted ability): the filler creature, on the caster's battlefield. */
const STAND_IN_SOURCE: SmokeSourceSpec = Object.freeze({
    types: Object.freeze([...FILLER_CARD_DEFINITION.types]),
    subtypes: Object.freeze([FILLER_SUBTYPE]),
    power: FILLER_CARD_DEFINITION.power,
    toughness: FILLER_CARD_DEFINITION.toughness,
    onBattlefieldAtResolution: true,
});

/** The spells seeded on the stack for the announced spell slots, bottom
 *  first: each its seed's controller's, targeting the seeded source when the
 *  seed asks for it. */
function stackSpells(
    seed: StackSpellSeed | undefined,
    targetSpellIds: Readonly<Record<number, string>>
): StackItem[] {
    if (seed === undefined) return [];
    const controllerId = seed.controller === "caster" ? CASTER_ID : OPPONENT_ID;
    return Object.values(targetSpellIds).map((id) =>
        seedStackSpell(seed, id, controllerId, SOURCE_PERMANENT_ID)
    );
}

/** A seeded spell the host's own requirement refuses would be countered in
 *  a run that proves nothing about the card: `stackSpellSeedFor` drifted from
 *  a filter. Loud, never a skip — it is a generator defect. */
function assertSeededSpellsLegal(
    req: Requirements,
    state: GameState,
    targetSpellIds: Readonly<Record<number, string>>
): void {
    const requirement = req.announcedSpell;
    if (requirement === undefined) return;
    const chosenX = req.readsChosenX ? SMOKE_CHOSEN_X : undefined;
    const ids = Object.values(targetSpellIds);
    for (let i = 0; i < ids.length; i++) {
        const id = ids[i]!;
        const spell = state.stack.find((item) => item.id === id)!;
        const violation = seededSpellViolation(
            state,
            spell,
            requirement,
            CASTER_ID,
            SOURCE_PERMANENT_ID,
            chosenX
        );
        if (violation !== null)
            throw new Error(
                `scenario generator: seeded spell ${id} is not a legal target of ${JSON.stringify(requirement)} — ${violation}`
            );
    }
}

/**
 * An announced-slot `moveZone` is modelled only where its prediction is a
 * fact about the move alone: the moved object is read by no other Op argument
 * (a later Op acting on the moved object would act on a new object, CR 400.7,
 * which the canned prediction does not follow), and a graveyard-card slot sits
 * in a graveyard no count set or sweep also counts (the seeded card would
 * change their sizes). Either case keeps the Op's own skip.
 */
function settleSlotMoves(req: Requirements): void {
    req.movedSlots.forEach((op, slot) => {
        const sharedRead = (req.slotReads.get(slot) ?? 0) > 1;
        const countedGraveyard =
            req.targetSlots.get(slot) === "graveyard-card" &&
            (req.sweeps.length > 0 ||
                req.countSets.some((spec) => spec.zone === "graveyard"));
        if (!sharedRead && !countedGraveyard) return;
        req.skips.push({
            code: MOVE_ZONE_SKIP.code,
            reason: MOVE_ZONE_SKIP.reason,
            op,
        });
    });
}

// --- `forEach` sweeps ---------------------------------------------------------
//
// A mass effect over a set the filter fixes ("destroy all artifacts", "Elf
// creatures get +2/+2") is scenario-ized by seeding the board the filter reads:
// members, which the body must affect, and bystanders, each violating exactly
// one clause of the selector, which it must not. A selector that read the wrong
// characteristic or the wrong controller's board therefore mispredicts. The set
// is read once as the construct begins (CR 608.2h), so the seeded board is the
// set the script iterates.
//
// A selector it cannot seed — a bound or targeted set, a filter clause
// `sweepFilterSpecs` does not name — keeps the fail-closed `FOR_EACH_UNMODELLED`
// skip, and so does a body nothing else speaks for.

type ForEachOp = Extract<EffectOp, { op: "forEach" }>;
type SweepCardType = CardInstanceState["types"][number];

/** The skip of a `forEach` the planner cannot seed. Its wording is part of every
 *  golden fixture's form (`smokeSkipForm`). */
const FOR_EACH_UNMODELLED: ScenarioSkipRow = {
    code: "source-or-each-subject",
    reason: `construct "forEach" iterates a runtime-selected set — covered by the card's own tests`,
};

/** What the body does to each member, as the assertor observes it. */
type CombatRestrictionFlag =
    | "cantAttackThisTurn"
    | "cantBlockThisTurn"
    | "cantBeBlockedThisTurn";

/** The flag each per-creature `restrictCombat` restriction sets. A
 *  restriction with no row (a game-wide one, a must-block) is unplanned. */
const COMBAT_RESTRICTION_FLAGS: Readonly<
    Record<string, CombatRestrictionFlag | undefined>
> = {
    "cant-attack": "cantAttackThisTurn",
    "cant-block": "cantBlockThisTurn",
    "cant-be-blocked": "cantBeBlockedThisTurn",
};

type SweepOutcome =
    | {
          readonly kind: "destroy" | "sacrifice" | "bounce" | "tap" | "untap";
      }
    | {
          readonly kind: "pump";
          readonly power: number;
          readonly toughness: number;
      }
    | { readonly kind: "damage"; readonly amount: EffectValue }
    /** CR 119.3 — each player's life total moves by `amount`, down for
     *  damage or a loss (`sign: -1`), up for a gain (`sign: 1`). */
    | {
          readonly kind: "life";
          readonly amount: EffectValue;
          readonly sign: 1 | -1;
      }
    /** CR 122.1 — `+1/+1` counters put on each member, a literal count or
     *  the number of cards in the caster's hand. */
    | { readonly kind: "counters"; readonly amount: EffectValue }
    /** CR 121.1 — each player draws `amount` cards. */
    | { readonly kind: "draw"; readonly amount: EffectValue }
    /** CR 701.17a — each player mills `amount` cards. */
    | { readonly kind: "mill"; readonly amount: EffectValue }
    /** CR 701.13a — each player exiles all but the bottom `keep` cards of
     *  their library, face down or not (CR 406.3). */
    | {
          readonly kind: "exileAllButBottom";
          readonly keep: number;
          readonly faceDown: boolean;
      }
    /** CR 119.7 — each player can't gain life, for the rest of the game or,
     *  with a "this turn" duration (CR 514.2), until the cleanup step. */
    | { readonly kind: "lifeLock"; readonly gameLong: boolean }
    | { readonly kind: "grant"; readonly ability: string }
    /** CR 508.1c / 509.1b — a "this turn" combat restriction, read back off
     *  the member's own flag. */
    | { readonly kind: "restrict"; readonly flag: CombatRestrictionFlag }
    /** A body of several Ops, each a modification the member keeps beside the
     *  others ("get +1/+0 and gain deathtouch"): every part shows on a member
     *  and none on a bystander. */
    | { readonly kind: "all"; readonly parts: readonly SweepOutcome[] }
    /** CR 400.7 — a graveyard card the sweep moves to exile. */
    | { readonly kind: "exile" }
    /** CR 610.3 / 701.13a — each member leaves the battlefield for its
     *  owner's exile, held in a bundle keyed to the seeded source that the
     *  source's leaving returns (`exileWithAttachments`, ADR 0028). */
    | { readonly kind: "exileUntilLeaves" }
    /** CR 608.2c — the cards an earlier sweep exiled (by a reveal, or into
     *  the source's linked pile), put onto the battlefield as one instruction
     *  under their owners' control. */
    | { readonly kind: "returnFromExile" }
    /** CR 400.7 — each member goes from the caster's graveyard onto the
     *  battlefield, tapped when the body says so (CR 110.5b). */
    | { readonly kind: "reanimate"; readonly tapped: boolean }
    /** CR 701.3a — each member ends attached to the seeded `$event` subject
     *  creature (`EVENT_SUBJECT_PERMANENT_ID`, `planEventSubjectAttach`). */
    | { readonly kind: "attachToEventSubject" }
    /** CR 701.26a / CR 701.26b — each member's tapped status flips: a tapped
     *  one untaps, an untapped one taps (`tapToggleBody`). */
    | { readonly kind: "toggleTap" };

/** The characteristics of one seeded card; `sweepCardId` hydrates a definition
 *  from them, the only place a filter clause can read them back from. */
interface SweepCardSpec {
    readonly types: readonly SweepCardType[];
    readonly subtypes: readonly string[];
    readonly color?: string;
    readonly ability?: string;
    readonly manaValue?: number;
    /** CR 208.1 — a creature's printed power; the filler's when absent. */
    readonly power?: number;
    /** CR 400.7 — `true` seats a card stamped as entered on the scenario's
     *  turn, `false` one that entered earlier (`enteredThisTurn` clause). */
    readonly enteredThisTurn?: boolean;
    /** CR 111.1 — the card is seated as a token. */
    readonly isToken?: true;
}

/** A seat's part in the sweep: a `member` shows the body's outcome, a
 *  `bystander` is outside the set and stays as seeded, a `survivor` is in the
 *  set but indestructible, so the body's `destroy` leaves it where it is
 *  (CR 702.12b) and the "destroyed this way" payoff skips it. */
type SweepSeatRole = "member" | "bystander" | "survivor";

interface SweepSeat {
    readonly spec: SweepCardSpec;
    readonly owner: string;
    readonly role: SweepSeatRole;
    /** The seat is one of the announced targets (`{ set: "targets" }`). */
    readonly announced?: boolean;
}

type CreateTokenOp = Extract<EffectOp, { op: "createToken" }>;

/** What each member the body destroyed pays for its controller
 *  (`destroyedThisWayBody`): a reveal "until a <kind> card is revealed", which
 *  exiles it — `match` is a card the walk stops at, `decoy` one it reveals
 *  past — or `count` tokens of `token`. */
type SweepPayoff =
    | {
          readonly kind: "reveal";
          readonly match: SweepCardSpec;
          readonly decoy: SweepCardSpec;
          readonly bind?: string;
      }
    | {
          readonly kind: "token";
          readonly token: CreateTokenOp["token"];
          readonly count: number;
      }
    /** CR 106.4 — one mana to the caster per destroyed member, of the colour
     *  the answered mode adds. */
    | {
          readonly kind: "mana";
          readonly color: string;
          readonly optionId: string;
      };

interface SweepPlan {
    /** A `forEach` over permanents, players or the announced targets, a
     *  return of an earlier sweep's bound cards, or a filter-only graveyard
     *  `moveZone` (`graveyardSweepPlan`). */
    readonly op: ForEachOp | MoveZoneOp;
    readonly outcome: SweepOutcome;
    readonly seats: readonly SweepSeat[];
    readonly excludesSource: boolean;
    /** The resolving source, seeded in the caster's graveyard, is a member
     *  too (`forEach { set: "targets" }` with `includeSource`). */
    readonly includesSource?: boolean;
    /** What each member the body destroyed pays for; absent for a body with
     *  no "destroyed this way" payoff. */
    readonly payoff?: SweepPayoff;
    /** The earlier sweep whose exiled cards this one returns
     *  (`returnFromExile`). */
    readonly returns?: SweepPlan;
}

type SweepSelector =
    | { readonly set: "players" }
    | { readonly set: "targets" }
    | { readonly set: "bound"; readonly ref: string }
    | {
          readonly set: "permanents";
          readonly specs: {
              members: SweepCardSpec[];
              bystanders: SweepCardSpec[];
          };
          readonly seats: readonly string[];
      };

/** One library a sweep's reveals walk: `walks` reveals stop at `walks` of
 *  its `matchIds`, one match more than that is seeded so a reveal too many
 *  shows, and every decoy stays in the library (CR 701.24a). */
export interface SeededRevealLibrary {
    readonly playerId: string;
    readonly walks: number;
    readonly matchIds: readonly string[];
    readonly decoyIds: readonly string[];
}

/** The libraries a sweep's "destroyed this way" reveals walk, and whether a
 *  later sweep returns the exiled cards (else they stay in exile). */
export interface SeededReveal {
    readonly libraries: readonly SeededRevealLibrary[];
    readonly returned: boolean;
}

/** The tokens a "destroyed this way" payoff creates, each under its creator's
 *  control (CR 111.2): `perPlayer` members of each player's were destroyed,
 *  each paying `count`. */
export interface SeededTokens {
    readonly token: CreateTokenOp["token"];
    readonly count: number;
    readonly perPlayer: readonly {
        readonly playerId: string;
        readonly destroyed: number;
    }[];
}

/** The `count` cards of `playerId`'s, among `matchIds`, a sweep puts back. */
type ReturnedPile = Pick<
    SeededRevealLibrary,
    "playerId" | "walks" | "matchIds"
>;

/** A sweep as the built scenario holds it, by seeded instance id. */
export interface SeededSweep {
    readonly op: ForEachOp | MoveZoneOp;
    readonly outcome: SweepOutcome;
    readonly memberIds: readonly string[];
    readonly bystanderIds: readonly string[];
    /** Indestructible members the body's `destroy` spares (CR 702.12b). */
    readonly survivorIds: readonly string[];
    readonly excludesSource: boolean;
    readonly reveal?: SeededReveal;
    /** The tokens each destroyed member's controller creates. */
    readonly tokens?: SeededTokens;
    /** The mana the caster adds for the destroyed members, and the mode the
     *  canned answer picks each time. */
    readonly mana?: {
        readonly color: string;
        readonly optionId: string;
        readonly total: number;
    };
    /** A later sweep puts this one's exiled cards back, so its members only
     *  have to have left the graveyard (`planLinkedExile`). */
    readonly returned?: boolean;
    /** The reveal whose exiled cards this sweep returns. */
    readonly returns?: SeededReveal;
    /** The linked-exile sweep's cards this sweep returns, per owner. */
    readonly returnsLinked?: readonly ReturnedPile[];
}

/** Above the mana value of any announced X and any printed "X or less". */
const SWEEP_HIGH_MANA_VALUE = 9;
const SWEEP_LOW_MANA_VALUE = 1;
const SWEEP_TYPE_BANK: readonly SweepCardType[] = [
    "Creature",
    "Artifact",
    "Enchantment",
    "Land",
];
const SWEEP_FILTER_KEYS: ReadonlySet<string> = new Set([
    "type",
    "subtype",
    "color",
    "excludeColor",
    "excludeType",
    "excludeSubtype",
    "excludeAbility",
    "manaValueAtMost",
    "powerAtLeast",
    "enteredThisTurn",
    "any",
]);
/** The turn the canned scenario's state runs on, which a seeded card's
 *  `enteredOnTurn` stamp is compared with (CR 400.7). */
const SWEEP_SCENARIO_TURN = 1;
/** The Ops a sweep's assertions stay independent of: neither reads or moves a
 *  seeded permanent, a life total or a hand. */
const SWEEP_COMPANION_OPS: ReadonlySet<string> = new Set([
    "forEach",
    "drainManaPool",
]);
/** The Ops a life-gain lock sweep's assertion stays independent of, beyond
 *  `SWEEP_COMPANION_OPS`: neither writes a `cantGainLife` restriction nor
 *  gains life (CR 119.7 would refuse the gain the companion asserts). */
const LIFE_LOCK_COMPANION_OPS: ReadonlySet<string> = new Set([
    "dealDamage",
    "suppressDamagePrevention",
]);

function holdsOnlyKeys(op: object, keys: readonly string[]): boolean {
    return Object.keys(op).every((key) => key === "op" || keys.includes(key));
}

function isEachRef(selector: unknown): boolean {
    return (
        typeof selector === "object" &&
        selector !== null &&
        (selector as { ref?: unknown }).ref === "$each"
    );
}

function isLiteralOrX(value: EffectValue): boolean {
    return typeof value === "number" || "X" in value;
}

/** CR 608.2h — "equal to the number of … that player controls" inside a
 *  players sweep: a count of the iterated player's own battlefield or
 *  graveyard. The filler seeds both seats' zones at different sizes, so each
 *  seat's amount is its own (`predictAmount`). A hand or library count stays
 *  out: those zones are sized by other fillers. */
function isEachPlayerCount(value: EffectValue): boolean {
    return (
        typeof value === "object" &&
        "count" in value &&
        isEachRef(value.count.controller) &&
        (value.count.zone === "battlefield" || value.count.zone === "graveyard")
    );
}

/** CR 608.2h — "where X is the number of <kind> on the battlefield" / "you
 *  control": a count of one fixed scope's battlefield, read as the sweep
 *  resolves. Its bank is seeded like any count set's, and `predictAmount`
 *  adds the seeded permanents beside the bank the filter also admits (a
 *  sweep's own members, when it counts what it damages). */
function isBattlefieldCount(value: EffectValue): boolean {
    return (
        typeof value === "object" &&
        "count" in value &&
        value.count.zone === "battlefield" &&
        !isEachRef(value.count.controller)
    );
}

/** A players sweep's life amount: a literal, the announced X, or a count of
 *  the iterated player's own zone or of one fixed battlefield scope. */
function isPlayerSweepAmount(value: EffectSignedValue): value is EffectValue {
    if (isNegatedValue(value)) return false;
    return (
        isLiteralOrX(value) ||
        isEachPlayerCount(value) ||
        isBattlefieldCount(value)
    );
}

function asList<T>(value: T | readonly T[] | undefined): readonly T[] {
    if (value === undefined) return [];
    return Array.isArray(value) ? (value as readonly T[]) : [value as T];
}

/** The body's effect on a permanent member, or null for a body the seeded board
 *  cannot predict. */
function permanentBodyOutcome(body: EffectOp): SweepOutcome | null {
    switch (body.op) {
        // CR 701.65a — airbending a member exiles it: the same departure
        // assertion as `exile`. The {2} permission is the Op's own assertion.
        case "airbend":
            return isEachRef(body.target) && holdsOnlyKeys(body, ["target"])
                ? { kind: "exile" }
                : null;
        case "destroy":
            return isEachRef(body.target) &&
                holdsOnlyKeys(body, ["target", "cantBeRegenerated"])
                ? { kind: "destroy" }
                : null;
        case "sacrifice":
            // CR 701.21a — each member's controller moves it to its owner's
            // graveyard.
            return "target" in body &&
                isEachRef(body.target) &&
                holdsOnlyKeys(body, ["target"])
                ? { kind: "sacrifice" }
                : null;
        case "tapUntap":
            return isEachRef(body.target) &&
                holdsOnlyKeys(body, ["target", "action"])
                ? { kind: body.action === "tap" ? "tap" : "untap" }
                : null;
        case "if":
            return tapToggleBody(body) ? { kind: "toggleTap" } : null;
        case "moveZone":
            return "target" in body &&
                isEachRef(body.target) &&
                body.to === "hand" &&
                holdsOnlyKeys(body, ["target", "to"])
                ? { kind: "bounce" }
                : null;
        case "pump":
            return isEachRef(body.target) &&
                typeof body.power === "number" &&
                typeof body.toughness === "number" &&
                holdsOnlyKeys(body, [
                    "target",
                    "power",
                    "toughness",
                    "duration",
                ])
                ? {
                      kind: "pump",
                      power: body.power,
                      toughness: body.toughness,
                  }
                : null;
        case "counters":
            return body.action === "add" &&
                body.counter === "+1/+1" &&
                isEachRef(body.target) &&
                (typeof body.count === "number" ||
                    isCasterHandCount(body.count)) &&
                holdsOnlyKeys(body, ["action", "counter", "target", "count"])
                ? { kind: "counters", amount: body.count }
                : null;
        case "dealDamage":
            return isEachRef(body.to) &&
                (isLiteralOrX(body.amount) ||
                    isBattlefieldCount(body.amount)) &&
                holdsOnlyKeys(body, ["to", "amount"])
                ? { kind: "damage", amount: body.amount }
                : null;
        case "exileWithAttachments":
            // CR 610.3 — "exile each … until this leaves the battlefield":
            // the bare form, host-only (no counters noted, nothing bundled
            // with it, nothing bound).
            return isEachRef(body.target) && holdsOnlyKeys(body, ["target"])
                ? { kind: "exileUntilLeaves" }
                : null;
        case "grantAbility":
            // CR 613.1f — a keyword granted in layer 6 reads back off the
            // member's `staticAbilities` the moment the sweep resolves,
            // whatever its duration (CR 611.2a). The activated, triggered and
            // attack-requirement legs land elsewhere and stay unplanned.
            return isEachRef(body.target) &&
                typeof body.ability === "string" &&
                holdsOnlyKeys(body, ["target", "ability", "duration"])
                ? { kind: "grant", ability: body.ability }
                : null;
        case "restrictCombat": {
            const flag = COMBAT_RESTRICTION_FLAGS[body.restriction];
            return flag !== undefined &&
                "target" in body &&
                isEachRef(body.target) &&
                holdsOnlyKeys(body, ["restriction", "target"])
                ? { kind: "restrict", flag }
                : null;
        }
        default:
            return null;
    }
}

/** "The number of cards in your hand": an unfiltered, unscaled count of the
 *  caster's own hand. */
function isCasterHandCount(value: EffectValue): boolean {
    return (
        typeof value === "object" &&
        "count" in value &&
        holdsOnlyKeys(value.count, ["zone", "controller"]) &&
        value.count.zone === "hand" &&
        value.count.controller === "controller"
    );
}

/** The N of "all but the bottom N cards of their library": the iterated
 *  player's library count minus a literal. Null for any other count. */
function keptLibraryBottom(count: EffectValue | undefined): number | null {
    if (typeof count !== "object" || !("difference" in count)) return null;
    const { from, minus } = count.difference;
    return typeof minus === "number" &&
        typeof from === "object" &&
        "count" in from &&
        from.count.zone === "library" &&
        isEachRef(from.count.controller) &&
        holdsOnlyKeys(from.count, ["zone", "controller"])
        ? minus
        : null;
}

/** The body's effect on each player of a players sweep, or null for a body the
 *  seeded seats cannot predict: one Op on `$each` with a literal or announced
 *  amount (or none) — a life change may also count the player's own zone —
 *  and nothing else. */
function playerBodyOutcome(
    body: EffectOp
): Extract<
    SweepOutcome,
    { kind: "life" | "draw" | "mill" | "exileAllButBottom" | "lifeLock" }
> | null {
    switch (body.op) {
        case "dealDamage":
            return "player" in body.to &&
                isEachRef(body.to.player) &&
                isPlayerSweepAmount(body.amount) &&
                holdsOnlyKeys(body, ["to", "amount"])
                ? { kind: "life", amount: body.amount, sign: -1 }
                : null;
        case "gainLife":
        case "loseLife":
            return isEachRef(body.player) &&
                isPlayerSweepAmount(body.amount) &&
                holdsOnlyKeys(body, ["player", "amount"])
                ? {
                      kind: "life",
                      amount: body.amount,
                      sign: body.op === "gainLife" ? 1 : -1,
                  }
                : null;
        // A literal count past the seeded library would deck the seat, not
        // show the draw.
        case "draw":
            return isEachRef(body.player) &&
                isLiteralOrX(body.count) &&
                !(
                    typeof body.count === "number" && body.count > LIBRARY_DEPTH
                ) &&
                holdsOnlyKeys(body, ["player", "count"])
                ? { kind: "draw", amount: body.count }
                : null;
        // A literal count past the seeded library would mill it out, not
        // show the mill.
        case "mill":
            return isEachRef(body.player) &&
                isLiteralOrX(body.count) &&
                !(
                    typeof body.count === "number" && body.count > LIBRARY_DEPTH
                ) &&
                holdsOnlyKeys(body, ["player", "count"])
                ? { kind: "mill", amount: body.count }
                : null;
        // "All but the bottom N": the member's own library size minus N. A
        // literal the seeded library does not exceed would exile nothing.
        case "exileTopOfLibrary": {
            const keep = keptLibraryBottom(body.count);
            return isEachRef(body.player) &&
                keep !== null &&
                keep >= 1 &&
                keep < LIBRARY_DEPTH &&
                holdsOnlyKeys(body, ["player", "count", "faceDown", "knownTo"])
                ? {
                      kind: "exileAllButBottom",
                      keep,
                      faceDown: body.faceDown === true,
                  }
                : null;
        }
        // CR 119.7 — the lock is a `cantGainLife` restriction on each seat,
        // read back off `state.playerRestrictions`.
        case "restrictLifeGain":
            return isEachRef(body.player) &&
                holdsOnlyKeys(body, ["player", "duration"])
                ? { kind: "lifeLock", gameLong: body.duration === undefined }
                : null;
        default:
            return null;
    }
}

/** What a part of a several-Op body is read off, or null for a part that
 *  cannot be read beside another: each keyword and each restriction flag is its
 *  own, while a pump and `+1/+1` counters both show in P/T (CR 613.4c). */
function compoundPartSurface(part: SweepOutcome | null): string | null {
    switch (part?.kind) {
        case "grant":
            return `keyword ${part.ability}`;
        case "restrict":
            return part.flag;
        case "pump":
            return "P/T";
        case "counters":
            return typeof part.amount === "number" ? "P/T" : null;
        default:
            return null;
    }
}

/** CR 701.26a / CR 701.26b — "untap all tapped creatures and tap all untapped
 *  ones": an `if` on the member's own status, `objectMatchesFilter: $each` with
 *  a lone `tapped` clause, whose `then` and `else` are each one `tapUntap` of
 *  `$each`, the `then` one undoing the status the predicate names. Each
 *  member reads only its own status, which no sibling's change moves. */
function tapToggleBody(body: Extract<EffectOp, { op: "if" }>): boolean {
    const p = body.predicate;
    if (!("objectMatchesFilter" in p) || !isEachRef(p.objectMatchesFilter))
        return false;
    if (!holdsOnlyKeys(p, ["objectMatchesFilter", "filter"])) return false;
    const filter = (p as { filter: EffectCardFilter }).filter;
    if (typeof filter.tapped !== "boolean" || Object.keys(filter).length !== 1)
        return false;
    const lone = (ops: readonly EffectOp[] | undefined) =>
        ops?.length === 1 &&
        ops[0]!.op === "tapUntap" &&
        isEachRef(ops[0]!.target) &&
        holdsOnlyKeys(ops[0]!, ["target", "action"])
            ? ops[0]!.action
            : null;
    const then = lone(body.then);
    const otherwise = lone(body.else);
    return (
        then === (filter.tapped ? "untap" : "tap") &&
        otherwise === (filter.tapped ? "tap" : "untap")
    );
}

/** CR 613.1f / 613.4c — a body of several Ops the sweep reads together, in any
 *  order, each on `$each` and each read off its own surface
 *  (`compoundPartSurface`). Any other list is null: its Ops may undo or move
 *  what another one is read off. */
function compoundBodyOutcome(body: readonly EffectOp[]): SweepOutcome | null {
    const parts: SweepOutcome[] = [];
    const surfaces = new Set<string>();
    for (let i = 0; i < body.length; i++) {
        const part = permanentBodyOutcome(body[i]!);
        const surface = compoundPartSurface(part);
        if (part === null || surface === null || surfaces.has(surface))
            return null;
        surfaces.add(surface);
        parts.push(part);
    }
    return { kind: "all", parts };
}

/** The outcomes that leave a member on the battlefield, where it shows them. */
const IN_PLACE_OUTCOMES: ReadonlySet<SweepOutcome["kind"]> = new Set([
    "all",
    "counters",
    "grant",
    "pump",
    "restrict",
    "tap",
    "toggleTap",
    "untap",
]);

/** Whether a member the filler's toughness keeps on the battlefield can show the
 *  outcome: P/T and marked damage are read off a creature (CR 208.1, CR 120.3),
 *  and a creature that died would hide both (CR 704.5f, CR 704.5g). */
function outcomeReadableOn(
    outcome: SweepOutcome,
    members: readonly SweepCardSpec[]
): boolean {
    const creatures = members.every((m) => m.types.includes("Creature"));
    const toughness = FILLER_CARD_DEFINITION.toughness!;
    // CR 111.7 — a token that leaves the battlefield ceases to exist, so no
    // zone it went to can show it.
    if (
        members.some((m) => m.isToken === true) &&
        !IN_PLACE_OUTCOMES.has(outcome.kind)
    )
        return false;
    if (outcome.kind === "all")
        return outcome.parts.every((p) => outcomeReadableOn(p, members));
    if (outcome.kind === "pump")
        return creatures && toughness + outcome.toughness > 0;
    if (outcome.kind === "counters" || outcome.kind === "restrict")
        return creatures;
    if (outcome.kind === "damage")
        return (
            creatures &&
            (typeof outcome.amount !== "number" || outcome.amount < toughness)
        );
    return true;
}

/** The seat change that meets one `any` alternative: "a token" (CR 111.1) or
 *  "a <subtype>". Null for any other clause. */
function sweepAlternativeSeat(
    alternative: EffectCardFilter
): Partial<SweepCardSpec> | null {
    const { isToken, subtype } = alternative;
    if (Object.keys(alternative).length !== 1) return null;
    if (isToken === true) return { isToken };
    return typeof subtype === "string" ? { subtypes: [subtype] } : null;
}

/** "Creature you control that's a token or a Rabbit": one member per
 *  alternative, the card that meets none of them as a bystander, and every
 *  bystander of the other clauses meeting the first alternative, so only the
 *  clause it violates spares it. */
function sweepAlternativeSpecs(
    filter: EffectCardFilter,
    battlefield: boolean
): ReturnType<typeof sweepFilterSpecs> {
    const { any = [], ...rest } = filter;
    if (rest.subtype !== undefined || rest.excludeSubtype !== undefined)
        return null;
    const specs = sweepFilterSpecs(rest, battlefield);
    const seats = any.map(sweepAlternativeSeat);
    if (specs === null || seats.length === 0) return null;
    const met: Partial<SweepCardSpec>[] = [];
    for (let i = 0; i < seats.length; i++) {
        const seat = seats[i]!;
        if (seat === null) return null;
        met.push(seat);
    }
    return {
        members: specs.members.flatMap((member) =>
            met.map((seat) => ({ ...member, ...seat }))
        ),
        bystanders: specs.members.concat(
            specs.bystanders.map((spec) => ({ ...spec, ...met[0]! }))
        ),
    };
}

/** Members and bystanders for a filter: one member per listed alternative (a
 *  `type` / `subtype` list is an OR), one bystander per clause it violates.
 *  Null for a clause this reader does not name, so it can never pass unread. */
function sweepFilterSpecs(
    filter: EffectCardFilter | undefined,
    battlefield = false
): {
    members: SweepCardSpec[];
    bystanders: SweepCardSpec[];
} | null {
    const f = filter ?? {};
    if (!Object.keys(f).every((key) => SWEEP_FILTER_KEYS.has(key))) return null;
    if (f.any !== undefined) return sweepAlternativeSpecs(f, battlefield);
    // CR 400.7 — an entry stamp is read off a battlefield permanent: a
    // graveyard or library sweep has none to seed.
    if (f.enteredThisTurn !== undefined && !battlefield) return null;
    if (typeof f.subtype === "object" && !Array.isArray(f.subtype)) return null;
    if (
        f.color !== undefined &&
        typeof f.color !== "string" &&
        !Array.isArray(f.color)
    )
        return null;
    // CR 105.2 — "black or red": a colour list is an OR, so each listed colour
    // seats a member and one colour outside the list seats the bystander
    // (colourless when all five are listed, CR 105.2c).
    const colors = asList<string>(f.color as string | string[] | undefined);
    // CR 105.2 — "nonwhite": a colour the member must NOT be. Every member
    // takes the first colour left open (colourless when all five are
    // excluded, CR 105.2c — nothing to exclude), and each excluded colour
    // seats one bystander of exactly that colour. Beside a positive `color`
    // the two would be one clause read twice: unplanned.
    const noColors = asList<string>(
        f.excludeColor as string | string[] | undefined
    );
    if (noColors.length > 0 && colors.length > 0) return null;
    const memberColor =
        colors[0] ??
        (noColors.length > 0
            ? COLORED_MANA_COLORS.find((c) => !noColors.includes(c))
            : undefined);
    // CR 202.3 — a printed ceiling ("with mana value 3 or less") seats every
    // member AT it and one bystander just above, telling "at most" from both
    // "less than" and the ceiling's absence. A dynamic ceiling (`{ X: true }`)
    // is the announced X the canned cast does not choose: unread, unplanned.
    const ceiling = f.manaValueAtMost;
    if (ceiling !== undefined && typeof ceiling !== "number") return null;
    const types = asList<SweepCardType>(f.type);
    // CR 208.1 — "with power 4 or greater": every member at the floor, one
    // bystander just below. Only a creature has a power.
    const powerFloor = f.powerAtLeast;
    if (powerFloor !== undefined && types.join() !== "Creature") return null;
    const subtypes = asList<string>(f.subtype as string | string[] | undefined);
    const noTypes = asList<SweepCardType>(f.excludeType);
    const noSubtypes = asList<string>(f.excludeSubtype);

    const otherType = SWEEP_TYPE_BANK.find(
        (t) => !types.includes(t) && !noTypes.includes(t)
    );
    const otherSubtype = [FILLER_SUBTYPE, "Wall"].find(
        (s) => !subtypes.includes(s) && !noSubtypes.includes(s)
    )!;
    // A basic land type (CR 305.6) sits on a land; any other subtype on the
    // first type the filter leaves open.
    const baseType =
        types[0] ??
        (subtypes[0] !== undefined && subtypes[0] in LAND_SUBTYPE_MANA
            ? "Land"
            : otherType);
    if (baseType === undefined) return null;
    const base: SweepCardSpec = {
        types: [baseType],
        subtypes: [subtypes[0] ?? otherSubtype],
        ...(memberColor === undefined ? {} : { color: memberColor }),
        ...(ceiling === undefined ? {} : { manaValue: ceiling }),
        ...(powerFloor === undefined ? {} : { power: powerFloor }),
        ...(f.enteredThisTurn === undefined
            ? {}
            : { enteredThisTurn: f.enteredThisTurn }),
    };

    const bystanders: SweepCardSpec[] = [
        ...noTypes.map((t) => ({ ...base, types: [baseType, t] })),
        ...noSubtypes.map((s) => ({
            ...base,
            subtypes: base.subtypes.concat([s]),
        })),
        ...noColors.map((c) => ({ ...base, color: c })),
    ];
    if (types.length > 0) {
        if (otherType === undefined) return null;
        bystanders.push({ ...base, types: [otherType] });
    }
    if (subtypes.length > 0)
        bystanders.push({ ...base, subtypes: [otherSubtype] });
    if (colors.length > 0) {
        const outside = COLORED_MANA_COLORS.find((c) => !colors.includes(c));
        bystanders.push(
            outside === undefined
                ? {
                      types: base.types,
                      subtypes: base.subtypes,
                      ...(ceiling === undefined ? {} : { manaValue: ceiling }),
                      ...(powerFloor === undefined
                          ? {}
                          : { power: powerFloor }),
                  }
                : { ...base, color: outside }
        );
    }
    if (f.excludeAbility !== undefined)
        bystanders.push({ ...base, ability: f.excludeAbility });
    if (ceiling !== undefined)
        bystanders.push({ ...base, manaValue: ceiling + 1 });
    if (powerFloor !== undefined)
        bystanders.push({ ...base, power: powerFloor - 1 });
    // CR 400.7 — the opposite entry stamp, every other clause satisfied: only
    // the entry clause tells this bystander from a member.
    if (f.enteredThisTurn !== undefined)
        bystanders.push({ ...base, enteredThisTurn: !f.enteredThisTurn });

    return {
        members: [base].concat(
            types.slice(1).map((t) => ({ ...base, types: [t] })),
            subtypes.slice(1).map((s) => ({ ...base, subtypes: [s] })),
            colors.slice(1).map((c) => ({ ...base, color: c }))
        ),
        bystanders,
    };
}

/** The seat a `controller` selector scopes the sweep to, or null for one the
 *  scenario cannot name. A targeted player is always the opponent here. */
function sweepControllerSeats(
    controller: EffectPlayerRef | undefined
): readonly string[] | null {
    if (controller === undefined) return [CASTER_ID, OPPONENT_ID];
    if (controller === "controller") return [CASTER_ID];
    if (controller === "opponent" || "target" in controller)
        return [OPPONENT_ID];
    return null;
}

/** The right side of a mana value guard the board can be sized against: a
 *  literal, the announced X, or the count of counters on the ability's own
 *  source, which the scenario seeds ("equal to the number of charge counters on
 *  this artifact", CR 608.2h). `$each`'s own counters are not seeded. */
function isSizableGuardRight(value: EffectValue): boolean {
    if (isLiteralOrX(value)) return true;
    return (
        typeof value !== "number" &&
        "counters" in value &&
        isSourceRef(value.counters.of)
    );
}

/** The number a sizable guard's right side reads in the canned scenario. */
function guardRightValue(value: EffectValue): number {
    if (typeof value === "number") return value;
    return "counters" in value ? SMOKE_SOURCE_COUNTERS : SMOKE_CHOSEN_X;
}

/** The `{ if manaValue($each) <cmp> N, then [body] }` guard of "each artifact
 *  with mana value X or less" or "each permanent with mana value equal to the
 *  number of counters on this", or null when `body` is anything else. */
function manaValueGuard(body: EffectOp): {
    then: EffectOp;
    compare: "eq" | "ne" | "lt" | "le" | "gt" | "ge";
    right: EffectValue;
} | null {
    if (body.op !== "if" || body.else !== undefined) return null;
    if (body.then.length !== 1) return null;
    const p = body.predicate;
    if (!("left" in p && "right" in p)) return null;
    if (typeof p.left === "number" || !("manaValue" in p.left)) return null;
    if (!isEachRef(p.left.manaValue.of) || !isSizableGuardRight(p.right))
        return null;
    return { then: body.then[0]!, compare: p.op, right: p.right };
}

/** What a modelled selector seeds; null when it reads something this planner
 *  cannot put on a board. Pure: `planSweep` records the target slot. */
function sweepSelector(select: ForEachOp["select"]): SweepSelector | null {
    if (select.set === "players") return { set: "players" };
    // CR 601.2c — the whole announced target set; a graveyard-card one
    // (`zone`) seats nothing here.
    if (select.set === "targets")
        return holdsOnlyKeys(select, ["set"]) ? { set: "targets" } : null;
    // The cards an earlier Op of the script bound, read as one set: "put the
    // exiled cards onto the battlefield" is one instruction (CR 608.2c).
    if (select.set === "bound")
        return holdsOnlyKeys(select, ["set", "ref"])
            ? { set: "bound", ref: select.ref }
            : null;
    if (select.set !== "permanents") return null;
    const allowed = [
        "set",
        "zone",
        "controller",
        "owner",
        "filter",
        "excludeSource",
        "excludeTargets",
    ];
    if (!holdsOnlyKeys(select, allowed)) return null;
    // CR 108.3 — every seeded card is controlled by its owner, so an owner
    // scope seats like the controller scope of the same player; both at once
    // are two clauses this board cannot tell apart.
    if (select.controller !== undefined && select.owner !== undefined)
        return null;
    const specs = sweepFilterSpecs(select.filter, true);
    const seats = sweepControllerSeats(select.controller ?? select.owner);
    if (specs === null || seats === null) return null;
    return { set: "permanents", specs, seats };
}

/** One seat for each card the selector reads: members, one bystander per clause,
 *  and on the scoped-out seat the same members, which only the controller clause
 *  can tell apart (CR 109.5). */
function sweepSeats(
    selector: Extract<SweepSelector, { set: "permanents" }>,
    guard: ReturnType<typeof manaValueGuard>
): SweepSeat[] {
    const { specs, seats } = selector;
    const seated: SweepSeat[] = [];
    // CR 608.2h — the guard reads each member's own mana value, so one card on
    // either side of it, and one exactly at it, tell the guard from its absence
    // and "equal to" from "at most".
    const right = guard === null ? 0 : guardRightValue(guard.right);
    const manaValues = [
        ...new Set([SWEEP_LOW_MANA_VALUE, right, SWEEP_HIGH_MANA_VALUE]),
    ];
    const passing =
        guard === null
            ? undefined
            : manaValues.find((mv) => compareValues(mv, guard.compare, right));
    // A card outside the selector must pass the guard, or the guard alone would
    // spare it and the clause it violates would go unproven.
    const passingGuard = (spec: SweepCardSpec): SweepCardSpec =>
        passing === undefined ? spec : { ...spec, manaValue: passing };
    const ownerList = seats;
    for (let i = 0; i < ownerList.length; i++) {
        const owner = ownerList[i];
        const specList = specs.members;
        for (let j = 0; j < specList.length; j++) {
            const spec = specList[j];
            if (guard === null) {
                seated.push({ spec, owner, role: "member" });
                continue;
            }
            for (let k = 0; k < manaValues.length; k++) {
                const manaValue = manaValues[k];
                seated.push({
                    spec: { ...spec, manaValue },
                    owner,
                    role: compareValues(manaValue, guard.compare, right)
                        ? "member"
                        : "bystander",
                });
            }
        }
        const specList2 = specs.bystanders;
        for (let j = 0; j < specList2.length; j++) {
            const spec = specList2[j];
            seated.push({
                spec: passingGuard(spec),
                owner,
                role: "bystander",
            });
        }
    }
    if (seats.length === 1) {
        const other = seats[0] === CASTER_ID ? OPPONENT_ID : CASTER_ID;
        const specList3 = specs.members;
        for (let i = 0; i < specList3.length; i++) {
            const spec = specList3[i];
            seated.push({
                spec: passingGuard(spec),
                owner: other,
                role: "bystander",
            });
        }
    }
    return seated;
}

/** The plan for a modelled selector, or null for a body it cannot predict. */
function planSweep(
    op: ForEachOp,
    selector: SweepSelector,
    req: Requirements
): SweepPlan | null {
    if (selector.set === "bound") return planBoundReturn(op, selector.ref, req);
    if (op.simultaneous === true) return null;
    const destroyed = destroyedThisWayBody(op.effects);
    // An airbend of the ANNOUNCED permanents is not modelled: the seeded
    // members ignore the slot's controller and type restrictions.
    if (selector.set === "targets" && op.effects[0]?.op === "airbend")
        return null;
    if (selector.set === "targets") return planTargetSweep(op, destroyed, req);
    const compound =
        destroyed === null &&
        selector.set === "permanents" &&
        op.effects.length > 1;
    if (destroyed === null && !compound && op.effects.length !== 1) return null;
    const body = op.effects[0]!;
    if (selector.set === "players") {
        if (destroyed !== null) return null;
        const outcome = playerBodyOutcome(body);
        if (outcome === null) return null;
        // CR 701.17a — a mill, like an exile off the library, only as the
        // script's one Op, so nothing else moves a card the assertion reads.
        const emptiesLibrary =
            outcome.kind === "mill" || outcome.kind === "exileAllButBottom";
        if (emptiesLibrary && req.scriptLength !== 1) return null;
        if (outcome.kind !== "lifeLock" && outcome.kind !== "exileAllButBottom")
            analyseValue(outcome.amount, req, true);
        // CR 121.1 — every seat draws, so every seat's library is stocked.
        if (outcome.kind === "draw") {
            req.drawingPlayers.add(CASTER_ID);
            req.drawingPlayers.add(OPPONENT_ID);
        }
        // Every seat's cards leave its own stocked library.
        if (emptiesLibrary) {
            req.millingPlayers.add(CASTER_ID);
            req.millingPlayers.add(OPPONENT_ID);
        }
        return { op, outcome, seats: [], excludesSource: false };
    }
    const select = op.select as Extract<
        ForEachOp["select"],
        { set: "permanents" }
    >;
    // "For each creature destroyed this way" re-reads the selector's own
    // filter, so a seeded member that survives the destroy still matches it
    // and the payoff skips it; any other filter could spare a member, or
    // not, on a clause the survivor was not seeded to tell.
    if (
        destroyed !== null &&
        (!filterClausesWithin(destroyed.filter, select.filter ?? {}) ||
            select.filter?.excludeAbility !== undefined)
    )
        return null;
    const guard = destroyed === null && !compound ? manaValueGuard(body) : null;
    // A guard seats members on its own mana values, which would overwrite the
    // ones a filter ceiling seated: the pair is two bounds no card prints.
    if (guard !== null && select.filter?.manaValueAtMost !== undefined)
        return null;
    const outcome: SweepOutcome | null =
        destroyed !== null
            ? { kind: "destroy" }
            : compound
              ? compoundBodyOutcome(op.effects)
              : permanentBodyOutcome(guard?.then ?? body);
    if (outcome === null || !outcomeReadableOn(outcome, selector.specs.members))
        return null;
    if (
        outcome.kind === "exileUntilLeaves" &&
        !sourceSparedBy(select, selector.seats, req)
    )
        return null;
    const seats = sweepSeats(selector, guard);
    // "Cards in your hand" is a known non-zero number only after a draw the
    // script made itself.
    if (
        outcome.kind === "counters" &&
        typeof outcome.amount !== "number" &&
        !req.drawingPlayers.has(CASTER_ID)
    )
        return null;
    // CR 702.12b — an indestructible member on a swept seat: the destroy
    // leaves it, so the payoff must skip it.
    if (destroyed !== null)
        seats.push({
            spec: { ...selector.specs.members[0]!, ability: "indestructible" },
            owner: selector.seats.includes(OPPONENT_ID)
                ? OPPONENT_ID
                : selector.seats[0]!,
            role: "survivor",
        });
    // A guard no seeded card passes would assert only that nothing happened.
    if (!seats.some((seat) => seat.role === "member")) return null;
    const scope = select.controller ?? select.owner;
    if (scope !== undefined && typeof scope === "object")
        recordSlot(req, (scope as { target: number }).target, "player");
    if (guard !== null) analyseValue(guard.right, req);
    if (outcome.kind === "damage") analyseValue(outcome.amount, req);
    return {
        op,
        outcome,
        seats,
        excludesSource: select.excludeSource === true,
        ...(destroyed === null ? {} : { payoff: destroyed.payoff }),
    };
}

/**
 * CR 610.3 / 610.3b — an exile-until-leaves sweep keys every bundle to its
 * source, so the source must be a seeded permanent the sweep provably spares:
 * a member source would exile itself midway, and every member after it would
 * then stay where it is. Spared when the set says "other", covers no seat of
 * the caster's, or has a filter clause the host's own kind fails (a type it
 * lacks or excludes, a mana value above the ceiling). Anything else — a clause
 * this reader does not decide — keeps the sweep unplanned.
 */
function sourceSparedBy(
    select: Extract<ForEachOp["select"], { set: "permanents" }>,
    seats: readonly string[],
    req: Requirements
): boolean {
    const source = seedableSource(req);
    if (source === undefined) return false;
    if (select.excludeSource === true || !seats.includes(CASTER_ID))
        return true;
    const filter = select.filter;
    if (filter === undefined) return false;
    const types: readonly string[] = source.types;
    const named = (value: unknown): readonly string[] =>
        typeof value === "string"
            ? [value]
            : Array.isArray(value)
              ? value.filter((v): v is string => typeof v === "string")
              : [];
    if (named(filter.excludeType).some((type) => types.includes(type)))
        return true;
    const wanted = named(filter.type);
    if (wanted.length > 0 && !wanted.some((type) => types.includes(type)))
        return true;
    const ceiling = filter.manaValueAtMost;
    return (
        typeof ceiling === "number" &&
        source.manaValue !== undefined &&
        source.manaValue > ceiling
    );
}

/** The filler's characteristics, for a target sweep whose body reads none. */
const SWEEP_FILLER_SPEC: SweepCardSpec = {
    types: ["Creature"],
    subtypes: [FILLER_SUBTYPE],
};

/** A non-creature Equipment: what an attach sweep's members and bystander are
 *  (CR 301.5c — it can equip a creature; a creature Equipment could not). */
const SWEEP_EQUIPMENT_SPEC: SweepCardSpec = {
    types: ["Artifact"],
    subtypes: ["Equipment"],
};

/** Whether every clause of `part` is a clause of `whole`, spelled the same —
 *  so a card the selector admits passes `part` too. */
function filterClausesWithin(
    part: EffectCardFilter,
    whole: EffectCardFilter
): boolean {
    const clauses = whole as Readonly<Record<string, unknown>>;
    return Object.entries(part).every(
        ([key, value]) => JSON.stringify(value) === JSON.stringify(clauses[key])
    );
}

/** "Add {B} or {G}": a mode pick whose every mode adds one mana of one colour
 *  to the caster. The canned run picks the last, so an engine that ignored the
 *  answer and ran the first mode mispredicts. */
function manaPayoff(
    op: Extract<EffectOp, { op: "optionChoice" }>
): SweepPayoff | null {
    if (!holdsOnlyKeys(op, ["modes", "prompt"]) || op.modes.length < 2)
        return null;
    const colors: string[] = [];
    for (let i = 0; i < op.modes.length; i++) {
        const effects = op.modes[i]!.effects;
        const add = effects[0];
        if (effects.length !== 1 || add?.op !== "addMana") return null;
        if (!holdsOnlyKeys(add, ["mana"])) return null;
        const pips = Object.entries(add.mana);
        if (pips.length !== 1 || pips[0]![1] !== 1) return null;
        if (pips[0]![0] === "chosen") return null;
        colors.push(pips[0]![0]);
    }
    const last = op.modes.length - 1;
    return {
        kind: "mana",
        color: colors[last]!,
        optionId: op.modes[last]!.id ?? String(last),
    };
}

/**
 * "Destroy … For each permanent destroyed this way, its controller reveals
 * cards from the top of their library until a <kind> card is revealed and
 * exiles that card": `destroy $each`, then an `if` whose `then` is empty and
 * whose `else` pays the payoff. A member the destroy really moved is a new
 * object in its new zone (CR 400.7), so `objectMatchesFilter($each)` reads
 * false and the payoff runs; one still on the battlefield (indestructible,
 * CR 702.12b) still matches, and the iteration does nothing.
 *
 * `filter` is what a survivor must match for the `if` to spare it. Null for
 * any other body, and for a payoff whose walk the seeded library cannot
 * predict: only the walk on `$each.controller` that exiles its first match
 * and shuffles the rest back (CR 701.24a), whose filter `sweepFilterSpecs`
 * seats a match and a decoy for.
 */
function destroyedThisWayBody(body: readonly EffectOp[]): {
    readonly filter: EffectCardFilter;
    readonly payoff: SweepPayoff;
} | null {
    if (body.length !== 2) return null;
    const [destroy, gate] = body as [EffectOp, EffectOp];
    if (permanentBodyOutcome(destroy)?.kind !== "destroy") return null;
    if (destroy.op !== "destroy") return null;
    if (gate.op !== "if" || gate.then.length !== 0) return null;
    if (gate.else === undefined || gate.else.length !== 1) return null;
    const p = gate.predicate;
    if (!("objectMatchesFilter" in p)) return null;
    if (!isEachRef(p.objectMatchesFilter)) return null;
    if (!holdsOnlyKeys(p, ["objectMatchesFilter", "filter"])) return null;
    const payoff = gate.else[0]!;
    const filter = p.filter;
    if (payoff.op === "createToken") {
        const token = tokenPayoff(payoff);
        return token === null ? null : { filter, payoff: token };
    }
    if (payoff.op === "optionChoice") {
        const mana = manaPayoff(payoff);
        return mana === null ? null : { filter, payoff: mana };
    }
    if (payoff.op !== "revealUntilMatch") return null;
    if (!holdsOnlyKeys(payoff, ["player", "filter", "match", "rest", "bind"]))
        return null;
    if (!isEachControllerRef(payoff.player)) return null;
    if (payoff.match !== "exile" || payoff.rest !== "shuffleIntoLibrary")
        return null;
    const walk = sweepFilterSpecs(payoff.filter);
    const decoy = walk?.bystanders[0];
    if (walk === null || decoy === undefined) return null;
    return {
        filter,
        payoff: {
            kind: "reveal",
            match: walk.members[0]!,
            decoy,
            ...(payoff.bind === undefined ? {} : { bind: payoff.bind }),
        },
    };
}

/** "Its controller creates a 1/1 white Spirit creature token": a literal
 *  count of a fixed-size token for `$each.controller`, which the `createToken`
 *  assertor's own match (types, P/T) reads back. */
function tokenPayoff(op: CreateTokenOp): SweepPayoff | null {
    if (!holdsOnlyKeys(op, ["token", "controller", "count"])) return null;
    if (op.controller === undefined || !isEachControllerRef(op.controller))
        return null;
    if (op.count !== undefined && typeof op.count !== "number") return null;
    const { power, toughness } = op.token;
    if (typeof power !== "number" || typeof toughness !== "number") return null;
    return { kind: "token", token: op.token, count: op.count ?? 1 };
}

function isEachControllerRef(player: EffectPlayerRef): boolean {
    return (
        typeof player === "object" &&
        "ref" in player &&
        player.ref === "$each.controller"
    );
}

function gateReadsAnnouncedTypes(
    filter: EffectCardFilter,
    announced: readonly string[] | undefined
): boolean {
    if (announced === undefined || !holdsOnlyKeys(filter, ["type"]))
        return false;
    const types = asList<string>(filter.type as string | string[] | undefined);
    return (
        types.length === announced.length &&
        types.every((t) => announced.includes(t))
    );
}

/**
 * CR 601.2c — a sweep over the announced targets. Each seat holds one
 * announced member and one unannounced bystander of the same kind, which only
 * the announcement tells apart: a body that swept every permanent, or read
 * the caster's board alone, mispredicts. A "destroyed this way" body
 * (`destroyedThisWayBody`) takes its members off the survivor filter, and the
 * opponent also gets an announced indestructible survivor the payoff must
 * skip (CR 702.12b).
 */
function planTargetSweep(
    op: ForEachOp,
    destroyed: ReturnType<typeof destroyedThisWayBody>,
    req: Requirements
): SweepPlan | null {
    let spec = SWEEP_FILLER_SPEC;
    let outcome: SweepOutcome | null;
    if (destroyed !== null) {
        // The gate must spare every target that survives, so it reads back
        // exactly the announced types: a narrower one ("creatures" on
        // "artifacts and/or creatures") would pay for a survivor the seeded
        // one, built off the gate, never shows.
        if (!gateReadsAnnouncedTypes(destroyed.filter, req.announcedTypes))
            return null;
        const specs = sweepFilterSpecs(destroyed.filter);
        if (specs === null) return null;
        spec = specs.members[0]!;
        outcome = { kind: "destroy" };
    } else {
        const body = op.effects[0]!;
        if (op.effects.length > 1) outcome = compoundBodyOutcome(op.effects);
        else if (body.op === "attach")
            return planEventSubjectAttach(op, body, req);
        else outcome = permanentBodyOutcome(body);
    }
    if (outcome === null || !outcomeReadableOn(outcome, [spec])) return null;
    if (outcome.kind === "damage") analyseValue(outcome.amount, req);
    const seats: SweepSeat[] = [CASTER_ID, OPPONENT_ID].flatMap((owner) => [
        { spec, owner, role: "member" as const, announced: true },
        { spec, owner, role: "bystander" as const },
    ]);
    if (destroyed !== null)
        seats.push({
            spec: { ...spec, ability: "indestructible" },
            owner: OPPONENT_ID,
            role: "survivor",
            announced: true,
        });
    return {
        op,
        outcome,
        seats,
        excludesSource: false,
        ...(destroyed === null ? {} : { payoff: destroyed.payoff }),
    };
}

/**
 * CR 701.3a — "attach any number of target Equipment you control to it", where
 * "it" is the creature the trigger's firing event names: a sweep over the
 * announced targets whose one body Op attaches `$each` onto an `$event`
 * subject (`eventSubjectFor` seeds that creature on the caster's side). Two
 * announced non-creature Equipment and one unannounced one sit on the
 * caster's battlefield, the only side "you control" admits: a body that
 * attached every Equipment, or only the first target, mispredicts, and so
 * does one that attached them anywhere but the event's creature.
 *
 * Null for any other attach — a host that is no `$event` subject, an
 * attachment other than `$each`, a requirement not fixed to the controller's
 * artifacts — which keeps the sweep's fail-closed skip.
 */
function planEventSubjectAttach(
    op: ForEachOp,
    body: AttachOp,
    req: Requirements
): SweepPlan | null {
    if (!holdsOnlyKeys(body, ["target", "attachment"])) return null;
    if (body.attachment === undefined || !isEachRef(body.attachment))
        return null;
    if (req.announcedController !== "you") return null;
    if (!gateReadsAnnouncedTypes({ type: "Artifact" }, req.announcedTypes))
        return null;
    const subject = eventSubjectFor(req, body.target);
    if (subject === undefined) return null;
    if (req.eventSubject !== undefined && req.eventSubject.ref !== subject.ref)
        return null;
    req.eventSubject = subject;
    const spec = SWEEP_EQUIPMENT_SPEC;
    return {
        op,
        outcome: { kind: "attachToEventSubject" },
        seats: [
            { spec, owner: CASTER_ID, role: "member", announced: true },
            { spec, owner: CASTER_ID, role: "member", announced: true },
            { spec, owner: CASTER_ID, role: "bystander" },
        ],
        excludesSource: false,
    };
}

/**
 * CR 608.2c — "Those players put the exiled cards onto the battlefield": one
 * instruction over the whole bound set (`simultaneous`), each card entering
 * under its owner's control. Planned only over the bind of an earlier sweep's
 * modelled reveal, whose seeded libraries say which cards the set holds; any
 * other bound set stays unplanned.
 */
function planBoundReturn(
    op: ForEachOp,
    ref: string,
    req: Requirements
): SweepPlan | null {
    if (op.simultaneous !== true || op.effects.length !== 1) return null;
    const body = op.effects[0]!;
    if (body.op !== "moveZone" || !("target" in body)) return null;
    if (!isEachRef(body.target)) return null;
    if (!("from" in body) || body.from !== "exile" || body.to !== "battlefield")
        return null;
    if (!holdsOnlyKeys(body, ["target", "from", "to"])) return null;
    const returns = req.sweeps.find(
        (plan) => plan.payoff?.kind === "reveal" && plan.payoff.bind === ref
    );
    if (returns === undefined) return null;
    return {
        op,
        outcome: { kind: "returnFromExile" },
        seats: [],
        excludesSource: false,
        returns,
    };
}

/**
 * CR 608.2c — "each player exiles all <kind> cards from their graveyard, … then
 * puts all cards they exiled this way onto the battlefield": a graveyard sweep
 * whose one body exiles `$each` into the source's linked pile, and the later
 * `exiledWithSource` sweep that returns it. Both graveyards seat a
 * member per filter alternative and a bystander per clause, which stays put.
 *
 * Read ahead of `sweepSelector`, so every other graveyard or linked-pile sweep
 * keeps its fail-closed skip. False leaves the construct to that walk.
 */
function planLinkedExile(op: ForEachOp, req: Requirements): boolean {
    const { select } = op;
    if (!req.sweepsRun || op.effects.length !== 1) return false;
    const body = op.effects[0]!;
    if (body.op !== "moveZone" || !("target" in body)) return false;
    if (!isEachRef(body.target) || !("from" in body)) return false;
    if (select.set === "exiledWithSource") {
        // Only this planner makes a `forEach` plan whose outcome is `exile`.
        const exiled = req.sweeps.find(
            (plan) => plan.op.op === "forEach" && plan.outcome.kind === "exile"
        );
        if (exiled === undefined || op.simultaneous !== true) return false;
        // A narrowed pile returns only part of what the relay exiled.
        if (!holdsOnlyKeys(select, ["set"])) return false;
        if (body.from !== "exile" || body.to !== "battlefield") return false;
        if (!holdsOnlyKeys(body, ["target", "from", "to"])) return false;
        req.sweeps.push({
            op,
            outcome: { kind: "returnFromExile" },
            seats: [],
            excludesSource: false,
            returns: exiled,
        });
        return true;
    }
    if (select.set !== "graveyard" || op.simultaneous === true) return false;
    if (!holdsOnlyKeys(select, ["set", "filter"])) return false;
    if (body.from !== "graveyard" || body.to !== "exile") return false;
    if (!("linkToSource" in body) || body.linkToSource !== true) return false;
    if (!holdsOnlyKeys(body, ["target", "from", "to", "linkToSource"]))
        return false;
    const specs = sweepFilterSpecs(select.filter);
    if (specs === null) return false;
    const seats = [CASTER_ID, OPPONENT_ID].flatMap((owner) => [
        ...specs.members.map((spec) => ({
            spec,
            owner,
            role: "member" as const,
        })),
        ...specs.bystanders.map((spec) => ({
            spec,
            owner,
            role: "bystander" as const,
        })),
    ]);
    req.sweeps.push({
        op,
        outcome: { kind: "exile" },
        seats,
        excludesSource: false,
    });
    return true;
}

/**
 * CR 608.2c — "return this card and target <kind> card from your graveyard to
 * the battlefield": one instruction over the announced graveyard card and the
 * ability's own source. Planned only for a graveyard-resolving source and a
 * single-type requirement over the controller's own cards; a second card of
 * that type, unannounced, stays put.
 */
function planSourceAndTargetReturn(op: ForEachOp, req: Requirements): boolean {
    const { select } = op;
    if (!req.sweepsRun || op.effects.length !== 1) return false;
    if (select.set !== "targets" || select.zone !== "graveyard") return false;
    if (select.includeSource !== true || op.simultaneous !== true) return false;
    const body = op.effects[0]!;
    if (body.op !== "moveZone" || !("target" in body)) return false;
    if (!isEachRef(body.target) || body.to !== "battlefield") return false;
    if (!holdsOnlyKeys(body, ["target", "to", "tapped"])) return false;
    if (req.host.site !== "ability") return false;
    if (req.host.source.resolvesFrom !== "graveyard") return false;
    if (req.announcedController !== "you") return false;
    if (req.announcedTypes?.length !== 1) return false;
    const specs = sweepFilterSpecs({
        type: req.announcedTypes[0] as SweepCardType,
    });
    if (specs === null) return false;
    const spec = specs.members[0]!;
    req.sweeps.push({
        op,
        outcome: { kind: "reanimate", tapped: body.tapped === true },
        seats: [
            { spec, owner: CASTER_ID, role: "member", announced: true },
            { spec, owner: CASTER_ID, role: "bystander" },
        ],
        excludesSource: false,
        includesSource: true,
    });
    return true;
}

/** Whether a body the seeded board cannot predict names its own card-dependent
 *  reason. If it does, the nested walk reports that reason and the selector adds
 *  nothing; if it does not, nothing would ever speak for the body, and the sweep
 *  has to withhold the card itself. */
function bodySpeaksForItself(op: ForEachOp, host: SmokeHost): boolean {
    const body = emptyRequirements(sourcelessHost(host));
    const nestedList = op.effects.concat(nestedOps(op.effects, host));
    for (let i = 0; i < nestedList.length; i++) {
        const nested = nestedList[i];
        analyseOpFully(nested, body);
    }
    settleChoiceDiscards(body);
    settleChoicePermanents(body);
    settleZonePicks(body);
    settleRandomPicks(body);
    settleHandCounts(body);
    return body.skips.some(
        (skip) => SMOKE_SKIP_CLASS[skip.code] === "card-dependent"
    );
}

function analyseForEach(op: ForEachOp, req: Requirements): void {
    if (analysePickAction(op, req)) return;
    if (planLinkedExile(op, req)) return;
    if (planSourceAndTargetReturn(op, req)) return;
    if (analyseEachPlayerZonePick(op, req)) return;
    if (analyseEachPlayerPermanentPick(op, req)) return;
    const selector = sweepSelector(op.select);
    if (selector === null) {
        skipBecause(req, FOR_EACH_UNMODELLED.code, FOR_EACH_UNMODELLED.reason);
        return;
    }
    const excludesSource =
        op.select.set === "permanents" && op.select.excludeSource === true;
    // "other" names the source only where the source is a permanent (CR 113.7):
    // a spell's script excludes nothing, so its sweep would run as if the word
    // were absent. Whatever the card meant by "other", the script does not say
    // it.
    if (excludesSource && seedableSource(req) === undefined) {
        skipBecause(
            req,
            "source-or-each-subject",
            `construct "forEach" excludes its source at a site with no source permanent — the sweep would exclude nothing`
        );
        return;
    }
    // CR 115.1 — a member set narrowed by the announced target: what it spares
    // is a slot the seeded board does not know, so the board assertion cannot
    // say. The exclusion is the interpreter's, proven by its own test.
    // The one shape that runs is an airbend of every OTHER member: no other Op
    // announces a slot, so the canned run names no target and spares nothing.
    if (
        op.select.set === "permanents" &&
        op.select.excludeTargets === true &&
        !op.effects.every((body) => body.op === "airbend")
    ) {
        skipBecause(
            req,
            "op-own-tests",
            `construct "forEach" spares the announced target — its exclusion is proven alone`
        );
        return;
    }
    const plan = req.sweepsRun ? planSweep(op, selector, req) : null;
    if (plan === null) {
        // A bound set is seeded only as the bind of a modelled reveal
        // (`planBoundReturn`): any other one is the runtime set it was.
        if (selector.set !== "bound" && bodySpeaksForItself(op, req.host))
            skipBecause(
                req,
                "op-own-tests",
                `construct "forEach" seeds this selector but not this body — the body's Ops name their own reasons`
            );
        else
            skipBecause(
                req,
                FOR_EACH_UNMODELLED.code,
                FOR_EACH_UNMODELLED.reason
            );
        return;
    }
    if (excludesSource) {
        req.sourceSubject = true;
        if (plan.outcome.kind === "untap") req.sourceTapAction = "untap";
    }
    // The bundles are keyed to the source, so it is seeded under a known id.
    if (plan.outcome.kind === "exileUntilLeaves") req.sourceSubject = true;
    req.sweeps.push(plan);
}

/** Whether a companion Op and `sweep` stay out of each other's assertions. A
 *  board sweep reads whole boards, life totals and hands, so only the
 *  companions that touch none of them qualify. A life-gain lock reads only the
 *  `cantGainLife` restriction (CR 119.7) but also stops every later gain, so
 *  its companions are those that neither write the lock nor gain life — an
 *  allowlist, so a new Op stays out until it is read. */
function sweepIndependentOf(sweep: SweepPlan, op: EffectOp): boolean {
    return (
        SWEEP_COMPANION_OPS.has(op.op) ||
        // A draw moves library cards into a hand: no board a counter sweep
        // reads.
        (sweep.outcome.kind === "counters" && op.op === "draw") ||
        (sweep.outcome.kind === "lifeLock" &&
            LIFE_LOCK_COMPANION_OPS.has(op.op))
    );
}

/** A sweep's assertions read whole boards, so they hold only beside Ops that
 *  touch nothing they read, and only when no two sweeps observe the same thing
 *  (one's bystander may be the other's member). Otherwise the script does not
 *  run; its sweeps' shapes are proven on their own, so this withholds nothing
 *  and the companions name their own reasons. */
function analyseSweepCompanions(
    effects: readonly EffectOp[],
    req: Requirements
): void {
    if (req.sweeps.length === 0) return;
    const kinds = req.sweeps.map((sweep) => sweep.outcome.kind);
    if (
        effects.every(
            (op) =>
                req.sweeps.some((sweep) => sweep.op === op) ||
                req.sweeps.every((sweep) => sweepIndependentOf(sweep, op))
        ) &&
        new Set(kinds).size === kinds.length
    )
        return;
    req.currentOp = req.sweeps[0]!.op;
    skipBecause(
        req,
        "op-own-tests",
        `construct "forEach" sits beside Ops that read the board it seeds — its shape is proven alone`
    );
    req.currentOp = undefined;
}

/** Whether a nested `forEach` would plan at `host`: its body needs no reading of
 *  its own, which the nested walk would report as `$each` it cannot seed.
 *  `ownSkipsRecorded` admits a sweep that planned beside skips of its own (an
 *  amount the filler cannot size): only where the caller's walk already
 *  analysed the op, so those skips are on record and its body's `$each` reads
 *  are no reasons. */
function isPlannedSweep(
    op: EffectOp,
    host: SmokeHost,
    ownSkipsRecorded = false
): boolean {
    if (op.op !== "forEach") return false;
    const req = emptyRequirements(host);
    try {
        analyseForEach(op, req);
    } catch {
        return false;
    }
    return (
        (ownSkipsRecorded || req.skips.length === 0) && req.sweeps.length === 1
    );
}

/** Registers (idempotently) the definition a seeded card is hydrated from. Keyed
 *  on the spec itself, as `sourceCardId` is. */
function sweepCardId(spec: SweepCardSpec): string {
    const manaValue = spec.manaValue ?? SWEEP_LOW_MANA_VALUE;
    const id = `gen-sweep-${spec.types.join("-")}|${spec.subtypes.join("-")}|${spec.color ?? ""}|${spec.ability ?? ""}|${manaValue}|${spec.power ?? ""}`;
    registerTokenDefinition({
        id,
        name: id,
        rarity: "common",
        // CR 202.2 — a card's colour is read off its mana cost.
        manaCost: { [spec.color ?? "C"]: manaValue },
        types: spec.types.slice(),
        subtypes: spec.subtypes.slice(),
        ...(spec.ability === undefined
            ? {}
            : { staticAbilities: [spec.ability] }),
        ...(spec.types.includes("Creature")
            ? {
                  power: spec.power ?? FILLER_CARD_DEFINITION.power!,
                  toughness: FILLER_CARD_DEFINITION.toughness!,
              }
            : {}),
    } as CardDefinition);
    return id;
}

/** The zones under construction a sweep seeds into, and the announced
 *  targets a `{ set: "targets" }` sweep appends to. */
interface SweepBoards {
    readonly p1Bf: CardInstanceState[];
    readonly p2Bf: CardInstanceState[];
    readonly p1Gy: CardInstanceState[];
    readonly p2Gy: CardInstanceState[];
    readonly p1Lib: CardInstanceState[];
    readonly p2Lib: CardInstanceState[];
    readonly targets: TargetSelection[];
}

/** How many members of each player's the sweep destroys — each pays its
 *  controller one payoff. Players with none are left out. */
function destroyedPerPlayer(
    plan: SweepPlan
): { playerId: string; destroyed: number }[] {
    return [CASTER_ID, OPPONENT_ID]
        .map((playerId) => ({
            playerId,
            destroyed: plan.seats.filter(
                (seat) => seat.role === "member" && seat.owner === playerId
            ).length,
        }))
        .filter((row) => row.destroyed > 0);
}

/** Stocks the library of each player whose member the sweep destroys: one
 *  match per reveal plus one, each under a decoy, and a decoy at the bottom
 *  (index 0 is the top). A reveal too many, or one from the wrong library,
 *  takes a match the prediction leaves. */
function seedRevealLibraries(
    plan: SweepPlan,
    reveal: Extract<SweepPayoff, { kind: "reveal" }>,
    index: number,
    boards: SweepBoards
): SeededRevealLibrary[] {
    return destroyedPerPlayer(plan).map(({ playerId, destroyed: walks }) => {
        const library = playerId === CASTER_ID ? boards.p1Lib : boards.p2Lib;
        const card = (spec: SweepCardSpec, id: string): string => {
            library.push(
                makeInstance(sweepCardId(spec), {
                    id,
                    controllerId: playerId,
                    ownerId: playerId,
                    zone: "library",
                })
            );
            return id;
        };
        const prefix = `gen-sweep-${index}-reveal-${playerId}`;
        const matchIds: string[] = [];
        const decoyIds: string[] = [];
        for (let k = 0; k <= walks; k++) {
            decoyIds.push(card(reveal.decoy, `${prefix}-decoy-${k}`));
            matchIds.push(card(reveal.match, `${prefix}-match-${k}`));
        }
        decoyIds.push(card(reveal.decoy, `${prefix}-decoy-${walks + 1}`));
        return { playerId, walks, matchIds, decoyIds };
    });
}

/** Puts a sweep's cards on the boards under construction. An untap starts them
 *  tapped, so it has an outcome to observe; a tap toggle starts every other
 *  card of each role tapped, so both of its branches have one. `plans` and
 *  `seeded` are the script's sweeps and the ones already seeded, so a return
 *  finds the reveal it returns. */
function seedSweep(
    plan: SweepPlan,
    index: number,
    boards: SweepBoards,
    plans: readonly SweepPlan[],
    seeded: readonly SeededSweep[]
): SeededSweep {
    // A graveyard sweep seeds its cards in graveyards (CR 404), every other
    // sweep on the battlefield.
    const inGraveyard =
        plan.outcome.kind === "exile" || plan.outcome.kind === "reanimate";
    const memberIds: string[] = [];
    const bystanderIds: string[] = [];
    const survivorIds: string[] = [];
    const ids = {
        member: memberIds,
        bystander: bystanderIds,
        survivor: survivorIds,
    };
    plan.seats.forEach((seat, i) => {
        const id = `gen-sweep-${index}-${seat.role}-${seat.owner}-${i}`;
        // A tap toggle alternates within each role, so the members (and the
        // bystanders) hold both statuses.
        const alternateTapped = ids[seat.role].length % 2 === 0;
        ids[seat.role].push(id);
        if (seat.announced === true)
            boards.targets.push(
                inGraveyard
                    ? { type: "graveyard-card", id, playerId: seat.owner }
                    : { type: "permanent", id }
            );
        const mine = seat.owner === CASTER_ID;
        (inGraveyard
            ? mine
                ? boards.p1Gy
                : boards.p2Gy
            : mine
              ? boards.p1Bf
              : boards.p2Bf
        ).push(
            makeInstance(sweepCardId(seat.spec), {
                id,
                controllerId: seat.owner,
                ownerId: seat.owner,
                zone: inGraveyard ? "graveyard" : "battlefield",
                isTapped:
                    plan.outcome.kind === "untap" ||
                    (plan.outcome.kind === "toggleTap" && alternateTapped),
                ...(seat.spec.enteredThisTurn === true
                    ? { enteredOnTurn: SWEEP_SCENARIO_TURN }
                    : {}),
                ...(seat.spec.isToken === true ? { isToken: true } : {}),
            })
        );
    });
    // Seeded by the graveyard-source path below, under this id.
    if (plan.includesSource === true) memberIds.push(SOURCE_PERMANENT_ID);
    const { payoff } = plan;
    const reveal =
        payoff?.kind !== "reveal"
            ? undefined
            : {
                  libraries: seedRevealLibraries(plan, payoff, index, boards),
                  returned: plans.some((other) => other.returns === plan),
              };
    const tokens =
        payoff?.kind !== "token"
            ? undefined
            : {
                  token: payoff.token,
                  count: payoff.count,
                  perPlayer: destroyedPerPlayer(plan),
              };
    const source =
        plan.returns === undefined
            ? undefined
            : seeded[plans.indexOf(plan.returns)];
    const returns = source?.reveal;
    const returnsLinked =
        source === undefined || source.reveal !== undefined
            ? undefined
            : returnedPiles(source.memberIds);
    return {
        op: plan.op,
        outcome: plan.outcome,
        memberIds,
        bystanderIds,
        survivorIds,
        excludesSource: plan.excludesSource,
        ...(reveal === undefined ? {} : { reveal }),
        ...(tokens === undefined ? {} : { tokens }),
        ...(payoff?.kind !== "mana"
            ? {}
            : {
                  mana: {
                      color: payoff.color,
                      optionId: payoff.optionId,
                      total: destroyedPerPlayer(plan).reduce(
                          (n, row) => n + row.destroyed,
                          0
                      ),
                  },
              }),
        ...(returns === undefined ? {} : { returns }),
        ...(returnsLinked === undefined ? {} : { returnsLinked }),
        ...(payoff === undefined &&
        plans.some((other) => other.returns === plan)
            ? { returned: true }
            : {}),
    };
}

/** Each owner's share of a linked exile sweep's members, by the owner its
 *  seeded id names (`seedSweep`). */
function returnedPiles(memberIds: readonly string[]): ReturnedPile[] {
    return [CASTER_ID, OPPONENT_ID].map((playerId) => {
        const matchIds = memberIds.filter((id) =>
            id.includes(`-member-${playerId}-`)
        );
        return { playerId, walks: matchIds.length, matchIds };
    });
}

function sweepPermanent(
    state: GameState,
    id: string
): CardInstanceState | undefined {
    return state.players.flatMap((p) => p.battlefield).find((c) => c.id === id);
}

/** A predicate over the post-state: whether `id` shows the outcome (`hit`) or
 *  is exactly as seeded (`!hit`). `pre` is read NOW: resolution mutates it. */
function sweepCheckFor(
    outcome: SweepOutcome,
    id: string,
    pre: GameState,
    amount: number | null,
    returned: boolean
): (post: GameState, hit: boolean) => boolean {
    switch (outcome.kind) {
        case "all": {
            const checks = outcome.parts.map((part) =>
                sweepCheckFor(part, id, pre, amount, returned)
            );
            return (post, hit) => checks.every((check) => check(post, hit));
        }
        case "destroy":
        case "sacrifice":
        case "bounce": {
            const zone = outcome.kind === "bounce" ? "hand" : "graveyard";
            return (post, hit) => {
                const moved = post.players
                    .flatMap((p) => p[zone])
                    .some((c) => c.id === id);
                const stayed = sweepPermanent(post, id) !== undefined;
                return hit ? moved && !stayed : stayed && !moved;
            };
        }
        case "tap":
        case "untap": {
            const tappedIfHit = outcome.kind === "tap";
            return (post, hit) =>
                (sweepPermanent(post, id)?.isTapped === true) ===
                (hit ? tappedIfHit : !tappedIfHit);
        }
        case "toggleTap": {
            const seededTapped = sweepPermanent(pre, id)?.isTapped === true;
            return (post, hit) =>
                (sweepPermanent(post, id)?.isTapped === true) ===
                (hit ? !seededTapped : seededTapped);
        }
        case "pump": {
            const seeded = sweepPermanent(pre, id);
            if (seeded === undefined) return () => false;
            const before = getEffectivePT(pre, seeded);
            return (post, hit) => {
                const card = sweepPermanent(post, id);
                if (card === undefined) return false;
                const now = getEffectivePT(post, card);
                return (
                    now.power === before.power + (hit ? outcome.power : 0) &&
                    now.toughness ===
                        before.toughness + (hit ? outcome.toughness : 0)
                );
            };
        }
        case "damage":
            return (post, hit) => {
                const card = sweepPermanent(post, id);
                return (
                    card !== undefined &&
                    (card.damageMarked ?? 0) === (hit ? amount : 0)
                );
            };
        case "grant": {
            // A hit gains the keyword it lacked; a miss keeps exactly the
            // abilities it was seeded with (a bystander may print the keyword,
            // `excludeAbility`'s own clause).
            const seeded = sweepPermanent(pre, id)?.staticAbilities;
            if (seeded === undefined) return () => false;
            const before = seeded.slice();
            return (post, hit) => {
                const now = sweepPermanent(post, id)?.staticAbilities;
                if (now === undefined) return false;
                if (hit)
                    return (
                        !before.includes(outcome.ability) &&
                        now.includes(outcome.ability)
                    );
                return (
                    now.length === before.length &&
                    now.every((a, i) => a === before[i])
                );
            };
        }
        case "restrict":
            return (post, hit) => {
                const card = sweepPermanent(post, id);
                return (
                    card !== undefined && (card[outcome.flag] === true) === hit
                );
            };
        // CR 701.3a — a member ends attached to the event's creature; a
        // bystander stays attached to nothing.
        case "attachToEventSubject":
            return (post, hit) => {
                const card = sweepPermanent(post, id);
                if (card === undefined) return false;
                return hit
                    ? card.attachedTo === EVENT_SUBJECT_PERMANENT_ID &&
                          sweepPermanent(post, EVENT_SUBJECT_PERMANENT_ID) !==
                              undefined
                    : card.attachedTo === undefined;
            };
        // CR 122.1 — a member gains the count: a literal, or what the caster
        // holds once the script's draws are done.
        case "counters":
            return (post, hit) => {
                const card = sweepPermanent(post, id);
                if (card === undefined) return false;
                const count =
                    typeof outcome.amount === "number"
                        ? outcome.amount
                        : findPlayer(post, CASTER_ID).hand.length;
                const now = card.counters?.["+1/+1"] ?? 0;
                return hit ? count > 0 && now === count : now === 0;
            };
        case "exile":
            return (post, hit) => {
                const exiled = post.players
                    .flatMap((p) => p.exile)
                    .some((c) => c.id === id);
                const stayed = post.players
                    .flatMap((p) => p.graveyard)
                    .some((c) => c.id === id);
                // A pile put back later has left exile again.
                if (hit) return (returned || exiled) && !stayed;
                return stayed && !exiled;
            };
        // CR 610.3 / 701.13a — a member is in its owner's exile, held by a
        // bundle the source keys; anything spared stays, held by none.
        case "exileUntilLeaves": {
            const ownerId = sweepPermanent(pre, id)?.ownerId;
            return (post, hit) => {
                const exiled = post.players.some(
                    (p) => p.id === ownerId && p.exile.some((c) => c.id === id)
                );
                const bundles = (post.exileHeld ?? []).filter(
                    (b) => b.hostId === id
                );
                const stayed = sweepPermanent(post, id) !== undefined;
                if (hit)
                    return (
                        exiled &&
                        !stayed &&
                        bundles.some((b) => b.sourceId === SOURCE_PERMANENT_ID)
                    );
                return stayed && !exiled && bundles.length === 0;
            };
        }
        case "life":
        case "draw":
        case "mill":
        case "exileAllButBottom":
        case "lifeLock":
        case "returnFromExile":
            return () => false;
        case "reanimate":
            return (post, hit) => {
                const card = sweepPermanent(post, id);
                if (hit)
                    return (
                        card !== undefined && card.isTapped === outcome.tapped
                    );
                return (
                    card === undefined &&
                    post.players.some((p) =>
                        p.graveyard.some((c) => c.id === id)
                    )
                );
            };
    }
}

/** The seeded cards of `ids` in `zone`, across both players. */
function countIn(
    state: GameState,
    zone: "library" | "exile" | "battlefield",
    ids: readonly string[],
    playerId?: string
): number {
    return state.players
        .filter((p) => playerId === undefined || p.id === playerId)
        .flatMap((p) => p[zone])
        .filter(
            (c) =>
                ids.includes(c.id) &&
                (zone !== "battlefield" ||
                    (c.controllerId === playerId && c.ownerId === playerId))
        ).length;
}

/** Each walked library gave up exactly one match per reveal and kept every
 *  decoy it showed, shuffled back in (CR 701.24a); the matches sit in exile
 *  unless a later sweep returns them (`returnAssertion`). The library ids
 *  whose count is wrong. */
function revealMisses(reveal: SeededReveal, post: GameState): string[] {
    return reveal.libraries
        .filter((library) => {
            const { playerId, walks, matchIds, decoyIds } = library;
            const kept = countIn(post, "library", matchIds, playerId);
            const decoys = countIn(post, "library", decoyIds, playerId);
            const exiled = countIn(post, "exile", matchIds);
            return (
                kept !== matchIds.length - walks ||
                decoys !== decoyIds.length ||
                (!reveal.returned && exiled !== walks)
            );
        })
        .map((library) => `${library.playerId}'s library`);
}

/** A permanent that is a token of `token`'s types and fixed size — the canned
 *  scenario seeds no tokens, so every match is one the script created. */
function tokenMatcher(
    token: CreateTokenOp["token"]
): (c: CardInstanceState) => boolean {
    return (c) =>
        c.isToken === true &&
        c.power === token.power &&
        c.toughness === token.toughness &&
        c.types.length === token.types.length &&
        c.types.every((t) => token.types.includes(t)) &&
        // CR 205.3 — a Clue and a Food made by one script are both colourless
        // artifacts; their subtypes tell them apart.
        (token.subtypes ?? []).every((t) => c.subtypes.includes(t));
}

/** A token enters under the control of the player who creates it (CR 111.2):
 *  each player gains `count` tokens per member of theirs the sweep destroyed,
 *  and none for a survivor. Counted off `pre` NOW (resolution
 *  mutates it); the check returns the player ids whose count is wrong. */
function tokenMisses(
    tokens: SeededTokens,
    pre: GameState
): (post: GameState) => string[] {
    const matches = tokenMatcher(tokens.token);
    const ids = [CASTER_ID, OPPONENT_ID];
    const count = (state: GameState, playerId: string) =>
        findPlayer(state, playerId).battlefield.filter(matches).length;
    const expected = new Map(
        ids.map((playerId) => {
            const destroyed =
                tokens.perPlayer.find((row) => row.playerId === playerId)
                    ?.destroyed ?? 0;
            return [
                playerId,
                count(pre, playerId) + destroyed * tokens.count,
            ] as const;
        })
    );
    return (post) =>
        ids.filter(
            (playerId) => count(post, playerId) !== expected.get(playerId)
        );
}

/** CR 608.2c — every card the earlier sweep exiled is on its owner's battlefield,
 *  under that owner's control, and none is left in exile. */
function returnAssertion(piles: readonly ReturnedPile[]): Assertion {
    const total = piles.reduce((n, l) => n + l.walks, 0);
    return {
        label: `forEach returns ${total} bound card(s) from exile to their owners' battlefields`,
        check: (post) => {
            const bad = piles
                .filter(
                    ({ playerId, walks, matchIds }) =>
                        countIn(post, "battlefield", matchIds, playerId) !==
                            walks || countIn(post, "exile", matchIds) !== 0
                )
                .map((l) => l.playerId);
            return {
                ok: bad.length === 0,
                detail: `returned cards wrong for [${bad.join(", ")}]`,
            };
        },
    };
}

/** CR 608.2 — every member shows the body's outcome, every bystander and an
 *  excluded source is as it was seeded. */
/** CR 608.2d — the chooser's answered picks left the battlefield for the
 *  zone the `forEach` body sends them to, under their owner, and the one
 *  seeded permanent left unanswered stayed: the body acted on what was
 *  chosen, not merely on as many permanents. Null for a `forEach` that is no
 *  modelled pick's action. */
function pickActionAssertion(
    op: ForEachOp,
    scenario: Scenario
): Assertion | null {
    if (op.select.set !== "bound") return null;
    const answer = scenario.choiceAnswers?.[op.select.ref];
    const outcome = pickBodyOutcome(op);
    if (answer === undefined || outcome === null) return null;
    return pickOutcomeAssertion("forEach", answer, outcome);
}

/** CR 701.21a — a `sacrifice` of an answered permanent pick's binding: every
 *  chosen permanent is in its owner's graveyard and the one left unanswered
 *  stayed on the battlefield. Null for a `sacrifice` of anything else. */
function pickSacrificeAssertion(
    op: SacrificeOp,
    scenario: Scenario
): Assertion | null {
    if (op.permanents === undefined || !("ref" in op.permanents)) return null;
    const answer = scenario.choiceAnswers?.[op.permanents.ref];
    if (answer === undefined) return null;
    return pickOutcomeAssertion("sacrifice", answer, "graveyard");
}

/** CR 701.21a — a players `forEach`'s pick and sacrifice
 *  (`analyseEachPlayerPermanentPick`): every seat's chosen permanents are in
 *  its graveyard and the ones it left unchosen stayed. Null for any other
 *  `forEach`. */
function eachPlayerPickSacrificeAssertion(
    op: ForEachOp,
    scenario: Scenario
): Assertion | null {
    const [choice, sacrifice] = op.effects;
    if (choice?.op !== "choice" || sacrifice?.op !== "sacrifice") return null;
    const parts: Assertion[] = [];
    for (let i = 0; i < EACH_PLAYER_SEATS.length; i++) {
        const answer =
            scenario.choiceAnswers?.[
                eachPlayerAnswerKey(choice.bind, EACH_PLAYER_SEATS[i]!)
            ];
        if (answer === undefined) return null;
        parts.push(pickOutcomeAssertion("sacrifice", answer, "graveyard"));
    }
    return {
        label: `each player's ${parts.map((part) => part.label).join("; ")}`,
        check: (post) => {
            const results = parts.map((part) => part.check(post));
            return {
                ok: results.every((result) => result.ok),
                detail: results.map((result) => result.detail).join("; "),
            };
        },
    };
}

/** The answered picks are in `outcome`'s zone of their chooser, and every
 *  candidate left unanswered is still on the chooser's battlefield. */
function pickOutcomeAssertion(
    opName: string,
    answer: SeededChoiceAnswer,
    outcome: PickOutcome
): Assertion {
    const pid = answer.playerId;
    const picked = new Set(answer.picks);
    const kept = answer.candidateIds.filter((id) => !picked.has(id));
    return {
        label: `${opName} moves ${answer.picks.length} chosen permanent(s) of player ${pid} to ${outcome}, ${kept.length} stay`,
        check: (post) => {
            const postP = findPlayer(post, pid);
            const moved = answer.picks.filter((id) =>
                postP[outcome].some((c) => c.id === id)
            ).length;
            const stayed = kept.filter((id) =>
                postP.battlefield.some((c) => c.id === id)
            ).length;
            return {
                ok: moved === answer.picks.length && stayed === kept.length,
                detail: `${moved} chosen permanent(s) in ${outcome} (expected ${answer.picks.length}), ${stayed} unchosen on the battlefield (expected ${kept.length})`,
            };
        },
    };
}

/** CR 406.2 — every filler seeded in the exiled graveyard is in its owner's
 *  exile and none is left in the graveyard. Null for any `moveZone` that is
 *  not a modelled whole-graveyard exile. */
function graveyardExileAssertion(
    op: MoveZoneOp,
    scenario: Scenario
): Assertion | null {
    if (!("from" in op) || "target" in op || "cards" in op) return null;
    if (op.from !== "graveyard") return null;
    if (op.to !== "exile" && op.to !== "library") return null;
    const pid = assertionPlayerId(op.player);
    const ids = scenario.exiledGraveyards?.[pid];
    if (ids === undefined) return null;
    return {
        label: `moveZone puts player ${pid}'s graveyard into ${op.to} (${ids.length} seeded cards)`,
        check: (post) => {
            const postP = findPlayer(post, pid);
            const exiled = ids.filter((id) =>
                postP[op.to as "exile" | "library"].some((c) => c.id === id)
            ).length;
            const left = ids.filter((id) =>
                postP.graveyard.some((c) => c.id === id)
            ).length;
            return {
                ok: exiled === ids.length && left === 0,
                detail: `${exiled} seeded card(s) in ${op.to} (expected ${ids.length}), ${left} left in the graveyard (expected 0)`,
            };
        },
    };
}

function sweepAssertion(
    rawOp: EffectOp,
    scenario: Scenario,
    pre: GameState
): Assertion | null {
    const sweep = scenario.sweeps?.find((s) => s.op === rawOp);
    if (sweep === undefined) return null;
    const { outcome } = sweep;
    if (outcome.kind === "returnFromExile") {
        const piles = sweep.returns?.libraries ?? sweep.returnsLinked;
        return piles === undefined ? null : returnAssertion(piles);
    }
    const amount =
        outcome.kind === "damage" ||
        outcome.kind === "life" ||
        outcome.kind === "draw" ||
        outcome.kind === "mill"
            ? predictAmount(outcome.amount, scenario)
            : null;
    if (outcome.kind === "life") {
        // CR 608.2h — a `$each` count is each seat's own; any other amount is
        // one number for every seat.
        const ids = [CASTER_ID, OPPONENT_ID];
        const amounts = ids.map((id) =>
            isEachPlayerCount(outcome.amount)
                ? predictAmount(outcome.amount, scenario, id)
                : amount
        );
        if (amounts.some((a) => a === null)) return null;
        const delta = new Map(
            ids.map((id, i) => [id, outcome.sign * amounts[i]!])
        );
        const before = new Map(ids.map((id) => [id, findPlayer(pre, id).life]));
        const verb = outcome.sign === 1 ? "gains" : "loses";
        return {
            label: isEachPlayerCount(outcome.amount)
                ? `forEach player ${verb} life by its own count (${ids.map((id, i) => `${id} ${amounts[i]}`).join(", ")})`
                : `forEach player ${verb} ${amount} life`,
            check: (post) => {
                const bad = ids.filter(
                    (id) =>
                        findPlayer(post, id).life !==
                        before.get(id)! + delta.get(id)!
                );
                return {
                    ok: bad.length === 0,
                    detail: `life delta wrong for [${bad.join(", ")}]`,
                };
            },
        };
    }
    // CR 119.7 — each seat newly carries the `cantGainLife` restriction, as
    // long-lived as the body's duration says (CR 514.2 ends a "this turn" one).
    if (outcome.kind === "lifeLock") {
        const ids = [CASTER_ID, OPPONENT_ID];
        const wasLocked = new Map(
            ids.map((id) => [
                id,
                outcome.gameLong
                    ? playerRestrictionIsGameLong(pre, id, "cantGainLife")
                    : playerHasRestriction(pre, id, "cantGainLife"),
            ])
        );
        return {
            label: `forEach player can't gain life ${outcome.gameLong ? "for the rest of the game" : "this turn"}`,
            check: (post) => {
                const bad = ids.filter(
                    (id) =>
                        wasLocked.get(id)! ||
                        !playerHasRestriction(post, id, "cantGainLife") ||
                        playerRestrictionIsGameLong(
                            post,
                            id,
                            "cantGainLife"
                        ) !== outcome.gameLong
                );
                return {
                    ok: bad.length === 0,
                    detail: `life-gain lock wrong for [${bad.join(", ")}]`,
                };
            },
        };
    }
    // CR 701.17a — each seat's top cards went to its own graveyard.
    if (outcome.kind === "mill") {
        if (amount === null) return null;
        return libraryMillAssertion(
            `forEach player mills ${amount}:`,
            [CASTER_ID, OPPONENT_ID],
            amount,
            pre
        );
    }
    // CR 701.13a — each seat keeps the bottom cards of its library, in order,
    // and the rest is in its exile.
    if (outcome.kind === "exileAllButBottom") {
        const ids = [CASTER_ID, OPPONENT_ID];
        const before = new Map(
            ids.map((id) => [id, findPlayer(pre, id).library.map((c) => c.id)])
        );
        const { keep, faceDown } = outcome;
        return {
            label: `forEach player exiles all but the bottom ${keep} library card(s)${faceDown ? " face down" : ""}`,
            check: (post) => {
                const bad = ids.filter((id) => {
                    const cards = before.get(id)!;
                    const player = findPlayer(post, id);
                    const gone = cards.slice(0, cards.length - keep);
                    return (
                        player.library.map((c) => c.id).join() !==
                            cards.slice(-keep).join() ||
                        !gone.every((card) =>
                            player.exile.some(
                                (c) =>
                                    c.id === card &&
                                    isFaceDownExile(c) === faceDown
                            )
                        )
                    );
                });
                return {
                    ok: bad.length === 0,
                    detail: `library/exile wrong for [${bad.join(", ")}]`,
                };
            },
        };
    }
    // CR 121.1 — each seat's hand grows by the count, drawn off its library.
    if (outcome.kind === "draw") {
        if (amount === null) return null;
        const ids = [CASTER_ID, OPPONENT_ID];
        const before = new Map(
            ids.map((id) => {
                const player = findPlayer(pre, id);
                return [id, [player.hand.length, player.library.length]];
            })
        );
        return {
            label: `forEach player draws ${amount}`,
            check: (post) => {
                const bad = ids.filter((id) => {
                    const player = findPlayer(post, id);
                    const [hand, library] = before.get(id)!;
                    return (
                        player.hand.length !== hand + amount ||
                        player.library.length !== library - amount
                    );
                });
                return {
                    ok: bad.length === 0,
                    detail: `hand/library delta wrong for [${bad.join(", ")}]`,
                };
            },
        };
    }
    // The source an exile-until-leaves sweep keys is one it spares
    // (`sourceSparedBy`).
    const sparesSource =
        sweep.excludesSource || outcome.kind === "exileUntilLeaves";
    const untouched = sweep.bystanderIds.concat(
        sweep.survivorIds,
        sparesSource && scenario.sourcePermanentId !== undefined
            ? [scenario.sourcePermanentId]
            : []
    );
    const { reveal, tokens } = sweep;
    const walks =
        reveal === undefined
            ? 0
            : reveal.libraries.reduce((n, l) => n + l.walks, 0);
    const wrongTokens = tokens === undefined ? null : tokenMisses(tokens, pre);
    const { mana } = sweep;
    const manaBefore =
        mana === undefined
            ? 0
            : (findPlayer(pre, CASTER_ID).manaPool[mana.color] ?? 0);
    const wrongMana = (post: GameState): string[] =>
        mana === undefined ||
        (findPlayer(post, CASTER_ID).manaPool[mana.color] ?? 0) ===
            manaBefore + mana.total
            ? []
            : [`${CASTER_ID}'s ${mana.color} pool`];
    const returned = sweep.returned === true;
    const hits = sweep.memberIds.map(
        (id) => [id, sweepCheckFor(outcome, id, pre, amount, returned)] as const
    );
    const misses = untouched.map(
        (id) => [id, sweepCheckFor(outcome, id, pre, amount, returned)] as const
    );
    return {
        label:
            `${rawOp.op} ${outcome.kind} hits ${sweep.memberIds.length} member(s), spares ${untouched.length}` +
            (reveal === undefined
                ? ""
                : `, reveals ${walks} card(s) off the destroyed members' controllers' libraries`) +
            (tokens === undefined
                ? ""
                : `, ${tokens.count} token(s) per destroyed member for its controller`) +
            (mana === undefined
                ? ""
                : `, adds ${mana.total} ${mana.color} to the caster`),
        check: (post) => {
            const bad = hits
                .filter(([, holds]) => !holds(post, true))
                .concat(misses.filter(([, holds]) => !holds(post, false)))
                .map(([id]) => id)
                .concat(reveal === undefined ? [] : revealMisses(reveal, post))
                .concat(wrongTokens === null ? [] : wrongTokens(post))
                .concat(wrongMana(post));
            return {
                ok: bad.length === 0,
                detail: `wrong outcome on [${bad.join(", ")}]`,
            };
        },
    };
}

/** CR 707.2 — one new token under the caster with the source's types, at the
 *  excepted P/T. `createTokenCopy` keeps its table row, so only the `$source`
 *  form `analyseSourceTokenCopy` took reaches here; null for any other Op. */
function tokenCopyAssertion(
    op: EffectOp,
    scenario: Scenario,
    pre: GameState
): Assertion | null {
    if (op.op !== "createTokenCopy") return null;
    const source = pre.players
        .flatMap((p) => p.battlefield)
        .find((c) => c.id === scenario.sourcePermanentId);
    if (source === undefined) return null;
    const printed = getEffectivePT(pre, source);
    const power = op.except?.basePower ?? printed.power;
    const toughness = op.except?.baseToughness ?? printed.toughness;
    const before = new Set(
        findPlayer(pre, CASTER_ID).battlefield.map((c) => c.id)
    );
    const types = [...source.types];
    return {
        label: `createTokenCopy of $source: one ${power}/${toughness} token`,
        check: (post) => {
            const made = findPlayer(post, CASTER_ID).battlefield.filter(
                (c) => !before.has(c.id)
            );
            const token = made[0];
            if (made.length !== 1 || token === undefined)
                return {
                    ok: false,
                    detail: `${made.length} new permanents`,
                };
            const now = getEffectivePT(post, token);
            return {
                ok:
                    token.isToken === true &&
                    presentedDefId(token) === presentedDefId(source) &&
                    types.every((type) => token.types.includes(type)) &&
                    now.power === power &&
                    now.toughness === toughness,
                detail: `token ${token.types.join(" ")} ${now.power}/${now.toughness}, isToken ${token.isToken}`,
            };
        },
    };
}

// --- Assertion derivation (per Op kind) -------------------------------------

/** An assertor takes an Op, the built scenario, and the PRE-resolution state
 *  (to capture baseline totals) and returns a post-resolution check. Keyed by
 *  Op name; the coverage guard test keeps `OP_ASSERTORS` and `SCENARIO_SKIPS` a
 *  partition of `EFFECT_OP_REGISTRY`. */
type Assertor = (
    op: EffectOp,
    scenario: Scenario,
    pre: GameState
) => Assertion | null;

/** Issue #4448 — one assertor per analysed `EffectOp` union member: a missing
 *  Op, or a key the union does not have, reds `check:ts` before the coverage
 *  test. Issue #4450 — an Op with a `SCENARIO_SKIPS` row has no assertor. */
type AssertorTable = { [K in ScenarioAnalysedOp["op"]]: Assertor };

/**
 * Whether the seeded SOURCE permanent is itself counted by `spec` (issue
 * #3879). It sits on the CASTER's battlefield, so a count of any other zone or
 * of the other player's side never sees it; when it does, the count the script
 * reads is the bank PLUS the source.
 *
 * `"undecidable"` when the filter reads a characteristic the seeded source's
 * definition does not model (a supertype, a colour, a mana value): predicting
 * either way would be a guess, so `buildScenario` skips the script instead.
 */
function sourceContributesTo(
    source: SmokeSourceSpec,
    spec: EffectCountSpec
): boolean | "undecidable" {
    if (spec.zone !== "battlefield") return false;
    // The source sits on the caster's battlefield, one of the seats a `$each`
    // count reads (`predictAmount` adds it on the caster's seat only), and
    // inside every battlefield-wide set.
    if (
        spec.controller !== "controller" &&
        !isEachRef(spec.controller) &&
        spec.acrossAllPlayers !== true
    )
        return false;
    const filter = spec.filter;
    if (filter === undefined) return true;
    // "other" — the set never holds its own source.
    const { excludeSource, isAttacking, ...kind } = filter;
    if (excludeSource === true) return false;
    // The seeded source is in no combat role (CR 508.1k).
    if (isAttacking === true) return false;
    return kindMatchesCountFilter(source, kind);
}

/** CR 608.2h — "deals X damage to each creature, where X is the number of
 *  creatures on the battlefield": a count read while the sweep resolves also
 *  sees the sweep's own seats. Marked damage and life changes move nothing
 *  until the state-based actions after resolution (CR 704.3), so when every
 *  sweep is one of those, each seat stays where it was seeded and a count set
 *  whose scope holds it counts it exactly when its kind decides the filter.
 *  Undefined (the fail-closed collision check then decides) for any other
 *  sweep, a scope other than the caster's, the opponent's or every
 *  battlefield, or a seat whose kind leaves a filter clause undecided. */
function countedSweepSeats(
    req: Requirements,
    sweeps: readonly SeededSweep[],
    battlefield: readonly CardInstanceState[]
):
    | {
          readonly seatIds: ReadonlySet<string>;
          readonly counts: Readonly<Record<string, number>>;
      }
    | undefined {
    if (sweeps.length === 0) return undefined;
    if (
        !sweeps.every(
            (sweep) =>
                sweep.outcome.kind === "damage" || sweep.outcome.kind === "life"
        )
    )
        return undefined;
    const seatIds = new Set(
        sweeps.flatMap((sweep) => [
            ...sweep.memberIds,
            ...sweep.bystanderIds,
            ...sweep.survivorIds,
        ])
    );
    const seats = battlefield.filter((card) => seatIds.has(card.id));
    const counts: Record<string, number> = {};
    for (let i = 0; i < req.countSets.length; i++) {
        const spec = req.countSets[i]!;
        if (spec.zone !== "battlefield") continue;
        const inScope = countScopeHolds(spec);
        if (inScope === undefined) return undefined;
        let counted = 0;
        for (let j = 0; j < seats.length; j++) {
            const card = seats[j]!;
            if (!inScope(card.controllerId)) continue;
            const {
                excludeSource: _other,
                isAttacking,
                ...kind
            } = spec.filter ?? {};
            // A seeded seat is in no combat role (CR 508.1k).
            if (isAttacking === true) continue;
            const match = kindMatchesCountFilter(card, kind);
            if (match === "undecidable") return undefined;
            if (match) counted++;
        }
        if (counted > 0) counts[JSON.stringify(spec)] = counted;
    }
    return { seatIds, counts };
}

/** Whose battlefield a count set reads — the seat `buildScenario` banks it on,
 *  or every seat — or undefined for a scope this reader does not decide. */
function countScopeHolds(
    spec: EffectCountSpec
): ((controllerId: string) => boolean) | undefined {
    if (spec.acrossAllPlayers === true) return () => true;
    if (spec.controller === "controller") return (id) => id === CASTER_ID;
    if (spec.controller === "opponent") return (id) => id === OPPONENT_ID;
    return undefined;
}

/** A battlefield-wide count set (CR 403.1) reads every seat, so a permanent
 *  another part of the script seeded (a target, a pick, a sweep member, a
 *  sibling count's bank) would join the bank `predictAmount` sizes. In a script
 *  that counts the firing event's player's board, or mills by a count, the same
 *  holds for every battlefield count on its own seat, and for a permanent
 *  another Op creates there. Skips when one might, so the prediction is never a
 *  guess; the seeded `$source` is `sourceContributesTo`'s. */
function crossPlayerCountCollision(
    req: Requirements,
    battlefield: readonly CardInstanceState[],
    banks: ReadonlyMap<EffectCountSpec, ReadonlySet<CardInstanceState>>
): SmokeSkip | undefined {
    const specs = req.countSets.filter((spec) => spec.zone === "battlefield");
    const countsEventPlayer = specs.some(
        (spec) =>
            spec.controller !== undefined &&
            eventPlayerRefOf(spec.controller) !== undefined
    );
    const everySeat =
        countsEventPlayer ||
        [...req.topLevelOps].some(
            (op) => op.op === "mill" && typeof op.count !== "number"
        );
    const collides =
        (countsEventPlayer &&
            [...req.topLevelOps].some(createsForAnotherSeat)) ||
        specs.some((spec) => {
            if (!everySeat && spec.acrossAllPlayers !== true) return false;
            // A seat `countScopeHolds` does not decide (the event's player, a
            // targeted one) is the opponent's: EVENT_PLAYER_ID.
            const holds =
                countScopeHolds(spec) ??
                ((id: string) => id === EVENT_PLAYER_ID);
            return battlefield.some(
                (card) =>
                    holds(card.controllerId) &&
                    banks.get(spec)?.has(card) !== true &&
                    card.id !== SOURCE_PERMANENT_ID &&
                    seededPermanentMayCount(card, spec.filter)
            );
        });
    if (!collides) return undefined;
    return {
        code: "runtime-amount",
        reason: `a battlefield-wide count set would also see a permanent the script seeds for another Op — the predicted count would be a guess`,
    };
}

/** Whether `node` holds an Op that puts a permanent onto the battlefield, not
 *  plainly under the caster's control. */
function createsForAnotherSeat(node: unknown): boolean {
    if (typeof node !== "object" || node === null) return false;
    const fields = node as Record<string, unknown>;
    if (
        (fields.op === "createToken" || fields.to === "battlefield") &&
        fields.controller !== "controller"
    )
        return true;
    return Object.values(fields).some(createsForAnotherSeat);
}

/** Whether a seeded permanent could be counted by `filter`: its combat role
 *  decides `isAttacking` (CR 508.1k), its kind the rest; an undecidable
 *  clause counts as a match (fail-closed). */
function seededPermanentMayCount(
    card: CardInstanceState,
    filter: EffectCountSpec["filter"]
): boolean {
    if (filter === undefined) return true;
    const { excludeSource: _excluded, isAttacking, ...kind } = filter;
    if (
        typeof isAttacking === "boolean" &&
        (card.isAttacking === true) !== isAttacking
    )
        return false;
    return kindMatchesCountFilter(card, kind) !== false;
}

/** Whether a card of this kind (its types and subtypes) is counted by a count
 *  set's `filter`; `"undecidable"` for a filter clause the kind does not
 *  model (a supertype, a mana value, a `{ ref }` subtype, a colour on a kind
 *  that carries no `colors`). */
function kindMatchesCountFilter(
    kind: {
        readonly types: readonly string[];
        readonly subtypes?: readonly string[];
        readonly power?: EffectValue;
        /** CR 105.2 — the kind's colours; absent, a colour clause is
         *  undecided. */
        readonly colors?: readonly string[];
    },
    filter: EffectCountSpec["filter"]
): boolean | "undecidable" {
    if (filter === undefined) return true;
    const { type, subtype, powerAtLeast, powerAtMost, color, ...rest } = filter;
    if (Object.keys(rest).length > 0) return "undecidable";
    // issue #3721 — a `{ ref }` subtype names a `chooseCreatureType` binding
    // whose value only exists mid-resolution, so this static reader cannot
    // decide it. "undecidable" is the honest answer; treating it as "no
    // subtype constraint" would be the fail-OPEN this helper's own array
    // handling below is careful to avoid.
    if (
        subtype !== undefined &&
        !Array.isArray(subtype) &&
        typeof subtype !== "string"
    ) {
        return "undecidable";
    }
    // issue #677 — `type` / `subtype` may be an OR-array, so ONE matching
    // member is a match.
    const types = type === undefined ? [] : [type].flat();
    if (types.length > 0 && !types.some((t) => kind.types.includes(t)))
        return false;
    const subtypes = subtype === undefined ? [] : [subtype].flat();
    const own = kind.subtypes ?? [];
    if (subtypes.length > 0 && !subtypes.some((s) => own.includes(s)))
        return false;
    // CR 105.2 — a colour list is an OR: one shared colour is a match.
    const colors = literalFilterColors(color);
    if (colors === undefined) return "undecidable";
    if (colors.length > 0) {
        if (kind.colors === undefined) return "undecidable";
        if (!colors.some((c) => kind.colors!.includes(c))) return false;
    }
    // CR 208.1 — only a creature has a power; one whose printed power the kind
    // does not name (a "*"), or computes as it resolves, is not decided here.
    if (powerAtLeast === undefined && powerAtMost === undefined) return true;
    if (!kind.types.includes("Creature")) return false;
    if (typeof kind.power !== "number") return "undecidable";
    return (
        kind.power >= (powerAtLeast ?? kind.power) &&
        kind.power <= (powerAtMost ?? kind.power)
    );
}

/** Reads the size of a count set in the scenario: COUNT_SET_SIZE per
 *  contributing spec (the generator seeds exactly that many), plus the seeded
 *  `$source` permanent when the spec really counts it (issue #3879), times the
 *  spec's fixed `times` multiplier (CR 608.2h — "twice the number of …"), the
 *  factor the interpreter applies to the counted cardinality. */
function predictAmount(
    value: EffectValue,
    scenario: Scenario,
    /** The seat a players sweep is predicting for; a `$each` count reads that
     *  seat's own zone, and without one it is unpredictable. */
    eachPlayer?: string
): number | null {
    if (typeof value === "number") return value;
    if ("ref" in value) {
        // The amount the canned controller paid (CR 107.3f).
        const paid = scenario.variablePayments?.[value.ref];
        if (paid !== undefined) return paid;
        // The X stamped on the seeded source (CR 107.3m).
        if (value.ref === SOURCE_CHOSEN_X_ON_CAST_REF)
            return scenario.sourceChosenXOnCast ?? null;
        // The magnitude the seeded firing event carries; any other ref was
        // skipped earlier.
        return value.ref === scenario.eventAmount?.ref
            ? scenario.eventAmount.amount
            : null;
    }
    if ("X" in value) return scenario.chosenX ?? null; // announced by the scenario
    if ("colorsSpentToCast" in value)
        return scenario.notedManaSpent === undefined
            ? null
            : SMOKE_COLORS_SPENT;
    // Seeded on the source by the scenario, less what the script removed
    // before this read; any other subject skipped earlier.
    if ("counters" in value) {
        const { of, type } = value.counters;
        // CR 603.10a — the departed object is seeded on the firing event,
        // whether it is the source or another one.
        if ("departed" in of) return SMOKE_SOURCE_COUNTERS;
        const seeded = isSourceRef(of)
            ? scenario.sourceCounters?.[type]
            : undefined;
        if (seeded === undefined) return null;
        return seeded - (scenario.sourceCounterRemovals?.[type] ?? 0);
    }
    // Seeded on the caster; any other player skipped earlier.
    if ("domain" in value)
        return scenario.controllerDomain === undefined
            ? null
            : scenario.controllerDomain * (value.domain.times ?? 1);
    if ("devotion" in value) return null; // skipped earlier — defensive
    if ("lifeGainedThisTurn" in value) return null; // skipped earlier
    if ("lifeLostThisTurn" in value) return null; // skipped earlier
    if ("cardsDrawnThisTurn" in value) return null; // skipped earlier
    if ("spellsCastThisTurn" in value) return null; // skipped earlier
    if ("nontokenCreaturesToGraveyardThisTurn" in value) return null; // skipped earlier
    if ("creaturesDiedUnderControlThisTurn" in value) return null; // skipped earlier
    if ("sacrificedThisTurn" in value) return null; // skipped earlier
    if ("creaturesExiledUnderControlThisTurn" in value) return null; // skipped earlier
    if ("greatestPower" in value) return null; // skipped earlier
    if ("totalPower" in value) return null; // skipped earlier
    if ("greatestManaValue" in value) return null; // skipped earlier
    if ("opponentsAttackedThisCombat" in value) return null; // skipped earlier
    // Seeded on the caster; any other player skipped earlier.
    if ("speed" in value) return scenario.controllerSpeed ?? null;
    if ("lifeTotal" in value) return null; // skipped earlier
    if ("unspentMana" in value) return null; // skipped earlier
    if ("playerCounters" in value) return null; // skipped earlier — defensive
    if ("difference" in value) return null; // skipped earlier — defensive
    if ("sacrificed" in value) {
        // Seeded by the scenario at a host that pays a sacrifice cost; the
        // `of` form was skipped earlier.
        const snap = scenario.additionalSacrificeSnapshot;
        if (snap === undefined || value.sacrificed.of) return null;
        const read =
            value.sacrificed.read === "power"
                ? snap.power
                : value.sacrificed.read === "toughness"
                  ? snap.toughness
                  : snap.mv;
        return read + (value.sacrificed.plus ?? 0);
    }
    if ("plus" in value) {
        // Literal + at most one count (two counts skipped earlier).
        const left = predictAmount(value.plus.value, scenario, eachPlayer);
        const right = predictAmount(value.plus.add, scenario, eachPlayer);
        return left === null || right === null ? null : left + right;
    }
    if ("scaled" in value) return null; // skipped earlier — defensive
    if ("divide" in value) {
        // Only a cost-sacrifice snapshot is divided here; any other dividend
        // was skipped earlier.
        const operand = value.divide.value;
        if (typeof operand !== "object" || !("sacrificed" in operand))
            return null;
        const dividend = predictAmount(operand, scenario, eachPlayer);
        if (dividend === null) return null;
        const quotient = dividend / value.divide.by;
        return value.divide.rounding === "up"
            ? Math.ceil(quotient)
            : Math.floor(quotient);
    }
    if (!("count" in value)) return null; // skipped earlier — defensive
    const times = value.count.times ?? 1;
    if (isEachRef(value.count.controller)) {
        if (eachPlayer === undefined) return null;
        if (eachPlayer !== CASTER_ID)
            return times * EACH_OPPONENT_COUNT_SET_SIZE;
    }
    const seats =
        scenario.countedSweepSeats?.[JSON.stringify(value.count)] ?? 0;
    const source = scenario.sourceSpec;
    if (source === undefined) return times * (COUNT_SET_SIZE + seats);
    // "undecidable" never reaches here — `buildScenario` skipped the script.
    return (
        times *
        (COUNT_SET_SIZE +
            seats +
            (sourceContributesTo(source, value.count) === true ? 1 : 0))
    );
}

/** The permanent with id `permId` on any battlefield of `state`. */
function battlefieldPermanent(
    state: GameState,
    permId: string
): CardInstanceState | undefined {
    return state.players
        .flatMap((p) => p.battlefield)
        .find((c) => c.id === permId);
}

/** Same members, any order, duplicates ignored. */
function sameMembers(a: readonly string[], b: readonly string[]): boolean {
    const left = new Set(a);
    const right = new Set(b);
    return left.size === right.size && [...left].every((x) => right.has(x));
}

/** CR 120.4a — damage divided on a creature: what is lethal stays on it, the
 *  rest is dealt to its controller. The filler is big enough to survive a
 *  printed amount, so most scripts assert that nothing overflows. */
function assertExcessToController(
    pre: GameState,
    permId: string,
    amount: number
): Assertion | null {
    const perm = battlefieldPermanent(pre, permId);
    if (!perm) return null;
    const room = Math.max(0, (perm.toughness ?? 0) - (perm.damageMarked ?? 0));
    const kept = Math.min(amount, room);
    const lifeBefore = findPlayer(pre, perm.controllerId).life;
    const life = lifeBefore - (amount - kept);
    return {
        label: `dealDamage ${amount} leaves ${kept} on permanent ${permId}, the rest to its controller`,
        check: (post) => {
            const after = battlefieldPermanent(post, permId);
            const marked = after?.damageMarked ?? 0;
            const lifeAfter = findPlayer(post, perm.controllerId).life;
            return {
                ok:
                    lifeAfter === life &&
                    (after === undefined ? kept === room : marked === kept),
                detail: `marked ${marked}, expected ${kept}; life ${lifeAfter}, expected ${life}`,
            };
        },
    };
}

const OP_ASSERTORS: AssertorTable = {
    returnExiledForSource: (_op, scenario) => heldBundleAssertion(scenario),
    forEach: (rawOp, scenario, pre) =>
        pickActionAssertion(rawOp as ForEachOp, scenario) ??
        eachPlayerZonePickAssertion(rawOp as ForEachOp, scenario) ??
        eachPlayerPickSacrificeAssertion(rawOp as ForEachOp, scenario) ??
        sweepAssertion(rawOp, scenario, pre),
    // CR 603.7a — the queued delayed trigger: its timing, the announced
    // permanent it watches, and each capture's payload value (CR 608.2h — a
    // `$b.controller` capture is the bound permanent's controller before the
    // script ran).
    delayedTrigger(rawOp, scenario, pre) {
        const op = rawOp as DelayedTriggerOp;
        if (op.watch === undefined)
            return (
                returnedSlotAssertion(op, scenario) ??
                returnedPickAssertion(op, scenario)
            );
        if (!("target" in op.watch)) return null;
        const captures = delayedTriggerCaptures(
            op,
            scenario.slotBindings ?? {}
        );
        if (captures === null) return null;
        const watchId = scenario.targetPermanentIds[op.watch.target];
        const expected: Record<string, string | undefined> = {};
        for (let i = 0; i < captures.length; i++) {
            const capture = captures[i];
            const permId = scenario.targetPermanentIds[capture.slot];
            expected[capture.key] =
                capture.read === "id"
                    ? permId
                    : pre.players
                          .flatMap((p) => p.battlefield)
                          .find((c) => c.id === permId)?.controllerId;
        }
        const want = JSON.stringify(expected, Object.keys(expected).sort());
        return {
            label: `delayedTrigger "${op.timing}" queued watching ${watchId}, payload ${want}`,
            check: (post) => {
                const queued = (post.delayedTriggers ?? []).find(
                    (t) =>
                        t.timing === op.timing &&
                        t.watchInstanceId === watchId &&
                        t.oracleText === op.oracleText
                );
                if (!queued) return { ok: false, detail: "no queued instance" };
                const got = JSON.stringify(
                    queued.payload,
                    Object.keys(queued.payload).sort()
                );
                return {
                    ok:
                        got === want &&
                        Object.keys(queued.payload).length ===
                            Object.keys(expected).length,
                    detail: `payload ${got}, expected ${want}`,
                };
            },
        };
    },
    // CR 120.3 — a players-only sweep is an observable life delta on each
    // scoped player (the creature half is skipped in analysis).
    dealDamageToEach(rawOp, scenario, pre) {
        const op = rawOp as Extract<EffectOp, { op: "dealDamageToEach" }>;
        if (op.players === undefined || op.creatures !== undefined) return null;
        const amount = predictAmount(op.amount, scenario);
        if (amount === null) return null;
        const ids =
            op.players === "each"
                ? [CASTER_ID, OPPONENT_ID]
                : [assertionPlayerId(op.players)];
        const before = new Map(ids.map((id) => [id, findPlayer(pre, id).life]));
        return {
            label: `dealDamageToEach ${amount} to ${ids.join(", ")}`,
            check: (post) => {
                const bad = ids.filter(
                    (id) =>
                        findPlayer(post, id).life !== before.get(id)! - amount
                );
                return {
                    ok: bad.length === 0,
                    detail:
                        bad.length === 0
                            ? "every scoped player lost the amount"
                            : `life delta wrong for ${bad.join(", ")}`,
                };
            },
        };
    },
    // Damage to a player is an observable life delta; damage to a permanent is
    // marked damage (CR 120.3). The filler creature (toughness 5) survives.
    dealDamage(rawOp, scenario, pre) {
        const op = rawOp as Extract<EffectOp, { op: "dealDamage" }>;
        const amount = predictAmount(op.amount, scenario);
        if (amount === null) return null;
        if ("player" in op.to) {
            const pid = assertionPlayerId(op.to.player);
            const before = findPlayer(pre, pid).life;
            const expected = before - amount;
            return {
                label: `dealDamage ${amount} to player ${pid} (life ${before}→${expected})`,
                check: (post) => {
                    const life = findPlayer(post, pid).life;
                    return {
                        ok: life === expected,
                        detail: `life ${life}, expected ${expected}`,
                    };
                },
            };
        }
        // An announced slot or the seeded `$event` subject; any other ref
        // recipient never reaches the assertor (analysis skips its script)
        // — defensive.
        if ("attackTargetOf" in op.to) return null;
        const permId = subjectPermanentId(scenario, op.to);
        if (permId === undefined) return null;
        if (op.excessToController)
            return assertExcessToController(pre, permId, amount);
        return {
            label: `dealDamage ${amount} marks permanent ${permId}`,
            check: (post) => {
                const perm = post.players
                    .flatMap((p) => p.battlefield)
                    .find((c) => c.id === permId);
                if (!perm) {
                    return { ok: false, detail: "target permanent gone" };
                }
                return {
                    ok: (perm.damageMarked ?? 0) === amount,
                    detail: `marked ${perm.damageMarked ?? 0}, expected ${amount}`,
                };
            },
        };
    },
    // Draw grows the recipient's hand by the drawn count (CR 121.1).
    draw(rawOp, scenario, pre) {
        const op = rawOp as Extract<EffectOp, { op: "draw" }>;
        const count = predictAmount(op.count, scenario);
        if (count === null) return null;
        const pid = assertionPlayerId(op.player);
        // A modelled discard pick by the same player (a loot) takes its picks
        // back out of the hand, so the net delta is the draw less those.
        const discarded = Object.values(scenario.choiceAnswers ?? {})
            .filter(
                (answer) =>
                    answer.discardsFromHand === true && answer.playerId === pid
            )
            .reduce((sum, answer) => sum + answer.picks.length, 0);
        const before = findPlayer(pre, pid).hand.length;
        const expected = before + count - discarded;
        return {
            label: `draw ${count} for player ${pid} (hand ${before}→${expected})`,
            check: (post) => {
                const size = findPlayer(post, pid).hand.length;
                return {
                    ok: size === expected,
                    detail: `hand ${size}, expected ${expected}`,
                };
            },
        };
    },
    // CR 701.9a — a discarded card moves from its owner's hand to that
    // player's graveyard. The hand shrinks by the count (clamped by what it
    // holds) and exactly that many of the seeded hand cards are in the
    // graveyard; which ones is the seeded PRNG's pick (CR 701.9b).
    discardAtRandom(rawOp, scenario, pre) {
        const op = rawOp as Extract<EffectOp, { op: "discardAtRandom" }>;
        const count = predictAmount(op.count, scenario);
        if (count === null) return null;
        const pid = assertionPlayerId(op.player);
        const seeded = new Set(findPlayer(pre, pid).hand.map((c) => c.id));
        const discarded = Math.min(count, seeded.size);
        const expected = seeded.size - discarded;
        return {
            label: `discardAtRandom ${count} from player ${pid} (hand ${seeded.size}→${expected})`,
            check: (post) => {
                const postP = findPlayer(post, pid);
                const moved = postP.graveyard.filter((c) =>
                    seeded.has(c.id)
                ).length;
                return {
                    ok: postP.hand.length === expected && moved === discarded,
                    detail: `hand ${postP.hand.length}, expected ${expected}; ${moved} seeded card(s) in the graveyard, expected ${discarded}`,
                };
            },
        };
    },
    // CR 701.9a — the chooser's answered picks move from their hand to their
    // graveyard, and the one seeded card left unanswered stays in hand: the
    // discard moved what was chosen, not merely as many cards.
    discard(rawOp, scenario) {
        const op = rawOp as DiscardOp;
        const answer =
            op.cards === undefined
                ? undefined
                : scenario.choiceAnswers?.[op.cards.ref];
        if (answer === undefined) return null;
        const pid = answer.playerId;
        const picked = new Set(answer.picks);
        const kept = answer.candidateIds.filter((id) => !picked.has(id));
        return {
            label: `discard ${answer.picks.length} chosen card(s) from player ${pid} (hand ${answer.candidateIds.length}→${kept.length})`,
            check: (post) => {
                const postP = findPlayer(post, pid);
                const inGraveyard = answer.picks.filter((id) =>
                    postP.graveyard.some((c) => c.id === id)
                ).length;
                const handIds = postP.hand.map((c) => c.id).sort();
                // The seeded candidates are the only cards the answer names:
                // a card another Op drew into the hand (a loot) is in neither
                // set, so the hand's seeded part is what is compared.
                const seeded = new Set(answer.candidateIds);
                const handSeeded = handIds.filter((id) => seeded.has(id));
                return {
                    ok:
                        inGraveyard === answer.picks.length &&
                        JSON.stringify(handSeeded) ===
                            JSON.stringify(kept.slice().sort()),
                    detail: `${inGraveyard} chosen card(s) in the graveyard, expected ${answer.picks.length}; seeded hand [${handSeeded.join(", ")}], expected [${kept.slice().sort().join(", ")}]`,
                };
            },
        };
    },
    gainLife(rawOp, scenario, pre) {
        const op = rawOp as Extract<EffectOp, { op: "gainLife" }>;
        const amount = predictAmount(op.amount, scenario);
        if (amount === null) return null;
        const pid = assertionPlayerId(op.player);
        const before = findPlayer(pre, pid).life;
        const expected = before + amount;
        return {
            label: `gainLife ${amount} for player ${pid} (life ${before}→${expected})`,
            check: (post) => {
                const life = findPlayer(post, pid).life;
                return {
                    ok: life === expected,
                    detail: `life ${life}, expected ${expected}`,
                };
            },
        };
    },
    // CR 122.1 — counters on a PLAYER. Reads the kind's dedicated scalar
    // through `PLAYER_COUNTER_FIELD`, so a new kind is asserted without a new
    // assertor (issue #1969).
    addPlayerCounter(rawOp, scenario, pre) {
        const op = rawOp as Extract<EffectOp, { op: "addPlayerCounter" }>;
        const amount = predictAmount(op.amount, scenario);
        if (amount === null) return null;
        const pid = assertionPlayerId(op.player);
        const before = readPlayerCounters(findPlayer(pre, pid), op.counter);
        const expected = before + amount;
        return {
            label: `addPlayerCounter ${amount} ${op.counter} for player ${pid} (${before}→${expected})`,
            check: (post) => {
                const have = readPlayerCounters(
                    findPlayer(post, pid),
                    op.counter
                );
                return {
                    ok: have === expected,
                    detail: `${op.counter} ${have}, expected ${expected}`,
                };
            },
        };
    },
    loseLife(rawOp, scenario, pre) {
        const op = rawOp as Extract<EffectOp, { op: "loseLife" }>;
        const signed = predictSignedAmount(op.amount, scenario);
        if (signed === null) return null;
        // CR 107.1b — an amount below zero loses nothing.
        const amount = Math.max(0, signed);
        const pid = assertionPlayerId(op.player);
        const before = findPlayer(pre, pid).life;
        const expected = before - amount;
        return {
            label: `loseLife ${amount} for player ${pid} (life ${before}→${expected})`,
            check: (post) => {
                const life = findPlayer(post, pid).life;
                return {
                    ok: life === expected,
                    detail: `life ${life}, expected ${expected}`,
                };
            },
        };
    },
    // `restrictCasting` (CR 601.3a, issue #1057) — a deterministic
    // same-resolution state change: the named player's id lands in
    // state.cannotCastSpellsThisTurn (the turn-scoped cast lock the shared cast
    // gate reads). Asserted directly.
    restrictCasting(rawOp, _scenario, pre) {
        const op = rawOp as Extract<EffectOp, { op: "restrictCasting" }>;
        const pid = assertionPlayerId(op.player);
        if (op.fromOutsideHand) {
            const holds = (s: typeof pre) =>
                playerHasRestriction(s, pid, "cantCastOutsideHand");
            const held = holds(pre);
            return {
                label: `restrictCasting limits player ${pid} to casting from hand`,
                check: (post) => ({
                    ok: holds(post) && !held,
                    detail: `locked=${holds(post)} (was ${held})`,
                }),
            };
        }
        const wasLocked =
            pre.cannotCastSpellsThisTurn?.some((e) => e.playerId === pid) ??
            false;
        return {
            label: `restrictCasting locks player ${pid} out of casting this turn`,
            check: (post) => {
                const locked =
                    post.cannotCastSpellsThisTurn?.some(
                        (e) => e.playerId === pid
                    ) ?? false;
                return {
                    ok: locked && !wasLocked,
                    detail: `locked=${locked} (was ${wasLocked})`,
                };
            },
        };
    },
    // `grantCastTiming` (CR 601.3b, Teferi +1) — a deterministic same-resolution
    // state change: the named player's id lands in state.castTimingFlashGrants
    // (the per-player "cast as though flash" grant the shared cast gate reads).
    grantCastTiming(rawOp, _scenario, pre) {
        const op = rawOp as Extract<EffectOp, { op: "grantCastTiming" }>;
        const pid = assertionPlayerId(op.player);
        const wasGranted =
            pre.castTimingFlashGrants?.some((e) => e.playerId === pid) ?? false;
        return {
            label: `grantCastTiming grants player ${pid} flash-timing this turn`,
            check: (post) => {
                const granted =
                    post.castTimingFlashGrants?.some(
                        (e) => e.playerId === pid
                    ) ?? false;
                return {
                    ok: granted && !wasGranted,
                    detail: `granted=${granted} (was ${wasGranted})`,
                };
            },
        };
    },
    // `reduceSpellCostThisTurn` (CR 601.2f / 514.2, issue #3340, Urza +2) — a
    // deterministic same-resolution state change: one more floating reduction
    // entry for the named player lands in state.spellCostReductionsThisTurn.
    // Counted rather than merely tested for presence, because the Op is
    // ADDITIVE (601.2f "minus all cost reductions") — a second resolution must
    // push a second entry, not be swallowed as a duplicate.
    reduceSpellCostThisTurn(rawOp, _scenario, pre) {
        const op = rawOp as Extract<
            EffectOp,
            { op: "reduceSpellCostThisTurn" }
        >;
        const pid = assertionPlayerId(op.player);
        // Issue #9435 — the "until your next turn" duration lands in the twin
        // list `advanceTurn` prunes, never in the CLEANUP-scoped one.
        const lasting = op.duration === "until-your-next-turn";
        const entriesOf = (s: GameState) =>
            (lasting
                ? s.spellCostReductionsUntilNextTurn
                : s.spellCostReductionsThisTurn
            )?.filter((e) => e.playerId === pid).length ?? 0;
        const before = entriesOf(pre);
        return {
            label: `reduceSpellCostThisTurn installs a floating cost reduction for player ${pid} ${lasting ? "until their controller's next turn" : "this turn"}`,
            check: (post) => {
                const after = entriesOf(post);
                return {
                    ok: after === before + 1,
                    detail: `entries=${after} (was ${before})`,
                };
            },
        };
    },
    // `grantSpellManaSubstitution` (CR 609.4b / 118.14, issue #2890, North
    // Star) — a deterministic same-resolution state change: a grant of the
    // named breadth lands under the named player's key in
    // state.spellManaSubstitutionGrants.
    grantSpellManaSubstitution(rawOp, _scenario, pre) {
        const op = rawOp as Extract<
            EffectOp,
            { op: "grantSpellManaSubstitution" }
        >;
        const pid = assertionPlayerId(op.player);
        const before = pre.spellManaSubstitutionGrants?.[pid]?.length ?? 0;
        return {
            label: `grantSpellManaSubstitution grants player ${pid} one ${op.breadth} spell this turn`,
            check: (post) => {
                const after =
                    post.spellManaSubstitutionGrants?.[pid]?.length ?? 0;
                const holds =
                    post.spellManaSubstitutionGrants?.[pid]?.includes(
                        op.breadth
                    ) ?? false;
                return {
                    ok: after === before + 1 && holds,
                    detail: `grants=${after} (was ${before}), holds ${op.breadth}=${holds}`,
                };
            },
        };
    },
    // `grantManaSubstitution` (CR 609.4b, issue #3811, False Dawn) — a
    // deterministic same-resolution state change: a `{ from, breadth }` entry
    // lands under the named player's key in state.manaSubstitutionGrantsThisTurn.
    grantManaSubstitution(rawOp, _scenario, pre) {
        const op = rawOp as Extract<EffectOp, { op: "grantManaSubstitution" }>;
        const pid = assertionPlayerId(op.player);
        const before = pre.manaSubstitutionGrantsThisTurn?.[pid]?.length ?? 0;
        return {
            label: `grantManaSubstitution lets player ${pid} spend ${op.from} as ${op.breadth} this turn`,
            check: (post) => {
                const grants = post.manaSubstitutionGrantsThisTurn?.[pid] ?? [];
                const holds = grants.some(
                    (g) => g.from === op.from && g.breadth === op.breadth
                );
                return {
                    ok: grants.length === before + 1 && holds,
                    detail: `grants=${grants.length} (was ${before}), holds ${op.from}/${op.breadth}=${holds}`,
                };
            },
        };
    },
    // `replaceManaProductionColor` (CR 614.1a, issue #3811, False Dawn) — a
    // deterministic same-resolution state change: the colour lands under the
    // named player's key in state.manaProductionColorThisTurn.
    replaceManaProductionColor(rawOp) {
        const op = rawOp as Extract<
            EffectOp,
            { op: "replaceManaProductionColor" }
        >;
        const pid = assertionPlayerId(op.player);
        return {
            label: `replaceManaProductionColor makes player ${pid}'s coloured mana ${op.color} this turn`,
            check: (post) => {
                const color = post.manaProductionColorThisTurn?.[pid];
                return { ok: color === op.color, detail: `color=${color}` };
            },
        };
    },
    // `restrictActivation` (CR 602.1 / 605.1a, issue #1124) — a deterministic
    // same-resolution state change: the named player's id lands in
    // state.cannotActivateAbilitiesThisTurn. Asserted directly.
    restrictActivation(rawOp, _scenario, pre) {
        const op = rawOp as Extract<EffectOp, { op: "restrictActivation" }>;
        const pid = assertionPlayerId(op.player);
        const wasLocked =
            pre.cannotActivateAbilitiesThisTurn?.includes(pid) ?? false;
        return {
            label: `restrictActivation locks player ${pid} out of activating abilities this turn`,
            check: (post) => {
                const locked =
                    post.cannotActivateAbilitiesThisTurn?.includes(pid) ??
                    false;
                return {
                    ok: locked && !wasLocked,
                    detail: `locked=${locked} (was ${wasLocked})`,
                };
            },
        };
    },
    // `restrictLandPlay` (CR 305.1 / 101.2, issue #2145) — a deterministic
    // same-resolution state change: the named player's id lands in
    // state.cannotPlayLandsThisTurn. Asserted directly.
    restrictLandPlay(rawOp, _scenario, pre) {
        const op = rawOp as Extract<EffectOp, { op: "restrictLandPlay" }>;
        const pid = assertionPlayerId(op.player);
        const wasLocked = pre.cannotPlayLandsThisTurn?.includes(pid) ?? false;
        return {
            label: `restrictLandPlay locks player ${pid} out of playing lands this turn`,
            check: (post) => {
                const locked =
                    post.cannotPlayLandsThisTurn?.includes(pid) ?? false;
                return {
                    ok: locked && !wasLocked,
                    detail: `locked=${locked} (was ${wasLocked})`,
                };
            },
        };
    },
    // `restrictLifeGain` (CR 119.7 / 611.2a, issue #3239) — a deterministic
    // same-resolution state change: the named player gains a `cantGainLife`
    // entry in state.playerRestrictions, game-long or, with `duration:
    // "turn"` (CR 514.2, issue #11229), this turn only. Asserted directly.
    restrictLifeGain(rawOp, _scenario, pre) {
        const op = rawOp as Extract<EffectOp, { op: "restrictLifeGain" }>;
        const pid = assertionPlayerId(op.player);
        const gameLong = op.duration === undefined;
        // A game-long lock over a "this turn" one is still a state change.
        const wasLocked = gameLong
            ? playerRestrictionIsGameLong(pre, pid, "cantGainLife")
            : playerHasRestriction(pre, pid, "cantGainLife");
        return {
            label: `restrictLifeGain locks player ${pid} out of gaining life ${gameLong ? "for the rest of the game" : "this turn"}`,
            check: (post) => {
                const locked = playerHasRestriction(post, pid, "cantGainLife");
                const lasting = playerRestrictionIsGameLong(
                    post,
                    pid,
                    "cantGainLife"
                );
                return {
                    ok: locked && !wasLocked && lasting === gameLong,
                    detail: `locked=${locked} (was ${wasLocked}), game-long=${lasting}`,
                };
            },
        };
    },
    // `grantExtraLandDrops` (CR 305.2, issue #7220) — a deterministic
    // same-resolution state change: the named player's extra land plays this
    // turn grow by exactly `count`. Asserted directly.
    grantExtraLandDrops(rawOp, _scenario, pre) {
        const op = rawOp as Extract<EffectOp, { op: "grantExtraLandDrops" }>;
        const pid = assertionPlayerId(op.player);
        const drops = (s: typeof pre) =>
            (s.extraLandDropsThisTurn ?? [])
                .filter((e) => e.playerId === pid)
                .reduce((n, e) => n + e.count, 0);
        const before = drops(pre);
        return {
            label: `grantExtraLandDrops grants player ${pid} ${op.count} more land play(s) this turn`,
            check: (post) => {
                const after = drops(post);
                return {
                    ok: after === before + op.count,
                    detail: `drops=${after} (was ${before})`,
                };
            },
        };
    },
    // `grantOutsideGamePlays` (CR 400.11b, issue #9473) — a deterministic
    // same-resolution state change: the named player's plays from outside
    // the game this turn grow by exactly `count`. Asserted directly.
    grantOutsideGamePlays(rawOp, _scenario, pre) {
        const op = rawOp as Extract<EffectOp, { op: "grantOutsideGamePlays" }>;
        const pid = assertionPlayerId(op.player);
        const plays = (s: typeof pre) => s.outsideGamePlaysThisTurn?.[pid] ?? 0;
        const before = plays(pre);
        return {
            label: `grantOutsideGamePlays grants player ${pid} ${op.count} play(s) from outside the game this turn`,
            check: (post) => {
                const after = plays(post);
                return {
                    ok: after === before + op.count,
                    detail: `plays=${after} (was ${before})`,
                };
            },
        };
    },
    // `skipDrawStepThisTurn` (CR 504.1, issue #1097 — Elfhame Sanctuary) — a
    // deterministic same-resolution state change: the named player's id
    // lands in state.skipDrawStepThisTurn. Asserted directly.
    skipDrawStepThisTurn(rawOp, _scenario, pre) {
        const op = rawOp as Extract<EffectOp, { op: "skipDrawStepThisTurn" }>;
        const pid = assertionPlayerId(op.player);
        const wasArmed = pre.skipDrawStepThisTurn?.includes(pid) ?? false;
        return {
            label: `skipDrawStepThisTurn arms player ${pid} to skip their draw step this turn`,
            check: (post) => {
                const armed = post.skipDrawStepThisTurn?.includes(pid) ?? false;
                return {
                    ok: armed && !wasArmed,
                    detail: `armed=${armed} (was ${wasArmed})`,
                };
            },
        };
    },
    // `grantGraveyardPlay` (CR 305.1-analog / 601, issue #1149) — a
    // deterministic same-resolution state change: the named player's id
    // lands in state.graveyardPlayPermissionThisTurn. Asserted directly.
    grantGraveyardPlay(rawOp, _scenario, pre) {
        const op = rawOp as Extract<EffectOp, { op: "grantGraveyardPlay" }>;
        const pid = assertionPlayerId(op.player);
        const wasGranted =
            pre.graveyardPlayPermissionThisTurn?.some(
                (e) => e.playerId === pid
            ) ?? false;
        return {
            label: `grantGraveyardPlay grants player ${pid} a graveyard-cast permission this turn`,
            check: (post) => {
                const granted =
                    post.graveyardPlayPermissionThisTurn?.some(
                        (e) => e.playerId === pid
                    ) ?? false;
                return {
                    ok: granted && !wasGranted,
                    detail: `granted=${granted} (was ${wasGranted})`,
                };
            },
        };
    },
    // `armGraveyardRedirect` (CR 614, issue #1145 / #1149) — a deterministic
    // same-resolution state change: the named player's id lands in
    // state.graveyardBoundRedirectThisTurn. Asserted directly.
    armGraveyardRedirect(rawOp, _scenario, pre) {
        const op = rawOp as Extract<EffectOp, { op: "armGraveyardRedirect" }>;
        const pid = assertionPlayerId(op.player);
        const wasArmed =
            pre.graveyardBoundRedirectThisTurn?.some(
                (e) => e.ownerId === pid
            ) ?? false;
        return {
            label: `armGraveyardRedirect arms player ${pid}'s graveyard-bound redirect this turn`,
            check: (post) => {
                const armed =
                    post.graveyardBoundRedirectThisTurn?.some(
                        (e) => e.ownerId === pid
                    ) ?? false;
                return {
                    ok: armed && !wasArmed,
                    detail: `armed=${armed} (was ${wasArmed})`,
                };
            },
        };
    },
    // drainManaPool (issue #5260) empties a player's pool (CR 106.4). The
    // scenario seeds the recipient with floating mana, so the assertion is
    // that a non-empty pool before is entirely empty after — a no-op executor
    // leaves the seed in place and reds it.
    drainManaPool(rawOp, _scenario, pre) {
        const op = rawOp as Extract<EffectOp, { op: "drainManaPool" }>;
        const pid = assertionPlayerId(op.player);
        const total = (p: Pick<PlayerState, "manaPool">) =>
            Object.values(p.manaPool).reduce((sum, n) => sum + (n ?? 0), 0);
        const before = total(findPlayer(pre, pid));
        return {
            label: `drainManaPool player ${pid}`,
            check: (post) => {
                const postP = findPlayer(post, pid);
                const after = total(postP);
                const restricted = (postP.restrictedMana ?? []).length;
                return {
                    ok: before > 0 && after === 0 && restricted === 0,
                    detail: `pool ${before} → ${after}, ${restricted} restricted unit(s)`,
                };
            },
        };
    },
    // addManaOfProducedType: the seeded tap produced one {G}, the only type,
    // so the recipient's green pool grows by one with no choice (CR 106.1b).
    addManaOfProducedType(rawOp, _scenario, pre) {
        const op = rawOp as Extract<EffectOp, { op: "addManaOfProducedType" }>;
        const pid = assertionPlayerId(op.player ?? "controller");
        const before = findPlayer(pre, pid).manaPool.G ?? 0;
        return {
            label: `addManaOfProducedType {G} to player ${pid}`,
            check: (post) => {
                const after = findPlayer(post, pid).manaPool.G ?? 0;
                return {
                    ok: after === before + 1,
                    detail: `G pool ${before} → ${after}`,
                };
            },
        };
    },
    // addMana (issue #850) adds mana to a player's pool — a deterministic
    // same-resolution delta the generator asserts directly (CR 106.1). It reads
    // the recipient's per-colour pool before/after and checks every produced
    // pip landed.
    addMana(rawOp, scenario, pre) {
        const op = rawOp as Extract<EffectOp, { op: "addMana" }>;
        const pid = assertionPlayerId(op.player ?? "controller");
        // CR 106.1 / 702.189a (issue #3235) — a plain deposit lands in the
        // fungible `manaPool`; one carrying a `persistsUntil` lifetime lands
        // in the tagged `restrictedMana` list instead (the count map has
        // nowhere to record a lifetime). The assertion reads the bucket the Op
        // actually NAMES rather than summing both (PR #3549 review, nit 10):
        // a both-buckets sum would report a correct deposit and a routing bug
        // — mana in the wrong list — identically, which is precisely the class
        // of defect the smoke sweep exists to catch.
        const balance = (
            player: Pick<PlayerState, "manaPool" | "restrictedMana">,
            color: string
        ): number =>
            op.persistsUntil === undefined
                ? (player.manaPool[color] ?? 0)
                : (player.restrictedMana ?? []).reduce(
                      (total, unit) =>
                          unit.color === color &&
                          unit.persistsUntil === op.persistsUntil
                              ? total + unit.amount
                              : total,
                      0
                  );
        const preP = findPlayer(pre, pid);
        const added: [string, number][] = [];
        const entries2 = Object.entries(op.mana);
        for (let i = 0; i < entries2.length; i++) {
            const [key, value] = entries2[i];
            const n = predictAmount(value, scenario);
            if (n === null) return null;
            const color = key === "chosen" ? SMOKE_CHOSEN_COLOR : key;
            if (n > 0) added.push([color, n]);
        }
        const before = Object.fromEntries(
            added.map(([color]) => [color, balance(preP, color)])
        );
        return {
            label: `addMana ${added
                .map(([c, n]) => `${n}${c}`)
                .join("")} to player ${pid}`,
            check: (post) => {
                const postP = findPlayer(post, pid);
                for (let i = 0; i < added.length; i++) {
                    const [color, amount] = added[i];
                    const expected = (before[color] ?? 0) + amount;
                    const actual = balance(postP, color);
                    if (actual !== expected) {
                        const where =
                            op.persistsUntil === undefined
                                ? "pool"
                                : `${op.persistsUntil} bucket`;
                        return {
                            ok: false,
                            detail: `${color} ${where} ${actual}, expected ${expected}`,
                        };
                    }
                }
                return { ok: true };
            },
        };
    },
    // Zone change: destroy moves the target slot's permanent or the `$event`
    // subject to its owner's graveyard (CR 701.8a — the filler is not
    // indestructible). `$source`, `$host` and `$each` are skipped upstream.
    destroy(rawOp, scenario) {
        const op = rawOp as Extract<EffectOp, { op: "destroy" }>;
        if (isSourceRef(op.target) || isHostRef(op.target)) return null;
        const permId = subjectPermanentId(scenario, op.target);
        if (permId === undefined) return null;
        return {
            label: `destroy moves permanent ${permId} to graveyard`,
            check: (post) => {
                const onBf = post.players
                    .flatMap((p) => p.battlefield)
                    .some((c) => c.id === permId);
                const inGy = post.players
                    .flatMap((p) => p.graveyard)
                    .some((c) => c.id === permId);
                return {
                    ok: !onBf && inGy,
                    detail: `onBattlefield=${onBf} inGraveyard=${inGy}`,
                };
            },
        };
    },
    // CR 701.21a — sacrificing moves the permanent from the battlefield
    // directly to its owner's graveyard. Only the ability's own source and a
    // recorded permanent pick's picks are modelled (`analyseOp`); any other
    // shape is skipped upstream.
    sacrifice(rawOp, scenario) {
        const op = rawOp as Extract<EffectOp, { op: "sacrifice" }>;
        if (op.target === undefined)
            return pickSacrificeAssertion(op, scenario);
        const permId = subjectPermanentId(scenario, op.target);
        if (permId === undefined) return null;
        return {
            label: `sacrifice moves source permanent ${permId} to its owner's graveyard`,
            check: (post) => {
                const onBf = post.players
                    .flatMap((p) => p.battlefield)
                    .some((c) => c.id === permId);
                const inGy = post.players
                    .flatMap((p) => p.graveyard)
                    .some((c) => c.id === permId);
                return {
                    ok: !onBf && inGy,
                    detail: `onBattlefield=${onBf} inGraveyard=${inGy}`,
                };
            },
        };
    },
    // `animate` on the seeded `$source` (CR 205.1b / 613.4b) — the source is a
    // creature with the stated base P/T, still every type it had, plus the
    // added types, subtype, colours (CR 105.3, layer 5) and keywords. The
    // animation lasts at least until end of turn, so it reads right after
    // resolution. Every other subject and an unpredictable P/T are skipped
    // upstream in `analyseAnimate` (returns null defensively here).
    animate(rawOp, scenario, pre) {
        const op = rawOp as Extract<EffectOp, { op: "animate" }>;
        if (!isSourceRef(op.target)) return null;
        const permId = subjectPermanentId(scenario, op.target);
        if (permId === undefined) return null;
        if (typeof op.power !== "number" || typeof op.toughness !== "number")
            return null;
        const permBefore = pre.players
            .flatMap((p) => p.battlefield)
            .find((c) => c.id === permId);
        if (!permBefore) return null;
        const expP = op.power;
        const expT = op.toughness;
        const expTypes = [
            ...new Set([
                ...permBefore.types,
                "Creature",
                ...(op.additionalTypes ?? []),
            ]),
        ];
        const expSubtypes = [
            ...permBefore.subtypes,
            ...(op.subtype === undefined ? [] : [op.subtype]),
        ];
        const expKeywords = op.grantedAbilities ?? [];
        const expColors = op.colors;
        return {
            label: `animate permanent ${permId} into a ${expP}/${expT} ${expTypes.join(" ")}`,
            check: (post) => {
                const perm = post.players
                    .flatMap((p) => p.battlefield)
                    .find((c) => c.id === permId);
                if (!perm) {
                    return { ok: false, detail: "animated permanent gone" };
                }
                const { power: ap, toughness: at } = getEffectivePT(post, perm);
                const missingTypes = expTypes.filter(
                    (t) => !(perm.types as readonly string[]).includes(t)
                );
                const missingSubtypes = expSubtypes.filter(
                    (t) => !perm.subtypes.includes(t)
                );
                const missingKeywords = expKeywords.filter(
                    (k) => !perm.staticAbilities.includes(k)
                );
                const colors = STATIC_EFFECT_CTX.getColors(perm);
                const colorsOk =
                    expColors === undefined ||
                    (colors.length === expColors.length &&
                        expColors.every((c) => colors.includes(c)));
                return {
                    ok:
                        ap === expP &&
                        at === expT &&
                        missingTypes.length === 0 &&
                        missingSubtypes.length === 0 &&
                        missingKeywords.length === 0 &&
                        colorsOk,
                    detail: `P/T ${ap}/${at}, expected ${expP}/${expT}; missing types [${missingTypes.join(",")}], subtypes [${missingSubtypes.join(",")}], keywords [${missingKeywords.join(",")}]; colours [${colors.join(",")}], expected [${expColors?.join(",") ?? "unchanged"}]`,
                };
            },
        };
    },
    // `pump` (issue #840, CR 613.4c) — a pump on an announced permanent slot
    // or a seeded `$source` is observable as an effective-P/T delta (the
    // temporary buff is active for the rest of the turn, so it reads
    // immediately after resolution). A runtime amount is the predicted one
    // (`predictAmount`: a seeded count set, an announced X); `$each` /
    // spell-site `$source` targets and unmodelled amounts are skipped
    // upstream in `analyseOp` (returns null defensively here).
    pump(rawOp, scenario, pre) {
        const op = rawOp as Extract<EffectOp, { op: "pump" }>;
        const permId = subjectPermanentId(scenario, op.target);
        if (permId === undefined) return null;
        const power = predictSignedAmount(op.power, scenario);
        const toughness = predictSignedAmount(op.toughness, scenario);
        if (power === null || toughness === null) return null;
        const permBefore = pre.players
            .flatMap((p) => p.battlefield)
            .find((c) => c.id === permId);
        if (!permBefore) return null;
        const { power: beforeP, toughness: beforeT } = getEffectivePT(
            pre,
            permBefore
        );
        const expP = beforeP + power;
        const expT = beforeT + toughness;
        return {
            label: `pump ${power}/${toughness} on permanent ${permId} (P/T ${beforeP}/${beforeT}→${expP}/${expT})`,
            check: (post) => {
                const perm = post.players
                    .flatMap((p) => p.battlefield)
                    .find((c) => c.id === permId);
                if (!perm) {
                    return { ok: false, detail: "target permanent gone" };
                }
                const { power: ap, toughness: at } = getEffectivePT(post, perm);
                return {
                    ok: ap === expP && at === expT,
                    detail: `P/T ${ap}/${at}, expected ${expP}/${expT}`,
                };
            },
        };
    },
    // `setColor` (CR 105.3, layer 5 — CR 613.1e) — the new colours REPLACE
    // the previous ones, so the subject's colours read through the layer-5
    // derivation are exactly the set the Op names. A subject already that
    // colour proves nothing (null).
    setColor(rawOp, scenario, pre) {
        const op = rawOp as Extract<EffectOp, { op: "setColor" }>;
        const permId = subjectPermanentId(scenario, op.target);
        if (permId === undefined) return null;
        const permBefore = battlefieldPermanent(pre, permId);
        if (!permBefore) return null;
        const expected = [...new Set(op.colors)];
        const before = STATIC_EFFECT_CTX.getColors(permBefore);
        if (sameMembers(before, expected)) return null;
        return {
            label: `set permanent ${permId}'s colours to [${expected.join(",")}] (were [${before.join(",")}])`,
            check: (post) => {
                const perm = battlefieldPermanent(post, permId);
                if (!perm)
                    return { ok: false, detail: "target permanent gone" };
                const colors = STATIC_EFFECT_CTX.getColors(perm);
                return {
                    ok: sameMembers(colors, expected),
                    detail: `colours [${colors.join(",")}], expected [${expected.join(",")}]`,
                };
            },
        };
    },
    // `setSubtype` (CR 205.1a, layer 4) — the subject's subtypes after the
    // layer-4 derivation (`syncLayers2to5` writes them to `subtypes`): a
    // declared creature family replaces only the creature types (CR 205.1a),
    // a set on a land only its land types (CR 305.7), any other set the whole
    // line (`subtypesAfterSet`). A `{ ref }` list is skipped upstream in
    // `analyseOp`.
    setSubtype(rawOp, scenario, pre) {
        const op = rawOp as Extract<EffectOp, { op: "setSubtype" }>;
        if (!Array.isArray(op.subtypes)) return null;
        const permId = subjectPermanentId(scenario, op.target);
        if (permId === undefined) return null;
        const permBefore = battlefieldPermanent(pre, permId);
        if (!permBefore) return null;
        const expected = subtypesAfterSet(op, op.subtypes, permBefore);
        if (sameMembers(permBefore.subtypes, expected)) return null;
        return {
            label: `set permanent ${permId}'s subtypes to [${expected.join(",")}] (were [${permBefore.subtypes.join(",")}])`,
            check: (post) => {
                const perm = battlefieldPermanent(post, permId);
                if (!perm)
                    return { ok: false, detail: "target permanent gone" };
                return {
                    ok: sameMembers(perm.subtypes, expected),
                    detail: `subtypes [${perm.subtypes.join(",")}], expected [${expected.join(",")}]`,
                };
            },
        };
    },
    // `setBasePT` (CR 613.4b, layer 7b) — the base P/T set is read as the
    // effective P/T through the layer pipeline: layer 7c and later (counters,
    // pumps) still apply on top, so whatever the subject's effective P/T sat
    // above its printed base before resolution it sits above the new base
    // after. A stat the Op omits is untouched; a set that changes nothing
    // proves nothing (null).
    setBasePT(rawOp, scenario, pre) {
        const op = rawOp as Extract<EffectOp, { op: "setBasePT" }>;
        const permId = subjectPermanentId(scenario, op.target);
        if (permId === undefined) return null;
        const permBefore = battlefieldPermanent(pre, permId);
        if (!permBefore || !permBefore.types.includes("Creature")) return null;
        const { power: beforeP, toughness: beforeT } = getEffectivePT(
            pre,
            permBefore
        );
        const expP =
            op.power === undefined
                ? beforeP
                : op.power + beforeP - (permBefore.power ?? 0);
        const expT =
            op.toughness === undefined
                ? beforeT
                : op.toughness + beforeT - (permBefore.toughness ?? 0);
        if (expP === beforeP && expT === beforeT) return null;
        return {
            label: `set permanent ${permId}'s base P/T to ${op.power ?? "-"}/${op.toughness ?? "-"} (P/T ${beforeP}/${beforeT}→${expP}/${expT})`,
            check: (post) => {
                const perm = battlefieldPermanent(post, permId);
                if (!perm)
                    return { ok: false, detail: "target permanent gone" };
                const { power: ap, toughness: at } = getEffectivePT(post, perm);
                return {
                    ok: ap === expP && at === expT,
                    detail: `P/T ${ap}/${at}, expected ${expP}/${expT}`,
                };
            },
        };
    },
    // `counters` (issue #841, CR 122) — a fixed-count ADD on an announced
    // permanent slot is observable as a rise in the counter tally on the card
    // (counters are stored on the instance and persist, so they read
    // immediately after resolution). `remove`, `$each` / spell-site `$source` targets and
    // `ref`/`count` amounts are skipped upstream in `analyseOp` (returns null
    // defensively here).
    // `setLevel` (issue #3234, CR 717.2a) — an announced permanent slot's class
    // level is observable directly on the instance after resolution (CR 717.2d:
    // a permanent the generator seeded has no level, so it reads as 1).
    // `$each` / spell-site `$source` targets are skipped upstream in `analyseOp` (returns
    // null defensively here).
    setLevel(rawOp, scenario, pre) {
        const op = rawOp as Extract<EffectOp, { op: "setLevel" }>;
        const permId = subjectPermanentId(scenario, op.target);
        if (permId === undefined) return null;
        const permBefore = pre.players
            .flatMap((p) => p.battlefield)
            .find((c) => c.id === permId);
        if (!permBefore) return null;
        // CR 717.2d — a permanent with no level is treated as level 1, so a bar
        // whose level is not above that would be a no-op and nothing to assert.
        if (classLevelOf(permBefore) >= op.level) return null;
        return {
            label: `set permanent ${permId} to class level ${op.level}`,
            check: (post) => {
                const perm = post.players
                    .flatMap((p) => p.battlefield)
                    .find((c) => c.id === permId);
                if (!perm) {
                    return { ok: false, detail: "target permanent gone" };
                }
                const actual = classLevelOf(perm);
                return {
                    ok: actual === op.level,
                    detail: `class level ${actual}, expected ${op.level}`,
                };
            },
        };
    },
    // `monstrosity` (issue #3217, CR 701.37a) — on the seeded (never
    // monstrous) filler permanent the action always happens: N more +1/+1
    // counters and the designation set. `$each` targets and non-literal N are
    // skipped upstream in `analyseOp` (returns null defensively here).
    monstrosity(rawOp, scenario, pre) {
        const op = rawOp as Extract<EffectOp, { op: "monstrosity" }>;
        const permId = subjectPermanentId(scenario, op.target);
        if (permId === undefined) return null;
        if (typeof op.count !== "number") return null;
        const permBefore = pre.players
            .flatMap((p) => p.battlefield)
            .find((c) => c.id === permId);
        if (!permBefore || permBefore.monstrous === true) return null;
        const before = permBefore.counters?.["+1/+1"] ?? 0;
        const expected = before + op.count;
        return {
            label: `monstrosity ${op.count} on permanent ${permId} (+1/+1 ${before}→${expected}, monstrous)`,
            check: (post) => {
                const perm = post.players
                    .flatMap((p) => p.battlefield)
                    .find((c) => c.id === permId);
                if (!perm) {
                    return { ok: false, detail: "target permanent gone" };
                }
                const actual = perm.counters?.["+1/+1"] ?? 0;
                return {
                    ok: actual === expected && perm.monstrous === true,
                    detail: `+1/+1 counters ${actual} (expected ${expected}), monstrous ${perm.monstrous === true}`,
                };
            },
        };
    },
    // `becomePrepared` (issue #3689, CR 723.3a) — the subject ends prepared iff
    // it was already or has a prepare spell, with exactly one exiled copy then
    // and none otherwise: the seeded filler has none, so the canned run reads
    // the refusal; a preparation card seeded there reads the gain.
    // `becomeSaddled` (CR 702.171a) — the seeded filler permanent ends the
    // resolution saddled. `$each` targets are skipped upstream in `analyseOp`.
    becomeSaddled(rawOp, scenario) {
        const op = rawOp as Extract<EffectOp, { op: "becomeSaddled" }>;
        const permId = subjectPermanentId(scenario, op.target);
        if (permId === undefined) return null;
        return {
            label: `saddle permanent ${permId}`,
            check: (post) => {
                const perm = post.players
                    .flatMap((p) => p.battlefield)
                    .find((c) => c.id === permId);
                if (!perm) {
                    return { ok: false, detail: "target permanent gone" };
                }
                return {
                    ok: perm.saddled === true,
                    detail: `saddled ${perm.saddled === true}`,
                };
            },
        };
    },
    // `becomeSolved` (CR 720.3a) — the seeded filler permanent ends the
    // resolution solved. `$each` targets are skipped upstream in `analyseOp`.
    becomeSolved(rawOp, scenario) {
        const op = rawOp as Extract<EffectOp, { op: "becomeSolved" }>;
        const permId = subjectPermanentId(scenario, op.target);
        if (permId === undefined) return null;
        return {
            label: `solve permanent ${permId}`,
            check: (post) => {
                const perm = post.players
                    .flatMap((p) => p.battlefield)
                    .find((c) => c.id === permId);
                if (!perm) {
                    return { ok: false, detail: "target permanent gone" };
                }
                return {
                    ok: perm.solved === true,
                    detail: `solved ${perm.solved === true}`,
                };
            },
        };
    },
    becomePrepared(rawOp, scenario, pre) {
        const op = rawOp as Extract<EffectOp, { op: "becomePrepared" }>;
        const permId = subjectPermanentId(scenario, op.target);
        if (permId === undefined) return null;
        const permBefore = pre.players
            .flatMap((p) => p.battlefield)
            .find((c) => c.id === permId);
        if (!permBefore) return null;
        const expected =
            permBefore.prepared === true || hasPrepareSpell(permBefore);
        return {
            label: `prepare permanent ${permId} (prepared → ${expected})`,
            check: (post) => {
                const perm = post.players
                    .flatMap((p) => p.battlefield)
                    .find((c) => c.id === permId);
                if (!perm) {
                    return { ok: false, detail: "target permanent gone" };
                }
                const copies = post.players
                    .flatMap((p) => p.exile)
                    .filter((c) => c.preparedCopyOf === permId).length;
                const prepared = perm.prepared === true;
                return {
                    ok: prepared === expected && copies === (expected ? 1 : 0),
                    detail: `prepared ${prepared} (expected ${expected}), exiled copies ${copies}`,
                };
            },
        };
    },
    counters(rawOp, scenario, pre) {
        const op = rawOp as Extract<EffectOp, { op: "counters" }>;
        const permId = subjectPermanentId(scenario, op.target);
        if (permId === undefined) return null;
        const count = predictAmount(op.count, scenario);
        if (count === null) return null;
        const permBefore = pre.players
            .flatMap((p) => p.battlefield)
            .find((c) => c.id === permId);
        if (!permBefore) return null;
        const before = permBefore.counters?.[op.counter] ?? 0;
        // CR 609.3 — a removal takes no more than are there.
        const expected =
            op.action === "add" ? before + count : Math.max(0, before - count);
        const verb = op.action === "add" ? "add" : "remove";
        const preposition = op.action === "add" ? "to" : "from";
        return {
            label: `${verb} ${count} ${op.counter} counter(s) ${preposition} permanent ${permId} (${before}→${expected})`,
            check: (post) => {
                const perm = post.players
                    .flatMap((p) => p.battlefield)
                    .find((c) => c.id === permId);
                if (!perm) {
                    return { ok: false, detail: "target permanent gone" };
                }
                const actual = perm.counters?.[op.counter] ?? 0;
                return {
                    ok: actual === expected,
                    detail: `${op.counter} counters ${actual}, expected ${expected}`,
                };
            },
        };
    },
    // `tapUntap` (issue #842, CR 701.26) — a TAP on an announced permanent slot
    // is observable as `isTapped` flipping false→true on the seeded (untapped)
    // filler permanent. `untap` (the filler starts untapped, nothing to
    // observe) and `$each` / spell-site `$source` targets are skipped upstream in
    // `analyseOp` (returns null defensively here).
    tapUntap(rawOp, scenario) {
        const op = rawOp as Extract<EffectOp, { op: "tapUntap" }>;
        // An untap is modelled only on `$source`, which `buildScenario` then
        // seeds tapped (issue #3831); a slot untap is skipped upstream.
        if (op.action !== "tap" && !isSourceRef(op.target)) return null;
        const permId = subjectPermanentId(scenario, op.target);
        if (permId === undefined) return null;
        const tapped = op.action === "tap";
        return {
            label: `${op.action} permanent ${permId} (isTapped ${!tapped}→${tapped})`,
            check: (post) => {
                const perm = post.players
                    .flatMap((p) => p.battlefield)
                    .find((c) => c.id === permId);
                if (!perm) {
                    return { ok: false, detail: "target permanent gone" };
                }
                return {
                    ok: (perm.isTapped === true) === tapped,
                    detail: `isTapped ${perm.isTapped}, expected ${tapped}`,
                };
            },
        };
    },
    // CR 701.3a / 702.6a (issue #11530) — Equip: the seeded source Equipment
    // ends attached to the announced creature, which `analyseAttach` seeded
    // on the caster's battlefield, both still there (CR 704.5n would have
    // unattached it from an illegal host). Every other `attach` form is
    // skipped upstream (returns null defensively here).
    attach(rawOp, scenario) {
        const op = rawOp as AttachOp;
        if ("ref" in op.target)
            return attachToMadeTokenAssertion(op.target.ref, scenario);
        if (op.attachment !== undefined && !("target" in op.attachment))
            return null;
        const hostId = scenario.targetPermanentIds[op.target.target];
        const sourceId =
            op.attachment === undefined
                ? scenario.sourcePermanentId
                : scenario.targetPermanentIds[op.attachment.target];
        if (hostId === undefined || sourceId === undefined) return null;
        return {
            label: `attach ${op.attachment === undefined ? "source " : ""}${sourceId} to permanent ${hostId}`,
            check: (post) => {
                const caster = findPlayer(post, CASTER_ID);
                const source = caster.battlefield.find(
                    (c) => c.id === sourceId
                );
                if (!source) return { ok: false, detail: "source gone" };
                if (!caster.battlefield.some((c) => c.id === hostId))
                    return {
                        ok: false,
                        detail: "host not on the caster's battlefield",
                    };
                return {
                    ok: source.attachedTo === hostId,
                    detail: `attachedTo ${source.attachedTo}, expected ${hostId}`,
                };
            },
        };
    },
    // CR 707.2 — the recipient presents the copied object's definition (the
    // copy overwrites `card.id`) and keeps its printed one as `copiedFrom`.
    // Only the `$source` ⇄ announced-slot form reaches here (`analyseBecomeCopy`):
    // the two seeded objects present different definitions, so an unapplied
    // copy fails the check.
    becomeCopy(rawOp, scenario, pre) {
        const op = rawOp as Extract<EffectOp, { op: "becomeCopy" }>;
        if ("exiledWithSource" in op.source) return null;
        const recipientId = subjectPermanentId(scenario, op.target);
        const copiedId = subjectPermanentId(scenario, op.source);
        if (recipientId === undefined || copiedId === undefined) return null;
        const onBattlefield = (state: GameState, id: string) =>
            state.players
                .flatMap((p) => p.battlefield)
                .find((c) => c.id === id);
        const recipientBefore = onBattlefield(pre, recipientId);
        const copiedBefore = onBattlefield(pre, copiedId);
        if (!recipientBefore || !copiedBefore) return null;
        const printed = presentedDefId(recipientBefore);
        const expected = presentedDefId(copiedBefore);
        if (printed === expected) return null;
        return {
            label: `permanent ${recipientId} becomes a copy of ${copiedId} (${printed} → ${expected})`,
            check: (post) => {
                const perm = onBattlefield(post, recipientId);
                if (!perm) {
                    return { ok: false, detail: "recipient permanent gone" };
                }
                const presented = presentedDefId(perm);
                return {
                    ok: presented === expected && perm.copiedFrom === printed,
                    detail: `presents ${presented} (expected ${expected}), copiedFrom ${perm.copiedFrom} (expected ${printed})`,
                };
            },
        };
    },
    // A forced pick moves nothing: its picks are a binding, and the `moveZone`
    // that moves them is the one with an outcome (`analyseSelectAtRandom`).
    selectAtRandom: () => null,
    // A discard pick binds the answered cards and moves nothing; the `discard`
    // of its picks is what the assertion reads.
    choice: () => null,
    // The accepted "you may" has no outcome of its own: what it gates is
    // asserted by the Ops of the branch it opens.
    mayPay: () => null,
    // CR 701.24a — a shuffle only reorders: the searched library still holds
    // every card the search did not take out of it, and nothing else. Read
    // only for the "then shuffle" of a modelled search (`analyseLibraryLook`).
    libraryLook(rawOp, scenario, pre) {
        const op = rawOp as LibraryLookOp;
        if (op.action !== "shuffle") return null;
        const pid = assertionPlayerId(op.player);
        const pick = Object.values(scenario.zonePicks ?? {}).find(
            (candidate) => candidate.shuffled && candidate.playerId === pid
        );
        if (pick === undefined) {
            const seeded = scenario.exiledGraveyards?.[pid];
            if (!scenario.shuffledGraveyards?.includes(pid) || !seeded)
                return null;
            const kept = [
                ...findPlayer(pre, pid).library.map((c) => c.id),
                ...seeded,
            ].sort();
            return {
                label: `libraryLook shuffles player ${pid}'s library (${kept.length} card(s) kept, the graveyard's ${seeded.length} among them)`,
                check: (post) => {
                    const library = findPlayer(post, pid)
                        .library.map((c) => c.id)
                        .sort();
                    return {
                        ok: JSON.stringify(library) === JSON.stringify(kept),
                        detail: `library [${library.join(", ")}], expected [${kept.join(", ")}]`,
                    };
                },
            };
        }
        const taken = new Set(pick.to === "library-top" ? [] : pick.picks);
        const expected = findPlayer(pre, pid)
            .library.map((c) => c.id)
            .filter((id) => !taken.has(id))
            .sort();
        return {
            label: `libraryLook shuffles player ${pid}'s library (${expected.length} card(s) kept)`,
            check: (post) => {
                const library = findPlayer(post, pid)
                    .library.map((c) => c.id)
                    .sort();
                return {
                    ok: JSON.stringify(library) === JSON.stringify(expected),
                    detail: `library [${library.join(", ")}], expected [${expected.join(", ")}]`,
                };
            },
        };
    },
    // CR 400.7 — the forced pick's cards leave the caster's graveyard for
    // their hand: exactly `count` of the `count + 1` seeded matching cards,
    // whichever the seeded PRNG drew, and never the card the filter passes
    // over. A graveyard sweep reads its seeded cards, an announced slot its
    // object; the forced pick is the remaining form (`analyseMoveZone`).
    moveZone(rawOp, scenario, pre) {
        const op = rawOp as MoveZoneOp;
        const sweep = sweepAssertion(rawOp, scenario, pre);
        if (sweep !== null) return sweep;
        const exiled = graveyardExileAssertion(op, scenario);
        if (exiled !== null) return exiled;
        const slotMove = slotMoveAssertion(op, scenario);
        if (slotMove !== null) return slotMove;
        const sourceMove = sourceMoveAssertion(op, scenario);
        if (sourceMove !== null) return sourceMove;
        const zoneMove = zonePickMoveAssertion(op, scenario);
        if (zoneMove !== null) return zoneMove;
        if (!("cards" in op) || !("ref" in op.cards)) return null;
        const pool = scenario.randomPools?.[op.cards.ref];
        if (pool === undefined) return null;
        return {
            label: `moveZone returns ${pool.count} of ${pool.ids.length} seeded graveyard cards to hand`,
            check: (post) => {
                const caster = post.players.find((p) => p.id === CASTER_ID)!;
                const inHand = pool.ids.filter((id) =>
                    caster.hand.some((c) => c.id === id)
                ).length;
                const inGraveyard = pool.ids.filter((id) =>
                    caster.graveyard.some((c) => c.id === id)
                ).length;
                const decoyStays =
                    pool.decoyId === undefined ||
                    caster.graveyard.some((c) => c.id === pool.decoyId);
                return {
                    ok:
                        inHand === pool.count &&
                        inGraveyard === pool.ids.length - pool.count &&
                        decoyStays,
                    detail: `${inHand} in hand (expected ${pool.count}), ${inGraveyard} still in the graveyard (expected ${pool.ids.length - pool.count}), non-matching card ${decoyStays ? "stayed" : "moved"}`,
                };
            },
        };
    },
    // `skipNextUntap` (PRD #795, CR 302.6/502.1) — a lock on an announced
    // permanent slot is observable as the one-shot `skipNextUntap` flag
    // flipping undefined→true on the seeded filler permanent. An ability's own
    // source is seeded too (issue #3831); a `$each` / spell-site `$source`
    // subject is skipped upstream in `analyseOp` (`subjectPermanentId` returns
    // undefined defensively here).
    skipNextUntap(rawOp, scenario) {
        const op = rawOp as Extract<EffectOp, { op: "skipNextUntap" }>;
        const permId = subjectPermanentId(scenario, op.target);
        if (permId === undefined) return null;
        return {
            label: `lock permanent ${permId} (skipNextUntap undefined→true)`,
            check: (post) => {
                const perm = post.players
                    .flatMap((p) => p.battlefield)
                    .find((c) => c.id === permId);
                if (!perm) {
                    return { ok: false, detail: "target permanent gone" };
                }
                return {
                    ok: perm.skipNextUntap === true,
                    detail: `skipNextUntap ${perm.skipNextUntap}, expected true`,
                };
            },
        };
    },
    // `returnToHandAtNextUntap` (issue #5509, CR 502.3) — the mark on the
    // seeded permanent flips undefined→(the resolving controller's id).
    returnToHandAtNextUntap(rawOp, scenario) {
        const op = rawOp as Extract<
            EffectOp,
            { op: "returnToHandAtNextUntap" }
        >;
        const permId = subjectPermanentId(scenario, op.target);
        if (permId === undefined) return null;
        return {
            label: `mark permanent ${permId} (returnToHandAtUntapOf undefined→controller)`,
            check: (post) => {
                const perm = post.players
                    .flatMap((p) => p.battlefield)
                    .find((c) => c.id === permId);
                if (!perm) {
                    return { ok: false, detail: "target permanent gone" };
                }
                return {
                    ok: typeof perm.returnToHandAtUntapOf === "string",
                    detail: `returnToHandAtUntapOf ${perm.returnToHandAtUntapOf}, expected a player id`,
                };
            },
        };
    },
    // `grantAbility` (issue #843, CR 611.2a / 613.1f) — a grant on an announced
    // permanent slot is observable as the keyword appearing in the target's
    // `staticAbilities` (the primitive appends it, and the grant is active for
    // the rest of the turn so it reads immediately after resolution).
    // `$each` / spell-site `$source` targets are skipped upstream in `analyseOp` (returns
    // null defensively here).
    grantAbility(rawOp, scenario) {
        const op = rawOp as Extract<EffectOp, { op: "grantAbility" }>;
        const permId = subjectPermanentId(scenario, op.target);
        if (permId === undefined) return null;
        // The activated-ability (`grantedActivatedId`, issue #738) and
        // triggered-ability (`grantedTriggeredId`, issue #1665) grant variants
        // aren't observable via `staticAbilities` — they land on
        // `grantedActivatedAbilities` / `grantedTriggeredAbilities` instead;
        // their cards carry a hand-written per-card test, so skip them here
        // (return null → smoke test skips).
        // The attack-requirement grant (issue #1972, CR 508.1d) is observable
        // as an entry on the target's `grantedAttackRequirements`.
        if (op.attackRequirement) {
            return {
                label: `grant attack requirement to permanent ${permId}`,
                check: (post) => {
                    const perm = post.players
                        .flatMap((p) => p.battlefield)
                        .find((c) => c.id === permId);
                    if (!perm) {
                        return { ok: false, detail: "target permanent gone" };
                    }
                    const count = perm.grantedAttackRequirements?.length ?? 0;
                    return {
                        ok: count > 0,
                        detail: `grantedAttackRequirements: ${count}`,
                    };
                },
            };
        }
        // CR 603.2 / 611.2a — the INDEFINITE triggered grant (`grantedTriggeredId`)
        // lands as an entry on the target's `grantedTriggeredAbilities`.
        if (op.grantedTriggeredId !== undefined) {
            const templateId = op.grantedTriggeredId;
            return {
                label: `grant triggered ability "${templateId}" to permanent ${permId}`,
                check: (post) => {
                    const perm = post.players
                        .flatMap((p) => p.battlefield)
                        .find((c) => c.id === permId);
                    const has =
                        perm?.grantedTriggeredAbilities?.some(
                            (g) => g.abilityId === templateId
                        ) === true;
                    return {
                        ok: has,
                        detail: has
                            ? `has granted trigger "${templateId}"`
                            : `missing granted trigger "${templateId}"`,
                    };
                },
            };
        }
        if (op.ability === undefined) return null;
        const ability = op.ability;
        return {
            label: `grant "${ability}" to permanent ${permId}`,
            check: (post) => {
                const perm = post.players
                    .flatMap((p) => p.battlefield)
                    .find((c) => c.id === permId);
                if (!perm) {
                    return { ok: false, detail: "target permanent gone" };
                }
                const has = perm.staticAbilities.includes(ability);
                return {
                    ok: has,
                    detail: has
                        ? `has "${ability}"`
                        : `missing "${ability}" (staticAbilities: ${perm.staticAbilities.join(", ")})`,
                };
            },
        };
    },
    // `loseAbility` on the seeded `$source` or `$event` subject (CR 613.1f)
    // — the keyword the permanent was seeded with is gone from its abilities
    // right after resolution (CR 611.2a: it lasts at least until end of
    // turn). Every other subject is skipped upstream in `analyseLoseAbility`
    // (returns null defensively here).
    loseAbility(rawOp, scenario) {
        const op = rawOp as Extract<EffectOp, { op: "loseAbility" }>;
        if ("target" in op.target || isHostRef(op.target)) return null;
        const permId = subjectPermanentId(scenario, op.target);
        if (permId === undefined) return null;
        const ability = op.ability;
        return {
            label: `permanent ${permId} loses "${ability}"`,
            check: (post) => {
                const perm = post.players
                    .flatMap((p) => p.battlefield)
                    .find((c) => c.id === permId);
                if (!perm) {
                    return { ok: false, detail: "permanent gone" };
                }
                const has = hasKeywordAbility(perm.staticAbilities, ability);
                return {
                    ok: !has,
                    detail: has
                        ? `still has "${ability}" (staticAbilities: ${perm.staticAbilities.join(", ")})`
                        : `lost "${ability}"`,
                };
            },
        };
    },
    // `addSubtype` (issue #1194, CR 613.1d layer 4) — an add on an announced
    // permanent slot is observable as the subtype appearing in the target's
    // `subtypes` (the primitive appends it immediately, indefinitely).
    // `$each` / spell-site `$source` targets are skipped upstream in `analyseOp` (returns
    // null defensively here).
    addSubtype(rawOp, scenario) {
        const op = rawOp as Extract<EffectOp, { op: "addSubtype" }>;
        const permId = subjectPermanentId(scenario, op.target);
        if (permId === undefined) return null;
        const subtype = op.subtype;
        return {
            label: `add subtype "${subtype}" to permanent ${permId}`,
            check: (post) => {
                const perm = post.players
                    .flatMap((p) => p.battlefield)
                    .find((c) => c.id === permId);
                if (!perm) {
                    return { ok: false, detail: "target permanent gone" };
                }
                const has = perm.subtypes.includes(subtype);
                return {
                    ok: has,
                    detail: has
                        ? `has subtype "${subtype}"`
                        : `missing subtype "${subtype}" (subtypes: ${perm.subtypes.join(", ")})`,
                };
            },
        };
    },
    // `regenerate` (CR 701.19a, issue #846) — the shield's REGISTRATION is
    // observable as the permanent's `regenerationShields` count rising by one;
    // its consumption (a later destroy) is the Op's own interpreter tests.
    regenerate(rawOp, scenario, pre) {
        const op = rawOp as Extract<EffectOp, { op: "regenerate" }>;
        const permId = subjectPermanentId(scenario, op.target);
        if (permId === undefined) return null;
        const permBefore = pre.players
            .flatMap((p) => p.battlefield)
            .find((c) => c.id === permId);
        if (!permBefore) return null;
        const expected = (permBefore.regenerationShields ?? 0) + 1;
        return {
            label: `regeneration shield on permanent ${permId} (shields →${expected})`,
            check: (post) => {
                const perm = post.players
                    .flatMap((p) => p.battlefield)
                    .find((c) => c.id === permId);
                if (!perm) {
                    return { ok: false, detail: "target permanent gone" };
                }
                const actual = perm.regenerationShields ?? 0;
                return {
                    ok: actual === expected,
                    detail: `regenerationShields ${actual}, expected ${expected}`,
                };
            },
        };
    },
    // `phaseOut` (CR 702.26b, issue #4573) — the permanent is off every
    // battlefield and inside a phased-out bundle (CR 702.26d: phasing is no
    // zone change; it is only treated as not on the battlefield).
    phaseOut(rawOp, scenario, pre) {
        const op = rawOp as Extract<EffectOp, { op: "phaseOut" }>;
        const permId = subjectPermanentId(scenario, op.target);
        if (permId === undefined) return null;
        const onBattlefield = pre.players
            .flatMap((p) => p.battlefield)
            .some((c) => c.id === permId);
        if (!onBattlefield) return null;
        return {
            label: `permanent ${permId} phased out`,
            check: (post) => {
                const stillThere = post.players
                    .flatMap((p) => p.battlefield)
                    .some((c) => c.id === permId);
                const phased = (post.phasedOut ?? []).some((bundle) =>
                    bundle.cards.some((c) => c.id === permId)
                );
                return {
                    ok: !stillThere && phased,
                    detail: `on battlefield ${stillThere}, phased out ${phased}`,
                };
            },
        };
    },
    // `fight` (CR 701.14a, issue #2013) — each combatant is dealt damage equal
    // to the OTHER's power (read before the fight, CR 701.14a's simultaneity):
    // its marked damage grows by exactly that much, or — when that is lethal —
    // it has left the battlefield (CR 704.5g).
    fight(rawOp, scenario, pre) {
        const op = rawOp as Extract<EffectOp, { op: "fight" }>;
        const aId = subjectPermanentId(scenario, op.creature);
        const bId = subjectPermanentId(scenario, op.other);
        if (aId === undefined || bId === undefined || aId === bId) return null;
        const onBattlefield = (s: GameState, id: string) =>
            s.players.flatMap((p) => p.battlefield).find((c) => c.id === id);
        const a = onBattlefield(pre, aId);
        const b = onBattlefield(pre, bId);
        if (!a || !b) return null;
        const aPT = getEffectivePT(pre, a);
        const bPT = getEffectivePT(pre, b);
        const sides = [
            {
                id: aId,
                before: a.damageMarked ?? 0,
                toughness: aPT.toughness,
                dealt: bPT.power,
            },
            {
                id: bId,
                before: b.damageMarked ?? 0,
                toughness: bPT.toughness,
                dealt: aPT.power,
            },
        ];
        return {
            label: `fight ${aId} (${aPT.power}) ↔ ${bId} (${bPT.power})`,
            check: (post) => {
                for (let i = 0; i < sides.length; i++) {
                    const side = sides[i];
                    const expected = side.before + side.dealt;
                    const perm = onBattlefield(post, side.id);
                    if (!perm) {
                        if (expected >= side.toughness) continue;
                        return {
                            ok: false,
                            detail: `${side.id} gone, expected ${expected} marked`,
                        };
                    }
                    if ((perm.damageMarked ?? 0) !== expected)
                        return {
                            ok: false,
                            detail: `${side.id} marked ${perm.damageMarked ?? 0}, expected ${expected}`,
                        };
                }
                return {
                    ok: true,
                    detail: "both combatants dealt the other's power",
                };
            },
        };
    },
    // `preventRegeneration` (CR 701.19c, issue #1283) — a lock on an announced
    // permanent slot is observable as the `cantBeRegeneratedThisTurn` flag
    // flipping undefined→true on the seeded filler creature. An ability's own
    // source is seeded too (issue #3831); a `$each` / spell-site `$source`
    // subject is skipped upstream in `analyseOp` (`subjectPermanentId` returns
    // undefined defensively here).
    preventRegeneration(rawOp, scenario) {
        const op = rawOp as Extract<EffectOp, { op: "preventRegeneration" }>;
        const permId = subjectPermanentId(scenario, op.target);
        if (permId === undefined) return null;
        return {
            label: `regen-lock permanent ${permId} (cantBeRegeneratedThisTurn undefined→true)`,
            check: (post) => {
                const perm = post.players
                    .flatMap((p) => p.battlefield)
                    .find((c) => c.id === permId);
                if (!perm) {
                    return { ok: false, detail: "target permanent gone" };
                }
                return {
                    ok: perm.cantBeRegeneratedThisTurn === true,
                    detail: `cantBeRegeneratedThisTurn ${perm.cantBeRegeneratedThisTurn}, expected true`,
                };
            },
        };
    },
    // `exileOnDeath` (CR 614.1a, issue #1095) — a death replacement armed on an
    // announced permanent slot is observable as the `exileOnDeath` flag
    // flipping undefined→true on the seeded filler creature (the generator
    // seeds CREATURES, which is what `setExileOnDeath` requires).
    // `$each` / spell-site `$source` targets are skipped upstream in `analyseOp` (returns
    // null defensively here).
    exileOnDeath(rawOp, scenario) {
        const op = rawOp as Extract<EffectOp, { op: "exileOnDeath" }>;
        const permId = subjectPermanentId(scenario, op.target);
        if (permId === undefined) return null;
        return {
            label: `exile-on-death permanent ${permId} (exileOnDeath undefined→true)`,
            check: (post) => {
                const perm = post.players
                    .flatMap((p) => p.battlefield)
                    .find((c) => c.id === permId);
                if (!perm) {
                    return { ok: false, detail: "target permanent gone" };
                }
                return {
                    ok: perm.exileOnDeath === true,
                    detail: `exileOnDeath ${perm.exileOnDeath}, expected true`,
                };
            },
        };
    },
    // `exileOnLeave` (CR 614.1a, issue #8165) — the persistent replacement armed
    // on an announced permanent slot, observable as the flag flipping
    // undefined→true. Other subjects are skipped upstream in `analyseOp`.
    exileOnLeave(rawOp, scenario) {
        const op = rawOp as Extract<EffectOp, { op: "exileOnLeave" }>;
        const permId = subjectPermanentId(scenario, op.target);
        if (permId === undefined) return null;
        return {
            label: `exile-on-leave permanent ${permId} (exileOnLeave undefined→true)`,
            check: (post) => {
                const perm = post.players
                    .flatMap((p) => p.battlefield)
                    .find((c) => c.id === permId);
                if (!perm) {
                    return { ok: false, detail: "target permanent gone" };
                }
                return {
                    ok: perm.exileOnLeave === true,
                    detail: `exileOnLeave ${perm.exileOnLeave}, expected true`,
                };
            },
        };
    },
    // `lockDamage` (CR 615.12 / 614.9, issue #2231) — the turn-scoped
    // anti-prevention / anti-redirection lock on an announced permanent slot is
    // observable as the `damageLockThisTurn` flag flipping undefined→true on
    // the seeded filler creature (the generator seeds CREATURES, which is what
    // `setDamageLockThisTurn` requires). `$each` / spell-site `$source` targets are skipped
    // upstream in `analyseOp` (returns null defensively here).
    lockDamage(rawOp, scenario) {
        const op = rawOp as Extract<EffectOp, { op: "lockDamage" }>;
        const permId = subjectPermanentId(scenario, op.target);
        if (permId === undefined) return null;
        return {
            label: `damage-lock permanent ${permId} (damageLockThisTurn undefined→true)`,
            check: (post) => {
                const perm = post.players
                    .flatMap((p) => p.battlefield)
                    .find((c) => c.id === permId);
                if (!perm) {
                    return { ok: false, detail: "target permanent gone" };
                }
                return {
                    ok: perm.damageLockThisTurn === true,
                    detail: `damageLockThisTurn ${perm.damageLockThisTurn}, expected true`,
                };
            },
        };
    },
    // `suppressDamagePrevention` (CR 615.12, issue #3303) — the GAME-scoped
    // turn-long anti-prevention lock is observable as
    // `state.damageUnpreventableThisTurn` flipping undefined→true in the same
    // resolution. No seeded slot to read: the Op names no object.
    suppressDamagePrevention() {
        return {
            label: "game damage lock (damageUnpreventableThisTurn undefined→true)",
            check: (post) => ({
                ok: post.damageUnpreventableThisTurn === true,
                detail: `damageUnpreventableThisTurn ${post.damageUnpreventableThisTurn}, expected true`,
            }),
        };
    },
    // `markAssignsNoCombatDamage` (CR 510.1c, issue #1283) — a source-side
    // combat-damage lock on an announced permanent slot is observable as a
    // combat-only SOURCE-scoped shield covering the permanent's id
    // (`state.sourcePreventionShields`, issue #1955). An ability's own
    // source is seeded too (issue #3831); a `$each` / spell-site `$source`
    // subject is skipped upstream in `analyseOp` (`subjectPermanentId` returns
    // undefined defensively here).
    markAssignsNoCombatDamage(rawOp, scenario) {
        const op = rawOp as Extract<
            EffectOp,
            { op: "markAssignsNoCombatDamage" }
        >;
        const permId = subjectPermanentId(scenario, op.target);
        if (permId === undefined) return null;
        return {
            label: `combat-damage lock permanent ${permId} (source-scoped combat shield covers id)`,
            check: (post) => {
                const perm = post.players
                    .flatMap((p) => p.battlefield)
                    .find((c) => c.id === permId);
                if (!perm) {
                    return { ok: false, detail: "target permanent gone" };
                }
                const marked = (post.sourcePreventionShields ?? []).some((s) =>
                    s.sourceIds?.includes(permId)
                );
                return {
                    ok: marked,
                    detail: `sourcePreventionShields ${marked ? "covers" : "misses"} ${permId}`,
                };
            },
        };
    },
    // `createToken` (CR 111 / 701.7, issue #847) — a deterministic
    // same-resolution outcome: `count` token permanents matching the spec's
    // types + P/T appear on the controller's battlefield (the canned scenario
    // seeds no tokens). Asserted directly rather than skipped.
    createToken(rawOp, scenario, pre) {
        const op = rawOp as Extract<EffectOp, { op: "createToken" }>;
        const count =
            op.count === undefined ? 1 : predictAmount(op.count, scenario);
        if (count === null) return null;
        // CR 208.2 (issue #2384) — `power`/`toughness` may be a full
        // `EffectValue` (an X/X token sized off a ref at resolution). The
        // canned scenario can only assert a FIXED size, so a dynamic one is
        // declined here, unlike `count` above, which the predictor sizes; the Op's own
        // interpreter test covers the resolved-size path.
        const tokenPower = op.token.power;
        const tokenToughness = op.token.toughness;
        if (tokenPower !== undefined && typeof tokenPower !== "number") {
            return null;
        }
        if (
            tokenToughness !== undefined &&
            typeof tokenToughness !== "number"
        ) {
            return null;
        }
        const pid = assertionPlayerId(op.controller);
        const hostId =
            op.attachTo === undefined
                ? undefined
                : subjectPermanentId(scenario, op.attachTo);
        if (op.attachTo !== undefined && hostId === undefined) return null;
        const isToken = tokenMatcher(op.token);
        const matches = (c: CardInstanceState) =>
            isToken(c) && c.attachedTo === hostId;
        const before = findPlayer(pre, pid).battlefield.filter(matches).length;
        const expected = before + count;
        return {
            label: `createToken ${count}× ${op.token.types.join("/")} ${tokenPower ?? "-"}/${tokenToughness ?? "-"} for player ${pid} (${before}→${expected})`,
            check: (post) => {
                const now = findPlayer(post, pid).battlefield.filter(
                    matches
                ).length;
                return {
                    ok: now === expected,
                    detail: `matching tokens ${now}, expected ${expected}`,
                };
            },
        };
    },
    // `emblem` (CR 114, issue #1221) — a deterministic same-resolution outcome:
    // one command-zone emblem with the named key appears in `GameState.emblems`,
    // owned by the resolved controller (the canned scenario seeds no emblems).
    emblem(rawOp, _scenario, pre) {
        const op = rawOp as Extract<EffectOp, { op: "emblem" }>;
        const ctrl = op.controller ?? "controller";
        if (ctrl !== "controller" && ctrl !== "opponent") return null;
        const pid = assertionPlayerId(ctrl);
        const matches = (e: { emblemId: string; ownerId: string }) =>
            e.emblemId === op.emblem && e.ownerId === pid;
        const before = (pre.emblems ?? []).filter(matches).length;
        const expected = before + 1;
        return {
            label: `emblem "${op.emblem}" for player ${pid} (${before}→${expected})`,
            check: (post) => {
                const now = (post.emblems ?? []).filter(matches).length;
                return {
                    ok: now === expected,
                    detail: `matching emblems ${now}, expected ${expected}`,
                };
            },
        };
    },
    airbend(rawOp, scenario) {
        const op = rawOp as Extract<EffectOp, { op: "airbend" }>;
        if (!("target" in op.target)) return null; // $each — skipped upstream
        const permId = scenario.targetPermanentIds[op.target.target];
        return {
            label: `airbend exiles target permanent ${permId} with a {2} cast permission for its owner`,
            check: (post) => {
                const exiled = post.players
                    .flatMap((p) => p.exile)
                    .find((c) => c.id === permId);
                return {
                    ok:
                        exiled !== undefined &&
                        exiled.castableFromExileBy === exiled.ownerId &&
                        exiled.castFromExileAlternativeCost?.X === 2,
                    detail: `inExile=${exiled !== undefined} castableBy=${exiled?.castableFromExileBy} cost=${JSON.stringify(exiled?.castFromExileAlternativeCost)}`,
                };
            },
        };
    },
    // CR 701.6a — a countered spell leaves the stack for its owner's
    // graveyard, or the zone the Op names instead: the hand (Remand), the top
    // of the library (Memory Lapse) or exile. The engine keeps the instance
    // id across the move.
    counter(rawOp, scenario, pre) {
        const op = rawOp as CounterOp;
        if (!("target" in op.target)) return null; // `$event` ref — skipped upstream
        const id = scenario.targetSpellIds?.[op.target.target];
        const ownerId = pre.stack.find((item) => item.id === id)?.ownerId;
        if (id === undefined || ownerId === undefined) return null;
        const to = op.destination ?? "graveyard";
        const zone = to === "library-top" ? "library" : to;
        return {
            label: `counter moves target spell ${id} from the stack to its owner's ${to}`,
            check: (post) => {
                const onStack = post.stack.some((item) => item.id === id);
                const cards: readonly CardInstanceState[] = findPlayer(
                    post,
                    ownerId
                )[zone];
                const index = cards.findIndex((card) => card.id === id);
                return {
                    ok:
                        !onStack &&
                        index >= 0 &&
                        (to !== "library-top" || index === 0),
                    detail: `onStack=${onStack} in ${ownerId}'s ${zone} at ${index}`,
                };
            },
        };
    },
    // Zone change: exile moves the target to its owner's exile zone (CR 701.13).
    exile(rawOp, scenario) {
        const op = rawOp as Extract<EffectOp, { op: "exile" }>;
        if (!("target" in op.target)) return null; // $each — skipped upstream
        const permId = scenario.targetPermanentIds[op.target.target];
        return {
            label: `exile moves target permanent ${permId} to exile`,
            check: (post) => {
                const onBf = post.players
                    .flatMap((p) => p.battlefield)
                    .some((c) => c.id === permId);
                const inExile = post.players
                    .flatMap((p) => p.exile)
                    .some((c) => c.id === permId);
                return {
                    ok: !onBf && inExile,
                    detail: `onBattlefield=${onBf} inExile=${inExile}`,
                };
            },
        };
    },
};

/** CR 400.7 — an announced slot's object leaves the zone it was seeded in for
 *  the destination the Op names: its owner's hand, library (the top for
 *  `library-top`), exile or graveyard, or the battlefield under the control
 *  the effect states (CR 110.2a), else its owner's, the executor's default —
 *  tapped when it says so (CR 110.5b). The executor keeps the instance id
 *  across the move. A destination the executor refuses throws under test;
 *  outside one it leaves the object where it was, and this assertion is red
 *  on that too. Null for any other form. */
function slotMoveAssertion(
    op: MoveZoneOp,
    scenario: Scenario
): Assertion | null {
    if (!("target" in op) || typeof op.target !== "object") return null;
    if (!("target" in op.target) || typeof op.target.target !== "number")
        return null;
    const slot = op.target.target;
    const fromGraveyard = scenario.targetGraveyardCardIds?.[slot];
    const id = fromGraveyard ?? scenario.targetPermanentIds[slot];
    if (id === undefined) return null;
    const from = fromGraveyard === undefined ? "battlefield" : "graveyard";
    const fields = op as { controller?: string; tapped?: boolean };
    const controllerId =
        fields.controller === "controller" ? CASTER_ID : OPPONENT_ID;
    const to = op.to;
    const destination =
        to === "library-top" ? "library" : (to as EffectMoveZone);
    return {
        label: `moveZone moves target ${id} from the ${from} to ${to}`,
        check: (post) => {
            const stillThere = post.players.some((p) =>
                p[from].some((c) => c.id === id)
            );
            const holder = findPlayer(
                post,
                destination === "battlefield" ? controllerId : OPPONENT_ID
            );
            const zone: readonly CardInstanceState[] = holder[destination];
            const index = zone.findIndex((c) => c.id === id);
            const arrived =
                index >= 0 &&
                (to !== "library-top" || index === 0) &&
                (to !== "battlefield" ||
                    fields.tapped !== true ||
                    zone[index]!.isTapped === true);
            return {
                ok: arrived && (!stillThere || from === destination),
                detail: `in ${from}=${stillThere} in ${holder.id}'s ${destination} at ${index}${fields.tapped === true ? ` tapped=${zone[index]?.isTapped}` : ""}`,
            };
        },
    };
}

/** The library index a battlefield `$source` lands at, in a library of
 *  `size` cards counting it (CR 401.2 — the pile keeps its order, so the slot
 *  is observable): the top when no slot is named, the
 *  bottom for "bottom", else the 1-based slot, clamped to the bottom as the
 *  primitive clamps it. */
function sourceLibraryIndex(op: MoveZoneOp, size: number): number {
    const position = (op as { position?: unknown }).position;
    if (op.to === "library-top" || position === undefined) return 0;
    if (position === "bottom") return size - 1;
    return Math.min(Math.max(1, position as number), size) - 1;
}

/** CR 400.7 — the ability's own source leaves the zone it was seeded in (the
 *  battlefield, or its owner's graveyard or hand) for the destination the Op names:
 *  its owner's hand, its owner's library at the slot named (the top for
 *  `library-top`), or the battlefield under the control of the player who
 *  puts it there, its owner and the ability's controller (CR 110.2a) —
 *  tapped when it says so (CR 110.5b). The
 *  executor keeps the instance id across the move. Null for any other form. */
function sourceMoveAssertion(
    op: MoveZoneOp,
    scenario: Scenario
): Assertion | null {
    if (!("target" in op) || typeof op.target !== "object") return null;
    if (!("ref" in op.target) || !isSourceRef(op.target)) return null;
    const id = scenario.sourcePermanentId;
    if (id === undefined) return null;
    const from = scenario.sourceSpec?.resolvesFrom ?? "battlefield";
    const to = op.to;
    const destination =
        to === "library-top" ? "library" : (to as EffectMoveZone);
    const tapped = (op as { tapped?: boolean }).tapped === true;
    return {
        label: `moveZone moves its source ${id} from the ${from} to ${to}`,
        check: (post) => {
            const stillThere = post.players.some((p) =>
                p[from].some((c) => c.id === id)
            );
            const zone: readonly CardInstanceState[] = findPlayer(
                post,
                CASTER_ID
            )[destination];
            const index = zone.findIndex((c) => c.id === id);
            const expected =
                destination === "library"
                    ? sourceLibraryIndex(op, zone.length)
                    : index;
            const arrived =
                index >= 0 &&
                index === expected &&
                (!tapped || zone[index]!.isTapped === true);
            return {
                ok: arrived && !stillThere,
                detail: `in ${from}=${stillThere} in ${CASTER_ID}'s ${destination} at ${index}${destination === "library" ? ` (expected ${expected})` : ""}${tapped ? ` tapped=${zone[index]?.isTapped}` : ""}`,
            };
        },
    };
}

/** Op kinds the generator has an assertor for. With `SKIPPED_OP_KINDS` it
 *  partitions `EFFECT_OP_REGISTRY` — the coverage guard test keeps the two
 *  disjoint and their union equal to the registry. */
export const ASSERTED_OP_KINDS: readonly string[] = Object.keys(OP_ASSERTORS);

/** Op kinds with a `SCENARIO_SKIPS` row — never scenario-ized (issue #4450). */
export const SKIPPED_OP_KINDS: readonly string[] = Object.keys(SCENARIO_SKIPS);

/** Every registered Op with neither an assertor nor a skip row — empty when the
 *  generator accounts for the whole vocabulary. Exposed for the coverage guard
 *  test. */
export function opCoverageGaps(): string[] {
    const gaps: string[] = [];
    const rowList = EFFECT_OP_REGISTRY;
    for (let i = 0; i < rowList.length; i++) {
        const row = rowList[i];
        if (!(row.op in OP_ASSERTORS) && !(row.op in SCENARIO_SKIPS)) {
            gaps.push(
                `Op "${row.op}" has neither an assertor in OP_ASSERTORS nor a SCENARIO_SKIPS row in scenarioGenerator.ts`
            );
        }
    }
    return gaps;
}

// --- Public entry point -----------------------------------------------------

/** Builds a full plan (scenario + assertions) for one Effect Script, or a skip
 *  with a reason. `effects` may be a spell or an ability script (the caller
 *  supplies the site-appropriate stack item); `host` says which, because only
 *  an ability has a source permanent for `$source` to name (issue #3831) —
 *  and, at an ability site, WHAT that source is and WHERE it is at resolution
 *  (issue #3879). It defaults to `SPELL_HOST` — fail-closed: a caller that
 *  does not say an ability is hosting the script gets no `$source` seeded, and
 *  a skip. A script with no assertable Op (every Op skipped by its assertor —
 *  e.g. all amounts are refs) is reported as a skip so it never counts as
 *  passing. */
export function planSmokeTest(
    effects: readonly EffectOp[],
    host: SmokeHost = SPELL_HOST,
    /** The zone the host's announced requirement names
     *  (`announcedSlotZone`). Omitted, an announced-slot `moveZone` stays a
     *  skip: nothing says where its object is. */
    slotZone?: AnnouncedSlotZone,
    /** The card types the host's announced requirement names
     *  (`announcedTargetTypes`). Omitted, a "destroyed this way" sweep over
     *  the announced targets stays a skip: nothing says which survivor the
     *  gate must spare. */
    announcedTypes?: readonly string[],
    /** The host's requirement when it names a spell on the stack
     *  (`announcedSpellRequirement`). Omitted, a `counter` stays a skip:
     *  nothing says what spell it may target. */
    announcedSpell?: TargetRequirement,
    /** Whose permanent the host's requirement admits
     *  (`announcedSlotController`). Omitted, an `attach` stays a skip:
     *  nothing says which battlefield its creature sits on. */
    announcedController?: TargetRequirement["controller"]
): Plan {
    return planWith(
        effects,
        host,
        undefined,
        slotZone,
        announcedTypes,
        announcedSpell,
        announcedController
    );
}

type SacrificeOp = Extract<EffectOp, { op: "sacrifice" }>;

/** The script's top-level "sacrifice this permanent" Op, when it is the
 *  script's ONLY reference to `$source`; null otherwise. Once the source is in
 *  the graveyard a later read of it (a counter count, a subject) would see last
 *  known information the canned prediction does not model (CR 608.2h), so the
 *  generator models the sacrifice only where nothing else reads the source. */
function soleSourceSacrifice(effects: readonly EffectOp[]): SacrificeOp | null {
    const found = effects.filter(
        (op): op is SacrificeOp =>
            op.op === "sacrifice" &&
            op.permanents === undefined &&
            op.target !== undefined &&
            isSourceRef(op.target)
    );
    if (found.length !== 1) return null;
    const mentions = JSON.stringify(effects).split('"$source"').length - 1;
    return mentions === 1 ? found[0]! : null;
}

/**
 * "Sacrifice this permanent. If you do, <body>" (CR 608.2c — the instructions
 * in order, the second reading the first's result): a top-level `if` whose
 * predicate asks whether the source sacrifice bound anything at all
 * (`boundMatchesFilter` with an empty filter, CR 608.2h's snapshot) is
 * replaced by its `then` body. In the canned scenario the source is a
 * permanent its controller controls, so the sacrifice always happens
 * (CR 701.21a) and the predicate always holds; the sweep still runs the
 * ORIGINAL script, so the interpreter's own `if` takes the branch the body's
 * assertions describe. Any other `if` (a filter, an `else`, another binding)
 * is left for the ordinary analysis to skip.
 */
function flattenSacrificeGates(
    effects: readonly EffectOp[],
    sacrifice: SacrificeOp | SourceMoveOp
): readonly EffectOp[] {
    const bind = sacrifice.bind;
    if (bind === undefined) return effects;
    const after = effects.indexOf(sacrifice);
    return effects.flatMap((op, index) => {
        if (index <= after || op.op !== "if" || op.else !== undefined)
            return [op];
        const p = op.predicate;
        if (
            !holdsOnlyKeys(p, ["boundMatchesFilter", "filter"]) ||
            !("boundMatchesFilter" in p) ||
            !holdsOnlyKeys(p.boundMatchesFilter, ["ref"]) ||
            p.boundMatchesFilter.ref !== bind ||
            Object.keys(p.filter).length !== 0
        )
            return [op];
        return op.then;
    });
}

type SourceMoveOp = MoveZoneOp & { readonly bind: string };

/** The `moveZone` of `$source` that binds what it moved, among `effects`
 *  (one level), when there is exactly one: "you may exile it. If you do,
 *  <body>" (CR 608.2c). Null otherwise. */
function soleBoundSourceMove(
    effects: readonly EffectOp[]
): SourceMoveOp | null {
    const found = effects.filter(
        (op): op is SourceMoveOp =>
            op.op === "moveZone" &&
            "target" in op &&
            typeof op.target === "object" &&
            (("ref" in op.target && isSourceRef(op.target)) ||
                // CR 608.2c — "return up to one target … If a permanent was
                // returned this way": an announced slot's move, which the
                // canned run seeds and models (`isModelledSlotMove`).
                ("target" in op.target &&
                    typeof op.target.target === "number")) &&
            op.bind !== undefined
    );
    return found.length === 1 ? found[0]! : null;
}

/** The `$source` move with its binding dropped, once a gate over it is
 *  replaced by its body: the analysed copy then names no binding, and
 *  `analyseSourceMove` models the move. Any OTHER read of the binding stays in
 *  the analysed script and raises its own skip (a ref no seed answers), so the
 *  plan never runs on a binding it dropped. */
function dropGatedMoveBinding(
    ops: readonly EffectOp[],
    move: SourceMoveOp
): readonly EffectOp[] {
    const { bind: _bind, ...unbound } = move;
    return ops.map((op) => (op === move ? (unbound as EffectOp) : op));
}

/**
 * "You may sacrifice this permanent. If you do, <body>" — the gate of
 * {@link flattenSacrificeGates}, found in whichever `if` branch holds the
 * source sacrifice rather than only at the top level. "When this creature
 * dies, you may exile it. If you do, <body>" is the same gate over a
 * `moveZone` of `$source` (`soleBoundSourceMove`): the canned run seeds the
 * card where the move finds it, so the move happens and the gate holds; the
 * move's binding is then dropped from the analysed copy
 * (`dropGatedMoveBinding`), so `analyseSourceMove` models it. The branch planner
 * reads every reachable `if`, and a gate over the sacrifice's binding is not
 * a predicate it can decide, so the script would fall back to a skip; with
 * the gate replaced by its body, the enclosing branch (a costless "you may")
 * is planned as usual and the sweep still runs the ORIGINAL script. Only when
 * that sacrifice is the script's one reference to `$source`, as at the top
 * level.
 */
function flattenNestedSacrificeGates(
    effects: readonly EffectOp[]
): readonly EffectOp[] {
    if (JSON.stringify(effects).split('"$source"').length - 1 !== 1)
        return effects;
    const walk = (ops: readonly EffectOp[]): readonly EffectOp[] => {
        const sacrifice = soleSourceSacrifice(ops);
        const moved = sacrifice === null ? soleBoundSourceMove(ops) : null;
        const consumed = sacrifice ?? moved;
        let here =
            consumed === null ? ops : flattenSacrificeGates(ops, consumed);
        if (moved !== null && here !== ops)
            here = dropGatedMoveBinding(here, moved);
        let changed = here !== ops;
        const out = here.map((op) => {
            if (op.op !== "if") return op;
            const then = walk(op.then);
            const otherwise = op.else === undefined ? undefined : walk(op.else);
            if (then === op.then && otherwise === op.else) return op;
            changed = true;
            return {
                ...op,
                then: [...then],
                ...(otherwise === undefined ? {} : { else: [...otherwise] }),
            };
        });
        return changed ? out : ops;
    };
    return walk(effects);
}

/**
 * "If this land isn't a creature, <body>" (CR 608.2c — the instruction reads
 * the permanent as it is when the ability resolves): a top-level `if` whose
 * predicate asks whether `$source` lacks a card type (`objectMatchesFilter`
 * over `$source` with only `excludeType`) and which has no `else`. The canned
 * scenario seeds the source with the host's own type line
 * (`SmokeSourceSpec.types`), so the predicate is decided by what the card is
 * printed as: when that line lacks every excluded type the gate always holds
 * and is replaced by its `then` body. The sweep still runs the ORIGINAL
 * script, so the interpreter's own `if` takes the branch the body's
 * assertions describe. Any other `if` is left for the ordinary analysis to
 * skip.
 *
 * "Unless it came under your control this turn" is the same shape over
 * `controlledSinceTurnStart: true` (with or without `lastKnown`, which reads
 * the live source while it stays on the battlefield): the canned source
 * carries no `enteredOnTurn` stamp and the state no control-change ledger, so
 * its controller has held it since the turn began and the gate always holds.
 */
function flattenSourceKindGates(
    effects: readonly EffectOp[],
    host: SmokeHost
): readonly EffectOp[] {
    if (host.site !== "ability" || !host.source.onBattlefieldAtResolution)
        return effects;
    const types: readonly string[] = host.source.types;
    return effects.flatMap((op) => {
        if (op.op !== "if" || op.else !== undefined) return [op];
        const p = op.predicate;
        if (
            !("objectMatchesFilter" in p) ||
            !isSourceRef(p.objectMatchesFilter)
        )
            return [op];
        if (
            holdsOnlyKeys(p, ["objectMatchesFilter", "filter", "lastKnown"]) &&
            holdsOnlyKeys(p.filter, ["controlledSinceTurnStart"]) &&
            p.filter.controlledSinceTurnStart === true
        )
            return op.then;
        if (
            !holdsOnlyKeys(p, ["objectMatchesFilter", "filter"]) ||
            !holdsOnlyKeys(p.filter, ["excludeType"]) ||
            p.filter.excludeType === undefined
        )
            return [op];
        const excluded = [p.filter.excludeType].flat();
        return excluded.some((t) => types.includes(t)) ? [op] : op.then;
    });
}

/**
 * "Exile cards from the top of your library until you exile cards with total
 * mana value N or greater. You may cast any number of spells from among them
 * without paying their mana costs" (CR 608.2g) — the two Ops as one script:
 * the reveal binds the pile, the cast offers it.
 *
 * The library is seeded with three creatures of mana value N/2 (rounded up),
 * so exactly the top two are exiled. The run stops at the cast's first pick:
 * the assertions read that the third card stayed, and that of the three
 * seeded cards the pick offers exactly the two exiled. Null for any other
 * script.
 */
function planExileAndCast(effects: readonly EffectOp[]): Plan | null {
    const [reveal, cast] = effects;
    if (effects.length !== 2) return null;
    if (
        reveal?.op !== "revealUntilMatch" ||
        cast?.op !== "castDuringResolution"
    )
        return null;
    const total = reveal.matchTotalManaValue;
    if (
        !holdsOnlyKeys(reveal, [
            "player",
            "filter",
            "matchTotalManaValue",
            "match",
            "rest",
            "bind",
        ]) ||
        typeof total !== "number" ||
        total < 2 ||
        reveal.player !== "controller" ||
        Object.keys(reveal.filter).length !== 0 ||
        reveal.match !== "exile" ||
        reveal.rest !== "exile"
    )
        return null;
    if (
        !holdsOnlyKeys(cast, [
            "player",
            "card",
            "source",
            "free",
            "anyNumber",
        ]) ||
        cast.player !== "controller" ||
        cast.source !== "exile" ||
        cast.free !== true ||
        cast.anyNumber !== true ||
        cast.card === undefined ||
        !("ref" in cast.card) ||
        cast.card.ref !== reveal.bind
    )
        return null;
    const built = buildScenario(emptyRequirements(SPELL_HOST));
    if ("skip" in built) return skipPlan(built.skip);
    const card = sweepCardId({
        types: ["Creature"],
        subtypes: [FILLER_SUBTYPE],
        manaValue: Math.ceil(total / 2),
    });
    const ids = [0, 1, 2].map((i) => `gen-exile-cast-${i}`);
    findPlayer(built.state, CASTER_ID).library = ids.map((id) =>
        makeInstance(card, {
            id,
            controllerId: CASTER_ID,
            ownerId: CASTER_ID,
            zone: "library",
        })
    );
    const exiled = ids.slice(0, 2);
    return {
        kind: "run",
        scenario: built,
        assertions: [
            {
                label: `revealUntilMatch exiles the top 2 of 3 cards (total mana value ${total})`,
                check: (post) => {
                    const player = findPlayer(post, CASTER_ID);
                    const out = player.exile.map((c) => c.id).sort();
                    const left = player.library.map((c) => c.id);
                    return {
                        ok:
                            sameMembers(out, exiled) &&
                            sameMembers(left, ids.slice(2)),
                        detail: `exile [${out.join(", ")}], library [${left.join(", ")}]`,
                    };
                },
            },
            {
                label: "castDuringResolution offers the exiled cards",
                check: (post) => {
                    const offered = (post.pendingChoices?.[0]?.options ?? [])
                        .map((o) => o.id)
                        .filter((id) => ids.includes(id));
                    return {
                        ok: sameMembers(offered, exiled),
                        detail: `offered [${offered.join(", ")}]`,
                    };
                },
            },
        ],
    };
}

/** The creature `planAuraReturn` seeds for the returning Aura to enchant. */
const AURA_RETURN_HOST_ID = "gen-aura-return-host";

/** The bindings and ids `planAuraReturn` reads off a script it recognises. */
interface AuraReturnShape {
    readonly choice: ChoiceOp;
    readonly chooserRef: string;
    readonly entersAs: {
        readonly types: readonly string[];
        readonly subtypes: readonly string[];
    };
    readonly grantedTriggeredId: string;
    /** The binding names the grant freezes the chooser under. */
    readonly captured: readonly string[];
}

/** The `moveZone` fields both returns share: the Aura's own card, out of the
 *  graveyard, onto the battlefield under its controller's control. */
function isOwnReturn(op: EffectOp | undefined, extra: string[]): boolean {
    return (
        op?.op === "moveZone" &&
        holdsOnlyKeys(
            op,
            ["target", "from", "to", "controller"].concat(extra)
        ) &&
        "target" in op &&
        isExactRef(op.target, "$source") &&
        "from" in op &&
        op.from === "graveyard" &&
        op.to === "battlefield" &&
        op.controller === "controller"
    );
}

/** Reads a script as the one `planAuraReturn` plans; null for any other. */
function auraReturnShape(effects: readonly EffectOp[]): AuraReturnShape | null {
    const [choice, gate] = effects;
    if (effects.length !== 2 || choice?.op !== "choice" || gate?.op !== "if")
        return null;
    const chooserRef = eventPlayerRefOf(choice.player);
    const count = choice.count as Partial<EffectChoiceCountRange>;
    if (
        choice.kind !== "choose-permanents" ||
        choice.zone !== "battlefield" ||
        choice.allControllers !== true ||
        chooserRef === undefined ||
        !isExactRef(choice.player, chooserRef) ||
        choice.filter === undefined ||
        !holdsOnlyKeys(choice.filter, ["type"]) ||
        choice.filter.type !== "Creature" ||
        count.min !== 0 ||
        count.max !== 1 ||
        !holdsOnlyKeys(choice, [
            "kind",
            "player",
            "zone",
            "allControllers",
            "filter",
            "count",
            "prompt",
            "bind",
        ])
    )
        return null;
    if (
        !("picksNonEmpty" in gate.predicate) ||
        gate.predicate.picksNonEmpty.ref !== choice.bind
    )
        return null;
    const [loop] = gate.then;
    if (
        gate.then.length !== 1 ||
        loop?.op !== "forEach" ||
        !holdsOnlyKeys(loop, ["select", "effects"]) ||
        loop.select.set !== "bound" ||
        loop.select.ref !== choice.bind ||
        loop.effects.length !== 1
    )
        return null;
    const attach = loop.effects[0]!;
    if (
        !isOwnReturn(attach, ["attachTo"]) ||
        !("attachTo" in attach) ||
        !isEachRef(attach.attachTo)
    )
        return null;
    const [entry, grant] = gate.else ?? [];
    if (
        gate.else?.length !== 2 ||
        !isOwnReturn(entry, ["entersAs", "bind"]) ||
        entry?.op !== "moveZone" ||
        !("entersAs" in entry) ||
        entry.entersAs === undefined ||
        entry.bind === undefined ||
        entry.entersAs.subtypes?.length !== 0
    )
        return null;
    if (
        grant?.op !== "grantAbility" ||
        !holdsOnlyKeys(grant, ["target", "grantedTriggeredId", "capture"]) ||
        !isExactRef(grant.target, entry.bind) ||
        grant.grantedTriggeredId === undefined ||
        grant.capture === undefined ||
        !Object.values(grant.capture).every((from) =>
            isExactRef(from, chooserRef)
        )
    )
        return null;
    return {
        choice,
        chooserRef,
        entersAs: { types: entry.entersAs.types, subtypes: [] },
        grantedTriggeredId: grant.grantedTriggeredId,
        captured: Object.keys(grant.capture),
    };
}

/** Whether `selector` is exactly `{ ref }`. */
function isExactRef(selector: unknown, ref: string): boolean {
    return (
        typeof selector === "object" &&
        selector !== null &&
        holdsOnlyKeys(selector, ["ref"]) &&
        (selector as { ref?: unknown }).ref === ref
    );
}

/**
 * "When enchanted creature dies, that creature's controller chooses a creature
 * … If the player does, return this card to the battlefield under your control
 * attached to that creature. If they don't, return this card to the
 * battlefield under your control as a non-Aura enchantment. It … gains '…that
 * player…'": one choice and the two returns it decides, planned once per
 * answer (CR 608.2d).
 *
 * The Aura is seeded in its owner's graveyard, where it was put once the
 * creature it enchanted was gone (CR 704.5m), and the Aura's controller has the
 * one creature on the board. The dead creature's controller answers, so a pick
 * of it stands only where the engine asks that player and offers a creature
 * they do not control; otherwise the choice stays pending, or its submit is
 * refused. Null for any other script, and for a host whose source is anywhere
 * but the graveyard.
 */
function planAuraReturn(
    effects: readonly EffectOp[],
    host: SmokeHost
): Plan[] | null {
    if (host.site !== "ability" || host.source.resolvesFrom !== "graveyard")
        return null;
    const shape = auraReturnShape(effects);
    if (shape === null) return null;
    const firing = eventPlayerFor(emptyRequirements(host), shape.chooserRef);
    if (firing === undefined) return null;
    return [true, false].map((chosen) =>
        auraReturnRun(shape, host.source, firing.event, chosen)
    );
}

/** Registers the returning Aura: the host card's type line and "enchant
 *  creature", the kind of object the script's choice offers. An Aura that
 *  cannot enchant the object it would enter attached to stays where it is
 *  (CR 303.4i), so the generic source card, which prints no enchant ability,
 *  would never return. */
function returningAuraCardId(source: SmokeSourceSpec): string {
    const id = `gen-returning-aura-${source.types.join("-")}|${(source.subtypes ?? []).join("-")}`;
    registerTokenDefinition({
        id,
        name: id,
        rarity: "common",
        manaCost: { C: 1 },
        types: [...source.types],
        subtypes: [...(source.subtypes ?? [])],
        targetRequirement: { type: "Creature", count: 1 },
    });
    return id;
}

/** One answer of `planAuraReturn`: the seeded board and what it must become. */
function auraReturnRun(
    shape: AuraReturnShape,
    source: SmokeSourceSpec,
    triggerEvent: GameEvent,
    chosen: boolean
): Plan {
    const built = buildScenario(emptyRequirements(SPELL_HOST));
    if ("skip" in built) return skipPlan(built.skip);
    const candidateIds = [AURA_RETURN_HOST_ID];
    findPlayer(built.state, CASTER_ID).battlefield.push(
        makeInstance(FILLER_CARD_ID, {
            id: AURA_RETURN_HOST_ID,
            controllerId: CASTER_ID,
            ownerId: CASTER_ID,
            zone: "battlefield",
            isSummoningSick: false,
        })
    );
    findPlayer(built.state, CASTER_ID).graveyard.push(
        makeInstance(returningAuraCardId(source), {
            id: SOURCE_PERMANENT_ID,
            controllerId: CASTER_ID,
            ownerId: CASTER_ID,
            zone: "graveyard",
        })
    );
    const picks = chosen ? candidateIds : [];
    return {
        kind: "run",
        branch: `[0:${chosen}]`,
        scenario: {
            ...built,
            triggerEvent,
            sourcePermanentId: SOURCE_PERMANENT_ID,
            sourceSpec: source,
            choiceAnswers: {
                [shape.choice.bind]: {
                    playerId: EVENT_PLAYER_ID,
                    askedOf: EVENT_PLAYER_ID,
                    candidateIds,
                    picks,
                },
            },
        },
        assertions: chosen
            ? [attachedReturnAssertion(AURA_RETURN_HOST_ID)]
            : [unattachedReturnAssertion(shape), frozenGrantAssertion(shape)],
    };
}

/** The Aura's permanent on its controller's battlefield, once returned. */
function returnedAura(post: GameState): CardInstanceState | undefined {
    return findPlayer(post, CASTER_ID).battlefield.find(
        (card) => card.id === SOURCE_PERMANENT_ID
    );
}

function attachedReturnAssertion(hostId: string): Assertion {
    return {
        label: `moveZone returns ${SOURCE_PERMANENT_ID} attached to ${hostId}`,
        check: (post) => {
            const back = returnedAura(post);
            return {
                ok: back?.attachedTo === hostId,
                detail: `returned=${back !== undefined} attachedTo ${back?.attachedTo}`,
            };
        },
    };
}

function unattachedReturnAssertion(shape: AuraReturnShape): Assertion {
    const { types, subtypes } = shape.entersAs;
    return {
        label: `moveZone returns ${SOURCE_PERMANENT_ID} unattached as ${types.join("/")} with no subtype`,
        check: (post) => {
            const back = returnedAura(post);
            return {
                ok:
                    back !== undefined &&
                    back.attachedTo === undefined &&
                    sameMembers(back.types, types) &&
                    sameMembers(back.subtypes, subtypes),
                detail: `returned=${back !== undefined} attachedTo ${back?.attachedTo}, types [${back?.types.join(", ")}], subtypes [${back?.subtypes.join(", ")}]`,
            };
        },
    };
}

/** CR 611.2c — the grant names the player who declined, fixed as it began. */
function frozenGrantAssertion(shape: AuraReturnShape): Assertion {
    const { grantedTriggeredId, captured } = shape;
    return {
        label: `grant triggered ability "${grantedTriggeredId}" to ${SOURCE_PERMANENT_ID}, frozen on ${EVENT_PLAYER_ID}`,
        check: (post) => {
            const grant = returnedAura(post)?.grantedTriggeredAbilities?.find(
                (g) => g.abilityId === grantedTriggeredId
            );
            return {
                ok:
                    grant !== undefined &&
                    captured.every(
                        (name) =>
                            grant.payload?.[name.replace(/^\$/, "")] ===
                            EVENT_PLAYER_ID
                    ),
                detail: `payload ${JSON.stringify(grant?.payload)}`,
            };
        },
    };
}

function planWith(
    authored: readonly EffectOp[],
    host: SmokeHost,
    kickerPayments: Readonly<Record<string, number>> | undefined,
    slotZone: AnnouncedSlotZone | undefined,
    announcedTypes?: readonly string[],
    announcedSpell?: TargetRequirement,
    announcedController?: TargetRequirement["controller"],
    /** Count operands an `if` predicate reads, whose sets this branch world
     *  seeds beside whatever the script's own Ops ask for. */
    seededCounts: readonly EffectValue[] = [],
    askedPick?: AskedPick
): Plan {
    if (authored.length === 0) {
        return skipPlan([
            { code: "no-assertable-outcome", reason: "empty effect script" },
        ]);
    }

    if (host.site === "spell") {
        const exileAndCast = planExileAndCast(authored);
        if (exileAndCast !== null) return exileAndCast;
    }

    // CR 608.2h — an `if` gated on a picked object's last-known snapshot
    // matching a filter that excludes the source ("another Desert was returned
    // this way") reads a binding only the player's own choice fills, and the
    // canned run answers that choice without knowing which object it names.
    // The predicate's own interpreter test owns the outcome.
    const sourceExcludingGate = [...authored, ...nestedOps(authored)].find(
        (op) =>
            op.op === "if" &&
            "boundMatchesFilter" in op.predicate &&
            op.predicate.filter.excludeSource === true
    );
    if (sourceExcludingGate !== undefined) {
        return skipPlan([
            {
                code: "op-own-tests",
                reason: `Op "if" gates on a picked object's snapshot excluding the source (CR 608.2h) — covered by the predicate's interpreter test`,
                op: sourceExcludingGate,
            },
        ]);
    }

    // The Ops analysed and asserted: the authored script with every
    // "if you do" gate over a source sacrifice replaced by its body.
    const sacrificed = soleSourceSacrifice(authored);
    const effects = flattenSourceKindGates(
        sacrificed === null
            ? authored
            : flattenSacrificeGates(authored, sacrificed),
        host
    );
    const req = emptyRequirements(
        host,
        slotZone,
        announcedTypes,
        announcedSpell,
        announcedController
    );
    req.sourceSacrificeAdmitted = sacrificed !== null;
    req.sourceRefCount = countSourceRefs(effects);
    req.scriptLength = effects.length;
    req.topLevelOps = new Set(effects);
    req.prePickReveals = revealsBeforePick(effects);
    req.exiledTopBindings = exiledTopBindings(effects);
    if (askedPick !== undefined) req.askedPick = askedPick;
    for (let i = 0; i < effects.length; i++) {
        const op = effects[i];
        analyseOpFully(op, req);
    }
    for (let i = 0; i < seededCounts.length; i++)
        seedOperand(seededCounts[i]!, req);
    analyseSweepCompanions(effects, req);

    if (powerCountDisturbed(req.countSets, effects))
        skipBecause(
            req,
            "runtime-amount",
            "count set filters by power beside an Op that may change what it counts — the filler's power is the seeded one"
        );
    const built = buildScenario(req);
    if ("skip" in built) {
        // ADR 0105 § 7.1 — a skipped script's NESTED Ops are analysed too.
        // `analyseOp` stops at a container (`if`, `forEach`, `mayPay`'s
        // `if`-guarded body, a delayed trigger's payload), so without this the
        // container's skip is the only one recorded — and an `op-covered`
        // container (`if` branches on a runtime predicate) would hide a
        // `card-dependent` clause in its body (`moveZone` of an unmodelled
        // object). Only a skipped script is walked: a script that RUNS is
        // asserted as it is, and walking it could only invent reasons.
        //
        // The nested walk is always a SPELL-site walk, whatever hosts the
        // script (issue #3831 review): it reads Ops that will NOT run — the
        // plan has already skipped — so the seeded source proves nothing about
        // them, and accepting a `$source` subject here would let an op-covered
        // container (`mayPay` + `if`) hide a body acting on `$source`. That is
        // the very fail-open this walk exists to close (ADR 0105 § 7.1).
        // The announced spell requirement does carry over: it says what the
        // slot holds, not what hosts the script, so a `counter` under a
        // `mayPay` + `if` (ward) is read against the spell it would target.
        const nested = emptyRequirements(
            sourcelessHost(host),
            undefined,
            undefined,
            announcedSpell
        );
        nested.sweepsRun = false;
        nested.exiledTopBindings = req.exiledTopBindings;
        nested.pickMoveBindings = req.pickMoveBindings;
        // A nested clause reading a top-level Op's announced-slot snapshot
        // (`$b.controller`) names the same recipient it would at top level.
        req.slotBindings.forEach((slot, name) =>
            nested.slotBindings.set(name, slot)
        );
        const opList = nestedOps(
            effects.filter((op) => !returnsMovedSlotLater(op, effects)),
            host
        );
        for (let i = 0; i < opList.length; i++) {
            const op = opList[i];
            analyseOpFully(op, nested);
        }
        settleChoiceDiscards(nested);
        settleChoicePermanents(nested);
        settleZonePicks(nested);
        settleRandomPicks(nested);
        settleHandCounts(nested);
        return skipPlan(built.skip.concat(nested.skips));
    }

    if (kickerPayments !== undefined && Object.keys(kickerPayments).length > 0)
        built.kickerPayments = kickerPayments;
    const assertions: Assertion[] = [];
    for (let i = 0; i < effects.length; i++) {
        const op = effects[i];
        // A reveal of a seeded zone pick (`isZonePickReveal`) asserts nothing:
        // the pick's `moveZone` assertion reads where its cards went.
        if (
            op.op === "reveal" &&
            "cards" in op &&
            built.zonePicks?.[op.cards.ref] !== undefined
        )
            continue;
        if (built.prePickReveals?.has(op) === true) continue;
        // A held mill a seeded pick claimed (`recordMilledSet`) is the one
        // table row that runs: its own assertion reads the library top.
        const milledBy = milledPickMillAssertion(op, built);
        if (milledBy !== null) {
            assertions.push(milledBy);
            continue;
        }
        // A seeded mill (`recordSeededMill`), the other table row that runs.
        const seededMill = seededMillAssertion(op, built, built.state);
        if (seededMill !== null) {
            assertions.push(seededMill);
            continue;
        }
        const copied = tokenCopyAssertion(op, built, built.state);
        if (copied !== null) {
            assertions.push(copied);
            continue;
        }
        const transformed = sourceTransformAssertion(op, built);
        if (transformed !== null) {
            assertions.push(transformed);
            continue;
        }
        const paid = variablePaymentAssertion(op, built, built.state);
        if (paid !== null) {
            assertions.push(paid);
            continue;
        }
        // A skipped Op never reaches here (`buildScenario` returned its skip);
        // the guard only narrows the key to the analysed Ops.
        const assertor: Assertor | undefined = isScenarioSkipped(op)
            ? undefined
            : OP_ASSERTORS[op.op];
        if (!assertor) {
            return skipPlan([
                {
                    code: "unanalysed",
                    reason: `Op "${op.op}" has no assertor`,
                    op,
                },
            ]);
        }
        const a = assertor(op, built, built.state);
        if (a) assertions.push(a);
    }
    if (assertions.length === 0) {
        return skipPlan([
            {
                code: "no-assertable-outcome",
                reason: "no assertable outcome — every Op's outcome depends on a runtime ref",
            },
        ]);
    }
    return { kind: "run", scenario: built, assertions };
}

/** The run a skipped script still gets: its own top-level Ops minus the ones
 *  that cannot be scenario-ized, planned and asserted as a script of their
 *  own. */
export interface PartialSmokePlan {
    readonly plan: Plan & { kind: "run" };
    /** The script the partial run resolves — the authored one, in order,
     *  without `dropped`. */
    readonly effects: EffectOp[];
    /** The top-level Ops left out; each still counts as skipped. */
    readonly dropped: readonly EffectOp[];
}

/**
 * A skipped Op no longer hides its siblings. Each top-level Op of a script is
 * analysed on its own; the ones that raise a skip are dropped, and the rest
 * are planned as one script and resolved through the real path. Top-level Ops
 * resolve in order and unconditionally (CR 608.2c), so each kept Op does what
 * it does whatever a dropped one did; the partial run proves the kept clauses
 * as the card wrote them, and the dropped ones stay counted as skipped.
 *
 * Not attempted — `null` — when a dropped Op binds anything (a later Op could
 * read what it named, and without it would read nothing), when every Op or no
 * Op is dropped, or when the kept script cannot be planned either.
 */
export function planSmokePartial(
    effects: readonly EffectOp[],
    host: SmokeHost = SPELL_HOST,
    slotZone?: AnnouncedSlotZone,
    announcedTypes?: readonly string[],
    announcedSpell?: TargetRequirement,
    announcedController?: TargetRequirement["controller"]
): PartialSmokePlan | null {
    const kept: EffectOp[] = [];
    const dropped: EffectOp[] = [];
    for (let i = 0; i < effects.length; i++) {
        const op = effects[i];
        const solo = emptyRequirements(
            host,
            slotZone,
            announcedTypes,
            announcedSpell,
            announcedController
        );
        analyseOpFully(op, solo);
        settleChoiceDiscards(solo);
        settleChoicePermanents(solo);
        settleZonePicks(solo);
        settleRandomPicks(solo);
        settleHandCounts(solo);
        settleSlotMoves(solo);
        (solo.skips.length > 0 ? dropped : kept).push(op);
    }
    if (dropped.length === 0 || kept.length === 0) return null;
    if (dropped.some((op) => JSON.stringify(op).includes('"bind'))) return null;
    const plan = planWith(
        kept,
        host,
        undefined,
        slotZone,
        announcedTypes,
        announcedSpell,
        announcedController
    );
    return plan.kind === "run" ? { plan, effects: kept, dropped } : null;
}

/** The seeded pool for a player an Op will empty (`drainManaPool`): two green
 *  floating, so a drain has a non-zero amount to take. */
function floatingMana(
    req: Requirements,
    id: string
): { manaPool: Record<string, number> } | Record<string, never> {
    return req.floatingManaPlayers.has(id) ? { manaPool: { G: 2 } } : {};
}

/** The fail-closed no-source host a nested walk reads a body against, keeping
 *  the one fact about the real host that a body's amounts read: that it pays a
 *  sacrifice cost, whose snapshot the scenario seeds. */
function sourcelessHost(host: SmokeHost): SmokeHost {
    return host.paysSacrificeCost === true
        ? { ...SPELL_HOST, paysSacrificeCost: true }
        : SPELL_HOST;
}

function emptyRequirements(
    host: SmokeHost,
    slotZone?: AnnouncedSlotZone,
    announcedTypes?: readonly string[],
    announcedSpell?: TargetRequirement,
    announcedController?: TargetRequirement["controller"]
): Requirements {
    return {
        ...(announcedTypes === undefined ? {} : { announcedTypes }),
        ...(announcedSpell === undefined ? {} : { announcedSpell }),
        ...(announcedController === undefined ? {} : { announcedController }),
        casterSlots: new Set(),
        equipmentSlots: new Set(),
        targetSlots: new Map(),
        slotReads: new Map(),
        movedSlots: new Map(),
        ...(slotZone === undefined ? {} : { slotZone }),
        drawingPlayers: new Set(),
        floatingManaPlayers: new Set(),
        topLevelOps: new Set(),
        variablePayments: new Set(),
        discardingPlayers: new Set(),
        millingPlayers: new Set(),
        redirectedPlayers: new Set(),
        countSets: [],
        skips: [],
        host,
        sourceSubject: false,
        hostSubject: false,
        sourceRefCount: 0,
        prePickReveals: new Set(),
        scriptLength: 0,
        sourceCounterReads: new Set(),
        departedCounterReads: new Set(),
        sourceCounterWrites: new Set(),
        sourceCounterRemovals: new Map(),
        mayPayAccepts: new Set(),
        sweeps: [],
        sweepsRun: true,
        sourceSacrificeAdmitted: false,
        randomPicks: new Map(),
        choiceDiscards: new Map(),
        choicePermanents: new Map(),
        zonePicks: new Map(),
        exiledGraveyards: new Set(),
        libraryGraveyards: new Set(),
        shuffledGraveyards: new Set(),
        pickSourceBindings: new Set(),
        sourceMoveBindings: new Set(),
        pickMoveBindings: new Set(),
        pickSacrificeBindings: new Set(),
        milledOps: [],
        exiledTopBindings: new Set(),
        milledPickBindings: new Set(),
        pendingMills: new Map(),
        handCounts: [],
        madeTokens: new Map(),
        slotBindings: new Map(),
        returnedSlotBindings: new Map(),
    };
}

function skipPlan(skips: SmokeSkip[]): Plan {
    return { kind: "skip", reason: skips[0]!.reason, skips };
}

/** Every Effect Script Op held INSIDE `effects`' Ops (a branch, a loop body, a
 *  payload), at any depth — the top-level Ops themselves excluded. With a `host`,
 *  a sweep that would plan there is left out with its body: its shape is proven
 *  on its own and its `$each` is what the seeded board binds. */
function nestedOps(effects: readonly EffectOp[], host?: SmokeHost): EffectOp[] {
    const found: EffectOp[] = [];
    const planned = (op: EffectOp): boolean =>
        host !== undefined && isPlannedSweep(op, host);
    const walk = (node: unknown): void => {
        if (Array.isArray(node)) {
            for (let i = 0; i < node.length; i++) {
                const child = node[i];
                walk(child);
            }
            return;
        }
        if (node === null || typeof node !== "object") return;
        if (isEffectOp(node)) {
            if (planned(node)) return;
            found.push(node);
        }
        const valueList = Object.values(node);
        for (let i = 0; i < valueList.length; i++) {
            const value = valueList[i];
            walk(value);
        }
    };
    // A top-level op was analysed by the caller's own walk, so a sweep planned
    // there beside its own skips has them on record already.
    for (let i = 0; i < effects.length; i++) {
        const op = effects[i];
        if (host !== undefined && isPlannedSweep(op, host, true)) continue;
        const valueList2 = Object.values(op);
        for (let j = 0; j < valueList2.length; j++) {
            const value = valueList2[j];
            walk(value);
        }
    }
    return found;
}

// ── `if` branch scenario-ization ─────────────────────────────────────────────
//
// A script holding an `if` is planned once per branch outcome the canned
// scenario can really produce. Each outcome flattens the script (the `if`
// replaced by the taken branch's Ops), plans THAT through the ordinary
// per-Op analysis, and keeps the scenario's seeds (a kicked stack item) that
// make the real predicate evaluate the same way; the sweep then runs the
// ORIGINAL script, so the interpreter's own `if` takes the branch and the
// flattened Ops' declared outcomes are asserted. Only predicates whose truth
// the generator can read off the scenario are handled (a comparison over
// literals / kicker payments / X / source counters / a sizable zone count,
// `targetIsAnother`, and the subtype of a permanent the script's own pick
// sacrificed); any other `if` stays the legacy `runtime-branch` skip.
//
// A zone count operand (CR 608.2h: "if you control three or more artifacts",
// read as the spell resolves) is planned in two worlds: its count set seeded
// (COUNT_SET_SIZE matching cards) and left empty. Its truth is read by
// counting the final scenario's own zone, so a branch runs only in a world
// whose seeded cards really decide it the way the plan asserts. A life total
// operand is seeded the same way, by raising that seat's life. A comparison
// of two such operands ("if an opponent controls more lands than you",
// CR 109.5) is planned in two more worlds, each seeding one side only.

type IfOp = Extract<EffectOp, { op: "if" }>;

/** The branch planner's verdict: the plans to run (at least one, a skip plan
 *  only when NO branch could be run) plus every branch it could not run. */
export interface SmokeBranchPlans {
    plans: Plan[];
    /** Attributed reasons a branch outcome has no run plan — empty for a
     *  script whose every branch ran. */
    skipped: SmokeSkip[];
    /** Per `if` the planner branched on, the outcomes some RUN plan took —
     *  absent when no plan runs on a branch (no `if`, or a fallback to the
     *  single-scenario plan). A body is asserted only under an outcome
     *  listed here. */
    realised?: ReadonlyMap<EffectOp, ReadonlySet<boolean>>;
}

const BRANCH_KICKER_ID = "kicker";
const MAX_BRANCH_ITERATIONS = 3;

function isBranchOperand(value: EffectValue): boolean {
    if (typeof value === "number") return true;
    return (
        "kickerCount" in value ||
        "additionalCostPaid" in value ||
        "X" in value ||
        "counters" in value ||
        isSeedableOperand(value)
    );
}

/** An operand a branch world seeds or leaves alone: a sizable zone count, or
 *  one named seat's life total (CR 119.3). */
function isSeedableOperand(value: EffectValue): boolean {
    if (typeof value === "number") return false;
    if ("count" in value) return isSizableCount(value.count);
    return "lifeTotal" in value && lifeSeat(value.lifeTotal.of) !== undefined;
}

/** The seat a life total operand names: the caster ("you") or the one
 *  opponent the canned game seats (CR 109.5); any other selector unread. */
function lifeSeat(of: EffectPlayerRef): string | undefined {
    if (of === "controller") return CASTER_ID;
    if (of === "opponent") return OPPONENT_ID;
    return undefined;
}

/** Seeds one operand in a branch world's requirements: a count set banked
 *  by the count filler, a life total raised on its seat. */
function seedOperand(value: EffectValue, req: Requirements): void {
    if (typeof value !== "number" && "lifeTotal" in value) {
        const seat = lifeSeat(value.lifeTotal.of);
        if (seat !== undefined) (req.raisedLife ??= new Set()).add(seat);
        return;
    }
    analyseValue(value, req);
}

/** A count the branch planner can size by counting the scenario's own zone:
 *  one named seat's battlefield, graveyard or hand (CR 402.3 — a hand's size
 *  is public), filtered by type and subtype only (CR 109.5 — "you" / an
 *  opponent). A cross-player, card-type or library count stays the legacy
 *  skip. */
function isSizableCount(spec: EffectCountSpec): boolean {
    if (!holdsOnlyKeys(spec, ["zone", "controller", "filter", "times"]))
        return false;
    if (
        spec.zone !== "battlefield" &&
        spec.zone !== "graveyard" &&
        spec.zone !== "hand"
    )
        return false;
    if (spec.controller !== "controller" && spec.controller !== "opponent")
        return false;
    // An empty kind decides every clause the reader models (type, literal
    // subtype); only an unmodelled one is undecidable.
    return (
        kindMatchesCountFilter(
            { types: [], colors: [] },
            withoutSourceExclusion(spec.filter)
        ) !== "undecidable"
    );
}

/** CR 608.2c — "another": which object is the source is no fact of a card's
 *  kind, so the clause leaves the kind test and `scenarioCount` drops the
 *  seeded source itself. */
function withoutSourceExclusion(
    filter: EffectCountSpec["filter"]
): EffectCountSpec["filter"] {
    if (filter === undefined) return undefined;
    const { excludeSource: _excluded, ...kind } = filter;
    return kind;
}

/** The size of a sizable count in the scenario as built: the matching cards
 *  the seat's zone really holds, times the spec's multiplier. Counted off the
 *  state rather than predicted, so a world that does not seed the set reads
 *  what is there. */
function scenarioCount(
    spec: EffectCountSpec,
    scenario: Scenario
): number | null {
    if (!isSizableCount(spec)) return null;
    const seat = spec.controller === "controller" ? CASTER_ID : OPPONENT_ID;
    const cards =
        spec.zone === "battlefield"
            ? scenario.state.players
                  .flatMap((p) => p.battlefield)
                  .filter((c) => c.controllerId === seat)
            : spec.zone === "hand"
              ? findPlayer(scenario.state, seat).hand
              : findPlayer(scenario.state, seat).graveyard;
    let size = 0;
    const kind = withoutSourceExclusion(spec.filter);
    for (let i = 0; i < cards.length; i++) {
        if (
            spec.filter?.excludeSource === true &&
            cards[i]!.id === scenario.sourcePermanentId
        )
            continue;
        const card = cards[i]!;
        const hit = kindMatchesCountFilter(
            { ...card, colors: getEffectiveColors(card) },
            kind
        );
        if (hit === "undecidable") return null;
        if (hit) size++;
    }
    return size * (spec.times ?? 1);
}

/** The seedable operands the predicates read on `sides` — what a seeded
 *  world banks. */
function seedableOperandsRead(
    ifs: readonly IfOp[],
    sides: readonly ("left" | "right")[] = ["left", "right"]
): EffectValue[] {
    const found: EffectValue[] = [];
    for (let i = 0; i < ifs.length; i++) {
        const p = ifs[i]!.predicate;
        if (!("left" in p && "right" in p)) continue;
        for (let j = 0; j < sides.length; j++) {
            const v = p[sides[j]!];
            if (isSeedableOperand(v)) found.push(v);
        }
    }
    return found;
}

/** The operand seedings a branching script is cast in: every seedable
 *  operand seeded, none, then the left operands alone and the right operands
 *  alone — the two worlds that decide a comparison of two seedable operands
 *  ("an opponent has more … than you") either way — and, per `if`, the left
 *  operands of every OTHER `if`, so in a chain of such comparisons each one's
 *  false outcome runs beside the others' Ops. A seeding equal to an earlier
 *  one is not planned twice. */
interface OperandSeeding {
    readonly operands: readonly EffectValue[];
    /** What the seeding adds to a branch label. */
    readonly label: string;
}

function operandSeedings(ifs: readonly IfOp[]): OperandSeeding[] {
    const all = seedableOperandsRead(ifs);
    if (all.length === 0) return [{ operands: [], label: "" }];
    const found: OperandSeeding[] = [
        { operands: all, label: " count set seeded" },
        { operands: [], label: " count set empty" },
    ];
    const sideList: OperandSeeding[] = [
        {
            operands: seedableOperandsRead(ifs, ["left"]),
            label: " left operands seeded",
        },
        {
            operands: seedableOperandsRead(ifs, ["right"]),
            label: " right operands seeded",
        },
        ...ifs.map((op, i) => ({
            operands: seedableOperandsRead(
                ifs.filter((other) => other !== op),
                ["left"]
            ),
            label: ` left operands seeded but if ${i}'s`,
        })),
    ];
    for (let i = 0; i < sideList.length; i++) {
        const side = sideList[i]!;
        const same = (seeding: OperandSeeding): boolean =>
            seeding.operands.length === side.operands.length &&
            side.operands.every((v) => seeding.operands.includes(v));
        if (!found.some(same)) found.push(side);
    }
    return found;
}

/** Whether `op`, run before an `if`, can change what `operand` reads there
 *  (CR 608.2c — each sentence is read when it is performed). An allowlist:
 *  an Op it does not name may change anything. */
function opMayChangeOperand(op: EffectOp, operand: EffectValue): boolean {
    if (op.op === "if")
        return [...op.then, ...(op.else ?? [])].some((inner) =>
            opMayChangeOperand(inner, operand)
        );
    if (op.op === "forEach")
        return op.effects.some((inner) => opMayChangeOperand(inner, operand));
    if (typeof operand === "number") return false;
    // CR 613.4c — a pump modifies power and toughness only: it moves no card
    // and changes no life total.
    if (op.op === "pump") return false;
    if ("lifeTotal" in operand)
        return op.op !== "createToken" && op.op !== "draw";
    if (!("count" in operand)) return true;
    const { zone, filter } = operand.count;
    // A single announced object moved off the battlefield or out of a
    // graveyard: whether the count reads it is a fact of the built scenario,
    // checked there by `targetedMovesSpareCounts`.
    if (targetedMove(op) !== undefined) return false;
    switch (op.op) {
        case "gainLife":
        case "loseLife":
        case "choice":
            // CR 608.2d — a choice made on resolution; any move is its own Op.
            return false;
        // CR 122.1a — counters change a creature's power, no type or zone.
        case "counters":
            return (
                filter?.powerAtLeast !== undefined ||
                filter?.powerAtMost !== undefined
            );
        // CR 704.3 — a creature dealt lethal damage leaves only when
        // state-based actions are next checked, after the resolution.
        case "dealDamage":
            return false;
        // CR 701.9a — hand to graveyard.
        case "discard":
            return zone !== "battlefield";
        // CR 701.6a — a countered spell leaves the stack for a zone that is
        // never the battlefield.
        case "counter":
            return zone !== "battlefield";
        // CR 701.17a — library to graveyard.
        case "mill":
            return zone === "graveyard";
        case "moveZone":
            // Graveyard to hand leaves the battlefield as it was.
            return !(
                zone === "battlefield" &&
                "cards" in op &&
                op.from === "graveyard" &&
                op.to === "hand"
            );
        case "draw":
            return zone === "hand";
        case "createToken":
            // CR 111.1 — a token is created on the battlefield only.
            return (
                zone === "battlefield" &&
                kindMatchesCountFilter(op.token, filter) !== false
            );
        default:
            return true;
    }
}

/** One announced object an Op moves, and the zone it goes to: a `destroy`
 *  (CR 701.8a — to its owner's graveyard),
 *  an `exile` (CR 701.13a — to the exile zone),
 *  or a `moveZone` of a target to any zone but the battlefield. Undefined for
 *  any other shape. */
function targetedMove(
    op: EffectOp
): { readonly slot: number; readonly to: string } | undefined {
    if (op.op !== "destroy" && op.op !== "exile" && op.op !== "moveZone")
        return undefined;
    if (!("target" in op) || op.target === undefined) return undefined;
    const selector = op.target as unknown;
    if (
        selector === null ||
        typeof selector !== "object" ||
        !holdsOnlyKeys(selector as Record<string, unknown>, ["target"]) ||
        typeof (selector as { target?: unknown }).target !== "number"
    )
        return undefined;
    const slot = (selector as { target: number }).target;
    if (op.op === "destroy") return { slot, to: "graveyard" };
    if (op.op === "exile") return { slot, to: "exile" };
    if (op.op !== "moveZone" || !("to" in op) || op.to === "battlefield")
        return undefined;
    return { slot, to: op.to.startsWith("library") ? "library" : op.to };
}

/** The targeted moves `ops` perform, nested `if` branches and `forEach`
 *  bodies included — the Ops `opMayChangeOperand` waved through on the
 *  promise that the built scenario is checked. */
function targetedMovesIn(
    ops: readonly EffectOp[]
): { readonly slot: number; readonly to: string }[] {
    return ops.flatMap((op) => {
        if (op.op === "if")
            return targetedMovesIn([...op.then, ...(op.else ?? [])]);
        if (op.op === "forEach") return targetedMovesIn(op.effects);
        const move = targetedMove(op);
        return move === undefined ? [] : [move];
    });
}

/** Whether no targeted move run before a reached `if` takes an object out of,
 *  or puts one into, a zone count that `if` reads (CR 608.2c — the count is
 *  read when its sentence is performed). Read off the built scenario: the
 *  announced object's zone, its controller or owner, and its kind. An object
 *  the scenario does not seat where it can be found fails closed. */
function targetedMovesSpareCounts(
    effects: readonly EffectOp[],
    reached: readonly IfOp[],
    scenario: Scenario
): boolean {
    const players = scenario.state.players;
    const locate = (id: string) => {
        for (let i = 0; i < players.length; i++) {
            const p = players[i]!;
            const zones = [p.battlefield, p.graveyard, p.hand] as const;
            for (let z = 0; z < zones.length; z++) {
                const card = zones[z]!.find((c) => c.id === id);
                if (card !== undefined) return card;
            }
        }
        return undefined;
    };
    for (let i = 0; i < reached.length; i++) {
        const target = reached[i]!;
        const moves = targetedMovesIn(opsBefore(effects, target) ?? []);
        if (moves.length === 0) continue;
        const counts = seedableOperandsRead([target]).flatMap((v) =>
            typeof v !== "number" && "count" in v ? [v.count] : []
        );
        for (let j = 0; j < moves.length; j++) {
            const { slot, to } = moves[j]!;
            const id =
                scenario.targetPermanentIds[slot] ??
                scenario.targetGraveyardCardIds?.[slot];
            const card = id === undefined ? undefined : locate(id);
            if (card === undefined) return false;
            for (let k = 0; k < counts.length; k++) {
                const spec = counts[k]!;
                const seat =
                    spec.controller === "controller" ? CASTER_ID : OPPONENT_ID;
                if (kindMatchesCountFilter(card, spec.filter) === false)
                    continue;
                const holder =
                    card.zone === "battlefield"
                        ? card.controllerId
                        : card.ownerId;
                if (card.zone === spec.zone && holder === seat) return false;
                if (to === spec.zone && card.ownerId === seat) return false;
            }
        }
    }
    return true;
}

/** The Ops performed before `target` is reached (CR 608.2c): the ones printed
 *  before it, and before each `if` whose branch holds it. Undefined when no
 *  `then` / `else` chain reaches it. */
function opsBefore(
    effects: readonly EffectOp[],
    target: IfOp
): EffectOp[] | undefined {
    for (let i = 0; i < effects.length; i++) {
        const op = effects[i]!;
        if (op === target) return effects.slice(0, i);
        if (op.op !== "if") continue;
        const inner =
            opsBefore(op.then, target) ?? opsBefore(op.else ?? [], target);
        if (inner !== undefined) return [...effects.slice(0, i), ...inner];
    }
    return undefined;
}

/** Whether `op` leaves the power of every permanent as it was and moves none
 *  off the battlefield (CR 208.1); damage destroys nothing until state-based
 *  actions (CR 704.3). An allowlist: any other Op fails closed. */
function leavesTargetPower(op: EffectOp): boolean {
    switch (op.op) {
        case "draw":
        case "discard":
        case "gainLife":
        case "loseLife":
        case "tapUntap":
        case "gainControl":
        case "dealDamage":
            return true;
        case "if":
            return (
                op.then.every(leavesTargetPower) &&
                (op.else ?? []).every(leavesTargetPower)
            );
        default:
            return false;
    }
}

/** Whether every seedable operand (and announced target's power) `target`
 *  reads is still what the scenario as built holds when `target` is performed: no Op performed before it
 *  (either branch of an earlier `if`) can change one. */
function operandsReadAsBuilt(
    effects: readonly EffectOp[],
    target: IfOp
): boolean {
    const operands = seedableOperandsRead([target]);
    const readsPower = targetPowerRead(target.predicate) !== undefined;
    if (operands.length === 0 && !readsPower) return true;
    const before = opsBefore(effects, target);
    if (before === undefined) return false;
    if (readsPower && !before.every(leavesTargetPower)) return false;
    return operands.every((operand) =>
        before.every((op) => !opMayChangeOperand(op, operand))
    );
}

/** The type of a `$source` counter count `value` reads; undefined for any
 *  other value. */
function sourceCounterTypeRead(value: EffectValue): string | undefined {
    return typeof value !== "number" &&
        "counters" in value &&
        isSourceRef(value.counters.of)
        ? value.counters.type
        : undefined;
}

/** Whether every removal of a `$source` counter `target`'s predicate counts
 *  is performed before `target` is (CR 608.2c): the scenario holds one
 *  predicted count per type, the one the removals leave. False when a removal
 *  sits in `target`'s own branches or after it, in document order. */
function counterRemovalsPrecede(
    effects: readonly EffectOp[],
    target: IfOp
): boolean {
    const p = target.predicate;
    if (!("left" in p && "right" in p)) return true;
    const types = [p.left, p.right].map(sourceCounterTypeRead);
    let reached = false;
    const precedes = (list: readonly EffectOp[]): boolean =>
        list.every((op) => {
            if (op === target) reached = true;
            if (op.op === "if")
                return precedes(op.then) && precedes(op.else ?? []);
            return !(
                reached &&
                op.op === "counters" &&
                op.action === "remove" &&
                isSourceRef(op.target) &&
                types.includes(op.counter)
            );
        });
    return precedes(effects);
}

/** CR 608.2h — the bindings a `sacrifice` of a `choice`'s picks gives the
 *  permanent it sacrificed, each with the choice's own binding: what the
 *  canned answer to that choice decides. Read at the top level and through
 *  `if` bodies (`reachableIfs`' reach): a "you may" branch the run answers
 *  flattens to the same top-level sequence. */
function sacrificedPickBindings(
    effects: readonly EffectOp[]
): ReadonlyMap<string, string> {
    const chosen = new Set<string>();
    const found = new Map<string, string>();
    const walk = (ops: readonly EffectOp[]): void => {
        for (let i = 0; i < ops.length; i++) {
            const op = ops[i]!;
            if (op.op === "choice") chosen.add(op.bind);
            if (
                op.op === "sacrifice" &&
                op.bind !== undefined &&
                op.permanents !== undefined &&
                chosen.has(op.permanents.ref)
            )
                found.set(op.bind, op.permanents.ref);
            if (op.op === "if") {
                walk(op.then);
                walk(op.else ?? []);
            }
        }
    };
    walk(effects);
    return found;
}

/** "Sacrifice a creature. If you do, <body>" (CR 608.2c): the choice binding
 *  an `if` asks of a sacrificed pick when it asks only whether the sacrifice
 *  took anything — `boundMatchesFilter` with an empty filter; undefined for
 *  any other predicate. */
function sacrificedAnyRead(
    predicate: EffectPredicate,
    sacrificed: ReadonlyMap<string, string>
): { readonly pick: string } | undefined {
    if (
        !("boundMatchesFilter" in predicate) ||
        !holdsOnlyKeys(predicate, ["boundMatchesFilter", "filter"]) ||
        !holdsOnlyKeys(predicate.boundMatchesFilter, ["ref"]) ||
        Object.keys(predicate.filter).length !== 0
    )
        return undefined;
    const pick = sacrificed.get(predicate.boundMatchesFilter.ref);
    return pick === undefined ? undefined : { pick };
}

/** "If you sacrifice an Island this way": the choice binding and the one
 *  literal subtype an `if` asks of a sacrificed pick; undefined for any other
 *  predicate or filter. */
function sacrificedSubtypeRead(
    predicate: EffectPredicate,
    sacrificed: ReadonlyMap<string, string>
): { readonly pick: string; readonly subtype: string } | undefined {
    if (!("boundMatchesFilter" in predicate)) return undefined;
    const pick = sacrificed.get(predicate.boundMatchesFilter.ref);
    const { subtype } = predicate.filter;
    if (
        pick === undefined ||
        typeof subtype !== "string" ||
        !holdsOnlyKeys(predicate.filter, ["subtype"])
    )
        return undefined;
    return { pick, subtype };
}

/** CR 608.2c — the bindings of the milled picks (`isMilledPickChoice`'s
 *  shape: a `choose-graveyard-card` choice whose candidates are the `bindAll`
 *  of an earlier top-level `mill`) that a top-level `moveZone` then moves out
 *  of the graveyard, each with the zone it put them in: where "if you put a
 *  Town card into your hand this way" finds the pick. */
function movedMilledPickZones(
    effects: readonly EffectOp[]
): ReadonlyMap<string, string> {
    const milledSets = new Set<string>();
    const picks = new Set<string>();
    const found = new Map<string, string>();
    for (let i = 0; i < effects.length; i++) {
        const op = effects[i]!;
        if (op.op === "mill" && op.bindAll !== undefined)
            milledSets.add(op.bindAll);
        if (
            op.op === "choice" &&
            op.kind === "choose-graveyard-card" &&
            op.candidates !== undefined &&
            op.candidates.length > 0 &&
            op.candidates.every(
                (candidate) =>
                    "ref" in candidate && milledSets.has(candidate.ref)
            )
        )
            picks.add(op.bind);
        if (
            op.op === "moveZone" &&
            "cards" in op &&
            "ref" in op.cards &&
            picks.has(op.cards.ref) &&
            op.from === "graveyard"
        )
            found.set(op.cards.ref, op.to);
    }
    return found;
}

/** What an `if` may ask of the script's own picks: the permanents a
 *  `sacrifice` took (`sacrificedPickBindings`) and the milled picks a
 *  `moveZone` moved (`movedMilledPickZones`). */
interface PickReads {
    readonly sacrificed: ReadonlyMap<string, string>;
    readonly movedMilled: ReadonlyMap<string, string>;
}

function pickReadsOf(effects: readonly EffectOp[]): PickReads {
    return {
        sacrificed: sacrificedPickBindings(effects),
        movedMilled: movedMilledPickZones(effects),
    };
}

/** "If you put a Town card into your hand this way": the milled pick's
 *  binding and the one literal subtype a `picksMatchFilter` asks of it, read
 *  by the controller in the zone the pick was moved to; undefined for any
 *  other predicate or filter. */
function movedMilledSubtypeRead(
    predicate: EffectPredicate,
    movedMilled: ReadonlyMap<string, string>
): { readonly pick: string; readonly subtype: string } | undefined {
    if (!("picksMatchFilter" in predicate)) return undefined;
    const pick = predicate.picksMatchFilter.ref;
    const { subtype } = predicate.filter;
    if (
        movedMilled.get(pick) !== (predicate.zone ?? "graveyard") ||
        predicate.player !== "controller" ||
        typeof subtype !== "string" ||
        !holdsOnlyKeys(predicate.filter, ["subtype"])
    )
        return undefined;
    return { pick, subtype };
}

/** The pick and the subtype an `if` asks of it, for either pick read. */
function askedPickRead(
    predicate: EffectPredicate,
    reads: PickReads
): { readonly pick: string; readonly subtype: string } | undefined {
    return (
        sacrificedSubtypeRead(predicate, reads.sacrificed) ??
        movedMilledSubtypeRead(predicate, reads.movedMilled)
    );
}

function isBranchPredicate(
    predicate: EffectPredicate,
    answered: ReadonlySet<string>,
    reads: PickReads
): boolean {
    if ("targetIsAnother" in predicate) return true;
    if (targetTypeSubtypeRead(predicate) !== undefined) return true;
    if (targetPowerRead(predicate) !== undefined) return true;
    if (askedPickRead(predicate, reads) !== undefined) return true;
    if (sacrificedAnyRead(predicate, reads.sacrificed) !== undefined)
        return true;
    const read = bindingRead(predicate);
    if (read !== undefined) return answered.has(read.binding);
    if ("left" in predicate && "right" in predicate)
        return (
            isBranchOperand(predicate.left) && isBranchOperand(predicate.right)
        );
    return false;
}

/** Every `if` reachable through `then` / `else` chains, document order. An
 *  `if` inside a loop body or payload is not reached — it stays inside an Op
 *  the legacy analysis skips. */
function reachableIfs(effects: readonly EffectOp[]): IfOp[] {
    const found: IfOp[] = [];
    for (let i = 0; i < effects.length; i++) {
        const op = effects[i];
        if (op.op !== "if") continue;
        found.push(
            op,
            ...reachableIfs(op.then),
            ...reachableIfs(op.else ?? [])
        );
    }
    return found;
}

/** The kicker ids the predicates read — what a branch world pays. */
function kickerIdsRead(ifs: readonly IfOp[]): string[] {
    const ids = new Set<string>();
    for (let i = 0; i < ifs.length; i++) {
        const op = ifs[i];
        const p = op.predicate;
        if (!("left" in p && "right" in p)) continue;
        const vList = [p.left, p.right];
        for (let j = 0; j < vList.length; j++) {
            const v = vList[j];
            if (typeof v === "number") continue;
            if ("kickerCount" in v) ids.add(BRANCH_KICKER_ID);
            if ("additionalCostPaid" in v) ids.add(v.additionalCostPaid);
        }
    }
    return [...ids];
}

/** One world a branching script is cast in: the kicker payments it announces,
 *  the operand seeding it casts in (`operandSeedings`, by index; the seeded
 *  operands themselves), and the subtype a permanent pick's candidates carry
 *  (none: the filler's). */
interface BranchWorld {
    readonly payments: Record<string, number>;
    readonly seeding: number;
    readonly seededCounts: readonly EffectValue[];
    readonly pickSubtype?: string;
}

/** Unkicked, each Kicker alone, then all paid — the worlds a kicker-reading
 *  script can be cast in; each once per operand seeding; and each once more
 *  per subtype a predicate asks of a sacrificed pick. */
function branchWorlds(
    ids: readonly string[],
    seedings: readonly OperandSeeding[],
    pickSubtypes: readonly string[]
): BranchWorld[] {
    const payments: Record<string, number>[] = [{}];
    for (let i = 0; i < ids.length; i++) {
        const id = ids[i];
        payments.push({ [id]: 1 });
    }
    if (ids.length > 1)
        payments.push(Object.fromEntries(ids.map((id) => [id, 1])));
    return payments.flatMap((paid) =>
        seedings.flatMap(({ operands: seededCounts }, seeding) => [
            { payments: paid, seeding, seededCounts },
            ...pickSubtypes.map((pickSubtype) => ({
                payments: paid,
                seeding,
                seededCounts,
                pickSubtype,
            })),
        ])
    );
}

function branchOperand(
    value: EffectValue,
    scenario: Scenario,
    world: Readonly<Record<string, number>>
): number | null {
    if (typeof value !== "number") {
        if ("kickerCount" in value)
            return Object.values(world).reduce((a, b) => a + b, 0);
        if ("additionalCostPaid" in value)
            return world[value.additionalCostPaid] ?? 0;
        if ("count" in value) return scenarioCount(value.count, scenario);
        // CR 119.3 — the seat's life total as the scenario was built.
        if ("lifeTotal" in value) {
            const seat = lifeSeat(value.lifeTotal.of);
            return seat === undefined
                ? null
                : findPlayer(scenario.state, seat).life;
        }
    }
    return predictAmount(value, scenario);
}

function compareValues(
    left: number,
    op: "eq" | "ne" | "lt" | "le" | "gt" | "ge",
    right: number
): boolean {
    switch (op) {
        case "eq":
            return left === right;
        case "ne":
            return left !== right;
        case "lt":
            return left < right;
        case "le":
            return left <= right;
        case "gt":
            return left > right;
        case "ge":
            return left >= right;
    }
}

/** Whether the predicate holds in `scenario` cast in `world`; `null` when the
 *  scenario cannot say (the plan then skips rather than guess). */
/** The bindings of the costless controller `mayPay`s a branch of the script
 *  can reach (`analyseMayPay` accepts exactly these) — the only boolean
 *  bindings a branch predicate may read. */
function answeredMayPayBindings(effects: readonly EffectOp[]): Set<string> {
    const found = new Set<string>();
    const walk = (list: readonly EffectOp[]): void => {
        for (let i = 0; i < list.length; i++) {
            const op = list[i];
            if (
                op.op === "mayPay" &&
                op.cost === undefined &&
                op.player === "controller"
            )
                found.add(op.bind);
            if (op.op === "if") {
                walk(op.then);
                walk(op.else ?? []);
            }
        }
    };
    walk(effects);
    return found;
}

/** A boolean-binding predicate's binding and polarity; undefined for any
 *  other predicate. */
function bindingRead(
    predicate: EffectPredicate
): { readonly binding: string; readonly negated: boolean } | undefined {
    if ("binding" in predicate)
        return { binding: predicate.binding, negated: false };
    if ("not" in predicate && "binding" in predicate.not)
        return { binding: predicate.not.binding, negated: true };
    return undefined;
}

/** CR 608.2h — "if that permanent is a <subtype> <type>": an `objectMatchesFilter`
 *  on an announced target slot whose filter asks only for one card type and
 *  one subtype. Its truth is read off the canned target the scenario seeded
 *  (the interpreter reads the same permanent at resolution). */
function targetTypeSubtypeRead(
    predicate: EffectPredicate
):
    | { readonly slot: number; readonly type: string; readonly subtype: string }
    | undefined {
    if (!("objectMatchesFilter" in predicate)) return undefined;
    const selector = predicate.objectMatchesFilter;
    const { filter } = predicate;
    if (
        !("target" in selector) ||
        !holdsOnlyKeys(predicate, ["objectMatchesFilter", "filter"]) ||
        !holdsOnlyKeys(filter, ["type", "subtype"]) ||
        typeof filter.type !== "string" ||
        typeof filter.subtype !== "string"
    )
        return undefined;
    return {
        slot: selector.target,
        type: filter.type,
        subtype: filter.subtype,
    };
}

/** CR 208.1 — "if that creature's power is 2 or less": an
 *  `objectMatchesFilter` on an announced target slot whose filter bounds the
 *  power and nothing else, read off the canned target the scenario seeded. */
function targetPowerRead(predicate: EffectPredicate):
    | {
          readonly slot: number;
          readonly atLeast?: number;
          readonly atMost?: number;
      }
    | undefined {
    if (!("objectMatchesFilter" in predicate)) return undefined;
    const selector = predicate.objectMatchesFilter;
    const { filter } = predicate;
    if (
        !("target" in selector) ||
        !holdsOnlyKeys(predicate, ["objectMatchesFilter", "filter"]) ||
        !holdsOnlyKeys(filter, ["powerAtLeast", "powerAtMost"]) ||
        (filter.powerAtLeast === undefined && filter.powerAtMost === undefined)
    )
        return undefined;
    return {
        slot: selector.target,
        atLeast: filter.powerAtLeast,
        atMost: filter.powerAtMost,
    };
}

function branchPredicateHolds(
    predicate: EffectPredicate,
    scenario: Scenario,
    world: Readonly<Record<string, number>>,
    reads: PickReads
): boolean | null {
    const moved = movedMilledSubtypeRead(predicate, reads.movedMilled);
    if (moved !== undefined) {
        // CR 608.2c — the move ran before the `if`: the predicate holds when
        // a card the canned answer picks carries the subtype. Read here off
        // the library the mill has not yet taken it from.
        const answer = scenario.choiceAnswers?.[moved.pick];
        if (answer === undefined) return null;
        const library = findPlayer(scenario.state, answer.playerId).library;
        const picked = answer.picks.map((id) =>
            library.find((card) => card.id === id)
        );
        if (picked.length === 0 || picked.some((card) => card === undefined))
            return null;
        return picked.some((card) => card!.subtypes.includes(moved.subtype));
    }
    const asked = sacrificedSubtypeRead(predicate, reads.sacrificed);
    if (asked !== undefined) {
        // CR 608.2h — the snapshot is of the FIRST pick the canned answer
        // submits, read here off the board it is still on.
        const answer = scenario.choiceAnswers?.[asked.pick];
        if (answer === undefined) return null;
        const picked = findPlayer(
            scenario.state,
            answer.playerId
        ).battlefield.find((card) => card.id === answer.picks[0]);
        return picked?.subtypes.includes(asked.subtype) ?? null;
    }
    const took = sacrificedAnyRead(predicate, reads.sacrificed);
    if (took !== undefined) {
        // CR 701.21a — the canned pick is a permanent its chooser controls,
        // so the sacrifice takes it: the predicate holds when the pick is on
        // the board the run was built with.
        const answer = scenario.choiceAnswers?.[took.pick];
        if (answer === undefined) return null;
        const onBoard = findPlayer(
            scenario.state,
            answer.playerId
        ).battlefield.some((card) => card.id === answer.picks[0]);
        return onBoard ? true : null;
    }
    // CR 608.2d — "if you do": the canned controller's answer to the costless
    // `mayPay` that bound it; a binding the scenario did not answer is
    // unreadable.
    const read = bindingRead(predicate);
    if (read !== undefined) {
        const answer = scenario.mayPayAnswers?.[read.binding];
        return answer === undefined ? null : answer !== read.negated;
    }
    // The branch-operand scenario seeds no announced target of its own: the
    // canned target is a generic filler of the announced type, which carries
    // no subtype, so "that permanent is a <subtype> <type>" reads false.
    if (targetTypeSubtypeRead(predicate) !== undefined) return false;
    const bound = targetPowerRead(predicate);
    if (bound !== undefined) {
        const id = scenario.targetPermanentIds[bound.slot];
        const card = scenario.state.players
            .flatMap((p) => p.battlefield)
            .find((c) => c.id === id);
        if (card?.power === undefined) return null;
        return (
            card.power >= (bound.atLeast ?? card.power) &&
            card.power <= (bound.atMost ?? card.power)
        );
    }
    if ("targetIsAnother" in predicate) {
        // CR 702.165a — "another" permanent: the announced target is a
        // permanent other than the source. The canned target is a filler on
        // the opponent's board, never the source.
        const id =
            scenario.targetPermanentIds[predicate.targetIsAnother.target];
        return id === undefined ? null : id !== scenario.sourcePermanentId;
    }
    if (!("left" in predicate && "right" in predicate)) return null;
    const left = branchOperand(predicate.left, scenario, world);
    const right = branchOperand(predicate.right, scenario, world);
    if (left === null || right === null) return null;
    return compareValues(left, predicate.op, right);
}

function flattenBranches(
    effects: readonly EffectOp[],
    decisions: ReadonlyMap<IfOp, boolean>,
    reached: IfOp[]
): EffectOp[] {
    return effects.flatMap((op) => {
        if (op.op !== "if") return [op];
        reached.push(op);
        const taken = decisions.get(op) === false ? (op.else ?? []) : op.then;
        return flattenBranches(taken, decisions, reached);
    });
}

/** The kicker payments a branch world makes, as its label's prefix. */
function kickedLabel(world: Readonly<Record<string, number>>): string {
    return Object.keys(world).length
        ? ` kicked ${Object.keys(world).join("+")}`
        : "";
}

/**
 * The run of an outcome whose taken branches hold no Op (CR 608.2c — "if an
 * opponent controls more lands than you, …" does nothing when they do not).
 * The branches NOT taken are planned as a script of their own, so the board
 * holds what they would act on — the library cards a search would find, the
 * creature a destroy would hit — and the predicates are re-read there: each
 * must still decide the way this outcome assumes. The run then asserts the
 * board is as it was built (`quietBoardAssertion`). Null when the untaken
 * branches cannot be planned or their seeds flip a predicate: the outcome
 * stays reported.
 */
function planQuietOutcome(
    effects: readonly EffectOp[],
    reached: readonly IfOp[],
    decisions: ReadonlyMap<IfOp, boolean>,
    plan: (untaken: EffectOp[]) => Plan,
    holds: (predicate: EffectPredicate, scenario: Scenario) => boolean | null
): (Plan & { kind: "run" }) | null {
    const flipped = new Map(decisions);
    for (let i = 0; i < reached.length; i++)
        flipped.set(reached[i]!, !decisions.get(reached[i]!));
    const untaken = flattenBranches(effects, flipped, []);
    if (untaken.length === 0) return null;
    const planned = plan(untaken);
    if (planned.kind !== "run") return null;
    for (let i = 0; i < reached.length; i++) {
        const op = reached[i]!;
        if (holds(op.predicate, planned.scenario) !== decisions.get(op))
            return null;
    }
    return {
        ...planned,
        assertions: [quietBoardAssertion(planned.scenario.state)],
    };
}

/** One seeded card's place and state, as the quiet run compares it. */
function quietCardPrint(
    card: CardInstanceState,
    zone: string,
    ownerId: string,
    /** The card's place in a library (CR 401.2 — no player changes its
     *  order); undefined in an unordered zone. */
    position: number | undefined
): string {
    return JSON.stringify([
        ownerId,
        zone,
        position ?? null,
        card.controllerId,
        card.isTapped,
        card.counters ?? {},
        card.damageMarked ?? 0,
    ]);
}

const QUIET_ZONES = [
    "library",
    "hand",
    "battlefield",
    "graveyard",
    "exile",
] as const;

/** A player's life, poison counters (CR 122.1f) and mana pool. */
function quietPlayerPrint(player: GameState["players"][number]): string {
    return JSON.stringify([
        player.life,
        player.poisonCounters ?? 0,
        player.manaPool,
    ]);
}

/** Every card the state holds, by id, with its print (`quietCardPrint`). */
function quietBoardPrints(state: GameState): Map<string, string> {
    const prints = new Map<string, string>();
    for (let i = 0; i < state.players.length; i++) {
        const player = state.players[i]!;
        for (let z = 0; z < QUIET_ZONES.length; z++) {
            const zone = QUIET_ZONES[z]!;
            const cards = player[zone];
            for (let c = 0; c < cards.length; c++)
                prints.set(
                    cards[c]!.id,
                    quietCardPrint(
                        cards[c]!,
                        zone,
                        player.id,
                        zone === "library" ? c : undefined
                    )
                );
        }
    }
    for (let i = 0; i < state.stack.length; i++)
        prints.set(state.stack[i]!.id, "stack");
    return prints;
}

/**
 * The quiet outcome's one assertion: every card the scenario built is where
 * it was — in a library, at its place — tapped or untapped, with its counters
 * and damage; every life total, poison count and mana pool stands; and no
 * token appeared (CR 111.1). A card the run itself adds — the
 * resolved spell in its owner's graveyard, an ability's source — is no token
 * and no seeded card, so it is not read.
 */
function quietBoardAssertion(built: GameState): Assertion {
    const before = quietBoardPrints(built);
    const lives = built.players.map(quietPlayerPrint);
    return {
        label: "if: the untaken branches change nothing",
        check: (post) => {
            const after = quietBoardPrints(post);
            const moved: string[] = [];
            before.forEach((print, id) => {
                if (after.get(id) !== print) moved.push(id);
            });
            const tokens: string[] = [];
            for (let i = 0; i < post.players.length; i++) {
                const player = post.players[i]!;
                for (let z = 0; z < QUIET_ZONES.length; z++) {
                    const cards = player[QUIET_ZONES[z]!];
                    for (let c = 0; c < cards.length; c++)
                        if (
                            cards[c]!.isToken === true &&
                            !before.has(cards[c]!.id)
                        )
                            tokens.push(cards[c]!.id);
                }
            }
            const life = post.players.map(quietPlayerPrint);
            const ok =
                moved.length === 0 &&
                tokens.length === 0 &&
                life.every((l, i) => l === lives[i]);
            return ok
                ? { ok }
                : {
                      ok,
                      detail: `changed [${moved.join(",")}], new tokens [${tokens.join(",")}], players ${life.join(" ")} (was ${lives.join(" ")})`,
                  };
        },
    };
}

function describePredicate(predicate: EffectPredicate): string {
    return "targetIsAnother" in predicate
        ? `targetIsAnother(${predicate.targetIsAnother.target})`
        : JSON.stringify(predicate);
}

/**
 * Plan every `if` branch outcome of a script the canned scenario can
 * construct (issue #1707). A script with no `if`, or one whose predicates the
 * generator cannot read, returns exactly `[planSmokeTest(...)]`.
 */
export function planSmokeBranches(
    authored: readonly EffectOp[],
    host: SmokeHost = SPELL_HOST,
    slotZone?: AnnouncedSlotZone,
    announcedTypes?: readonly string[],
    announcedSpell?: TargetRequirement,
    announcedController?: TargetRequirement["controller"]
): SmokeBranchPlans {
    const auraReturn = planAuraReturn(authored, host);
    if (auraReturn !== null) return { plans: auraReturn, skipped: [] };
    // Hand picks read by later Ops (`scenarioHandPickReads.ts`): a spell's
    // seats are the canned two, its base board the empty scenario.
    const handPicks =
        host.site === "spell"
            ? planHandPickReads(authored, {
                  seats: { controller: CASTER_ID, opponent: OPPONENT_ID },
                  leftoverCardId: FILLER_CARD_ID,
                  buildBase: () => {
                      const built = buildScenario(emptyRequirements(host));
                      return "skip" in built ? null : built;
                  },
              })
            : null;
    if (handPicks !== null) return handPicks;
    // Sacrifice, find, compare mana values (`scenarioSacrificeFind.ts`): the
    // `then` world of one comparison, decided from the seeded mana values.
    const sacrificeFind =
        host.site === "spell"
            ? planSacrificeFind(authored, {
                  casterId: CASTER_ID,
                  buildBase: () => {
                      const built = buildScenario(emptyRequirements(host));
                      return "skip" in built ? null : built;
                  },
              })
            : null;
    if (sacrificeFind !== null) return sacrificeFind;
    const effects = flattenNestedSacrificeGates(authored);
    const legacy = (): SmokeBranchPlans => ({
        plans: [
            planSmokeTest(
                effects,
                host,
                slotZone,
                announcedTypes,
                announcedSpell,
                announcedController
            ),
        ],
        skipped: [],
    });
    const ifs = reachableIfs(effects);
    if (ifs.length === 0) return legacy();
    const answered = answeredMayPayBindings(effects);
    const pickReads = pickReadsOf(effects);
    if (
        !ifs.every((op) => isBranchPredicate(op.predicate, answered, pickReads))
    )
        return legacy();
    // A count or a life total is read off the scenario as built, so an `if`
    // may read one only when no earlier Op could change it: move cards in or
    // out of the counted zone, or gain or lose life (CR 608.2c).
    if (!ifs.every((op) => operandsReadAsBuilt(effects, op))) return legacy();
    if (!ifs.every((op) => counterRemovalsPrecede(effects, op)))
        return legacy();

    // The seeds every predicate operand needs, so a first scenario can read
    // them: a count set / a raised life / source counters / announced X exist
    // before any branch is chosen. A world that leaves a seedable operand
    // alone guesses off a scenario that leaves it alone too.
    const operandScenarioOf = (
        seeded: readonly EffectValue[]
    ): Scenario | null => {
        const operandReq = emptyRequirements(host);
        for (let j = 0; j < ifs.length; j++) {
            const op = ifs[j];
            const p = op.predicate;
            if (!("left" in p && "right" in p)) continue;
            const vList = [p.left, p.right];
            for (let k = 0; k < vList.length; k++) {
                const v = vList[k];
                if (typeof v === "number") continue;
                if ("kickerCount" in v || "additionalCostPaid" in v) continue;
                if (isSeedableOperand(v)) {
                    if (seeded.includes(v)) seedOperand(v, operandReq);
                    continue;
                }
                analyseValue(v, operandReq);
            }
        }
        const built = buildScenario(operandReq);
        return "skip" in built ? null : built;
    };
    const seedings = operandSeedings(ifs);
    const operandScenarios = seedings.map(({ operands }) =>
        operandScenarioOf(operands)
    );
    if (operandScenarios.some((scenario) => scenario === null)) return legacy();

    const run = new Map<string, Plan & { kind: "run" }>();
    const skips = new Map<string, SmokeSkip[]>();
    const realised = new Map<IfOp, Set<boolean>>();
    const seenIfs = new Set<IfOp>();

    const pickSubtypes = new Set<string>();
    let asksMilledPick = false;
    let asksSacrificedPick = false;
    for (let i = 0; i < ifs.length; i++) {
        const predicate = ifs[i]!.predicate;
        const asked = askedPickRead(predicate, pickReads);
        if (asked !== undefined) pickSubtypes.add(asked.subtype);
        if (sacrificedAnyRead(predicate, pickReads.sacrificed) !== undefined)
            asksSacrificedPick = true;
        if (movedMilledSubtypeRead(predicate, pickReads.movedMilled))
            asksMilledPick = true;
    }
    // A predicate asking anything of a sacrificed pick lets the plan take the
    // `sacrifice`'s `bind` (`analysePickSacrifice`).
    const asksPick = pickSubtypes.size > 0 || asksSacrificedPick;
    const worldList = branchWorlds(kickerIdsRead(ifs), seedings, [
        ...pickSubtypes,
    ]);
    for (let j = 0; j < worldList.length; j++) {
        const {
            payments: world,
            seeding,
            seededCounts,
            pickSubtype,
        } = worldList[j]!;
        const operandScenario = operandScenarios[seeding]!;
        let decisions = new Map<IfOp, boolean>(
            ifs.map((op) => [
                op,
                branchPredicateHolds(
                    op.predicate,
                    operandScenario,
                    world,
                    pickReads
                ) ?? true,
            ])
        );
        for (let i = 0; i < MAX_BRANCH_ITERATIONS; i++) {
            const reached: IfOp[] = [];
            const flat = flattenBranches(effects, decisions, reached);
            const key = reached
                .map((op) => `${ifs.indexOf(op)}:${decisions.get(op)}`)
                .join(",");
            for (let k = 0; k < reached.length; k++) {
                const op = reached[k];
                seenIfs.add(op);
            }
            if (flat.length === 0) {
                // The taken branches hold no Op: the run asserts that the
                // branches NOT taken did nothing, on a board seeded for them.
                const quiet = planQuietOutcome(
                    effects,
                    reached,
                    decisions,
                    (untaken) =>
                        planWith(
                            untaken,
                            host,
                            world,
                            slotZone,
                            announcedTypes,
                            announcedSpell,
                            announcedController,
                            seededCounts,
                            asksPick ? { subtype: pickSubtype } : undefined
                        ),
                    (predicate, scenario) =>
                        branchPredicateHolds(
                            predicate,
                            scenario,
                            world,
                            pickReads
                        )
                );
                if (quiet !== null) {
                    if (!run.has(key))
                        run.set(key, {
                            ...quiet,
                            branch: `[${key}]${kickedLabel(world)}${seedings[seeding]!.label}`,
                        });
                    for (let k = 0; k < reached.length; k++) {
                        const op = reached[k];
                        const set = realised.get(op) ?? new Set<boolean>();
                        set.add(decisions.get(op)!);
                        realised.set(op, set);
                    }
                    break;
                }
                // Nothing the untaken branches would do can be seeded and
                // seen not to happen: reported, never counted covered.
                skips.set(key, [
                    {
                        code: "no-assertable-outcome",
                        reason: `branch [${key}] — the taken branch holds no Op, so there is no outcome to assert`,
                    },
                ]);
                break;
            }
            const plan = planWith(
                flat,
                host,
                world,
                slotZone,
                announcedTypes,
                announcedSpell,
                announcedController,
                seededCounts,
                asksPick ? { subtype: pickSubtype } : undefined
            );
            if (plan.kind === "skip") {
                // Every reason the branch plan skipped, each still naming its
                // Op: the sweep finds an op-covered skip's guard through it,
                // and a card-dependent one stays visible behind the first.
                if (!skips.has(key))
                    skips.set(
                        key,
                        plan.skips.map((skip) => ({
                            ...skip,
                            reason: `branch [${key}] — ${skip.reason}`,
                        }))
                    );
                break;
            }
            if (!targetedMovesSpareCounts(effects, reached, plan.scenario)) {
                skips.set(key, [
                    {
                        code: "runtime-branch",
                        reason: `branch [${key}] — an earlier Op moves an announced object a predicate's count reads`,
                    },
                ]);
                break;
            }
            // The decisions were guessed off the operand scenario; the final
            // scenario (target slots, source seed) is the one the script runs
            // in, so the predicates are re-read there.
            const next = new Map(decisions);
            let unreadable = false;
            for (let k = 0; k < reached.length; k++) {
                const op = reached[k];
                const holds = branchPredicateHolds(
                    op.predicate,
                    plan.scenario,
                    world,
                    pickReads
                );
                if (holds === null) unreadable = true;
                else next.set(op, holds);
            }
            if (unreadable) {
                skips.set(key, [
                    {
                        code: "runtime-branch",
                        reason: `branch [${key}] — a predicate's truth is not readable off the canned scenario`,
                    },
                ]);
                break;
            }
            if (reached.every((op) => next.get(op) === decisions.get(op))) {
                if (!run.has(key)) {
                    const worldLabel =
                        kickedLabel(world) + seedings[seeding]!.label;
                    run.set(key, {
                        ...plan,
                        branch: `[${key}]${worldLabel}`,
                    });
                }
                for (let k = 0; k < reached.length; k++) {
                    const op = reached[k];
                    const set = realised.get(op) ?? new Set<boolean>();
                    set.add(decisions.get(op)!);
                    realised.set(op, set);
                }
                break;
            }
            decisions = next;
            if (i === MAX_BRANCH_ITERATIONS - 1)
                skips.set(key, [
                    {
                        code: "runtime-branch",
                        reason: `branch [${key}] — the predicates did not settle against the final scenario`,
                    },
                ]);
        }
    }

    const skipped: SmokeSkip[] = [...skips.values()].flat();
    // An outcome already named by a skipped branch plan is not named twice.
    const explained = new Set(
        [...skips.keys()].flatMap((key) => key.split(","))
    );
    seenIfs.forEach((op) => {
        const outcomeList = [true, false];
        for (let i = 0; i < outcomeList.length; i++) {
            const outcome = outcomeList[i];
            if (realised.get(op)?.has(outcome)) continue;
            if (explained.has(`${ifs.indexOf(op)}:${outcome}`)) continue;
            skipped.push({
                code: "runtime-branch",
                reason: `${outcome ? "then" : "else"} branch of if ${describePredicate(op.predicate)} — no canned scenario makes the predicate ${outcome}`,
                op,
            });
        }
    });
    // A branch an answered "you may" opened is planned to be RUN; when no
    // branch runs, the script reports its per-Op skips, attributed to their
    // Ops, exactly as before the answer was modelled.
    if (run.size === 0 && answered.size > 0) return legacy();
    // A milled pick the canned run cannot seed decides no branch: the `if`
    // keeps the skip its runtime ref raised before the pick was modelled.
    if (run.size === 0 && asksMilledPick) return legacy();
    if (run.size === 0) return { plans: [skipPlan(skipped)], skipped: [] };
    return { plans: [...run.values()], skipped, realised };
}
