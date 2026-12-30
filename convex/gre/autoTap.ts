import type { Color } from "../cards/types";
import {
    getActivatedManaAbility,
    hasBasicLandMana,
    isAnimatedCreature,
    getManaChoiceCounterCost,
    getManaTapOptionManaCost,
    getManaTapOptionRestriction,
    getManaTapOptionsDetailed,
    isTapLockedBySummoningSickness,
    manaTapOptionCarriesSoughtRider,
    manaTapOptionSpendsUnplannedResource,
    MANA_COLORS,
    paymentBattlefields,
    primaryManaTapOptions,
    normalizedHybridPips,
} from "./constants";
import type {
    ManaReplacementView,
    ManaTapOptionSource,
    ManaTapPlanContext,
} from "./constants";
import type { CardInstanceState, GameState } from "./state";
import type { Phase } from "./types";
import {
    isManaCostCovered,
    normalizeManaCost,
    restrictedManaMayPay,
    type ManaSubstitution,
} from "./state";
import { sourceUntapPrice } from "./autoTapDemands";
import { extraTapManaForOption } from "./tapManaBonus";
import { isTreasureToken, treasureHasPositiveExtra } from "./treasureMana";

/**
 * Auto-tap mana solver (issue #154).
 *
 * Given the player's floating mana, a normalized cost, the active mana
 * substitutions (CR 609.4b), and the set of untapped mana sources, finds a
 * minimal subset of sources to tap that makes the pool cover the cost.
 *
 * Scope (CR 601.2g — paying costs): only "pure" mana abilities participate.
 * Sources with a side effect on payment are excluded so the player keeps
 * manual control over them:
 *   - sacrifice mana abilities (`ability.cost.sacrifice`, e.g. Black Lotus),
 *     save a Treasure token's (CR 111.10a) when the caller opts in
 *     (`AutoTapSourceOptions.spendTreasures`) — spent only when no plan
 *     without it covers the cost, fewest and plainest first
 *   - damage / life mana abilities (not yet modeled in the LEA set)
 * Cost reduction and alternative costs are out of scope: the solver only
 * sees the already-normalized cost the GRE entered into pendingCast.
 *
 * The solver never over-taps: it returns a minimum-cardinality combination,
 * and returns `[]` when the pool already covers the cost. Manual tapping is
 * unaffected — this is an additive convenience action.
 */

/** Mana a source contributes when tapped (colors → amount). */
export type ManaContribution = Partial<Record<Color, number>>;

/**
 * A tappable mana source reduced to what the solver needs: its instance id and
 * the mutually-exclusive mana outputs it offers. Fixed sources (basic lands,
 * Mox, Sol Ring) have a single option; choice sources (dual lands, Birds of
 * Paradise) expose one option per `manaChoices` entry, carrying the index the
 * tap mutation needs.
 */
export type AutoTapSource = {
    cardId: string;
    options: {
        manaChoiceIndex?: number;
        mana: ManaContribution;
        /** CR 601.2f / 605.1a (issue #3384) — the option's OWN normalized mana
         *  leg (Arena of Glory's "{R}" before its "{T}, Exert"). Present only
         *  for an option `buildAutoTapSources` was given a context to admit:
         *  every solver here refuses to tap it until an EARLIER step in the
         *  same plan has floated what it needs, and nets it out of the pool —
         *  which is exactly the sequence `tapSourceIntoPayment` then executes,
         *  paying through `applyManaAbilityManaCost`. Absent = free option. */
        cost?: Record<string, number>;
        /** CR 609.4b — the substitutions the ABILITY payment will see for this
         *  option's own `cost` (`ManaTapPlanContext.abilityManaSubstitutions`),
         *  never the surrounding cast's set. Empty when the caller supplied
         *  none: the leg then has to be payable with no substitution at all,
         *  which can only under-admit. */
        costSubstitutions?: ManaSubstitution[];
        /** CR 106.6 (issue #3384) — this option's mana carries the rider the
         *  plan context was reaching for (Arena of Glory's haste on a creature
         *  spell). Ranked above an equal-tap-count plan without it. */
        soughtRider?: boolean;
        /** CR 111.10a / 605.3a — activating this option sacrifices its source:
         *  a Treasure token's own mana ability, admitted only when the caller
         *  opted in (`AutoTapSourceOptions.spendTreasures`). Every solver here
         *  spends such an option only once no plan without it covers the cost
         *  (`solveSmartAutoTap`), and the partial solver never sees one. */
        sacrificesSource?: true;
    }[];
    /** CR 111.10a — set on a source offering a `sacrificesSource` option: true
     *  when the Treasure carries a positive extra (`treasureHasPositiveExtra`),
     *  so a plainer Treasure is spent before it. */
    treasureHasExtra?: boolean;
    /** CR 502.3 — the source will not untap during its controller's untap
     *  step: what untapping it later costs, in mana (`sourceUntapPrice`;
     *  `Infinity` = no mana route). Absent for a source that untaps normally.
     *  `solveSmartAutoTap` taps a priced source only when the Demand it
     *  saves is worth more than this, or when nothing else can pay. */
    untapPrice?: number;
    /** CR 508.1a / 509.1a — the source is an animated creature
     *  (`isAnimatedCreature`) that can still attack or block this turn
     *  (`AutoTapSourceOptions.combatWindow`). `solveSmartAutoTap` taps it only
     *  when no covering plan spares it. */
    combatBody?: true;
    /** Sources with equal keys are interchangeable: the same card in the same
     *  condition, so tapping either leaves positions of equal value. The
     *  solver tries one of them, the lowest cardId. Absent = like no other. */
    twinKey?: string;
};

/** Which combat the paying player's creatures can still take part in this
 *  turn: `attack` (CR 508.1a — the active player, before declare attackers)
 *  or `block` (CR 509.1a — the non-active player, before declare blockers). */
export type AutoTapCombatWindow = "attack" | "block";

const BEFORE_DECLARE_ATTACKERS: ReadonlySet<Phase> = new Set<Phase>([
    "UNTAP",
    "UPKEEP",
    "DRAW",
    "PRECOMBAT_MAIN",
    "BEGINNING_OF_COMBAT",
]);

/** The {@link AutoTapCombatWindow} open to `playerId` at `state`'s step, or
 *  `undefined` once that combat has been declared (postcombat main, the
 *  end step, after blockers) — the source is then an ordinary one. */
export function autoTapCombatWindow(
    state: Pick<GameState, "phase" | "activePlayerId">,
    playerId: string
): AutoTapCombatWindow | undefined {
    if (state.activePlayerId === playerId) {
        return BEFORE_DECLARE_ATTACKERS.has(state.phase) ? "attack" : undefined;
    }
    return BEFORE_DECLARE_ATTACKERS.has(state.phase) ||
        state.phase === "DECLARE_ATTACKERS"
        ? "block"
        : undefined;
}

/** Whether `card` is a combat body Auto-Tap spends last: an untapped animated
 *  creature (a creature mana dork's job is mana, so it is not one) that can
 *  still attack — not summoning-sick (CR 302.6) — or block in `window`. */
export function isCombatBodySource(
    card: CardInstanceState,
    window: AutoTapCombatWindow | undefined
): boolean {
    if (window === undefined || card.isTapped) return false;
    if (!isAnimatedCreature(card)) return false;
    return window === "block" || !isTapLockedBySummoningSickness(card);
}

/** What a caller opts the planner INTO beyond pure mana abilities. Omitted =
 *  the conservative default every caller but the human Auto-Tap keeps. */
export type AutoTapSourceOptions = {
    /** CR 111.10a / 601.2g — admit Treasure tokens' sacrifice mana ability.
     *  `except` names Treasures already spoken for (a cost pick, a pending
     *  candidate) that must never be planned as mana. */
    spendTreasures?: { except?: ReadonlySet<string> };
    /** CR 508.1a / 509.1a — the combat the paying player's creatures can still
     *  take part in (`autoTapCombatWindow`): marks each animated creature
     *  source that could join it as a `combatBody`. */
    combatWindow?: AutoTapCombatWindow;
};

/** Ordered list of taps to perform (card + chosen mana option). */
export type AutoTapPlan = { cardId: string; manaChoiceIndex?: number }[];

/** Total the mana an executed {@link AutoTapPlan} adds to the pool, summed over
 *  each tapped source's chosen option (CR 605.1a). Gross, not net: it is for
 *  the callers that tap sources STRAIGHT into a pool rather than through
 *  `tapSourceIntoPayment`, and those callers pass no `ManaTapPlanContext` to
 *  `buildAutoTapSources`, so no option carrying its own `cost` can reach them
 *  (issue #3384). A future opt-in caller of this helper owes the netting. Pairs `solveSmartAutoTap` /
 *  `solveAutoTap` with a way to apply the plan when the caller taps sources
 *  directly into a pool rather than through the per-click payment mutation —
 *  used by a controlled cast (Word of Command) auto-tapping the opponent's
 *  lands inside a resolve step. Sources not present in `sources` are skipped. */
export function manaFromPlan(
    sources: AutoTapSource[],
    plan: AutoTapPlan
): ManaContribution {
    const byId = new Map(sources.map((s) => [s.cardId, s]));
    const total: ManaContribution = {};
    for (let i = 0; i < plan.length; i++) {
        const step = plan[i];
        const src = byId.get(step.cardId);
        if (!src) continue;
        const opt =
            step.manaChoiceIndex !== undefined
                ? src.options.find(
                      (o) => o.manaChoiceIndex === step.manaChoiceIndex
                  )
                : src.options[0];
        if (!opt) continue;
        const colorList = MANA_COLORS;
        for (let j = 0; j < colorList.length; j++) {
            const color = colorList[j];
            const v = opt.mana[color];
            if (v) total[color] = (total[color] ?? 0) + v;
        }
    }
    return total;
}

/** Strip X and zero/negative entries from a ManaCost into a color contribution. */
function toContribution(cost: {
    // Value union widened to admit the `phyrexian` object key AND the `hybrid`
    // array key (CR 107.4f / 202.1a — issue #1338) on a real `CardManaCost` —
    // this reads only numeric colour pips and ignores everything else, so the
    // extra members are harmless here. `boolean` admits `xSpendDistinctColors`
    // (issue #4506) on the same terms.
    [k: string]:
        | number
        | string
        | Partial<Record<Color, number>>
        | Array<[Color, Color]>
        | Array<{ generic: number; color: Color }>
        | Color[]
        | boolean
        | undefined;
}): ManaContribution {
    const out: ManaContribution = {};
    const colorList = MANA_COLORS;
    for (let i = 0; i < colorList.length; i++) {
        const color = colorList[i];
        const v = cost[color];
        if (typeof v === "number" && v > 0) out[color] = v;
    }
    return out;
}

/** Fold the extra mana a Wild-Growth-style triggered mana ability adds when
 *  `card` (a land) is tapped for this `base` option into the option's output
 *  (CR 605.4). No-op when no bonus applies, so ordinary sources are unchanged. */
