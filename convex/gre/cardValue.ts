// Shared latent Card Value primitive (ADR 0018, issue #195; extracted for
// issue #1113 / PRD #1107). Scores the WORTH of a card from its raw printed
// characteristics alone — no `GameState`, no battlefield context. This is the
// exact core `evaluate.ts`'s Hand term and resolution-choice ordering already
// used for the vs-AI Brain; it now ALSO backs the Limited Bot Drafter's Pick
// Heuristic (`convex/limited/botDrafter.ts`), so both consumers score card
// quality identically instead of drifting apart.
//
// Isomorphic (no `convex/server`, `convex/values`, `_generated`, `ctx.*`) —
// importable from Convex mutations (the Bot Drafter, server-side) AND from
// the client bundle (`src/lib/ai/bot-view.ts`, `src/lib/ai/selfplay/*`) via
// the `convex/gre` barrel. The client keeps importing FROM convex/, never the
// reverse (CLAUDE.md).
//
// PURE: no Math.random, no mutation. `evaluate.ts` re-exports `cardValueById`
// verbatim and keeps `cardValue(state, card)` / `evaluateCreature` locally
// (those genuinely need `GameState` — effective P/T through the layer system)
// but now delegates their shared body math (`creatureValueRaw`, the latent
// core) to this module so there is exactly one implementation.
import type {
    CardDefinition,
    ExpandedCardDefinition,
    AiValueOverride,
    PermanentFilter,
    PermanentView,
} from "../cards/types";
import { tryGetDefinition } from "../cards";
import { isManaAbilityDefinition, manaValue } from "./constants";
import {
    dslAbilityScriptValue,
    dslEtbAbilityInFlightValue,
    dslEtbAbilityScriptValue,
    dslLatentDelayedTemplateValue,
    dslLoyaltyAbilityValue,
    dslStandingAbilityScriptValue,
    dslSelfConsumingOption,
    readsSelfConsumingOptionOnBoard,
    type SelfConsumingOption,
    carriesEachStepEngine,
    etbSelfSacrificeWeight,
    endStepSelfSacrificeWeight,
    endStepAttackValue,
    isCompleteScript,
    carriesStandingAbilityWorth,
    handManaSourceShape,
    dslHandEtbAbilityValue,
    type LatentCastRoute,
    dslRealizedAbilityScriptValue,
    dslSpellScriptValue,
} from "./ai/cardScriptValue";
import { parsePtCounter } from "./ai/opValuers";
import {
    manaSourceShapeWorth,
    type ManaSourceShape,
    type ManaSourceWeights,
} from "./ai/manaSourceWorth";
import type { GroundingContext, LatentLens } from "./ai/grounding";
import { declaresDamageShield } from "./ai/replacementPricing";
import { declaresSpellCostModifier } from "./ai/costModifierPricing";
import {
    contextFreeGrounding,
    contextFreeLatentLens,
    withLatentLens,
} from "./ai/grounding";
import {
    DEFAULT_EVAL_WEIGHTS,
    type LatentCreatureDiscounts,
    type LatentWeights,
} from "./ai/evalWeights";

// The pure creature body math (`creatureValueRaw`) now lives in the leaf module
// `./creatureBody` (issue #1426) so the per-Op value model (`gre/ai/**`) can
// reuse it for `createToken` without an import cycle back through this file.
// Re-exported here VERBATIM to preserve this module's public surface
// (`evaluate.ts` imports `creatureValueRaw` from `./cardValue`).
export { creatureValueRaw } from "./creatureBody";
import { creatureValueRaw, nonCreatureBodyRaw } from "./creatureBody";

// --- Latent `cardValue` primitive (ADR 0018, issue #195) -------------------
// The worth of a specific card while it is NOT in play (hand / library /
// graveyard), used for the Hand term and (slice 4) the resolution-choice path,
// and now the Bot Drafter's Pick Heuristic's card-quality component.
// Creatures reuse the Forge `evaluateCreature` body, discounted because a card
// in hand still has to be cast (and survive) to realize its board value; non-
// creatures get `base + MV × k`. An `aiValue` override on the CardDefinition
// replaces the derived value verbatim.

// Issue #1508 — bound on a NON-CREATURE's DSL spell-script value. Context-free
// grounding (`gre/ai/grounding.ts`) always takes the `if` walker's `then`
// branch (a card's own effect is assumed to happen), so a spell whose real
// payoff is gated behind a rare/near-never-true condition — an alternate win
// condition (`winGame`, WIN_GAME_VALUE = 100000, Coalition Victory), or a
// "prevent ALL damage" effect modeled as a very large literal `preventDamage`
// amount (Glyph of Destruction / Indestructible Aura, amount: 9999 ×
// LIFE_PER_POINT = ~80000) — gets valued as if its huge payoff were certain.
// That raw scalar feeds straight into `evaluate.ts`'s unweighted `hand` term,
// and the reward band saturates at a material margin of only ±500
// (`MATERIAL_FULL`, `gre/search.ts`) — a SINGLE such card in hand pins the
// reward at the band edge regardless of anything else in play, so losing a
// creature (or any other real material swing) reads as free.
//
// Capping the SCRIPT-DERIVED component here — not the raw `OP_VALUERS`
// magnitude (kept at its full scale so `if`/`optionChoice`'s "pick the best
// mode" comparisons and ordering assertions stay meaningful) and not the
// creature body (a genuinely huge creature, e.g. Worldspine Wurm, is real
// signal that must NOT be squashed) — is the narrowest fix: every consumer of
// a non-creature's latent worth (the Hand term, the Bot Drafter pick
// heuristic, the board-permanent term for a non-creature/non-land permanent)
// goes through this one `latentValue` composition, so one bound here closes
// off the whole "a card's own effect assumed certain" saturation class rather
// than patching `winGame` alone. Comfortably above every real catalogue
// script's context-free value (Ashes to Ashes tops out around 460) is NOT the
// goal — the goal is staying well clear of `MATERIAL_FULL` (500) so a single
// hand card, even at the cap, still leaves headroom for a creature dying (a
// ~170-200 point swing) to move the reward. Reusing `EXTRA_TURN_VALUE` (300,
// `ai/opValuers.ts` — already documented there as "the biggest single-Op
// swing in the basis") keeps the bound tied to an existing, principled
// magnitude rather than an arbitrary new number.
export const MAX_LATENT_SCRIPT_VALUE = 300;

/** Issue #7744 — an `aiValue` override's worth at `discount`. A scalar is
 *  taken verbatim; a representative body is `discount ×
 *  creatureValueRaw(body) + premium`, so it moves with the valuing weights'
 *  latent creature discount exactly as every vanilla creature's latent worth
 *  does, and no source literal goes stale when a refit moves that discount. */
