// DSL-derived card valuation (PRD #1423, issue #1426; aiEffects shadow-script
// mechanism, issue #1431) — the bridge between the per-Op value model
// (`opValuers.ts`) and the latent `cardValue` primitive (`../cardValue.ts`).
// Reads a `CardDefinition`'s Effect Script(s) under CONTEXT-FREE grounding
// (the card's worth in hand) and returns the two scalar pieces the
// `latentValue` precedence composes:
//
//   • spell-script value — a NON-CREATURE's resolution: a real `effects[]`
//     script if present, else its `aiEffects` valuation-only shadow script
//     (issue #1431) if present — both walked through the SAME `OP_VALUERS`.
//     `undefined` when the card has neither (a bare `resolve()` /
//     `effect`-shorthand card) — the signal to fall back to `aiValue`/
//     `base + MV`.
//   • ability-script value — a permanent's activated + triggered ability
//     scripts (real `effects[]`, else `aiEffects`), summed and discounted
//     (conditional / one-shot value on top of the body). 0 when it has none.
//
// Kept isomorphic (types + pure `valueEffectScript`) so it rides in the
// client-importable `cardValue` barrel.

import { namesOnlyYours } from "../targetFilters";
import type {
    CardDefinition,
    ExpandedCardDefinition,
    AbilityMode,
    ActivatedAbility,
    EffectOp,
    GameEventType,
    ModeSelection,
    PermanentView,
    TargetRequirement,
    TriggeredAbility,
    TriggerStateView,
} from "../../cards/types";
import { announceableModeCombinations, NO_MODE_FACTS } from "../modeSelection";
import { isManaAbilityDefinition } from "../constants";
import {
    manaSourceShapeOf,
    pricesActivatedManaAbility,
    type ManaSourceShape,
} from "./manaSourceWorth";
import {
    contextFreeGrounding,
    withGraveyardSource,
    withHostPlayer,
    withLatentLens,
    type GroundingContext,
    type HostPlayer,
    type LatentLens,
    type StepGate,
} from "./grounding";
import type { LatentWeights } from "./evalWeights";
import {
    BINDING_ONLY_OPS,
    SAC_SELF_COST,
    STRUCTURAL_CONSTRUCTS,
    VALUED_OR_STRUCTURAL,
    addValues,
    eachStepDifferentialValue,
    isEachStepEngineScript,
    isEachStepScopedScript,
    opBeneficence,
    valueEffectScript,
} from "./opValuers";
import { withTypedRepresentativeVictim } from "./representativeVictim";
import {
    admitsPermanents,
    stepTargetHolds,
    tappedOnNextStepOf,
} from "./latentBoard";
import { activationCostPrice } from "./activationCostPrice";
import { withAnnouncedOpponents, type TargetAnnouncement } from "./targetSlots";
import type { CardInstanceState } from "../state";
import type { OpValue, ValueTag } from "./featureBasis";
import {
    firesOnOwnDeparture,
    firesOnOwnEntryAtAll,
    isEtbAbility,
    phaseHeadOf,
} from "./triggerHead";

/** A real `effects[]` script wins outright; otherwise fall back to the
 *  `aiEffects` valuation-only shadow script (issue #1431) — both are walked
 *  through the identical `OP_VALUERS` table, so the caller can't tell them
 *  apart from the resulting `{ points, tags }`. `undefined` when neither is
 *  present (the "no honest shadow script" case the catalogue guard governs). */
function effectiveScript(site: {
    effects?: EffectOp[];
    aiEffects?: EffectOp[];
}): EffectOp[] | undefined {
    if (site.effects && site.effects.length > 0) return site.effects;
    if (site.aiEffects && site.aiEffects.length > 0) return site.aiEffects;
    return undefined;
}

/** Standing ability scripts are conditional (a tap ability still has to be
 *  paid for and used), and the creature body already counts the permanent —
 *  so their LATENT script value is discounted before being added to the body
 *  (never doubled with it). An ETB Ability is not: casting the card fires it
 *  (issue #4758, `dslLatentAbilityScriptOpValue`). */
const ABILITY_SCRIPT_DISCOUNT = 0.5;

/** True when any part of `value` reads a BINDING (`{ ref: "$x" }`) at all — a
 *  deliberate OVER-APPROXIMATION of "this body's subject is a scheduling-time
 *  capture" (`delayedTriggerTemplateOpValue` below), erring in the direction
 *  that is safe: a template the reader is unsure of contributes nothing, which
 *  is exactly what it contributed before the reader existed. So it also fires
 *  on `{ ref: "$source" }` and on a body that binds its own variable and reads
 *  it back — neither is a payload capture, and neither ships on a template
 *  today. It zeroes the WHOLE template rather than the offending Op, same
 *  reason.
 *
 *  It is NOT too narrow, which is the half that would matter: every payload
 *  key is bound as `$name` by `runDelayedTriggerBody`
 *  (`gre/effects/interpreter.ts`) and every read of a binding in the
 *  interpreter goes through `{ ref }` — a capture has no bare-string channel
 *  into the body.
 *
 *  Walks plain data only: an Effect Script is JSON by construction
 *  (`validateEffectScript`'s purity rule), so there is nothing else to descend
 *  into. */
function readsBinding(value: unknown): boolean {
    if (Array.isArray(value)) return value.some(readsBinding);
    if (value !== null && typeof value === "object") {
        if (typeof (value as { ref?: unknown }).ref === "string") return true;
        return Object.values(value).some(readsBinding);
    }
    return false;
}

/** True when the card carries an `aiEffects` valuation-only shadow script
 *  ANYWHERE (card site or any ability site, issue #1431). A shadow is the
 *  author's stand-in for a whole `resolve()` RESOLUTION — scheduling included
 *  — so a template valued on top of it would count the delayed half twice. */
function carriesShadowScript(def: ExpandedCardDefinition): boolean {
    const sites: { aiEffects?: EffectOp[] }[] = [
        def,
        ...(def.activatedAbilities ?? []),
        ...(def.triggeredAbilities ?? []),
    ];
    return sites.some((s) => (s.aiEffects?.length ?? 0) > 0);
}

/** CR 603.7a (issue #3383) — the `{ points, tags }` of the card's own
 *  `delayedTriggers[]` TEMPLATES, the array no valuer read at all until this
 *  reader: a real `effects[]` on a template was worth exactly zero, so
 *  Mishra's Bauble — whose whole point is its delayed `draw` — priced as if
 *  the draw did not exist.
 *
 *  Valued through the SAME `valueEffectScript` / `OP_VALUERS` path an ability
 *  script uses, and — deliberately — with NO discount for the wait, so a body
 *  scheduled from a named template and the identical body scheduled INLINE by
 *  the `delayedTrigger` Op (ADR 0048, whose valuer recurses straight into
 *  `op.effects`) price identically. The two paths disagreeing would make the
 *  bot's opinion of a card depend on its authoring form.
 *
 *  Three exclusions, every one fail-CLOSED (an excluded template contributes
 *  nothing, exactly as today) and every one a PREDICATE over the shape rather
 *  than a per-card list (ADR 0102):
 *
 *  1. **No `effects[]`** — a `resolve()`-only template has no script to walk,
 *     the same convention `effectiveScript` applies everywhere else.
 *  2. **The body reads a BINDING** (`{ ref: "$targetId" }`) — the subject is
 *     a scheduling-time capture the context-free reader cannot place, and
 *     guessing is actively wrong-signed: Stone Giant's
 *     `destroy { ref: "$targetId" }` destroys the CONTROLLER'S OWN creature
 *     (the one it just gave flying) and prices as +110 of opponent removal;
 *     Krovikan Elementalist's `sacrifice` charges its optional ability's cost
 *     while the benefit that ability pays for is a `resolve()` the reader
 *     cannot see. Dragon Whelp rides the same exclusion and is the
 *     CONDITIONAL-arm case besides (its template is scheduled only at the
 *     fourth activation).
 *  3. **The card carries an `aiEffects` shadow anywhere** — see
 *     `carriesShadowScript`.
 *
 *  What survives is the shape the reader can honestly price: a body with no
 *  captured subject, on a card whose resolution arms it unconditionally — the
 *  next-upkeep cantrip rider (Mishra's Bauble, Clairvoyance, Portent, Barbed
 *  Sextant). WHICH ability arms a template is not statically discoverable
 *  (scheduling happens inside a `resolve()`), so a conditionally-armed
 *  capture-free template would be over-counted; none exists in the catalogue,
 *  and `delayedTriggerTemplateValue.bot.test.ts` pins the whole classification
 *  so a new template reds until it is reviewed. */
export function delayedTriggerTemplateOpValue(
    def: ExpandedCardDefinition,
    ctx: GroundingContext = contextFreeGrounding()
): OpValue | undefined {
    // Almost no card carries a template at all, and this runs per hand card
    // per ISMCTS leaf — answer those before `carriesShadowScript` allocates its
    // site list (PR review finding 6).
    if (!def.delayedTriggers?.length) return undefined;
    if (carriesShadowScript(def)) return undefined;
    let acc: OpValue | undefined;
    const templateList = def.delayedTriggers;
    for (let i = 0; i < templateList.length; i++) {
        const template = templateList[i];
        const script = template.effects;
        if (!script || script.length === 0) continue;
        if (readsBinding(script)) continue;
        const value = valueEffectScript(script, ctx);
        acc = acc ? mergeOpValue(acc, value) : value;
    }
    return acc;
}

/** Weight on the script value of a triggered ability whose gate is
 *  `{ undecidable: true }` — a CR 603.4 check-time condition the reader cannot
 *  reconstruct (it reads the firing event or the wider board).
 *
 *  **Face value — a deliberate no-op** (issue #1936, PR #1962 review). The
 *  precedent that governs an unresolvable STATE predicate in this codebase is
 *  `case "if"` in `opValuers.ts`, which values a conditional branch at 1.0 —
 *  UNLESS the predicate reads as a `coinFlipSeries` win-check (issue #4470),
 *  the one exception where the condition is a genuinely random CR 705 outcome
 *  rather than an authoring-form discriminator, and 0.5 ** count IS the true
 *  expectation. `coinFlip`'s even-odds split is the same exception, one
 *  construct over. A RESOLVABLE predicate is not discounted either: it is
 *  decided, on the board a held card is valued against
 *  (`ai/heldPredicate.ts`), and only a false one drops its branch.
 *
 *  Discounting here would penalise AUTHORING FORM rather than semantics.
 *  `{ undecidable }` is overwhelmingly not "an uncertain condition" but an
 *  event DISCRIMINATOR living in `condition:` only because `scope`/`filter`
 *  can't express it: saga chapter dispatch (CR 715.2b guarantees each chapter
 *  fires exactly once), Skullclamp's `wasAttachedToLeaver`, the nth-spell /
 *  nth-draw counters on Cori-Steel Cutter / Ledger Shredder / Faerie
 *  Mastermind, The One Ring's "if you cast it". A semantically identical
 *  `diedTrigger({ scope: "self" })` carries no gate at all — so a discount
 *  would make the two authoring forms disagree about the same predicate.
 *  Measured: 0.5 here halved 49 catalogue cards (History of Benalia
 *  168.1 → 84.05, Urza's Saga 80 → 40, The One Ring 45 → 22.5) to fix 5 that
 *  the decidable `{ onSelf }` branch below already fixes on its own. */
const UNDECIDABLE_GATE_WEIGHT = 1;

/** Weight on an `{ onSelf }` gate with NO instance to read — a card still in
 *  hand, where which way it will land (evoked vs hard-cast) is exactly the
 *  decision not yet made. Even odds is the honest expectation for a binary the
 *  reader is about to CHOOSE, and unlike the undecidable case above it is a
 *  narrow, semantically-real uncertainty: the same ability read on the
 *  realized (in-play) path is decided exactly, so the weight only ever applies
 *  to the latent reading. It cuts in BOTH directions and that symmetry is the
 *  point — a gated BONUS stops being counted as guaranteed, a gated COST stops
 *  being charged as certain. */
const UNDECIDED_SELF_GATE_WEIGHT = 0.5;

/** Issue #5151 — the trigger events that RECUR every turn by the turn's own
 *  structure (CR 500.1): a `PHASE_BEGIN` trigger fires at the beginning of a
 *  step or phase of every turn it is scoped to — an upkeep, a draw step, a
 *  combat step, an end step — for as long as its permanent stays. The ONE
 *  place this set is named; both readers of a standing ability consult it
 *  through `recurrenceWeight` below, never a local copy. An event raised by
 *  what players DO (a spell cast, a creature dying, an attack declared) is
 *  not recurring: nothing guarantees it happens again next turn. */
export const RECURRING_TRIGGER_EVENTS: readonly GameEventType[] = [
    "PHASE_BEGIN",
];

/** True when `event` (a `TriggeredAbility.event`, scalar or list) names a
 *  recurring turn-structure event — the list case reads "any member", the
 *  same way `triggerHandlesEventType` (`gre/triggers.ts`) matches one. */
