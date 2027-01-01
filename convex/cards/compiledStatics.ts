/**
 * JSON-pure continuous-static descriptors — the seam the Oracle compiler emits
 * a `staticEffects[]` entry through (issue #2700, PRD #2693).
 *
 * ── Why a descriptor rather than a `StaticEffect` ─────────────────────────
 *
 * Every `StaticEffect` kind a static line lowers to carries a REQUIRED
 * predicate: `StaticPTBuff.applies`, `StaticKeywordGrant.applies`,
 * `StaticCostModifier.appliesToSpell` (CR 611.2 — a continuous effect has to
 * decide, per object, whether that object is affected). The Oracle compiler
 * emits JSON and only JSON: `CompiledDefinition` removes every function-valued
 * field from the type, and gate 5 (`oracle/gates.ts`) fails any definition that
 * does not survive a JSON round trip unchanged. So a compiled card cannot hold
 * a static effect directly — it holds a DESCRIPTOR of one, and this module
 * rebuilds the real effect at the registry seam.
 *
 * This is the same shape {@link TriggerDescriptor} uses for a compiled
 * trigger (`cards/compiledTriggers.ts`) and {@link
 * TokenStaticEffectKey} uses for a token's own continuous ability
 * (`cards/tokenStaticEffects.ts`): a small, censused, JSON-pure
 * shape resolved into the SAME structures a hand-written card declares.
 * Reusing `matchesPermanentFilter` for the predicate rather than re-deriving a
 * matcher here is what makes a compiled card and a hand-written one the same
 * object — the property the gold harness measures (`oracle/gold.ts`).
 *
 * ── The predicate reads a VIEW, so the filter vocabulary is narrower ───────
 *
 * `StaticPTBuff.applies` receives a {@link PermanentView}, which carries no
 * `staticAbilities` and no live supertype array. A `PermanentFilter` field this
 * module cannot feed honestly would fail CLOSED inside the matcher (matching
 * nothing) — silently, and on the wrong side: an anthem that buffs nobody looks
 * exactly like an anthem nobody triggered. So the vocabulary is checked at
 * LOWERING time instead ({@link STATIC_FILTER_FIELDS}), where an unfeedable
 * field refuses the card. Supertypes are the one field the view can answer
 * indirectly — `StaticEffectContext.hasSupertype` reads the definition — so
 * they are materialised below rather than refused.
 */

import {
    hasNonManaActivatedAbility,
    untapRestriction,
} from "./abilities/static/untapRestriction";
import { getCardsExiledWith } from "../gre/exileLinks";
import { hasMaxSpeed, speedOf } from "../gre/speed";
import { hasEnduringStory } from "../gre/enduringStory";
import {
    lifeChangedThisTurn,
    opponentsWhoLostLifeThisTurn,
    type LifeChangedThisTurnCondition,
} from "./lifeChangedThisTurn";
import { opponentsCantCastDuringYourTurn } from "./abilities/static/opponentsCantCastDuringYourTurn";
import { printsFlashback } from "./flashbackLookup";
import {
    isEquippedOnBoard,
    matchesPermanentFilter,
    permanentFilterReadsEquipped,
} from "./filters";
import type { PermanentFilter } from "./filters";
import {
    AURA_AFFECTS_HOST,
    countGraveyardCardTypes,
    PERMANENT_TYPES,
    RECONFIGURE_LOSES_CREATURE_WHILE_ATTACHED,
} from "./types";
import type {
    CardDefinition,
    CardSupertype,
    CardType,
    CastCountCapSpellFilter,
    CastManaValueBound,
    Color,
    SubtypeSetFamily,
    CombatCounterpartFilter,
    ContinuousRead,
    CostReductionAmount,
    GateableStaticEffect,
    ManaCost,
    PermanentView,
    PTAmount,
    StaticActivationRestriction,
    StaticCastPermission,
    StaticDamageUnpreventable,
    StaticLegendRuleExemption,
    ManaSubstitutionBreadth,
    StaticMayExertAsAttacks,
    StaticEffect,
    StaticEffectContext,
    StaticEffectStateView,
    StaticHandSizeOverride,
    StaticKeywordGrant,
    StaticPlayerGuard,
    StaticPlayerRestriction,
    StaticTargetChoiceRequirement,
    StaticTriggerSuppression,
} from "./types";
import type { SpellFilter } from "./filters";
import type { CompiledControlsCondition } from "./compiledTriggers";
import type {
    StaticAttackRestriction,
    StaticLoyaltyActivationAllowance,
} from "./types";

/** Creatures among a set of permanents. */
function countCreatures(permanents: readonly PermanentView[]): number {
    return permanents.filter((c) => c.types.includes("Creature")).length;
}

/**
 * CR 508.1c — the condition lifting a compiled "can't attack unless …".
 *
 * - `more-creatures-than-defender`: the attacker's controller controls more
 *   creatures than the defending player.
 * - `defenderControlsSubtype`: the defending player controls a permanent of
 *   this subtype ("an Island"), read live (layer 4), so a land whose type
 *   changed counts as what it is now.
 */
export type CompiledAttackCondition =
    | "more-creatures-than-defender"
    | { readonly defenderControlsSubtype: string };

function attackConditionPredicate(
    unless: CompiledAttackCondition | undefined
): StaticAttackRestriction["predicate"] {
    if (unless === undefined) return () => false;
    if (unless === "more-creatures-than-defender")
        return (_self, defenderBattlefield, controllerBattlefield) =>
            countCreatures(controllerBattlefield ?? []) >
            countCreatures(defenderBattlefield);
    const subtype = unless.defenderControlsSubtype;
    return (_self, defenderBattlefield) =>
        defenderBattlefield.some((c) => c.subtypes.includes(subtype));
}

/**
 * `PermanentFilter` fields a descriptor may carry.
 *
 * Exported because the compiler's lowering is what enforces it (see the header)
 * and a second hand-written copy of this list is a second thing to drift.
 * Every member is answerable from a `PermanentView` plus a
 * `StaticEffectContext`; `requireAbility` / `excludeAbility` are the notable
 * absentees, since the view carries no `staticAbilities` at all.
 */
export const STATIC_FILTER_FIELDS: ReadonlySet<string> = new Set([
    "types",
    "requireTypes",
    "excludeTypes",
    "subtypes",
    "excludeSubtypes",
    "supertypes",
    "excludeSupertypes",
    "colors",
    "colorCountAtLeast",
    "controllerRelation",
    "tapped",
    "isAttacking",
    "isBlocking",
    "excludeSource",
    "isToken",
    "nameChosenBySource",
    "name",
    "hasCounter",
]);

/**
 * The subset a MATERIALISED effect may filter on — narrower, because the two
 * kinds have opposite evaluation models and only one of them is re-read.
 *
 * `pt-buff` is recomputed at every stat read, so a filter over a permanent's
 * MUTABLE combat/tap state answers freshly each time. `keyword-grant` is not:
 * `beginApplyingStaticEffects` (`gre/state.ts`) writes the keyword into the
 * target's `staticAbilities` ONCE, when the source or the target enters the
 * battlefield, and the only later sweep (`recomputeContinuousEffects`) re-runs
 * an effect solely when it declares `dependsOnCounters` or is a
 * `keyword-grant` carrying a `condition` — which an unconditional compiled
 * grant is not.
 *
 * So "Attacking creatures you control have double strike" evaluated at
 * materialisation time asks whether anything was attacking when the enchantment
 * entered — always no — and nothing re-asks at DECLARE_ATTACKERS. The grant is
 * inert, silently, on a card that reads as `ready`. Refused at lowering
 * instead; the `pt-buff` twins of those cards (Orcish Oriflamme) are correct
 * and stay accepted, which is exactly why the split is per-kind rather than a
 * blanket removal.
 *
 * `isToken` is held back too, for want of evidence rather than a known fault:
 * the recomputed anthem over tokens ("Creature tokens you control get +1/+1")
 * is pinned by a golden, the materialised grant over tokens is not, so it
 * stays refused until one proves a token created after the source receives it.
 * `name` is held back for the same reason: only the recomputed count over it
 * ("for each other creature named <self>") has a golden.
 */
export const MATERIALISED_FILTER_FIELDS: ReadonlySet<string> = new Set(
    [...STATIC_FILTER_FIELDS].filter(
        (field) =>
            ![
                "tapped",
                "isAttacking",
                "isBlocking",
                "isToken",
                "name",
            ].includes(field)
    )
);

/**
 * The fields the filter of a CONDITION may carry (CR 611.3a). A conditioned
 * grant is re-asked by every `recomputeContinuousEffects`, so token-ness —
 * fixed for as long as the object exists (CR 111.1) — is answered live. Combat
 * and tap state stay out: they change between two such passes.
 */
export const CONDITION_FILTER_FIELDS: ReadonlySet<string> = new Set([
    ...MATERIALISED_FILTER_FIELDS,
    "isToken",
]);

/** CR 205.4a — the whole supertype vocabulary, materialised per predicate call. */
const SUPERTYPES: readonly CardSupertype[] = [
    "Basic",
    "Legendary",
    "Snow",
    "World",
];

/**
 * What a compiled cost modifier applies to (CR 601.2f).
 *
 * A spell is not a permanent, so `PermanentFilter` is the wrong vocabulary: it
 * would offer `tapped` and `isAttacking` for an object on the stack. This is
 * the subset that means something about a spell — its types, its subtypes, its
 * colours, and whose it is — and nothing else.
 */
export interface CompiledSpellFilter {
    readonly types?: readonly CardType[];
    readonly subtypes?: readonly string[];
    readonly colors?: readonly Color[];
    /** "noncreature spells" (CR 601.2f): none of these card types. */
    readonly excludeTypes?: readonly CardType[];
    /** CR 601.2f — "spells you cast" / "spells your opponents cast". */
    readonly controller?: "you" | "opponents";
}

/**
 * WHICH permanents a set-scoped descriptor applies to (CR 611.3a — "whatever
 * its text indicates").
 *
 * Two answers, as a real XOR: a `filter` over the battlefield ("Creatures you
 * control"), or `appliesTo: "host"` — the ONE permanent the source is attached
 * to (CR 303.4b: "The object or player an Aura is attached to is called
 * enchanted"). The host is not a filter over characteristics at all: it is an
 * identity read off the source's `attachedTo`, which is why it is its own arm
 * rather than a `PermanentFilter` field no other consumer could honour. It
 * rebuilds into `AURA_AFFECTS_HOST`, the predicate every hand-written Aura
 * declares, so a compiled Aura and a hand-written one are the same object.
 */
