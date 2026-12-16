// Decision-cost mana abilities as standalone Moves (issue #3990).
//
// A mana ability (CR 605.1a) whose cost gives up a CHOSEN permanent or card —
// "Sacrifice a creature: Add {C}{C}.", "{T}, Sacrifice a Forest: Add three
// mana…", "Discard a card: Add {B}." — is never funded by the cast planner:
// spending a creature or a card is a decision, never an auto-payment
// (`hasFilteredGiveUpCost`, `NEVER_AUTO_PAYABLE_COST_LEGS`). So the activation
// has to be a PLAY of its own, proposed for the search to value. This module
// is that proposal: one `activate-mana-ability` Move per option of such an
// ability, per victim the cost may name, carrying the picks the server asks
// for (`ActivationCostPicks`).
//
// The class is read off the cost, never off a card (ADR 0102): a non-stack
// ability with a filtered give-up leg, whose every other leg is one this module
// pays in the search. Any other leg fails closed — no Move.
//
// A Move is offered only when the mana has a SPENDER: a cast or activation the
// position does not offer now and does offer once the ability has been
// activated as often as its fodder allows. Mana empties at the end of the step
// (CR 106.4), so a conversion with nothing to buy only throws the fodder away;
// the doomed-source float (`doomedManaFloat.ts`) applies the same rule.
//
// Realised through `tapUntap` (`executor.ts`): the mutation resolves
// `manaChoiceIndex` against the same unified option list read here, parks the
// activation on the cost-pick window (`beginNonStackFilterCostActivation`,
// `convex/game.ts`), and the picks answer it.
//
// A LEAF beside `doomedManaFloat.ts`: the enumerator is handed in, so
// `moves.ts` imports this module without a cycle.

import type { ActivatedAbility, ManaCost } from "../../cards/types";
import type { CardInstanceState, GameState, PlayerState } from "../state";
import { discardToGraveyard } from "../state";
import { cloneGameState } from "../clone";
import { checkStateBasedActions } from "../sba";
import {
    getActivatedManaAbility,
    getFixedSacrificeManaAbility,
    getManaTapOptionRestriction,
    getManaTapOptionsDetailed,
    hasFilteredGiveUpCost,
    isTapLockedBySummoningSickness,
    manaGateBattlefields,
    manaGateStateView,
    primaryManaTapOptions,
    replaceProducedManaColor,
} from "../constants";
import { getEffectiveActivatedAbilities } from "../activatedAbilities";
import { activationPreconditionViolation } from "../activationPrecondition";
import { assertActivationTimingLegal } from "../activation";
import {
    activationSacrificePayment,
    enumerateActivationCostPicks,
    planActivationCostPicks,
    type ActivationCostPicks,
} from "../activationCostPicks";
import {
    applySacrificeSelection,
    isSacrificeSelectionComplete,
} from "../sacrificeChoice";
import { applyManaFloatInSearch, type ManaFloatMove } from "./doomedManaFloat";
// Type-only: erased at compile time, so `moves.ts` importing this module back
// is NOT a runtime import cycle.
import type { Move } from "../moves";

/** The standalone decision-cost activation: an `activate-mana-ability` Move
 *  that names its ability. */
export type DecisionCostManaMove = Extract<
    Move,
    { kind: "activate-mana-ability" }
> & { abilityId: string };

/** The enumerator, handed in by `moves.ts`. `noManaFloat` keeps the spender
 *  probe from re-opening this window on the position it is probing. */
export type DecisionCostEnumerator = (
    state: GameState,
    playerId: string,
    options: { noManaFloat: true }
) => Move[];

/** The cost legs this module pays in the search: the source's own {T} and the
 *  filtered give-up legs (CR 701.21a / 701.9a). Any other leg — a mana cost, a
 *  life payment, a counter — fails the ability closed. */
const PAID_LEGS: ReadonlySet<string> = new Set([
    "tap",
    "sacrificeFilter",
    "sacrificeFilterCount",
    "returnToHandFilter",
    "exileFilter",
    "discardFilter",
]);

/** CR 605.1a — a non-stack (mana) ability whose cost carries a
 *  filtered give-up leg, every leg of which this module pays. */
export function isDecisionCostManaAbility(ability: ActivatedAbility): boolean {
    if (ability.useStack) return false;
    if (!hasFilteredGiveUpCost(ability.cost)) return false;
    const legs = Object.entries(ability.cost);
    for (let i = 0; i < legs.length; i++) {
        const [key, value] = legs[i];
        if (value === undefined || value === false) continue;
        if (!PAID_LEGS.has(key)) return false;
    }
    return true;
}

