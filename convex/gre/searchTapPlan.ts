// The search's coarse mana payment — ONE copy (issue #4444).
//
// Every search-side sandbox pays a Move's mana the same way: it marks the
// planned sources tapped rather than draining the pool coin-exact. Until issue
// #4444 that model lived in THREE hand-kept copies — the ISMCTS applier
// (`applyMoveInSearch`, `search.ts`), the greedy 1-ply sandbox
// (`applyMoveForSearch`, `applyMove.ts`) and the dominance probe
// (`ai/dominance.ts`) — and they had drifted: the probe paid the exert leg but
// never the sacrifice or the counter leg, so a probe board could keep a Black
// Lotus the tree had already sacrificed.
//
// A LEAF module on purpose: it imports only engine primitives, never `moves.ts`,
// `search.ts` or `applyMove.ts`, so the dominance probe (which `moves.ts`
// imports at runtime) can share it without closing an import cycle.

import type {
    ActivatedAbility,
    CardDefinition,
    ManaCost,
} from "../cards/types";
import { tryGetDefinition } from "../cards";
import type { TriggerCondition } from "../cards/compiledTriggers";
import type { CardInstanceState, GameState } from "./state";
import {
    applyCostModifiers,
    canPayMayPayCost,
    canPayRemoveCounterCost,
    getCostModifiers,
    moveCard,
    normalizeManaCost,
    normalizeMayPayCost,
    payRemoveCounterCost,
    restrictedXManaOwedStamp,
} from "./state";
import {
    getManaTapOptionsDetailed,
    isTapOtherTapManaAbilityCost,
    manaGateBattlefields,
    manaTapCounterCost,
    manaTapExertsSource,
    manaTapSacrificingAbility,
    mayBeSacrificedForMana,
    manaTapExhaustAbility,
    mayExertForMana,
    mayRemoveCountersForMana,
    stackManaValue,
} from "./constants";
import { getEffectiveActivatedAbilities } from "./activatedAbilities";
import { payExertActivationCost } from "./exert";
import { recordExhaust } from "./exhaust";
import { MANA_COLORS, normalizedHybridPips } from "./manaColors";

/** One entry of a Move's `tapPlan` (`gre/moves.ts`). */
export type SearchTapPlanEntry = {
    cardInstanceId: string;
    abilityId?: string;
    manaChoiceIndex?: number;
    tapOtherIds?: string[];
};

/** One unit of mana ALREADY FLOATING that a plan spends (CR 106.4): no
 *  permanent is tapped for it, so it has no {@link SearchTapPlanEntry}.
 *  `color` is the unit's own colour, never the colour a CR 609.4b
 *  substitution let it pay as. `restrictedIndex` names the
 *  `PlayerState.restrictedMana` unit it came from (CR 106.6); absent, it came
 *  from the fungible `manaPool`. */
export type PoolDrawUnit = { color: string; restrictedIndex?: number };

/** A Move's tap plan as the search pays it: the taps, plus the floating mana
 *  the plan drew (`poolDraw`). The pool leg rides on the array as an optional
 *  property rather than as entries, because every live consumer of a tap plan
 *  (the executor's `runTapPlan`, the move key, the describer) reads entries
 *  as permanents to tap; the pool is the server's to spend at commit. Set by
 *  `planManaPayment` only when the plan drew any, so an ordinary plan
 *  allocates nothing. */
export type SearchTapPlan = readonly SearchTapPlanEntry[] & {
    readonly poolDraw?: readonly PoolDrawUnit[];
};

/** The mana ability a tap plan entry activates when paying it SACRIFICES the
 *  source (CR 605.1a — Black Lotus, Lotus Petal, a Treasure), else null. The
 *  ONE reading of "this entry sacrifices", shared by the coarse payment below
 *  and by the dominance probe, which must forgive exactly the sources this
 *  payment moves to the graveyard (`ai/dominance.ts`, issue #10830). An
 *  `abilityId` entry (a tap-other activation) never sacrifices its source here.
 *  Behind the cheap printed-definition prefilter, so an ordinary board pays
 *  one cached lookup per tap. */