export type CompiledStaticScope =
    | { readonly filter: PermanentFilter; readonly appliesTo?: never }
    | { readonly appliesTo: "host"; readonly filter?: never }
    /** CR 201.5 — "This creature gets …": the permanent itself. */
    | { readonly appliesTo: "self"; readonly filter?: never }
    /** CR 607.2d — "All creatures of the chosen type": every creature with
     *  the creature type the SOURCE chose as it entered (`chosenSubtypes[0]`).
     *  `youControl` — "Creatures you control of the chosen type": only those
     *  the SOURCE's current controller controls (CR 109.5). */
    | {
          readonly appliesTo: "chosen-subtype";
          readonly youControl?: true;
          readonly filter?: never;
      }
    | CompiledKickedSelfScope;

/**
 * The permanent ITSELF, gated on its own kicker (CR 702.33e/f, issue #3864) —
 * "If this creature was kicked[ with its {A} kicker], it enters with … and with
 * <keyword>" (Duskwalker, the Apocalypse Volvers).
 *
 * CR 614.1c: the ability the permanent "enters with" is part of how it enters,
 * so from that instant it is simply one of the permanent's own abilities —
 * which is what a self-scoped continuous grant models. The gate reads a fact
 * FIXED as the spell was cast (CR 601.2b) and snapshotted onto the permanent
 * the instant it entered (`wasKicked` / `kickerPayments`, `finalizeSpellResolution`),
 * and cleared on every CR 400.7 zone change, so it answers the same at every
 * re-derivation and a reanimated copy reads unkicked. It is the predicate the
 * hand-written catalogue writes as a closure (`target.id === source.id &&
 * target.wasKicked === true`), made JSON.
 *
 * Modelled as the permanent's OWN static grant, exactly as the hand-written
 * closure is — not as an effect timestamped at entry. The two part only where
 * a layer-6 ability-loss effect (Humility) is already on the battlefield, or
 * the permanent later becomes a copy of something else: there the grant goes
 * with the permanent's abilities, where a CR 613.7 timestamp would keep it.
 *
 * `kickerId` absent: any kicker paid ("if this creature was kicked"). Present:
 * that ONE kicker's payment record (CR 702.33f — "with its {1}{U} kicker").
 */
export interface CompiledKickedSelfScope {
    readonly appliesTo: "self-if-kicked";
    readonly kickerId?: string;
    readonly filter?: never;
}

/**
 * CR 611.3a — what a compiled static's "as long as" clause reads: the shared
 * `controls` condition, or a count over the SOURCE controller's graveyard
 * ("Threshold — … as long as there are seven or more cards in your
 * graveyard", CR 404.1; the count is the wire-stable `graveyard` array of the
 * layer view).
 */
export type CompiledStaticCondition =
    | CompiledControlsCondition
    | {
          readonly kind: "graveyard-count";
          readonly atLeast: number;
          /** "three or more LAND cards": only cards of one of these types
           *  count. Absent, every card does. */
          readonly types?: readonly CardType[];
          /** "three or more LESSON cards": only cards of one of these
           *  subtypes count. Absent, every card does. */
          readonly subtypes?: readonly string[];
      }
    /** Delirium (CR 207.2c) — "as long as there are four or more card types
     *  among cards in your graveyard": the count every Delirium reader shares
     *  (`countGraveyardCardTypes`). */
    | { readonly kind: "graveyard-card-types"; readonly atLeast: number }
    /** CR 611.3a / 109.5 — "as long as an opponent controls a <descriptor>":
     *  the `controls` count, over the permanents the SOURCE controller's
     *  opponents control. */
    | {
          readonly kind: "opponent-controls";
          readonly filter: PermanentFilter;
          readonly atLeast: number;
      }
    /** CR 122.1 + CR 611.3a — "as long as this creature has a conqueror
     *  counter on it": the SOURCE carries at least one counter of
     *  `counterType`. Read off the source alone, so it can gate a predicate
     *  that is never handed the board (`ability-loss`). */
    | { readonly kind: "source-has-counter"; readonly counterType: string }
    /** CR 303.4b + CR 611.3a — "As long as enchanted permanent is red or
     *  green, …": the SOURCE's host (the permanent it is attached to) matches
     *  `filter`, its colours read live (layer 5, CR 613.1e). An unattached
     *  source has no host, and the condition is false. */
    | { readonly kind: "host-matches"; readonly filter: PermanentFilter }
    /** CR 702.178a — "Max speed — <static ability>": the object has the
     *  ability only as long as its controller's speed is 4 (CR 702.179e). */
    | { readonly kind: "you-have-max-speed" }
    /** CR 702.195b — "As long as you have an enduring story, …": the SOURCE's
     *  controller has the Storied designation (`gre/enduringStory.ts`). */
    | { readonly kind: "you-have-an-enduring-story" }
    /** CR 702.109a — "As long as this permanent's dash cost was paid": the
     *  `dashed` marker the cast stamped on the stack item that became the
     *  permanent, read off the SOURCE itself. Cleared as it leaves the
     *  battlefield (CR 400.7), so a new object never carries it. */
    | { readonly kind: "dash-cost-paid" }
    /** CR 119.3 — "as long as you've lost life this turn", "as long as an
     *  opponent lost life this turn": the condition a trigger's intervening-if
     *  reads, over the same per-turn tallies. */
    | LifeChangedThisTurnCondition;

/** CR 614.1c — how many additional counters: a printed number, or that many
 *  for each opponent of the source's controller who lost life this turn. */
export type CompiledEntryCounterCount =
    | number
    | { readonly perOpponentWhoLostLifeThisTurn: number };

/**
 * CR 604.3 / 613.4a — what a characteristic-defining P/T is equal to. Every
 * member is read at each stat read, "your" being the source's CURRENT
 * controller (CR 109.5).
 */
export type CompiledCdaCount =
    | CompiledCdaTerm
    /** "its mana value" — the AFFECTED permanent's (CR 202.3). */
    | { readonly kind: "mana-value" }
    /** "the total power of the exiled cards … their total toughness": the one
     *  member whose power and toughness differ — the sums of the printed
     *  power / toughness of the cards exiled with the source (CR 607.2a). */
    | { readonly kind: "exiled-with-source-totals" }
    /** "<count> plus <count>": the terms added, an object counted by each term
     *  it answers. */
    | {
          readonly kind: "sum";
          readonly of: readonly CompiledCdaTerm[];
      };

/** One "the number of …". */
export type CompiledCdaTerm =
    /** "the number of [<type>] cards in all graveyards", or in your opponents'
     *  alone. A card of any of `types` counts; neither field counts all. */
    | {
          readonly kind: "graveyard-cards";
          readonly whose?: "opponents";
          readonly types?: readonly CardType[];
          readonly subtypes?: readonly string[];
      }
    /** "the number of [<type>[ and <type>] ]cards in your graveyard". */
    | {
          readonly kind: "controller-graveyard-cards";
          readonly types?: readonly CardType[];
          readonly subtypes?: readonly string[];
      }
    /** "the number of card types among cards in <graveyards>" (CR 205.2a). */
    | {
          readonly kind: "graveyard-card-types";
          readonly whose: "all" | "controller" | "opponents";
      }
    /** "the number of <permanents> you control": the battlefield permanents
     *  matching `filter`, whose `controllerRelation` is `"you"`. */
    | {
          readonly kind: "controlled-permanents";
          readonly filter: PermanentFilter;
      }
    /** "the number of <permanents> on the battlefield" / "your opponents
     *  control": the same count over a filter that names another set. */
    | {
          readonly kind: "battlefield-permanents";
          readonly filter: PermanentFilter;
      }
    /** "the number of cards in your hand" (CR 402.3). */
    | { readonly kind: "controller-hand-cards" }
    /** "the number of cards with flashback you own in exile": face up only — a
     *  card exiled face down has no characteristics (CR 406.3a). */
    | { readonly kind: "owned-exile-flashback-cards" };

/** CR 604.3 — a characteristic-defining size: `times` the count, `plus` a
 *  number, on the side or sides the ability defines. */
export interface CompiledCdaSize {
    readonly count: CompiledCdaCount;
    /** "power is" / "toughness is": the one side defined. Absent = both. */
    readonly defines?: "power" | "toughness";
    /** "twice <count>". */
    readonly times?: 2;
    /** "N plus <count>". */
    readonly plus?: number;
    /** "… and its toughness is equal to that number plus 1". */
    readonly toughnessPlus?: number;
}

const CDA_COUNT_KINDS: ReadonlySet<unknown> = new Set<CompiledCdaCount["kind"]>(
    [
        "graveyard-cards",
        "graveyard-card-types",
        "mana-value",
        "controlled-permanents",
        "battlefield-permanents",
        "controller-hand-cards",
        "exiled-with-source-totals",
        "controller-graveyard-cards",
        "owned-exile-flashback-cards",
        "sum",
    ]
);

/** Whether `value` names a count this module evaluates: the check a count read
 *  back from a string (a token's id) owes. */
export function isCompiledCdaCount(value: unknown): value is CompiledCdaCount {
    if (typeof value !== "object" || value === null) return false;
    const { kind, of } = value as { kind?: unknown; of?: unknown };
    if (!CDA_COUNT_KINDS.has(kind)) return false;
    return (
        kind !== "sum" || (Array.isArray(of) && of.every(isCompiledCdaCount))
    );
}

/** CR 702.179f — "where X is your speed": the speed of the source's CURRENT
 *  controller (CR 109.5), 0 for a player with no speed. */
export type CompiledControllerSpeedCount = {
    readonly kind: "controller-speed";
};

/** "[other] <permanent> you control": the battlefield permanents matching
 *  `filter`, judged from the SOURCE — `controllerRelation: "you"` reads its
 *  current controller (CR 109.5), `excludeSource` leaves it out. */
export type CompiledControlledPermanentsCount = {
    readonly kind: "controlled-permanents";
    readonly filter: PermanentFilter;
};

/**
 * CR 613.4c — what multiplies a compiled `pt-buff`'s amount ("+N/+N for each
 * …", "+X/+0, where X is your speed"). Each member is read at every stat
 * read, so the buff follows the count (CR 611.3a).
 */
export type CompiledPtBuffCount =
    /** "<type> card in your graveyard": the graveyard of the source's CURRENT
     *  controller (CR 109.5), so a stolen permanent reads its new controller's.
     *  `types` absent counts every card; `per` is how many make one ("for
     *  every seven cards", rounded down). */
    | {
          readonly kind: "controller-graveyard-cards";
          readonly types?: readonly CardType[];
          readonly subtypes?: readonly string[];
          readonly per?: number;
      }
    | CompiledControlledPermanentsCount
    | CompiledControllerSpeedCount
    /** CR 122.1 — "for each <kind> counter on <this permanent>": the counters
     *  of one named kind on the SOURCE, read live, so the bonus follows the
     *  tally as counters come and go. */
    | {
          readonly kind: "source-counters";
          readonly counterType: string;
      }
    /** Every other set a characteristic-defining size counts: the one static
     *  counted set, read live in either position. */
    | Exclude<
          CompiledCdaTerm,
          {
              readonly kind:
                  | "controller-graveyard-cards"
                  | "controlled-permanents";
          }
      >;