function withTapBonus(
    battlefield: CardInstanceState[],
    card: CardInstanceState,
    base: ManaContribution
): ManaContribution {
    const extra = extraTapManaForOption(battlefield, card, base);
    const merged: ManaContribution = { ...base };
    const colorList = MANA_COLORS;
    for (let i = 0; i < colorList.length; i++) {
        const color = colorList[i];
        const v = extra[color];
        if (v) merged[color] = (merged[color] ?? 0) + v;
    }
    return merged;
}

/** CR 106.6 (issue #9861) — may the plan spend this option's mana? Always
 *  for an unrestricted option; for a restricted one only when the context
 *  names what the payment is for and `restrictedManaMayPay` allows it. */
function restrictedOptionMayPay(
    card: CardInstanceState,
    source: ManaTapOptionSource,
    context: ManaTapPlanContext | undefined
): boolean {
    const restriction = getManaTapOptionRestriction(card, source);
    if (restriction === null) return true;
    const payingFor = context?.payingFor;
    return (
        payingFor !== undefined &&
        restrictedManaMayPay(restriction, card, payingFor)
    );
}

/** Build the solver's source list from a player's battlefield, excluding
 *  tapped sources, summoning-sick creature dorks (CR 302.1), sacrifice mana
 *  abilities, and anything that produces no known mana output.
 *
 *  A source's options come from the SAME authority the payment primitive uses
 *  to validate the tap — `getManaTapOptionsDetailed` (CR 605.1a / 305.6): the
 *  card's own mana abilities PLUS one intrinsic `{T}: Add` per distinct basic
 *  land subtype, deduped by produced mana. The emitted `manaChoiceIndex` is an
 *  index into that unified list, exactly what `tapSourceIntoPayment` /
 *  `resolveManaTapChoice` resolve it against. Enumerating options any other
 *  way desyncs planner and payment: the old single-colour `getBasicLandMana`
 *  path modelled every land as ONE fixed option, so under a subtype-granting
 *  effect (Urborg, Tomb of Yawgmoth — every land is also a Swamp) the planner
 *  emitted a step with no index while the payment primitive demanded one, and
 *  auto-tap threw "Must choose a mana color". It also hid the granted colour
 *  from the solver entirely.
 *
 *  `battlefields` (issue #2240) is the full multi-player board snapshot —
 *  the same `{ playerId, battlefield }[]` shape produced by
 *  `manaGateBattlefields(state)` and threaded to `resolveManaTapChoice` /
 *  `tapSourceIntoPayment` at the actual payment site. A board-derived choice
 *  ability (`getManaChoices` — a Verge land scanning the CONTROLLER's own
 *  lands, a Mana Battery reading its own counters; `manaColorSource` —
 *  Fellwar Stone scanning every OPPONENT's lands) can only be enumerated
 *  correctly against that same snapshot: `getManaTapOptionsDetailed` resolves
 *  the chooser dynamically from whichever `battlefields` it is handed, so a
 *  narrower snapshot here than the one payment resolves against would compute
 *  a *different* option list — and a `manaChoiceIndex` that means a different
 *  thing server-side (issue #2240's root cause: Verge lands were never
 *  auto-tapped even for their always-on primary colour, because the whole
 *  card was excluded rather than only its narrower-than-payment enumeration).
 *  When the full snapshot IS supplied, a board-derived chooser is a normal
 *  auto-tap candidate — no special-casing, same code path as a static
 *  `manaChoices` source. When it is NOT supplied (a caller with only one
 *  player's battlefield in hand), the pre-existing conservative behaviour
 *  stands: leave board-derived choosers manual rather than risk an index that
 *  resolves differently downstream.
 *
 *  Sorted restricted-first (fewest options) so the minimal solution prefers
 *  inflexible sources (basics) and keeps flexible ones (Birds) for last. */
/** Fields that differ between two copies of one card without making either
 *  worth more: identity, and the turn a permanent that is no creature arrived.
 *  `isSummoningSick` is not one: it marks an arrival THIS turn, which the
 *  Evaluation reads on a land too (its land-tempo term). */
const TWIN_BLIND_FIELDS: ReadonlySet<string> = new Set<string>([
    "id",
    "enteredOnTurn",
    "staticSeq",
]);

/** {@link AutoTapSource.twinKey} of `card`: every other field, verbatim, so a
 *  field nobody listed keeps two permanents apart. A creature (its arrival
 *  matters) and a permanent something is attached to have none. */
function sourceTwinKey(
    card: CardInstanceState,
    hostIds: ReadonlySet<string>
): string | undefined {
    if (card.types.includes("Creature") || hostIds.has(card.id)) {
        return undefined;
    }
    const entries = Object.entries(card)
        .filter(([key, value]) => {
            return value !== undefined && !TWIN_BLIND_FIELDS.has(key);
        })
        .sort(([a], [b]) => (a < b ? -1 : 1));
    return JSON.stringify(entries);
}

export function buildAutoTapSources(
    battlefield: CardInstanceState[],
    battlefields?: ReadonlyArray<{
        playerId: string;
        battlefield: readonly CardInstanceState[];
    }>,
    context?: ManaTapPlanContext,
    /** CR 106.7 / 614 — the per-turn mana replacements (Deep Water, False
     *  Dawn): the planner counts what a tap WOULD add. */
    replacements?: ManaReplacementView,
    sourceOptions?: AutoTapSourceOptions
): AutoTapSource[] {
    const sources: AutoTapSource[] = [];
    const paymentRows = battlefields && paymentBattlefields(battlefields);
    const hostIds = new Set(
        (battlefields ?? [{ battlefield }]).flatMap((row) =>
            row.battlefield.flatMap((c) => c.attachedTo ?? [])
        )
    );
    for (let i = 0; i < battlefield.length; i++) {
        const card = battlefield[i];
        if (card.isTapped) continue;
        const ability = getActivatedManaAbility(card);
        // CR 111.10a — the one sacrifice mana source a caller may opt into.
        const spendTreasures = sourceOptions?.spendTreasures;
        const admitSacrifice =
            !!spendTreasures &&
            isTreasureToken(card) &&
            !spendTreasures.except?.has(card.id);

        // Side-effect mana abilities stay manual (sacrifice, e.g. Black Lotus).
        if (ability?.cost.sacrifice === true && !admitSacrifice) continue;
        // Summoning-sick creature mana dorks can't pay a {T} cost (CR 302.6) —
        // nor can an animated land whose mana is intrinsic (CR 305.6: a typed
        // dual under Kormus Bell has no printed ability, issue #5623).
        if (
            (ability || hasBasicLandMana(card)) &&
            isTapLockedBySummoningSickness(card)
        )
            continue;
        // Board-derived choosers need the full snapshot to enumerate safely —
        // see the doc comment above. Without one, leave them manual exactly as
        // before the unified enumeration (issue #2240).
        const isBoardDependentChoice = !!(
            ability?.getManaChoices || ability?.manaColorSource
        );
        if (isBoardDependentChoice && !battlefields) continue;

        const options = getManaTapOptionsDetailed(
            card,
            card.controllerId,
            paymentRows ??
                paymentBattlefields([
                    { playerId: card.controllerId, battlefield },
                ]),
            undefined,
            undefined,
            replacements
        );
        if (options.length === 0) continue; // non-mana source: leave manual
        // CR 605.1a — an index is submitted only when the payment primitive
        // actually demands one (`manaTapNeedsChoice` in `game.ts`, the same
        // authority): 2+ options, or a choice-based ability even with a
        // single entry — `manaChoices` (static), `getManaChoices` (board-
        // derived hook) or `manaColorSource` (declarative). Restated here
        // rather than imported because `manaTapNeedsChoice` is private to
        // `game.ts`; keep the two conditions identical (issue #2240 review) —
        // a board-dependent chooser resolving to a single-entry list still
        // needs an index, since its list is choice-based, not fixed-output.
        // CR 605.3a (issue #3630) — counted over the PRIMARY options, exactly as
        // `manaTapNeedsChoice` counts them: a sacrifice alternative appended
        // behind a plain `{T}` ability does not make that ability need an index.
        const needsIndex =
            primaryManaTapOptions(options).length >= 2 ||
            !!(
                ability?.manaChoices ||
                ability?.getManaChoices ||
                ability?.manaColorSource
            );
        // Per-OPTION exclusions — indices stay against the FULL unified
        // `options` list that `tapSourceIntoPayment` / `resolveManaTapChoice`
        // resolve `manaChoiceIndex` against, so filtering never renumbers them,
        // and a card mixing a free ability with an excluded one stays
        // auto-tappable on the free one. `solveSmartAutoTap` minimizes tap
        // COUNT, so any option that buys mana with something other than a tap
        // would otherwise win over two ordinary lands:
        // CR 106.6 — a spend-restricted option (Mishra's Workshop, Eldrazi
        // Temple's {C}{C}) is a candidate only when `context.payingFor` names
        // an object its restriction allows (`restrictedOptionMayPay`). Its
        // mana is then fungible for THIS payment: the tap deposits it in
        // `restrictedMana`, the commit drains it through
        // `spendablePoolForSpell` / `spendablePoolForAbility`, and any unspent
        // remainder keeps its restriction. No `payingFor` → excluded.
        // CR 605.3a — a sacrifice alternative behind a plain `{T}` ability
        // ("{T}, Sacrifice this land: Add {G}{G}"), unless the caller opted
        // into Treasures (`admitSacrifice`).
        // CR 122.1 — a `manaChoiceRemovesCounters` option (Mana Battery,
        // storage lands) with index > 0 spends stored counters as part of its
        // cost; only the free index-0 pick stays.
        // CR 701.43a / 602.1 — an option that EXERTS its source or charges
        // mana of its own (`manaTapOptionSpendsUnplannedResource`), unless the
        // plan context is reaching for its rider (Arena of Glory's haste on a
        // creature spell), when it is admitted with its mana leg attached.
        const usable = options
            .map((opt, index) => ({ opt, index }))
            .filter(
                ({ opt }) =>
                    (!opt.sacrificesSource || admitSacrifice) &&
                    restrictedOptionMayPay(card, opt.source, context) &&
                    getManaChoiceCounterCost(card, opt.source) === null &&
                    !manaTapOptionSpendsUnplannedResource(
                        card,
                        opt.source,
                        context
                    )
            );
        if (usable.length === 0) continue; // wholly restricted: leave manual
        const spendsTreasure = usable.some(({ opt }) => opt.sacrificesSource);
        const untapPrice = sourceUntapPrice(card);
        const twinKey = sourceTwinKey(card, hostIds);
        sources.push({
            cardId: card.id,
            ...(twinKey !== undefined ? { twinKey } : {}),
            ...(untapPrice !== undefined ? { untapPrice } : {}),
            ...(isCombatBodySource(card, sourceOptions?.combatWindow)
                ? { combatBody: true as const }
                : {}),
            ...(spendsTreasure
                ? {
                      treasureHasExtra: treasureHasPositiveExtra(
                          card,
                          battlefield
                      ),
                  }
                : {}),
            options: usable.map(({ opt, index }) => {
                const manaLeg = getManaTapOptionManaCost(card, opt.source);
                const normalized = manaLeg
                    ? normalizeManaCost(manaLeg)
                    : undefined;
                return {
                    ...(needsIndex ? { manaChoiceIndex: index } : {}),
                    mana: withTapBonus(
                        battlefield,
                        card,
                        toContribution(opt.mana)
                    ),
                    ...(normalized && Object.keys(normalized).length > 0
                        ? {
                              cost: normalized,
                              costSubstitutions:
                                  context?.abilityManaSubstitutions ?? [],
                          }
                        : {}),
                    ...(manaTapOptionCarriesSoughtRider(
                        card,
                        opt.source,
                        context
                    )
                        ? { soughtRider: true as const }
                        : {}),
                    ...(opt.sacrificesSource
                        ? { sacrificesSource: true as const }
                        : {}),
                };
            }),
        });
    }

    // Restricted-first: single-option sources before multi-option ones.
    // CR 601.2g (issue #3384) — and COSTED-last within that, because the DFS
    // walks sources once in this order: a source whose option must be funded by
    // another tap has to come after its funder, or the only feasible ordering
    // is never enumerated.
    const hasCostedOption = (src: AutoTapSource): number =>
        src.options.some((opt) => opt.cost) ? 1 : 0;
    sources.sort(
        (a, b) =>
            hasCostedOption(a) - hasCostedOption(b) ||
            a.options.length - b.options.length
    );
    return sources;
}