export function searchTapSacrificingAbility(
    state: GameState,
    playerId: string,
    src: CardInstanceState,
    tap: SearchTapPlanEntry
): ActivatedAbility | null {
    if (tap.abilityId || !mayBeSacrificedForMana(src)) return null;
    return manaTapSacrificingAbility(
        src,
        playerId,
        manaGateBattlefields(state),
        tap.manaChoiceIndex
    );
}

/** Tap the planned mana sources in place. Coarse model: a source listed in the
 *  tap plan is marked tapped so the resulting position reflects the spent mana;
 *  the mana a TAP makes is never credited, and the floating mana the plan drew
 *  (`tapPlan.poolDraw`) is debited — under `pool: "keep"` it is not.
 *
 *  Issue #2420 — an `abilityId`-carrying entry ACTIVATES the source's own
 *  non-tap mana ability (Urza's `tapOtherFilter`, Farrelite Priest's pure
 *  `cost.mana`) rather than tapping the source: `cardInstanceId` itself is
 *  never tapped by this payment (CR 602.1); only the permanent(s) named in
 *  `tapOtherIds`, if any, are.
 *
 *  CR 106.4 / 601.2h (issue #12100) — floating mana pays AT MOST ONCE per
 *  branch. A pool unit is a zero-tap source in the planner, so it leaves no
 *  entry; the plan records it in `poolDraw` instead and it is debited here,
 *  exactly as a tapped source stays tapped. Without it mana floating when the
 *  tree was entered was free inside it, and a pool-funded activation with a
 *  positive valuer (Sensei's Divining Top's look) outranked `pass` at every
 *  decision, however often the branch had already spent it.
 *
 *  `pool: "keep"` leaves the pool alone, for two callers. One whose own
 *  resolver spends the pool next (a may-pay accept, a numeric nomination —
 *  `applyMayPaySubmit` / `applyNumberChoiceSubmit` pay from it, so debiting
 *  the draw here would charge it twice). And the dominance probe, where a pool
 *  DIFFERENCE between probe and baseline must mean mana the RESOLUTION made
 *  (`ai/dominance.ts`, `isNoOpDelta`). */