/** The continuous static effects the compiler can emit (CR 611). Closed.
 *
 *  Every member's `kind` is the kind of the `StaticEffect` it rebuilds into —
 *  `cards/registry.ts`'s layer prechecks read the descriptor's `kind` as that
 *  answer, so a descriptor whose kind named something else would drop its
 *  card out of a layer walk silently. */
export type CompiledStaticEffect =
    /** CR 606.3 — already the engine's own effect, returned unchanged. */
    | StaticLoyaltyActivationAllowance
    /** CR 613.4c layer 7c — "<filter> get +N/+N" / "Enchanted creature gets
     *  +N/+N". */
    | ({
          readonly kind: "pt-buff";
          readonly power: number;
          readonly toughness: number;
          /** CR 611.3a — "… as long as you control a <descriptor>": the buff
           *  exists only while the SOURCE's controller controls a match. The
           *  same JSON condition a compiled trigger's intervening-if carries
           *  (`CompiledControlsCondition`), read here off the layer view. */
          readonly condition?: CompiledStaticCondition;
          /** CR 613.4c — "+N/+N for each …": `power` and `toughness` are the
           *  amount PER counted object. */
          readonly count?: CompiledPtBuffCount;
      } & CompiledStaticScope)
    /** CR 613.4b sublayer 7b — "<filter> have base power and toughness N/N",
     *  or each equal to the AFFECTED permanent's mana value (`count`, CR
     *  202.3): Opalescence's "base power and base toughness each equal to its
     *  mana value". */
    | ({
          readonly kind: "pt-set";
          readonly power: number;
          readonly toughness: number;
          readonly count?: undefined;
      } & CompiledStaticScope)
    /** CR 613.4b — one half alone: "Creatures your opponents control have base
     *  toughness 1" sets toughness and leaves base power as it is. */
    | ({
          readonly kind: "pt-set";
          readonly power?: undefined;
          readonly toughness: number;
          readonly count?: undefined;
      } & CompiledStaticScope)
    | ({
          readonly kind: "pt-set";
          readonly count: { readonly kind: "mana-value" };
          readonly power?: undefined;
          readonly toughness?: undefined;
      } & CompiledStaticScope)
    /** CR 604.3 / 613.4a layer 7a — a characteristic-defining P/T equal to
     *  `count` ("Terravore's power and toughness are each equal to …"). */
    | ({
          readonly kind: "pt-cda";
      } & CompiledCdaSize &
          CompiledStaticScope)
    /** CR 613.1d layer 4 — "<filter> is a creature in addition to its other
     *  types". */
    | ({
          readonly kind: "type-add";
          readonly types: readonly CardType[];
      } & CompiledStaticScope)
    /** CR 613.1d layer 4 — "<lands> are every basic land type in addition to
     *  their other types": subtypes ADDED to the existing ones (CR 205.1b). */
    | ({
          readonly kind: "subtype-add";
          readonly subtypes: readonly string[];
      } & CompiledStaticScope)
    /** CR 305.7 layer 4 — "Enchanted land is an Island": the land's land
     *  types are REPLACED by `subtypes` (the fixed-output form of
     *  `StaticSubtypeSet`, Blood Moon's). The rules-text strip CR 305.7 also
     *  demands is a separate `ability-loss` descriptor beside it, as the
     *  hand-written catalogue writes it. */
    | ({
          readonly kind: "subtype-set";
          readonly subtypes: readonly string[];
          /** CR 205.1a — replace this family's subtypes only. Absent on a
           *  land-type set, which the engine reads off the card type. */
          readonly family?: SubtypeSetFamily;
          /** CR 611.3a — "As long as …, nonbasic lands are Mountains". */
          readonly condition?: CompiledStaticCondition;
      } & CompiledStaticScope)
    /** CR 205.1a layer 4 — "Enchanted permanent is a … artifact": the card
     *  types the new ones replace. */
    | {
          readonly kind: "type-remove";
          readonly appliesTo: "host";
          readonly types: readonly CardType[];
      }
    /** CR 105.3 layer 5 — "is a blue Frog": the colours are REPLACED. An empty
     *  list is "colorless". */
    | ({
          readonly kind: "color-set";
          readonly colors: readonly Color[];
      } & CompiledStaticScope)
    /** CR 105.3 / 109.2a / 109.2b layer 5 — "All cards that aren't on the
     *  battlefield, spells, and permanents are colorless": the set reaches
     *  every object in every zone (`StaticColorSet.affectsEveryZone`). */
    | {
          readonly kind: "color-set";
          readonly colors: readonly Color[];
          readonly appliesTo: "every-object";
          readonly filter?: never;
      }
    /** CR 609.4b — "<You|Players> may spend mana as though it were mana of
     *  any color": the engine's battlefield `mana-substitution` at a breadth,
     *  unscoped. Pure data, rebuilt field by field. */
    | {
          readonly kind: "mana-substitution";
          readonly breadth: ManaSubstitutionBreadth;
          readonly grantee?: "each-player";
      }
    /** CR 105.3 layer 5 — "in addition to its other colors and types". */
    | ({
          readonly kind: "color-grant";
          readonly colors: readonly Color[];
      } & CompiledStaticScope)
    /** CR 702.151b — the Reconfigure line's "stop being a creature until it
     *  becomes unattached": the permanent removes its own type while attached,
     *  re-read at every layer-4 derivation. */
    | {
          readonly kind: "type-remove";
          readonly appliesTo: "self-while-attached";
          readonly types: readonly CardType[];
      }
    /** CR 613.1f layer 6 — "<filter> lose all abilities". `condition` gates
     *  it (CR 611.3a) and must be one read off the source alone: the engine
     *  hands the loss's predicate no board. */
    | ({
          readonly kind: "ability-loss";
          readonly condition?: Extract<
              CompiledStaticCondition,
              { kind: "source-has-counter" }
          >;
      } & CompiledStaticScope)
    /** CR 613.1f layer 6 — "<filter> have <keyword>" / "Enchanted creature
     *  has <keyword>". */
    | ({
          readonly kind: "keyword-grant";
          readonly keyword: string;
          /** CR 113.6b — "As long as <self> is in your graveyard, …": the
           *  grant's source functions from its owner's graveyard. */
          readonly zone?: "graveyard";
          /** CR 611.3a — "… and you control a <descriptor>". */
          readonly condition?: CompiledStaticCondition;
      } & CompiledStaticScope)
    /** CR 613.1f layer 6 — an ability-removing effect: "Equipped creature
     *  gets +10/+10 and loses flying". The host only: the one scope a
     *  compiled "loses <keyword>" sentence names. Rebuilt into the same
     *  `keyword-remove` static the hand-written catalogue declares
     *  (Earthbind), tracked through `removedKeywords`. */
    | {
          readonly kind: "keyword-remove";
          readonly appliesTo: "host";
          readonly keyword: string;
      }
    /** CR 613.1b layer 2 — "You control enchanted creature." The host only:
     *  no printed control-change sentence names a SET this way. */
    | { readonly kind: "control-change"; readonly appliesTo: "host" }
    /**
     * CR 613.1f / 113.1a layer 6 — 'Enchanted creature has "<ability>"', or
     * over a set, 'Lands with the chosen name have "{T}: Add {C}."' (a
     * `filter` scope, re-read at every layer-6 derivation). The granted
     * ability itself is JSON already (an `ActivatedAbility` on the card's own
     * `grantTemplates[]`, read by id), so the descriptor carries only the
     * recipient half.
     */
    | ({
          readonly kind: "activated-grant";
          readonly abilityId: string;
      } & CompiledStaticScope)
    /**
     * CR 613.1f / 113.1a layer 6 — the TRIGGERED-ability twin of
     * `activated-grant` above: 'Enchanted creature has "<triggered
     * ability>"' or the kicked entry rider's '… and with "<triggered
     * ability>"' (CR 614.1c, Necravolver). `abilityId` names an entry on the
     * granting card's `triggerGrantDescriptors[]`, rebuilt into
     * `triggeredGrantTemplates[]` at the same expander seam.
     */
    | ({
          readonly kind: "triggered-grant";
          readonly abilityId: string;
          /** CR 611.3a — "As long as enchanted permanent is red or green,
           *  it has '…'". */
          readonly condition?: CompiledStaticCondition;
      } & CompiledStaticScope)
    /**
     * CR 508.1c — "Enchanted creature can't attack." / CR 509.1b — "…can't
     * block." Unconditional, so the rebuilt predicate is a constant `false`.
     *
     * No scope field, and deliberately: the engine collects these from a
     * creature's OWN definition and from every permanent ATTACHED to it
     * (`collectAttackRestrictions` / `collectBlockRestrictions`,
     * `gre/combat.ts`), so the host is the only creature an Aura's copy can
     * ever restrict. A scope field here would be a claim the engine does not
     * read. The compiler emits one only on an Aura (`oracle/lower.ts`).
     */
    | {
          readonly kind: "attack-restriction" | "block-restriction";
          readonly id: string;
          readonly oracleText: string;
          /** CR 509.1b — `block-restriction` only: "can't block unless you
           *  control more creatures than attacking player". The rebuilt
           *  predicate compares the creature counts of the blocker's and the
           *  attacker's controllers; absent: unconditional. */
          readonly unlessControlMoreCreatures?: true;
          /** CR 509.1b — `block-restriction` only: "can block only creatures
           *  with flying". The block is legal only when the attacker matches;
           *  carried onto the effect as data (no closure), so Guard C
           *  compares it (issue #3315). Exclusive with `unlessControlMoreCreatures`. */
          readonly onlyAgainst?: CombatCounterpartFilter;
          /** CR 509.1b — `block-restriction` only: "can't be blocked by blue
           *  creatures". The restriction is on the creature AS an attacker
           *  (`side: "attacker"`) and the block is legal only when the blocker
           *  does NOT match; carried onto the effect as data. Exclusive with
           *  the two fields above. */
          readonly neverAgainst?: CombatCounterpartFilter;
          /** CR 509.1b — `block-restriction` only: "can't be blocked except
           *  by creatures with flying". The restriction is on the creature AS
           *  an attacker (`side: "attacker"`) and the block is legal only when
           *  the blocker DOES match; carried onto the effect as data.
           *  Exclusive with the three fields above. */
          readonly onlyBlockedBy?: CombatCounterpartFilter;
          /** CR 508.1c — "can't attack unless <condition>": the attack is
           *  legal only while the condition holds. Absent = unconditional.
           *  Attack side only. */
          readonly unless?: CompiledAttackCondition;
      }
    /** CR 508.1d — "This creature attacks each combat if able": the source's
     *  own printed requirement, rebuilt into the engine's `attack-requirement`
     *  (`hasAttackRequirement`, `gre/combat.ts`). */
    | {
          readonly kind: "attack-requirement";
          readonly id: string;
          readonly oracleText: string;
          /** CR 611.3a — required only while the condition holds. */
          readonly condition?: CompiledStaticCondition;
      }
    /**
     * CR 601.3a / 201.2a — "Spells with the chosen name can't be cast": the
     * source's `chosenName` (the as-enters `name` choice, CR 614.12a) locks
     * every spell bearing that name, for every caster. Read-time, like the
     * hand-written `cast-restriction` it rebuilds into.
     *
     * CR 601.3 / 102.1 — `opponentsDuringControllersTurn` replaces the name
     * lock with "Your opponents can't cast spells during your turn": every
     * spell, cast by an opponent of the source's controller, while that
     * controller is the active player.
     *
     * CR 601.3 — `maxSpellsEachTurn` replaces it with "Each player can't cast
     * more than N spells each turn": every caster whose
     * `PlayerState.spellsCastThisTurn` already reached N, whoever controls the
     * source. `controllerOnly` narrows that cap to the source's controller
     * ("You can't cast more than one spell each turn", CR 109.5). `spells`
     * narrows it to one card-type class ("noncreature spell", CR 205.2b): only
     * such spells count, and only such spells are forbidden.
     *
     * CR 601.3 — `manaValueLock` replaces it with "<casters> can't cast
     * <class> spells with mana value <bound>": whose spells, the class by card
     * type, and a bound that is a printed number or the caster's own live land
     * count. Rebuilds into the engine's `cast-mana-value-lock`.
     */
    | {
          readonly kind: "cast-restriction";
          readonly id: string;
          readonly oracleText: string;
          readonly opponentsDuringControllersTurn?: true;
          readonly maxSpellsEachTurn?: number;
          readonly controllerOnly?: true;
          readonly spells?: CastCountCapSpellFilter;
          /** CR 601.3 + CR 105.2 — "Players can't cast spells that share a
           *  color with the spell most recently cast this turn": rebuilds
           *  into the engine's `cast-shared-color-lock`. */
          readonly sharesColorWithLastSpellCast?: true;
          readonly manaValueLock?: {
              readonly casters: "any" | "opponent";
              /** CR 205.2a — "noncreature spells": the one card type the
               *  locked class excludes. */
              readonly excludeType: CardType;
              readonly bound: CastManaValueBound;
          };
      }
    /**
     * CR 121.2b — "Each player can't draw more than N cards each turn" /
     * "Each opponent can't …": rebuilds into the engine's `draw-count-cap`,
     * read at the draw seam (`gre/drawCaps.ts`).
     */
    | {
          readonly kind: "draw-count-cap";
          readonly id: string;
          readonly oracleText: string;
          readonly players: "any" | "opponent";
          readonly max: number;
      }
    /**
     * CR 701.6a + CR 101.2 — "[<class>] spells [you control] can't be
     * countered". Rebuilds into the engine's `spell-counter-immunity`, read at
     * the one counter choke point (`gre/spellCounterImmunity.ts`). `spells`
     * absent: every spell. The class carries no `controller`: whose spells they
     * are is `controlledBy`.
     */
    | {
          readonly kind: "spell-counter-immunity";
          readonly id: string;
          readonly oracleText: string;
          readonly spells?: Omit<CompiledSpellFilter, "controller">;
          readonly controlledBy: "any-player" | "controller";
      }
    /**
     * CR 601.3 + CR 307.1 — "Each opponent can cast spells only any time they
     * could cast a sorcery": every opponent of the source's controller is held
     * to sorcery timing for every spell. Rebuilds into the engine's
     * `cast-timing-lock`, read by `castTimingBaseLegal` (`gre/rules.ts`).
     */
    | {
          readonly kind: "cast-timing-lock";
          readonly id: string;
          readonly oracleText: string;
      }
    /**
     * CR 502.3 — an untap-step lock: "Islands don't untap during their
     * controllers' untap steps", "Players skip their untap steps", "players
     * can't untap more than one land during their untap steps". Rebuilds into
     * the engine's `untap-restriction` (the `untapRestriction` factory), which
     * `untapStep` (`gre/phases.ts`) reads: `maxUntap` is how many matching
     * permanents the active player may untap (0 = none).
     *
     * `condition` and `dynamicMatch` of the engine effect are closures, so the
     * two a printed line can ask for are named here instead:
     *  - `whileSourceUntapped` — CR 611.3a, "As long as this artifact is
     *    untapped, …" (Winter Orb): the lock exists only while the SOURCE is
     *    untapped;
     *  - `nonManaActivatedAbility` — CR 605.1a, "each land with an activated
     *    ability that isn't a mana ability" (Tsabo's Web): narrows `filter` to
     *    permanents whose definition has such an ability.
     */
    | {
          readonly kind: "untap-restriction";
          readonly id: string;
          readonly oracleText: string;
          readonly filter: PermanentFilter;
          readonly maxUntap: number;
          readonly whileSourceUntapped?: true;
          readonly nonManaActivatedAbility?: true;
          /** CR 614.10 — "Players skip their untap steps": the step itself is
           *  skipped, not just the untapping. */
          readonly skipsStep?: true;
      }
    /**
     * CR 614.1d — "Artifacts and lands enter tapped": a replacement effect on
     * every matching permanent entering the battlefield, whoever controls it.
     * Rebuilds into the engine's `enters-tapped-restriction`, whose
     * `forcesTapped` is the filter evaluated against the entering permanent.
     */
    | {
          readonly kind: "enters-tapped-restriction";
          readonly id: string;
          readonly oracleText: string;
          readonly filter: PermanentFilter;
      }
    /**
     * CR 614.1d / 616.1 — "Lands you control enter untapped": a replacement
     * effect on every matching permanent entering the battlefield. Rebuilds
     * into the engine's `enters-untapped-replacement`, whose `forcesUntapped`
     * is the filter evaluated against the entering permanent (the filter's
     * `controllerRelation` reads "you" against the source's controller).
     */
    | {
          readonly kind: "enters-untapped-replacement";
          readonly id: string;
          readonly oracleText: string;
          readonly filter: PermanentFilter;
      }
    /**
     * CR 614.1c — "Other creatures you control enter with an additional +1/+1
     * counter on them[ for each opponent who lost life this turn]": rebuilds
     * into the engine's `additional-entry-counters`, whose `applies` is the
     * filter evaluated against the entering permanent.
     */
    | {
          readonly kind: "additional-entry-counters";
          readonly id: string;
          readonly oracleText: string;
          readonly filter: PermanentFilter;
          readonly counterType: string;
          readonly count: CompiledEntryCounterCount;
          readonly condition?: CompiledStaticCondition;
      }
    /** CR 601.2f — "<spells> cost {N} more/less to cast", or (CR 602.2b)
     *  "Activated abilities of <permanents> cost {N} more to activate". */
    | ({
          readonly kind: "cost-modifier";
          /** Mana added to the cost, spelled as `reduction` is. Exclusive with
           *  it. */
          readonly increase?: number | ManaCost;
          /** Mana removed from the cost: a bare number is generic, a `ManaCost`
           *  carries the coloured amounts too (CR 118.7a-c). Exclusive with
           *  `increase`. */
          readonly reduction?: number | ManaCost;
          /** CR 601.2i — "the first <type> spell you cast each turn" (the
           *  engine field of the same name). */
          readonly onlyAnnouncersNthSpellThisTurn?: {
              readonly nth: number;
              readonly types?: readonly CardType[];
          };
          /** CR 601.2f — "except during its controller's turn" (the engine
           *  field of the same name). */
          readonly onlyOutsideAnnouncersTurn?: true;
          /** CR 601.2a — "from anywhere other than your hand" (the engine
           *  field of the same name). */
          readonly onlyOutsideAnnouncersHand?: true;
          /** CR 611.3a — the modifier exists only while the condition holds
           *  ("Max speed — Spells you cast cost {1} less to cast", CR
           *  702.178a). */
          readonly condition?: CompiledStaticCondition;
          /** What `reduction` is taken once PER: a point of the source
           *  controller's speed ("{X} less, where X is your speed", CR
           *  702.179f), or a permanent they control ("for each …"). */
          readonly count?:
              | CompiledControllerSpeedCount
              | CompiledControlledPermanentsCount;
      } & (
          | {
                readonly spells: CompiledSpellFilter;
                readonly abilities?: never;
            }
          | {
                /** CR 602.2b — the SOURCES whose activated abilities the
                 *  modifier applies to, read as permanents. */
                readonly abilities: PermanentFilter;
                readonly spells?: never;
            }
      ))
    /**
     * CR 508.1d / 508.1h — "<creatures> can't attack you unless their
     * controller pays {N} for each creature they control that's attacking
     * you" (Ghostly Prison, Elephant Grass). The collector scopes it to
     * attacks on the source's controller; `attackers` filters which creatures
     * are taxed.
     */
    | {
          readonly kind: "attack-mana-tax";
          readonly id: string;
          readonly oracleText: string;
          readonly attackers: PermanentFilter;
          /** Generic mana charged per taxed attacker. */
          readonly perAttacker: number;
      }
    /**
     * CR 508.1c — "<creatures> can't attack you" (Elephant Grass): a
     * battlefield-scanned `global-attack-restriction` whose predicate forbids
     * the creatures `attackers` selects when they belong to someone other than
     * the source's controller — the player the clause calls "you".
     */
    | {
          readonly kind: "attack-prohibition";
          readonly id: string;
          readonly oracleText: string;
          readonly attackers: PermanentFilter;
      }
    /**
     * CR 601.3 / 118.9 — "<grantee> may cast <class> spells [without paying
     * their mana costs] [as though they had flash]" (issue #3268).
     *
     * The one member that is its own engine effect verbatim rather than a
     * descriptor OF one, and the reason is the reason this module exists said
     * backwards: `StaticCastPermission` carries no predicate at all. Its
     * `filter` is a declarative `EffectCardFilter` read by
     * `handCardMatchesFilter` at cast time (`gre/castPermissions.ts`), so
     * there is nothing to rebuild and nothing a JSON emitter has to leave
     * behind. Re-declaring the same six fields here would only create a shape
     * that could drift from the one the engine reads.
     */
    | StaticCastPermission
    /**
     * CR 601.2c — "While an opponent is choosing targets …, that player must
     * choose at least one <type> on the battlefield if able". The second
     * member that is the engine's own effect verbatim, for the same reason as
     * `StaticCastPermission` above: `StaticTargetChoiceRequirement` is
     * declarative (a `PermanentFilter` matched by `matchesPermanentFilter`,
     * read live by `gre/targetChoiceRequirements.ts`), so it carries no
     * predicate a JSON emitter would have to leave behind.
     */
    | StaticTargetChoiceRequirement
    /**
     * CR 702.18a / 115.1 — "You have shroud": the third member that is the
     * engine's own effect verbatim. `StaticPlayerGuard` is read live by
     * `playerHasShroud` (`gre/permanentGuard.ts`) and carries no predicate —
     * only an id and a boolean — so there is nothing to rebuild.
     */
    | StaticPlayerGuard
    /**
     * CR 119.7 / 611.3a — "Players can't gain life": the engine's own effect
     * verbatim, by the same argument. `StaticPlayerRestriction` names a rule
     * and a holder, read live by `playerIsRestricted`
     * (`gre/staticPlayerRestrictions.ts`), with no predicate to rebuild.
     */
    | StaticPlayerRestriction
    /**
     * CR 615.12 / 611.3a — "Damage can't be prevented": the engine's own
     * effect verbatim, by the same argument. `StaticDamageUnpreventable`
     * carries only an id, read live by `isDamageUnpreventableThisTurn`
     * (`gre/state.ts`), with no predicate to rebuild.
     */
    | StaticDamageUnpreventable
    /**
     * CR 704.5j — "The 'legend rule' doesn't apply to creatures you control":
     * a declarative `PermanentFilter`, so the descriptor IS the engine's effect
     * verbatim.
     */
    | StaticLegendRuleExemption
    /**
     * CR 701.43d — "You may exert this creature as it attacks": the engine's
     * own effect verbatim, self-scoped and with no predicate to rebuild.
     */
    | StaticMayExertAsAttacks
    /**
     * CR 602.5 / 605.1a — "Activated abilities of <permanents> can't be
     * activated": the fourth member that is the engine's own effect verbatim.
     * `StaticActivationRestriction` is a declarative `PermanentFilter` read
     * live by `activationRestrictionViolation`, with no predicate to rebuild.
     */
    | StaticActivationRestriction
    /**
     * CR 402.2 / 514.1 — "You have / Players have no maximum hand size": the
     * fifth member that is the engine's own effect verbatim. A
     * `StaticHandSizeOverride` is a value and a scope read at cleanup by
     * `effectiveMaxHandSize` (`gre/phases.ts`), with no predicate to rebuild.
     */
    | StaticHandSizeOverride
    /**
     * CR 603.2 — "<objects> entering [or dying] don't cause abilities to
     * trigger": the sixth member that is the engine's own effect verbatim. A
     * `StaticTriggerSuppression` is a declarative `PermanentFilter` and an
     * event list read by `withoutSuppressedTriggerEvents`, with no predicate
     * to rebuild.
     */
    | StaticTriggerSuppression;