/**
 * A preservable **Demand** (PRD #472 / ADR 0034): another play the paying
 * player might still make this turn whose castability we try not to strand.
 * The #474 spine models hand spells — each carries its normalized mana cost.
 * Timing filters (#475), on-board activated abilities (#476) and X-spell
 * inflation (#477) layer on top by producing the same shape from richer
 * candidate sets; the scorer here is agnostic to where a Demand came from.
 */
export type Demand = {
    /** Stable id for determinism / debugging (e.g. the hand card instance id). */
    id: string;
    /** Normalized mana cost (output of `normalizeManaCost`). */
    cost: Record<string, number>;
    /** The permanent this Demand's ability untaps (its own untap ability,
     *  Grim Monolith's "{4}: Untap this artifact"). Never counts as the
     *  benefit of tapping that permanent (`solveSmartAutoTap`). */
    untapsSourceId?: string;
};

/** Mana value of a Demand: the total of its normalized cost (CR 202.3). */
export function demandManaValue(demand: Demand): number {
    let total = 0;
    const valueList = Object.values(demand.cost);
    for (let i = 0; i < valueList.length; i++) {
        const value = valueList[i];
        if (value > 0) total += value;
    }
    return total;
}

function addContribution(
    pool: Record<string, number>,
    mana: ManaContribution
): Record<string, number> {
    const next = { ...pool };
    const colorList = MANA_COLORS;
    for (let i = 0; i < colorList.length; i++) {
        const color = colorList[i];
        const v = mana[color];
        if (v) next[color] = (next[color] ?? 0) + v;
    }
    return next;
}

/** CR 601.2g / 609.4b — spend `cost` out of `pool`: exact colour first, then a
 *  substitution, then the generic remainder from whatever is left. The single
 *  arithmetic both `floatingAfterPlan` (what a plan leaves floating) and the
 *  per-option cost legs below (what an option's activation takes) read, so the
 *  two can never disagree about which pool paid which pip. Caller has already
 *  confirmed coverage — an uncovered pip simply leaves the pool unchanged for
 *  that pip, which is why {@link applyOption} checks coverage first. */
function poolAfterSpending(
    pool: Record<string, number>,
    cost: Record<string, number>,
    substitutions: ManaSubstitution[]
): Record<string, number> {
    const remaining = { ...pool };
    const colorList = MANA_COLORS;
    for (let i = 0; i < colorList.length; i++) {
        const color = colorList[i];
        let required = cost[color] ?? 0;
        if (required <= 0) continue;
        const direct = Math.min(remaining[color] ?? 0, required);
        remaining[color] = (remaining[color] ?? 0) - direct;
        required -= direct;
        for (let j = 0; j < substitutions.length; j++) {
            const sub = substitutions[j];
            if (required <= 0) break;
            if (sub.to !== color) continue;
            const take = Math.min(remaining[sub.from] ?? 0, required);
            remaining[sub.from] = (remaining[sub.from] ?? 0) - take;
            required -= take;
        }
    }
    let generic = cost.X ?? 0;
    const colorList2 = MANA_COLORS;
    for (let i = 0; i < colorList2.length; i++) {
        const color = colorList2[i];
        if (generic <= 0) break;
        const take = Math.min(remaining[color] ?? 0, generic);
        remaining[color] = (remaining[color] ?? 0) - take;
        generic -= take;
    }
    return remaining;
}

/** CR 601.2g / 605.1a (issue #3384) — the pool after tapping `opt` at this
 *  point in a plan, or `null` when the option cannot legally be tapped yet: its
 *  own mana leg is not covered by what the plan has floated SO FAR. Returning
 *  null is what forces the funding tap to come first in plan ORDER — the same
 *  order `tapSourceIntoPayment` replays, where `applyManaAbilityManaCost`
 *  would otherwise throw "Not enough mana to activate this ability" and roll
 *  the whole mutation back. A free option (no `cost`) is a plain add. */
function applyOption(
    pool: Record<string, number>,
    opt: AutoTapSource["options"][number]
): Record<string, number> | null {
    if (!opt.cost) return addContribution(pool, opt.mana);
    // CR 609.4b — the option's own leg is an ACTIVATION cost, so it is judged
    // with the substitutions its own payment will see, NOT with the plan's
    // (which for a cast carries cast-scoped permissions a mana ability never
    // gets). The plan's own set governs everything the plan is paying FOR.
    const costSubs = opt.costSubstitutions ?? [];
    if (!isManaCostCovered(pool, opt.cost, costSubs)) return null;
    return addContribution(
        poolAfterSpending(pool, opt.cost, costSubs),
        opt.mana
    );
}

/** CR 106.6 (issue #3384) — how many steps of a plan take an option whose mana
 *  carries the rider the plan context was reaching for. Ranked by
 *  `solveSmartAutoTapCore`; always 0 when no caller supplied a context, since
 *  no option is then flagged. */
export function planSoughtRiders(
    sources: AutoTapSource[],
    plan: AutoTapPlan
): number {
    const byId = new Map(sources.map((src) => [src.cardId, src]));
    let count = 0;
    for (let i = 0; i < plan.length; i++) {
        const step = plan[i];
        const src = byId.get(step.cardId);
        if (!src) continue;
        const opt =
            step.manaChoiceIndex !== undefined
                ? src.options.find(
                      (o) => o.manaChoiceIndex === step.manaChoiceIndex
                  )
                : src.options[0];
        if (opt?.soughtRider) count += 1;
    }
    return count;
}

/** True if tapping this option would advance an as-yet-unmet colored
 *  requirement (so the search prefers useful options before generic ones). */
function helpsColoredNeed(
    pool: Record<string, number>,
    cost: Record<string, number>,
    subs: ManaSubstitution[],
    mana: ManaContribution
): boolean {
    // CR 202.1a (issue #1739) — a guild-hybrid pip is a colour need too: it
    // must consume one mana of one of its two colours. Purely a search-ORDER
    // heuristic (the DFS still explores every option), but without it the
    // solver tries generic-only options first on a hybrid-heavy cost.
    const hybridPips = normalizedHybridPips(cost);
    if (hybridPips.length > 0) {
        const hybridColors = new Set<string>();
        for (let i = 0; i < hybridPips.length; i++) {
            const pip = hybridPips[i];
            hybridColors.add(pip[0]);
            hybridColors.add(pip[1]);
        }
        if (!isManaCostCovered(pool, cost, subs)) {
            const colorList = MANA_COLORS;
            for (let i = 0; i < colorList.length; i++) {
                const color = colorList[i];
                if (mana[color] && hybridColors.has(color)) return true;
            }
        }
    }
    return MANA_COLORS.some((color) => {
        if (!mana[color]) return false;
        // Already covered without this option? Then it only helps generic.
        const need = cost[color] ?? 0;
        if (need <= 0) {
            // Could still satisfy another color via substitution.
            return subs.some((s) => s.from === color && (cost[s.to] ?? 0) > 0);
        }
        return (pool[color] ?? 0) < need;
    });
}

/**
 * Solve for a minimal set of taps. Returns the plan (possibly empty if the
 * pool already covers the cost), or `null` when no combination of the given
 * sources can pay it. Deterministic: iterative deepening on tap count, with
 * sources tried in their given order and useful options tried first.
 */
export function solveAutoTap(
    pool: Record<string, number>,
    cost: Record<string, number>,
    substitutions: ManaSubstitution[],
    sources: AutoTapSource[]
): AutoTapPlan | null {
    if (isManaCostCovered(pool, cost, substitutions)) return [];

    // Subtrees already proven to hold no plan under the current `limit`; see
    // {@link deadSubtreeKey}.
    let dead = new Set<string>();

    function dfs(
        index: number,
        trialPool: Record<string, number>,
        chosen: AutoTapPlan,
        limit: number
    ): AutoTapPlan | null {
        if (isManaCostCovered(trialPool, cost, substitutions)) return chosen;
        if (chosen.length >= limit) return null;
        if (index >= sources.length) return null;
        // Prune: not enough sources left to reach the tap budget.
        if (sources.length - index < limit - chosen.length) return null;
        const key = deadSubtreeKey(index, chosen.length, trialPool);
        if (dead.has(key)) return null;
        const found = dfsTap(index, trialPool, chosen, limit);
        if (found === null) dead.add(key);
        return found;
    }

    function dfsTap(
        index: number,
        trialPool: Record<string, number>,
        chosen: AutoTapPlan,
        limit: number
    ): AutoTapPlan | null {
        const src = sources[index];
        const ordered = src.options.slice().sort((a, b) => {
            const ha = helpsColoredNeed(trialPool, cost, substitutions, a.mana)
                ? 1
                : 0;
            const hb = helpsColoredNeed(trialPool, cost, substitutions, b.mana)
                ? 1
                : 0;
            return hb - ha;
        });

        // Prefer tapping this source (in option order) over skipping it.
        for (let i = 0; i < ordered.length; i++) {
            const opt = ordered[i];
            // CR 601.2g (issue #3384) — an option with its own mana leg is
            // tappable only once an EARLIER step floated what it costs.
            const nextPool = applyOption(trialPool, opt);
            if (nextPool === null) continue;
            const result = dfs(
                index + 1,
                nextPool,
                chosen.concat([
                    {
                        cardId: src.cardId,
                        ...(opt.manaChoiceIndex !== undefined
                            ? { manaChoiceIndex: opt.manaChoiceIndex }
                            : {}),
                    },
                ]),
                limit
            );
            if (result) return result;
        }
        // Skip this source.
        return dfs(index + 1, trialPool, chosen, limit);
    }

    for (let limit = 1; limit <= sources.length; limit++) {
        dead = new Set<string>();
        const plan = dfs(0, pool, [], limit);
        if (plan) return plan;
    }
    return null;
}