export function isRecurringTriggerEvent(
    event: GameEventType | GameEventType[] | undefined
): boolean {
    if (event === undefined) return false;
    const events = Array.isArray(event) ? event : [event];
    return events.some((e) => RECURRING_TRIGGER_EVENTS.includes(e));
}

/** Issue #5151 — how many times a STANDING ability's script is expected to
 *  resolve over its permanent's life: `latent.recurrence` (the fitted turns
 *  the permanent survives) for a trigger on a recurring turn-structure event,
 *  1 for everything else:
 *
 *   - an activated ability (its gating is the cost, already valued, and how
 *     often it is used is the search's to find) — except one whose whole cost
 *     spends a FIXED budget the permanent enters with (`counterBudget`);
 *   - a one-shot trigger ("when you cast", "when it dies");
 *   - a graveyard- or exile-zoned trigger (CR 113.6b, `zone: "graveyard"` /
 *     `"exile"`): its source is a card in that zone, not a permanent with a
 *     lifetime. A graveyard card's trigger does what it does by leaving; an
 *     exiled card's is paced by its counter load, and the payoff that load
 *     schedules is read on the board by the evaluator's exile-waiting term
 *     (`ai/exileWaitingPayoff.ts`), never compounded here;
 *   - a recurring trigger whose script can REMOVE ITS OWN SOURCE — sacrifice,
 *     destroy, exile or move it out of play, at any depth and behind any
 *     guard: "at the beginning of your upkeep, sacrifice it", "return this
 *     Aura to its owner's hand", cumulative upkeep's "sacrifice it unless
 *     you pay" (PR #5333 review). The removal happens at most ONCE, and the
 *     script's whole reading is dominated by the charge for it (a guarded
 *     cumulative-upkeep sacrifice reads the same −20 as an unguarded one), so
 *     compounding it would charge the permanent's loss six times over. Weight
 *     1 is the pre-#5151 reading for the whole class; pricing the recurring
 *     PAYMENT apart from the one-time sacrifice is a refinement the reader
 *     does not make yet. */
function recurrenceWeight(
    ability: {
        event?: GameEventType | GameEventType[];
        zone?: TriggeredAbility["zone"];
        cost?: Partial<ActivatedAbility["cost"]>;
    },
    script: EffectOp[] | undefined,
    ctx: GroundingContext,
    entersWith: CardDefinition["entersWith"]
): number {
    if (ability.cost) return counterBudget(ability.cost, entersWith);
    if (!isRecurringTriggerEvent(ability.event)) return 1;
    if (ability.zone === "graveyard" || ability.zone === "exile") return 1;
    if (script && removesSource(script)) return 1;
    return ctx.latent.weights.recurrence;
}

/** How many times an activated ability whose WHOLE activation cost (CR 602.1a)
 *  is removing counters from its own source can be activated off the counters
 *  its permanent enters with: `floor(N / k)` for "enters with N counters" of
 *  the type the cost removes `k` of. A permanent with
 *  Fading 5 (CR 702.32a) pays five "remove a fade counter" activations.
 *  With no other cost leg (tap, mana, life), nothing paces the budget but
 *  the counters themselves (CR 118.3): it can be spent in one priority
 *  window, so this is a fact of the definition, not the search's to find.
 *  1 for every other activated ability, a counter count that is not a fixed
 *  number (`X`, sunburst) and a budget below two. */
export function counterBudget(
    cost: Partial<ActivatedAbility["cost"]>,
    entersWith: CardDefinition["entersWith"]
): number {
    const removal = cost.removeCounter;
    if (!removal || removal.count < 1) return 1;
    const onlyLeg = Object.entries(cost).every(
        ([leg, value]) =>
            leg === "removeCounter" || value === undefined || value === false
    );
    if (!onlyLeg) return 1;
    const stock = entersWith?.counters?.find((c) => c.type === removal.type);
    if (!stock || typeof stock.count !== "number") return 1;
    return Math.max(1, Math.floor(stock.count / removal.count));
}

/** The Ops that take their `target` off the battlefield for good, or out of
 *  play: named here for `removesSource` only. */
const SOURCE_REMOVING_OPS: ReadonlySet<string> = new Set([
    "sacrifice",
    "destroy",
    "exile",
    "moveZone",
]);

/** Does this script remove its own source (`{ ref: "$source" }`) at any
 *  nesting depth, on any branch, behind any guard? Deliberately broader than
 *  `sacrificesSource`: a conditional or guarded self-removal still bounds the
 *  trigger's lifetime, and the question here is "can this fire more than once
 *  with its source still around", not "is the body gone for certain". */
function removesSource(node: unknown): boolean {
    if (Array.isArray(node)) return node.some(removesSource);
    if (node === null || typeof node !== "object") return false;
    const op = node as { op?: unknown; target?: { ref?: unknown } };
    if (
        typeof op.op === "string" &&
        SOURCE_REMOVING_OPS.has(op.op) &&
        op.target?.ref === "$source"
    ) {
        return true;
    }
    return Object.values(node).some(removesSource);
}

/** How much of a triggered ability's script value survives its check-time gate
 *  (CR 603.4) — 1 when it always fires, 0 when the gate is decidably false for
 *  `self`, and for the two un-decided cases the weights above.
 *
 *  `self` is the SOURCE PERMANENT being valued, and is only available on the
 *  realized (in-play) path.
 *
 *  Activated abilities carry no gate (their gating is the activation cost,
 *  already valued) and always score 1. */
function gateWeight(
    ability: { gate?: TriggeredAbility["gate"] },
    self: PermanentView | undefined
): number {
    const gate = ability.gate;
    if (!gate) return 1;
    if ("undecidable" in gate) return UNDECIDABLE_GATE_WEIGHT;
    if (!self) return UNDECIDED_SELF_GATE_WEIGHT;
    return gate.onSelf(self) ? 1 : 0;
}

/** The full DSL-derived `{ points, tags }` of a NON-CREATURE card's spell
 *  script — its real `effects[]` if present, else its `aiEffects` shadow
 *  script (issue #1431), both walked through the identical `OP_VALUERS`.
 *  `undefined` when the card carries neither (see `dslSpellScriptValue`
 *  below). Exposes the TAGS alongside the scalar (`dslSpellScriptValue`
 *  strips them) for a caller that needs to know WHICH feature dimension the
 *  script loads onto — the choice-node `priorFor` seam's context-aware
 *  removal-target bonus (issue #1433) is the first such reader. Defaults to
 *  CONTEXT-FREE grounding (a card's worth in hand); a context-aware caller
 *  passes its own `GroundingContext` (`contextAwareGrounding`, PRD #1423). */
export function dslSpellScriptOpValue(
    def: CardDefinition,
    ctx: GroundingContext = contextFreeGrounding()
): OpValue | undefined {
    const script = effectiveScript(def);
    if (script)
        return valueEffectScript(script, withAnnouncedOpponents(ctx, def));
    return modesScriptOpValue(def, ctx);
}

/** A CAST-TIME modal spell (CR 601.2b–c / 700.2, `modes[]`) carries its
 *  resolution in per-mode Effect Scripts, not in a card-level `effects[]` —
 *  so the plain script reader above finds nothing. Value it at its best
 *  announceable mode COMBINATION (`bestModeCombinationOpValue`); for a
 *  one-mode list that is its best mode. */
function modesScriptOpValue(
    def: CardDefinition,
    ctx: GroundingContext
): OpValue | undefined {
    return bestModeCombinationOpValue(def.modes, def.modeSelection, ctx);
}

/** The facts a context-free valuation announces under: no board, no kicker —
 *  a conditional count's `when` never holds, so a card is valued at the count
 *  it is guaranteed, never at one a Wizard or a kicker would unlock. */
const CONTEXT_FREE_MODE_FACTS = NO_MODE_FACTS;

/** The value of a mode list (a spell's or an ability's, CR 700.2) at its best
 *  announceable COMBINATION (issue #2265, ADR 0094). The chooser picks, so the
 *  list is worth the combination they would pick — but the modes INSIDE one
 *  combination all resolve (CR 700.2d / 608.2c), so their values COMPOSE:
 *  each instance is valued as its own script (its own target slots and
 *  bindings) and the instances add. That is deliberately not the
 *  `optionChoice` best-of recursion (`opValuers.ts`), where the arms compete.
 *  With no `selection` every combination is one mode, so this reduces to the
 *  best single mode — the historical read. Modes authored as `resolve()`
 *  closures contribute nothing (no script to walk); `undefined` when NO mode
 *  carries a script, which keeps the `aiValue` / `base + MV` fallback for a
 *  fully-imperative modal card. */
function bestModeCombinationOpValue(
    modes:
        | readonly (TargetAnnouncement & {
              id: string;
              effects?: EffectOp[];
              aiEffects?: EffectOp[];
          })[]
        | undefined,
    selection: ModeSelection | undefined,
    ctx: GroundingContext
): OpValue | undefined {
    if (!modes || modes.length === 0) return undefined;
    const valueById = new Map<string, OpValue>();
    for (let i = 0; i < modes.length; i++) {
        const mode = modes[i];
        const script = effectiveScript(mode);
        // CR 700.2c — a mode announces its own targets.
        if (script)
            valueById.set(
                mode.id,
                valueEffectScript(script, withAnnouncedOpponents(ctx, mode))
            );
    }
    if (valueById.size === 0) return undefined;
    let best: OpValue | undefined;
    const idsList = announceableModeCombinations({
        modes,
        selection,
        facts: CONTEXT_FREE_MODE_FACTS,
        isModeLegal: () => true,
        ownerName: "mode list",
    });
    for (let i = 0; i < idsList.length; i++) {
        const ids = idsList[i];
        let combined: OpValue | undefined;
        for (let j = 0; j < ids.length; j++) {
            const id = ids[j];
            const value = valueById.get(id);
            if (!value) continue;
            combined = combined ? addValues(combined, value) : value;
        }
        if (combined && (!best || combined.points > best.points)) {
            best = combined;
        }
    }
    return best;
}

/** `lists` best-first by the summed script value of their modes (ties keep the
 *  given order). A choice node opens only a handful of candidates, so a wide
 *  "choose three" must offer the lists worth most rather than the ones whose
 *  modes happen to be printed first. */
export function rankModeListsByScriptValue(
    modes: readonly (TargetAnnouncement & {
        id: string;
        effects?: EffectOp[];
        aiEffects?: EffectOp[];
    })[],
    lists: readonly string[][],
    ctx: GroundingContext = contextFreeGrounding()
): string[][] {
    const pointsById = new Map(
        modes.map((mode) => {
            const script = effectiveScript(mode);
            return [
                mode.id,
                script
                    ? valueEffectScript(
                          script,
                          withAnnouncedOpponents(ctx, mode)
                      ).points
                    : 0,
            ] as const;
        })
    );
    const worth = (ids: readonly string[]) =>
        ids.reduce((sum, id) => sum + (pointsById.get(id) ?? 0), 0);
    return lists
        .map((ids, i) => ({ ids, i, points: worth(ids) }))
        .sort((a, b) => b.points - a.points || a.i - b.i)
        .map(({ ids }) => ids);
}

/** The DSL spell-script value of a NON-CREATURE card (context-free): its real
 *  `effects[]` script if present, else its `aiEffects` shadow script (issue
 *  #1431) — either walked identically through `OP_VALUERS`. `undefined` when
 *  the card carries neither (a bare `resolve()` / `effect`-shorthand /
 *  `modes[]` card whose every mode is a `resolve()` closure — those fall back
 *  to `aiValue`/`base + MV`). A modal spell is valued at its BEST mode either
 *  way: a cast-time `modes[]` card via `modesScriptOpValue` below, a
 *  resolution-time `optionChoice` Op via the walker. */
export function dslSpellScriptValue(
    def: CardDefinition,
    /** Issue #3398 — the board the spell is being valued against, when the
     *  caller has one (`evaluate`'s hand term). Omitted, the valuation stays
     *  purely context-free and every targeted, board-affecting Op prices at
     *  exactly one representative victim — the pre-#3398 number. */
    board?: LatentLens,
    /** Issue #3406 — the latent unit prices this valuation runs at. Omitted,
     *  the production vector. An evaluation running on ANY other vector (the
     *  Weight Fit's probe, a `SearchVariant.evalWeights` ladder arm) must pass
     *  its own, or the script half of the card's worth is silently priced at
     *  the committed weights and `evaluate(s, id, W)` stops being a function
     *  of `W` — which is exactly what made the fit irreproducible.
     *
     *  `board` WINS over this when both are given: a board lens carries its
     *  own weights and replaces the whole lens. Production is consistent
     *  because `latentBoardFor` (`evaluate.ts`) builds that lens from the very
     *  same `weights.latent`; pass two different vectors and the board's is
     *  the one that prices the script. */
    latent?: LatentWeights
): number | undefined {
    const ctx = contextFreeGrounding(latent);
    const points = dslSpellScriptOpValue(
        def,
        board ? withLatentLens(ctx, board) : ctx
    )?.points;
    if (points === undefined) return undefined;
    return points * heldAnswerShare(def, board);
}