/**
 * One descriptor's filter as a live predicate.
 *
 * The `MatchablePermanent` is assembled from the view rather than passed
 * through, because the two shapes name the same facts differently
 * (`isTapped` / `tapped`) and because two of them — colours and supertypes —
 * are only reachable through the context. `staticAbilities` is `[]` and stays
 * `[]`: the view has none, and a filter that would read it is refused at
 * lowering time (see the header).
 */
/**
 * CR 611.3a / 109.5 — "as long as you control a <descriptor>", read off the
 * layer view: at least `atLeast` permanents on the SOURCE controller's
 * battlefield match, through the same `filterMatches` (live colours via
 * `ctx.getColors`) every compiled static predicate uses.
 */
function staticConditionHolds(
    condition: CompiledStaticCondition,
    source: PermanentView,
    state: StaticEffectStateView,
    ctx: StaticEffectContext
): boolean {
    if (condition.kind === "graveyard-count") {
        return (
            countControllerGraveyardCards(condition, source, state) >=
            condition.atLeast
        );
    }
    if (condition.kind === "graveyard-card-types") {
        return (
            countGraveyardCardTypes(controllerGraveyard(source, state)) >=
            condition.atLeast
        );
    }
    if (condition.kind === "source-has-counter") {
        return sourceHasCounter(source, condition.counterType);
    }
    if (condition.kind === "host-matches") {
        const host = hostOf(source, state);
        return (
            host !== undefined &&
            filterMatches(condition.filter, host, source, ctx, state)
        );
    }
    if (condition.kind === "you-have-max-speed") {
        const controller = state.players.find(
            (p) => p.id === source.controllerId
        );
        return controller !== undefined && hasMaxSpeed(controller);
    }
    if (condition.kind === "you-have-an-enduring-story") {
        return hasEnduringStory(state, source.controllerId);
    }
    if (condition.kind === "dash-cost-paid") {
        return source.dashed === true;
    }
    if (condition.kind === "life-changed-this-turn") {
        return lifeChangedThisTurn(condition, source.controllerId, state);
    }
    if (condition.kind === "opponent-controls") {
        let matched = 0;
        const playerList = state.players;
        for (let i = 0; i < playerList.length; i++) {
            const player = playerList[i];
            const permanentList = player.battlefield;
            for (let j = 0; j < permanentList.length; j++) {
                const permanent = permanentList[j];
                if (permanent.controllerId === source.controllerId) continue;
                if (
                    !filterMatches(
                        condition.filter,
                        permanent,
                        source,
                        ctx,
                        state
                    )
                )
                    continue;
                matched += 1;
                if (matched >= condition.atLeast) return true;
            }
        }
        return false;
    }
    return controlsHolds(condition, source, state, ctx);
}