export function resolveAiValue(
    override: AiValueOverride,
    discount: number
): number {
    if (typeof override === "number") return override;
    const { power, toughness } = override.representativeBody;
    return discount * creatureValueRaw(power, toughness, []) + override.premium;
}

/** Latent worth from a card's raw characteristics (ADR 0018), with the
 *  DSL-derived semantic layer wired in (PRD #1423, issue #1426), and the
 *  `aiEffects` shadow-script mechanism (issue #1431). PRD #1423's precedence
 *  is ONE rule applied identically to both card classes — an explicit
 *  `aiValue` override always wins outright (the Forge `SVar` analog,
 *  correction-on-divergence) over the derived script value, which in turn
 *  beats the blind `base + MV` fallback. Highest first:
 *
 *    1. an explicit `aiValue` override wins outright (both classes) — for a
 *       CREATURE, over the whole computed worth (body + ability scripts); for
 *       a NON-CREATURE, over its spell-script value. This is the
 *       correction-on-divergence knob PRD #1423 exists to preserve: a card
 *       whose script `OP_VALUERS` misvalues keeps a per-card escape hatch
 *       regardless of card type (issue #1512 — a prior revision let the
 *       non-creature script value override `aiValue`, silently redefining
 *       this order and leaving non-creatures with no override left; fixed
 *       here so both branches agree);
 *    2. CREATURE (no override): its discounted body PLUS its
 *       activated/triggered ability-script value (`dslAbilityValue`) — each
 *       ability script is itself a real `effects[]` if present, else its
 *       `aiEffects` shadow script (folded in by the caller, issue #1431);
 *    3. NON-CREATURE (no override): its spell-script value (`dslSpellValue` —
 *       a real `effects[]` if present, else its `aiEffects` shadow script,
 *       again folded in by the caller) when it has one, floored at
 *       `base + MV`;
 *    4. the `base + MV` fallback — `NONCREATURE_BASE + MV × W_NC_MV` — when
 *       neither an override nor a script apply.
 *
 *  So for the non-creature spell-script chain issue #1431 introduced, the
 *  order is exactly: `aiValue` scalar → real `effects[]` / `aiEffects` shadow
 *  script → `base + MV`.
 *
 *  The DSL pieces are precomputed by the caller (which holds the
 *  `CardDefinition`) and passed in, so this core stays free of any card-def /
 *  Op-registry dependency. A basic land scores `NONCREATURE_BASE` (MV 0) —
 *  below its realized in-play worth, so developing it stays strictly positive
 *  (issue #149). */