/** Memo key of an auto-tap search subtree: what the rest of the search below a
 *  node depends on — the next source's index, the taps spent and the trial
 *  pool — and never the path that reached it. Two paths that tap different
 *  sources, or the same sources for different options, into the same pool at
 *  the same index explore an identical subtree, so a subtree proven to hold no
 *  plan is never walked twice. This is what keeps a board of interchangeable
 *  multi-option sources (basic lands that each tap for any colour under a
 *  chosen-colour land-mana substitution, a row of Birds of Paradise) from
 *  costing options^sources on a cost it cannot pay: the distinct pools number
 *  only the multisets of what was added. Exact — the plan returned (or
 *  collected) is the one the unmemoised walk returns, in the same order. */
function deadSubtreeKey(
    index: number,
    taps: number,
    pool: Record<string, number>
): string {
    return `${index}|${taps}|${poolKey(pool)}`;
}

/** Canonical string of a pool's non-zero entries, key-sorted. */
function poolKey(pool: Record<string, number>): string {
    return Object.keys(pool)
        .filter((k) => (pool[k] ?? 0) !== 0)
        .sort()
        .map((k) => `${k}:${pool[k]}`)
        .join(",");
}

// ---------------------------------------------------------------------------
// Smart auto-tap: demand-aware minimal-tap selection (PRD #472, ADR 0034)
//
// CR-neutral UX. Auto-tap is a convenience — the CR (601.2g, paying costs)
// never dictates *which* legal sources a player taps, only that the cost is
// paid. We keep the minimal-tap-count invariant from `solveAutoTap` and, among
// all equally-minimal covering plans, pick the one that best preserves the
// paying player's other plays this turn (their **Demands**). #474 ships the
// spine for *hand-spell* Demands; #475/#476/#477 widen the candidate set.
// ---------------------------------------------------------------------------

/** Hard cap on the DISTINCT plans collected at one tap count (ADR 0034). Plans
 *  are collected one per {@link planClassKey} — the tapped set, the pool left
 *  after paying, the riders taken — never one per mana-option assignment, so a
 *  board of any-colour lands (five options each) collects one plan per land
 *  set it can pay with: at most C(n, k) for n sources and k taps (C(10, 5) =
 *  252), more only where over-producing sources leave different leftovers. On
 *  overflow the plans collected so far compete. The SCORING bound is separate,
 *  and lower: {@link AUTO_TAP_SCORED_PLAN_CAP}. */
export const AUTO_TAP_PLAN_CAP = 512;

/** Most plans one PAYMENT hands to the position scorer (`scorePlan`, a static
 *  `evaluate()` each: the dominant cost of an Auto-Tap, under the 1 s a Convex
 *  mutation may compute for). One payment runs several rankings (Treasures,
 *  combat bodies, untap prices); they draw on this one budget
 *  ({@link budgetScorer}). Each ranking orders its plans on the scorer-free
 *  terms (preserved Demands, surplus, riders, flexibility, cardId order) and
 *  scores them from the top; what the budget does not reach drops out. The
 *  answer is still a covering plan at the minimal tap count, never a throw. */
export const AUTO_TAP_SCORED_PLAN_CAP = 64;

/** A {@link PlanPositionScorer} with the payment's budget: `null` once it is
 *  spent. A plan already scored for this payment costs nothing again. */
type BudgetedScorer = (plan: AutoTapPlan) => number | null;

function budgetScorer(scorePlan: PlanPositionScorer): BudgetedScorer {
    const scored = new Map<string, number>();
    return (plan) => {
        const key = JSON.stringify(plan);
        const known = scored.get(key);
        if (known !== undefined) return known;
        if (scored.size >= AUTO_TAP_SCORED_PLAN_CAP) return null;
        const value = scorePlan(plan);
        scored.set(key, value);
        return value;
    };
}

/** Weight of one preserved Demand inside the unified auto-tap position score
 *  (issue #794 review fix). Chosen to strictly dominate any single-position
 *  source-quality bonus from `evaluateAutoTapPosition` (color breadth
 *  W_SOURCE_BREADTH=4, dual-purpose W_SOURCE_DUAL_PURPOSE=20 — tens at most),
 *  so a concrete color-critical demand is never sacrificed for a generic
 *  breadth/dual bonus. Plans that TIE on preserved demands then rank on the
 *  eval's source-quality term, keeping the dual-purpose / color-flex wins. */
export const W_PRESERVED_DEMAND = 1000;

/** Weight of one unit of SURPLUS mana inside the unified auto-tap position
 *  score (issue #2247) — mana a plan produces beyond what `cost` actually
 *  consumes, which CR 500.5 empties at the end of the current step, i.e. real
 *  waste, not latent value carried forward. Chosen to sit strictly BELOW a
 *  single preserved Demand (`W_PRESERVED_DEMAND` = 1000, via `SURPLUS_CAP`
 *  below — a concrete future play always outranks avoiding waste) and
 *  strictly ABOVE every per-plan swing `evalScore` (`scorePlan`) can produce
 *  from tapping one source instead of an equal-tap-count alternative.
 *
 *  Two separate swings make up that per-plan delta. The source-quality one is
 *  bounded in the tens (`W_SOURCE_DUAL_PURPOSE` = 20, `W_SOURCE_BREADTH` = 4 ×
 *  ≤4 extra colors = 16, `FLEX_CARD_CAP` × `W_FLEX` = 3×6 = 18). The other is
 *  NOT bounded: the Brain's coarse `evaluate.ts` mana proxy (`availableManaFor`)
 *  counts an UNTAPPED source as exactly one unit but counts FLOATING mana per
 *  unit, so a plan that taps the over-producing source and floats the surplus
 *  scores an extra `W_MANA * surplus` (12 × surplus, uncapped) in `evaluate()`'s
 *  own `mana` term on top of the tens-scale quality swing. This term's cap
 *  (`SURPLUS_CAP * W_SURPLUS` = 800, see below) is only guaranteed to dominate
 *  that reward while `12 * surplus <= 800`, i.e. surplus <= 66 — at surplus
 *  >= 67 the uncapped mana-term reward exceeds the capped penalty and the
 *  original ranking bug (preferring to tap the over-producing source) can
 *  reassert itself. No source on a currently modeled board taps for 67+ mana
 *  in one activation, so this is unreached in practice, not a live bug — but
 *  it is a real, quantified edge of the fix, not a "tens" swing like the
 *  quality term. This term is a LOCAL correction that reads `floatingAfterPlan`'s
 *  exact leftover pool directly (never the coarse proxy), so its correctness
 *  does not depend on `evaluate.ts` being fixed — see the divergence note on
 *  `availableManaFor` (evaluate.ts) for why the proxy itself is left as-is. */
export const W_SURPLUS = 100;

/** Caps the counted surplus units so the total penalty can never itself
 *  outrank a single preserved Demand, however much a source over-produces
 *  (a board-derived source scaling to many mana): `SURPLUS_CAP * W_SURPLUS`
 *  (800) stays strictly below `W_PRESERVED_DEMAND` (1000). */
export const SURPLUS_CAP = 8;

/** CR 106.6 — weight of one plan step that obtains the rider the plan context
 *  was reaching for (issue #3384: Arena of Glory's haste while paying for a
 *  creature spell).
 *
 *  What this term has to beat is NOTHING, and what it has to lose to is
 *  `W_SURPLUS`. A rider plan and the free-option plan it competes with tap the
 *  SAME source set — the rider option differs from the free one only in netting
 *  its own cost leg back out — so they leave the same sources untapped and the
 *  same pool floating: `evalScore`, `demandScore` and `flex` tie by
 *  construction, and only `surplus` and this term can separate them. Sitting
 *  strictly below `W_SURPLUS` (100) is therefore the whole placement claim: a
 *  plan is never steered into wasting a mana CR 500.5 is about to empty in
 *  order to collect a rider. Far below `W_PRESERVED_DEMAND` (1000) for the same
 *  reason a concrete future play outranks everything here. Deliberately NOT
 *  justified against the eval's source-quality swing — that swing's own doc
 *  (`W_SURPLUS` above) disclaims a bound for the uncapped mana-proxy term, and
 *  a claim this term does not need is a claim that rots. Zero across plans when
 *  no caller supplied a context, so the ranking is byte-identical for every
 *  existing path. */
export const W_SOUGHT_RIDER = 50;

/** Smallest number of taps that covers `cost`, or `null` if uncoverable.
 *  Iterative deepening, identical contract to `solveAutoTap`'s budget loop. */
function minimalTapCount(
    pool: Record<string, number>,
    cost: Record<string, number>,
    substitutions: ManaSubstitution[],
    sources: AutoTapSource[]
): number | null {
    if (isManaCostCovered(pool, cost, substitutions)) return 0;
    const plan = solveAutoTap(pool, cost, substitutions, sources);
    return plan ? plan.length : null;
}

/** What every term of the smart ranking reads from a plan: the sources it
 *  taps, the pool left once `cost` is paid out of what they added, and how
 *  many sought riders it collects. `scorePlan` (tapped set + leftover pool),
 *  `scorePreservedDemands`, `planSurplus`, `remainingFlexibility`,
 *  `planLexKey`, the untap-price gate and `planSoughtRiders` all agree on two
 *  plans with the same key — such plans differ only in which colour each
 *  any-colour source was assigned, and score identically. A term that ever
 *  reads an option's own side effect (a painland's damage on its coloured
 *  mode) owes this key that option. */
function planClassKey(
    tappedIds: string,
    leftover: Record<string, number>,
    riders: number
): string {
    return `${tappedIds}|${poolKey(leftover)}|${riders}`;
}

/**
 * `sources` with interchangeable ones side by side, lowest cardId first, each
 * group standing where its first member stood; `end[i]` is the index past the
 * group of source `i`. Options are part of the group: the Treasure stages
 * strip the sacrifice from some copies and not from others.
 */
function groupTwins(sources: AutoTapSource[]): {
    ordered: AutoTapSource[];
    end: number[];
} {
    const groups = new Map<string, AutoTapSource[]>();
    for (let i = 0; i < sources.length; i++) {
        const src = sources[i];
        const key =
            src.twinKey === undefined
                ? `#${i}`
                : `${JSON.stringify(src.options)}${src.twinKey}`;
        const group = groups.get(key);
        if (group) group.push(src);
        else groups.set(key, [src]);
    }
    const ordered: AutoTapSource[] = [];
    const end: number[] = [];
    groups.forEach((group) => {
        group.sort((a, b) => (a.cardId < b.cardId ? -1 : 1));
        ordered.push(...group);
        while (end.length < ordered.length) end.push(ordered.length);
    });
    return { ordered, end };
}