export function controlsHolds(
    condition: CompiledControlsCondition,
    source: PermanentView,
    state: StaticEffectStateView,
    ctx: StaticEffectContext
): boolean {
    // CR 614.1d — an `atMost` bound stops counting one past it: by then the
    // condition is already false.
    const cap =
        "atMost" in condition ? condition.atMost + 1 : condition.atLeast;
    let matched = 0;
    const playerList = state.players;
    for (let i = 0; i < playerList.length; i++) {
        const player = playerList[i];
        const permanentList = player.battlefield;
        for (let j = 0; j < permanentList.length; j++) {
            const permanent = permanentList[j];
            if (matched >= cap) break;
            if (permanent.controllerId !== source.controllerId) continue;
            if (!filterMatches(condition.filter, permanent, source, ctx, state))
                continue;
            matched += 1;
        }
    }
    return "atMost" in condition
        ? matched <= condition.atMost
        : matched >= condition.atLeast;
}

function filterMatches(
    filter: PermanentFilter,
    target: PermanentView,
    source: PermanentView,
    ctx: StaticEffectContext,
    /** The board, for the one field the target's view cannot answer:
     *  `equipped` (CR 301.5a — the attachment lives on the Equipment). A
     *  reader with no board leaves it unanswered, and the matcher fails
     *  closed. */
    state?: StaticEffectStateView
): boolean {
    return matchesPermanentFilter(
        {
            ...(state !== undefined && permanentFilterReadsEquipped(filter)
                ? { equipped: isEquippedOnBoard(state, target.id) }
                : {}),
            // CR 201.2 — the name the permanent has now, a copy's included.
            ...(filter.name !== undefined ? { name: ctx.getName(target) } : {}),
            id: target.id,
            types: target.types,
            subtypes: target.subtypes,
            supertypes: SUPERTYPES.filter((s) => ctx.hasSupertype(target, s)),
            staticAbilities: [],
            controllerId: target.controllerId,
            isToken: target.isToken,
            power: target.power,
            toughness: target.toughness,
            colors: ctx.getColors(target),
            isTapped: target.isTapped,
            isAttacking: target.isAttacking,
            isBlocking: target.isBlocking,
            // CR 122.1 — "with a +1/+1 counter on it".
            counters: target.counters,
        },
        filter,
        {
            selfInstanceId: source.id,
            selfControllerId: source.controllerId,
            // CR 607.2d / 709.4a — "with the chosen name": the source's
            // remembered name, matched on the target through the static
            // context's own name reader.
            ...(source.chosenName !== undefined
                ? {
                      selfChosenName: source.chosenName,
                      hasName: (_card, name) => ctx.hasChosenName(target, name),
                  }
                : {}),
        }
    );
}

/**
 * A spell filter as a live predicate (CR 601.2f).
 *
 * `card` is the SPELL — the object on the stack whose cost is being computed —
 * and `effectSource` is the permanent carrying the modifier, which is what
 * "you cast" is relative to (CR 109.5). An absent `effectSource` with a
 * controller clause fails CLOSED: without a source there is no "you", and a
 * modifier that taxed every player because it could not tell them apart is
 * strictly worse than one that taxes nobody.
 */
function spellMatches(
    spells: CompiledSpellFilter,
    card: PermanentView,
    ctx: StaticEffectContext,
    effectSource: PermanentView | undefined,
    announcerId: string | undefined
): boolean {
    if (spells.types !== undefined) {
        if (!spells.types.some((t) => card.types.includes(t))) return false;
    }
    if (spells.subtypes !== undefined) {
        if (!spells.subtypes.some((s) => card.subtypes.includes(s)))
            return false;
    }
    if (spells.colors !== undefined) {
        const colors = ctx.getColors(card);
        if (!spells.colors.some((c) => colors.includes(c))) return false;
    }
    if (spells.excludeTypes !== undefined) {
        if (spells.excludeTypes.some((t) => card.types.includes(t)))
            return false;
    }
    if (spells.controller !== undefined) {
        if (effectSource === undefined) return false;
        // CR 601.2a — a spell's controller is its caster; `card.controllerId`
        // still names the zone owner for a cross-player exile cast.
        const same =
            (announcerId ?? card.controllerId) === effectSource.controllerId;
        if (spells.controller === "you" ? !same : same) return false;
    }
    return true;
}

/** The engine's `SpellFilter` of a compiled class of spells: same fields, its
 *  own arrays. */
function engineSpellFilter(
    spells: Omit<CompiledSpellFilter, "controller">
): SpellFilter {
    return {
        ...(spells.types !== undefined ? { types: [...spells.types] } : {}),
        ...(spells.subtypes !== undefined
            ? { subtypes: [...spells.subtypes] }
            : {}),
        ...(spells.colors !== undefined ? { colors: [...spells.colors] } : {}),
        ...(spells.excludeTypes !== undefined
            ? { excludeTypes: [...spells.excludeTypes] }
            : {}),
    };
}

/** CR 604.3 — the battlefield permanents matching `filter`, judged from the
 *  SOURCE (its controller answers `controllerRelation`, CR 109.5). Every
 *  player's battlefield is walked: the filter, not the array, says whose. */
function countMatchingPermanents(
    filter: PermanentFilter,
    source: PermanentView,
    state: StaticEffectStateView,
    ctx: StaticEffectContext
): number {
    let n = 0;
    const players = state.players;
    for (let i = 0; i < players.length; i++) {
        const battlefield = players[i].battlefield;
        for (let j = 0; j < battlefield.length; j++)
            if (filterMatches(filter, battlefield[j], source, ctx, state)) n++;
    }
    return n;
}