export function latentValue(chars: {
    /** Issue #4882 — latent creature worth = this share of the realized body
     *  (`EvalWeights.latentCreatureDiscount`, fitted). Absent = the committed
     *  vector's. */
    creatureDiscount?: number;
    /** Issue #4882 — the same share for a creature with flash (CR 702.8a),
     *  `EvalWeights.latentFlashCreatureDiscount`. Absent = the committed
     *  vector's. */
    flashCreatureDiscount?: number;
    /** Issue #5012 — CR 601.3b: a creature in hand under a cast-as-though-it-
     *  had-flash permission (Aluren, Vedalken Orrery, Leyline of Anticipation)
     *  can enter at instant speed exactly like a printed-flash one (CR 702.8a),
     *  so it takes the flash discount. */
    castAsThoughFlash?: boolean;
    isCreature: boolean;
    power: number;
    toughness: number;
    manaValue: number;
    staticAbilities: readonly string[];
    aiValue?: AiValueOverride;
    /** DSL spell-script value (a non-creature's `effects[]`/`aiEffects`);
     *  undefined when the card has no spell script. */
    dslSpellValue?: number;
    /** DSL activated/triggered ability-script value (a creature's
     *  `effects[]`/`aiEffects` abilities); undefined/0 when it has none. */
    dslAbilityValue?: number;
    /** CR 603.7a (issue #3383) — the (latent-discounted) value of the card's
     *  own `delayedTriggers[]` TEMPLATES, for the NON-CREATURE branch only.
     *
     *  Its own field rather than a fold into `dslAbilityValue` because the two
     *  branches consume the pieces differently: a creature ADDS its ability
     *  value to its body (the templates ride in there already — the ability
     *  reader merges them), while a non-creature's branch reads its SPELL
     *  script and ignores ability value entirely. Without this field Mishra's
     *  Bauble's delayed `draw` would be valued everywhere except the one place
     *  the leaf evaluator reads, which is the whole of the issue it closes.
     *
     *  ADDITIVE, never a replacement for the `base + MV` fallback: a template
     *  is one READ clause of a card whose scheduling resolution is typically a
     *  `resolve()` the reader cannot see, so the fallback still stands for the
     *  rest (`candidateValue.ts`'s no-script floor takes the same shape for the
     *  same reason). */
    dslDelayedTemplateValue?: number;
    /** Issue #5145 — the (latent-discounted, signed) value of a NON-CREATURE
     *  permanent's own standing ability scripts, delayed templates, ETB
     *  Abilities and mana abilities excluded (the first ride in
     *  `dslDelayedTemplateValue`, the second are spent on entering, the third
     *  are the `mana` term's — issue #5155). Undefined when the card carries
     *  no readable ability script or is not a permanent worth one (instant,
     *  sorcery — see `dslLatentPieces`). Read by the NON-CREATURE branch only. */
    dslStandingAbilityValue?: number;
    /** Issue #3398 — true when `dslSpellValue` was MEASURED against a real
     *  board (a targeted, board-affecting Op priced by its best legal victim)
     *  rather than assumed from a representative one. Lifts the `base + MV`
     *  coverage floor below: that floor answers "the Op vocabulary cannot
     *  value this script", which a measurement has just refuted. Keeping it
     *  is what left Stone Rain worth 38 in hand against a 17-point land —
     *  still a net loss to announce, so still never announced. */
    dslSpellValueMeasured?: boolean;
    /** Issue #5161 (ADR 0151) — true when the card is a **Complete Script**
     *  (`isCompleteScript`): every Op its readable scripts carry has a
     *  declared beneficence, none is an "each player" reference and no clause
     *  is unread. Like a measurement, it lowers the `base + MV` floor to 0: a
     *  weak complete script reads below a blank card of its mana value, but
     *  never below nothing — a card in hand is never cast at a loss, and a
     *  negative reading made dumping a self-harm spell look like profit. */
    dslScriptComplete?: boolean;
    /** Issue #5163 (ADR 0151) — a STANDING LOCK's measured worth on a real
     *  board (`declaresStandingLock`): the margin its static restrictions move
     *  there, the opponent's realised loss minus the controller's own. In hand
     *  it is the lens's `standingLockWorth`; on the battlefield it is 0 here,
     *  because the board term and `permanentRealisedValue` already carry it
     *  beside this body (`restrictionSourceWorth`). Defined = MEASURED: the
     *  Latent Floor drops (ADR 0151 rule 2) and the reading may go negative —
     *  a lock that hurts its controller reads below nothing on both faces.
     *  Undefined (no board, or not a lock) keeps the floor. Non-creature
     *  branch only. */
    standingLockValue?: number;
    /** Issue #5164 (ADR 0151) — true when `dslStandingAbilityValue` was
     *  MEASURED against a real board (a standing engine's Differential
     *  Reading). The Latent Floor drops and, as a measured standing lock's
     *  does (issue #5163), the reading keeps its sign on the board — an
     *  engine that feeds the opponent costs its controller there, down to
     *  `-MAX_LATENT_SCRIPT_VALUE`. In hand: `heldEngineFraction`. */
    dslStandingAbilityMeasured?: boolean;
    /** Issue #8295 — set only for a MEASURED standing engine still in hand
     *  (`LatentLens.heldEngineFraction`): the share of its reading the hand
     *  credits, a negative reading being 0. Credited whole, the hand price IS
     *  what the board face realises and casting ties holding, whichever the
     *  sign: a card that would feed the opponent can simply stay in hand, and
     *  one that feeds its holder is worth most once it stands. */
    heldEngineFraction?: number;
    /** Issue #4758 — the share of the creature body its own ETB Ability
     *  sacrifices on entering (`etbSelfSacrificeWeight`): 1 for "sacrifice it
     *  unless it escaped", the gate's weight for an evoke sacrifice, 0 for
     *  every creature that keeps its body. */
    etbSelfSacrificeWeight?: number;
    /** The share of the creature body its own end-step trigger sacrifices at
     *  the end of the turn it entered (`endStepSelfSacrificeWeight`). The body
     *  is scaled by what survives it; the trigger's own self-cost is handed
     *  back by the ability reading (`dslAbilityScriptValue`), so the loss is
     *  charged once. */
    endStepSelfSacrificeWeight?: number;
    /** What that doomed body does before it goes (`endStepAttackValue`): its
     *  one attack, discounted like the body it replaces. Priced at zero instead,
     *  holding the card ties casting it where it cannot attack, and the search
     *  cast it there on most seeds at the Bot-play sweep's budget. */
    endStepAttackValue?: number;
    /** True when the creature's ETB Ability priced a sacrifice of its
     *  controller's own permanents off the board it enters
     *  (`LatentLens.enteredSacrificeUnits`): the creature's worth in hand is
     *  then floored at zero — a card whose cast costs more than it brings can
     *  stay in hand, so holding it is never a loss. */
    etbSacrificeMeasured?: boolean;
    /** Issue #9592 — the option a NON-CREATURE permanent's self-consuming
     *  ability gives it (`dslSelfConsumingOption`): read by the non-creature
     *  branch only, through `withSelfConsumingOption`. */
    selfConsumingOption?: SelfConsumingOption;
    /** Issue #9973 — a PLANESWALKER's best survivable loyalty ability
     *  (`dslLoyaltyAbilityValue`), read by the non-creature branch only and
     *  ADDED to the rest of its worth: that rest prices the permanent the
     *  loyalty ratio scales (`ai/loyaltyValue.ts`), this prices what it does
     *  with its turn. */
    dslLoyaltyAbilityValue?: number;
    /** The standing mana source a NON-CREATURE permanent becomes once in
     *  play (`handManaSourceShape`, CR 605.1a): read by the non-creature
     *  branch only, at `manaSourceWeights` and the latent body discount. The
     *  battlefield face leaves it out — there the `mana` term owns the
     *  source, and reading it here too would count it twice. */
    manaSourceShape?: ManaSourceShape;
    /** The `mana` term's weights `manaSourceShape` is priced at. Absent =
     *  the committed vector's. */
    manaSourceWeights?: ManaSourceWeights;
    /** A NON-CREATURE permanent's ETB Abilities (`dslHandEtbAbilityValue`,
     *  CR 603.6a), undiscounted and capped: casting the card fires them.
     *  Read by the non-creature branch only, beside the standing reading. The
     *  battlefield face leaves it out — the ETB has fired, and what it did is
     *  in the position. */
    dslEtbAbilityValue?: number;
}): number {
    if (chars.isCreature) {
        const discount =
            chars.staticAbilities.includes("flash") || chars.castAsThoughFlash
                ? (chars.flashCreatureDiscount ??
                  DEFAULT_EVAL_WEIGHTS.latentFlashCreatureDiscount)
                : (chars.creatureDiscount ??
                  DEFAULT_EVAL_WEIGHTS.latentCreatureDiscount);
        // A creature's `aiValue` overrides its WHOLE computed worth (body +
        // ability scripts) outright — unaffected by the effects[]→aiEffects
        // chain below, which targets the spell-script (non-creature) path. A
        // representative-body override resolves at this same discount (issue
        // #7744).
        if (chars.aiValue !== undefined) {
            return resolveAiValue(chars.aiValue, discount);
        }
        const endStepLoss = chars.endStepSelfSacrificeWeight ?? 0;
        const body =
            discount *
            ((1 - Math.max(chars.etbSelfSacrificeWeight ?? 0, endStepLoss)) *
                // Issue #11450 — the board body the creature will be,
                // discounted: P/T and keywords, never its mana value. What it
                // costs is not what it is worth (a Forge-era proxy for text
                // the evaluator could not read, which the DSL now prices on
                // both faces).
                creatureValueRaw(
                    Math.max(0, chars.power),
                    Math.max(0, chars.toughness),
                    chars.staticAbilities
                ) +
                (chars.endStepAttackValue ?? 0));
        // Issue #4758 — the same `MAX_LATENT_SCRIPT_VALUE` bound the
        // non-creature branch applies (issue #1508), now that an ETB Ability
        // is latent-only: a creature ETB whose context-free `if` assumes an
        // alternate win (`winGame`, Thassa's Oracle) was worth 100000 in hand
        // and nothing on the battlefield, which pins the reward band and
        // makes the card uncastable. Before, the realized face carried the
        // same number and the two cancelled.
        const worth =
            body +
            Math.min(chars.dslAbilityValue ?? 0, MAX_LATENT_SCRIPT_VALUE);
        return chars.etbSacrificeMeasured === true ? Math.max(0, worth) : worth;
    }
    // A non-creature: an explicit `aiValue` override wins outright (issue
    // #1512 — PRD #1423's order applied to this branch too, matching the
    // CREATURE branch above instead of letting the DSL script silently
    // outrank the per-card correction knob). A representative body on a
    // non-creature reads at the plain creature discount (issue #7744).
    if (chars.aiValue !== undefined) {
        return resolveAiValue(
            chars.aiValue,
            chars.creatureDiscount ??
                DEFAULT_EVAL_WEIGHTS.latentCreatureDiscount
        );
    }
    // Issue #9973 — a walker's loyalty arm is ADDED, never compared with the
    // Latent Floor: the floor stands for the permanent (what the loyalty ratio
    // scales on the battlefield), and read through `max(floor, …)` a 5-MV
    // walker's +1 (65 points, 32 discounted) moved nothing at all. Bounded by
    // the cap every latent script reading takes, and never negative: a walker
    // whose best arm hurts its controller can simply not activate it.
    const loyalty = loyaltyArmWorth(chars.dslLoyaltyAbilityValue);
    return (
        withSelfConsumingOption(
            nonCreatureScriptWorth(chars),
            chars.selfConsumingOption
        ) + loyalty
    );
}