export function applyTapPlanInSearch(
    state: GameState,
    playerId: string,
    tapPlan: SearchTapPlan,
    pool: "debit" | "keep" = "debit"
): void {
    const player = state.players.find((p) => p.id === playerId);
    if (!player) return;
    if (pool === "debit" && tapPlan.poolDraw) {
        debitPoolDraw(player, tapPlan.poolDraw);
    }
    // CR 605.1a / 118.3 (Breach probe) — a mana ability paid by SACRIFICING
    // its source (Black Lotus, Basal Thrull, the Mirage sac-lands, Lion's Eye
    // Diamond) puts the permanent in the GRAVEYARD; `tapSourceIntoPayment`
    // (`convex/game.ts`) does exactly that on the real path. This model used
    // to only set `isTapped`, so inside the tree the source sat tapped on the
    // battlefield forever and never reached the graveyard — which made every
    // graveyard-as-resource line structurally invisible to the search at ANY
    // depth, not merely beyond its horizon: a Black Lotus could never become
    // Underworld Breach escape fodder, so the Lotus loop that powers storm
    // could not be assembled. Guarded by the cheap printed-definition
    // prefilter, so an ordinary board of lands and {T} rocks pays one cached
    // lookup per tap and nothing else.
    const sacrificed: string[] = [];
    for (let i = 0; i < tapPlan.length; i++) {
        const tap = tapPlan[i];
        if (tap.abilityId) {
            const otherIdList = tap.tapOtherIds ?? [];
            for (let j = 0; j < otherIdList.length; j++) {
                const otherId = otherIdList[j];
                const other = player.battlefield.find((c) => c.id === otherId);
                if (other) other.isTapped = true;
            }
            // CR 605.1a — a {T} beside the tap-other leg (Springleaf Drum)
            // taps the source too, as `activateManaAbility` does.
            const source = player.battlefield.find(
                (c) => c.id === tap.cardInstanceId
            );
            if (
                source &&
                getEffectiveActivatedAbilities(source).some(
                    ({ ability }) =>
                        ability.id === tap.abilityId &&
                        isTapOtherTapManaAbilityCost(ability.cost)
                )
            ) {
                source.isTapped = true;
            }
            continue;
        }
        const src = player.battlefield.find((c) => c.id === tap.cardInstanceId);
        if (!src) continue;
        if (searchTapSacrificingAbility(state, player.id, src, tap)) {
            sacrificed.push(src.id);
            continue;
        }
        // CR 118.3 / 122.1 (issue #2712) — and the COUNTERS the activation
        // spends, for the same reason the sacrifice above is modelled: a
        // depletion land whose counters never move untaps next simulated turn
        // and taps again forever, so the search values a two-use land as a
        // permanent mana source. Read AFTER the sacrifice test, which asks
        // about the counters BEFORE this payment. Behind the same cheap
        // printed-definition prefilter, so an ordinary board pays one cached
        // lookup per tap.
        if (mayRemoveCountersForMana(src)) {
            const leg = manaTapCounterCost(
                src,
                player.id,
                manaGateBattlefields(state),
                tap.manaChoiceIndex
            );
            if (leg && canPayRemoveCounterCost(src, leg)) {
                payRemoveCounterCost(state, src, leg);
            }
        }
        // CR 701.43a / 602.1a (issue #3359) — and the EXERT leg, modelled for
        // exactly the reason the sacrifice and the counters above are: the
        // payment spends the source's NEXT UNTAP STEP, so a model that only
        // taps it has the land untapping next simulated turn and taps again
        // forever — the Bot reaching for the costed half of Arena of Glory at
        // no price at all. `tapSourceIntoPayment` (`convex/game.ts`) pays it
        // through `applyManaAbilityExertCost` for the ability the
        // `manaChoiceIndex` names, and `manaTapExertsSource` resolves that same
        // option list. Behind the same cheap printed-definition prefilter, so
        // an ordinary board pays one cached lookup per tap.
        if (
            mayExertForMana(src) &&
            manaTapExertsSource(
                src,
                player.id,
                manaGateBattlefields(state),
                tap.manaChoiceIndex
            )
        ) {
            payExertActivationCost(state, src);
        }
        // CR 702.177a — and the exhaust the activation spends, or the source
        // makes its once-only mana again every simulated turn.
        recordExhaust(
            src,
            manaTapExhaustAbility(
                src,
                player.id,
                manaGateBattlefields(state),
                tap.manaChoiceIndex
            )
        );
        src.isTapped = true;
    }
    // Moved after the loop so a plan naming the same source twice cannot make
    // the second lookup miss (the planner never emits one — see
    // `manaConverterParity.bot.test.ts` invariant B — but this model must not
    // depend on that).
    for (let i = 0; i < sacrificed.length; i++) {
        const id = sacrificed[i];
        moveCard(player, id, "battlefield", "graveyard");
    }
}

/** Spend the floating units a plan drew (CR 106.4), each from the bucket it
 *  came from. A stale plan — one applied to a world whose pool no longer holds
 *  the unit — debits what is there and nothing below zero: the plan is
 *  derived from the state it is applied to, so that is defence, not a model.
 *  A `restrictedMana` unit spent to zero is dropped, as the real payment
 *  leaves no empty bucket behind. */