/** CR 509.1b — creatures the controller of `permanent` controls right now. */
function countCreaturesControlledBy(
    state: StaticEffectStateView,
    permanent: PermanentView
): number {
    const controller = state.players.find(
        (p) => p.id === permanent.controllerId
    );
    return (
        controller?.battlefield.filter((c) => c.types.includes("Creature"))
            .length ?? 0
    );
}

/** CR 118.7a — a generic-only cost delta, as the engine's `ManaCost`. */
function generic(amount: number): ManaCost {
    return { X: amount };
}

/** A printed amount as mana: a bare number is generic. */
function asMana(amount: number | ManaCost): ManaCost {
    return typeof amount === "number" ? generic(amount) : amount;
}

/** CR 601.2f — a cost modifier's reduction in the engine's own shape: flat, or
 *  once per unit of its count. */
function countedReduction(
    amount: ManaCost,
    count:
        | CompiledControllerSpeedCount
        | CompiledControlledPermanentsCount
        | undefined
): CostReductionAmount {
    if (count === undefined) return amount;
    return count.kind === "controller-speed"
        ? { perCount: amount, countMode: "speed" }
        : { perCount: amount, countFilter: count.filter };
}

/** CR 702.179f — the speed of `source`'s current controller (CR 109.5), 0 for
 *  a player with no speed. */
function controllerSpeed(
    source: PermanentView,
    state: StaticEffectStateView
): number {
    const controller = state.players.find((p) => p.id === source.controllerId);
    return controller === undefined ? 0 : speedOf(controller);
}

/** A descriptor's condition as the `condition` its effect declares, or
 *  nothing when it has none. */
function conditionOf(condition: CompiledStaticCondition | undefined): {
    condition?: (
        source: PermanentView,
        state: StaticEffectStateView,
        ctx: StaticEffectContext
    ) => boolean;
} {
    if (condition === undefined) return {};
    return {
        condition: (source, state, ctx) =>
            staticConditionHolds(condition, source, state, ctx),
    };
}

/** CR 303.4b — the permanent `source` is attached to, if it is on the
 *  battlefield. */
function hostOf(
    source: PermanentView,
    state: StaticEffectStateView
): PermanentView | undefined {
    const hostId = source.attachedTo;
    if (hostId === undefined) return undefined;
    const playerList = state.players;
    for (let i = 0; i < playerList.length; i++) {
        const found = playerList[i].battlefield.find((c) => c.id === hostId);
        if (found !== undefined) return found;
    }
    return undefined;
}

/** CR 122.1 — whether `source` carries a counter of `counterType`. */
function sourceHasCounter(source: PermanentView, counterType: string): boolean {
    return (source.counters?.[counterType] ?? 0) > 0;
}

/** CR 404.1 — the graveyard of `source`'s controller. */
function controllerGraveyard(
    source: PermanentView,
    state: StaticEffectStateView
): StaticEffectStateView["players"][number]["graveyard"] {
    const controller = state.players.find((p) => p.id === source.controllerId);
    return controller?.graveyard ?? [];
}

/** The cards of `types` and of `subtypes` among `cards`; every card when
 *  neither is named. */
function countCardsOfKind(
    cards: StaticEffectStateView["players"][number]["graveyard"],
    {
        types,
        subtypes,
    }: {
        readonly types?: readonly CardType[];
        readonly subtypes?: readonly string[];
    }
): number {
    if (types === undefined && subtypes === undefined) return cards.length;
    return cards.filter(
        (card) =>
            (types === undefined ||
                types.some((t) => card.types.includes(t))) &&
            (subtypes === undefined ||
                subtypes.some((t) => card.subtypes?.includes(t) === true))
    ).length;
}

/** The cards of a kind in the graveyard of `source`'s controller. */
function countControllerGraveyardCards(
    counted: {
        readonly types?: readonly CardType[];
        readonly subtypes?: readonly string[];
    },
    source: PermanentView,
    state: StaticEffectStateView
): number {
    return countCardsOfKind(controllerGraveyard(source, state), counted);
}

/** The cards in every graveyard, or in those of the source controller's
 *  opponents (CR 102.2). */
function graveyardCardsOf(
    whose: "all" | "opponents",
    source: PermanentView,
    state: StaticEffectStateView
): StaticEffectStateView["players"][number]["graveyard"] {
    return state.players.flatMap((p) =>
        whose === "opponents" && p.id === source.controllerId ? [] : p.graveyard
    );
}

/** CR 702.34a / 406.3a — the face-up cards with flashback the source's
 *  controller owns in exile (a player's `exile` holds the cards they own). */
function countOwnedExileFlashbackCards(
    source: PermanentView,
    state: StaticEffectStateView
): number {
    const owner = state.players.find((p) => p.id === source.controllerId);
    return (owner?.exile ?? []).filter(
        (card) =>
            card.faceDown !== true &&
            card.faceDownBy !== "face-down-exile" &&
            (card.knownTo?.length ?? 0) === 0 &&
            typeof card.card.id === "string" &&
            printsFlashback(card.card.id)
    ).length;
}

/** CR 604.3 — one "the number of …" of a characteristic-defining P/T. */
function countCdaTerm(
    term: CompiledCdaTerm,
    source: PermanentView,
    state: StaticEffectStateView,
    ctx: StaticEffectContext
): number {
    switch (term.kind) {
        case "graveyard-cards":
            return countCardsOfKind(
                graveyardCardsOf(term.whose ?? "all", source, state),
                term
            );
        case "controller-graveyard-cards":
            return countControllerGraveyardCards(term, source, state);
        case "graveyard-card-types":
            return countGraveyardCardTypes(
                term.whose === "controller"
                    ? controllerGraveyard(source, state)
                    : graveyardCardsOf(term.whose, source, state)
            );
        case "controlled-permanents":
        case "battlefield-permanents":
            return countMatchingPermanents(term.filter, source, state, ctx);
        case "controller-hand-cards":
            return (
                state.players.find((p) => p.id === source.controllerId)?.hand
                    ?.length ?? 0
            );
        case "owned-exile-flashback-cards":
            return countOwnedExileFlashbackCards(source, state);
    }
}

/** CR 613.4c — how many times a counted `pt-buff` applies its pair. */
function ptBuffCount(
    count: CompiledPtBuffCount,
    source: PermanentView,
    state: StaticEffectStateView,
    ctx: StaticEffectContext
): number {
    switch (count.kind) {
        case "controller-speed":
            return controllerSpeed(source, state);
        case "source-counters":
            return source.counters?.[count.counterType] ?? 0;
        case "controlled-permanents":
            return countMatchingPermanents(count.filter, source, state, ctx);
        case "controller-graveyard-cards":
            return Math.floor(
                countControllerGraveyardCards(count, source, state) /
                    (count.per ?? 1)
            );
        default:
            return countCdaTerm(count, source, state, ctx);
    }
}

/**
 * CR 614.12 — one static count term as a permanent ENTERING sees it: the
 * replacement that sizes its entry counters is applied before it enters, so
 * the board is read without it, and a card coming from a graveyard is still
 * in that graveyard (the permanent counts itself when it matches). `entering`
 * is already the object it will be on the battlefield, `controllerId` the
 * player it enters under (CR 109.5); `enteringTogether` names the other
 * members of the same event the caller has already put there.
 */
export function countTermAsEntering(
    term: CompiledCdaTerm,
    entering: PermanentView,
    state: StaticEffectStateView,
    ctx: StaticEffectContext,
    opts: {
        readonly fromGraveyardOf?: string;
        readonly enteringTogether?: ReadonlySet<string>;
    }
): number {
    const ahead = (id: string): boolean =>
        id === entering.id || opts.enteringTogether?.has(id) === true;
    const before: StaticEffectStateView = {
        ...state,
        players: state.players.map((p) => ({
            ...p,
            battlefield: p.battlefield.filter((c) => !ahead(c.id)),
            graveyard:
                p.id === opts.fromGraveyardOf &&
                !p.graveyard.some((c) => c.id === entering.id)
                    ? [...p.graveyard, entering]
                    : p.graveyard,
        })),
    };
    return countCdaTerm(term, entering, before, ctx);
}

/** A compiled `pt-buff`'s amount: its literal pair, or that pair per count. */
function ptBuffAmount(
    descriptor: Extract<CompiledStaticEffect, { kind: "pt-buff" }>
): PTAmount {
    const { power, toughness, count } = descriptor;
    if (count === undefined) return { power, toughness };
    return {
        computeFor: (source, state, ctx) => {
            const n = ptBuffCount(count, source, state, ctx);
            return { power: power * n, toughness: toughness * n };
        },
    };
}

/** A descriptor's scope as the `applies` predicate its effect declares. */
function scopePredicate(
    scope: CompiledStaticScope
): StaticKeywordGrant["applies"] {
    if (scope.appliesTo === "host") return AURA_AFFECTS_HOST;
    if (scope.appliesTo === "self")
        return (target, source) => target.id === source.id;
    if (scope.appliesTo === "chosen-subtype")
        return (target, source, ctx) => {
            const chosen = source.chosenSubtypes?.[0];
            return (
                chosen !== undefined &&
                (scope.youControl !== true ||
                    target.controllerId === source.controllerId) &&
                ctx.isCreature(target) &&
                ctx.hasSubtype(target, chosen)
            );
        };
    if (scope.appliesTo === "self-if-kicked") {
        const kickerId = scope.kickerId;
        return (target, source) =>
            target.id === source.id &&
            (kickerId === undefined
                ? target.wasKicked === true
                : (target.kickerPayments?.[kickerId] ?? 0) >= 1);
    }
    const filter = scope.filter;
    return (target, source, ctx, state) =>
        filterMatches(filter, target, source, ctx, state);
}

/** CR 613.5 / 122.1 — the declaration a materialised effect owes when its
 *  filter reads the recipient's counters (`CounterGatedStatic`). */
function counterGate(scope: CompiledStaticScope): {
    dependsOnCounters?: true;
} {
    return scope.filter?.hasCounter !== undefined
        ? { dependsOnCounters: true }
        : {};
}

/**
 * CR 613.8a clause (b) — the layer-4 characteristics a filter-scoped layer-4
 * effect's predicate reads, declared so a type-changing effect that changes
 * what it applies to orders it by dependency. Only layer-4 fields: clause (a)
 * confines a dependency to one layer, so the controller (layer 2) and colour
 * (layer 5) the same filter may test are never declared.
 */