/** The share of a spell script's worth a card HELD in hand keeps on this
 *  board: a spell whose only legal target is a stack object (`"spell"`) does
 *  nothing, riders included, until there is a spell to answer
 *  (`LatentLens.stackAnswerUnits`). 1 for any other card and with no board
 *  attached. */
function heldAnswerShare(def: CardDefinition, board?: LatentLens): number {
    // Ask the lens only for a stack answer: a reading of the board sets the
    // lens's `measured` flag, which must stay this card's own measurement.
    const type = def.targetRequirement?.type;
    const types = Array.isArray(type) ? type : [type];
    if (!types.every((t) => t === "spell")) return 1;
    const share = board?.stackAnswerUnits?.();
    return share === undefined || share >= 1 ? 1 : share;
}

/** Merges two `OpValue`s: points summed, tags unioned (dedup) — mirrors
 *  `opValuers.ts`'s internal `addValues`, kept as its own tiny helper here
 *  since it composes ABILITY scripts across an activated + triggered list
 *  rather than Ops within one script. */
function mergeOpValue(a: OpValue, b: OpValue): OpValue {
    const tags = new Set<ValueTag>(a.tags.concat(b.tags));
    return { points: a.points + b.points, tags: [...tags] };
}

/** The LATENT (in-hand) value of a card's delayed-trigger templates — the
 *  template reader's points under the same `ABILITY_SCRIPT_DISCOUNT` an
 *  ability script pays, since a template is the same kind of future,
 *  conditional payoff. 0 when the card has no valued template.
 *
 *  Exposed for the NON-CREATURE branch of `latentValue` (`cardValue.ts`),
 *  which reads a card's SPELL script and never its ability value — so without
 *  this the template would be priced everywhere except the leaf evaluator.
 *  A creature's branch must NOT read it: `dslAbilityScriptValue` already
 *  carries the same templates, merged. */
export function dslLatentDelayedTemplateValue(
    def: ExpandedCardDefinition,
    ctx: GroundingContext = contextFreeGrounding()
): number {
    const templates = delayedTriggerTemplateOpValue(def, ctx);
    return (templates?.points ?? 0) * ABILITY_SCRIPT_DISCOUNT;
}

/** True when the card carries a script the value model can read at a SPELL or
 *  ABILITY site — a real `effects[]`, an `aiEffects` shadow or a `modes[]`
 *  arm, at the card site or on any activated/triggered ability.
 *
 *  The question it answers is not "is this card worth something" but "has the
 *  reader SEEN the card's own resolution" (issue #3383). A card whose only
 *  readable script is a delayed-trigger TEMPLATE — Mishra's Bauble, whose
 *  activated ability is a `resolve()` — answers FALSE: the ability that
 *  schedules the template is still opaque, so the template is one KNOWN part
 *  of an otherwise unread card, never the whole of it. `candidateValue.ts`
 *  reads this to keep its no-script floor standing under such a card and add
 *  the template ON TOP, instead of letting a partial reading replace a
 *  fallback that stands for the rest. */
export function carriesSpellOrAbilityScript(
    def: ExpandedCardDefinition
): boolean {
    const sites: {
        effects?: EffectOp[];
        aiEffects?: EffectOp[];
        modes?: AbilityMode[];
    }[] = [
        { effects: def.effects, aiEffects: def.aiEffects, modes: def.modes },
        ...(def.activatedAbilities ?? []),
        ...(def.triggeredAbilities ?? []),
    ];
    return sites.some(
        (site) =>
            effectiveScript(site) !== undefined ||
            (site.modes ?? []).some(
                (mode) => effectiveScript(mode) !== undefined
            )
    );
}

/** The merged, RAW (un-discounted) `{ points, tags }` of a card's activated +
 *  triggered ability scripts under `ctx` (context-free by default): each
 *  ability's real `effects[]` script if present, else its `aiEffects` shadow
 *  script (issue #1431), summed / tag-unioned across every ability. This is
 *  the ability worth of a permanent that is ALREADY IN PLAY — its abilities
 *  are immediately usable, so no in-hand discount applies (the latent
 *  (in-hand) reader, `dslLatentAbilityScriptOpValue` below, discounts this).
 *  `undefined` when the card carries NO ability script at all (real or
 *  shadow) on any ability — the same "no Op maps" `undefined` convention
 *  `dslSpellScriptOpValue` uses. Exposes TAGS (the scalar-only
 *  `dslRealizedAbilityScriptValue` below strips them) for a caller that
 *  needs to know which feature dimension an ABILITY-ONLY card's worth loads
 *  onto — issue #1433 review: Icy Manipulator / Royal Assassin / Nevinyrral's
 *  Disk carry `boardRemoval` + `targeted` only on an ACTIVATED ability (they
 *  have no spell `effects[]` of their own), so a tag reader that only
 *  consults `dslSpellScriptOpValue` never sees it.
 *
 *  `self` — the SOURCE PERMANENT, when the caller has one (the realized,
 *  in-play path). It decides each triggered ability's check-time gate
 *  (CR 603.4, `gateWeight`): without it a gated ability is only weighted,
 *  with it a gate that reads the instance is answered exactly.
 *
 *  An ETB Ability is NOT read here (issue #4758): it is spent on entering, so
 *  it belongs to the latent reader below and never to a permanent in play. */
export function dslAbilityScriptOpValue(
    def: ExpandedCardDefinition,
    ctx: GroundingContext = contextFreeGrounding(),
    self?: PermanentView
): OpValue | undefined {
    return abilityScriptOpValue(def, ctx, self, "realized");
}

/** CR 602.2 — "only an object's controller ... can activate its activated
 *  ability unless the object specifically says otherwise": true unless an
 *  activation instruction (CR 602.1b) hands the ability to another player —
 *  any player, the opponents only, or the enchanted permanent's controller.
 *  Such an ability is the controller's option, which a script that reads as
 *  a loss to them leaves unused. */
function optionalToController(ability: ActivatedAbility): boolean {
    return (
        ability.activatableByAnyPlayer !== true &&
        ability.activatableByOpponentsOnly !== true &&
        ability.activatableByEnchantedController !== true
    );
}

/** Which of a card's abilities a reading covers (issue #4758). An **ETB
 *  Ability** (`isEtbAbility`, CR 603.6a) is spent the moment
 *  its permanent enters: it belongs to the latent face (hand, library,
 *  graveyard, playable exile) and never to the realized one — on the
 *  battlefield, what it did is already in the state it left behind.
 *
 *  `"realized"` reads every ability EXCEPT the ETB Abilities (plus the
 *  delayed-trigger templates); `"etb"` reads the ETB Abilities alone, plus
 *  the entry of a merged own-entry head ("enters or attacks",
 *  `firesOnOwnEntryAmongOthers`), which `"realized"` reads as well for its
 *  other event. The latent reader sums the two at different discounts. */
type AbilitySelection = "realized" | "etb" | "standing";

/** CR 303.4 / 702.5d — the player an Aura enchanting a player names as its
 *  `$host` ({@link HostPlayer}), read off the enchant restriction its
 *  `targetRequirement` declares; `undefined` for every other card, whose
 *  `$host` is a permanent. */
function hostPlayerOf(def: CardDefinition): HostPlayer | undefined {
    const req = def.targetRequirement;
    if (!req || !(def.subtypes ?? []).includes("Aura")) return undefined;
    const types = Array.isArray(req.type) ? req.type : [req.type];
    if (!types.includes("player")) return undefined;
    return req.controller === "opponent" ? "opponent" : "announced";
}

/** `ctx` with `def`'s player-ref `$host` read as {@link hostPlayerOf} says. */
function hostGrounding(
    def: CardDefinition,
    ctx: GroundingContext
): GroundingContext {
    const host = hostPlayerOf(def);
    return host === undefined ? ctx : withHostPlayer(ctx, host);
}