/** One way to activate one decision-cost mana ability right now. */
type DecisionOption = {
    cardInstanceId: string;
    manaChoiceIndex?: number;
    ability: ActivatedAbility;
    mana: ManaCost;
};

/** CR 602.5 — the timing and restriction gates the mutation's park
 *  (`beginNonStackFilterCostActivation`) runs before cost lock, read through
 *  the same authorities so this window never offers what the server refuses. */
function activationIsLegalNow(
    state: GameState,
    player: PlayerState,
    perm: CardInstanceState,
    ability: ActivatedAbility
): boolean {
    if (
        ability.activationPhaseRestriction &&
        ability.activationPhaseRestriction.length > 0 &&
        !ability.activationPhaseRestriction.includes(state.phase)
    ) {
        return false;
    }
    try {
        assertActivationTimingLegal(state, perm, player.id, ability);
    } catch {
        return false;
    }
    if (activationPreconditionViolation(state, perm, ability) !== null) {
        return false;
    }
    // CR 302.6 — a {T} leg needs an untapped, non-summoning-sick source.
    if (ability.cost.tap) {
        if (perm.isTapped) return false;
        if (isTapLockedBySummoningSickness(perm)) return false;
    }
    // CR 601.2h via CR 602.2b — an unpayable cost can't be paid: no fodder,
    // no option (the server's `assertPermanentGiveUpCostAffordable` /
    // `assertDiscardFilterCostAffordable`).
    return planActivationCostPicks(state, player, perm, ability) !== null;
}

/** CR 605.1a — every option of `perm`'s decision-cost mana abilities, indexed
 *  exactly as `tapUntap` resolves `manaChoiceIndex`: the unified MANUAL option
 *  list (`getManaTapOptionsDetailed`, no `requireTap`). An option the mutation
 *  can reach only by an index carries one; a source that taps index-free
 *  resolves to its fixed ability, and an option that is not it is dropped. */
function decisionOptionsOf(
    state: GameState,
    player: PlayerState,
    perm: CardInstanceState
): DecisionOption[] {
    const entries = getEffectiveActivatedAbilities(perm);
    if (!entries.some(({ ability }) => isDecisionCostManaAbility(ability))) {
        return [];
    }
    const battlefields = manaGateBattlefields(state);
    const detailed = getManaTapOptionsDetailed(
        perm,
        player.id,
        battlefields,
        undefined,
        state.continuousEffects,
        state
    );
    if (detailed.length === 0) return [];
    // `manaTapNeedsChoice` (`convex/game.ts`): an index is read whenever 2+
    // primary options exist or the source's first mana ability is a chooser —
    // counted, as there, on the list read WITHOUT the per-turn replacements.
    const first = getActivatedManaAbility(perm, manaGateStateView(state));
    const needIndex =
        primaryManaTapOptions(
            getManaTapOptionsDetailed(
                perm,
                player.id,
                battlefields,
                undefined,
                state.continuousEffects
            )
        ).length >= 2 ||
        !!(
            first?.manaChoices ||
            first?.getManaChoices ||
            first?.manaColorSource
        );
    const indexFreeAbility = needIndex
        ? null
        : (getFixedSacrificeManaAbility(perm) ?? first);
    const options: DecisionOption[] = [];
    for (let index = 0; index < detailed.length; index++) {
        const opt = detailed[index];
        if (opt.source.kind !== "activated") continue;
        if (opt.sacrificesSource) continue;
        // CR 106.6 — restricted mana lands outside the fungible pool, which
        // the spender probe does not reason about.
        if (getManaTapOptionRestriction(perm, opt.source) !== null) continue;
        const abilityId = opt.source.abilityId;
        const ability = entries.find(
            ({ ability: a }) => a.id === abilityId
        )?.ability;
        if (!ability || !isDecisionCostManaAbility(ability)) continue;
        if (!needIndex && indexFreeAbility?.id !== ability.id) continue;
        if (!activationIsLegalNow(state, player, perm, ability)) continue;
        options.push({
            cardInstanceId: perm.id,
            ...(needIndex ? { manaChoiceIndex: index } : {}),
            ability,
            mana: opt.mana,
        });
    }
    return options;
}