function layerFourReads(scope: CompiledStaticScope): ContinuousRead[] {
    const filter = scope.filter;
    if (filter === undefined) return [];
    const reads: ContinuousRead[] = [];
    const list = (v: string | readonly string[] | undefined) =>
        v === undefined ? [] : typeof v === "string" ? [v] : v.slice();
    const read = (
        characteristic: "types" | "subtypes" | "supertypes",
        values: readonly string[]
    ) => {
        if (values.length > 0) reads.push({ characteristic, values });
    };
    // A set naming every permanent card type reads none of them: no effect
    // can put a permanent outside "permanents".
    const types = list(filter.types);
    const everyPermanent = PERMANENT_TYPES.every((t) => types.includes(t));
    read(
        "types",
        (everyPermanent ? [] : types)
            .concat(list(filter.requireTypes))
            .concat(list(filter.excludeTypes))
    );
    read(
        "subtypes",
        list(filter.subtypes).concat(list(filter.excludeSubtypes))
    );
    read(
        "supertypes",
        list(filter.supertypes).concat(list(filter.excludeSupertypes))
    );
    return reads;
}

/** One descriptor → the real continuous effect. */
export function resolveCompiledStatic(
    descriptor: CompiledStaticEffect
): StaticEffect {
    const effect = rebuildStatic(descriptor);
    REBUILT_FROM.set(effect, descriptor);
    return effect;
}

/** The descriptor each rebuilt effect came from. Beside the effect, never ON
 *  it: the gold harness compares an expanded definition with a hand-written
 *  one, field by field. */
const REBUILT_FROM = new WeakMap<StaticEffect, CompiledStaticEffect>();

/** The data a static effect was rebuilt from — what it counts, what it is
 *  conditional on — or undefined for a hand-written effect, whose amount is
 *  its own code. For a reader that asks what a card reads without running it
 *  (the Capability rules, ADR 0192). */
export function compiledStaticOf(
    effect: StaticEffect
): CompiledStaticEffect | undefined {
    return REBUILT_FROM.get(effect);
}

function rebuildStatic(descriptor: CompiledStaticEffect): StaticEffect {
    switch (descriptor.kind) {
        case "pt-buff": {
            const condition = descriptor.condition;
            return {
                kind: "pt-buff",
                applies: scopePredicate(descriptor),
                ...ptBuffAmount(descriptor),
                ...conditionOf(condition),
            };
        }
        case "pt-set":
            return descriptor.count
                ? {
                      kind: "pt-set",
                      applies: scopePredicate(descriptor),
                      computeFor: (_source, _state, ctx, target) => {
                          const mv = ctx.getManaValue(target);
                          return { power: mv, toughness: mv };
                      },
                  }
                : {
                      kind: "pt-set",
                      applies: scopePredicate(descriptor),
                      ...(descriptor.power !== undefined
                          ? {
                                power: descriptor.power,
                                toughness: descriptor.toughness,
                            }
                          : { toughness: descriptor.toughness }),
                  };
        case "pt-cda": {
            const {
                count,
                defines,
                times = 1,
                plus = 0,
                toughnessPlus = 0,
            } = descriptor;
            return {
                kind: "pt-cda",
                ...(defines !== undefined ? { defines } : {}),
                applies: scopePredicate(descriptor),
                compute: (source, state, ctx, target) => {
                    if (count.kind === "exiled-with-source-totals") {
                        // CR 607.2a — only the pile the linked as-enters
                        // exile put there; an empty or unseen zone totals 0.
                        let power = 0;
                        let toughness = 0;
                        const entries = getCardsExiledWith(state, source.id);
                        for (let i = 0; i < entries.length; i++) {
                            const { card } = entries[i];
                            power += card.power ?? 0;
                            toughness += card.toughness ?? 0;
                        }
                        return { power, toughness };
                    }
                    const counted =
                        count.kind === "mana-value"
                            ? ctx.getManaValue(target)
                            : count.kind === "sum"
                              ? count.of.reduce(
                                    (sum, term) =>
                                        sum +
                                        countCdaTerm(term, source, state, ctx),
                                    0
                                )
                              : countCdaTerm(count, source, state, ctx);
                    const n = times * counted + plus;
                    // CR 604.3 — the side the ability does not define is left
                    // out, so another ability's own is not overwritten by a 0.
                    return {
                        ...(defines !== "toughness" ? { power: n } : {}),
                        ...(defines !== "power"
                            ? { toughness: n + toughnessPlus }
                            : {}),
                    };
                },
            };
        }
        case "type-remove":
            return {
                kind: "type-remove",
                applies:
                    descriptor.appliesTo === "host"
                        ? AURA_AFFECTS_HOST
                        : RECONFIGURE_LOSES_CREATURE_WHILE_ATTACHED,
                types: descriptor.types.slice(),
            };
        case "color-set":
        case "color-grant":
            if (descriptor.appliesTo === "every-object")
                return {
                    kind: "color-set",
                    applies: () => true,
                    colors: descriptor.colors.slice(),
                    affectsEveryZone: true,
                };
            return {
                kind: descriptor.kind,
                applies: scopePredicate(descriptor),
                colors: descriptor.colors.slice(),
            };
        case "type-add": {
            const reads = layerFourReads(descriptor);
            return {
                kind: "type-add",
                applies: scopePredicate(descriptor),
                types: descriptor.types.slice(),
                ...(reads.length > 0 ? { reads } : {}),
            };
        }
        case "subtype-add": {
            const reads = layerFourReads(descriptor);
            return {
                kind: "subtype-add",
                applies: scopePredicate(descriptor),
                subtypes: descriptor.subtypes.slice(),
                ...(reads.length > 0 ? { reads } : {}),
            };
        }
        case "subtype-set": {
            const reads = layerFourReads(descriptor);
            return {
                kind: "subtype-set",
                applies: scopePredicate(descriptor),
                subtypes: descriptor.subtypes.slice(),
                ...(descriptor.family !== undefined
                    ? { family: descriptor.family }
                    : {}),
                ...conditionOf(descriptor.condition),
                ...(reads.length > 0 ? { reads } : {}),
            };
        }
        case "ability-loss": {
            const applies = scopePredicate(descriptor);
            const gate = descriptor.condition;
            return {
                kind: "ability-loss",
                applies:
                    gate === undefined
                        ? applies
                        : (target, source, ctx) =>
                              sourceHasCounter(source, gate.counterType) &&
                              applies(target, source, ctx),
            };
        }
        case "keyword-grant":
            return {
                kind: "keyword-grant",
                applies: scopePredicate(descriptor),
                keyword: descriptor.keyword,
                ...(descriptor.zone !== undefined
                    ? { zone: descriptor.zone }
                    : {}),
                ...counterGate(descriptor),
                ...conditionOf(descriptor.condition),
            };
        case "keyword-remove":
            return {
                kind: "keyword-remove",
                applies: AURA_AFFECTS_HOST,
                keyword: descriptor.keyword,
            };
        case "control-change":
            return { kind: "control-change", applies: AURA_AFFECTS_HOST };
        case "activated-grant":
            return {
                kind: "activated-grant",
                applies: scopePredicate(descriptor),
                abilityId: descriptor.abilityId,
                ...counterGate(descriptor),
            };
        case "triggered-grant":
            return {
                kind: "triggered-grant",
                applies: scopePredicate(descriptor),
                abilityId: descriptor.abilityId,
                ...counterGate(descriptor),
                ...conditionOf(descriptor.condition),
            };
        case "attack-restriction":
            return {
                kind: "attack-restriction",
                id: descriptor.id,
                predicate: attackConditionPredicate(descriptor.unless),
                oracleText: descriptor.oracleText,
            };
        case "attack-requirement":
            return {
                kind: "attack-requirement",
                id: descriptor.id,
                oracleText: descriptor.oracleText,
                ...conditionOf(descriptor.condition),
            };
        case "block-restriction":
            if (descriptor.onlyAgainst !== undefined)
                return {
                    kind: "block-restriction",
                    id: descriptor.id,
                    side: "blocker",
                    onlyAgainst: descriptor.onlyAgainst,
                    oracleText: descriptor.oracleText,
                };
            if (descriptor.onlyBlockedBy !== undefined)
                return {
                    kind: "block-restriction",
                    id: descriptor.id,
                    side: "attacker",
                    onlyAgainst: descriptor.onlyBlockedBy,
                    oracleText: descriptor.oracleText,
                };
            if (descriptor.neverAgainst !== undefined)
                return {
                    kind: "block-restriction",
                    id: descriptor.id,
                    side: "attacker",
                    neverAgainst: descriptor.neverAgainst,
                    oracleText: descriptor.oracleText,
                };
            return {
                kind: "block-restriction",
                id: descriptor.id,
                // CR 509.1b — the restriction is on the enchanted creature AS
                // a blocker; the attacker side restricts who may block IT.
                side: "blocker",
                predicate:
                    descriptor.unlessControlMoreCreatures === true
                        ? (self, attacker, state) =>
                              state !== undefined &&
                              countCreaturesControlledBy(state, self) >
                                  countCreaturesControlledBy(state, attacker)
                        : () => false,
                oracleText: descriptor.oracleText,
            };
        case "cast-restriction":
            if (descriptor.opponentsDuringControllersTurn === true)
                return {
                    ...opponentsCantCastDuringYourTurn(descriptor.id),
                    oracleText: descriptor.oracleText,
                };
            if (descriptor.maxSpellsEachTurn !== undefined) {
                const cap = descriptor.maxSpellsEachTurn;
                const controllerOnly = descriptor.controllerOnly === true;
                // CR 601.3 — the data-only spell-count cap the shared cast
                // gate evaluates (`castCountCapReached`). CR 109.5 — "you"
                // is the source's controller.
                return {
                    kind: "cast-count-cap",
                    id: descriptor.id,
                    oracleText: descriptor.oracleText,
                    max: cap,
                    players: { relation: controllerOnly ? "you" : "any" },
                    ...(descriptor.spells !== undefined
                        ? { spells: descriptor.spells }
                        : {}),
                };
            }
            // CR 601.3 + CR 105.2 — the data-only colour lock the shared
            // cast gate evaluates (`castSharesColorWithLastSpell`).
            if (descriptor.sharesColorWithLastSpellCast === true)
                return {
                    kind: "cast-shared-color-lock",
                    id: descriptor.id,
                    oracleText: descriptor.oracleText,
                };
            if (descriptor.manaValueLock !== undefined) {
                const { casters, excludeType, bound } =
                    descriptor.manaValueLock;
                return {
                    kind: "cast-mana-value-lock",
                    id: descriptor.id,
                    oracleText: descriptor.oracleText,
                    players: { relation: casters },
                    spells: { excludeTypes: excludeType },
                    bound,
                };
            }
            return {
                kind: "cast-restriction",
                id: descriptor.id,
                oracleText: descriptor.oracleText,
                // CR 709.4a — `hasChosenName`, never a name equality: a split
                // card has two names (see Meddling Mage's hand-written form).
                forbids: (_caster, spell, source, _state, ctx) =>
                    source.chosenName !== undefined &&
                    ctx.hasChosenName(spell, source.chosenName),
            };
        case "draw-count-cap":
            return {
                kind: "draw-count-cap",
                id: descriptor.id,
                oracleText: descriptor.oracleText,
                max: descriptor.max,
                players: { relation: descriptor.players },
            };
        case "spell-counter-immunity":
            return {
                kind: "spell-counter-immunity",
                id: descriptor.id,
                oracleText: descriptor.oracleText,
                controlledBy: descriptor.controlledBy,
                ...(descriptor.spells !== undefined
                    ? { spells: engineSpellFilter(descriptor.spells) }
                    : {}),
            };
        // CR 601.3 + CR 307.1 — every caster but the source's controller is
        // locked to sorcery timing.
        case "cast-timing-lock":
            return {
                kind: "cast-timing-lock",
                id: descriptor.id,
                oracleText: descriptor.oracleText,
                locks: (caster, source) => caster !== source.controllerId,
            };
        case "untap-restriction":
            return untapRestriction({
                id: descriptor.id,
                oracleText: descriptor.oracleText,
                filter: descriptor.filter,
                maxUntap: descriptor.maxUntap,
                ...(descriptor.whileSourceUntapped === true
                    ? { condition: (source) => source.isTapped !== true }
                    : {}),
                ...(descriptor.nonManaActivatedAbility === true
                    ? {
                          dynamicMatch: (_candidate, def) =>
                              hasNonManaActivatedAbility(def),
                      }
                    : {}),
                ...(descriptor.skipsStep === true ? { skipsStep: true } : {}),
            });
        case "enters-tapped-restriction": {
            const filter = descriptor.filter;
            return {
                kind: "enters-tapped-restriction",
                id: descriptor.id,
                oracleText: descriptor.oracleText,
                forcesTapped: (entering, source, _state, ctx) =>
                    filterMatches(filter, entering, source, ctx),
            };
        }
        case "enters-untapped-replacement": {
            const filter = descriptor.filter;
            return {
                kind: "enters-untapped-replacement",
                id: descriptor.id,
                oracleText: descriptor.oracleText,
                forcesUntapped: (entering, source, _state, ctx) =>
                    filterMatches(filter, entering, source, ctx),
            };
        }
        case "additional-entry-counters": {
            const { filter, count } = descriptor;
            return {
                kind: "additional-entry-counters",
                id: descriptor.id,
                oracleText: descriptor.oracleText,
                counterType: descriptor.counterType,
                applies: (entering, source, state, ctx) =>
                    filterMatches(filter, entering, source, ctx, state),
                countFor: (source, state) =>
                    typeof count === "number"
                        ? count
                        : count.perOpponentWhoLostLifeThisTurn *
                          opponentsWhoLostLifeThisTurn(
                              source.controllerId,
                              state
                          ),
                ...conditionOf(descriptor.condition),
            };
        }
        case "cost-modifier": {
            const { spells, abilities, condition } = descriptor;
            return {
                kind: "cost-modifier",
                ...(spells !== undefined
                    ? {
                          appliesToSpell: (
                              card: PermanentView,
                              ctx: StaticEffectContext,
                              effectSource?: PermanentView,
                              announcerId?: string
                          ) =>
                              spellMatches(
                                  spells,
                                  card,
                                  ctx,
                                  effectSource,
                                  announcerId
                              ),
                      }
                    : {}),
                // CR 602.2b — the ability's SOURCE is matched as a permanent;
                // "you control" is relative to the modifier's own source.
                ...(abilities !== undefined
                    ? {
                          appliesToAbility: (
                              source: PermanentView,
                              ctx: StaticEffectContext,
                              effectSource?: PermanentView
                          ) =>
                              effectSource !== undefined &&
                              filterMatches(
                                  abilities,
                                  source,
                                  effectSource,
                                  ctx
                              ),
                      }
                    : {}),
                ...(descriptor.onlyOutsideAnnouncersTurn === true
                    ? { onlyOutsideAnnouncersTurn: true as const }
                    : {}),
                ...(descriptor.onlyOutsideAnnouncersHand === true
                    ? { onlyOutsideAnnouncersHand: true as const }
                    : {}),
                ...(descriptor.onlyAnnouncersNthSpellThisTurn !== undefined
                    ? {
                          onlyAnnouncersNthSpellThisTurn:
                              descriptor.onlyAnnouncersNthSpellThisTurn,
                      }
                    : {}),
                ...(descriptor.increase !== undefined
                    ? { costIncrease: asMana(descriptor.increase) }
                    : {}),
                ...(descriptor.reduction !== undefined
                    ? {
                          costReduction: countedReduction(
                              asMana(descriptor.reduction),
                              descriptor.count
                          ),
                      }
                    : {}),
                ...conditionOf(condition),
            };
        }
        case "attack-mana-tax": {
            const attackers = descriptor.attackers;
            return {
                kind: "attack-mana-tax",
                id: descriptor.id,
                taxes: (attacker, source, _state, ctx) =>
                    filterMatches(attackers, attacker, source, ctx),
                costPerAttacker: generic(descriptor.perAttacker),
                oracleText: descriptor.oracleText,
            };
        }
        case "attack-prohibition": {
            const attackers = descriptor.attackers;
            return {
                kind: "global-attack-restriction",
                id: descriptor.id,
                // CR 508.1c — directed at the source's controller: only
                // attacks by another player's creatures are forbidden.
                // `forbids` has no defender parameter: exact for two players
                // (the engine's scope), wider than "you" with three or more.
                forbids: (attacker, source, _state, ctx) =>
                    attacker.controllerId !== source.controllerId &&
                    filterMatches(attackers, attacker, source, ctx),
                oracleText: descriptor.oracleText,
            };
        }
        // CR 601.3 — already the engine's own effect (see the union member):
        // returned unchanged rather than reassembled field by field, so a
        // field added to `StaticCastPermission` reaches the engine without an
        // edit here that could be forgotten.
        case "cast-permission":
            return descriptor;
        // CR 601.2c — verbatim, by the same argument.
        case "target-choice-requirement":
            return descriptor;
        // CR 606.3 — verbatim: read-time and self-scoped, no closure to build.
        case "loyalty-activation-allowance":
            return descriptor;
        // CR 702.18a — verbatim, by the same argument.
        case "player-guard":
            return descriptor;
        // CR 119.7 — verbatim, by the same argument.
        case "player-restriction":
            return descriptor;
        // CR 615.12 — verbatim, by the same argument.
        case "damage-unpreventable":
            return descriptor;
        // CR 704.5j — verbatim, by the same argument.
        case "legend-rule-exemption":
            return descriptor;
        // CR 609.4b — rebuilt field by field: the engine's union forbids a
        // `from`/`to` pair beside a breadth.
        case "mana-substitution":
            return {
                kind: "mana-substitution",
                breadth: descriptor.breadth,
                ...(descriptor.grantee !== undefined
                    ? { grantee: descriptor.grantee }
                    : {}),
            };
        // CR 701.43d — verbatim, by the same argument.
        case "may-exert-as-attacks":
            return descriptor;
        // CR 602.5 — verbatim, by the same argument.
        case "activation-restriction":
            return descriptor;
        // CR 402.2 — verbatim, by the same argument.
        case "hand-size-override":
            return descriptor;
        // CR 603.2 — verbatim, by the same argument.
        case "trigger-suppression":
            return descriptor;
        default: {
            const never: never = descriptor;
            throw new Error(
                `compiled static: no factory for ${JSON.stringify(never)}`
            );
        }
    }
}