/**
 * Enumerate the covering plans of exactly `k` taps, one per
 * {@link planClassKey}, in deterministic order (sources in their given order,
 * options in index order); each class is represented by the first plan of it
 * the walk reaches. Stops collecting once `cap` plans are gathered (the caller
 * ranks what it has — best-so-far). Pure synchronous DFS; `k` is the minimal
 * covering count so the search is shallow.
 *
 * Exact: the ranking's winner over these plans is the plan it picks over the
 * full option-by-option enumeration, because every plan dropped scores the
 * same as one kept that the walk reached first. The same holds for
 * interchangeable sources ({@link AutoTapSource.twinKey}): of a group, a plan
 * tapping n taps the n lowest cardIds, the set the ranking's last tie-break
 * picks among the equal ones.
 */
function enumerateKTapPlans(
    pool: Record<string, number>,
    cost: Record<string, number>,
    substitutions: ManaSubstitution[],
    given: AutoTapSource[],
    k: number,
    cap: number
): { plans: AutoTapPlan[]; overflow: boolean } {
    const { ordered: sources, end: twinsEnd } = groupTwins(given);
    const plans: AutoTapPlan[] = [];
    const classes = new Set<string>();
    let overflow = false;
    // Subtrees proven to collect no plan; see {@link deadSubtreeKey}.
    const dead = new Set<string>();
    // Subtrees already walked from the same tapped prefix into the same pool
    // with the same riders: everything below them is a plan class already
    // seen. Value = whether the subtree held a covering plan.
    const walked = new Map<string, boolean>();

    /** True when the subtree holds a covering plan (collected or not). */
    function dfs(
        index: number,
        trialPool: Record<string, number>,
        chosen: AutoTapPlan,
        riders: number
    ): boolean {
        if (overflow) return false;
        if (chosen.length === k) {
            if (!isManaCostCovered(trialPool, cost, substitutions)) {
                return false;
            }
            const cls = planClassKey(
                tappedIdsKey(chosen),
                poolAfterSpending(trialPool, cost, substitutions),
                riders
            );
            if (!classes.has(cls)) {
                if (plans.length >= cap) {
                    overflow = true;
                    return true;
                }
                classes.add(cls);
                plans.push(chosen);
            }
            return true;
        }
        if (index >= sources.length) return false;
        // Prune: not enough sources left to reach exactly k taps.
        if (sources.length - index < k - chosen.length) return false;
        const key = deadSubtreeKey(index, chosen.length, trialPool);
        if (dead.has(key)) return false;
        const walkKey = `${key}|${riders}|${tappedIdsKey(chosen)}`;
        const seen = walked.get(walkKey);
        if (seen !== undefined) return seen;
        const found = dfsTap(index, trialPool, chosen, riders);
        if (overflow) return found;
        if (!found) dead.add(key);
        walked.set(walkKey, found);
        return found;
    }

    function dfsTap(
        index: number,
        trialPool: Record<string, number>,
        chosen: AutoTapPlan,
        riders: number
    ): boolean {
        const src = sources[index];
        let found = false;
        // Tap this source (one branch per mana option), in index order.
        const optList = src.options;
        for (let i = 0; i < optList.length; i++) {
            const opt = optList[i];
            if (overflow) return found;
            // CR 601.2g (issue #3384) — same ordering rule as `solveAutoTap`:
            // a costed option is unreachable until the plan has funded it.
            const nextPool = applyOption(trialPool, opt);
            if (nextPool === null) continue;
            const below = dfs(
                index + 1,
                nextPool,
                chosen.concat([
                    {
                        cardId: src.cardId,
                        ...(opt.manaChoiceIndex !== undefined
                            ? { manaChoiceIndex: opt.manaChoiceIndex }
                            : {}),
                    },
                ]),
                riders + (opt.soughtRider ? 1 : 0)
            );
            found = below || found;
        }
        // Or skip it, and with it the interchangeable ones that follow.
        const skipped = dfs(twinsEnd[index], trialPool, chosen, riders);
        return skipped || found;
    }

    dfs(0, pool, [], 0);
    return { plans, overflow };
}

/** The tapped cardIds of a plan prefix, in walk (source) order. */
function tappedIdsKey(chosen: AutoTapPlan): string {
    return chosen.map((step) => step.cardId).join("\u0000");
}

/** The untapped sources left after a plan taps some of them (by cardId). A
 *  source tapped for any option is fully consumed — sources are single-tap. */
function sourcesAfterPlan(
    sources: AutoTapSource[],
    plan: AutoTapPlan
): AutoTapSource[] {
    const tapped = new Set(plan.map((step) => step.cardId));
    return sources.filter((s) => !tapped.has(s.cardId));
}

/**
 * Floating mana left in the pool after this plan pays `cost` (CR 601.2g /
 * 609.4b). Adds every tapped source's chosen mana to the pool, then spends the
 * cost greedily: exact color first, then substitutions, then generic from any
 * leftover. The remainder is mana the player still has floating, which a later
 * Demand may lean on. Plans that over-produce (a dual tapped for the "wrong"
 * half) therefore leave usable floating mana, captured here.
 */
export function floatingAfterPlan(
    pool: Record<string, number>,
    cost: Record<string, number>,
    substitutions: ManaSubstitution[],
    sources: AutoTapSource[],
    plan: AutoTapPlan
): Record<string, number> {
    const byId = new Map(sources.map((s) => [s.cardId, s]));
    let remaining = { ...pool };
    for (let i = 0; i < plan.length; i++) {
        const step = plan[i];
        const src = byId.get(step.cardId);
        if (!src) continue;
        const opt =
            step.manaChoiceIndex !== undefined
                ? src.options.find(
                      (o) => o.manaChoiceIndex === step.manaChoiceIndex
                  )
                : src.options[0];
        // CR 601.2f (issue #3384) — a costed option's own mana leg comes back
        // OUT of the pool before its output goes in, or the leftover (and the
        // surplus / demand scoring built on it) reads mana the activation
        // already spent. `applyOption` returns null only when the plan is
        // infeasible, which the solvers have already excluded.
        if (opt) {
            remaining =
                applyOption(remaining, opt) ??
                addContribution(remaining, opt.mana);
        }
    }

    // Spend the cost out of `remaining`: colored/colorless pips first (exact,
    // then substitutes), then the generic remainder from anything left.
    return poolAfterSpending(remaining, cost, substitutions);
}

/**
 * Surplus mana a plan produces beyond what `cost` actually consumes (issue
 * #2247, CR 500.5 — floating mana empties at the end of the current step, so
 * this is true waste rather than latent value the player still has). Sums
 * `floatingAfterPlan`'s exact leftover pool, which already nets the payment
 * out of every tapped source's contribution — a plan whose cost consumes all
 * of a source's mana (e.g. a {2} cost tapping a {C}{C} rock) scores 0 here,
 * not "over-production", because nothing is left over.
 *
 * Reads the SAME per-source amounts (`AutoTapSource.options[].mana`) the real
 * payment path adds — `buildAutoTapSources` resolves board-derived output
 * (Nykthos, storage counters, etc.) through `getManaTapOptionsDetailed` before
 * the solver ever sees a source, so a board-derived source is priced by what
 * it produces RIGHT NOW, not a static declared amount. Capped at
 * `SURPLUS_CAP` (see its doc) so the penalty can never itself outrank a
 * single preserved Demand.
 */
export function planSurplus(
    pool: Record<string, number>,
    cost: Record<string, number>,
    substitutions: ManaSubstitution[],
    sources: AutoTapSource[],
    plan: AutoTapPlan
): number {
    const leftover = floatingAfterPlan(
        pool,
        cost,
        substitutions,
        sources,
        plan
    );
    let units = 0;
    const colorList = MANA_COLORS;
    for (let i = 0; i < colorList.length; i++) {
        const color = colorList[i];
        units += leftover[color] ?? 0;
    }
    return Math.min(units, SURPLUS_CAP);
}

/**
 * Whether `solveAutoTap` would find a plan, without finding one. Asked once per
 * candidate plan and Demand, so it must not search for the MINIMAL payment:
 * iterative deepening walks every smaller tap count to exhaustion first, and a
 * Demand that cannot be paid walks them all (issue #15345).
 *
 * Tapping a source never makes a cost harder to cover, so none is skipped and
 * the only branching is which option each gives; colours the cost does not name
 * count alike, so they collapse into one bucket. An option with its own mana
 * leg breaks the first premise: those boards keep the full search.
 */
export function canCoverCost(
    pool: Record<string, number>,
    cost: Record<string, number>,
    substitutions: ManaSubstitution[],
    sources: AutoTapSource[]
): boolean {
    return coverProbe(cost, substitutions, sources)(pool, NO_CARDS);
}

const NO_CARDS: ReadonlySet<string> = new Set<string>();

/** {@link canCoverCost} for one cost over one board, asked again and again with
 *  another pool and other sources already `tapped`: what depends only on the
 *  board is worked out once. */
function coverProbe(
    cost: Record<string, number>,
    substitutions: ManaSubstitution[],
    sources: AutoTapSource[]
): (pool: Record<string, number>, tapped: ReadonlySet<string>) => boolean {
    if (sources.some((src) => src.options.some((opt) => opt.cost))) {
        return (pool, tapped) =>
            solveAutoTap(
                pool,
                cost,
                substitutions,
                sources.filter((src) => !tapped.has(src.cardId))
            ) !== null;
    }
    const named = coloursNamedBy(cost, substitutions);
    const bucket = MANA_COLORS.find((color) => !named.has(color));
    const collapse = (mana: Record<string, number | undefined>) => {
        const out: Record<string, number> = {};
        for (let i = 0; i < MANA_COLORS.length; i++) {
            const color = MANA_COLORS[i];
            const amount = mana[color] ?? 0;
            if (amount === 0) continue;
            const into = named.has(color) ? color : bucket!;
            out[into] = (out[into] ?? 0) + amount;
        }
        return out;
    };
    const given = sources.map((src) => {
        const seen = new Map<string, Record<string, number>>();
        for (let i = 0; i < src.options.length; i++) {
            const mana = collapse(src.options[i].mana);
            seen.set(poolKey(mana), mana);
        }
        // Named colours first: a payable cost is usually met on the first path.
        const options = [...seen.values()].sort(
            (a, b) =>
                Number(bucket !== undefined && (a[bucket] ?? 0) > 0) -
                Number(bucket !== undefined && (b[bucket] ?? 0) > 0)
        );
        const most: ManaContribution = {};
        for (let c = 0; c < MANA_COLORS.length; c++) {
            const color = MANA_COLORS[c];
            const gain = Math.max(0, ...options.map((m) => m[color] ?? 0));
            if (gain > 0) most[color] = gain;
        }
        return {
            cardId: src.cardId,
            options,
            most,
            total: Math.max(0, ...options.map(manaTotal)),
        };
    });
    const owed = manaTotal(cost) + (cost.X ?? 0);
    return (pool, tapped) => {
        const steps = given.filter((step) => !tapped.has(step.cardId));
        // The most each colour, and the total, can still gain from step i on.
        const reach: { mana: Record<string, number>; total: number }[] = [];
        reach[steps.length] = { mana: {}, total: 0 };
        for (let i = steps.length - 1; i >= 0; i--) {
            reach[i] = {
                mana: addContribution(reach[i + 1].mana, steps[i].most),
                total: reach[i + 1].total + steps[i].total,
            };
        }
        const dead = new Set<string>();
        const walk = (index: number, have: Record<string, number>): boolean => {
            if (isManaCostCovered(have, cost, substitutions)) return true;
            if (index >= steps.length) return false;
            if (manaTotal(have) + reach[index].total < owed) return false;
            // Every colour at its best at once: more than any path can hold.
            const most = addContribution(have, reach[index].mana);
            if (!isManaCostCovered(most, cost, substitutions)) return false;
            const key = `${index}|${poolKey(have)}`;
            if (dead.has(key)) return false;
            const { options } = steps[index];
            for (let i = 0; i < options.length; i++) {
                if (walk(index + 1, addContribution(have, options[i]))) {
                    return true;
                }
            }
            dead.add(key);
            return false;
        };
        return walk(0, collapse(pool));
    };
}