function abilityScriptOpValue(
    def: ExpandedCardDefinition,
    givenCtx: GroundingContext,
    self: PermanentView | undefined,
    selection: AbilitySelection,
    /** Issue #5164 — the board a standing each-step ENGINE is read against
     *  (`eachStepDifferentialValue`). Only such an engine reads it: every
     *  other ability keeps `ctx`. */
    engineLens?: LatentLens
): OpValue | undefined {
    const ctx = hostGrounding(def, givenCtx);
    let acc: OpValue | undefined;
    const abilities: {
        effects?: EffectOp[];
        aiEffects?: EffectOp[];
        modes?: AbilityMode[];
        modeSelection?: ModeSelection;
        gate?: TriggeredAbility["gate"];
        event?: TriggeredAbility["event"];
        zone?: TriggeredAbility["zone"];
        interveningIf?: TriggeredAbility["interveningIf"];
        sourceTapCondition?: TriggeredAbility["sourceTapCondition"];
        activateFromGraveyard?: boolean;
        activateFromHand?: boolean;
        /** ADR 0182 — the Trigger Head an expanded triggered ability keeps
         *  (`isEtbAbility`, `phaseHeadOf`, `firesOnOwnDeparture`), and the
         *  arguments a hand-built factory call was given; absent on an
         *  activated ability. */
        head?: TriggeredAbility["head"];
        /** CR 603.4 — the descriptor's intervening-if, as data. */
        headCondition?: TriggeredAbility["headCondition"];
        factoryHead?: TriggeredAbility["factoryHead"];
        targetRequirement?: TargetRequirement;
        additionalTargetRequirements?: readonly TargetRequirement[];
        cost?: Partial<ActivatedAbility["cost"]>;
        /** CR 605.1a / 605.1b — a mana ability, on either shape: an activated
         *  one classified by the engine's one predicate
         *  (`isManaAbilityDefinition`), a triggered one by its own flag. */
        manaAbility?: boolean;
        /** CR 602.2 — an activated ability only its source's controller can
         *  activate: an option that controller may always decline
         *  (`optionalToController`). */
        controllerOption?: boolean;
    }[] = [
        ...(def.activatedAbilities ?? []).map((a) => ({
            ...a,
            manaAbility: isManaAbilityDefinition(a),
            controllerOption: optionalToController(a),
        })),
        ...(def.triggeredAbilities ?? []),
    ];
    for (let i = 0; i < abilities.length; i++) {
        const ability = abilities[i];
        // Issue #5155 — a MANA ability is never standing worth: the `mana`
        // term (`evaluate.ts`) already scores every mana source, so reading
        // its script here too would count a land's mana twice. This is what
        // admits a LAND to the standing reading (`carriesStandingAbilityWorth`,
        // `cardValue.ts`): a Library of Alexandria's draw, a Maze of Ith's
        // untap, a Factory's animate are read exactly as an artifact's
        // abilities are, while a basic or a dual still reads nothing.
        if (selection === "standing" && ability.manaAbility === true) continue;
        // Issue #4758 — a spent ETB Ability is no part of a permanent's
        // realized worth. Only a classified self-entry counts as spent: an
        // unclassified trigger stays realized (fail-closed, the census in
        // `etbAbilityCensus.bot.test.ts` keeps the catalogue classified).
        // A merged own-entry head ("enters or attacks") is read by BOTH:
        // its entry on the latent face, its other event as a standing ability.
        if (
            selection === "etb"
                ? !firesOnOwnEntryAtAll(ability)
                : isEtbAbility(ability)
        )
            continue;
        // Issue #5145 — an ability whose cost sacrifices or exiles its OWN source is
        // consumed by use: the permanent and the effect it buys are one asset,
        // so reading the ability as STANDING worth would charge the permanent's
        // worth twice (once held, once as the effect) and make using it read as
        // a loss — Seal of Cleansing worth 86 in play would never trade itself
        // for a 48-point artifact. The effect is priced where it is spent (the
        // move that activates it); what the permanent holds is the OPTION to
        // spend it, read beside this reading (`dslSelfConsumingOption`, issue
        // #9592) and bounded by what the activation yields.
        // Issue #5155 (review) — the same class on its HAND side: an ability
        // activated only from hand (`activateFromHand`) that discards the
        // card as its cost (`cost.discardThis`) — cycling,
        // CR 702.29a, "functions only while the card ... is in a player's
        // hand"; channel takes the same shape — is no part of the permanent's
        // standing worth either: a Triome on the battlefield is a tapped-in
        // tri-land, not a cantrip.
        if (
            selection === "standing" &&
            (ability.cost?.sacrifice === true ||
                ability.cost?.exileThis === true ||
                ability.cost?.discardThis === true ||
                ability.activateFromHand === true)
        ) {
            continue;
        }
        // CR 603.6e / 602.5b / issue #1964 (review round 1) — a GRAVEYARD-
        // sourced ability's `$source` denotes a GRAVEYARD card, not a
        // battlefield permanent, on EITHER ability shape: a `TriggeredAbility`
        // marks this with `zone: "graveyard"` (Master of Death's upkeep
        // return), an `ActivatedAbility` marks it with `activateFromGraveyard:
        // true` (Whiteout's "Sacrifice a snow land: Return this card from
        // your graveyard to your hand" — CR 113.6/602.5b). Both must force
        // the self-bounce-as-cost valuer OFF so the graveyard→hand move keeps
        // scoring as the card advantage (regrowth) it is; reading only `zone`
        // left `activateFromGraveyard` abilities un-gated and inverted
        // Whiteout's sign (scored as a self-bounce cost instead of regrowth).
        // CR 113.6b — an EXILE-zoned trigger's `$source` is an exiled card,
        // never a battlefield permanent, for the same reason.
        // CR 603.6c + CR 603.10a — a trigger whose HEAD is its own source
        // leaving the battlefield ("when this creature dies") resolves with
        // that source already gone: "return it to its owner's hand" is the
        // card coming back, never the self-bounce cost a battlefield `$source`
        // reads as. The head tells it apart from a controller-scoped one
        // ("whenever a creature you control dies"), whose source still stands.
        // Every other ability (the overwhelming majority of both shapes)
        // keeps the outer `ctx` unchanged.
        const targetCtx = withAnnouncedOpponents(ctx, ability);
        const sourceCtx =
            ability.zone === "graveyard" ||
            ability.zone === "exile" ||
            ability.activateFromGraveyard === true ||
            (ability.head !== undefined && firesOnOwnDeparture(ability.head))
                ? withGraveyardSource(targetCtx)
                : targetCtx;
        const abilityCtx =
            selection === "etb" ? etbGrounding(sourceCtx, ability) : sourceCtx;
        const script = effectiveScript(ability);
        // CR 700.2 / 603.3c — a MODAL ability (activated, issue #1341; or
        // triggered, issue #2461) carries its resolution in per-mode scripts,
        // so the plain reader above finds nothing. Value it at its BEST mode,
        // exactly as `modesScriptOpValue` does for a modal SPELL: the announcer
        // picks the mode, so the ability is worth the arm they would pick. This
        // is what replaces a hand-written `aiEffects` shadow sketch of one arm.
        // Issue #5164 (ADR 0151) — a standing engine on every player's step
        // is read by Differential Reading against the board it stands on.
        // With no board, or a board that could not answer, it reads NOTHING:
        // a Symmetric Effect never carries a fixed sign (ADR 0151 §1), and
        // the representative walk would read `$event.activePlayerId` as the
        // controller — "its controller draws" on every board. The card then
        // keeps its Latent Floor (unmeasured, incomplete). Issue #5575 — the
        // same for every standing script on the scoped player beyond the
        // life family (`isEachStepScopedScript`): a family the Differential
        // does not read (an Op no side reader prices, `isStepSideOp`) reads
        // nothing, never the representative sign. The life family itself is
        // read per side when its amounts ground (issue #5574's
        // `isEachStepEngineScript`).
        const eachStepEngine =
            phaseHeadOf(ability)?.scope === "each" &&
            script !== undefined &&
            (isEachStepEngineScript(script) || isEachStepScopedScript(script));
        // Issue #5574 — its CR 603.4 intervening-if is decided per side; a
        // check-time condition nothing can decide reads nothing (fail-closed).
        const stepGate = eachStepEngine ? stepGateOf(ability) : undefined;
        const engine =
            eachStepEngine && engineLens && stepGate !== UNDECIDABLE_STEP_GATE
                ? eachStepDifferentialValue(
                      script,
                      withLatentLens(abilityCtx, engineLens),
                      stepGate
                  )
                : undefined;
        if (eachStepEngine && !engine) continue;
        // Issue #5576 — an engine is ONE number on every face (ADR 0151): the
        // standing reader discounts its whole total by
        // `ABILITY_SCRIPT_DISCOUNT`, so the realized reader — the creature
        // face of an ANIMATED engine, un-discounted everywhere else — takes
        // the same factor on the engine alone. Animating a Howling Mine adds
        // its body and leaves its engine worth where it was.
        const raw = engine
            ? selection === "realized"
                ? {
                      points: engine.points * ABILITY_SCRIPT_DISCOUNT,
                      tags: engine.tags,
                  }
                : engine
            : script
              ? valueEffectScript(script, abilityCtx)
              : bestModeCombinationOpValue(
                    ability.modes,
                    ability.modeSelection,
                    abilityCtx
                );
        if (!raw) continue;
        // CR 603.4 (issue #1936) — an ability that only fires under a
        // condition is not worth (or is not charged) its full script value.
        // Issue #5151 — and a STANDING trigger on a per-turn step is worth
        // every firing its permanent lives to see, not one: the hand face
        // (`dslStandingAbilityScriptValue`) and the board face
        // (`nonCreatureBodyValue` → `cardValue` → the same reader) both take
        // this reading, so casting the permanent is never a value loss the
        // multiplier causes (issue #5145's one-number rule). The REALIZED
        // reading takes it too for a card that is not PRINTED a creature: a
        // non-creature permanent animated on the battlefield (an enchantment
        // under Opalescence) is scored by `evaluateCreature`, whose ability
        // half is this reading — left at weight 1 its board face is the body
        // plus ONE firing while its hand face is the whole stream (Sylvan
        // Library: 282 in hand against a 2/2 plus 94), so casting it read as
        // a loss on exactly the boards that animate it. A printed creature's
        // triggers keep weight 1 (out of scope, issue #5151 — a creature's
        // recurrence is a follow-up).
        // CR 603.4 / 603.6a — an enters ability's intervening-if is checked
        // as the permanent enters: a held card reads it on the board its cast
        // leaves behind, and one that cannot trigger there is worth nothing.
        if (
            selection === "etb" &&
            ability.headCondition !== undefined &&
            ctx.latent.entryConditionHolds?.(ability.headCondition) === false
        )
            continue;
        const recurs =
            selection === "standing" ||
            (selection === "realized" && !def.types.includes("Creature"));
        const weight =
            gateWeight(ability, self) *
            (recurs
                ? recurrenceWeight(ability, script, abilityCtx, def.entersWith)
                : 1);
        if (weight === 0) continue;
        // Tags are a MEMBERSHIP fact, not a magnitude — a weighted ability
        // still loads onto the same feature dimension, so only points scale
        // (same treatment `ABILITY_SCRIPT_DISCOUNT` gets below).
        const v =
            weight === 1
                ? raw
                : { points: raw.points * weight, tags: raw.tags };
        // CR 602.2 — nobody makes a controller activate its own ability: one
        // whose script costs its controller more than it gives (a pump that
        // skips their next turn) is an option they decline, worth nothing to
        // the permanent, never a debt on it. A trigger has no such choice and
        // keeps its sign. The declined option is still READ — at zero, on no
        // feature dimension — so a card whose every script is such an option
        // keeps a reading and never falls to the unread `base + MV` floor.
        const read: OpValue =
            ability.controllerOption === true && v.points < 0
                ? { points: 0, tags: [] }
                : v;
        acc = acc ? mergeOpValue(acc, read) : read;
    }
    // CR 603.7a (issue #3383) — the card's own delayed-trigger TEMPLATES, on
    // top of its abilities: a delayed body is part of what the card does, and
    // the scheduling site is an ability (or the card's resolution) either way.
    // Un-gated and un-discounted, matching the inline `delayedTrigger` Op's
    // own valuer; the latent (in-hand) reader below discounts the merged total
    // exactly as it discounts an ability script.
    if (selection !== "realized") return acc;
    const templates = delayedTriggerTemplateOpValue(def, ctx);
    if (templates) acc = acc ? mergeOpValue(acc, templates) : templates;
    return acc;
}

/** The RAW (un-discounted) sum of a card's activated + triggered ability-script
 *  values under `ctx` (context-free by default) — the scalar-only sibling of
 *  `dslAbilityScriptOpValue`. This is the ability worth of a permanent that is
 *  ALREADY IN PLAY — its abilities are immediately usable, so no in-hand
 *  discount applies. The latent (in-hand) paths discount this before adding
 *  it to the body (`ABILITY_SCRIPT_DISCOUNT`), the realized (in-play) path
 *  does not. 0 when the card has no ability scripts. Pass `self` (the live
 *  permanent) so gated triggers are decided rather than weighted — an evoked
 *  Incarnation is charged its self-sacrifice, a hard-cast one is not
 *  (issue #1936). */
export function dslRealizedAbilityScriptValue(
    def: ExpandedCardDefinition,
    ctx: GroundingContext = contextFreeGrounding(),
    self?: PermanentView,
    /** Issue #5576 — see `abilityScriptOpValue`: the board an ANIMATED
     *  non-creature engine is read against on its creature face. */
    engineLens?: LatentLens
): number {
    return (
        abilityScriptOpValue(def, ctx, self, "realized", engineLens)?.points ??
        0
    );
}

/** The merged, DISCOUNTED `{ points, tags }` of a card's activated + triggered
 *  ability scripts under `ctx` (context-free by default) — the LATENT
 *  (in-hand) sibling of `dslAbilityScriptOpValue`: points scaled by
 *  `ABILITY_SCRIPT_DISCOUNT` (tags are a membership fact, not a magnitude —
 *  discounting them makes no sense), and the card's ETB Abilities INCLUDED
 *  at full value (issue #4758): in hand they are still potential, priced
 *  context-free at their Representative Victim times the Latent Weight,
 *  whatever the board, and casting the card is all it takes to fire them. `undefined` when the card has no
 *  ability scripts (same convention as the realized reader). */
export function dslLatentAbilityScriptOpValue(
    def: ExpandedCardDefinition,
    ctx: GroundingContext = contextFreeGrounding()
): OpValue | undefined {
    const standing = abilityScriptOpValue(def, ctx, undefined, "realized");
    const etb = abilityScriptOpValue(def, ctx, undefined, "etb");
    const discounted = standing && {
        points: standing.points * ABILITY_SCRIPT_DISCOUNT,
        tags: standing.tags,
    };
    // Issue #4758 — an ETB Ability is NOT discounted: casting the card fires
    // it, with no further cost or condition to meet (a gate still weighs it
    // through `gateWeight`), whereas a standing ability still has to be paid
    // for and used. Discounting it the same way priced the potential a
    // player holds the card for below what the body gains by entering, so
    // no ETB could ever be worth waiting for.
    if (!discounted) return etb;
    return etb ? mergeOpValue(discounted, etb) : discounted;
}

/** True for the class whose hand face reads its ETB Abilities
 *  ({@link dslHandEtbAbilityValue}): a non-creature, non-land PERMANENT card.
 *  A creature reads them in its own branch (`dslAbilityScriptValue`); a land's
 *  hand face is the bare floor; an instant or a sorcery never enters. */
export function readsEtbAbilityInHand(def: CardDefinition): boolean {
    return (
        !def.types.includes("Creature") &&
        !def.types.includes("Land") &&
        !def.types.includes("Instant") &&
        !def.types.includes("Sorcery")
    );
}

/** The hand worth of a non-creature permanent's ETB Abilities
 *  ({@link readsEtbAbilityInHand}), undiscounted as the creature branch reads
 *  them: CR 603.6a — casting the card is all it takes to fire them. A `ctx`
 *  carrying a board lens answers each target requirement on that board
 *  (`etbGrounding`). `undefined` when the card is outside the class or
 *  carries no readable ETB Ability. The board face never reads it: there the
 *  ETB has fired and what it did is in the position. */
export function dslHandEtbAbilityValue(
    def: ExpandedCardDefinition,
    ctx: GroundingContext = contextFreeGrounding()
): number | undefined {
    if (!readsEtbAbilityInHand(def)) return undefined;
    return abilityScriptOpValue(def, ctx, undefined, "etb")?.points;
}

/** Issue #6334 — the value of `def`'s ETB Abilities ALONE, undiscounted:
 *  what they do when the permanent next enters with no cast to pay for (a
 *  card a delayed trigger returns from exile, CR 603.7a). A `ctx` carrying a
 *  board lens answers each ability's target requirement against that board
 *  (`etbGrounding`). 0 when the card has no ETB Ability. */
export function dslEtbAbilityScriptValue(
    def: ExpandedCardDefinition,
    ctx: GroundingContext = contextFreeGrounding()
): number {
    return abilityScriptOpValue(def, ctx, undefined, "etb")?.points ?? 0;
}

/** Issue #4903 — the grounding an ETB Ability is valued under: `ctx` with
 *  each target slot it cannot answer priced at a representative victim of
 *  the ability's own target TYPE rather than the 2/2. One helper for both
 *  readings of an ETB — its potential in hand and its value in flight — so
 *  the two can never price the same ability differently — except that a
 *  `ctx` carrying a board lens (a self-sacrificing creature in hand, issue
 *  #5014) answers the ability's requirement against that board, while the
 *  in-flight reading runs context-free: its trigger is already on the stack
 *  and the search settles it before a leaf, so the split is deliberate. */