/** Issue #9973 — the share of a planeswalker's latent worth its loyalty arm
 *  (`dslLoyaltyAbilityValue`) contributes: the reading bounded by the cap every
 *  latent script reading takes, and never negative — a walker whose best arm
 *  hurts its controller can simply not activate it. ONE function, so the
 *  board face (`nonCreatureBodyValue`, `evaluate.ts`) separates exactly the
 *  number `latentValue` added. */
export function loyaltyArmWorth(reading: number | undefined): number {
    return Math.min(Math.max(0, reading ?? 0), MAX_LATENT_SCRIPT_VALUE);
}

/** Issue #9973 — {@link loyaltyArmWorth} of a card from its REGISTRY id
 *  (projection-safe, like `dslLatentPiecesById`). 0 for an unknown id and for
 *  every card that is not a planeswalker with a printed starting loyalty. */
export function loyaltyArmValueById(
    cardId: string,
    latent: LatentWeights = DEFAULT_EVAL_WEIGHTS.latent
): number {
    const def = tryGetDefinition(cardId);
    if (!def || !def.types.includes("Planeswalker")) return 0;
    return loyaltyArmWorth(
        dslLoyaltyAbilityValue(def, contextFreeGrounding(latent))
    );
}

/** The non-creature branch of `latentValue` past its `aiValue` override,
 *  before the self-consuming option (issue #9592) is applied to it. */
function nonCreatureScriptWorth(
    chars: Parameters<typeof latentValue>[0]
): number {
    // No override: its DSL spell-script value (real `effects[]`, else its
    // `aiEffects` shadow script) if it has one, floored at the `base + MV`
    // fallback. The floor makes the semantic layer an UPLIFT — a card whose
    // script the current Op vocabulary can't yet value fully (a backfilled Op,
    // #1430) never drops BELOW its mana-value worth; a burn / removal spell
    // rises far above it. ADR 0151 (issue #5161) — the Latent Floor holds only
    // for a script both UNMEASURED and INCOMPLETE: a measured script reads its
    // own number from 0 up (issue #3398, unchanged), and so does a Complete
    // Script read context-free (issue #5161).
    const fallback =
        chars.dslSpellValueMeasured ||
        chars.dslStandingAbilityMeasured ||
        chars.dslScriptComplete
            ? 0
            : nonCreatureBodyRaw(chars.manaValue);
    // Issue #5164 — a measured standing reading is bounded below only by
    // the mirror of the cap (see `dslStandingAbilityMeasured`): no single
    // card may pin the reward band from either side.
    const floor = chars.dslStandingAbilityMeasured
        ? -MAX_LATENT_SCRIPT_VALUE
        : fallback;
    // CR 603.7a (issue #3383) — the card's delayed-trigger templates. Added
    // INSIDE the `MAX_LATENT_SCRIPT_VALUE` clamp below, never after it: the cap
    // exists so no single hand card can pin the reward band (see its own doc),
    // and a sentinel-amount template body would walk straight through a cap
    // applied to the spell half alone. The creature branch above already
    // carries the same templates inside `dslAbilityValue`, so this is the
    // non-creature branch's only reading.
    const delayed = chars.dslDelayedTemplateValue ?? 0;
    // Issue #5163 (ADR 0151) — a measured standing lock reads its own number:
    // every script the card carries plus the lock's worth on this board, no
    // floor and no zero clamp, so the hand face and the board face of the
    // lock are one number whatever its sign.
    if (chars.standingLockValue !== undefined) {
        return Math.min(
            (chars.dslSpellValue ?? 0) +
                (withHandFaceWorth(chars) ?? 0) +
                delayed +
                chars.standingLockValue,
            MAX_LATENT_SCRIPT_VALUE
        );
    }
    // Issue #5145 — a permanent's standing ability scripts compose ADDITIVELY
    // with its spell script (an artifact with a cast effect AND an activated
    // ability earns both) and inside the same clamp and floor: they are one
    // more readable script of the card, so the `base + MV` floor stays a
    // strict uplift (an ability script the Op vocabulary undervalues never
    // drops the card below it) and a NEGATIVE ability — a tax both players
    // pay, an upkeep cost on its controller — nets against the other scripts
    // instead of being lifted into a bonus. The battlefield face needs no
    // second reading: `nonCreatureBodyValue` (`evaluate.ts`) scores a
    // permanent in play through this same function, so the hand and board
    // faces of such a permanent are one number and casting it is never a
    // value loss this composition causes.
    const standing = withHandFaceWorth(chars);
    const held = (bounded: number) =>
        chars.heldEngineFraction === undefined
            ? Math.max(floor, bounded)
            : Math.max(0, bounded) * chars.heldEngineFraction;
    if (standing !== undefined && chars.dslSpellValue === undefined) {
        return held(Math.min(standing + delayed, MAX_LATENT_SCRIPT_VALUE));
    }
    if (chars.dslSpellValue !== undefined) {
        // Clamp BEFORE the floor comparison (issue #1508) — an ordinary
        // script's value is always well under the cap, so this is a no-op for
        // every real card except the rare "if always assumes then" / literal
        // sentinel-amount outliers the cap exists to bound.
        const bounded = Math.min(
            chars.dslSpellValue + (standing ?? 0) + delayed,
            MAX_LATENT_SCRIPT_VALUE
        );
        // Issue #5560 — a measured NEGATIVE one-shot reading (a Wheel of
        // Fortune that refills the opponent's one card against the caster's
        // seven) stays floored at zero: a one-shot held is an option, never a
        // liability, and casting it realises the loss the floor declines, so
        // holding already wins. Unfloored, the held price would only shrink
        // that margin. A standing lock or a measured standing reading is
        // different — both faces read one Differential, so it reads below
        // nothing while standing (above), and an engine in hand is an option
        // too (`held`).
        return held(bounded);
    }
    // No spell and no standing reading: the card has nothing the floor could
    // be lifted for, so the fallback is the plain mana-value worth — unless it
    // is a Complete Script, whose every clause is one this reading prices
    // elsewhere (a self-consuming ability, the option
    // `withSelfConsumingOption` adds): it reads its own number, from 0.
    return Math.min(
        (chars.dslScriptComplete ? 0 : nonCreatureBodyRaw(chars.manaValue)) +
            delayed,
        MAX_LATENT_SCRIPT_VALUE
    );
}