/** Total mana over the six mana types; any other key of a cost is left out. */
function manaTotal(mana: Record<string, number>): number {
    let total = 0;
    for (let i = 0; i < MANA_COLORS.length; i++) {
        total += mana[MANA_COLORS[i]] ?? 0;
    }
    return total;
}

/** The mana types whose identity matters to `cost`: those it asks for and those
 *  that may stand in for them (CR 609.4b). Every type when the cost has a pip
 *  of another kind (a hybrid one), whose colours this does not read. */
function coloursNamedBy(
    cost: Record<string, number>,
    substitutions: ManaSubstitution[]
): ReadonlySet<string> {
    const plain: readonly string[] = [...MANA_COLORS, "X"];
    if (Object.keys(cost).some((key) => !plain.includes(key))) {
        return new Set(MANA_COLORS);
    }
    const named = new Set<string>(
        MANA_COLORS.filter((color) => (cost[color] ?? 0) > 0)
    );
    const asked = new Set(named);
    for (let i = 0; i < substitutions.length; i++) {
        if (asked.has(substitutions[i].to)) named.add(substitutions[i].from);
    }
    return named;
}

/** What the rankings of one payment over one board ask again and again, each
 *  answered once. */
type PaymentBook = {
    /** The smallest number of taps that pays with none of `spared` tapped, or
     *  `null` ({@link minimalTapCount}). */
    minimalTaps: (spared: ReadonlySet<string>) => number | null;
    /** The plans of exactly `k` taps ({@link enumerateKTapPlans}) that tap none
     *  of `spared`. */
    plansOfSize: (k: number, spared: ReadonlySet<string>) => AutoTapPlan[];
    /** The Demands affordable before the payment that `plan` keeps so. */
    keptBy: (plan: AutoTapPlan) => Demand[];
};

/**
 * Preserved Demands of a candidate plan (ADR 0034, per-demand isolation): those
 * that survive the payment, still individually affordable from the *remaining
 * untapped sources + leftover floating mana* after the plan pays the cost. Only
 * Demands affordable *before* the payment are asked about, so this measures
 * only what the plan strands. Isolation over-count (two Demands sharing one
 * source both count) is accepted.
 */
function paymentBook(
    pool: Record<string, number>,
    cost: Record<string, number>,
    substitutions: ManaSubstitution[],
    sources: AutoTapSource[],
    demands: Demand[]
): PaymentBook {
    const probes = demands
        .map((demand) => ({
            demand,
            affordable: coverProbe(demand.cost, substitutions, sources),
        }))
        .filter(({ affordable }) => affordable(pool, NO_CARDS));
    const answered = new Map<string, Demand[]>();
    const bySize = new Map<string, AutoTapPlan[]>();
    const minimal = new Map<string, number | null>();
    const payable = coverProbe(cost, substitutions, sources);
    const keyOf = (spared: ReadonlySet<string>) =>
        [...spared].sort().join("\u0000");
    const usable = (spared: ReadonlySet<string>) =>
        spared.size === 0
            ? sources
            : sources.filter((src) => !spared.has(src.cardId));
    return {
        minimalTaps: (spared) => {
            const key = keyOf(spared);
            const known = minimal.get(key);
            if (known !== undefined) return known;
            // The minimal search walks every tap count before it answers that
            // none pays, so it is asked only once one is known to.
            const taps = payable(pool, spared)
                ? minimalTapCount(pool, cost, substitutions, usable(spared))
                : null;
            minimal.set(key, taps);
            return taps;
        },
        plansOfSize: (k, spared) => {
            const key = `${k}|${keyOf(spared)}`;
            const known = bySize.get(key);
            if (known) return known;
            const { plans } = enumerateKTapPlans(
                pool,
                cost,
                substitutions,
                usable(spared),
                k,
                AUTO_TAP_PLAN_CAP
            );
            bySize.set(key, plans);
            return plans;
        },
        keptBy: (plan) => {
            if (probes.length === 0) return [];
            const key = JSON.stringify(plan);
            const known = answered.get(key);
            if (known) return known;
            const tapped = new Set(plan.map((step) => step.cardId));
            const leftover = floatingAfterPlan(
                pool,
                cost,
                substitutions,
                sources,
                plan
            );
            const kept = probes
                .filter(({ affordable }) => affordable(leftover, tapped))
                .map(({ demand }) => demand);
            answered.set(key, kept);
            return kept;
        },
    };
}

/** How many of `demands` `plan` preserves ({@link paymentBook}). */
export function scorePreservedDemands(
    pool: Record<string, number>,
    cost: Record<string, number>,
    substitutions: ManaSubstitution[],
    sources: AutoTapSource[],
    plan: AutoTapPlan,
    demands: Demand[]
): number {
    return paymentBook(pool, cost, substitutions, sources, demands).keptBy(plan)
        .length;
}

/** Distinct colors a source can produce across all its mana options.
 *
 *  GROSS, like `manaFromPlan`: an option's own `cost` leg is not netted out
 *  here, nor in `scorePreservedDemands`'s feasibility probe, so a costed option
 *  credits its source with colours a Demand could only reach by paying that leg
 *  under a context the Demand does not have. Unreachable today — the one
 *  admitted shape (Arena of Glory) nets exactly what its free option produces,
 *  so it can never make a Demand affordable the free option cannot — but a
 *  second carrier whose costed option nets MORE would need these two to become
 *  cost-aware, not just `applyOption` (issue #3384). */
function sourceColorBreadth(source: AutoTapSource): number {
    const colors = new Set<Color>();
    const optList = source.options;
    for (let i = 0; i < optList.length; i++) {
        const opt = optList[i];
        const colorList = MANA_COLORS;
        for (let j = 0; j < colorList.length; j++) {
            const color = colorList[j];
            if ((opt.mana[color] ?? 0) > 0) colors.add(color);
        }
    }
    return colors.size;
}

/**
 * Flexibility of the sources a plan leaves untapped (ADR 0034 tie-break #2):
 * sum over still-untapped sources of the distinct colors each can produce.
 * This *is* the colorless/basics-first heuristic — leaving a 2-color dual up
 * scores higher than leaving a 1-color basic up, so the solver spends the
 * basic first by construction, no separate rule needed. Also the empty-hand
 * fallback (no Demands → all plans tie on score 0 → flexibility decides).
 */
export function remainingFlexibility(
    sources: AutoTapSource[],
    plan: AutoTapPlan
): number {
    return sourcesAfterPlan(sources, plan).reduce(
        (sum, src) => sum + sourceColorBreadth(src),
        0
    );
}

/** Lexicographic key of a plan's tapped cardIds (sorted), for the deterministic
 *  tertiary tie-break (ADR 0034 tie-break #3). */
function planLexKey(plan: AutoTapPlan): string {
    return plan
        .map((s) => s.cardId)
        .slice()
        .sort()
        .join("\u0000");
}

/** Static score of the position a candidate plan leaves behind, higher = better
 *  for the paying player (issue #794). Supplied by the caller (the server-side
 *  payment path) as a closure over the live `GameState` — it simulates the taps
 *  + leftover floating mana and returns the Brain's STATIC `evaluate()` of the
 *  resulting position (no ISMCTS search). Pure. When omitted, smart auto-tap
 *  falls back to the demand-count scorer alone (state.ts feasibility callers,
 *  which only need *a* minimal plan, pass nothing). */
export type PlanPositionScorer = (plan: AutoTapPlan) => number;

/**
 * Smart auto-tap (PRD #472, ADR 0034; evaluation-scored, issue #794). Among all
 * minimal-tap-count plans that cover `cost`, returns the one whose resulting
 * position the Brain's static Evaluation (`scorePlan`) rates highest for the
 * paying player, so dual-purpose permanents (Mishra's Factory) and
 * color-critical sources are left untapped whenever an equal-tap-count plan can
 * pay without them. Plans are ranked by the deterministic order:
 *   (0) highest UNIFIED position score =
 *       `scorePlan` (post-payment position value, includes source quality)
 *       + W_PRESERVED_DEMAND × preserved-Demand count
 *       − W_SURPLUS × surplus units (issue #2247, capped at SURPLUS_CAP) —
 *       a single scalar in which a color-critical demand dominates surplus
 *       avoidance, which in turn dominates any source-quality breadth/dual
 *       bonus or mana-proxy noise `scorePlan` contributes, yet demand-tied,
 *       surplus-tied plans still rank on the eval's source quality (issue
 *       #794 fix),
 *   (1) most remaining-source flexibility (colorless/basics spent first),
 *   (2) lexicographic by tapped cardId.
 * With no `scorePlan` the eval term is 0 across plans, so the unified score reduces
 * to the preserved-Demand count minus surplus — the legacy demand→flex→lex order,
 * now also preferring the lower-surplus plan among demand ties.
 *
 * Preserves the minimal-tap-count invariant: it only ever enumerates plans at
 * the smallest covering tap count, so it never taps more sources than
 * `solveAutoTap` would. Returns `[]` when the pool already covers the cost and
 * `null` when no combination of sources can pay it (caller falls back to the
 * partial solver). `demands` should exclude the spell being paid for.
 *
 * `selfSourceId` (issue #544, CR 602.1 / 605.1a): the instance id of the
 * permanent whose own activated ability is being paid for. Its own mana
 * ability is deprioritized — Auto-Tap taps it only when no plan that spares it
 * can cover the cost (strictly necessary). Repro: Mishra's Factory `{1}:`
 * animate must not tap the Factory's own `{T}: Add {C}` while another mana
 * source can pay, or the freshly-animated creature lands tapped. Class-wide:
 * applies to any activated ability whose source also has a mana ability. Pure
 * convenience UX — CR 602.1 never dictates which legal sources a player taps.
 */