function etbGrounding(
    outer: GroundingContext,
    ability: { targetRequirement?: TargetRequirement }
): GroundingContext {
    // CR 603.6a — the ETB Ability resolves on the board its card entered, so
    // a sacrifice its controller chooses there is priced off that board
    // (`LatentLens.enteredSacrificeUnits`), the newcomer among the victims.
    const entered = outer.latent.enteredSacrificeUnits;
    const ctx =
        entered === undefined
            ? outer
            : withLatentLens(outer, {
                  ...outer.latent,
                  ownSacrificeUnits: entered,
              });
    const requirement = ability.targetRequirement;
    if (!requirement) return ctx;
    const typed = withTypedRepresentativeVictim(ctx.latent, requirement);
    // Issue #5014 — a lens attached to a real board answers the ability's own
    // requirement: what its target can actually hit THERE, ahead of the
    // representative victim.
    const measured = ctx.latent.requirementUnits?.(requirement);
    if (measured === undefined) return withLatentLens(ctx, typed);
    // A triggered ability declares ONE requirement, so only slot 0 is its.
    const types = Array.isArray(requirement.type)
        ? requirement.type
        : [requirement.type];
    const reachesFace = types.some((t) => t === "any" || t === "player");
    return withLatentLens(ctx, {
        ...typed,
        // The board lens's pair reading is indexed by the SPELL's target
        // slots, which are not this ability's.
        fightUnits: undefined,
        victimUnits: (slot) =>
            slot === 0 ? measured : typed.victimUnits(slot),
        faceOnly: (slot) => slot === 0 && measured === 0 && reachesFace,
    });
}

/** Issue #4758 — the value of ONE ETB Ability of `def` while it is IN FLIGHT:
 *  triggered, on the stack, not yet resolved. Spent on entering is a statement
 *  about the battlefield; between the two, the ability is neither in the
 *  permanent's realized worth nor in the state it will leave behind, so the
 *  evaluation credits it here (`evaluate.ts`, `etbAbilitiesInFlight`) — at its
 *  full, context-free script value, the gate decided on `self` (the stack
 *  item's snapshot of its source: an evoked one pays its sacrifice). 0 for an
 *  unknown ability or one that never fires on its own entry
 *  (`firesOnOwnEntryAtAll`; the caller decides whether a merged head's
 *  waiting firing is its entry). */
export function dslEtbAbilityInFlightValue(
    def: ExpandedCardDefinition,
    abilityId: string,
    ctx: GroundingContext = contextFreeGrounding(),
    self?: PermanentView,
    /** Issue #4901 — the source this ability is in flight from: its realized
     *  worth (read lazily, only when the script sacrifices it) and the route
     *  it was cast by. Given, a `sacrifice $source` is priced at the body it
     *  takes away instead of the flat `SAC_SELF_COST`: the source still reads
     *  as kept on the battlefield while the ability waits. An escaped
     *  source's "unless it escaped" sacrifice never happens (CR 702.138b). */
    source?: { worth: () => number; route: LatentCastRoute }
): number {
    const ability = (def.triggeredAbilities ?? []).find(
        (a) => a.id === abilityId
    );
    if (ability === undefined || !firesOnOwnEntryAtAll(ability)) return 0;
    const script = effectiveScript(ability);
    const etbCtx = etbGrounding(
        withAnnouncedOpponents(hostGrounding(def, ctx), ability),
        ability
    );
    const raw = script
        ? valueEffectScript(script, etbCtx)
        : bestModeCombinationOpValue(ability.modes, undefined, etbCtx);
    let points = raw?.points ?? 0;
    // A `mayPay` leaves the body's fate to its controller (see
    // `etbSelfSacrificeWeight`), so the sacrifice is not charged as certain.
    if (
        source &&
        script &&
        sacrificesSource(script, source.route) &&
        !hasOp(script, "mayPay")
    ) {
        points += -SAC_SELF_COST - source.worth();
    }
    return points * gateWeight(ability, self);
}

/** Issue #4758 — how surely a creature's body is gone the moment it enters:
 *  the largest gate weight (`gateWeight`, no instance — the card is not in
 *  play) of an ETB Ability whose script sacrifices its own source ("When this
 *  creature enters, sacrifice it unless it escaped", an evoke sacrifice).
 *  0 when no ETB Ability does. Context-free like the rest of the latent
 *  reading: an `if` around the sacrifice counts as taken, exactly as the `if`
 *  walker takes its `then` branch.
 *
 *  The latent body is scaled by what survives this (`latentValue`). Without
 *  it, a card in hand kept the full discounted body its own ETB sacrifices,
 *  and once the search saw the sacrifice resolve (`policyProbeState`) casting
 *  it read as throwing that body away — so the Bot held a Titan whose
 *  hard-cast is a burn spell, forever. */
export function etbSelfSacrificeWeight(
    def: ExpandedCardDefinition,
    route: LatentCastRoute = "hand"
): number {
    let weight = 0;
    const abilityList = def.triggeredAbilities ?? [];
    for (let i = 0; i < abilityList.length; i++) {
        const ability = abilityList[i];
        if (!isEtbAbility(ability)) continue;
        const script = effectiveScript(ability);
        if (!script || !sacrificesSource(script, route)) continue;
        // "Sacrifice it unless you pay …" (a `mayPay` in the same script,
        // Phyrexian Dreadnought's power-12 sacrifice): the controller's own
        // payment decides whether the body stays, so the sacrifice is not a
        // certainty and the body keeps its latent worth. "Unless it escaped"
        // and an evoke sacrifice are decided by how the card was cast instead.
        let payWeight = 1;
        if (hasOp(script, "mayPay")) {
            // A sacrifice that no `mayPay` guards (Mold Demon's "fewer than
            // two Swamps" branch) happens whether or not the controller
            // could pay: whether the payment is possible is the board's to
            // say, and the latent reading has none, so it is an undecided
            // gate rather than a certainty or a nothing.
            if (!sacrificesSource(script, route, "unpaid")) continue;
            payWeight = UNDECIDED_SELF_GATE_WEIGHT;
        }
        weight = Math.max(weight, payWeight * gateWeight(ability, undefined));
    }
    return weight;
}

/** How surely a creature's body is gone at the end of the turn it entered:
 *  1 when an ungated triggered ability fires at the beginning of the end step
 *  and sacrifices its own source ("At the beginning of the end step,
 *  sacrifice this creature"), 0 when none does. A `mayPay` in the same script
 *  leaves the body's fate to its controller, read exactly as
 *  {@link etbSelfSacrificeWeight} reads it. A trigger with a condition ("if you
 *  control no Goblins") does not count: the board decides whether the body
 *  goes, and the latent reading has no board, so the body keeps its worth.
 *
 *  Such a body never stands past its first turn, so the latent body is scaled
 *  by what survives this (`latentValue`) and its whole worth is what it does
 *  before it goes. Kept whole, a hasty six-power body read as a standing
 *  creature in hand, worth more than any attack it could make, and the Bot
 *  held it forever. */
export function endStepSelfSacrificeWeight(
    def: ExpandedCardDefinition,
    route: LatentCastRoute = "hand"
): number {
    let weight = 0;
    const abilityList = def.triggeredAbilities ?? [];
    for (let i = 0; i < abilityList.length; i++) {
        const ability = abilityList[i];
        if (ability.event !== "PHASE_BEGIN") continue;
        if (phaseHeadOf(ability)?.step !== "END_STEP") continue;
        if ((ability.zone ?? "battlefield") !== "battlefield") continue;
        if (ability.gate !== undefined || ability.interveningIf !== undefined)
            continue;
        const script = effectiveScript(ability);
        if (!script || !sacrificesSource(script, route)) continue;
        let payWeight = 1;
        if (hasOp(script, "mayPay")) {
            if (!sacrificesSource(script, route, "unpaid")) continue;
            payWeight = UNDECIDED_SELF_GATE_WEIGHT;
        }
        weight = Math.max(weight, payWeight);
    }
    return weight;
}

/** What a body {@link endStepSelfSacrificeWeight} takes away still does
 *  before it goes, undiscounted: one attack, its power as life points
 *  (`lifeSwing`, the price a point of face damage earns). Only a creature with
 *  haste attacks the turn it enters (summoning sickness); without haste the body is gone
 *  before it could, and this is 0. Weighted by how surely the body goes. */
export function endStepAttackValue(
    def: ExpandedCardDefinition,
    latent?: LatentWeights,
    route: LatentCastRoute = "hand"
): number {
    const weight = endStepSelfSacrificeWeight(def, route);
    if (weight === 0) return 0;
    if (!(def.staticAbilities ?? []).includes("haste")) return 0;
    const price = contextFreeGrounding(latent).latent.weights.lifeSwing;
    return weight * Math.max(0, def.power ?? 0) * price;
}

/** Issue #4897 — the route a card's latent worth is read along. A card in
 *  HAND is cast from hand (`escaped` is 0); a card in a GRAVEYARD that can
 *  escape on its own (printed escape, CR 702.138a) is cast by escape
 *  (`escaped` is 1), so its "unless it escaped" sacrifice never happens and
 *  the body stays. Escape payability (five other cards to exile) is not
 *  checked here: reach asks whether the card can escape at all. */
export type LatentCastRoute = "hand" | "escape";

/** `a op b` over numbers — the `EffectComparisonOp` set. */
function compareNumbers(
    op: string | undefined,
    a: number,
    b: number
): boolean | undefined {
    switch (op) {
        case "eq":
            return a === b;
        case "ne":
            return a !== b;
        case "lt":
            return a < b;
        case "le":
            return a <= b;
        case "gt":
            return a > b;
        case "ge":
            return a >= b;
        default:
            return undefined;
    }
}

/** What an `if` predicate that reads `escaped` against a literal decides when
 *  the card was cast by escape (`escaped` = 1); `undefined` for any other
 *  predicate, which the route does not decide. */
function escapedPredicateOnEscapeRoute(
    predicate: unknown
): boolean | undefined {
    if (predicate === null || typeof predicate !== "object") return undefined;
    const p = predicate as { left?: unknown; op?: string; right?: unknown };
    if (
        p.left === null ||
        typeof p.left !== "object" ||
        !("escaped" in (p.left as object)) ||
        typeof p.right !== "number"
    ) {
        return undefined;
    }
    return compareNumbers(p.op, 1, p.right);
}

/** Does this script sacrifice `$source`, at any nesting depth? On the escape
 *  route an `if` on `escaped` takes the branch escape decides; on the hand
 *  route (and for any other `if`) every branch counts, as the `if` walker
 *  takes its `then`. */
function sacrificesSource(
    node: unknown,
    route: LatentCastRoute,
    /** `"unpaid"`: count only a sacrifice that no earlier `mayPay` of its
     *  enclosing op lists guards — one the payment cannot avert. */
    mode: "any" | "unpaid" = "any",
    guarded = false
): boolean {
    if (Array.isArray(node)) {
        let seen = guarded;
        for (let i = 0; i < node.length; i++) {
            const n = node[i];
            if (sacrificesSource(n, route, mode, seen)) return true;
            if (mode === "unpaid" && hasOp(n, "mayPay")) seen = true;
        }
        return false;
    }
    if (node === null || typeof node !== "object") return false;
    const op = node as {
        op?: unknown;
        target?: { ref?: unknown };
        predicate?: unknown;
        then?: unknown;
        else?: unknown;
    };
    if (op.op === "sacrifice" && op.target?.ref === "$source") return !guarded;
    if (op.op === "if" && route === "escape") {
        const taken = escapedPredicateOnEscapeRoute(op.predicate);
        if (taken !== undefined) {
            return sacrificesSource(
                taken ? op.then : op.else,
                route,
                mode,
                guarded
            );
        }
    }
    return Object.values(node).some((n) =>
        sacrificesSource(n, route, mode, guarded)
    );
}

/** Does this script carry an Op named `name`, at any nesting depth? */
function hasOp(node: unknown, name: string): boolean {
    if (Array.isArray(node)) return node.some((n) => hasOp(n, name));
    if (node === null || typeof node !== "object") return false;
    if ((node as { op?: unknown }).op === name) return true;
    return Object.values(node).some((n) => hasOp(n, name));
}

/** The DSL ability-script value of a card's activated + triggered abilities
 *  (context-free by default), discounted and summed — the LATENT (in-hand)
 *  ability worth added to a creature's body by the `latentValue` precedence.
 *  Kept strictly below its realized (in-play) counterpart
 *  (`dslRealizedAbilityScriptValue`) by `ABILITY_SCRIPT_DISCOUNT < 1` for the
 *  abilities both faces read, so casting a utility creature is strictly
 *  positive (issue #149, review #1440). An ETB Ability is the deliberate
 *  exception (issue #4758): counted here and never realized, so casting a
 *  creature whose ETB finds nothing to hit reads as the loss it is, and only
 *  what the ETB actually does on resolution pays it back. 0 when the card has
 *  no ability scripts. */
