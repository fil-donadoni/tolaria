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
// The same window offers a mana ability that needs PRIORITY ("Activate only
// as an instant", CR 602.5e): no payment plan names one, since a cost is paid
// while nobody has priority. Its cost is paid whole — the source's {T}, the
// source itself, the whole hand — and its spender is also looked for past the
// top of the stack: the mana floats through that resolution (CR 106.4), and a
// spell that replaces the hand draws cards the position cannot show yet, so
// every card left in the library counts as one it may draw. An ability whose
// mana only its script knows (an "unless any player pays" land) is probed
// through that script, each color it offers and nobody paying.
//
// A LEAF beside `doomedManaFloat.ts`: the enumerator is handed in, so
// `moves.ts` imports this module without a cycle.

import type { ActivatedAbility, ManaCost } from "../../cards/types";
import type { CardInstanceState, GameState, PlayerState } from "../state";
import {
    discardToGraveyard,
    emitPermanentTapped,
    payDiscardAtRandomCost,
    processPendingActionTriggers,
    removePermanentTo,
    resolveTopOfStack,
} from "../state";
import { cloneGameState } from "../clone";
import { checkStateBasedActions } from "../sba";
import {
    getActivatedManaAbility,
    getFixedSacrificeManaAbility,
    getManaTapOptionRestriction,
    getManaTapOptionsDetailed,
    hasFilteredGiveUpCost,
    isScriptedTapManaAbility,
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
import {
    buildActivatedAbilityStackItem,
    recordActivation,
} from "../activationCommit";
import {
    applyMayPaySubmit,
    applyPendingChoiceSubmit,
} from "../pendingChoiceSubmit";
import {
    applyManaFloatInSearch,
    settledTopOfStack,
    type ForcedChoiceAnswerer,
    type ManaFloatMove,
} from "./doomedManaFloat";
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

/** The cost legs a mana ability that needs priority may carry here: the
 *  source's {T}, the sacrifice of the source itself (CR 701.21a), and the
 *  whole hand discarded (CR 701.9a). */
const PRIORITY_ONLY_LEGS: ReadonlySet<string> = new Set([
    "tap",
    "sacrifice",
    "discardAtRandom",
]);

/** CR 602.5e / 605.3a — a non-stack (mana) ability activatable only while its
 *  controller has priority, so never by a payment plan, whose every cost leg
 *  this module pays. */
export function isPriorityOnlyManaAbility(ability: ActivatedAbility): boolean {
    if (ability.useStack || ability.instantSpeedOnly !== true) return false;
    const legs = Object.entries(ability.cost);
    for (let i = 0; i < legs.length; i++) {
        const [key, value] = legs[i];
        if (value === undefined || value === false) continue;
        if (!PRIORITY_ONLY_LEGS.has(key)) return false;
    }
    return true;
}

function isStandaloneManaAbility(ability: ActivatedAbility): boolean {
    return (
        isDecisionCostManaAbility(ability) || isPriorityOnlyManaAbility(ability)
    );
}

/** One way to activate one standalone mana ability right now. `mana` is the
 *  option's output; absent on a `scripted` one, whose script adds it. */
type DecisionOption = {
    cardInstanceId: string;
    manaChoiceIndex?: number;
    ability: ActivatedAbility;
    mana?: ManaCost;
    scripted?: true;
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
    // No fodder needs no gate here: the option list itself drops a filtered
    // give-up option the board cannot pay (`permanentGiveUpCostLegs`).
    return true;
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
    if (!entries.some(({ ability }) => isStandaloneManaAbility(ability))) {
        return [];
    }
    // CR 605.1a — a {T} ability whose mana only its script knows has no tap
    // option: `activateManaAbility` names it by id and resolves the script.
    const options: DecisionOption[] = [];
    for (let i = 0; i < entries.length; i++) {
        const { ability } = entries[i];
        if (
            isPriorityOnlyManaAbility(ability) &&
            isScriptedTapManaAbility(ability) &&
            activationIsLegalNow(state, player, perm, ability)
        ) {
            options.push({
                cardInstanceId: perm.id,
                ability,
                scripted: true,
            });
        }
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
    if (detailed.length === 0) return options;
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
        : (getFixedSacrificeManaAbility(perm, manaGateStateView(state)) ??
          first);
    for (let index = 0; index < detailed.length; index++) {
        const opt = detailed[index];
        if (opt.source.kind !== "activated") continue;
        // CR 106.6 — restricted mana lands outside the fungible pool, which
        // the spender probe does not reason about.
        if (getManaTapOptionRestriction(perm, opt.source) !== null) continue;
        const abilityId = opt.source.abilityId;
        const ability = entries.find(
            ({ ability: a }) => a.id === abilityId
        )?.ability;
        if (!ability || !isStandaloneManaAbility(ability)) continue;
        // A decision-cost option keeps its source; one that needs priority
        // may give it up, the whole of its cost paid here.
        if (opt.sacrificesSource && !isPriorityOnlyManaAbility(ability)) {
            continue;
        }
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
            o.manaChoiceIndex === move.manaChoiceIndex &&
            o.scripted === move.scripted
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
    if (isPriorityOnlyManaAbility(found.option.ability)) {
        activatePriorityOnly(state, player, found.perm, found.option);
        return true;
    }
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
    if (!option.mana) return false;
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

/** CR 605.3b — a mana ability that needs priority, activated as
 *  `tapUntap` / `activateManaAbility` (`convex/game.ts`) activate it. A tap
 *  option: the source given up or tapped, the option's mana credited through
 *  the colour replacement (CR 614.1a), then the hand discarded (CR 701.9a). A
 *  scripted one: the source tapped for good and the script resolved at once
 *  off the stack (CR 605.3b), parking on what it asks — the asked player then
 *  holds priority to answer. The triggers either queued go on the stack after
 *  (CR 603.3). */
function activatePriorityOnly(
    state: GameState,
    player: PlayerState,
    perm: CardInstanceState,
    option: DecisionOption
): void {
    const { ability } = option;
    if (option.scripted) {
        perm.isTapped = true;
        perm.manaCommitted = true;
        state.stack.push(
            buildActivatedAbilityStackItem(perm, {
                castById: player.id,
                abilityId: ability.id,
            })
        );
        recordActivation(state, perm, ability.id, true);
        const suspended = resolveTopOfStack(state) === null;
        const asked = state.pendingChoices?.[0];
        if (suspended && asked) {
            state.priorityPlayerId = asked.playerId;
            return;
        }
        processPendingActionTriggers(state);
        return;
    }
    const produced = replaceProducedManaColor(
        state,
        player.id,
        option.mana ?? {}
    );
    const credited = Object.entries(produced);
    // CR 605.1a — "tapped for mana", as `tapUntap` emits it before any
    // sacrifice moves the source.
    emitPermanentTapped(state, perm, true, produced);
    if (ability.cost.sacrifice) {
        removePermanentTo(state, perm.id, "graveyard", "sacrifice");
    } else if (ability.cost.tap) {
        perm.isTapped = true;
    }
    for (let i = 0; i < credited.length; i++) {
        const [color, count] = credited[i];
        if (color !== "X" && typeof count === "number" && count > 0) {
            player.manaPool[color] = (player.manaPool[color] ?? 0) + count;
        }
    }
    if (ability.cost.discardAtRandom) {
        payDiscardAtRandomCost(state, player.id, ability.cost.discardAtRandom);
    }
    processPendingActionTriggers(state);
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

/** True iff `after` holds a key `before` lacks. */
function addsSpend(before: Set<string>, after: Set<string>): boolean {
    // oxlint-disable-next-line tolaria/no-for-of -- a Set with an early exit, which forEach cannot take (issue #10126)
    for (const key of after) if (!before.has(key)) return true;
    return false;
}

/** The spend set of `probe` asked with `playerId` holding priority — the
 *  question is what THIS player could pay for (CR 117.3b hands priority to the
 *  active player after a resolution). */
function spendOf(
    probe: GameState,
    playerId: string,
    enumerate: DecisionCostEnumerator
): Set<string> {
    probe.priorityPlayerId = playerId;
    return spendKeys(enumerate(probe, playerId, { noManaFloat: true }));
}

/** Most answers a scripted probe gives before it fails closed. */
const MAX_SCRIPT_ANSWERS = 8;

/** Every position a priority-only activation of `option` can leave on a
 *  clone. A tap option leaves one. A scripted one is driven through what its
 *  script asks: each option of its controller's pick (CR 608.2d), every
 *  payment declined (CR 118.12a, the mana added); any other ask fails that
 *  branch closed. */
function priorityOnlyOutcomes(
    state: GameState,
    playerId: string,
    option: DecisionOption
): GameState[] {
    const probe = cloneGameState(state);
    const player = probe.players.find((p) => p.id === playerId);
    const perm = player?.battlefield.find(
        (c) => c.id === option.cardInstanceId
    );
    if (!player || !perm) return [];
    try {
        activatePriorityOnly(probe, player, perm, option);
    } catch {
        return [];
    }
    const settled: GameState[] = [];
    let open: GameState[] = [probe];
    for (
        let round = 0;
        round < MAX_SCRIPT_ANSWERS && open.length > 0;
        round++
    ) {
        const next: GameState[] = [];
        for (let i = 0; i < open.length; i++) {
            const at = open[i];
            const head = at.pendingChoices?.[0];
            if (!head) {
                settled.push(at);
                continue;
            }
            try {
                if (head.kind === "may-pay") {
                    applyMayPaySubmit(at, {
                        playerId: head.playerId,
                        accept: false,
                    });
                    next.push(at);
                } else if (
                    head.kind === "option-pick" &&
                    head.playerId === playerId
                ) {
                    const picks = head.options ?? [];
                    for (let j = 0; j < picks.length; j++) {
                        const branch = cloneGameState(at);
                        const asked = branch.pendingChoices![0];
                        applyPendingChoiceSubmit(branch, {
                            playerId: asked.playerId,
                            stackItemId: asked.stackItemId,
                            step: asked.step,
                            choiceId: asked.choiceId,
                            cardInstanceIds: [picks[j].id],
                        });
                        next.push(branch);
                    }
                }
            } catch {
                // An answer the resolver refuses: that branch fails closed.
            }
        }
        open = next;
    }
    return settled.filter((s) => !s.gameOver);
}

/** `probe` with one card of each definition left in `playerId`'s library put
 *  in its hand: the cards a resolution that drew may have drawn instead. */
function withUndrawnInHand(probe: GameState, playerId: string): GameState {
    const player = probe.players.find((p) => p.id === playerId);
    if (!player) return probe;
    const seen = new Set<string>();
    const handIds = new Set(player.hand.map((c) => c.id));
    for (let i = 0; i < player.library.length; i++) {
        const card = player.library[i];
        const defId = (card.card as { id?: string }).id ?? card.id;
        if (seen.has(defId) || handIds.has(card.id)) continue;
        seen.add(defId);
        player.hand.push({ ...card, zone: "hand" });
    }
    player.library = player.library.filter(
        (c) => !player.hand.some((h) => h.id === c.id)
    );
    return probe;
}

/** CR 106.4 / 608.2 — the top of the stack settled on `probe`, read as its
 *  spend set; a resolution that drew for `playerId` puts every card it may
 *  have drawn in the hand first. `null` when it does not settle. */
function settledSpend(
    probe: GameState,
    playerId: string,
    libraryBefore: number,
    enumerate: DecisionCostEnumerator,
    forcedAnswer: ForcedChoiceAnswerer
): Set<string> | null {
    const settled = settledTopOfStack(probe, playerId, forcedAnswer);
    if (!settled) return null;
    const library =
        settled.players.find((p) => p.id === playerId)?.library.length ?? 0;
    return spendOf(
        library < libraryBefore
            ? withUndrawnInHand(settled, playerId)
            : settled,
        playerId,
        enumerate
    );
}

/** CR 602.5e / 605.3a / 106.4 — whether a priority-only option's mana has a
 *  spender: now, against `before`, or once the top of the stack has resolved,
 *  against the same resolution without it (`settledBaseline`). */
function priorityOnlyHasSpender(
    state: GameState,
    playerId: string,
    option: DecisionOption,
    before: Set<string>,
    settledBaseline: () => Set<string> | null,
    enumerate: DecisionCostEnumerator,
    forcedAnswer: ForcedChoiceAnswerer
): boolean {
    const outcomes = priorityOnlyOutcomes(state, playerId, option);
    const libraryBefore =
        state.players.find((p) => p.id === playerId)?.library.length ?? 0;
    for (let i = 0; i < outcomes.length; i++) {
        const outcome = outcomes[i];
        if (addsSpend(before, spendOf(outcome, playerId, enumerate))) {
            return true;
        }
        if (state.stack.length === 0) continue;
        const baseline = settledBaseline();
        if (!baseline) continue;
        const after = settledSpend(
            outcome,
            playerId,
            libraryBefore,
            enumerate,
            forcedAnswer
        );
        if (after && addsSpend(baseline, after)) return true;
    }
    return false;
}

/** CR 605.3a / 106.4 — the standalone mana activations open to `player` now:
 *  one per option of each decision-cost ability, per victim the cost may name
 *  (`enumerateActivationCostPicks`), and one per option of each ability that
 *  needs priority (CR 602.5e) — kept only when the option's mana has a
 *  spender. `baseline` is the move list the position already offers. Empty
 *  without priority, and on every board with no such ability. */
export function enumerateDecisionCostManaMoves(
    state: GameState,
    player: PlayerState,
    baseline: readonly Move[],
    enumerate: DecisionCostEnumerator,
    forcedAnswer: ForcedChoiceAnswerer
): DecisionCostManaMove[] {
    if (state.priorityPlayerId !== player.id) return [];
    const options = player.battlefield.flatMap((perm) =>
        decisionOptionsOf(state, player, perm)
    );
    if (options.length === 0) return [];
    const before = spendKeys(baseline);
    // The top of the stack resolved without any activation, read once.
    let settled: Set<string> | null | undefined;
    const settledBaseline = () => {
        if (settled === undefined) {
            settled = settledSpend(
                state,
                player.id,
                player.library.length,
                enumerate,
                forcedAnswer
            );
        }
        return settled;
    };
    const moves: DecisionCostManaMove[] = [];
    for (let i = 0; i < options.length; i++) {
        const option = options[i];
        if (isPriorityOnlyManaAbility(option.ability)) {
            if (
                priorityOnlyHasSpender(
                    state,
                    player.id,
                    option,
                    before,
                    settledBaseline,
                    enumerate,
                    forcedAnswer
                )
            ) {
                moves.push({
                    kind: "activate-mana-ability",
                    cardInstanceId: option.cardInstanceId,
                    abilityId: option.ability.id,
                    ...(option.manaChoiceIndex !== undefined
                        ? { manaChoiceIndex: option.manaChoiceIndex }
                        : {}),
                    ...(option.scripted ? { scripted: true as const } : {}),
                });
            }
            continue;
        }
        const flooded = floodedWith(state, player.id, option);
        if (!flooded) continue;
        const after = spendKeys(
            enumerate(flooded, player.id, { noManaFloat: true })
        );
        if (!addsSpend(before, after)) continue;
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