function debitPoolDraw(
    player: GameState["players"][number],
    poolDraw: readonly PoolDrawUnit[]
): void {
    const pool = player.manaPool as Record<string, number>;
    let restrictedSpent = false;
    for (let i = 0; i < poolDraw.length; i++) {
        const unit = poolDraw[i];
        if (unit.restrictedIndex === undefined) {
            if ((pool[unit.color] ?? 0) > 0) pool[unit.color] -= 1;
            continue;
        }
        const bucket = player.restrictedMana?.[unit.restrictedIndex];
        if (bucket && bucket.color === unit.color && bucket.amount > 0) {
            bucket.amount -= 1;
            restrictedSpent = true;
        }
    }
    if (restrictedSpent && player.restrictedMana) {
        player.restrictedMana = player.restrictedMana.filter(
            (bucket) => bucket.amount > 0
        );
    }
}

/** The order a GENERIC mana leg drains the scratch pool in
 *  {@link searchCastManaSpent}: colourless first, then the colours in reverse
 *  WUBRG — deterministic, and never the reason a colour goes missing. */
const GENERIC_LEG_DRAIN_ORDER = [...MANA_COLORS].reverse();

/** CR 601.2h / 702.44a — the per-colour record of the mana a SEARCH cast
 *  spends, for the `StackItem.notedManaSpent` a `noteManaSpent` card reads
 *  back (Converge's `colorsSpentToCast`, Sunburst's counters, an "if {R}{R}
 *  was spent" condition). The real path takes a pool delta around
 *  `payCastManaCost`; this model never drains the pool coin-exact, so the
 *  record is rebuilt from the Move's tap plan instead.
 *
 *  MUST be called BEFORE `applyTapPlanInSearch`: a sacrificed source has left
 *  the battlefield after it, a depletion land's option list has changed, and
 *  the pool the shortfall below is drawn from has been debited.
 *
 *  Each entry is walked in plan order through a scratch pool, as the server
 *  walks the taps: the activation's own mana leg (Arena of Glory's `{R}`,
 *  Farrelite Priest's `{1}`) is paid out of what the earlier taps produced,
 *  then the option's yield is added. What the scratch pool holds at the end is
 *  what the spell was paid with. A plan's FLOATING-pool sources leave no
 *  entry (`gre/moves.ts`), so when the taps produced less than `printed` —
 *  the printed mana cost at the announced X — the shortfall is drawn from the
 *  caster's pool, colours the cost names first.
 *
 *  Coarse by design: a multi-mana source's surplus counts as spent; a cost
 *  reduction, delve or life-paid Phyrexian pips can make the shortfall
 *  over-draw the pool, and hybrid pips draw it in WUBRG order; an alternative
 *  cost passes no `printed` (its price is not the printed one), so it reads
 *  the taps alone. Colour presence and per-colour counts come from the sources
 *  the plan really taps; a read of the TOTAL (`$source.manaSpentOnCast`,
 *  CR 400.7d) is an estimate with every one of those errors, plus the
 *  restricted mana the shortfall never draws. */