export function dslAbilityScriptValue(
    def: ExpandedCardDefinition,
    ctx: GroundingContext = contextFreeGrounding()
): number {
    // A body its own end-step trigger sacrifices is priced by the weight on
    // the body (`endStepSelfSacrificeWeight`): the trigger's flat self-cost
    // is that same loss, so it is handed back rather than charged twice.
    const endStepRefund =
        endStepSelfSacrificeWeight(def) *
        -SAC_SELF_COST *
        ABILITY_SCRIPT_DISCOUNT;
    return (
        (dslLatentAbilityScriptOpValue(def, ctx)?.points ?? 0) + endStepRefund
    );
}

/** Issue #5145 — the latent worth of a NON-CREATURE permanent's own standing
 *  ability scripts (activated + triggered, real `effects[]` else `aiEffects`
 *  shadow), at `ABILITY_SCRIPT_DISCOUNT`: the "standing" reading is
 *  `"realized"` minus the delayed-trigger templates (`latentValue` adds those
 *  through its own field, so reading them here too would count them twice),
 *  minus the ETB Abilities (spent on entering — a permanent that
 *  is still valued on the battlefield by this same number must not keep
 *  charging for an effect that already happened), and minus every MANA
 *  ability (issue #5155 — the `mana` term scores those, which is what lets a
 *  utility land take this reading). Signed: a symmetric or
 *  self-harming ability (a tax, an upkeep cost) reads negative, which
 *  `latentValue` nets against the card's other scripts and then floors.
 *  `undefined` when the card carries no readable ability script. */
export function dslStandingAbilityScriptValue(
    def: ExpandedCardDefinition,
    ctx: GroundingContext = contextFreeGrounding(),
    /** Issue #5164 — see `abilityScriptOpValue`. */
    engineLens?: LatentLens
): number | undefined {
    const points = dslStandingAbilityInPlayValue(def, ctx, engineLens);
    return points === undefined ? undefined : points * ABILITY_SCRIPT_DISCOUNT;
}

/** The same standing reading for a permanent IN PLAY, undiscounted: the
 *  discount stands for a card still to be cast. */
export function dslStandingAbilityInPlayValue(
    def: ExpandedCardDefinition,
    ctx: GroundingContext = contextFreeGrounding(),
    engineLens?: LatentLens
): number | undefined {
    return abilityScriptOpValue(def, ctx, undefined, "standing", engineLens)
        ?.points;
}

/** Issue #9973 — the latent worth of a PLANESWALKER's loyalty abilities: the
 *  BEST one it can activate the turn it enters and still stand. `undefined`
 *  for a card with no printed starting loyalty or no readable loyalty ability
 *  script.
 *
 *  UNDISCOUNTED, unlike a standing ability (`ABILITY_SCRIPT_DISCOUNT`): that
 *  discount stands for the activation cost still to be paid, and a loyalty
 *  ability's only cost is loyalty, which the loyalty ratio already prices on
 *  the battlefield (`ai/loyaltyValue.ts`, ADR 0107). Measured at half, the
 *  Teferi, Hero of Dominaria surveil stayed a seed-by-seed coin flip.
 *
 *  ONE ability, never the sum: CR 606.3 lets a permanent activate one loyalty
 *  ability per turn, so a walker's turn is worth its best arm — summing every
 *  ability is what `carriesStandingAbilityWorth` (`cardValue.ts`) refuses, and
 *  rightly, because it would price each counter several times over.
 *
 *  SURVIVABLE only: a cost that takes the starting loyalty (CR 306.5b) to 0 or
 *  below empties the walker, and CR 704.5i puts it in the graveyard — that arm
 *  trades the permanent for its effect, which is the move that activates it,
 *  not a worth the permanent holds. An ultimate the walker cannot reach on
 *  arrival is excluded for the same reason.
 *
 *  Before this reading a walker priced at the blind `base + MV` floor in hand
 *  and on the battlefield alike: the loyalty model (`ai/loyaltyValue.ts`, ADR
 *  0107) SCALES that floor by current/starting loyalty but reads no ability,
 *  so Teferi, Hero of Dominaria (58) priced below a Grizzly Bears in hand
 *  (105) and the Bot surveiled it away for a random draw. */
export function dslLoyaltyAbilityValue(
    def: ExpandedCardDefinition,
    ctx: GroundingContext = contextFreeGrounding()
): number | undefined {
    const start = def.loyalty;
    if (start === undefined || start <= 0) return undefined;
    let best: number | undefined;
    const abilities = def.activatedAbilities ?? [];
    for (let i = 0; i < abilities.length; i++) {
        const ability = abilities[i];
        const cost = ability.cost.loyalty;
        if (cost === undefined || start + cost <= 0) continue;
        const read = abilityScriptOpValue(
            { ...def, activatedAbilities: [ability], triggeredAbilities: [] },
            ctx,
            undefined,
            "standing"
        );
        if (read === undefined) continue;
        best = Math.max(best ?? -Infinity, read.points);
    }
    return best;
}

/** Issue #9592 — the OPTION a self-consuming ability gives its permanent:
 *  `ceiling` is the best NET such ability yields (its script's value minus
 *  the price of the rest of its cost, `activationCostPrice`), `uplift` that
 *  net at `ABILITY_SCRIPT_DISCOUNT`. `latentValue` lifts the permanent by
 *  `uplift` and never past `ceiling` (`withSelfConsumingOption`). */
export interface SelfConsumingOption {
    readonly uplift: number;
    readonly ceiling: number;
}

/** Issue #9592 — the option worth of `def`'s activated abilities that consume
 *  their own source as their cost (`cost.sacrifice` / `cost.exileThis`,
 *  CR 602.1a): a Clue's "{2}, sacrifice: draw", a Food's "gain 3 life".
 *  The standing reading skips them (issue #5145 — the permanent and the effect
 *  it buys by consuming itself are ONE asset, so reading the effect as
 *  standing worth charges it twice), which left a Clue at a blank artifact's
 *  floor. Here they are read as what they are: the right to trade the
 *  permanent for the effect. Only the BEST one counts — using any consumes
 *  the permanent, so a second can never also be used.
 *
 *  An ability whose target can be a permanent its controller does not
 *  control (Seal of Cleansing's "destroy target artifact", Aeolipile's "any
 *  target") yields a fact of the board (CR 115.1c — the target is chosen
 *  there at activation). A `board` lens that answers a requirement on a
 *  real board (`LatentLens.requirementUnits`) reads it at its best legal
 *  victim there, by the grounding an ETB Ability takes (`etbGrounding`): no
 *  victim and no player to reach, and it reads nothing. Without such a lens
 *  it is skipped — the context-free reading prices its target at the
 *  representative victim, 157 for the Seal, whose best victim may be a
 *  48-point artifact, and the Seal in play would outvalue the trade it exists
 *  to make (the #5145 bug).
 *
 *  Skipped, each fail-closed (the permanent keeps the reading it had):
 *   - a MANA ability (CR 605.1a): the `mana` term prices it (a Treasure);
 *   - one activated from a hand or a graveyard: not a permanent's option;
 *   - one whose cost this reader cannot price (`activationCostPrice`);
 *   - one whose target can be a foreign permanent, read with no board lens,
 *     or naming such a target beyond its first slot or per mode (the board
 *     answer is one requirement's), or whose valuer never read that answer
 *     (a flat-priced damage, a counter: the representative victim again);
 *   - one whose script's reading board-scales (`"board-scaling"`: a
 *     `forEach` over the battlefield, Pernicious Deed's "destroy each
 *     artifact, creature and enchantment with mana value X or less"): it is
 *     a fact of the board too, untargeted, and no lens answers it here;
 *   - one with no readable script, or whose net is not positive.
 *  `undefined` when no ability qualifies. */
export function dslSelfConsumingOption(
    def: CardDefinition,
    ctx: GroundingContext = contextFreeGrounding(),
    /** The board a foreign target is read on; every other ability reads
     *  `ctx`. */
    board?: LatentLens
): SelfConsumingOption | undefined {
    let best = 0;
    const abilityList = selfConsumingAbilities(def);
    for (let i = 0; i < abilityList.length; i++) {
        const net = selfConsumingNet(abilityList[i], ctx, board);
        if (net !== undefined) best = Math.max(best, net);
    }
    return best > 0
        ? { uplift: best * ABILITY_SCRIPT_DISCOUNT, ceiling: best }
        : undefined;
}

/** The NET one self-consuming `ability` yields as its permanent's option
 *  (its script's value minus `activationCostPrice` of the rest of its cost,
 *  less the presence a board-read trade gives up), or `undefined` when
 *  {@link dslSelfConsumingOption} skips it — the one per-ability reading both
 *  that option and the Complete Script test ({@link pricesSelfConsumingOption})
 *  take. */
function selfConsumingNet(
    ability: ActivatedAbility,
    ctx: GroundingContext,
    board: LatentLens | undefined
): number | undefined {
    const foreign = foreignTargetReach(ability);
    if (foreign === "unanswerable") return undefined;
    const grounded =
        foreign === "first-slot"
            ? board && boardGrounding(ctx, ability, board)
            : { ctx, consulted: () => true };
    if (!grounded) return undefined;
    const abilityCtx = withAnnouncedOpponents(grounded.ctx, ability);
    const price = activationCostPrice(ability.cost, ctx.latent.weights);
    if (price === undefined) return undefined;
    const script = effectiveScript(ability);
    const raw = script
        ? valueEffectScript(script, abilityCtx)
        : bestModeCombinationOpValue(
              ability.modes,
              ability.modeSelection,
              abilityCtx
          );
    // An untargeted reading that board-scales (a `forEach` over the
    // battlefield — Pernicious Deed, Powder Keg) is the same board
    // question as a foreign target: context-free it reads the
    // representative victim, not this board's.
    if (!raw || raw.tags.includes("board-scaling")) return undefined;
    // A valuer that never read the board's answer (`dealDamage` to a
    // creature prices its damage flat) priced the representative victim
    // after all.
    if (!grounded.consulted()) return undefined;
    // Read on the board, the trade is measured against what that board
    // loses: the source's presence goes with it, so the permanent can
    // never read above the victim it is traded for.
    const presence =
        foreign === "first-slot" ? (board?.presenceWeight ?? 0) : 0;
    return raw.points - price - presence;
}

/** True when `ability` is a self-consuming option (`selfConsumingAbilities`)
 *  {@link dslSelfConsumingOption} prices CONTEXT-FREE: a cost
 *  `activationCostPrice` prices, a readable script or modes, no target only
 *  a board could answer, no board-scaling reading. The Complete Script test
 *  reads such an ability as read; any other self-consuming one stays an
 *  unread clause. Its net may be zero or less — an option priced as not
 *  worth taking is still read. */
function pricesSelfConsumingOption(ability: ActivatedAbility): boolean {
    return (
        isSelfConsumingOption(ability) &&
        selfConsumingNet(ability, contextFreeGrounding(), undefined) !==
            undefined
    );
}

/** True when `def` carries a self-consuming ability whose option only a
 *  board can price (`dslSelfConsumingOption`, a target that can be a foreign
 *  permanent): the permanents whose board face is worth a board lens.
 *  Memoised per definition — the board face asks it for every non-creature
 *  permanent and every land at every leaf. */
export function readsSelfConsumingOptionOnBoard(def: CardDefinition): boolean {
    let known = BOARD_OPTION_MEMO.get(def);
    if (known === undefined) {
        known = selfConsumingAbilities(def).some(
            (ability) => foreignTargetReach(ability) === "first-slot"
        );
        BOARD_OPTION_MEMO.set(def, known);
    }
    return known;
}

const BOARD_OPTION_MEMO = new WeakMap<CardDefinition, boolean>();

/** True for a non-creature PERMANENT card: the class whose standing ability
 *  scripts are part of its latent worth (issue #5145), and whose latent
 *  reading adds a self-consuming ability's option. A LAND is in it: its
 *  NON-mana abilities — a Library of Alexandria's draw, a Maze of Ith's
 *  untap, a Factory's animate — are read exactly as an artifact's are, while
 *  its mana abilities are skipped by the reader itself
 *  (`abilityScriptOpValue`, `"standing"`) because the `mana` term already
 *  scores them; a basic or a dual therefore still reads `undefined`. */
export function carriesStandingAbilityWorth(def: CardDefinition): boolean {
    return (
        !def.types.includes("Creature") &&
        // A planeswalker's loyalty abilities are read by their own reading,
        // the BEST survivable one (`dslLoyaltyAbilityValue`),
        // and `nonCreatureBodyValue` scales its worth by current/starting
        // loyalty (ADR 0107): summing every loyalty ability here (CR 606.3
        // allows one per turn) would multiply the price of each counter
        // several times over.
        !def.types.includes("Planeswalker") &&
        !def.types.includes("Instant") &&
        !def.types.includes("Sorcery")
    );
}