export function solveSmartAutoTap(
    pool: Record<string, number>,
    cost: Record<string, number>,
    substitutions: ManaSubstitution[],
    sources: AutoTapSource[],
    demands: Demand[] = [],
    selfSourceId?: string,
    scorePlan?: PlanPositionScorer
): AutoTapPlan | null {
    const scorer = scorePlan && budgetScorer(scorePlan);
    // CR 602.1 — the permanent whose ability is being paid for is never
    // sacrificed to pay for it.
    const candidates =
        selfSourceId === undefined
            ? sources
            : sources.flatMap((src) =>
                  src.cardId === selfSourceId ? withoutSacrifice(src) : [src]
              );
    const treasures = candidates
        .filter((src) => src.options.some((opt) => opt.sacrificesSource))
        .sort(
            (a, b) =>
                Number(a.treasureHasExtra ?? false) -
                    Number(b.treasureHasExtra ?? false) ||
                (a.cardId < b.cardId ? -1 : a.cardId > b.cardId ? 1 : 0)
        );
    const solve = (admitted: ReadonlySet<string>): AutoTapPlan | null =>
        solveSmartAutoTapPure(
            pool,
            cost,
            substitutions,
            candidates.flatMap((src) =>
                admitted.has(src.cardId) ? [src] : withoutSacrifice(src)
            ),
            demands,
            selfSourceId,
            scorer
        );
    // CR 111.10a / 601.2g — the sacrifice is immediate and irreversible, so the
    // Treasure count outranks the tap count: pure sources first, even when
    // that strands a Demand; then the fewest Treasures, plainest first, with
    // the smart ranking choosing everything else among plans spending exactly
    // those. Treasure options are interchangeable mana, so the first `count`
    // in plainest-first order is a minimal set whenever any set of that size
    // covers the cost.
    for (let count = 0; count <= treasures.length; count++) {
        const plan = solve(
            new Set(treasures.slice(0, count).map((src) => src.cardId))
        );
        if (plan !== null) return plan;
    }
    return null;
}

/** CR 111.10a — the source with its sacrifice options removed, or nothing when
 *  it offers no other option. Indices are kept, never renumbered. */
function withoutSacrifice(src: AutoTapSource): AutoTapSource[] {
    if (!src.options.some((opt) => opt.sacrificesSource)) return [src];
    const options = src.options.filter((opt) => !opt.sacrificesSource);
    return options.length === 0 ? [] : [{ ...src, options }];
}

/** The sources with every sacrifice option removed: what a PARTIAL plan may
 *  tap (CR 111.10a — a Treasure is spent only when the plan covers the whole
 *  cost, never toward a remainder the player still pays by hand). */
export function withoutSacrificeOptions(
    sources: AutoTapSource[]
): AutoTapSource[] {
    return sources.flatMap(withoutSacrifice);
}

/** {@link solveSmartAutoTap} over a fixed source set (no Treasure staging). */
function solveSmartAutoTapPure(
    pool: Record<string, number>,
    cost: Record<string, number>,
    substitutions: ManaSubstitution[],
    sources: AutoTapSource[],
    demands: Demand[],
    selfSourceId: string | undefined,
    scorer: BudgetedScorer | undefined
): AutoTapPlan | null {
    // Deprioritize the activating permanent's own mana ability (issue #544):
    // first try to cover the cost without it. Only if that is impossible — the
    // self-source is *strictly necessary* — do we fall through to the full
    // source set that includes it. This preserves the minimal-tap invariant on
    // each attempt and keeps the manland untapped whenever an alternative
    // covers the cost.
    if (selfSourceId !== undefined) {
        const withoutSelf = sources.filter((s) => s.cardId !== selfSourceId);
        if (withoutSelf.length !== sources.length) {
            const plan = solveSparingCombatBodies(
                pool,
                cost,
                substitutions,
                withoutSelf,
                paymentBook(pool, cost, substitutions, withoutSelf, demands),
                scorer
            );
            if (plan !== null) return plan;
            // Self-source is strictly necessary: fall through, taps included.
        }
    }
    return solveSparingCombatBodies(
        pool,
        cost,
        substitutions,
        sources,
        paymentBook(pool, cost, substitutions, sources, demands),
        scorer
    );
}

/**
 * The **combat-body stage** (CR 508.1a / 509.1a, CR-neutral per CR 601.2g):
 * an animated creature that can still attack or block this turn
 * (`AutoTapSource.combatBody`) is what the player paid to animate, so a plan
 * tapping fewer of them wins — even one tapping more sources, even one
 * stranding a Demand. Staged as a cap on the combat bodies a plan may tap,
 * raised one at a time from zero; within a cap the untap-price gate and the
 * unified ranking apply unchanged. Every plan is scored against the full
 * source list, so a spared body still counts toward the Demands it can pay.
 */
function solveSparingCombatBodies(
    pool: Record<string, number>,
    cost: Record<string, number>,
    substitutions: ManaSubstitution[],
    sources: AutoTapSource[],
    book: PaymentBook,
    scorer: BudgetedScorer | undefined
): AutoTapPlan | null {
    const bodies = new Set(
        sources.filter((src) => src.combatBody).map((src) => src.cardId)
    );
    for (let cap = 0; cap < bodies.size; cap++) {
        const plan = solveWithUntapPrices(
            pool,
            cost,
            substitutions,
            sources,
            book,
            scorer,
            (candidate) =>
                candidate.filter((step) => bodies.has(step.cardId)).length <=
                cap
        );
        if (plan !== null) return plan;
    }
    return solveWithUntapPrices(
        pool,
        cost,
        substitutions,
        sources,
        book,
        scorer
    );
}

/** Above this many priced sources, rule 2 of {@link solveWithUntapPrices}
 *  stages cheapest-first prefixes instead of every subset. */
const UNTAP_PRICE_SUBSET_LIMIT = 8;

/** Total untap price of the priced sources a plan taps (0 when none). */
function planUntapPrice(sources: AutoTapSource[], plan: AutoTapPlan): number {
    const byId = new Map(sources.map((src) => [src.cardId, src]));
    let total = 0;
    for (let i = 0; i < plan.length; i++) {
        const step = plan[i];
        total += byId.get(step.cardId)?.untapPrice ?? 0;
    }
    return total;
}

/** The subsets of `priced` rule 2 tries, cheapest total price first (then
 *  fewer sources, then by cardId). Prefixes only past
 *  {@link UNTAP_PRICE_SUBSET_LIMIT}, so the staging stays linear. */
function pricedSubsetsByPrice(priced: AutoTapSource[]): AutoTapSource[][] {
    const byPrice = priced
        .slice()
        .sort(
            (a, b) =>
                (a.untapPrice ?? 0) - (b.untapPrice ?? 0) ||
                (a.cardId < b.cardId ? -1 : a.cardId > b.cardId ? 1 : 0)
        );
    if (byPrice.length > UNTAP_PRICE_SUBSET_LIMIT) {
        return byPrice.map((_, i) => byPrice.slice(0, i + 1));
    }
    const subsets: AutoTapSource[][] = [];
    for (let mask = 1; mask < 1 << byPrice.length; mask++) {
        subsets.push(byPrice.filter((_, i) => (mask & (1 << i)) !== 0));
    }
    const price = (set: AutoTapSource[]): number =>
        set.reduce((sum, src) => sum + (src.untapPrice ?? 0), 0);
    const key = (set: AutoTapSource[]): string =>
        set.map((src) => src.cardId).join("\u0000");
    return subsets.sort((a, b) => {
        const pa = price(a);
        const pb = price(b);
        if (pa !== pb) return pa < pb ? -1 : 1;
        return a.length - b.length || (key(a) < key(b) ? -1 : 1);
    });
}

/**
 * The **untap-price gate** (CR 502.3, CR-neutral per CR 601.2g): a source
 * that will not untap by itself (`AutoTapSource.untapPrice`) costs mana again
 * to untap, so tapping it to save a cheap play wastes more than it saves.
 *  1. A plan tapping priced sources is ADMISSIBLE only when its benefit — the
 *     highest mana value among Demands it keeps castable that the best plan
 *     sparing every priced source strands — strictly exceeds their total
 *     price. Demands are compared one at a time, never summed (per-Demand
 *     isolation), and the source's own untap ability is never a benefit.
 *  2. If no plan sparing priced sources covers the cost, priced sources are
 *     tapped regardless (the player asked to pay): the cheapest set first.
 *  3. Otherwise a sparing plan wins over an inadmissible one, even if it
 *     taps more sources.
 *  4. Among admissible plans the unified ranking (`solveSmartAutoTapCore`)
 *     applies unchanged, the minimal tap count included.
 * No priced source = the core ranking verbatim. Every plan is scored against
 * the FULL source list, so a priced source a plan leaves untapped still
 * counts toward the Demands it keeps castable.
 */
function solveWithUntapPrices(
    pool: Record<string, number>,
    cost: Record<string, number>,
    substitutions: ManaSubstitution[],
    sources: AutoTapSource[],
    book: PaymentBook,
    scorer: BudgetedScorer | undefined,
    /** The combat-body cap: bounds every plan this gate considers. */
    within?: (plan: AutoTapPlan) => boolean
): AutoTapPlan | null {
    const priced = sources.filter((src) => src.untapPrice !== undefined);
    if (priced.length === 0) {
        return solveSmartAutoTapCore(
            pool,
            cost,
            substitutions,
            sources,
            book,
            scorer,
            within
        );
    }
    const pricedIds = new Set(priced.map((src) => src.cardId));
    const sparing = solveSmartAutoTapCore(
        pool,
        cost,
        substitutions,
        sources,
        book,
        scorer,
        within,
        pricedIds
    );
    if (sparing === null) {
        // Rule 2 — nothing else pays: the cheapest priced set that covers it.
        const subsetList = pricedSubsetsByPrice(priced);
        for (let i = 0; i < subsetList.length; i++) {
            const spared = new Set(pricedIds);
            subsetList[i].forEach((src) => spared.delete(src.cardId));
            const plan = solveSmartAutoTapCore(
                pool,
                cost,
                substitutions,
                sources,
                book,
                scorer,
                within,
                spared
            );
            if (plan !== null) return plan;
        }
        // Only a capped enumeration reaches here: the unfiltered ranking keeps
        // the payable answer identical to the ungated solver's.
        return solveSmartAutoTapCore(
            pool,
            cost,
            substitutions,
            sources,
            book,
            scorer,
            within
        );
    }
    if (sparing.length === 0) return sparing;
    const sparedIds = new Set(book.keptBy(sparing).map((d) => d.id));
    const admissible = (plan: AutoTapPlan): boolean => {
        const price = planUntapPrice(sources, plan);
        if (price === 0) return true;
        if (!Number.isFinite(price)) return false;
        const tapped = new Set(plan.map((step) => step.cardId));
        let benefit = 0;
        const demandList = book.keptBy(plan);
        for (let i = 0; i < demandList.length; i++) {
            const demand = demandList[i];
            if (sparedIds.has(demand.id)) continue;
            if (demand.untapsSourceId && tapped.has(demand.untapsSourceId))
                continue;
            benefit = Math.max(benefit, demandManaValue(demand));
        }
        return benefit > price;
    };
    return (
        solveSmartAutoTapCore(
            pool,
            cost,
            substitutions,
            sources,
            book,
            scorer,
            (plan) => (!within || within(plan)) && admissible(plan)
        ) ?? sparing
    );
}