/** CR 717.2a — a Class section's descriptors, rebuilt in place on their bar so
 *  `expandClassLevelBars`, which runs after this seam, gates them. The compiler
 *  admits only a gateable kind into a section (`isGateableStaticEffect`,
 *  `oracle/compile.ts`), which is what this cast states. */
function expandBarStatics(base: CardDefinition): CardDefinition {
    const bars = base.classLevelBars;
    if (bars?.some((b) => b.compiledStaticEffects) !== true) return base;
    return {
        ...base,
        classLevelBars: bars.map((bar) => {
            const { compiledStaticEffects: descriptors, ...rest } = bar;
            if (descriptors === undefined) return bar;
            return {
                ...rest,
                staticEffects: (bar.staticEffects ?? []).concat(
                    descriptors.map(
                        resolveCompiledStatic
                    ) as GateableStaticEffect[]
                ),
            };
        }),
    };
}

/** CR 722.2a (issue #10528) — a station striation's descriptors, rebuilt in
 *  place on their threshold so `expandStationThresholds`, which runs after this
 *  seam, gates them. Gateable kinds only, as for a Class section. */
function expandStationStatics(base: CardDefinition): CardDefinition {
    const thresholds = base.stationThresholds;
    if (thresholds?.some((t) => t.compiledStaticEffects) !== true) return base;
    return {
        ...base,
        stationThresholds: thresholds.map((threshold) => {
            const { compiledStaticEffects: descriptors, ...rest } = threshold;
            if (descriptors === undefined) return threshold;
            return {
                ...rest,
                staticEffects: (threshold.staticEffects ?? []).concat(
                    descriptors.map(
                        resolveCompiledStatic
                    ) as GateableStaticEffect[]
                ),
            };
        }),
    };
}

/** CR 702.169b — a Case's "Solved" descriptors, rebuilt in place so
 *  `expandCaseSections`, which runs after this seam, gates them. Gateable kinds
 *  only, as for a Class section. */
function expandCaseStatics(base: CardDefinition): CardDefinition {
    const sections = base.caseSections;
    if (sections?.solved.compiledStaticEffects === undefined) return base;
    const { compiledStaticEffects: descriptors, ...rest } = sections.solved;
    return {
        ...base,
        caseSections: {
            ...sections,
            solved: {
                ...rest,
                staticEffects: (rest.staticEffects ?? []).concat(
                    descriptors.map(
                        resolveCompiledStatic
                    ) as GateableStaticEffect[]
                ),
            },
        },
    };
}

/**
 * ADR 0054 seam — rebuild every compiled descriptor into a real static effect,
 * and REMOVE the descriptor field from the expanded definition.
 *
 * Removing it is not tidiness, for the reason `expandCompiledTriggers` gives:
 * the expanded definition is what every engine read sees (`getDefinition`) and
 * what the gold harness compares against a hand-written card, so a leftover
 * descriptor would read as a compiler defect on every static card.
 */
export function expandCompiledStatics(raw: CardDefinition): CardDefinition {
    const base = expandCaseStatics(expandStationStatics(expandBarStatics(raw)));
    const descriptors = base.compiledStaticEffects;
    if (descriptors === undefined || descriptors.length === 0) return base;
    const expanded: CardDefinition = {
        ...base,
        staticEffects: (base.staticEffects ?? []).concat(
            descriptors.map(resolveCompiledStatic)
        ),
    };
    delete expanded.compiledStaticEffects;
    return expanded;
}