/** `def`'s activated abilities that consume their own source as their cost
 *  (`cost.sacrifice` / `cost.exileThis`, CR 602.1a), less the ones that are
 *  no permanent's option: a mana ability (CR 605.1a, the `mana` term prices
 *  it) and one activated from a hand or a graveyard. */
function selfConsumingAbilities(def: CardDefinition): ActivatedAbility[] {
    return (def.activatedAbilities ?? []).filter(isSelfConsumingOption);
}

/** True for the class whose hand face reads its mana abilities as the
 *  standing source they make (`handManaSourceShape`): a non-creature,
 *  non-land permanent ({@link carriesStandingAbilityWorth}). A land is out:
 *  its hand face is the bare floor and its body IS the `mana` term. */
function readsManaSourceInHand(def: CardDefinition): boolean {
    return carriesStandingAbilityWorth(def) && !def.types.includes("Land");
}

/** The standing mana source `def` becomes once in play, as its HAND face
 *  prices it (`manaSourceShapeOf`, CR 605.1a), or `undefined` when
 *  it is not in {@link readsManaSourceInHand}'s class or prices no mana
 *  ability. The board face never reads it: there the `mana` term owns the
 *  source. */
export function handManaSourceShape(
    def: CardDefinition
): ManaSourceShape | undefined {
    return readsManaSourceInHand(def) ? manaSourceShapeOf(def) : undefined;
}

/** Whether `ability` is one of {@link selfConsumingAbilities}. */
function isSelfConsumingOption(ability: ActivatedAbility): boolean {
    return (
        (ability.cost.sacrifice === true || ability.cost.exileThis === true) &&
        !isManaAbilityDefinition(ability) &&
        ability.activateFromHand !== true &&
        ability.activateFromGraveyard !== true
    );
}

/** Where `ability`'s targets can name a permanent its activator does not
 *  control: `"none"`, its first slot only (`"first-slot"`, the one
 *  requirement a board lens answers), or anywhere else
 *  (`"unanswerable"`: a further slot, or a mode's). */
function foreignTargetReach(
    ability: ActivatedAbility
): "none" | "first-slot" | "unanswerable" {
    const later = [
        ...(ability.additionalTargetRequirements ?? []),
        ...(ability.modes ?? []).map((mode) => mode.targetRequirement),
    ];
    if (later.some(reachesForeignPermanent)) return "unanswerable";
    return reachesForeignPermanent(ability.targetRequirement)
        ? "first-slot"
        : "none";
}

/** `ctx` reading `board`, its answer to `ability`'s target requirement
 *  read as an ETB Ability's is (`etbGrounding`), with `consulted()` true
 *  once a valuer has read that answer: the victim's units, or a face-only
 *  slot. `undefined` when `board` cannot answer the requirement. */
function boardGrounding(
    ctx: GroundingContext,
    ability: ActivatedAbility,
    board: LatentLens
): { ctx: GroundingContext; consulted: () => boolean } | undefined {
    const requirement = ability.targetRequirement;
    const units = requirement && board.requirementUnits?.(requirement);
    if (units === undefined) return undefined;
    // Answered once: `etbGrounding` asks the lens again, and each answer is
    // a walk of the legal targets. An activated ability resolves on a later
    // board, never the one its card enters: the entered-board sacrifice
    // reading stays the ETB walk's.
    const grounded = etbGrounding(
        withLatentLens(ctx, {
            ...board,
            requirementUnits: () => units,
            enteredSacrificeUnits: undefined,
        }),
        ability
    );
    const lens = grounded.latent;
    let consulted = false;
    return {
        ctx: withLatentLens(grounded, {
            ...lens,
            victimUnits(slot) {
                if (slot === 0) consulted = true;
                return lens.victimUnits(slot);
            },
            faceOnly(slot) {
                const face = lens.faceOnly?.(slot) === true;
                if (slot === 0 && face) consulted = true;
                return face;
            },
        }),
        consulted: () => consulted,
    };
}

/** True when `requirement` can name a battlefield permanent its activator
 *  does not control (CR 115.1c — a target is chosen on the board at
 *  activation). */
function reachesForeignPermanent(
    requirement: TargetRequirement | undefined
): boolean {
    return (
        requirement !== undefined &&
        admitsPermanents(requirement) &&
        !namesOnlyYours(requirement)
    );
}

/** A standing each-step engine's CR 603.4 gate (issue #5574), asked for
 *  one player's step (`StepGate`): its `interveningIf` given the PHASE_BEGIN
 *  event of that player's step. The event's `phase` is the board's own — the
 *  `phaseTrigger` wrapper narrows its predicate on the event type alone,
 *  `matches` is what reads the phase. `undefined` when the trigger has no
 *  gate. An `{ onSelf }` gate is decided on the source. A check-time
 *  `condition` (`{ undecidable }`) with no `interveningIf` beside it is a
 *  predicate no reader can ask: `UNDECIDABLE_STEP_GATE`. A compiled
 *  intervening-if passes ONE predicate as both (`resolveCompiledTrigger`,
 *  CR 603.4 checks it twice), so its `interveningIf` decides it.
 *
 *  A source's tapped state is a FUTURE one on another
 *  player's step. An intervening-if declared as data on it
 *  (`sourceTapCondition`) is read off the declaration, against the tapped
 *  state the source will have at the beginning of that player's next
 *  phase step (`phaseHeadOf`, `tappedOnNextStepOf`): a Howling Mine tapped on its
 *  controller's turn misses the opponent's next draw step. Every other gate
 *  reads the source UNTAPPED: the engine is a recurrence,
 *  and its controller's untap step untaps it (CR 502.3).
 *
 *  CR 603.3d: a PLAYER target the trigger announces is a gate
 *  too. With no legal target on that player's step the ability is removed
 *  from the stack and does nothing (Oath of Druids' "target player who
 *  controls more creatures than they do", `stepTargetHolds`). Composed with
 *  the condition gate above, both must hold. */
function stepGateOf(ability: {
    gate?: TriggeredAbility["gate"];
    interveningIf?: TriggeredAbility["interveningIf"];
    sourceTapCondition?: TriggeredAbility["sourceTapCondition"];
    head?: TriggeredAbility["head"];
    factoryHead?: TriggeredAbility["factoryHead"];
    event?: TriggeredAbility["event"];
    targetRequirement?: TargetRequirement;
}): StepGate | typeof UNDECIDABLE_STEP_GATE | undefined {
    const condition = stepConditionGateOf(ability);
    const target = ability.targetRequirement;
    if (target?.type !== "player" || condition === UNDECIDABLE_STEP_GATE) {
        return condition;
    }
    return (activePlayerId, self, state) =>
        stepTargetHolds(target, activePlayerId, self, state) &&
        (condition === undefined || condition(activePlayerId, self, state));
}

/** Issue #5574 / #5578 — the condition half of `stepGateOf`. */
function stepConditionGateOf(ability: {
    gate?: TriggeredAbility["gate"];
    interveningIf?: TriggeredAbility["interveningIf"];
    sourceTapCondition?: TriggeredAbility["sourceTapCondition"];
    head?: TriggeredAbility["head"];
    factoryHead?: TriggeredAbility["factoryHead"];
    event?: TriggeredAbility["event"];
}): StepGate | typeof UNDECIDABLE_STEP_GATE | undefined {
    const onSelf =
        ability.gate && "onSelf" in ability.gate
            ? ability.gate.onSelf
            : undefined;
    const untapped = (self: PermanentView): PermanentView => ({
        ...self,
        isTapped: false,
    });
    const tap = ability.sourceTapCondition;
    if (tap !== undefined) {
        const step = phaseHeadOf({
            head: ability.head,
            factoryHead: ability.factoryHead,
            event: ability.event,
        })?.step;
        if (step === undefined) return UNDECIDABLE_STEP_GATE;
        return (activePlayerId, self, state) =>
            (onSelf === undefined || onSelf(untapped(self))) &&
            tappedOnNextStepOf(
                state,
                self as unknown as CardInstanceState,
                activePlayerId,
                step
            ) ===
                (tap === "tapped");
    }
    const predicate = ability.interveningIf;
    if (!predicate) {
        if (onSelf) return (_activePlayerId, self) => onSelf(untapped(self));
        return ability.gate ? UNDECIDABLE_STEP_GATE : undefined;
    }
    return (activePlayerId, self, state) =>
        (onSelf === undefined || onSelf(untapped(self))) &&
        predicate(
            { type: "PHASE_BEGIN", phase: state.phase, activePlayerId },
            untapped(self),
            state as unknown as TriggerStateView
        );
}

const UNDECIDABLE_STEP_GATE = Symbol("undecidable-step-gate");

/** Issue #5164 (ADR 0151) — true when the card carries a standing ENGINE on
 *  every player's step: a `phaseHeadOf` scope-`"each"` trigger whose script
 *  `eachStepDifferentialValue` reads per side. Memoised per definition — the
 *  board face asks it for every non-creature permanent at every leaf, and
 *  only such a card is worth a board lens there. */
export function carriesEachStepEngine(def: ExpandedCardDefinition): boolean {
    let known = EACH_STEP_ENGINE_MEMO.get(def);
    if (known === undefined) {
        known = (def.triggeredAbilities ?? []).some((t) => {
            if (phaseHeadOf(t)?.scope !== "each") return false;
            const script = effectiveScript(t);
            return script !== undefined && isEachStepEngineScript(script);
        });
        EACH_STEP_ENGINE_MEMO.set(def, known);
    }
    return known;
}

const EACH_STEP_ENGINE_MEMO = new WeakMap<CardDefinition, boolean>();

/** One script-bearing site of a definition, in the shape every reader above
 *  takes: a script (real or shadow), per-mode scripts, or an imperative body
 *  the value model cannot walk. */
type ScriptSite = {
    effects?: EffectOp[];
    aiEffects?: EffectOp[];
    modes?: readonly ScriptSite[];
    resolve?: unknown;
    resolveSteps?: unknown;
    effect?: unknown;
};

/** The scripts of one site into `out`; FALSE when part of the site is an
 *  imperative body no script stands in for (a `resolve()`, `resolveSteps`,
 *  an activated `effect`, a mode closure) — an unread clause. */
function collectSiteScripts(site: ScriptSite, out: EffectOp[][]): boolean {
    const script = effectiveScript(site);
    if (script) {
        out.push(script);
        return true;
    }
    if (site.modes && site.modes.length > 0) {
        const modeList = site.modes;
        for (let i = 0; i < modeList.length; i++) {
            const mode = modeList[i];
            const modeScript = effectiveScript(mode);
            if (modeScript) out.push(modeScript);
            else if (mode.resolve !== undefined) return false;
        }
        return true;
    }
    return (
        site.resolve === undefined &&
        site.resolveSteps === undefined &&
        site.effect === undefined
    );
}

/** The Op nodes of a script at any nesting depth (structural constructs,
 *  scheduled bodies), in order. Walks plain data — an Effect Script is JSON
 *  by construction — and keeps only nodes naming an implemented Op, so a
 *  predicate node is never mistaken for one. */
function collectOps(node: unknown, out: EffectOp[]): void {
    if (Array.isArray(node)) {
        for (let i = 0; i < node.length; i++) {
            const n = node[i];
            collectOps(n, out);
        }
        return;
    }
    if (node === null || typeof node !== "object") return;
    const op = (node as { op?: unknown }).op;
    if (typeof op === "string" && VALUED_OR_STRUCTURAL.has(op)) {
        out.push(node as EffectOp);
    }
    const nList = Object.values(node);
    for (let i = 0; i < nList.length; i++) {
        const n = nList[i];
        collectOps(n, out);
    }
}

/** Issue #5161 (ADR 0151) — a leaf Op whose `neutral` sign is not an
 *  unpriced stake: a binder (its reader carries the sign) or a `sacrifice` of
 *  the ability's OWN source, which the `sacrifice` valuer prices as
 *  `SAC_SELF_COST` (the pay-or-lose penalty of a cumulative upkeep or an
 *  echo). A sacrifice over picks — an edict, or a cost the controller wants
 *  to pay — stays neutral and keeps the floor.
 *
 *  A `pick-source` choice (CR 609.7a, issue #5601) is a binder too, and only
 *  that kind: the chooser freely names the source a following shield reads
 *  (`preventDamage` `"next-from-source"`), so the stake is the shield's. It
 *  keeps the Circle of Protection cycle exactly as complete as it was while
 *  a one-Op `aiEffects` shadow priced that same shield. The other free-pick
 *  kinds are not looked through: their readers are not one shape.
 *
 *  A `reveal` (CR 701.20a) shows cards to all players and moves nothing:
 *  its valuer prices it at zero, and what it makes readable (a filtered
 *  count of a hidden hand, a revealed card a later Op routes) carries the
 *  stake. Priced, not unread, so it never holds the reading at the floor. */