/** Core demand-aware minimal-tap selection (no self-source handling). With
 *  `admissible`, only plans it accepts compete, at the smallest tap count
 *  holding one — the minimal-tap invariant restated over admissible plans. No
 *  plan taps a source of `spared`, which still counts as left untapped. */
function solveSmartAutoTapCore(
    pool: Record<string, number>,
    cost: Record<string, number>,
    substitutions: ManaSubstitution[],
    sources: AutoTapSource[],
    book: PaymentBook,
    scorer?: BudgetedScorer,
    admissible?: (plan: AutoTapPlan) => boolean,
    spared: ReadonlySet<string> = NO_CARDS
): AutoTapPlan | null {
    const minimal = book.minimalTaps(spared);
    if (minimal === null) return null;
    if (minimal === 0) return [];

    let plans: AutoTapPlan[] = [];
    for (let k = minimal; k <= sources.length; k++) {
        const enumerated = book.plansOfSize(k, spared);
        if (!admissible) {
            // Defensive: if the cap were hit before any covering plan was
            // collected, fall back to the single minimal plan the base
            // solver finds.
            if (enumerated.length === 0) {
                return solveAutoTap(
                    pool,
                    cost,
                    substitutions,
                    sources.filter((src) => !spared.has(src.cardId))
                );
            }
            plans = enumerated;
            break;
        }
        plans = enumerated.filter(admissible);
        if (plans.length > 0) break;
    }
    if (plans.length === 0) return null;

    // Unified position score (issue #794 + review fix; surplus term issue
    // #2247): a SINGLE scalar combining the post-payment Evaluation
    // (`scorePlan`) with the preserved-Demand count and surplus avoidance as
    // heavily-weighted terms. `evaluateAutoTapPosition` (evaluate.ts) is
    // demand-BLIND — it only prices raw source breadth / dual-purpose quality
    // of the sources a plan spares — and its `mana` term is SURPLUS-BLIND:
    // the coarse proxy counts an untapped source as exactly one unit
    // regardless of output, so tapping a multi-mana source and floating the
    // rest reads as a NET GAIN over leaving it untapped (issue #2247's
    // reported bug). Ranking the eval as the strict PRIMARY key regressed
    // demand preservation the same way it inverted surplus: a plan sparing a
    // higher-breadth-but-UNNEEDED source (Tropical Island) could outrank one
    // sparing a lower-breadth source a still-castable HELD SPELL actually
    // needs (Plains, held {W}) — the eval's +breadth bonus taps the Plains
    // and strands the {W}. Folding demand preservation and surplus avoidance
    // in as terms of the SAME scalar — demand weighted by
    // `W_PRESERVED_DEMAND` (1000, dwarfs everything below it), surplus by
    // `W_SURPLUS` (100, capped at `SURPLUS_CAP` so it never itself reaches
    // `W_PRESERVED_DEMAND`, and large enough to dominate the eval's
    // source-quality/mana-proxy noise of ~tens per swapped source) — makes a
    // concrete color-critical demand dominate surplus avoidance, which in
    // turn dominates any breadth/dual bonus or proxy inversion `scorePlan`
    // contributes for this decision, while plans that TIE on both demand and
    // surplus still fall to the eval's source-quality term — so the
    // dual-purpose / color-flex improvements are retained. Surplus is read
    // directly from `floatingAfterPlan` (`planSurplus`), never from the
    // coarse proxy, so this ranking's correctness does not depend on
    // `evaluate.ts`'s proxy being fixed (see the divergence note on
    // `availableManaFor` there). With no scorer the eval term is a constant
    // (0) across plans, so the unified score reduces to demand minus surplus
    // — the legacy demand→flex→lex order, now also preferring lower surplus
    // among demand ties. Flexibility then lexicographic remain the lower
    // tie-breaks. CR-neutral (601.2g — auto-tap never dictates *which* legal
    // sources are tapped).
    const ranked = plans.map((plan) => {
        const demandScore = book.keptBy(plan).length;
        const surplus = planSurplus(pool, cost, substitutions, sources, plan);
        // CR 106.6 (issue #3384) — among plans that tie on everything above,
        // take the one that actually collects the rider the context asked for.
        const riders = planSoughtRiders(sources, plan);
        return {
            plan,
            // The unified position score, the same expression in the same
            // order with or without a scorer (`evalScore` 0 without).
            position: (evalScore: number): number =>
                evalScore +
                W_PRESERVED_DEMAND * demandScore -
                W_SURPLUS * surplus +
                W_SOUGHT_RIDER * riders,
            flex: remainingFlexibility(sources, plan),
            lex: planLexKey(plan),
        };
    });
    type Ranked = {
        plan: AutoTapPlan;
        position: number;
        flex: number;
        lex: string;
    };
    // Lexicographic on (position desc, flex desc, lex asc); a full tie keeps
    // the earlier plan.
    const outranks = (a: Ranked, b: Ranked): boolean =>
        a.position > b.position ||
        (a.position === b.position && a.flex > b.flex) ||
        (a.position === b.position && a.flex === b.flex && a.lex < b.lex);
    // Bounded scoring (AUTO_TAP_SCORED_PLAN_CAP): best first on the
    // scorer-free terms, so what the budget cannot reach is the tail. A stable
    // sort keeps walk order among full ties: the earlier plan still wins one.
    const byLead = ranked
        .map((entry): Ranked & { entry: (typeof ranked)[number] } => ({
            ...entry,
            position: entry.position(0),
            entry,
        }))
        .sort((a, b) => (outranks(a, b) ? -1 : outranks(b, a) ? 1 : 0));
    if (!scorer) return byLead[0].plan;
    let best: Ranked | null = null;
    for (let i = 0; i < byLead.length; i++) {
        const { entry } = byLead[i];
        const evalScore = scorer(entry.plan);
        // Budget spent. What follows ranks lower, and a plan of it scored for
        // an earlier ranking must not win only because this one was not.
        if (evalScore === null) break;
        const candidate = { ...entry, position: entry.position(evalScore) };
        if (best === null || outranks(candidate, best)) best = candidate;
    }
    // Budget spent before this ranking began: its leader stands.
    return (best ?? byLead[0]).plan;
}

/**
 * Total still-unmet mana of a pool against a cost, after applying colored
 * requirements (with substitutions, CR 609.4b) and then the generic
 * remainder. This is the quantity the partial solver tries to drive down:
 * a source tap is "useful" iff it strictly reduces this number.
 */
function remainingDeficit(
    pool: Record<string, number>,
    cost: Record<string, number>,
    substitutions: ManaSubstitution[]
): number {
    const remaining = { ...pool };
    let deficit = 0;

    // Colored/colorless pips: spend exact color first, then substitutes.
    const colorList = MANA_COLORS;
    for (let i = 0; i < colorList.length; i++) {
        const color = colorList[i];
        let required = cost[color] ?? 0;
        if (required <= 0) continue;
        const direct = Math.min(remaining[color] ?? 0, required);
        remaining[color] = (remaining[color] ?? 0) - direct;
        required -= direct;
        for (let j = 0; j < substitutions.length; j++) {
            const sub = substitutions[j];
            if (required <= 0) break;
            if (sub.to !== color) continue;
            const take = Math.min(remaining[sub.from] ?? 0, required);
            remaining[sub.from] = (remaining[sub.from] ?? 0) - take;
            required -= take;
        }
        deficit += required;
    }

    // Generic remainder: any leftover mana counts toward it.
    const generic = cost.X ?? 0;
    if (generic > 0) {
        let available = 0;
        const colorList2 = MANA_COLORS;
        for (let i = 0; i < colorList2.length; i++) {
            const color = colorList2[i];
            available += remaining[color] ?? 0;
        }
        deficit += Math.max(0, generic - available);
    }

    return deficit;
}

/**
 * Maximal-useful partial plan (issue #321).
 *
 * Used when `solveAutoTap` returns `null` (the available pure-mana sources
 * cannot fully cover the cost, e.g. the rest must come from an excluded
 * sacrifice source like Black Lotus). Greedily taps every source that
 * strictly advances payment toward the cost, leaving the manual remainder
 * for the player. Caller commits only if the cost ends up fully covered;
 * otherwise the payment banner stays up.
 *
 * Guarantees mirroring the full solver's contract:
 *  - never taps a source whose mana is irrelevant to the cost's colors/amount
 *    (a tap that does not reduce the remaining deficit is skipped);
 *  - never over-taps: once the deficit reaches 0 the loop stops;
 *  - excluded sources are not present in `sources`, so they're never tapped.
 *
 * Returns `[]` when no source can make any progress (true no-op).
 */
export function solveAutoTapPartial(
    pool: Record<string, number>,
    cost: Record<string, number>,
    substitutions: ManaSubstitution[],
    sources: AutoTapSource[]
): AutoTapPlan {
    const plan: AutoTapPlan = [];
    let currentPool = { ...pool };
    // Sources are pre-sorted restricted-first; consume in order, skipping any
    // that can't help so flexible sources aren't spent on already-met needs.
    const remaining = sources.slice();

    let deficit = remainingDeficit(currentPool, cost, substitutions);
    let progressed = true;
    while (deficit > 0 && progressed) {
        progressed = false;
        for (let i = 0; i < remaining.length; i++) {
            const src = remaining[i];
            // Best option = the one that reduces the deficit the most.
            let bestOpt: AutoTapSource["options"][number] | undefined;
            let bestDeficit = deficit;
            let bestPool = currentPool;
            const optList = src.options;
            for (let j = 0; j < optList.length; j++) {
                const opt = optList[j];
                // CR 601.2g (issue #3384) — an unfunded costed option is not a
                // candidate: the partial plan is EXECUTED, so a step the
                // payment primitive would refuse must never enter it.
                const next = applyOption(currentPool, opt);
                if (next === null) continue;
                const after = remainingDeficit(next, cost, substitutions);
                if (after < bestDeficit) {
                    bestDeficit = after;
                    bestOpt = opt;
                    bestPool = next;
                }
            }
            if (!bestOpt) continue; // this source can't advance the cost
            currentPool = bestPool;
            plan.push({
                cardId: src.cardId,
                ...(bestOpt.manaChoiceIndex !== undefined
                    ? { manaChoiceIndex: bestOpt.manaChoiceIndex }
                    : {}),
            });
            remaining.splice(i, 1);
            deficit = bestDeficit;
            progressed = true;
            break;
        }
    }

    return plan;
}