/** A non-creature's standing reading (`dslStandingAbilityValue`) plus what
 *  only its hand face reads: its ETB Abilities (`dslEtbAbilityValue`) and
 *  the mana source it becomes (`withManaSourceWorth`). `undefined` when the
 *  card carries none of them. */
function withHandFaceWorth(
    chars: Parameters<typeof latentValue>[0]
): number | undefined {
    const standing = withManaSourceWorth(chars);
    const etb = chars.dslEtbAbilityValue;
    if (etb === undefined) return standing;
    return (standing ?? 0) + etb;
}

/** A non-creature's standing reading (`dslStandingAbilityValue`) plus the
 *  hand worth of the mana source it becomes (`manaSourceShape`): the `mana`
 *  term's credit for that source (`manaSourceShapeWorth`, the one pricing),
 *  at the latent discount a body in hand takes — the source IS the
 *  permanent's body once in play, as a land's is. `undefined` when the card
 *  carries neither. */
function withManaSourceWorth(
    chars: Parameters<typeof latentValue>[0]
): number | undefined {
    const standing = chars.dslStandingAbilityValue;
    if (!chars.manaSourceShape) return standing;
    const discount =
        chars.creatureDiscount ?? DEFAULT_EVAL_WEIGHTS.latentCreatureDiscount;
    const mana =
        discount *
        manaSourceShapeWorth(
            chars.manaSourceShape,
            chars.manaSourceWeights ?? DEFAULT_EVAL_WEIGHTS
        );
    return (standing ?? 0) + mana;
}

/** Issue #9592 — `worth` lifted by a self-consuming ability's option: by its
 *  `uplift`, never past its `ceiling` — the net the activation yields — and
 *  never below `worth` itself. So the permanent in play reads above a blank
 *  one of the same body (a Clue above an empty artifact token), and trading
 *  it for its effect never reads as a loss this lift causes (issue #5145's
 *  invariant): what the activation gives up is at most what it buys, or what
 *  the permanent already read without the option. */
export function withSelfConsumingOption(
    worth: number,
    option: SelfConsumingOption | undefined
): number {
    if (!option) return worth;
    return Math.max(
        worth,
        Math.min(worth + option.uplift, option.ceiling, MAX_LATENT_SCRIPT_VALUE)
    );
}

/** Issue #5163 (ADR 0151) — true for a non-creature, non-land PERMANENT whose
 *  static effects are ALL standing locks the restriction pricing
 *  (`ai/restrictionPricing.ts`) reads whole, reaching the whole battlefield
 *  rather than one host or itself:
 *   - an untap restriction neither host- nor self-scoped that is a hard skip
 *     (Stasis, Meekstone) or a cap over lands (Winter Orb) — a cap over
 *     creatures (Smoke) is not priced;
 *   - a battlefield-scanned attack prohibition (Moat), unless the card makes
 *     a choice as it enters (Teferi's Moat's colour), which the board a card
 *     in hand would leave behind does not hold yet.
 *  Any other static beside them (Elephant Grass's attack tax) is a clause the
 *  pricing does not read, so the card is not measured and keeps its floor.
 *  Its worth is a Symmetric Effect's — the board decides its sign — so on a
 *  real board it is MEASURED (`standingLockValue`), and the same reading
 *  prices it in hand and on the battlefield. A host-scoped lock (Merseine)
 *  is not one: in hand its host is not chosen yet. */
export function declaresStandingLock(def: CardDefinition): boolean {
    if (
        def.types.includes("Creature") ||
        def.types.includes("Land") ||
        !carriesStandingAbilityWorth(def)
    ) {
        return false;
    }
    const statics = def.staticEffects ?? [];
    return (
        statics.length > 0 &&
        statics.every((effect) => {
            if (effect.kind === "global-attack-restriction") {
                return !def.entersWith?.asEnters?.length;
            }
            if (effect.kind !== "untap-restriction") return false;
            if (effect.appliesToHost || effect.appliesToSelf) return false;
            return effect.maxUntap === 0 || isLandOnlyFilter(effect.filter);
        })
    );
}

/** A `PermanentFilter` naming exactly the Land type and nothing else. */
function isLandOnlyFilter(filter: PermanentFilter): boolean {
    const types = filter.types;
    const onlyLand = Array.isArray(types)
        ? types.length === 1 && types[0] === "Land"
        : types === "Land";
    return onlyLand && Object.keys(filter).length === 1;
}

/** `ctx` (context-free) carrying the board's one reading an ETB Ability
 *  resolves on: what a sacrifice of the controller's own permanents costs on
 *  the board the card enters (`LatentLens.enteredSacrificeUnits`). Every
 *  other ability reading stays context-free — its targets are chosen on a
 *  future board — and `etbGrounding` hands the reading to the ETB walk
 *  alone. */
/** `ctx` reading a held card's `if` predicates off `predicateHolds` (the
 *  board lens's, `ai/heldPredicate.ts`): the one board reading a creature's
 *  context-free ability walk takes. `ctx` itself when there is none. */
function withHeldPredicates(
    ctx: GroundingContext,
    predicateHolds: LatentLens["predicateHolds"]
): GroundingContext {
    if (predicateHolds === undefined) return ctx;
    const lens = contextFreeLatentLens(ctx.latent.weights);
    lens.predicateHolds = predicateHolds;
    return withLatentLens(ctx, lens);
}

function withEnteredSacrifice(
    ctx: GroundingContext,
    entered: NonNullable<LatentLens["enteredSacrificeUnits"]>,
    onRead: () => void
): GroundingContext {
    const lens = contextFreeLatentLens(ctx.latent.weights);
    lens.predicateHolds = ctx.latent.predicateHolds;
    lens.enteredSacrificeUnits = (filter, count) => {
        const units = entered(filter, count);
        if (units !== undefined) onRead();
        return units;
    };
    return withLatentLens(ctx, lens);
}