function isPricedNeutralOp(op: EffectOp): boolean {
    if (BINDING_ONLY_OPS.has(op.op)) return true;
    if (op.op === "reveal") return true;
    if (op.op === "choice" && op.kind === "pick-source") return true;
    return (
        op.op === "sacrifice" &&
        op.permanents === undefined &&
        op.target !== undefined &&
        typeof op.target === "object" &&
        (op.target as { ref?: unknown }).ref === "$source"
    );
}

/** The `CardDefinition` keys the latent reading accounts for: identity and
 *  presentation (inert), the scripts it walks (spell, modes, abilities,
 *  delayed templates — an imperative body among them is caught per site),
 *  their target slots, and the AI-only hints. Every OTHER key a definition
 *  sets — a static effect, a replacement, a keyword, an alternative or
 *  additional cost, a mana substitution, a graveyard permission, … — carries
 *  a clause the hand face never prices, so the card is incomplete. An
 *  allowlist rather than a list of known unread fields (review, issue
 *  #5161): a mechanic field added tomorrow is unread until someone teaches
 *  the reader and adds it here, which is the fail-closed direction. */
const LATENT_READ_KEYS: ReadonlySet<string> = new Set([
    "id",
    "name",
    "rarity",
    "oracleText",
    "setCode",
    "imagePrintId",
    "imagePrintFace",
    "types",
    "subtypes",
    "supertypes",
    "manaCost",
    "power",
    "toughness",
    "effects",
    "aiEffects",
    "resolve",
    "resolveSteps",
    "effect",
    "modes",
    "modeSelection",
    "targetRequirement",
    "additionalTargetRequirements",
    "activatedAbilities",
    "triggeredAbilities",
    "delayedTriggers",
    // ADR 0155 — the cost fields are the declaration of the upkeep trigger the
    // `getDefinition` seam expands into `triggeredAbilities`; its `aiEffects`
    // shadow (pay or sacrifice) IS the reading, so the field adds no unread clause.
    "echo",
    "cumulativeUpkeep",
    "aiValue",
    "aiCombatHint",
]);

/** The keys outside {@link LATENT_READ_KEYS} the definition sets, in
 *  definition order. An empty array is no clause. */
function unreadFields(def: CardDefinition): string[] {
    const out: string[] = [];
    const entries2 = Object.entries(def);
    for (let i = 0; i < entries2.length; i++) {
        const [key, value] = entries2[i];
        if (value === undefined || LATENT_READ_KEYS.has(key)) continue;
        if (Array.isArray(value) && value.length === 0) continue;
        out.push(key);
    }
    return out;
}

/** An event-bound player reference (`$event.activePlayerId`,
 *  `$event.playerId`, …): the trigger acts on whichever player the event
 *  names — every player alike for an "each upkeep" or "whenever a player
 *  draws" trigger (Howling Mine, Bottomless Pit, Phyrexian Tyranny). The
 *  Symmetric Effect shape the `$each` test misses; fail-closed, so a
 *  "your upkeep" trigger naming its own active player is incomplete too. */
function readsEventPlayer(node: unknown): boolean {
    if (Array.isArray(node)) return node.some(readsEventPlayer);
    if (node === null || typeof node !== "object") return false;
    const ref = (node as { ref?: unknown }).ref;
    if (typeof ref === "string" && /^\$event\.\w*[pP]layerId$/.test(ref)) {
        return true;
    }
    return Object.values(node).some(readsEventPlayer);
}

/** A `forEach` selector that ranges over every player alike: the players
 *  themselves, or permanents with no `controller` or `owner` narrowing. */
function isSymmetricSelector(select: unknown): boolean {
    const sel = select as {
        set?: unknown;
        controller?: unknown;
        owner?: unknown;
        damagedBySourceThisGame?: unknown;
        excludeTargets?: unknown;
    };
    return (
        sel.set === "players" ||
        (sel.set === "permanents" &&
            sel.controller === undefined &&
            // CR 108.3 — one player's cards, wherever they are.
            sel.owner === undefined &&
            // CR 120.1 — the source's damage history is one-sided.
            sel.damagedBySourceThisGame !== true &&
            // CR 115.1 — the sweep spares what its caster chose.
            sel.excludeTargets !== true)
    );
}

/** The Blocker key of a symmetric `forEach` selector
 *  ({@link isSymmetricSelector}): over the players, or over every player's
 *  permanents. */
function symmetricSelectorShape(select: unknown): string {
    return (select as { set?: unknown }).set === "players"
        ? "symmetric:each-player"
        : "symmetric:each-permanent";
}

/** The Blockers of the Complete Script test, collected into `out` in its
 *  fail-closed order (see {@link completeScriptBlockers} for the keys). */
function collectCompleteScriptBlockers(
    def: ExpandedCardDefinition,
    out: Set<string>
): void {
    const fields = unreadFields(def);
    for (let i = 0; i < fields.length; i++) out.add(`field:${fields[i]}`);
    const scripts: EffectOp[][] = [];
    if (!collectSiteScripts(def as ScriptSite, scripts)) {
        out.add("imperative:spell");
    }
    // A self-consuming ability the option reader prices is read there
    // (`dslSelfConsumingOption`) — on the class whose latent reading adds
    // that option, and only there.
    const optionRead = carriesStandingAbilityWorth(def);
    // A mana ability the hand reading prices is read there
    // (`handManaSourceShape`, CR 605.1a): its worth is the source it makes,
    // so its script is not walked.
    const manaRead = readsManaSourceInHand(def);
    // An ETB Ability the hand reading prices is read there
    // (`dslHandEtbAbilityValue`, CR 603.6a): its script is walked.
    const etbRead = readsEtbAbilityInHand(def);
    let manaPricedCount = 0;
    const abilityList = [
        ...(def.activatedAbilities ?? []).map((a) => ({
            site: a as ScriptSite,
            kind: "activated",
            option: optionRead && pricesSelfConsumingOption(a),
            manaPriced: manaRead && pricesActivatedManaAbility(a),
            cost: a.cost as
                | {
                      sacrifice?: boolean;
                      exileThis?: boolean;
                      discardThis?: boolean;
                  }
                | undefined,
            activateFromHand: a.activateFromHand,
            spentOnEntry: undefined,
            mana: isManaAbilityDefinition(a),
        })),
        ...(def.triggeredAbilities ?? []).map((t) => ({
            site: t as ScriptSite,
            kind: "triggered",
            cost: undefined,
            activateFromHand: undefined,
            option: false,
            manaPriced: false,
            spentOnEntry: !etbRead && isEtbAbility(t),
            mana: t.manaAbility === true,
        })),
    ];
    for (let i = 0; i < abilityList.length; i++) {
        const ability = abilityList[i];
        // An ability the non-creature latent reading never prices — a mana
        // ability the hand reading cannot price (`handManaSourceShape`), an
        // ETB Ability outside the class whose hand face reads it
        // (`readsEtbAbilityInHand`), consumed by its own cost, or hand-only
        // (`dslStandingAbilityScriptValue`'s exclusions) — is an unread
        // clause: the card keeps its floor. Skipping it instead would read a
        // mana rock as its drawback alone (review: Mana Crypt at −112). Its
        // script is not walked: the reading never reaches it. A
        // self-consuming one the option reader prices context-free is read
        // (`pricesSelfConsumingOption`, CR 602.1a): its script is walked.
        if (ability.manaPriced) {
            manaPricedCount++;
            continue;
        }
        const skipped: string[] = [];
        if (ability.mana) skipped.push("ability:mana");
        if (ability.spentOnEntry === true) skipped.push("ability:etb");
        if (
            !ability.option &&
            (ability.cost?.sacrifice === true ||
                ability.cost?.exileThis === true ||
                ability.cost?.discardThis === true)
        ) {
            skipped.push("ability:self-consuming-cost");
        }
        if (ability.activateFromHand === true) {
            skipped.push("ability:from-hand");
        }
        for (let j = 0; j < skipped.length; j++) out.add(skipped[j]);
        if (skipped.length > 0) continue;
        if (!collectSiteScripts(ability.site, scripts)) {
            out.add(`imperative:${ability.kind}`);
        }
    }
    // CR 603.7a — a template the reader prices is a script; one it skips (no
    // `effects[]`, or a body reading a scheduling-time capture) is an unread
    // clause, unless a shadow stands for the whole resolution
    // (`delayedTriggerTemplateOpValue`'s exclusions).
    if (def.delayedTriggers?.length && !carriesShadowScript(def)) {
        const templateList = def.delayedTriggers;
        for (let i = 0; i < templateList.length; i++) {
            const template = templateList[i];
            if (!template.effects?.length) {
                out.add("delayed:no-effects");
            } else if (readsBinding(template.effects)) {
                out.add("delayed:reads-binding");
            } else {
                scripts.push(template.effects);
            }
        }
    }
    if (readsEventPlayer(scripts)) out.add("symmetric:event-player");
    const ops: EffectOp[] = [];
    collectOps(scripts, ops);
    let leaves = 0;
    for (let i = 0; i < ops.length; i++) {
        const op = ops[i];
        // CR 101.4 — "each player" is a Symmetric Effect: its sign is the
        // board's (Differential Reading), never the representative member's.
        // A sweep over every player's permanents (no `controller` narrowing —
        // Armageddon, a wrath) is one too (ADR 0151 § Decision 1).
        if (op.op === "forEach" && isSymmetricSelector(op.select)) {
            out.add(symmetricSelectorShape(op.select));
        }
        if (STRUCTURAL_CONSTRUCTS.has(op.op)) continue;
        leaves++;
        if (isPricedNeutralOp(op)) continue;
        if (opBeneficence(op) === "neutral") out.add(`op:${op.op}`);
    }
    // A blank card IS the floor — named only when nothing else holds it, so
    // a card whose scripts went unwalked is not also called blank. A priced
    // mana ability is a read clause: a plain rock is not blank.
    if (leaves === 0 && manaPricedCount === 0 && out.size === 0) {
        out.add("no-ops");
    }
}

const completeScriptBlockerCache = new WeakMap<
    CardDefinition,
    readonly string[]
>();

/** Issue #12186 — every **Blocker** that keeps this definition from being a
 *  Complete Script: the ONE authority {@link isCompleteScript} reads (an
 *  empty list is a Complete Script) and the Latent Floor census attributes
 *  cards by, so the two can never disagree. Stable keys, deduplicated, in the
 *  order the test meets them (each ability's own Blockers in turn):
 *
 *  - `field:<key>` — a definition key outside {@link LATENT_READ_KEYS};
 *  - `imperative:<spell|activated|triggered>` — an imperative body (or mode
 *    closure) no script stands in for;
 *  - `ability:<mana|etb|self-consuming-cost|from-hand>` — an ability the
 *    non-creature reading skips (its script is not walked);
 *  - `delayed:<no-effects|reads-binding>` — a delayed template it skips;
 *  - `symmetric:<event-player|each-player|each-permanent>` — an "each
 *    player" reference;
 *  - `op:<name>` — a leaf Op whose beneficence is `neutral`;
 *  - `no-ops` — nothing else blocks, and no leaf Op was read.
 *
 *  Memoized per definition object, as the boolean always was. */
export function completeScriptBlockers(
    def: ExpandedCardDefinition
): readonly string[] {
    const cached = completeScriptBlockerCache.get(def);
    if (cached !== undefined) return cached;
    const out = new Set<string>();
    collectCompleteScriptBlockers(def, out);
    const blockers = Object.freeze([...out]);
    completeScriptBlockerCache.set(def, blockers);
    return blockers;
}

/** Issue #5161 (ADR 0151) — is this definition a **Complete Script**: every
 *  Op of every script the latent reading walks (spell, modes, activated and
 *  triggered abilities, delayed templates) carries a declared beneficence
 *  (the issue #3006 census), none is an "each player" reference, and the
 *  definition carries no clause the reading cannot see? The condition under
 *  which `latentValue` trusts a context-free reading BELOW the Latent Floor
 *  (down to 0).
 *
 *  Fail-closed throughout: one `neutral` Op, one symmetric reference
 *  (`forEach` over players or every player's permanents, an `$event`
 *  player), one clause the reader cannot see (a definition field outside
 *  {@link LATENT_READ_KEYS}, an imperative body with no shadow, an ability
 *  the non-creature reading skips) and the answer is false — the
 *  floor stands, exactly as before. A definition with no Op at all is not
 *  complete (a blank card IS the floor). No per-Op flag and no definition
 *  field: declaring a beneficence row is the only way a script completes.
 *  The reading of {@link completeScriptBlockers}: complete = no Blocker. */
export function isCompleteScript(def: ExpandedCardDefinition): boolean {
    return completeScriptBlockers(def).length === 0;
}