function decisionOptionFor(
    state: GameState,
    player: PlayerState,
    move: DecisionCostManaMove
): { perm: CardInstanceState; option: DecisionOption } | null {
    const perm = player.battlefield.find((c) => c.id === move.cardInstanceId);
    if (!perm) return null;
    const option = decisionOptionsOf(state, player, perm).find(
        (o) =>
            o.ability.id === move.abilityId &&
            o.manaChoiceIndex === move.manaChoiceIndex
    );
    return option ? { perm, option } : null;
}

/** Search-side application of a decision-cost activation, the mutation's
 *  commit in order (`tryAutoCommitPendingActivation` on a
 *  `resolveWithoutStack` record): the source's {T}, the give-up legs — the
 *  victims the server auto-resolves plus the ones the move names, through
 *  `applySacrificeSelection`, and the named discards — then the option's mana
 *  credited to the pool through the controller's colour replacement (CR
 *  614.1a). A mana ability does not use the stack (CR 605.3b) and priority
 *  stays with the activator. Returns `false`, having changed nothing, when the
 *  option or its payment no longer exists. */
export function applyDecisionCostManaInSearch(
    state: GameState,
    playerId: string,
    move: DecisionCostManaMove
): boolean {
    const player = state.players.find((p) => p.id === playerId);
    if (!player) return false;
    const found = decisionOptionFor(state, player, move);
    if (!found) return false;
    return payAndCredit(
        state,
        player,
        found.perm,
        found.option,
        move.costPicks,
        true
    );
}

/** Pays `option`'s cost with `picks` and credits its mana. `payDiscards` is
 *  `false` only for the spender probe, which must not throw away the very card
 *  it is asking about (a discard leg's cheapest pick may be the spender). */
function payAndCredit(
    state: GameState,
    player: PlayerState,
    perm: CardInstanceState,
    option: DecisionOption,
    picks: ActivationCostPicks | undefined,
    payDiscards: boolean
): boolean {
    const { ability } = option;
    const payment = activationSacrificePayment(
        state,
        player,
        perm,
        ability,
        picks
    );
    if (payment && !isSacrificeSelectionComplete(payment)) return false;
    const discardIds = payDiscards ? (picks?.discardIds ?? []) : [];
    const discardCount = payDiscards
        ? (ability.cost.discardFilter?.count ?? 0)
        : 0;
    if (
        discardIds.length !== discardCount ||
        !discardIds.every((id) => player.hand.some((c) => c.id === id))
    ) {
        return false;
    }
    if (ability.cost.tap) perm.isTapped = true;
    if (payment) applySacrificeSelection(state, payment);
    for (let i = 0; i < discardIds.length; i++) {
        discardToGraveyard(state, player.id, discardIds[i], { kind: "cost" });
    }
    const credited = Object.entries(
        replaceProducedManaColor(state, player.id, option.mana)
    );
    for (let i = 0; i < credited.length; i++) {
        const [color, count] = credited[i];
        if (color !== "X" && typeof count === "number" && count > 0) {
            player.manaPool[color] = (player.manaPool[color] ?? 0) + count;
        }
    }
    return true;
}

/** The search's ONE applier for an `activate-mana-ability` Move, shared by
 *  both search appliers (`applyMoveForSearch`, `applyMoveInSearch`): a move
 *  naming its ability is a decision-cost activation, any other the
 *  doomed-source float. */
export function applyStandaloneManaInSearch(
    state: GameState,
    playerId: string,
    move: ManaFloatMove
): boolean {
    const abilityId = move.abilityId;
    return abilityId !== undefined
        ? applyDecisionCostManaInSearch(state, playerId, { ...move, abilityId })
        : applyManaFloatInSearch(state, playerId, move);
}

/** Issue #4460's forced-pass proof asks this before ruling a board out: does
 *  `player` hold any decision-cost mana option right now? `false` proves the
 *  window below offers nothing; `true` only sends the caller to the
 *  enumerator (the spender probe is not run here). */
export function hasDecisionCostManaOption(
    state: GameState,
    player: PlayerState
): boolean {
    return player.battlefield.some(
        (perm) => decisionOptionsOf(state, player, perm).length > 0
    );
}

/** Most activations the spender probe chains: one per piece of fodder, capped
 *  so a wide board of tokens costs a bounded probe. */
const MAX_PROBE_ACTIVATIONS = 8;

/** The spend set of a position: every cast and activation `playerId` could
 *  make there, keyed by what it acts with — and by the X it announces, since
 *  more mana buys a larger X (CR 107.3). */