/** Derive the two DSL-script value pieces from a `CardDefinition` (context-free
 *  grounding — the card's worth in hand). Split out so both the id-keyed and
 *  the live-instance `cardValue` entry points share one derivation. */
export function dslLatentPieces(
    def: ExpandedCardDefinition,
    /** Issue #3398 — the board the card is being valued against, when the
     *  caller has one. Only the SPELL script reads it (a targeted, board-
     *  affecting Op prices at its best legal victim's realised loss); a
     *  creature's ABILITY scripts are valued context-free, since their
     *  targets are chosen on a future board, not this one — except a
     *  creature whose own ETB sacrifices it (issue #5014), which is a spell
     *  when hard-cast and reads this board. An ability's `if` predicates
     *  are the other exception: they are read on this board
     *  (`predicateHolds`), the one board a held card has. */
    board?: LatentLens,
    /** Issue #3406 — the latent unit prices the caller's evaluation runs at.
     *  Defaulted to the production vector for every caller that has no vector
     *  of its own; `evaluate` passes `weights.latent`, so a probe under a
     *  different vector prices the DSL half at THAT vector rather than at the
     *  committed one. Without it, `evaluate(s, id, W)` is not a function of
     *  `W` and no weight fit over it can reproduce itself. */
    latent: LatentWeights = DEFAULT_EVAL_WEIGHTS.latent,
    /** Issue #4897 — the route the card is cast along: "hand" by default,
     *  "escape" for a graveyard card with printed escape. */
    route: LatentCastRoute = "hand"
): {
    dslSpellValue?: number;
    dslAbilityValue?: number;
    dslDelayedTemplateValue?: number;
    dslStandingAbilityValue?: number;
    dslSpellValueMeasured?: boolean;
    dslStandingAbilityMeasured?: boolean;
    heldEngineFraction?: number;
    dslScriptComplete?: boolean;
    standingLockValue?: number;
    etbSelfSacrificeWeight?: number;
    endStepSelfSacrificeWeight?: number;
    endStepAttackValue?: number;
    etbSacrificeMeasured?: boolean;
    selfConsumingOption?: SelfConsumingOption;
    dslLoyaltyAbilityValue?: number;
    manaSourceShape?: ManaSourceShape;
    dslEtbAbilityValue?: number;
} {
    const dslSpellValue = dslSpellScriptValue(def, board, latent);
    const selfSacrificeWeight = etbSelfSacrificeWeight(def, route);
    // A creature whose own ETB sacrifices it is, hard-cast, a spell: its ETB
    // script is the whole payoff, so it is grounded on the board lens the
    // non-creature branch uses (issue #3398) rather than context-free
    // (issue #5014) — three damage with no creature to hit goes face, not at
    // the representative victim's price. Creatures only: the non-creature
    // branch never reads `dslAbilityValue`, and the lens's `measured` flag
    // must stay its spell script's own.
    const abilityCtx = withHeldPredicates(
        contextFreeGrounding(latent),
        board?.predicateHolds
    );
    const isCreatureCard = def.types.includes("Creature");
    let etbSacrificeMeasured = false;
    const dslAbilityValue = dslAbilityScriptValue(
        def,
        board && selfSacrificeWeight > 0 && isCreatureCard
            ? withLatentLens(abilityCtx, board)
            : board?.enteredSacrificeUnits && isCreatureCard
              ? withEnteredSacrifice(
                    abilityCtx,
                    board.enteredSacrificeUnits,
                    () => (etbSacrificeMeasured = true)
                )
              : abilityCtx
    );
    // Only a value the lens actually ANSWERED counts as measured — a
    // board that could not resolve the card's target slots leaves the
    // pre-#3398 representative valuation, floor included. Read BEFORE the
    // standing reading below, whose engine differential answers on the same
    // board and must not pass for the spell script's measurement.
    const dslSpellValueMeasured =
        dslSpellValue !== undefined && board?.measured() === true;
    // Issue #5145 — only a NON-CREATURE PERMANENT reads it: a creature
    // already carries its abilities in `dslAbilityValue`, and an
    // instant/sorcery has no standing abilities on the battlefield to
    // value (flashback-style grants are not a permanent's worth). A land
    // reads it too (issue #5155) — its mana abilities are scored by the
    // mana term, so the reader skips them, and only its utility abilities
    // count.
    const standingWorth = carriesStandingAbilityWorth(def);
    // Issue #5164 (ADR 0151) — a standing engine on every player's step is
    // read against this board (`eachStepDifferentialValue`), with its own
    // measured flag.
    const engine =
        board && standingWorth && carriesEachStepEngine(def)
            ? engineLensOf(board, latent)
            : undefined;
    const dslStandingAbilityValue = standingWorth
        ? dslStandingAbilityScriptValue(
              def,
              contextFreeGrounding(latent),
              engine
          )
        : undefined;
    return {
        dslSpellValue,
        dslAbilityValue,
        // CR 603.7a (issue #3383) — the non-creature branch's own reading of
        // the card's delayed-trigger templates, discounted exactly as an
        // ability script is (they are a future, conditional payoff in the same
        // sense). The creature branch never reads this field: its
        // `dslAbilityValue` already carries the same templates, merged by the
        // ability reader.
        dslDelayedTemplateValue: dslLatentDelayedTemplateValue(
            def,
            contextFreeGrounding(latent)
        ),
        etbSelfSacrificeWeight: selfSacrificeWeight,
        endStepSelfSacrificeWeight: endStepSelfSacrificeWeight(def, route),
        endStepAttackValue: endStepAttackValue(def, latent, route),
        etbSacrificeMeasured,
        dslStandingAbilityValue,
        dslSpellValueMeasured,
        dslStandingAbilityMeasured: engine?.measured() === true,
        // Issue #8295 — the board lens leaves it out once the card stands.
        heldEngineFraction:
            engine?.measured() === true ? board?.heldEngineFraction : undefined,
        // Issue #5161 (ADR 0151) — read by the NON-CREATURE branch only.
        dslScriptComplete: isCompleteScript(def),
        // Issue #9592 — read by the NON-CREATURE branch only, so only the
        // class that carries standing ability worth reads it. An ability
        // whose target can be a foreign permanent reads `board` (issue
        // #9597): with none it reads nothing.
        selfConsumingOption: standingWorth
            ? dslSelfConsumingOption(def, contextFreeGrounding(latent), board)
            : undefined,
        // Issue #5163 (ADR 0151) — a standing lock in hand, measured on the
        // board the lens is attached to; context-free (no lens) it stays
        // unmeasured and keeps the floor.
        standingLockValue:
            declaresStandingLock(def) ||
            declaresDamageShield(def) ||
            declaresSpellCostModifier(def)
                ? board?.standingLockWorth?.()
                : undefined,
        // Issue #9973 — read by the NON-CREATURE branch only; `undefined` for
        // every card without a printed starting loyalty (CR 306.5b).
        dslLoyaltyAbilityValue: def.types.includes("Planeswalker")
            ? dslLoyaltyAbilityValue(def, contextFreeGrounding(latent))
            : undefined,
        // Read by the NON-CREATURE branch only; the battlefield face
        // (`cardValue`, `evaluate.ts`) drops it for the `mana` term.
        manaSourceShape: handManaSourceShape(def),
        // CR 603.6a — read by the NON-CREATURE branch only, on `board` when
        // one is attached (its target reads the best legal victim there).
        // Read after `dslSpellValueMeasured`, which is the spell's own flag.
        // The battlefield face (`cardValue`, `evaluate.ts`) drops it.
        dslEtbAbilityValue: capped(
            dslHandEtbAbilityValue(def, groundedOn(board, latent))
        ),
    };
}