export function searchCastManaSpent(
    state: GameState,
    playerId: string,
    tapPlan: readonly SearchTapPlanEntry[],
    printed?: { manaCost: ManaCost | undefined; chosenX?: number }
): Record<string, number> {
    const spent: Record<string, number> = {};
    const player = state.players.find((p) => p.id === playerId);
    if (!player) return spent;
    const battlefields = manaGateBattlefields(state);
    for (let i = 0; i < tapPlan.length; i++) {
        const tap = tapPlan[i];
        const src = player.battlefield.find((c) => c.id === tap.cardInstanceId);
        if (!src) continue;
        let yieldMana: ManaCost | undefined;
        let abilityId = tap.abilityId;
        if (abilityId) {
            const ability = getEffectiveActivatedAbilities(src).find(
                (a) => a.ability.id === abilityId
            )?.ability;
            yieldMana =
                ability?.manaChoices?.[tap.manaChoiceIndex ?? 0] ??
                ability?.manaProduced;
        } else {
            // A plan with no index taps a single-option source, so index 0 is
            // the option it names (`manaTapSacrificesSource`). `state` carries
            // the per-turn mana replacements (Deep Water), as on the server.
            const opt = getManaTapOptionsDetailed(
                src,
                player.id,
                battlefields,
                { requireTap: true },
                undefined,
                state
            )[tap.manaChoiceIndex ?? 0];
            yieldMana = opt?.mana;
            if (opt?.source.kind === "activated")
                abilityId = opt.source.abilityId;
        }
        const leg = abilityId
            ? getEffectiveActivatedAbilities(src).find(
                  (a) => a.ability.id === abilityId
              )?.ability.cost.mana
            : undefined;
        if (leg) drainManaLeg(spent, leg);
        const colorList = MANA_COLORS;
        for (let j = 0; j < colorList.length; j++) {
            const color = colorList[j];
            const n = yieldMana?.[color] ?? 0;
            if (n > 0) spent[color] = (spent[color] ?? 0) + n;
        }
    }
    if (printed) {
        let shortfall =
            stackManaValue(printed.manaCost, printed.chosenX) -
            MANA_COLORS.reduce((sum, c) => sum + (spent[c] ?? 0), 0);
        const pool = { ...player.manaPool } as Record<string, number>;
        const draw = (color: string, wanted: number) => {
            const n = Math.min(wanted, pool[color] ?? 0, shortfall);
            if (n <= 0) return;
            pool[color] -= n;
            spent[color] = (spent[color] ?? 0) + n;
            shortfall -= n;
        };
        const colorList2 = MANA_COLORS;
        for (let i = 0; i < colorList2.length; i++) {
            const color = colorList2[i];
            const pips = printed.manaCost?.[color];
            if (typeof pips === "number")
                draw(color, pips - (spent[color] ?? 0));
        }
        const colorList3 = MANA_COLORS;
        for (let i = 0; i < colorList3.length; i++) {
            const color = colorList3[i];
            draw(color, Infinity);
        }
    }
    return spent;
}

/** CR 601.2h — the per-colour record a SEARCH cast puts on its SPELL_CAST
 *  event (`SpellCastEvent.manaSpentToCastByColor`): what the plan's taps made
 *  plus the floating units it drew, each under its own colour. MUST be called
 *  BEFORE `applyTapPlanInSearch`, as {@link searchCastManaSpent}.
 *  Coarse as that one is: a multi-mana source's surplus counts as spent.
 *
 *  `undefined` when no permanent on the battlefield asks: resolving every
 *  tap's yield on every simulated cast is a cost only that question earns. */
export function searchCastManaSpentByColor(
    state: GameState,
    playerId: string,
    tapPlan: SearchTapPlan
): Record<string, number> | undefined {
    if (!battlefieldAsksColoredManaSpent(state)) return undefined;
    const spent = searchCastManaSpent(state, playerId, tapPlan);
    const poolDraw = tapPlan.poolDraw ?? [];
    for (let i = 0; i < poolDraw.length; i++) {
        const { color } = poolDraw[i];
        spent[color] = (spent[color] ?? 0) + 1;
    }
    return spent;
}

/** Whether any permanent's own trigger is gated on the coloured mana spent to
 *  cast a spell. Reads the condition the expander kept as data. */
function battlefieldAsksColoredManaSpent(state: GameState): boolean {
    for (let i = 0; i < state.players.length; i++) {
        const battlefield = state.players[i].battlefield;
        for (let j = 0; j < battlefield.length; j++) {
            const cardId = (battlefield[j].card as { id?: string }).id;
            const triggers = cardId
                ? tryGetDefinition(cardId)?.triggeredAbilities
                : undefined;
            if (triggers?.some((t) => asksColoredManaSpent(t.headCondition)))
                return true;
        }
    }
    return false;
}