function spendKeys(moves: readonly Move[]): Set<string> {
    const keys = new Set<string>();
    for (let i = 0; i < moves.length; i++) {
        const m = moves[i];
        if (m.kind === "cast-spell") {
            keys.add(
                `cast:${m.cardInstanceId}:${m.castFromZone ?? "hand"}:${m.chosenX ?? ""}`
            );
        } else if (m.kind === "activate-ability") {
            keys.add(
                `ability:${m.cardInstanceId}:${m.abilityId}:${m.chosenX ?? ""}`
            );
        } else if (m.kind === "activate-granted-ability") {
            keys.add(`grant:${m.grantedAbilityInstanceId}:${m.abilityId}`);
        }
    }
    return keys;
}

/** The option activated as often as its fodder allows (default picks each
 *  time), on a clone. A discard leg is budgeted, never paid: the hand keeps at
 *  least one card, so the probe can still find a spender in it. `null` when not
 *  even the first activation applies. */
function floodedWith(
    state: GameState,
    playerId: string,
    option: DecisionOption
): GameState | null {
    const probe = cloneGameState(state);
    const discardCount = option.ability.cost.discardFilter?.count ?? 0;
    let discardBudget =
        (probe.players.find((p) => p.id === playerId)?.hand.length ?? 0) - 1;
    let applied = 0;
    for (let i = 0; i < MAX_PROBE_ACTIVATIONS; i++) {
        const player = probe.players.find((p) => p.id === playerId);
        if (!player) break;
        const found = decisionOptionFor(probe, player, {
            kind: "activate-mana-ability",
            cardInstanceId: option.cardInstanceId,
            abilityId: option.ability.id,
            ...(option.manaChoiceIndex !== undefined
                ? { manaChoiceIndex: option.manaChoiceIndex }
                : {}),
        });
        if (!found) break;
        if (discardCount > 0) {
            if (discardBudget < discardCount) break;
            discardBudget -= discardCount;
        }
        const picks = planActivationCostPicks(
            probe,
            player,
            found.perm,
            found.option.ability
        );
        if (picks === null) break;
        if (
            !payAndCredit(probe, player, found.perm, found.option, picks, false)
        ) {
            break;
        }
        applied++;
        checkStateBasedActions(probe);
    }
    return applied > 0 ? probe : null;
}

/** CR 605.3a / 106.4 — the decision-cost activations open to `player` now:
 *  one per option of each such ability, per victim the cost may name
 *  (`enumerateActivationCostPicks`), kept only when the option's mana has a
 *  spender. `baseline` is the move list the position already offers. Empty
 *  without priority, and on every board with no such ability. */
export function enumerateDecisionCostManaMoves(
    state: GameState,
    player: PlayerState,
    baseline: readonly Move[],
    enumerate: DecisionCostEnumerator
): DecisionCostManaMove[] {
    if (state.priorityPlayerId !== player.id) return [];
    const options = player.battlefield.flatMap((perm) =>
        decisionOptionsOf(state, player, perm)
    );
    if (options.length === 0) return [];
    const before = spendKeys(baseline);
    const moves: DecisionCostManaMove[] = [];
    for (let i = 0; i < options.length; i++) {
        const option = options[i];
        const flooded = floodedWith(state, player.id, option);
        if (!flooded) continue;
        const after = spendKeys(
            enumerate(flooded, player.id, { noManaFloat: true })
        );
        let hasSpender = false;
        // oxlint-disable-next-line tolaria/no-for-of -- a Set with an early exit, which forEach cannot take (issue #10126)
        for (const key of after) {
            if (!before.has(key)) {
                hasSpender = true;
                break;
            }
        }
        if (!hasSpender) continue;
        const perm = player.battlefield.find(
            (c) => c.id === option.cardInstanceId
        );
        if (!perm) continue;
        const variants: (ActivationCostPicks | undefined)[] =
            enumerateActivationCostPicks(state, player, perm, option.ability);
        for (let j = 0; j < variants.length; j++) {
            const picks = variants[j];
            moves.push({
                kind: "activate-mana-ability",
                cardInstanceId: option.cardInstanceId,
                abilityId: option.ability.id,
                ...(option.manaChoiceIndex !== undefined
                    ? { manaChoiceIndex: option.manaChoiceIndex }
                    : {}),
                ...(picks && Object.keys(picks).length > 0
                    ? { costPicks: picks }
                    : {}),
            });
        }
    }
    return moves;
}