/** `undefined`, or `value` under `MAX_LATENT_SCRIPT_VALUE`. */
function capped(value: number | undefined): number | undefined {
    return value === undefined
        ? undefined
        : Math.min(value, MAX_LATENT_SCRIPT_VALUE);
}

/** The context-free grounding at `latent`, carrying `board` when given: the
 *  one an ETB Ability is read under, whose target `board` answers
 *  (`etbGrounding`). */
function groundedOn(
    board: LatentLens | undefined,
    latent: LatentWeights
): GroundingContext {
    const ctx = contextFreeGrounding(latent);
    return board ? withLatentLens(ctx, board) : ctx;
}

/** Issue #5164 — the lens a standing engine is read against: the
 *  context-free lens with `board`'s Differential Reading, under a measured
 *  flag of its own. */
function engineLensOf(board: LatentLens, latent: LatentWeights): LatentLens {
    const differential = board.eachPlayerDifferential;
    let measured = false;
    return {
        ...contextFreeLatentLens(latent),
        ...(differential
            ? {
                  eachPlayerDifferential(valueSide) {
                      const total = differential(valueSide);
                      if (total !== undefined) measured = true;
                      return total;
                  },
              }
            : {}),
        // Issue #11273 — an engine's token Op reads the board's doublers.
        ...(board.tokenYield ? { tokenYield: board.tokenYield } : {}),
        measured: () => measured,
    };
}

/** DSL pieces from a card's REGISTRY id — the projection-safe entry point for
 *  the live-instance `cardValue` (evaluate.ts). A `CardInstanceState.card` blob
 *  is stripped to `{ id }` by the wire projection, so the DSL scripts must be
 *  re-derived from the registry `CardDefinition` (keyed by the id that survives
 *  the wire), NEVER read off the fat instance blob. Returns `{}` for an unknown
 *  id (a token / off-registry card — it keeps the `base + MV` fallback). */
export function dslLatentPiecesById(
    cardId: string,
    board?: LatentLens,
    /** Issue #3406 — see `dslLatentPieces`. */
    latent: LatentWeights = DEFAULT_EVAL_WEIGHTS.latent
): {
    dslSpellValue?: number;
    dslAbilityValue?: number;
    dslDelayedTemplateValue?: number;
    dslStandingAbilityValue?: number;
    dslSpellValueMeasured?: boolean;
    dslStandingAbilityMeasured?: boolean;
    heldEngineFraction?: number;
    dslScriptComplete?: boolean;
    standingLockValue?: number;
    etbSelfSacrificeWeight?: number;
    endStepSelfSacrificeWeight?: number;
    endStepAttackValue?: number;
    etbSacrificeMeasured?: boolean;
    selfConsumingOption?: SelfConsumingOption;
    dslLoyaltyAbilityValue?: number;
    manaSourceShape?: ManaSourceShape;
    dslEtbAbilityValue?: number;
} {
    const def = tryGetDefinition(cardId);
    return def ? dslLatentPieces(def, board, latent) : {};
}

/** Realized (in-play) DSL ability worth of a permanent from its REGISTRY id —
 *  the projection-safe entry point the board evaluator (`evaluateCreature`)
 *  adds ON TOP of the creature body so a utility creature IN PLAY is valued
 *  above a vanilla of the same size (review #1440). Un-discounted (its
 *  abilities are usable now), unlike the latent in-hand pieces. Derived from
 *  the registry `CardDefinition` keyed by the id that survives the wire
 *  projection — never the stripped fat `card.card` blob. Returns 0 for an
 *  unknown id (a token / off-registry card).
 *
 *  `self` is the live permanent whose worth is being read. It decides each
 *  triggered ability's CR 603.4 check-time gate (issue #1936): an Evoke
 *  Incarnation IN PLAY is charged its self-sacrifice only when it was actually
 *  evoked — a hard-cast one used to eat the same cost for a trigger that can
 *  never fire on it. Omit it and a gated ability is merely weighted. */
export function dslRealizedAbilityValueById(
    cardId: string,
    self?: PermanentView,
    /** Issue #3406 — see `dslLatentPieces`. The realized (in-play) half leaked
     *  the committed vector the same way the latent half did: a creature whose
     *  worth is mostly its ability script priced identically under every
     *  vector, so the fit's probe could not move it. */
    latent: LatentWeights = DEFAULT_EVAL_WEIGHTS.latent,
    /** Issue #5576 (ADR 0151) — the board the permanent stands on, from its
     *  controller's seat, asked for only when the card is an each-step engine
     *  NOT PRINTED a creature (a Howling Mine animated by March of the
     *  Machines): its creature face then reads the engine by the same
     *  Differential Reading its non-creature board face takes
     *  (`dslLatentPieces` → `engineLensOf`), so animating it never makes the
     *  engine vanish. Issue #5626 — a PRINTED creature's engine (Magus of
     *  the Vineyard) reads the board too: without it the engine reads
     *  nothing on the creature face (ADR 0151 §1); its firings keep weight 1
     *  (issue #5151's scope). Lazy: building the lens is a board walk every
     *  other creature at every leaf must not pay. */
    board?: () => LatentLens | undefined
): number {
    const def = tryGetDefinition(cardId);
    if (!def) return 0;
    const lens = board && carriesEachStepEngine(def) ? board() : undefined;
    return dslRealizedAbilityScriptValue(
        def,
        contextFreeGrounding(latent),
        self,
        lens && engineLensOf(lens, latent)
    );
}