function asksColoredManaSpent(
    condition: TriggerCondition | undefined
): boolean {
    if (condition === undefined) return false;
    if (condition.kind === "all-of" || condition.kind === "any-of")
        return condition.conditions.some(asksColoredManaSpent);
    return (
        condition.kind === "no-mana-spent-to-cast" && condition.colored === true
    );
}

/** Pay one mana ability's own mana leg out of the scratch pool
 *  {@link searchCastManaSpent} keeps: coloured pips from their colour, the
 *  generic part from {@link GENERIC_LEG_DRAIN_ORDER}. Best-effort — whatever
 *  the scratch pool cannot cover simply goes unpaid. */
function drainManaLeg(pool: Record<string, number>, leg: ManaCost): void {
    const take = (color: string, wanted: number): number => {
        const n = Math.min(wanted, pool[color] ?? 0);
        if (n > 0) pool[color] -= n;
        if (pool[color] === 0) delete pool[color];
        return Math.max(n, 0);
    };
    const colorList = MANA_COLORS;
    for (let i = 0; i < colorList.length; i++) {
        const color = colorList[i];
        const pips = leg[color];
        if (typeof pips === "number") take(color, pips);
    }
    let generic = (leg.generic ?? 0) + (typeof leg.X === "number" ? leg.X : 0);
    for (let i = 0; i < GENERIC_LEG_DRAIN_ORDER.length; i++) {
        const color = GENERIC_LEG_DRAIN_ORDER[i];
        if (generic <= 0) break;
        generic -= take(color, generic);
    }
}

/** {@link restrictedXManaOwedStamp} for a SEARCH cast, priced at the announced X
 *  under the board's CR 601.2f modifiers. Coarse like
 *  {@link searchCastManaSpent}: it does not model delve. */
export function searchRestrictedXManaOwedStamp(
    state: GameState,
    playerId: string,
    card: CardInstanceState,
    def: CardDefinition | null | undefined,
    chosenX: number | undefined
): { restrictedXManaOwed?: number } {
    if (!def?.noteManaSpent || !def.manaCost?.xSpendColors?.length) return {};
    const priced = normalizeManaCost(def.manaCost, { chosenX: chosenX ?? 0 });
    applyCostModifiers(
        priced,
        getCostModifiers(state, card, "spell", undefined, playerId)
    );
    return restrictedXManaOwedStamp(def, priced);
}

/** CR 608.2g — a may-pay accept's taps, for a sandbox that is about to run the
 *  real `applyMayPaySubmit`, which pays from the pool and throws when it cannot.
 *  The coarse tap above credits nothing, so the mana those sources would have
 *  made is floated here, one pip at a time and only until the cost is covered:
 *  the sandbox never ends up holding more than the payment consumes. */
export function applyMayPayTapPlanInSearch(
    state: GameState,
    playerId: string,
    tapPlan: SearchTapPlan | undefined
): void {
    if (!tapPlan || tapPlan.length === 0) return;
    // `keep`: `applyMayPaySubmit` spends the pool itself.
    applyTapPlanInSearch(state, playerId, tapPlan, "keep");
    const head = state.pendingChoices?.[0];
    const player = state.players.find((p) => p.id === playerId);
    if (!head?.cost || !player) return;
    const mana = normalizeMayPayCost(head.cost).mana;
    if (!mana) return;
    const owed = normalizeManaCost(mana);
    const pips = MANA_COLORS.flatMap((c) =>
        Array<string>(owed[c] ?? 0).fill(c)
    ).concat(
        normalizedHybridPips(owed).map(([first]) => first as string),
        Array<string>(owed.X ?? 0).fill("C")
    );
    const pool = player.manaPool as Record<string, number>;
    for (let i = 0; i < pips.length; i++) {
        const pip = pips[i];
        if (canPayMayPayCost(state, playerId, head.cost, head.manaRestriction))
            return;
        pool[pip] = (pool[pip] ?? 0) + 1;
    }
}