/** The standing-ability worth a LAND IN PLAY contributes to its controller's
 *  `permanents` term, from its REGISTRY id (projection-safe, like
 *  `dslRealizedAbilityValueById`): the same `"standing"` reading its hand face
 *  takes through `latentValue` (mana abilities skipped — the `mana` term
 *  scores them beside this; an ability that sacrifices the land is read as
 *  the option it gives, `withSelfConsumingOption`), clamped to the same
 *  `[0, MAX_LATENT_SCRIPT_VALUE]` band, so the two faces move together and
 *  playing the land is never a value loss this reading causes. A land has no
 *  `nonCreatureBodyValue` on the board (its body IS the mana term), so this
 *  is the only script worth a land carries there (issue #5155). 0 for a land
 *  with no readable non-mana ability (a basic, a dual) and for an unknown
 *  id. Not restricted to lands by type: the caller branches on `isLand`. */
export function standingAbilityValueById(
    cardId: string,
    latent: LatentWeights = DEFAULT_EVAL_WEIGHTS.latent,
    /** Issue #9597 — the board the land stands on, from its controller's
     *  seat, asked for only when a self-consuming ability's target can be a
     *  foreign permanent (`readsSelfConsumingOptionOnBoard`, Strip Mine): its
     *  option is read there, as the hand face reads it. Lazy, like
     *  `dslRealizedAbilityValueById`'s. */
    board?: () => LatentLens | undefined
): number {
    const def = tryGetDefinition(cardId);
    if (!def || !carriesStandingAbilityWorth(def)) return 0;
    // Read at every leaf for every land on both battlefields (review #5155):
    // a basic or a dual — the bulk of them — carries nothing the reader could
    // see, so answer it without building the ability walk.
    if (
        !(def.triggeredAbilities?.length ?? 0) &&
        (def.activatedAbilities ?? []).every(isManaAbilityDefinition)
    ) {
        return 0;
    }
    const ctx = contextFreeGrounding(latent);
    const standing = dslStandingAbilityScriptValue(def, ctx);
    // Issue #9592 — the same self-consuming option the hand face reads
    // (`latentValue`), so the two faces still move together.
    const lens =
        board && readsSelfConsumingOptionOnBoard(def) ? board() : undefined;
    return withSelfConsumingOption(
        Math.max(0, Math.min(standing ?? 0, MAX_LATENT_SCRIPT_VALUE)),
        dslSelfConsumingOption(def, ctx, lens)
    );
}

/** Issue #6334 — the ETB Abilities of a card that will ENTER the battlefield
 *  without being cast (a delayed return from exile, CR 603.7a), from its
 *  REGISTRY id (projection-safe), valued against `board`: their targets are
 *  chosen on that board's next step, not on a future one. Capped like every
 *  latent script reading. 0 for an unknown id or a card with no ETB Ability. */
export function dslEtbAbilityValueById(
    cardId: string,
    board: LatentLens | undefined,
    latent: LatentWeights = DEFAULT_EVAL_WEIGHTS.latent
): number {
    const def = tryGetDefinition(cardId);
    if (!def) return 0;
    return Math.min(
        dslEtbAbilityScriptValue(def, groundedOn(board, latent)),
        MAX_LATENT_SCRIPT_VALUE
    );
}

/** Issue #4758 — the in-flight value of one ETB Ability, from its source's
 *  REGISTRY id (projection-safe, like `dslRealizedAbilityValueById`). */
export function dslEtbAbilityInFlightValueById(
    cardId: string,
    abilityId: string,
    self?: PermanentView,
    latent: LatentWeights = DEFAULT_EVAL_WEIGHTS.latent,
    /** Issue #4901 — see `dslEtbAbilityInFlightValue`. */
    source?: { worth: () => number; route: LatentCastRoute }
): number {
    const def = tryGetDefinition(cardId);
    return def
        ? dslEtbAbilityInFlightValue(
              def,
              abilityId,
              contextFreeGrounding(latent),
              self,
              source
          )
        : 0;
}

/** CR 122.6 / CR 614.1c — what the counters a creature enters with add to its
 *  printed P/T, so its worth off the battlefield is the body it will really
 *  have: a printed 7/7 entering with six -1/-1 counters is held as a 1/1, and
 *  reading it as a 7/7 made the Bot keep it in hand for good (issue #8177). A
 *  count fixed at cast time (X, kicker, sunburst) is not known in hand and
 *  reads as nothing; a counter that is not a P/T one moves no stat. */
export function entryCounterPtDelta(
    def: Pick<CardDefinition, "entersWith"> | null | undefined
): { power: number; toughness: number } {
    const delta = { power: 0, toughness: 0 };
    const entries = def?.entersWith?.counters ?? [];
    for (let i = 0; i < entries.length; i++) {
        const { type, count } = entries[i];
        const pt = typeof count === "number" ? parsePtCounter(type) : null;
        if (!pt || typeof count !== "number") continue;
        delta.power += pt.power * count;
        delta.toughness += pt.toughness * count;
    }
    return delta;
}

/** Latent worth of a card from its registry id alone — the resolution-choice
 *  entry point (ADR 0018, issue #197), and the Bot Drafter Pick Heuristic's
 *  card-quality term (issue #1113, PRD #1107 story 29). Derives the value from
 *  the `CardDefinition` (base P/T, mana value, keywords, `aiValue`, and the
 *  DSL-derived Effect Script value, PRD #1423) via the `latentValue` core
 *  above. Returns 0 for an unknown id (a token or a card the registry lacks —
 *  it simply ranks lowest). */
export function cardValueById(
    cardId: string,
    /** Issue #3406 — see `dslLatentPieces`. */
    latent: LatentWeights = DEFAULT_EVAL_WEIGHTS.latent,
    /** Issue #4897 — see `dslLatentPieces`. */
    route: LatentCastRoute = "hand",
    /** Issue #5012 — the creature-in-hand discounts of the vector `latent`
     *  belongs to. Absent = the committed vector's, which is right for the
     *  callers with no search vector (Bot Drafter, bot view). */
    discounts?: LatentCreatureDiscounts
): number {
    const def = tryGetDefinition(cardId);
    if (!def) return 0;
    const entry = entryCounterPtDelta(def);
    return latentValue({
        creatureDiscount: discounts?.creature,
        flashCreatureDiscount: discounts?.flash,
        isCreature: def.types.includes("Creature"),
        power: (def.power ?? 0) + entry.power,
        toughness: (def.toughness ?? 0) + entry.toughness,
        manaValue: manaValue(def.manaCost),
        staticAbilities: def.staticAbilities ?? [],
        aiValue: def.aiValue,
        ...dslLatentPieces(def, undefined, latent, route),
    });
}
