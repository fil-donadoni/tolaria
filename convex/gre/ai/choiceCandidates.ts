// Choice-node candidate generation (PRD #1423, issue #1425) — the contract every
// choice kind plugs into when a live `PendingChoice` becomes an in-tree ISMCTS
// decision node.
//
// The contract, per choice kind:
//
//   candidates(state, choice) -> ChoiceCandidate[]
//
// three properties, all load-bearing:
//
//  1. SELF-PRUNING. The generator never enumerates a combinatorial answer space.
//     A `may-pay` whose sacrifice leg is a THRESHOLD (`{ minTotalPower }`,
//     CR 118 — Phyrexian Dreadnought) has an exponential number of satisfying
//     subsets; the generator emits a handful of policy-derived victim sets, not
//     all of them. This is the crux lesson of the #1258 spike.
//  2. STABLE IDENTITY KEYS. A candidate's `key` is derived from card DEFINITION
//     identity and choice semantics — never from a per-world instance id. ISMCTS
//     re-determinizes the hidden world every iteration, so an instance-id key
//     would split one decision's statistics across worlds and the node would
//     never accumulate. The search always applies the CURRENT world's move for
//     the selected key, so the id inside the move is always fresh — on descent
//     (`iterate`) AND at the final root pick (`rootMoveFor`/`selectRootMove`),
//     which re-resolves the winning key against the ROOT world before returning
//     it. Both are in `search.ts`.
//  3. BOUNDED OPENING. `choiceCandidates` returns the TOP-K by prior. There is
//     NO progressive widening (it barely fires at 400–1200 iterations, PRD
//     #1423); a pruned top-K is the containment mechanism.
//
// Ships the YES/NO family as the first generator: `may-pay` (CR 117.3a / 118.4),
// `land-entry-tapped` (CR 614.12 / ADR 0051) and `draw-replacement`
// (CR 614 / ADR 0061), then the modal `option-pick` (issue #1428) and
// `search-library` (CR 701.23 fetchlands / tutors, issue #1429). Later tranches
// register here against this same contract.

import { abilitySourceKey, isOffBoardSourceId } from "../damageSourceIdentity";
import { SECRET_NUMBER_SAMPLE_MAX } from "../numberBinding";
import { choiceStackItem } from "../choiceStackItem";
import { matchesPermanentFilter } from "../../cards/filters";
import { canAddCategorizedPick } from "../categorizedPick";
import { canAddDistinctPick } from "../distinctPick";
import { effectivePermanentView } from "../permanentView";
import type {
    CardInstanceState,
    GameState,
    ManaRestriction,
    PendingChoice,
    PlayerState,
} from "../state";
import {
    canPayMayPayCost,
    getMayPayDiscardCandidateIds,
    getMayPayGraveyardCandidateIds,
    getMayPaySacrificeCandidateIds,
    getPendingChoiceMax,
    getPendingChoiceMin,
    getPlayer,
    isStacklessEntryPark,
    mayPayDiscardChoiceRequired,
    mayPayHandAutoSelection,
    mayPayHandLegCount,
    mayPaySacrificeChoiceRequired,
    mayPaySacrificeThreshold,
    normalizeManaCost,
    normalizeMayPayCost,
} from "../state";
import { beginLayer7Pass, getEffectivePower, getEffectivePT } from "../layers";
import { instanceManaValue } from "../paymentPicks";
import { tryGetDefinition } from "../../cards";
import {
    graveyardTopReadTypes,
    type ReaderBoard,
} from "./graveyardPositionReaders";
import type { LibraryDestination, PendingChoiceKind } from "../types";
// VALUE import from `moves.ts`, which imports `choiceCandidates` back (issue
// #2983). The cycle is deliberate and safe: both bindings are hoisted function
// DECLARATIONS referenced only at call time — neither module body touches the
// other's exports while it initialises — and it buys the property that matters
// far more than an acyclic graph here, namely that a madness / rebound cast
// candidate is built by the SAME enumerator (and therefore the same
// `castRawManaCost` authority) every other cast in the tree comes from. The
// alternative was a THIRD hand-rolled reimplementation of "build a cast from a
// zone", and the codebase already carries two (issue #2473).
import {
    enumerateCastMoves,
    enumerateMoves,
    planManaPayment,
    type ManaTap,
    type Move,
} from "../moves";
import { respondToShortcutOnState } from "../shortcut";
import { exileCastPermitted } from "../castCost";
import { getLegalActions } from "../rules";
import { isCreature, isLand, isSpellStackItem } from "../constants";
import {
    asEntersDiscardPays,
    isLandDropOpen,
    LAND_LIGHT_LANDS_IN_PLAY,
} from "./asEntersDiscard";
import { applyMayPaySubmit, isLegalNamedCard } from "../pendingChoiceSubmit";
import { cloneGameState } from "../clone";
import { knownLibraryIndices } from "../libraryKnownRuns";
import {
    computeLibraryTopLookedAtPlayers,
    computeLibraryTopRevealedPlayers,
} from "../libraryReveal";
import {
    nameDugFromOwnLibrary,
    nameSoughtInHandOf,
    type NameSeekingBoard,
} from "./handSoughtName";
import {
    nameLockScopeForHead,
    rankNameLockName,
    type NameLockBoard,
} from "./nameLockRanking";
import { isFaceDownExile } from "../faceDown";
import {
    choosePermanentsPlayerIds,
    eligibleZonePickCards,
} from "../zonePickEligibility";
import {
    PLAYER_COUNTER_IS_RESOURCE,
    readPlayerCounters,
} from "../playerCounters";
import { cardValueById } from "../cardValue";
import {
    targetKey,
    numberChoiceRange,
    spendableManaTotal,
    mayPayUnitIsEligible,
} from "../state";
import { getEffectiveActivatedAbilities } from "../activatedAbilities";
import { boardCensusFor } from "../manaAvailability";
import type { Color, MayPayCost } from "../../cards/types";
import { PLAYER_COUNTER_KINDS } from "../../cards/types";
import {
    getChoicePriorGeneration,
    priorFor,
    type ChoiceCandidateHint,
} from "./choicePriors";
import { pruneTapDominatedAnswers } from "./dominance";
import {
    contextAwareGroundingForChoice,
    graveyardRecursionAccessFor,
    libraryTargetWorth,
    permanentWorth,
    prospectiveCardWorth,
    sacrificeGoesFirst,
    sacrificeRankWorths,
    scriptOpValueOf,
} from "./candidateValue";
import {
    choiceFindDestination,
    choiceFindDestinationWhenPaid,
    choicePicksADiscard,
    choicePicksAnImposedExile,
    choicePicksOnlyMoved,
    declineLosesGame,
    mayPayGuardsOnlyALibrarySearch,
    searchFindDestination,
} from "./searchDestination";
import { DEFAULT_EVAL_WEIGHTS } from "./evalWeights";
import { pileOrders, rankPile } from "./libraryPile";
import { PILE_LABELS } from "./nonZoneChoiceCandidates";
import { findPermanent } from "../lookup";
import { findTriggeredAbility } from "../copy";
import { offeredModeLists } from "../modeSelection";
import { rankModeListsByScriptValue } from "./cardScriptValue";
import { canPayMiracleCost } from "../miracle";
import { cardValue, handLatentLens } from "../evaluate";
import { withLatentLens } from "./grounding";
import { landTypeCanMatter } from "./futileShield";

/** One opened branch of a choice node. */
export type ChoiceCandidate = {
    /** Stable identity of the DECISION this candidate represents — the tree key.
     *  Identical across determinizations for the same semantic answer. */
    key: string;
    /** The move that plays this answer IN THE CURRENT WORLD (instance ids are
     *  world-local and must be re-read every iteration). */
    move: Move;
    /** Ordering score from the `priorFor` seam. Bias only, never legality. */
    prior: number;
    /** Structural facts the prior seam reads (what the candidate gives up). */
    hint?: ChoiceCandidateHint;
};

/** A per-kind generator. Emits candidates WITHOUT priors (the registry attaches
 *  them) and must be self-pruning: the returned list is already the small,
 *  policy-derived answer set for the kind. Pure. */
export type ChoiceCandidateGenerator = (
    state: GameState,
    choice: PendingChoice
) => Omit<ChoiceCandidate, "prior">[];

/** Branches a pile that becomes the whole library opens (`libraryPile.ts`):
 *  the best-ranked pile and its nearest variants. Each opens one more branch
 *  per depth of its winning card, so a wide set spends the budget between
 *  piles that differ in a card the win does not need. */
const PILE_CANDIDATES = 2;

/** Maximum branches a choice node opens. Bounded opening replaces progressive
 *  widening (PRD #1423): with a self-pruning generator the realistic candidate
 *  count is 2–4, so K is a safety ceiling, not the usual binding constraint. */
export const CHOICE_TOP_K = 8;

/** Enumeration ceiling for a MULTI-pick `option-pick` (issue #2467). A choice
 *  taking `n` of `N` options has `C(N, n)` legal answers; the tree only ever
 *  opens `CHOICE_TOP_K` of them, so enumerating the whole lattice before
 *  scoring is pure waste. Set to 4x `CHOICE_TOP_K` so the prior seam still has
 *  a real field to rank (Illusionary Terrain's C(5, 2) = 10 fits entirely). */
export const OPTION_PICK_COMBO_CAP = CHOICE_TOP_K * 4;

// ---------------------------------------------------------------------------
// Stable identity
// ---------------------------------------------------------------------------

/** Stable identity of a card instance: its DEFINITION id (equivalently its card
 *  name — one per definition), never the per-world instance id. Falls back to an
 *  inlined fixture name, then to a constant so a key is always well-formed. */
export function stableCardIdentity(card: CardInstanceState): string {
    const defId = (card.card as { id?: string }).id;
    if (defId) return tryGetDefinition(defId)?.name ?? defId;
    return (card.card as { name?: string }).name ?? "unknown-card";
}

/** Stable identity of a SET of instances: a sorted multiset of card identities
 *  ("Grizzly Bears x2 | Mox Ruby"). Order-independent and copy-count aware, so
 *  two determinizations that pick the same cards produce the same key. */
export function stableSetIdentity(cards: CardInstanceState[]): string {
    const counts = new Map<string, number>();
    for (let i = 0; i < cards.length; i++) {
        const c = cards[i];
        const id = stableCardIdentity(c);
        counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    return [...counts.entries()]
        .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
        .map(([id, n]) => (n > 1 ? `${id} x${n}` : id))
        .join(" | ");
}

// ---------------------------------------------------------------------------
// Yes/no family
// ---------------------------------------------------------------------------

function instancesById(
    cards: CardInstanceState[],
    ids: string[]
): CardInstanceState[] {
    const wanted = new Set(ids);
    return cards.filter((c) => wanted.has(c.id));
}

/** Greedily take permanents until their summed EFFECTIVE power reaches
 *  `threshold` (CR 118). `order` decides the policy: `"fewest-bodies"` takes the
 *  highest-power first (mirrors `brain.ts`'s `thresholdSacrifice`);
 *  `"cheapest"` takes the least valuable first (keeps the best creature at the
 *  cost of more bodies). Returns null when the set never reaches the threshold. */
function thresholdPick(
    state: GameState,
    candidates: CardInstanceState[],
    threshold: number,
    order: "fewest-bodies" | "cheapest"
): CardInstanceState[] | null {
    const sorted = candidates
        .slice()
        .sort((a, b) =>
            order === "fewest-bodies"
                ? getEffectivePower(state, b) - getEffectivePower(state, a)
                : permanentWorth(state, a) - permanentWorth(state, b)
        );
    const picked: CardInstanceState[] = [];
    let total = 0;
    for (let i = 0; i < sorted.length; i++) {
        const c = sorted[i];
        if (total >= threshold) break;
        picked.push(c);
        total += getEffectivePower(state, c);
    }
    return total >= threshold && picked.length > 0 ? picked : null;
}

/** CR 608.2g — "if an effect gives a player the option to pay mana, they may
 *  activate mana abilities before taking that action". The taps an accept owes:
 *  none when the pool already covers the cost, `null` when no tap can make it
 *  payable (a short non-mana leg, or a mana leg this board cannot produce). */
function mayPayTapPlan(
    state: GameState,
    playerId: string,
    cost: MayPayCost,
    manaRestriction: ManaRestriction | undefined
): ManaTap[] | null {
    if (canPayMayPayCost(state, playerId, cost, manaRestriction)) return [];
    const { mana, ...otherLegs } = normalizeMayPayCost(cost);
    if (!mana) return null;
    if (!canPayMayPayCost(state, playerId, otherLegs, manaRestriction)) {
        return null;
    }
    return planManaPayment(
        state,
        getPlayer(state, playerId),
        normalizeManaCost(mana)
    );
}

/** `may-pay` (CR 117.3a / 118.4): decline, plus the accept variants the cost's
 *  legs admit. Self-pruning — an unaffordable cost yields the decline only, and
 *  a threshold sacrifice leg yields at most two policy picks (fewest bodies /
 *  cheapest material), never the subset lattice. */
const mayPayAnswers: ChoiceCandidateGenerator = (state, choice) => {
    const out: Omit<ChoiceCandidate, "prior">[] = [
        { key: "may-pay:no", move: { kind: "may-pay", accept: false } },
    ];
    const playerId = choice.playerId;
    const cost = choice.cost;

    // A cost-less "you may …" (CR 117.3a) — accepting costs nothing.
    if (!cost) {
        out.push({
            key: "may-pay:yes",
            move: { kind: "may-pay", accept: true },
            hint: {},
        });
        return out;
    }
    const tapPlan = mayPayTapPlan(
        state,
        playerId,
        cost,
        choice.manaRestriction
    );
    if (tapPlan === null) return out;
    const taps = tapPlan.length > 0 ? { tapPlan } : {};

    const norm = normalizeMayPayCost(cost);
    const lifePaid = norm.life ?? 0;
    const player = getPlayer(state, playerId);

    // CR 701.21a / 400.7 — the PERMANENT leg, when it admits a real choice
    // (a `"return"` leg always does — ADR 0079).
    const sacrificeSets: CardInstanceState[][] = [];
    if (mayPaySacrificeChoiceRequired(state, playerId, cost)) {
        const victims = instancesById(
            player.battlefield,
            getMayPaySacrificeCandidateIds(state, playerId, cost)
        );
        const threshold = mayPaySacrificeThreshold(cost);
        if (threshold !== undefined) {
            // CR 118 threshold mode (Phyrexian Dreadnought): two policy picks.
            const orderList = ["fewest-bodies", "cheapest"] as const;
            for (let i = 0; i < orderList.length; i++) {
                const order = orderList[i];
                const pick = thresholdPick(state, victims, threshold, order);
                if (pick) sacrificeSets.push(pick);
            }
        } else {
            // Fixed cardinal: give up the least valuable permanents (brain.ts
            // picks worst-first for the same reason).
            const count = norm.permanent!.count as number;
            const worstFirst = victims
                .slice()
                .sort(
                    (a, b) =>
                        permanentWorth(state, a) - permanentWorth(state, b)
                );
            if (worstFirst.length >= count) {
                sacrificeSets.push(worstFirst.slice(0, count));
            }
        }
        // No legal victim set → the accept leg cannot be paid; decline only.
        if (sacrificeSets.length === 0) return out;
    }

    // CR 701.9 / 118.3 (issue #899) — the discard leg, when it admits a choice.
    let discardSet: CardInstanceState[] | null = null;
    if (mayPayDiscardChoiceRequired(state, playerId, cost)) {
        const cards = instancesById(
            player.hand,
            getMayPayDiscardCandidateIds(state, playerId, cost)
        );
        const count = mayPayHandLegCount(cost);
        const worstFirst = cards
            .slice()
            .sort(
                (a, b) =>
                    prospectiveCardWorth(state, a) -
                    prospectiveCardWorth(state, b)
            );
        if (worstFirst.length < count) return out;
        // CR 118.9 — worst-first is a PREFERENCE, not the pick: the leg's
        // per-requirement filters decide what is legal, so route the ordering
        // through the shared assignment the submit boundary validates against.
        const chosenIds = mayPayHandAutoSelection(
            state,
            playerId,
            cost,
            worstFirst.map((c) => c.id)
        );
        if (chosenIds.length < count) return out;
        discardSet = instancesById(player.hand, chosenIds);
    }

    // CR 118.3 / 118.12 — the graveyard leg is always a pick (never
    // auto-resolved). Returned cards are GAINED, so the policy takes the MOST
    // valuable; exiled cards are GIVEN UP, so it takes the LEAST. One
    // candidate, the single ranked set; affordability above guarantees `count`
    // exist.
    let graveyardSet: CardInstanceState[] | undefined;
    if (norm.graveyard) {
        const cards = instancesById(
            player.graveyard,
            getMayPayGraveyardCandidateIds(state, playerId, cost)
        );
        const sign = norm.graveyard.action === "return" ? 1 : -1;
        const ranked = cards
            .slice()
            .sort(
                (a, b) =>
                    sign *
                    (prospectiveCardWorth(state, b) -
                        prospectiveCardWorth(state, a))
            );
        if (ranked.length < norm.graveyard.count) return out;
        graveyardSet = ranked.slice(0, norm.graveyard.count);
    }
    const graveyardIds = graveyardSet?.map((c) => c.id);

    const discardIds = discardSet?.map((c) => c.id);
    const discardKey =
        (discardSet ? `|discard=${stableSetIdentity(discardSet)}` : "") +
        (graveyardSet ? `|graveyard=${stableSetIdentity(graveyardSet)}` : "");
    const discardWorth = (discardSet ?? []).reduce(
        (s, c) => s + prospectiveCardWorth(state, c),
        0
    );

    if (sacrificeSets.length === 0) {
        out.push({
            key: `may-pay:yes${discardKey}`,
            move: {
                kind: "may-pay",
                accept: true,
                ...taps,
                ...(discardIds ? { discardIds } : {}),
                ...(graveyardIds ? { graveyardIds } : {}),
            },
            hint: { materialGivenUp: discardWorth, lifePaid },
        });
        return out;
    }

    const seen = new Set<string>();
    for (let i = 0; i < sacrificeSets.length; i++) {
        const set = sacrificeSets[i];
        const key = `may-pay:yes|sac=${stableSetIdentity(set)}${discardKey}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({
            key,
            move: {
                kind: "may-pay",
                accept: true,
                ...taps,
                sacrificeIds: set.map((c) => c.id),
                ...(discardIds ? { discardIds } : {}),
                ...(graveyardIds ? { graveyardIds } : {}),
            },
            hint: {
                materialGivenUp:
                    set.reduce((s, c) => s + permanentWorth(state, c), 0) +
                    discardWorth,
                lifePaid,
            },
        });
    }
    return out;
};

/** `may-pay`'s answers, without the decline where it is DOMINATED: an accept
 *  is payable and declining loses the game for the decliner
 *  (`declineLosesGame`, CR 104.3e — the Pact cycle's upkeep). ISMCTS backs the
 *  MEAN of a choice node's children up to the move that raised it, so every
 *  visit spent on the losing decline drags the cast that scheduled the payment
 *  below `pass` — the dilution `failToFindIsDominated` removes from a library
 *  search, on the same terms. Search-side only: the decline stays LEGAL, the
 *  engine still accepts it, and a human is still offered it. */
const mayPayCandidates: ChoiceCandidateGenerator = (state, choice) => {
    const out = mayPayAnswers(state, choice);
    return out.length > 1 &&
        (declineLosesGame(state, choice) ||
            declineForgoesADominatedFind(state, choice))
        ? out.filter((c) => c.key !== "may-pay:no")
        : out;
};

/** Whether declining the cost-less `may-pay` `choice` forgoes nothing but a
 *  library search whose empty answer is dominated (CR 701.23b,
 *  {@link failToFindIsDominated}) — "you may search your library for a Goblin
 *  card, reveal it, put it into your hand, then shuffle".
 *
 *  The decline is that empty answer by another route: the may-pay guards only
 *  the search ({@link mayPayGuardsOnlyALibrarySearch}), so declining differs
 *  from finding nothing by the shuffle alone (CR 701.24a). The shuffle costs
 *  the decliner only an order they know, so a library holding any position the
 *  decliner knows keeps the decline. Otherwise the accept is applied through
 *  the real resolver on a copy, and the search it raises is asked the same
 *  question the `search-library` node asks itself. Left in, the decline splits
 *  the visits of a pure gain, and the root reads the two as tied within
 *  `outcomeEps`, settled on the subtree margin's noise.
 *
 *  Search-side only, like `declineLosesGame`: the decline stays legal. */
function declineForgoesADominatedFind(
    state: GameState,
    choice: PendingChoice
): boolean {
    const head = state.pendingChoices?.[0];
    if (
        head?.choiceId !== choice.choiceId ||
        head.stackItemId !== choice.stackItemId
    ) {
        return false;
    }
    if (!mayPayGuardsOnlyALibrarySearch(state, choice)) return false;
    const decliner = getPlayer(state, choice.playerId);
    const topKnown =
        computeLibraryTopRevealedPlayers(state).has(decliner.id) ||
        computeLibraryTopLookedAtPlayers(state).has(decliner.id);
    if (knownLibraryIndices(decliner.library, decliner.id, topKnown).length) {
        return false;
    }
    const probe = cloneGameState(state);
    try {
        applyMayPaySubmit(probe, { playerId: choice.playerId, accept: true });
    } catch {
        return false;
    }
    const raised = probe.pendingChoices?.[0];
    if (
        raised?.kind !== "search-library" ||
        raised.stackItemId !== choice.stackItemId ||
        raised.playerId !== choice.playerId
    ) {
        return false;
    }
    return searchFailToFindIsDominated(probe, raised);
}

/** `number-pick` (CR 107.1c / 107.3f, issues #1701 / #1421): a NUMERIC
 *  nomination — "pay any amount of mana", "you may pay {X}", "choose a
 *  number". The answer space is the whole
 *  live range, which for a paying nomination is `0 … spendable pool` and can
 *  be a dozen values on a real board, so the generator is self-pruning by
 *  construction: it emits the two ENDS (nominate nothing — which IS the
 *  decline, CR 107.3f — and nominate everything affordable) plus the smallest
 *  real payments and the midpoint.
 *
 *  That shape is not arbitrary. The two printed families put their whole value
 *  at opposite ends of the range: a count-scaled consequence (Decree of
 *  Justice's X Soldiers) is monotone, so the MAX is the only interesting
 *  answer, while a CAPPED one (Power Leak / Errant Minion prevent at most 2 of
 *  2 damage) is worthless above its cap, and the cap is small. A generator
 *  that emitted only the ends would answer the second family by overpaying its
 *  entire pool; one that emitted the whole range would open `CHOICE_TOP_K`
 *  arbitrary branches and rank them on rollout noise. The small values plus
 *  both ends cover both families in at most five branches.
 *
 *  `numberChoiceRange` is the single authority on the bounds — the same one
 *  `applyNumberChoiceSubmit` validates against and the client's stepper
 *  renders — so every candidate is legal by construction, never by luck. The
 *  one thing it does NOT supply is a searchable ceiling for the OPEN bare
 *  nomination (issue #1421), whose legal range runs to the engine cap;
 *  {@link openNominationSearchCeiling} bounds the SEARCH there without
 *  narrowing what the player may legally answer. */
/** The ceiling the SEARCH uses for an OPEN-ENDED nomination (CR 107.1c, issue
 *  #1421). `numberChoiceRange` bounds such a nomination only by the engine cap
 *  `MAX_CHOSEN_NUMBER` — a range no generator should enumerate or bisect, and
 *  whose midpoint is a branch no line of play distinguishes.
 *
 *  The bound is read off the BOARD instead: the shipped shape of an open
 *  nomination compares the answer against a mana value (Void's "destroy all
 *  artifacts and creatures with mana value equal to that number… discards all
 *  nonland cards with mana value equal to the number"), so the highest mana
 *  value anywhere the number can bite is the largest answer that changes
 *  anything. Above it every nomination is game-observably identical, and the
 *  bound moves with the position rather than being a second magic constant.
 *
 *  EVERY player's battlefield and EVERY player's hand, not just the chooser's.
 *  The hidden-information rule inside ISMCTS is not "what does this seat know"
 *  — the state handed to a generator is the DETERMINIZED one, a sampled member
 *  of the information set, and reading it is the whole design (the same reason
 *  the opponent's battlefield is fair game). Narrowing to the chooser's own
 *  hand would make the search blind to exactly the half of Void that names a
 *  target player.
 *
 *  Never applied to an AUTHORED or PAYING ceiling: a paying nomination's bound
 *  is its pool and an authored `max` is the card's own text — both are real
 *  bounds the search must respect as given. */
function openNominationSearchCeiling(state: GameState): number {
    let highest = 0;
    const playerList = state.players;
    for (let i = 0; i < playerList.length; i++) {
        const player = playerList[i];
        const cardList = player.battlefield;
        for (let j = 0; j < cardList.length; j++) {
            const card = cardList[j];
            highest = Math.max(highest, instanceManaValue(card));
        }
        const cardList2 = player.hand;
        for (let j = 0; j < cardList2.length; j++) {
            const card = cardList2[j];
            highest = Math.max(highest, instanceManaValue(card));
        }
    }
    return highest;
}

/** CR 608.2g (issue #3569) — the payer view a PAYING nomination's ceiling is
 *  read against: the live pool PLUS the mana the payer's untapped sources
 *  could still make. "If an effect gives a player the option to pay mana, they
 *  may activate mana abilities before taking that action", and the live engine
 *  opens exactly that window (`isManaPaymentChoiceWindow`, `gre/state.ts`), so
 *  the pool alone is not the ceiling — it is only the part already banked.
 *
 *  It matters because CR 500.5 / 106.4 empty the pool at the end of every step
 *  and phase: at the moment a cycled trigger or an upkeep trigger asks the
 *  question the pool is empty BY RULE, so a ceiling of `spendableManaTotal`
 *  alone makes 0 the Bot's only legal answer on every board, forever.
 *
 *  Expressed as a PAYER VIEW rather than as an arithmetic ceiling on purpose:
 *  `numberChoiceRange` stays the single authority that decides between an
 *  authored `numberMax`, the payer's resources and the engine cap, and this
 *  function only widens what "the payer's resources" means inside the window.
 *  A second copy of `spendableManaTotal`'s rule here is exactly the drift that
 *  would offer an amount the submit then refuses.
 *
 *  The extra units are banked as COLOURLESS because the payment is a generic
 *  leg — CR 107.4b: "generic mana in costs can be paid with any type of
 *  mana" — which is the same reason `spendableManaTotal` may sum the pool at
 *  all; and `boardCensusFor` is the pool-free half of the census, so nothing
 *  is counted twice.
 *
 *  The per-candidate plan below is NOT a sufficient backstop for an
 *  over-stated ceiling, which is why {@link manaWindowSources} narrows the
 *  board first: `planManaPayment` is as blind to CR 106.6 restriction as this
 *  census is, so the two AGREE on a payment the submit validator refuses. */
function manaWindowPayerView(
    state: GameState,
    payer: PlayerState
): Pick<PlayerState, "manaPool" | "restrictedMana"> {
    const potential = boardCensusFor(state, payer).now.length;
    if (potential === 0) return payer;
    return {
        manaPool: { ...payer.manaPool, C: (payer.manaPool.C ?? 0) + potential },
        ...(payer.restrictedMana
            ? { restrictedMana: payer.restrictedMana }
            : {}),
    };
}

/** CR 106.6 (issue #3569 review) — does any mana `card` can make land in the
 *  PARALLEL restricted pool under a restriction this nomination may not spend?
 *
 *  Read off the EFFECTIVE abilities rather than the printed ones, so a granted
 *  restricted mana ability is seen too, and answered by the same authority the
 *  submit validator's own ceiling uses (`mayPayUnitIsEligible`, `gre/state.ts`
 *  — the one `spendableManaTotal` calls for each floating unit). */
function makesIneligibleRestrictedMana(
    card: CardInstanceState,
    restriction: ManaRestriction | undefined
): boolean {
    const entryList = getEffectiveActivatedAbilities(card);
    for (let i = 0; i < entryList.length; i++) {
        const entry = entryList[i];
        const declared = entry.ability.manaRestriction;
        if (
            declared !== undefined &&
            !mayPayUnitIsEligible(
                { color: "C", amount: 1, restriction: declared },
                restriction
            )
        ) {
            return true;
        }
    }
    return false;
}

/** CR 106.6 / 608.2g (issue #3569 review) — `state` and `payer` narrowed to
 *  the sources this window may actually spend, for BOTH the ceiling above and
 *  the per-candidate plan below, so the two cannot disagree.
 *
 *  Mishra's Workshop is the shipped shape that forces it: its `{T}: Add
 *  {C}{C}{C}` declares `manaRestriction: "artifact-spell"`, so the mana it
 *  makes floats in `restrictedMana` and `spendableManaTotal` — the authority
 *  `applyNumberChoiceSubmit` re-derives the range from — does not count it for
 *  a nomination with no matching restriction. Neither `boardManaCensus` nor
 *  `planManaPayment` models a restriction, so left alone they agree on a
 *  three-mana nomination the server then refuses: measured, the live Bot taps
 *  the Workshop for nothing and eats an error out of the window, while inside
 *  the search it "pays" three and over-values the whole line.
 *
 *  Excluded WHOLE-PERMANENT and fail-closed: a source with both an eligible
 *  and an ineligible realisation (Delighted Halfling's plain `{T}: Add {C}`
 *  beside its legendary-spell mana) is dropped with them, costing at most one
 *  unit of ceiling. The other direction — crediting a unit the submit refuses
 *  — is the one that freezes a window (ADR 0047), and choosing per-realisation
 *  would mean a second copy of the census's own option folding here. */
function manaWindowSources(
    state: GameState,
    payer: PlayerState,
    restriction: ManaRestriction | undefined
): { state: GameState; payer: PlayerState } {
    const usable = payer.battlefield.filter(
        (c) => !makesIneligibleRestrictedMana(c, restriction)
    );
    if (usable.length === payer.battlefield.length) return { state, payer };
    const narrowed: PlayerState = { ...payer, battlefield: usable };
    return {
        // SHALLOW: only the payer's entry is replaced, so every board-dependent
        // `canActivate` the census and the planner run still sees the real
        // opponent board (`manaGateBattlefields`).
        state: {
            ...state,
            players: state.players.map((p) =>
                p.id === payer.id ? narrowed : p
            ),
        },
        payer: narrowed,
    };
}

const numberPickCandidates: ChoiceCandidateGenerator = (state, choice) => {
    if (choice.bidding) return biddingCandidates(choice);
    const truePayer = state.players.find((p) => p.id === choice.playerId);
    // CR 608.2g / 106.6 (issue #3569) — a PAYING nomination may be preceded by
    // mana abilities, so its ceiling is the pool plus what the untapped
    // sources ELIGIBLE for this payment could still make. One narrowing, used
    // by both the ceiling and every plan below. A bare nomination spends
    // nothing and opens no window.
    const window =
        truePayer && choice.paysMana
            ? manaWindowSources(state, truePayer, choice.manaRestriction)
            : { state, payer: truePayer };
    const payer = window.payer;
    const rangePayer =
        payer && choice.paysMana
            ? manaWindowPayerView(window.state, payer)
            : payer;
    const { min, max: legalMax } = numberChoiceRange(choice, rangePayer);
    // CR 107.1c (issue #1421) — an OPEN nomination (no authored ceiling, no
    // payment) is legal up to the engine cap and searchable only to a
    // board-derived one. `Math.min` with the legal max is what keeps every
    // candidate inside the LEGAL range by construction, which is the property
    // that matters: a generator that emitted an illegal amount would have the
    // submit refuse it and freeze the window (ADR 0047).
    const isOpen = choice.numberMax === undefined && !choice.paysMana;
    const max = isOpen
        ? Math.min(
              legalMax,
              Math.max(
                  min,
                  openNominationSearchCeiling(state),
                  // A hidden number is played against another player's: the
                  // range must reach past every one a world samples for them.
                  choice.secretAnswer ? SECRET_NUMBER_SAMPLE_MAX + 1 : 0
              )
          )
        : legalMax;
    const wanted = [min, min + 1, min + 2, Math.floor((min + max) / 2), max];
    const out: Omit<ChoiceCandidate, "prior">[] = [];
    const seen = new Set<number>();
    // CR 106.6 — what the pool alone already covers, by the SAME authority the
    // submit validator's ceiling is built from. An amount at or below it needs
    // no taps at all, so the move is emitted in its pre-issue-#3569 shape and
    // every pre-existing (pre-floated) position keeps a byte-identical answer.
    const fromPool =
        payer && choice.paysMana
            ? spendableManaTotal(payer, choice.manaRestriction)
            : Number.POSITIVE_INFINITY;
    for (let i = 0; i < wanted.length; i++) {
        const amount = wanted[i];
        if (amount < min || amount > max || seen.has(amount)) continue;
        seen.add(amount);
        // CR 608.2g — the taps that fund the shortfall, planned by the SAME
        // planner every other mana payment in the tree rides on. `null` is a
        // shortfall this board cannot actually make (a ceiling the payer view
        // above over-stated), and the candidate is dropped rather than offered
        // — the submit would refuse it and the window would freeze (ADR 0047).
        let tapPlan: ManaTap[] = [];
        if (amount > fromPool) {
            const planned = planManaPayment(window.state, payer!, {
                X: amount,
            });
            if (planned === null) continue;
            tapPlan = planned;
        }
        out.push({
            key: `number-pick:${amount}`,
            move: {
                kind: "number-choice",
                amount,
                ...(tapPlan.length > 0 ? { tapPlan } : {}),
            },
            // No `hint`: the shared prior seam reads material and life, and a
            // nomination pays neither. A `manaPaid` hint plus a cheap-first
            // prior was written and removed at review — the two shipped
            // families want opposite ends of the range, so there is no
            // direction to bias without a discriminating blade pair
            // (`.claude/rules/bot-development.md`). The candidates open flat.
        });
    }
    return out;
};

/** A bid in a life bidding (`bidLife`, issue #15477): let the high bid stand
 *  (the floor) or top it by one. A bid above that is only more life at stake
 *  for the same outcome — the rival answers one top as well as the next, so a
 *  larger one decides nothing a one-point top does not. Both stay inside
 *  `numberChoiceRange`, the authority the submit re-validates against. */
function biddingCandidates(
    choice: PendingChoice
): Omit<ChoiceCandidate, "prior">[] {
    const { min, max } = numberChoiceRange(choice, undefined);
    const out: Omit<ChoiceCandidate, "prior">[] = [
        {
            key: `number-pick:${min}`,
            move: { kind: "number-choice", amount: min },
        },
    ];
    if (min + 1 <= max)
        out.push({
            key: `number-pick:${min + 1}`,
            move: { kind: "number-choice", amount: min + 1 },
        });
    return out;
}

/** `land-entry-tapped` (CR 614.12 / ADR 0051, shock lands): pay to enter
 *  untapped, or decline and enter tapped. Both answers are always legal; the
 *  accept is pruned when the cost is unaffordable. */
const landEntryCandidates: ChoiceCandidateGenerator = (state, choice) => {
    const out: Omit<ChoiceCandidate, "prior">[] = [
        { key: "land-entry:no", move: { kind: "land-entry", accept: false } },
    ];
    if (
        choice.cost &&
        canPayMayPayCost(state, choice.playerId, choice.cost, undefined)
    ) {
        out.push({
            key: "land-entry:yes",
            move: { kind: "land-entry", accept: true },
            hint: { lifePaid: normalizeMayPayCost(choice.cost).life ?? 0 },
        });
    }
    return out;
};

/** `draw-replacement` (CR 614 / ADR 0061, Zur's Weirding): pay the life to bin
 *  the revealed card, or decline and let them draw it. */
const drawReplacementCandidates: ChoiceCandidateGenerator = (state, choice) => {
    const out: Omit<ChoiceCandidate, "prior">[] = [
        {
            key: "draw-replacement:no",
            move: { kind: "draw-replacement", accept: false },
        },
    ];
    if (
        choice.cost &&
        canPayMayPayCost(state, choice.playerId, choice.cost, undefined)
    ) {
        out.push({
            key: "draw-replacement:yes",
            move: { kind: "draw-replacement", accept: true },
            hint: { lifePaid: normalizeMayPayCost(choice.cost).life ?? 0 },
        });
    }
    return out;
};

/** `replacement-order` (CR 616.1, ADR 0190): one candidate per offered effect,
 *  in the offered order. Search values them — each resumes the suspended
 *  resolution or combat damage step with that effect applied first, so the
 *  life gained, the damage dealt or the shield spent is what decides — and the
 *  choice is never left unanswered: every option is legal by construction. */
const replacementOrderCandidates: ChoiceCandidateGenerator = (_state, choice) =>
    (choice.options ?? []).map((o) => ({
        key: `replacement-order:${o.id}`,
        move: { kind: "replacement-order", optionId: o.id },
    }));

/** `miracle-reveal` (CR 702.94a): reveal the just-drawn card for its miracle
 *  ability, or keep it hidden. The policy is the brief's, and it is ONE
 *  candidate, never a searched pair: reveal IFF the Bot intends to cast —
 *  the miracle cost is payable now (`canPayMiracleCost`, the same auto-tap
 *  plan the linked trigger's cast pays through) AND the cast is worth
 *  something to it (`miracleCastWorthIt`). Otherwise decline, which is also
 *  what keeps the card hidden: a reveal that is never followed by a cast
 *  only hands the opponent information. */
const miracleRevealCandidates: ChoiceCandidateGenerator = (state, choice) => {
    const card = choice.cardInstanceId
        ? getPlayer(state, choice.playerId).hand.find(
              (c) => c.id === choice.cardInstanceId
          )
        : undefined;
    const reveal =
        card !== undefined &&
        canPayMiracleCost(state, choice.playerId, card) &&
        miracleCastWorthIt(state, choice.playerId, card);
    return [
        {
            key: reveal ? "miracle-reveal:yes" : "miracle-reveal:no",
            move: { kind: "miracle-reveal", reveal },
        },
    ];
};

/** Whether casting `card` now is worth something to `playerId`: a creature
 *  card always is (a body for its miracle cost), any other card when its
 *  spell script values positive on THIS board — the hand term's own lens
 *  (`handLatentLens`, attached through `withLatentLens`), so a mass bounce is
 *  worth casting only when it takes more from the opponent than from the
 *  caster. */
function miracleCastWorthIt(
    state: GameState,
    playerId: string,
    card: CardInstanceState
): boolean {
    const def = tryGetDefinition((card.card as { id?: string }).id ?? "");
    if (!def) return false;
    if ((def.types ?? []).includes("Creature")) return true;
    const base = contextAwareGroundingForChoice(state, playerId);
    const lens = handLatentLens(state, playerId, card);
    const value = scriptOpValueOf(
        card,
        lens ? withLatentLens(base, lens) : base
    );
    return value !== undefined && value.points > 0;
}

// ---------------------------------------------------------------------------
// Random reveal (coin flip / future dice) — degenerate acknowledge
// ---------------------------------------------------------------------------

/** `random-reveal` (CR 705.2, ADR 0023): a coin-flip/dice-roll reveal is a
 *  DEGENERATE single-candidate choice node — the outcome was already drawn
 *  from the seeded PRNG and persisted on the choice when it was raised
 *  (`requestCoinFlip`); the chooser makes NO real decision, only
 *  acknowledges so resolution resumes past the animated reveal. Before this
 *  generator existed the kind had NO registry entry, so `decidingPlayer`
 *  returned null on a pending random-reveal and every playout crossing a
 *  coin-flip/reveal line halted and leaf-scored mid-resolution (issue
 *  #1511, the exact pathology PRD #1423 exists to remove). Registering the
 *  degenerate ack here lets the search descend past the reveal with the
 *  already-determinized outcome, exactly like every other choice kind. */
const randomRevealAckCandidates: ChoiceCandidateGenerator = (
    _state,
    choice
) => [
    {
        key: "random-reveal:ack",
        move: {
            kind: "random-reveal-ack",
            stackItemId: choice.stackItemId,
            choiceId: choice.choiceId,
        },
    },
];

// ---------------------------------------------------------------------------
// Modal "choose one" (option-pick)
// ---------------------------------------------------------------------------

/** `option-pick` (CR 700.2 / 601.2b modal spells, CR 614.12 / 701.x "as it
 *  enters, choose …" body picks): one candidate per author-supplied option.
 *  Unlike the yes/no family this generator does no legality pruning of its
 *  own — every option on `choice.options` was already validated legal when
 *  `requestOptionChoice` (the `optionChoice` Op, issue #849) built the list,
 *  and the submit-time allow-list check
 *  (`applyPendingChoiceSubmit`/`pendingChoiceSubmit.ts`) is the single source
 *  of truth for that. Each option's `id` is the mode's author-supplied
 *  semantic id (or, when omitted, its position as a string) — fixed by the
 *  card's DEFINITION, so it is already a STABLE key across determinizations
 *  with no extra derivation needed (unlike `may-pay`'s victim sets, which must
 *  be re-keyed off card identity because the raw ids are per-world instances).
 *
 *  CARDINALITY (issue #2467). The generator emits SUBMITTABLE answers, so it
 *  reads `count` rather than assuming 1: `applyPendingChoiceSubmit` rejects
 *  anything shorter than `getPendingChoiceMin` outright. Illusionary Terrain's
 *  as-enters `{ kind: "subtypes", count: 2 }` is the first `option-pick` in the
 *  engine with min > 1, and one-id-per-option made EVERY move the search
 *  enumerated at that node illegal — `applyMoveInSearch` throws uncaught in
 *  both rollout and tree descent. For min ≤ 1 (every modal spell, every
 *  as-enters `body`/`mode`/`payLife`) the emitted set is unchanged: one
 *  candidate per option.
 *
 *  BOUNDING. A modal spell's natural mode count (2–5) sits under
 *  `CHOICE_TOP_K`, but an as-enters `payLife` offers `life + 1` options (21 at
 *  20 life) and a min-2 pick over N options is C(N, 2) — so the claim that
 *  bounding here is a no-op is no longer true. `choiceCandidates` truncates to
 *  `CHOICE_TOP_K` after scoring, which keeps the TREE bounded; this generator
 *  additionally caps its own combination ENUMERATION at
 *  {@link OPTION_PICK_COMBO_CAP} so the multi-pick branch can never blow up
 *  the pre-scoring pass on a wide option list. */
const optionPickCandidates: ChoiceCandidateGenerator = (state, choice) => {
    const options = choice.options ?? [];
    if (options.length === 0) return [];
    const min = Math.max(0, getPendingChoiceMin(choice.count));
    const max = Math.min(getPendingChoiceMax(choice.count), options.length);
    if (max < 1) return [];
    // The SMALLEST legal answer: picking beyond `min` is never forced, and the
    // subset lattice above it is exactly the explosion `search-library` avoids.
    const pick = Math.min(Math.max(min, 1), max);
    // issue #2306 (review finding 1) — a PROTECTION-colour-mode option
    // (`option.protectionColor`, set by the `optionChoice` interpreter Op only
    // when the mode structurally grants "protection from <colour>" —
    // `gre/effects/interpreter.ts`'s `modeProtectionColor`) is the structural
    // hint the prior seam needs to score the pick against the opponent's
    // observed colours. Deliberately NOT `option.color`: that field is a UI
    // RENDERING tag set by BOTH `protectionColorModes` (dodge a colour) AND
    // `colorChoiceModes`/`COLOR_OPTIONS` ("become a colour" — a different,
    // sometimes opposite, intent that issue #2306 explicitly puts out of
    // scope) — keying on the bare tag steered the latter family backwards
    // (measured: it picked the opponent's BEST-shown colour for a
    // dodge-a-colour effect, worse than the arbitrary pick it replaced).
    // Meaningful only for a SINGLE-option candidate: a multi-pick combo has no
    // one colour to report, and no shipped colour choice has `min > 1` today.
    const colorModeOf = (ids: string[]): Color | undefined =>
        ids.length === 1
            ? options.find((o) => o.id === ids[0])?.protectionColor
            : undefined;
    // CR 205.3m (issue #2710) — the creature type an as-enters `subtypes`
    // option names (`PendingChoice.options[].subtype`), threaded exactly as
    // `colorMode` is. Meaningful only for a SINGLE-option candidate: a
    // multi-pick combo (Illusionary Terrain's ordered pair) names two types
    // and has no one type to report, so it falls back to the flat prior the
    // pair pick already had.
    const subtypeModeOf = (ids: string[]): string | undefined =>
        ids.length === 1
            ? options.find((o) => o.id === ids[0])?.subtype
            : undefined;
    const toCandidate = (ids: string[]) => {
        const colorMode = colorModeOf(ids);
        const subtypeMode = subtypeModeOf(ids);
        return {
            // Keyed by KIND as well as option id (issue #2461) — the same
            // generator now serves the announce-time `trigger-mode` choice
            // (CR 603.3c), and two kinds sharing an option id must not
            // collide on one key.
            key: `${choice.kind}:${ids.join("+")}`,
            move: {
                kind: "resolution-choice" as const,
                stackItemId: choice.stackItemId,
                step: choice.step,
                choiceId: choice.choiceId,
                cardInstanceIds: ids,
            },
            ...(colorMode !== undefined || subtypeMode !== undefined
                ? {
                      hint: {
                          ...(colorMode !== undefined ? { colorMode } : {}),
                          ...(subtypeMode !== undefined ? { subtypeMode } : {}),
                      },
                  }
                : {}),
        };
    };
    // CR 700.2 — a modal trigger announcing several modes: every list the
    // announcement accepts (repeats and ranges included, which the walk below
    // cannot express), best-valued first so `CHOICE_TOP_K` keeps the strongest
    // lines rather than the ones whose modes are printed first.
    if (
        choice.kind === "trigger-mode" &&
        getPendingChoiceMax(choice.count) > 1
    ) {
        const item = choiceStackItem(state, choice.stackItemId);
        const modes = item?.triggeredAbilityId
            ? findTriggeredAbility(item, item.triggeredAbilityId)?.modes
            : undefined;
        return rankModeListsByScriptValue(
            modes ?? [],
            offeredModeLists(choice)
        ).map(toCandidate);
    }
    if (pick === 1) {
        // CR 305.7 — a land-type mode that can matter to no one (no held cost
        // it pays, no landwalker, no type reader) is dominated by one that can:
        // leaving it in spends the choice node's visits on retypes whose value
        // equals `pass`, and the one that unlocks a cast sits a few hundredths
        // of reward above them. Never emptying: with every mode inert all stay.
        // Only for the chooser's OWN lands: retyping an opponent's land can
        // deny a colour, which this reading does not see.
        const targets =
            choiceStackItem(state, choice.stackItemId)?.targets ?? [];
        const ownLandsOnly =
            targets.length > 0 &&
            targets.every(
                (t) =>
                    t.type === "permanent" &&
                    findPermanent(state, t.id)?.controllerId === choice.playerId
            );
        const matters = options.filter(
            (o) =>
                !ownLandsOnly ||
                o.landTypeMode === undefined ||
                landTypeCanMatter(state, choice.playerId, o.landTypeMode)
        );
        return (matters.length > 0 ? matters : options).map((option) =>
            toCandidate([option.id])
        );
    }
    const out: ReturnType<typeof toCandidate>[] = [];
    const walk = (start: number, acc: string[]): void => {
        if (out.length >= OPTION_PICK_COMBO_CAP) return;
        if (acc.length === pick) {
            out.push(toCandidate(acc.slice()));
            return;
        }
        for (let i = start; i < options.length; i++) {
            acc.push(options[i].id);
            walk(i + 1, acc);
            acc.pop();
            if (out.length >= OPTION_PICK_COMBO_CAP) return;
        }
    };
    walk(0, []);
    return out;
};

// ---------------------------------------------------------------------------
// Library search (search-library) — fetchlands / tutors
// ---------------------------------------------------------------------------
//
// Target pricing (`libraryTargetWorth`) now lives in `./candidateValue` — the
// same function feeds this generator's `materialGained` hint AND the DSL
// `priorFor` provider (`choicePriors.ts`, issue #1433), so the two never
// drift apart.

/** `choose-outside-game-card` (CR 400.11b — the Wish cards): the player MAY
 *  bring one card they own from outside the game into their hand. A real
 *  decision node so the settle can descend past the suspended pick and score
 *  the card the wish fetches. The pool is the engine's own eligibility
 *  (`eligibleZonePickCards` — the outside-the-game pool ∩ `candidateIds`),
 *  collapsed to distinct identities ranked by the same hand-destination
 *  `libraryTargetWorth` a tutor-to-hand uses, at most `CHOICE_TOP_K` of them,
 *  keyed by stable identity; the decline ("you may") is always offered. */
const outsideGamePickCandidates: ChoiceCandidateGenerator = (state, choice) => {
    const submit = (ids: string[]): Move => ({
        kind: "resolution-choice",
        stackItemId: choice.stackItemId,
        step: choice.step,
        choiceId: choice.choiceId,
        cardInstanceIds: ids,
    });
    const out: Omit<ChoiceCandidate, "prior">[] = [
        {
            key: "choose-outside-game-card:none",
            move: submit([]),
            hint: { materialGained: 0 },
        },
    ];
    if (getPendingChoiceMax(choice.count) <= 0) return out;
    // A controlled cast (ADR 0037): the chooser picks from ANOTHER player's
    // pool, and the card goes to that player's hand — never worth taking.
    if ((choice.zoneOwnerId ?? choice.playerId) !== choice.playerId) return out;
    const pricing = { destination: "hand" as const, handNeed: true };
    const ranked = eligibleZonePickCards(state, choice)
        .map((card) => ({
            card,
            identity: stableCardIdentity(card),
            worth: libraryTargetWorth(
                state,
                choice.playerId,
                card,
                undefined,
                pricing
            ),
        }))
        .sort(
            (a, b) =>
                b.worth - a.worth ||
                (a.identity < b.identity ? -1 : a.identity > b.identity ? 1 : 0)
        );
    const seen = new Set<string>();
    for (let i = 0; i < ranked.length; i++) {
        const { card, identity, worth } = ranked[i];
        if (out.length >= CHOICE_TOP_K) break;
        if (seen.has(identity)) continue;
        seen.add(identity);
        out.push({
            key: `choose-outside-game-card:${identity}`,
            move: submit([card.id]),
            hint: { materialGained: worth },
        });
    }
    return out;
};

/** `search-library` (CR 701.23 — fetchlands, tutors): the hardest tranche-1
 *  kind, and the reason the contract's three properties exist at all.
 *
 *  SELF-PRUNING (property 1). The raw answer space is every subset of the
 *  matching library — a 50-card library with an unfiltered tutor already has 50
 *  single-card answers, and a "search for up to two" has 1275. The generator
 *  never enumerates it: it collapses the pool to DISTINCT CARD IDENTITIES (a
 *  Forest is a Forest — picking either copy is the same decision), ranks them by
 *  `libraryTargetWorth`, and emits at most `CHOICE_TOP_K` policy leads. When the
 *  choice takes more than one card, the remaining slots are filled greedily by
 *  the same ranking, so a candidate stays "the best set LED BY this card"
 *  instead of a subset lattice.
 *
 *  STABLE IDENTITY KEYS (property 2). This is the clairvoyance-critical kind:
 *  ISMCTS reshuffles the searcher's library every iteration (`determinize`), so
 *  the "best" card sits at a different position — and, for an OPPONENT's search,
 *  may not even be in the library — in each world. Keying by the picked cards'
 *  NAMES (`stableSetIdentity`) means "fetch a Forest" accumulates statistics
 *  across every determinization, while the instance ids inside the move are
 *  re-read from the CURRENT world every iteration (`search.ts` applies this
 *  world's move for the selected key). No extra anti-clairvoyance machinery is
 *  needed: the reshuffle plus `edge.avail` already carry the hidden-information
 *  discipline (PRD #1423).
 *
 *  CR 701.23b — a player may FAIL TO FIND. Modelled whenever the choice's count
 *  admits an empty pick (`{ min: 0, … }`, the "you may search" shape): an empty
 *  submission is a real, sometimes-correct answer (keeping the library
 *  unshuffled, declining the life payment's downside), so it is offered as its
 *  own branch rather than assumed away — EXCEPT where finding is provably a
 *  strict gain ({@link failToFindIsDominated}, issue #6761). A fixed-count
 *  choice (`count: 1`) has no legal empty answer and gets none. */
const searchLibraryCandidates: ChoiceCandidateGenerator = (state, choice) => {
    const pile = libraryPileCandidates(state, choice);
    if (pile !== null) return pile;
    const searcherId = choice.playerId;
    const { zoneOwner, pool, destination, ranked } = rankSearchPool(
        state,
        choice
    );

    const submit = (cards: CardInstanceState[]): Move => ({
        kind: "resolution-choice",
        stackItemId: choice.stackItemId,
        step: choice.step,
        choiceId: choice.choiceId,
        cardInstanceIds: cards.map((c) => c.id),
    });

    const out: Omit<ChoiceCandidate, "prior">[] = [];

    // CR 701.23b — "fail to find" (only when the count admits an empty pick).
    // Pushed FIRST so a pool that offers nothing still answers with it; pulled
    // back out below once a find proves it dominated.
    const failToFind = getPendingChoiceMin(choice.count) <= 0;
    if (failToFind) {
        out.push({
            key: "search-library:none",
            move: submit([]),
            hint: { materialGained: 0 },
        });
    }

    const take = Math.min(getPendingChoiceMax(choice.count), pool.length);
    if (take <= 0) return out;
    // The pool can be SMALLER than the choice's minimum in a determinized world:
    // `determinize` re-deals the opponent's hidden zones, so an opponent-zone
    // search ("search target opponent's library for two cards") may see fewer
    // than `min` eligible cards in THIS world. A short pick is an illegal
    // submission — `applyPendingChoiceSubmit` throws ("Select at least N cards")
    // — and the throw would escape the search. Emit no pick at all instead (the
    // "fail to find" branch above already stands when CR 701.23b admits it).
    if (take < getPendingChoiceMin(choice.count)) return out;

    const categories = choice.categories;
    // CR 701.23a (issue #6475) — a pairwise-DISTINCT search ("with different
    // names"): the greedy prefix tests each addition through the same leaf
    // the server validates with, and a card with no key is not a lead.
    const distinctKeys = choice.distinctKeys;
    const seenIdentities = new Set<string>();
    const seenKeys = new Set<string>();
    for (let i = 0; i < ranked.length; i++) {
        const lead = ranked[i];
        if (out.length >= CHOICE_TOP_K) break;
        if (distinctKeys && distinctKeys[lead.card.id] === undefined) continue;
        if (seenIdentities.has(lead.identity)) continue;
        seenIdentities.add(lead.identity);
        // "The best set LED BY this card": the lead, then the next-best cards.
        const picked = [lead];
        for (let j = 0; j < ranked.length; j++) {
            const other = ranked[j];
            if (picked.length >= take) break;
            if (other.card.id === lead.card.id) continue;
            // CR 701.23a (issue #3808) — a CATEGORISED search ("a land card
            // of each basic land type") admits only sets with an injective
            // card → category assignment, so the greedy prefix has to test
            // each addition rather than take the next-best: two Forests are
            // both eligible and the pair is illegal. A submission the server
            // rejects ESCAPES the search as a throw, which is why this is
            // pruned here and not merely valued down.
            if (
                categories &&
                !canAddCategorizedPick(
                    categories,
                    picked.map((p) => p.card.id),
                    other.card.id
                )
            ) {
                continue;
            }
            if (
                distinctKeys &&
                !canAddDistinctPick(
                    distinctKeys,
                    picked.map((p) => p.card.id),
                    other.card.id
                )
            ) {
                continue;
            }
            picked.push(other);
        }
        const cards = picked.map((p) => p.card);
        const key = `search-library:${stableSetIdentity(cards)}`;
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);
        out.push({
            key,
            move: submit(cards),
            hint: {
                materialGained: picked.reduce((s, p) => s + p.worth, 0),
            },
        });
    }
    if (
        failToFind &&
        failToFindIsDominated(state, choice, {
            destination,
            zoneOwnerIsSearcher: zoneOwner.id === searcherId,
            libraryAfterFind: zoneOwner.library.length - take,
            bestFindWorth: ranked[0]?.worth ?? 0,
        })
    ) {
        return out.filter((c) => c.key !== "search-library:none");
    }
    return out;
};

/** Whether `choice` picks or orders the chooser's own remade library
 *  (`PendingChoice.remadeLibrarySize`). */
function remakesOwnLibrary(choice: PendingChoice): boolean {
    return (
        choice.remadeLibrarySize !== undefined &&
        (choice.zoneOwnerId ?? choice.playerId) === choice.playerId
    );
}

/** The library half of a pile that becomes the whole library
 *  (`libraryPile.ts`), or `null` when the choice is no such pick or no pile can
 *  win: the ordinary worth ranking then stands, and the search is left to find
 *  the spell not worth casting.
 *
 *  The pile spans the library AND the graveyard, but only the library half is
 *  submitted here; the balance is `pileGraveyardCandidates`'s, which ranks the
 *  same way. Every candidate holds the winning card and differs in the ONE card
 *  promoted beside it, best rank first. */
function libraryPileCandidates(
    state: GameState,
    choice: PendingChoice
): Omit<ChoiceCandidate, "prior">[] | null {
    if (!remakesOwnLibrary(choice)) return null;
    const { zoneOwner, ranked: byWorth } = rankSearchPool(state, choice);
    // The graveyard first: of two copies of the winning card, the one the
    // second pick will rank first is the one this pick must leave to it.
    const pool = zoneOwner.graveyard.concat(byWorth.map((r) => r.card));
    const ranked = rankPile(state, choice.playerId, pool);
    if (ranked === null) return null;
    const size = Math.min(choice.remadeLibrarySize ?? 0, ranked.length);
    const inLibrary = new Set(byWorth.map((r) => r.card.id));
    const min = getPendingChoiceMin(choice.count);
    const max = getPendingChoiceMax(choice.count);
    const wins = ranked.filter((p) => p.isWin);
    const others = ranked.filter((p) => !p.isWin);
    const out: Omit<ChoiceCandidate, "prior">[] = [];
    const seen = new Set<string>();
    for (let i = 0; i < others.length; i++) {
        if (out.length >= PILE_CANDIDATES) break;
        // Only a library card can be promoted: the graveyard pick knows the
        // rank, never which card this pick put ahead of it.
        if (i > 0 && !inLibrary.has(others[i].card.id)) continue;
        const kept = wins
            .concat(
                [others[i]],
                others.filter((p) => p !== others[i])
            )
            .slice(0, size)
            .map((p) => p.card)
            .filter((card) => inLibrary.has(card.id));
        if (kept.length < min || kept.length > max) continue;
        const key = `search-library:${stableSetIdentity(kept)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({
            key,
            move: {
                kind: "resolution-choice",
                stackItemId: choice.stackItemId,
                step: choice.step,
                choiceId: choice.choiceId,
                cardInstanceIds: kept.map((c) => c.id),
            },
        });
    }
    return out.length > 0 ? out : null;
}

/** The eligible pool of a live `search-library` choice, ranked by worth at the
 *  find's destination — the one ranking the candidate set and the dominance
 *  read below both take. */
function rankSearchPool(state: GameState, choice: PendingChoice) {
    const searcherId = choice.playerId;
    const zoneOwner = getPlayer(state, choice.zoneOwnerId ?? searcherId);

    // The eligible pool, recomputed against the CURRENT world (the allow-list
    // was precomputed when the choice was raised; a determinization may have
    // moved one of those cards out of the library — see `determinize`).
    const allow = choice.candidateIds ? new Set(choice.candidateIds) : null;
    const pool = allow
        ? zoneOwner.library.filter((c) => allow.has(c.id))
        : zoneOwner.library;

    // Rank by worth, breaking ties on stable identity so the ordering — and
    // therefore the emitted candidate set — is world-order independent.
    //
    // The worth is DESTINATION-AWARE (issue #3041), and it has to be here and
    // not only in the prior: this ranking is also the top-K ADMISSION gate, so
    // a destination-blind worth can prune every graveyard-relevant find out of
    // the answer set of a graveyard-bound search, and a candidate that was
    // never emitted is one no amount of reward can choose. Derived once per
    // node — it is a read over the SOURCE's script, identical for every card in
    // the pool.
    const destination = searchFindDestination(state, choice);
    // Node-invariant, so it is derived ONCE for the whole pool rather than per
    // card: the recursion half of the graveyard reach gate is a PLAYER-level
    // predicate that scans a hand and a battlefield, and paying it per pool
    // card made a graveyard-bound node 3.6x the cost of a hand-bound one
    // (measured in review of PR #3077). Skipped entirely for every other
    // destination — the pricing never asks.
    const pricing = {
        destination,
        handNeed: true,
        ...(destination === "graveyard"
            ? // CR 400.7 — the find lands in its OWNER's graveyard, which for
              // every shipped search is the searcher's own.
              {
                  recursionAccess: graveyardRecursionAccessFor(
                      state,
                      zoneOwner.id
                  ),
              }
            : {}),
    };
    const ranked = pool
        .map((card) => ({
            card,
            identity: stableCardIdentity(card),
            worth: libraryTargetWorth(
                state,
                searcherId,
                card,
                undefined,
                pricing
            ),
        }))
        .sort(
            (a, b) =>
                b.worth - a.worth ||
                (a.identity < b.identity ? -1 : a.identity > b.identity ? 1 : 0)
        );
    return { zoneOwner, pool, destination, ranked };
}

/** Whether the empty answer to the live `search-library` `choice` is
 *  dominated by its best find ({@link failToFindIsDominated}), read whatever
 *  the choice's count admits. */
function searchFailToFindIsDominated(
    state: GameState,
    choice: PendingChoice
): boolean {
    const { zoneOwner, pool, destination, ranked } = rankSearchPool(
        state,
        choice
    );
    const take = Math.min(getPendingChoiceMax(choice.count), pool.length);
    if (take <= 0) return false;
    return failToFindIsDominated(state, choice, {
        destination,
        zoneOwnerIsSearcher: zoneOwner.id === choice.playerId,
        libraryAfterFind: zoneOwner.library.length - take,
        bestFindWorth: ranked[0]?.worth ?? 0,
    });
}

/** CR 701.23b — is "fail to find" DOMINATED by the best find (issue #6761)?
 *
 *  The empty answer is a real decision only where finding can cost something.
 *  Where it provably cannot, keeping the branch is not caution, it is noise
 *  with a price: ISMCTS backs the MEAN of a choice node's children up to the
 *  move that raised it, so every visit spent on the losing empty branch drags
 *  the cast below `pass` at a small budget. Measured on the Bot-play sweep:
 *  Tinker at `count: { min: 0, max: 1 }` went from `played` to `ignored`
 *  (root `pass` 25 visits / 0.59 vs the cast 23 / 0.56), and a `PRIOR_MIN`
 *  prior on the branch did not move it — a prior decays with visits, the
 *  dilution does not.
 *
 *  Dominated when ALL of these hold, each a reason finding could hurt:
 *  - the find goes to the searcher's HAND or BATTLEFIELD — an exile, graveyard
 *    or library-top find is a trade the searcher may decline. A move on the
 *    unpaid arm of the searcher's own `mayPay` is set aside
 *    ({@link choiceFindDestinationWhenPaid}): paying puts the find where the
 *    other moves do, so declining is the searcher's trade to make;
 *  - out of the searcher's OWN library — a find out of an opponent's library
 *    moves their card, not a gain of the searcher's;
 *  - the script only MOVES the picks ({@link choicePicksOnlyMoved}) — no later
 *    Op charges, deals or counts by what was found, beyond branching on its
 *    mana value into arms that move it or price it with an optional payment;
 *  - the library keeps at least `deckingHorizon` cards after the find — below
 *    it the evaluator charges for every card the library loses (CR 104.3c), so
 *    a find has a price the empty answer does not pay;
 *  - the best find is worth something.
 *
 *  The horizon is `DEFAULT_EVAL_WEIGHTS`', the weights `libraryTargetWorth`
 *  prices finds with, not a variant's. The accepted narrowing: a find can
 *  still lose on entry (a legend-rule duplicate, an entry drawback the worth
 *  does not read), and then the bot must find. Every find stays in the tree,
 *  so it still chooses AMONG them.
 *
 *  Search-side only, like every other pruning: the empty submission stays
 *  LEGAL, the engine still accepts it, and a human is still offered it. */
function failToFindIsDominated(
    state: GameState,
    choice: PendingChoice,
    read: {
        destination: ReturnType<typeof searchFindDestination>;
        zoneOwnerIsSearcher: boolean;
        libraryAfterFind: number;
        bestFindWorth: number;
    }
): boolean {
    const destination =
        read.destination ?? choiceFindDestinationWhenPaid(state, choice);
    if (destination !== "hand" && destination !== "battlefield") {
        return false;
    }
    if (!read.zoneOwnerIsSearcher) return false;
    if (read.libraryAfterFind < DEFAULT_EVAL_WEIGHTS.deckingHorizon) {
        return false;
    }
    if (read.bestFindWorth <= 0) return false;
    return choicePicksOnlyMoved(state, choice);
}

/** The applicability gate `handPickCandidates` declines on — hoisted out so the
 *  gate and the generator are ONE predicate, never two that can drift (PR #1914
 *  review finding 2). Registered in {@link CHOICE_GENERATOR_APPLIES}, which is
 *  what `isSearchableChoiceNode` consults. */
function handPickIsSearchable(choice: PendingChoice): boolean {
    if (getPendingChoiceMax(choice.count) <= 0) return false;
    return getPendingChoiceMin(choice.count) === 0 || handPickIsAStrip(choice);
}

/** The share of the best card's worth a strip candidate must reach to be
 *  weighed at all (issue #8271). */
const STRIP_WORTH_FLOOR = 0.6;

/** A pick out of ANOTHER player's hand (`zoneOwnerId`) — Thoughtseize, Duress,
 *  Deep-Cavern Bat: the worth moves away from the opponent, never from the
 *  chooser. Issue #8271: a mandatory strip is a real decision with no cost
 *  priced elsewhere, unlike the chooser's own discard, so it is a search node
 *  whatever its minimum. */
function handPickIsAStrip(choice: PendingChoice): boolean {
    return (
        (choice.zoneOwnerId ?? choice.playerId) !== choice.playerId &&
        // An Effect Script's pick binds a `$name`. A protocol `resolve()` card
        // names its own, and what it does with the pick is unreadable: Word of
        // Command's (ADR 0037) is a card the owner is MADE to cast, so no worth
        // moves out of that hand. Those stay what they were.
        choice.choiceId.startsWith("$")
    );
}

/** Whether a hand pick moves the chosen card out of the CHOOSER's own hand onto
 *  the battlefield — a put the chooser gains from (a Show and Tell / Sneak
 *  Attack / Elvish Piper put), not a cost it pays (a discard, an imprint
 *  exile). Both halves are needed (issue #3388, PR review finding C1): the
 *  destination read off the source's Effect Script, and the hand being the
 *  chooser's own, since a pick out of ANOTHER player's hand moves worth away
 *  from the opponent rather than onto the chooser's board. Fails closed: a
 *  `resolve()` card or an unwalkable script answers `false`.
 *
 *  One predicate for the generator's sign below and for the root's
 *  resolved-payoff credit (`selectRootMove`, issue #4218), so the two can
 *  never disagree about which picks are gains. */
export function handPickPutsOntoOwnBattlefield(
    state: GameState,
    choice: PendingChoice
): boolean {
    const ownHand = (choice.zoneOwnerId ?? choice.playerId) === choice.playerId;
    return ownHand && choiceFindDestination(state, choice) === "battlefield";
}

/** Whether `choice` is an OPTIONAL own-hand put onto the chooser's battlefield
 *  — the `choose-hand-card` shape whose empty answer declines a free
 *  permanent. The searchable gate and the direction gate, read together, so
 *  the root credit (`selectRootMove`) asks the same question the generator
 *  answered when it opened the branches. */
export function isOptionalOwnBattlefieldPut(
    state: GameState,
    choice: PendingChoice
): boolean {
    return (
        choice.kind === "choose-hand-card" &&
        handPickIsSearchable(choice) &&
        handPickPutsOntoOwnBattlefield(state, choice)
    );
}

/** `choose-hand-card` (CR 608.2b), OPTIONAL picks only — issue #1888.
 *
 *  Scoped deliberately to `min === 0`: the "you MAY exile a card" shape, whose
 *  degenerate answer ("pick nothing") is a real branch that has to be weighed
 *  rather than assumed. That is the shape that was silently broken — the
 *  client-side minimal-legal policy (`brain.ts`, ADR 0016) answers every
 *  `choose-hand-card` with `candidates.slice(0, min)`, which for `min: 0` is
 *  the EMPTY submission, so Chrome Mox resolved its imprint trigger imprinting
 *  nothing and stayed a Mox that taps for no mana, every game, deterministically.
 *
 *  A MANDATORY hand pick (`min > 0`) out of the chooser's OWN hand gets no
 *  candidates and therefore stays off the tree exactly as before (a strip out of
 *  another hand is a node, `handPickIsAStrip`): those are costs already priced elsewhere
 *  (Brainstorm's two-card putback, an upkeep discard) and turning them into
 *  search nodes is a separate, much wider change. Returning `[]` is the
 *  registry's own "not a decision node" signal (`decidingPlayer`, `search.ts`),
 *  so the fallback path is untouched.
 *
 *  Self-pruning (property 1): one branch per distinct card IDENTITY, top-K by
 *  prior, plus the empty branch — never the 2^n subset space. `max > 1` picks
 *  the best-worth prefix rather than enumerating combinations, the same
 *  "best set led by this card" containment `searchLibraryCandidates` uses. */
const handPickCandidates: ChoiceCandidateGenerator = (state, choice) => {
    if (!handPickIsSearchable(choice)) return [];
    const max = getPendingChoiceMax(choice.count);

    const owner = getPlayer(state, choice.zoneOwnerId ?? choice.playerId);
    const allow = choice.candidateIds ? new Set(choice.candidateIds) : null;
    const pool = allow ? owner.hand.filter((c) => allow.has(c.id)) : owner.hand;

    const submit = (cards: CardInstanceState[]): Move => ({
        kind: "resolution-choice",
        stackItemId: choice.stackItemId,
        step: choice.step,
        choiceId: choice.choiceId,
        cardInstanceIds: cards.map((c) => c.id),
    });

    // The degenerate branch is always offered — declining an optional pick can
    // be right (the card is worth more in hand than the payoff). It just stops
    // being the DEFAULT: `dslChoicePrior` proves it a no-op and floors its
    // prior, so it opens last.
    // WHERE THE PICK GOES decides whether picking is a COST or a GAIN, and
    // reading it is issue #3388. Every hand pick used to be priced as material
    // GIVEN UP and ordered cheapest-first — right for the shape this generator
    // was written for ("you may EXILE a card", "discard a card"), and exactly
    // backwards for "put a creature card from your hand onto the BATTLEFIELD",
    // where the same `moveZone` shape puts the pick on the mover's own board.
    // Both the ordering and the hint's sign flip on that one fact, and it is
    // already on the source's Effect Script — the derivation is the library
    // search's, generalised off its `search-library` gate, never a new
    // mechanism (`choiceFindDestination`). It fails closed: a `resolve()` card
    // or an unwalkable script answers `undefined`, which is priced exactly as
    // before this existed.
    // …and WHOSE hand it comes out of (issue #8271). A strip moves the worth
    // away from the opponent, so stripping their BEST card is the play: the
    // same `materialGained` sign and descending order as a put onto the
    // chooser's own battlefield, whatever the destination. A mandatory strip
    // owes no empty branch: the empty answer is not legal.
    const gained =
        handPickIsAStrip(choice) ||
        handPickPutsOntoOwnBattlefield(state, choice);

    const out: Omit<ChoiceCandidate, "prior">[] =
        getPendingChoiceMin(choice.count) === 0
            ? [
                  {
                      key: "hand-pick:none",
                      move: submit([]),
                      hint: gained
                          ? { materialGained: 0 }
                          : { materialGivenUp: 0 },
                  },
              ]
            : [];

    const ranked = pool
        .map((card) => ({
            card,
            identity: stableCardIdentity(card),
            worth: prospectiveCardWorth(state, card),
        }))
        // Cheapest first when the pick is a cost, BEST first when it is a gain.
        // `CHOICE_TOP_K` truncates this list, so the direction is not cosmetic:
        // with nine creature cards in hand, ordering a put-onto-the-battlefield
        // pick ascending opens the eight WORST bodies and drops the bomb.
        .sort(
            (a, b) =>
                (gained ? b.worth - a.worth : a.worth - b.worth) ||
                (a.identity < b.identity ? -1 : a.identity > b.identity ? 1 : 0)
        );

    // Issue #8271 — a strip costs the chooser nothing, so its whole outcome is
    // the worth it takes away, and a card the opponent will not cast within the
    // search's horizon washes out of every leaf: the Shivan Dragon and the
    // Savannah Lions tied, and the pick fell to rollout noise. Candidates far
    // below the best one are dropped rather than weighed.
    // Only over a best card worth something: a floor scaled off a negative
    // worth sits ABOVE that card and would leave a mandatory strip no answer,
    // disagreeing with `handPickIsSearchable`.
    const stripFloor =
        handPickIsAStrip(choice) && ranked.length > 0 && ranked[0].worth > 0
            ? ranked[0].worth * STRIP_WORTH_FLOOR
            : -Infinity;
    const seen = new Set<string>();
    for (let i = 0; i < ranked.length; i++) {
        const lead = ranked[i];
        if (out.length >= CHOICE_TOP_K) break;
        if (lead.worth < stripFloor) continue;
        if (seen.has(lead.identity)) continue;
        seen.add(lead.identity);
        const picked = [lead];
        for (let j = 0; j < ranked.length; j++) {
            const other = ranked[j];
            if (picked.length >= max) break;
            if (other.card.id === lead.card.id) continue;
            picked.push(other);
        }
        const cards = picked.map((p) => p.card);
        const worth = picked.reduce((s, p) => s + p.worth, 0);
        out.push({
            key: `hand-pick:${stableSetIdentity(cards)}`,
            move: submit(cards),
            hint: gained
                ? { materialGained: worth }
                : { materialGivenUp: worth },
        });
    }
    return out;
};

/** A pick out of the chooser's OWN hand onto the top of its library, in
 *  chosen order (CR 401.4: Brainstorm's put-back, the `putBack` Op). Mandatory,
 *  it is no search node (`handPickCandidates` scopes to optional picks), so
 *  `forcedChoiceAnswer` answers it with the shed order: the least valuable
 *  cards go back, the more valuable of them submitted last and so on top, the
 *  next draw. Without an answer the walk stopped mid-resolution, and the line
 *  was scored there, off the clock every other candidate is scored on. */
function isOwnHandLibraryTopPut(choice: PendingChoice): boolean {
    // Only the `putBack` Op's fixed-count pick: Sylvan Library's
    // `rangedTopdeck` put-back (`ranged-topdeck`) prices each kept card in
    // life, and the shed order's `min` would pay for every card kept.
    return (
        choice.choiceId === "put-back" &&
        choice.putOnTop === true &&
        (choice.zoneOwnerId ?? choice.playerId) === choice.playerId
    );
}

/** Whether `choice` only ORDERS a library's looked-at top cards: an
 *  `order-top` with no second zone, or a `reorder-library` whose answer is a
 *  permutation of every candidate (its minimum count is the whole window).
 *  Fails closed on a window the choice does not name. */
function isReorderOnlyLook(choice: PendingChoice): boolean {
    const ids = choice.candidateIds ?? [];
    if (ids.length === 0) return false;
    if (choice.kind === "order-top") {
        return (
            choice.destination === undefined || choice.destination === "none"
        );
    }
    return (
        choice.kind === "reorder-library" &&
        getPendingChoiceMin(choice.count) === ids.length
    );
}

/** A reorder-only look's cards in the order the chooser wants them drawn:
 *  the best on top of the chooser's own library, the worst on top of another
 *  player's (a fateseal: the polarity `orderTopCandidates` flips the same
 *  way). Each card is priced as the next draw by its LIBRARY OWNER
 *  (`libraryTargetWorth`, the pricing `orderTopCandidates` keeps by); ties keep
 *  the stable card identity, so the answer is the same in every world. A card
 *  the owner's library no longer holds leaves the engine's order standing. */
function reorderBestFirst(state: GameState, choice: PendingChoice): string[] {
    const ids = (choice.candidateIds ?? []).slice();
    const ownerId = choice.zoneOwnerId ?? choice.playerId;
    const library = getPlayer(state, ownerId).library;
    const cards: CardInstanceState[] = [];
    for (let i = 0; i < ids.length; i++) {
        const card = library.find((c) => c.id === ids[i]);
        if (card === undefined) return ids;
        cards.push(card);
    }
    const sign = ownerId === choice.playerId ? 1 : -1;
    const ranked = cards.map((card) => ({
        card,
        worth: sign * libraryTargetWorth(state, ownerId, card),
        key: stableCardIdentity(card),
    }));
    ranked.sort((a, b) => {
        const delta = b.worth - a.worth;
        if (delta !== 0) return delta;
        return a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
    });
    return ranked.map((r) => r.card.id);
}

/** Whether `choice` is a resolution-time pick out of the CHOOSER's own
 *  graveyard whose picks its source's script moves to a hand (CR 400.7 —
 *  "return … from your graveyard to your hand"). Fails closed: an as-enters
 *  pick, a pool spanning other graveyards, or a destination the script does
 *  not name as `hand` (an exile, a forage cost) is not this shape. */
function isOwnGraveyardReturnToHand(
    state: GameState,
    choice: PendingChoice
): boolean {
    return (
        choice.kind === "choose-graveyard-card" &&
        !choice.asEntersKind &&
        !choice.allControllers &&
        (choice.zoneOwnerId ?? choice.playerId) === choice.playerId &&
        (choice.candidateIds?.length ?? 0) > 0 &&
        choiceFindDestination(state, choice) === "hand"
    );
}

/** The graveyard return's picks: the most valuable cards first
 *  (`cardValueById`, the worth the live fallback ranks by), up to the
 *  choice's `max`; ties keep the stable card identity, so the answer is the
 *  same in every world. */
function graveyardReturnBestFirst(
    state: GameState,
    choice: PendingChoice
): string[] {
    const allow = new Set(choice.candidateIds ?? []);
    const ranked = getPlayer(state, choice.playerId)
        .graveyard.filter((c) => allow.has(c.id))
        .map((card) => ({
            id: card.id,
            worth: cardValueById(String(card.card.id ?? "")),
            key: stableCardIdentity(card),
        }));
    ranked.sort((a, b) => {
        const delta = b.worth - a.worth;
        if (delta !== 0) return delta;
        return a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
    });
    return ranked.slice(0, getPendingChoiceMax(choice.count)).map((r) => r.id);
}

/** The ONE answer the search gives a choice it does not branch
 *  on, or `null` when it has none and must stop there as before. An as-enters
 *  `name-card` head is answered by `nameCardAnswer`; the rest of
 *  this note is the mandatory discard.
 *
 *  A MANDATORY `discard-hand` (CR 701.9b — by default the discarding player
 *  chooses), or a mandatory `choose-hand-card` whose pick its script discards
 *  (a loot, "each player discards a card") or an opponent's effect exiles, is no in-tree node, deliberately
 *  (see `handPickCandidates`: mandatory own-hand picks are costs, and making
 *  them search nodes is a wider change). But the 1-ply policy probe's settle stopped THERE and scored the
 *  position one Op into the resolution: the discard spell spent, the mana
 *  tapped, the discard not yet made — a Mind Rot read as its cost alone.
 *  Answered here with the chooser's own best keep: it sheds its `min` least
 *  valuable cards in `forcedDiscardShedOrder`. The probe's settle asks
 *  (`answerOpponent`), as do the tree walk and the rollout
 *  (`advanceToDecision`, search.ts) and every settle of the mover's OWN
 *  choice (`settleAnswers`): no leaf is scored mid-resolution.
 *
 *  It reads the chooser's hand by identity, as `evaluate` already does when
 *  it scores that hand: at the real root this is no new information.
 *  An as-enters discard (`asEntersKind`, an "instead" replacement, CR 614.1a) is
 *  not that shape: it has its own answer, `asEntersDiscardAnswer`. */
export function forcedChoiceAnswer(
    state: GameState,
    choice: PendingChoice
): Move | null {
    // CR 404.3 (issue #9554) — a graveyard batch's arrangement whose owner
    // controls no graveyard-position reader is no in-tree node: the order
    // changes nothing the evaluation reads, and N! permutations would bury the
    // search. The forced answer keeps the engine order, so a simultaneous
    // death never stops the settle before the death triggers it raised. With
    // a reader on the board `graveyardOrderCandidates` (issue #9555) opens the
    // node first and this branch is never reached.
    if (choice.kind === "graveyard-order") {
        return {
            kind: "resolution-choice",
            stackItemId: choice.stackItemId,
            step: choice.step,
            choiceId: choice.choiceId,
            cardInstanceIds: (choice.candidateIds ?? []).slice(),
        };
    }
    // Issue #11094 — a reorder-only look ("put them back in any order": an
    // `order-top` with `destination: "none"` — Ponder, Index — or a
    // `reorder-library` permutation) is no in-tree node either
    // (`orderTopIsSearchable`): every looked-at card stays on top, so the
    // ORDER is all it decides, and the order has one right answer. Without an
    // answer the 1-ply probe's settle and the tree walk stopped THERE, one Op
    // into the resolution, and scored the spell spent with its draw still
    // queued: the cast read as a card thrown away. The forced answer is the
    // live fallback's (`brain.ts`): keep every card, nothing to a second
    // zone, best first (`reorderBestFirst`). Answered in the engine's order
    // instead, the rollouts that follow drew the same cards as if the spell
    // had never resolved, and a spell that only reorders read as a card spent
    // for nothing (issue #12527).
    if (isReorderOnlyLook(choice)) {
        return {
            kind: "resolution-choice",
            stackItemId: choice.stackItemId,
            step: choice.step,
            choiceId: choice.choiceId,
            cardInstanceIds: reorderBestFirst(state, choice),
        };
    }
    // Issue #13303 — a resolution-time pick that returns cards from the
    // chooser's own graveyard to its hand ("you may return a creature card
    // from your graveyard to your hand": Overlord of the Balemurk's entry
    // trigger, CR 608.2d) is no in-tree node (`graveyardExileIsSearchable`
    // covers the as-enters exile only). With no answer the tree walk, the
    // rollouts and the breakdown settle all stopped THERE, one Op into the
    // resolution, and the cast-variant ranking compared two casts of the
    // same card on their cost alone — an impending cast (two lands) outranked
    // the printed one (five). The forced answer is the live fallback's
    // (`brain.ts`, "Recall"): the best cards first, up to `max`.
    if (isOwnGraveyardReturnToHand(state, choice)) {
        return {
            kind: "resolution-choice",
            stackItemId: choice.stackItemId,
            step: choice.step,
            choiceId: choice.choiceId,
            cardInstanceIds: graveyardReturnBestFirst(state, choice),
        };
    }
    // Only the as-enters name (CR 614.1c): a mid-resolution name sought in a
    // library or a hand is an in-tree node (`nameCardCandidates`) and never
    // reaches here; any other mid-resolution name still stops the walk.
    if (choice.kind === "name-card")
        return isStacklessEntryPark(choice)
            ? nameCardAnswer(state, choice)
            : null;
    if (choice.kind === "discard-hand" && choice.asEntersKind === "discard") {
        return asEntersDiscardAnswer(state, choice);
    }
    if (choice.kind === "choose-permanents" && choice.asEntersKind === "copy") {
        return asEntersCopyAnswer(state, choice);
    }
    if (
        (choice.kind !== "discard-hand" &&
            !(
                choice.kind === "choose-hand-card" &&
                (choicePicksADiscard(state, choice) ||
                    choicePicksAnImposedExile(state, choice) ||
                    isOwnHandLibraryTopPut(choice))
            )) ||
        choice.asEntersKind
    ) {
        return null;
    }
    const min = getPendingChoiceMin(choice.count);
    if (min <= 0) return null;
    const owner = getPlayer(state, choice.zoneOwnerId ?? choice.playerId);
    const allow = choice.candidateIds ? new Set(choice.candidateIds) : null;
    const shed = forcedDiscardShedOrder(
        state,
        owner,
        allow ? owner.hand.filter((c) => allow.has(c.id)) : owner.hand
    ).slice(0, min);
    return {
        kind: "resolution-choice",
        stackItemId: choice.stackItemId,
        step: choice.step,
        choiceId: choice.choiceId,
        cardInstanceIds: shed.map((p) => p.card.id),
    };
}

/** Issue #9957 — the ONE answer to a MANDATORY discard levy out of the
 *  chooser's OWN hand (CR 701.9b: the discarding player chooses; the cleanup
 *  discard, CR 514.1; an enter trigger's "discard a card"). It is
 *  `forcedChoiceAnswer`'s, read by every surface that answers the levy: the
 *  search's playout, the live client (`bot-view.ts` hands it to
 *  `chooseResolution`) and the blade runner. Before, the client shed by its
 *  own `discardOrder`, which ranked a lone land below every spell on any
 *  board, so with five lands in play it binned a Lightning Bolt to keep a
 *  sixth Mountain while the search's playout shed the Mountain.
 *
 *  The levy is a `discard-hand` choice, or a `choose-hand-card` whose pick a
 *  `discard` Op consumes (`choicePicksADiscard`): the shape the Oracle
 *  compiler lowers the controller's own "Discard a card" to, so the two
 *  Pending Choice kinds are one levy to every surface (issue #12884). A hand
 *  card another player's effect makes the chooser exile is the same loss
 *  (`choicePicksAnImposedExile`, CR 701.13a).
 *
 *  `null` for every other choice: an as-enters discard is an optional cost
 *  with its own answer (`asEntersDiscardAnswer`), a discard out of another
 *  player's hand is not this chooser's keep, and an optional one is no levy. */
export function mandatoryOwnHandDiscardAnswer(
    state: GameState,
    choice: PendingChoice
): Move | null {
    if (choice.asEntersKind) return null;
    if (
        choice.kind !== "discard-hand" &&
        !(
            choice.kind === "choose-hand-card" &&
            (choicePicksADiscard(state, choice) ||
                choicePicksAnImposedExile(state, choice))
        )
    ) {
        return null;
    }
    if ((choice.zoneOwnerId ?? choice.playerId) !== choice.playerId) {
        return null;
    }
    if (getPendingChoiceMin(choice.count) <= 0) return null;
    return forcedChoiceAnswer(state, choice);
}

/** The order a mandatory discard sheds `owner`'s hand cards in, least
 *  valuable first, ties broken by identity.
 *
 *  A card is priced at what `evaluate`'s hand term charges for it — its
 *  `cardValue` against this board (`handLatentLens`) — because the playout
 *  that takes this answer is scored by that term: shedding by any other
 *  ranking leaves the leaf a hand it values less than the one it could have
 *  kept. The zone-blind `prospectiveCardWorth` is such a ranking: a basic
 *  held on a flooded board reads 30 there against a 3/3's 28, so the
 *  cleanup discard (CR 514.1) kept the spare lands and binned the
 *  creatures, and any line that drew past seven cards — an "any number"
 *  look-and-keep — scored below the line that drew nothing (issue #9118).
 *
 *  One exception: a land held while its owner has at most
 *  `LAND_LIGHT_LANDS_IN_PLAY` lands in play is the next land drop, and is
 *  shed after every other card. Past that a land is priced like any card, so
 *  on a developed board the surplus land goes before a spell. The live client
 *  sheds by this order too (`mandatoryOwnHandDiscardAnswer`, issue #9957). */
function forcedDiscardShedOrder(
    state: GameState,
    owner: PlayerState,
    cards: CardInstanceState[]
): { card: CardInstanceState; identity: string }[] {
    const landLight =
        owner.battlefield.filter(isLand).length <= LAND_LIGHT_LANDS_IN_PLAY;
    const pass = beginLayer7Pass(state);
    const weights = DEFAULT_EVAL_WEIGHTS;
    return cards
        .map((card) => ({
            card,
            identity: stableCardIdentity(card),
            protectedLand: landLight && isLand(card) && !isCreature(card),
            worth: cardValue(
                state,
                card,
                handLatentLens(state, owner.id, card, weights),
                weights.latent,
                pass,
                weights.latentCreatureDiscount,
                weights.latentFlashCreatureDiscount,
                weights
            ),
        }))
        .sort(
            (a, b) =>
                Number(a.protectedLand) - Number(b.protectedLand) ||
                a.worth - b.worth ||
                (a.identity < b.identity ? -1 : a.identity > b.identity ? 1 : 0)
        );
}

/** The search's answer to an as-enters copy off the battlefield (CR 614.1c,
 *  CR 707.5, Clone, Phantasmal Image, Phyrexian Metamorph): the best permanent
 *  the prompt allows, worth first, ties broken by identity. The same reading
 *  `brain.ts` submits for this kind, so the playout reaches the board the Bot
 *  would then really have. An empty submission is the decline, which leaves the
 *  printed body. Not a decision node (see `choosePermanentsIsSearchable`):
 *  without this answer the walk stopped at the park and a clone read as the
 *  spell spent with no body anywhere, so the Bot never cast one (issue #8177). */
function asEntersCopyAnswer(state: GameState, choice: PendingChoice): Move {
    const [best] = eligibleZonePickCards(state, choice)
        .map((card) => ({
            card,
            identity: stableCardIdentity(card),
            worth: cardValueById(String(card.card.id ?? "")),
        }))
        .sort(
            (x, y) =>
                y.worth - x.worth ||
                (x.identity < y.identity ? -1 : x.identity > y.identity ? 1 : 0)
        );
    return {
        kind: "resolution-choice",
        stackItemId: choice.stackItemId,
        step: choice.step,
        choiceId: choice.choiceId,
        cardInstanceIds: best ? [best.card.id] : [],
    };
}

/** The search's answer to an as-enters discard (CR 614.1a): the live Brain's
 *  own reading (`asEntersDiscardPays`), so the playout reaches the board the Bot
 *  would then really have. Pays with the cheapest legal card; declining is an
 *  empty submission, which sends the entering permanent to `ifDeclined`. Not a
 *  decision node: the policy is argued and measured, the search only has to get
 *  past the window. Without an answer the walk stopped there (issue #8296), and
 *  a cast scored at that half-resolved leaf skipped the opponent's turn every
 *  other line pays for at the horizon. */
function asEntersDiscardAnswer(state: GameState, choice: PendingChoice): Move {
    const owner = getPlayer(state, choice.zoneOwnerId ?? choice.playerId);
    const legal = new Set(choice.candidateIds ?? []);
    const [pitch] = owner.hand
        .filter((c) => legal.has(c.id))
        .map((card) => ({
            card,
            identity: stableCardIdentity(card),
            worth: prospectiveCardWorth(state, card),
        }))
        .sort(
            (x, y) =>
                x.worth - y.worth ||
                (x.identity < y.identity ? -1 : x.identity > y.identity ? 1 : 0)
        );
    const pays = asEntersDiscardPays({
        landsInHand: owner.hand.filter(isLand).length,
        landsInPlay: owner.battlefield.filter(isLand).length,
        landDropOpen: isLandDropOpen(state, owner),
    });
    return {
        kind: "resolution-choice",
        stackItemId: choice.stackItemId,
        step: choice.step,
        choiceId: choice.choiceId,
        cardInstanceIds: pays && pitch ? [pitch.card.id] : [],
    };
}

/** Issue #6676 — the one name the search gives a `name-card` window (CR 201.4a,
 *  an as-enters name CR 614.1c), or `null` when no card in sight is a legal
 *  answer. Without it the walk stopped at the window and scored the leaf with
 *  the spell spent and the permanent still staged — a Meddling Mage read as
 *  two lands tapped for nothing, so the Bot never cast one.
 *
 *  A name LOCK (`nameLockScopeOf`) names what it denies the opponent most
 *  (`rankNameLockName`, issue #10225 — the ranking the live default reads
 *  too); its window is a one-branch node (`nameLockCandidates`). Otherwise,
 *  and when no name bites an opponent, the fallback: the candidates are the PUBLIC objects — the staged entries,
 *  the stack, every battlefield, graveyard and face-up exile (a face-down
 *  exiled card keeps its real id in raw state, CR 406.3) — so the answer reads
 *  no information the chooser lacks. The chooser's own hand is left out on
 *  purpose: naming a card it holds would make a Meddling Mage lock its own
 *  controller in the playout. Sorted, so every world and every seed name the
 *  same card; legality through `isLegalNamedCard`, the predicate
 *  `applyNameCardSubmit` enforces. The live Brain answers the same window
 *  with its own default (`nameCardDefaultFor`, `src/lib/ai/bot-view.ts`). */
function nameCardAnswer(state: GameState, choice: PendingChoice): Move | null {
    // Issue #10225 — a name LOCK names what it denies the opponent most, by
    // the ranking the live Brain's default reads too. The opponent's hand is
    // read only where the chooser was shown it (`knownTo`, CR 701.20a): a
    // determinized hand is a guess, not knowledge.
    const scope = nameLockScopeForHead(state, choice);
    const locked =
        scope &&
        rankNameLockName(
            state,
            choice,
            scope,
            (name) => isLegalNamedCard(state, choice, name),
            (playerId, slot) =>
                playerId === choice.playerId ||
                (slot?.knownTo?.includes(choice.playerId) ?? false)
        );
    if (locked) return { kind: "name-card", cardName: locked };
    const seen: { card: Record<string, unknown> }[] = (
        state.stagedEntries ?? []
    )
        .map((entry) => entry.card)
        .concat(
            state.stack,
            state.players.flatMap((p) =>
                p.battlefield.concat(
                    p.graveyard,
                    p.exile.filter((card) => !isFaceDownExile(card))
                )
            )
        );
    const names = [
        ...new Set(
            seen.flatMap(({ card }) => {
                const name = tryGetDefinition(
                    (card as { id?: string }).id ?? ""
                )?.name;
                return name === undefined ? [] : [name];
            })
        ),
    ].sort();
    const cardName = names.find((name) =>
        isLegalNamedCard(state, choice, name)
    );
    return cardName === undefined ? null : { kind: "name-card", cardName };
}

/** Issue #8709 — a `name-card` whose effect seeks the name in the chooser's
 *  own library (CR 201.4) is a decision node: what the effect does depends on
 *  the name. An imperative body says so itself (`nameSoughtIn:
 *  "chooser-library"`): naming a card still in that library digs it out,
 *  naming one that is not reveals, and exiles, the whole library (Demonic
 *  Consultation, the Thassa's Oracle win). An Effect Script is read
 *  (`nameDugFromOwnLibrary`, issue #14754): naming a card among the top N
 *  puts it into hand, naming one the library does not hold bins all N.
 *  Neither is right in general, so the search weighs both rather than a
 *  valuation guess.
 *
 *  A name sought in a hand is the sibling node (`handSoughtNameCandidates`);
 *  the as-enters name is answered by `nameCardAnswer`. */
function librarySoughtNameIsSearchable(
    choice: PendingChoice,
    state: CandidateGateBoard | undefined
): boolean {
    return (
        choice.nameSoughtIn === "chooser-library" ||
        nameDugFromOwnLibrary(choice, state) !== undefined
    );
}

/** The candidates of a library-sought name (issue #8709): the most valuable
 *  distinct names still in the chooser's library, one branch each, plus ONE
 *  legal name that library does not hold — the branch that keeps nothing.
 *
 *  A dig of the top N reads only those N, so its names rank otherwise: first
 *  the cards the chooser knows are among them (a sure hit), then by the worth
 *  of every copy, since each copy raises the chance of a hit.
 *
 *  The library's CONTENT is the chooser's own deck, which it knows (only the
 *  order is hidden, and `determinize` shuffles only the order), so a name is
 *  a stable key across worlds. The absent name comes from the public objects
 *  and the chooser's own hand, sorted, so every world and every seed name the
 *  same card; when every one of them is also in the library there is no
 *  absent branch. Legality through `isLegalNamedCard`, the predicate
 *  `applyNameCardSubmit` enforces. */
const librarySoughtNameCandidates: ChoiceCandidateGenerator = (
    state,
    choice
) => {
    if (!librarySoughtNameIsSearchable(choice, state)) return [];
    const dig = nameDugFromOwnLibrary(choice, state);
    const chooser = getPlayer(state, choice.playerId);
    const nameOf = (card: CardInstanceState): string | undefined =>
        tryGetDefinition(String(card.card.id ?? ""))?.name;
    const inLibrary = new Map<string, number>();
    const cardList = chooser.library;
    const sureHits = new Set<string>();
    if (dig) {
        const known = knownLibraryIndices(
            cardList,
            chooser.id,
            computeLibraryTopRevealedPlayers(state).has(chooser.id) ||
                computeLibraryTopLookedAtPlayers(state).has(chooser.id)
        );
        for (let i = 0; i < known.length; i++) {
            if (known[i] >= dig.look) continue;
            const name = nameOf(cardList[known[i]]);
            if (name !== undefined) sureHits.add(name);
        }
    }
    for (let i = 0; i < cardList.length; i++) {
        const card = cardList[i];
        const name = nameOf(card);
        if (name === undefined) continue;
        const counted = inLibrary.get(name);
        if (counted !== undefined && !dig) continue;
        inLibrary.set(
            name,
            (counted ?? 0) + cardValueById(String(card.card.id ?? ""))
        );
    }
    const named = (cardName: string) => ({
        key: `name:${cardName}`,
        move: { kind: "name-card" as const, cardName },
    });
    const present = [...inLibrary.entries()]
        .filter(([name]) => isLegalNamedCard(state, choice, name))
        .sort(
            (a, b) =>
                Number(sureHits.has(b[0])) - Number(sureHits.has(a[0])) ||
                b[1] - a[1] ||
                (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)
        )
        .slice(0, CHOICE_TOP_K - 1)
        .map(([name]) => named(name));
    const absent = [
        ...new Set(
            (state.stagedEntries ?? [])
                .map((entry) => entry.card)
                .concat(
                    state.stack,
                    chooser.hand,
                    state.players.flatMap((p) =>
                        p.battlefield.concat(
                            p.graveyard,
                            p.exile.filter((card) => !isFaceDownExile(card))
                        )
                    )
                )
                .flatMap(({ card }) => {
                    const name = tryGetDefinition(
                        (card as { id?: string }).id ?? ""
                    )?.name;
                    return name === undefined ? [] : [name];
                })
        ),
    ]
        .sort()
        .find(
            (name) =>
                !inLibrary.has(name) && isLegalNamedCard(state, choice, name)
        );
    return absent === undefined ? present : present.concat([named(absent)]);
};

/** A `name-card` whose resolving script discards the named cards from a
 *  player's hand (CR 701.9, `nameSoughtInHandOf`) is a decision node too: a
 *  name in that hand strips every copy of it, any other name does nothing.
 *
 *  The candidates are the distinct legal names in that hand IN THIS WORLD.
 *  `determinize` keeps a hand card the chooser has been shown (`knownTo`, a
 *  CR 701.20a reveal) and fills every other slot from what the decklist still
 *  admits — copies already in public zones are struck from that pool — so a
 *  known card is a branch in every world, a decklist-only name only in the
 *  worlds that deal it, and ISMCTS availability weighs the two. With no deck
 *  knowledge the unknown slots are placeholders that name nothing. Ranked by
 *  the value of the copies the name would strip, name order breaking ties.
 *
 *  A miss is a branch only when nothing in the hand is a legal name, or the
 *  hand is the chooser's own: the one public legal name `nameCardAnswer`
 *  gives, so the walk resolves the spell rather than stopping at the window. */
const handSoughtNameCandidates: ChoiceCandidateGenerator = (state, choice) => {
    const ownerId = nameSoughtInHandOf(choice, state);
    const owner = state.players.find((p) => p.id === ownerId);
    if (!owner) return [];
    const stripped = new Map<string, number>();
    const cardList = owner.hand;
    for (let i = 0; i < cardList.length; i++) {
        const card = cardList[i];
        const id = String(card.card.id ?? "");
        const name = tryGetDefinition(id)?.name;
        if (name === undefined) continue;
        const known = stripped.get(name);
        if (known === undefined && !isLegalNamedCard(state, choice, name))
            continue;
        stripped.set(name, (known ?? 0) + cardValueById(id));
    }
    const named = (cardName: string) => ({
        key: `name:${cardName}`,
        move: { kind: "name-card" as const, cardName },
    });
    const hits = [...stripped.entries()]
        .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
        .slice(0, CHOICE_TOP_K - 1)
        .map(([name]) => named(name));
    if (hits.length > 0 && ownerId !== choice.playerId) return hits;
    const miss = nameCardAnswer(state, choice);
    return miss?.kind === "name-card" && !stripped.has(miss.cardName)
        ? hits.concat([named(miss.cardName)])
        : hits;
};

/** Whether a `name-card` is an in-tree node: its name is sought in the
 *  chooser's library, or in a hand its resolving script names. */
function nameCardIsSearchable(
    choice: PendingChoice,
    state: CandidateGateBoard | undefined
): boolean {
    return (
        librarySoughtNameIsSearchable(choice, state) ||
        nameSoughtInHandOf(choice, state) !== undefined ||
        nameLockIsSearchable(choice, state)
    );
}

/** Issue #10225 — an as-enters name whose entering card is a name LOCK
 *  (CR 614.12a; `nameLockScopeOf`) is an in-tree node, so the decision is
 *  the Bot's own and a blade entry can pin it. Reads only the staged entry,
 *  present on the projected state too. */
function nameLockIsSearchable(
    choice: PendingChoice,
    state: Pick<NameLockBoard, "stagedEntries"> | undefined
): boolean {
    return (
        state !== undefined &&
        isStacklessEntryPark(choice) &&
        nameLockScopeForHead(state, choice) !== undefined
    );
}

/** The name-lock node's ONE branch: `nameCardAnswer`'s ranked name (the
 *  denied value is not a term the evaluation reads, so more branches would
 *  tie and the pick would be rollout noise), else its legal fallback. */
const nameLockCandidates: ChoiceCandidateGenerator = (state, choice) => {
    const answer = nameCardAnswer(state, choice);
    return answer?.kind === "name-card"
        ? [{ key: `name:${answer.cardName}`, move: answer }]
        : [];
};

/** CR 733.2b — the answer to a shortcut proposal: accept every repetition,
 *  or name the FIRST one as where this seat acts differently. Accept is
 *  always offered. The deviation is offered only when the responder has a
 *  play at that point — a non-pass Move at its first priority inside
 *  repetition 1, reached through the `respondToShortcut` core on a copy:
 *  "acting differently" with nothing to act with only hands the proposer the
 *  loop to take by hand. The first repetition is the one deviation point
 *  offered: a later one meets the same plays with more of the loop's
 *  resource already on the proposer's side. */
const shortcutResponseCandidates: ChoiceCandidateGenerator = (
    state,
    choice
) => {
    const accept = {
        key: "shortcut:accept",
        move: { kind: "shortcut-response" } as Move,
    };
    const head = state.pendingChoices?.[0];
    if (head?.choiceId !== choice.choiceId || !choice.shortcut) {
        return [accept];
    }
    const probe = cloneGameState(state);
    const reached = respondToShortcutOnState(probe, choice.playerId, 1);
    if (
        !reached.deviated ||
        !enumerateMoves(probe, choice.playerId, { noRepeatLoop: true }).some(
            (m) => m.kind !== "pass"
        )
    ) {
        return [accept];
    }
    return [
        accept,
        {
            key: "shortcut:deviate:1",
            move: { kind: "shortcut-response", deviateAt: 1 },
        },
    ];
};

/** The `name-card` generator: one of the two sought-name shapes, the name
 *  lock, else none. */
const nameCardCandidates: ChoiceCandidateGenerator = (state, choice) =>
    librarySoughtNameIsSearchable(choice, state)
        ? librarySoughtNameCandidates(state, choice)
        : nameLockIsSearchable(choice, state)
          ? nameLockCandidates(state, choice)
          : handSoughtNameCandidates(state, choice);

/** The answers a SETTLE weighs at `choice` (issue #4896): the in-tree
 *  candidates — whatever the search would open at that node — else the one
 *  forced answer, else none. */
export function settleAnswers(state: GameState, choice: PendingChoice): Move[] {
    const inTree = choiceCandidates(state, choice).map((c) => c.move);
    if (inTree.length > 0) return inTree;
    const forced = forcedChoiceAnswer(state, choice);
    return forced ? [forced] : [];
}

// ---------------------------------------------------------------------------
// Reflexive CAST WINDOWS — Madness (CR 702.35a) and Rebound (CR 702.88a)
// ---------------------------------------------------------------------------

/** Stable identity of ONE cast variant of the same card: every announce-time
 *  axis `enumerateCastMoves` enumerates a separate Move for.
 *
 *  Targets go in by their RAW id, deliberately. Property 2 of this file's
 *  contract bans a per-world instance id from a tree key, but its rationale is
 *  hidden zones: `determinize` re-deals what the searcher cannot see, so the
 *  "same" library or opponent-hand card is a different object each iteration.
 *  A cast window's targets are not that — they are public objects (battlefield
 *  permanents, players, stack items) whose ids `determinize` never touches, so
 *  the raw id IS stable across worlds. `priorityMoveKey` (search.ts) makes the
 *  same call for the bot's own moves, and for the same reason.
 *
 *  This key previously collapsed each target to its CARD NAME, on the claim
 *  that two permanents sharing a name are interchangeable targets. They are
 *  not — they differ in controller, damage marked, tapped state, counters and
 *  attached Auras — and the collapse was not merely a shared statistics key:
 *  the caller's `seen` set DROPS a colliding candidate outright, so with two
 *  Grizzly Bears on the board exactly one Ephemerate cast survived and the Bot
 *  was structurally unable to blink the other (PR #2995 review finding 1). An
 *  over-collapsed key here deletes decisions; an under-collapsed one at worst
 *  splits statistics, so raw ids are the fail-safe direction. */
function castVariantIdentity(move: Move): string {
    if (move.kind !== "cast-spell") return "";
    return [
        move.chosenModeIds?.join("+") ?? "",
        move.alternativeCostId ?? "",
        move.chosenX === undefined ? "" : `X${move.chosenX}`,
        // CR 601.2b / 702.33 / 702.27 (PR #2995 review finding 3) — the three
        // axes this key omitted. `enumerateCastMoves` emits one Move PER
        // additional-cost leg ("discard a card or pay 3 life"), per Kicker
        // payment and per Buyback choice, and without them here the second of
        // any such pair collides and is dropped by the caller's `seen` set.
        // Unreachable today (no shipped madness/rebound card has one) — which
        // is exactly why it must go in now rather than be found by the card
        // that first does.
        move.additionalCostLegId ?? "",
        move.kickerPayments ? JSON.stringify(move.kickerPayments) : "",
        move.buybackPaid ? "buyback" : "",
        move.targets.map((t) => targetKey(t)).join(","),
    ].join("/");
}

/** Shared generator for the two REFLEXIVE CAST WINDOWS (issue #2983) — the
 *  Madness window (CR 702.35a: "cast it for its madness cost or put it into
 *  your graveyard") and the Rebound window (CR 702.88a: "you may cast this card
 *  from exile without paying its mana cost"). One helper, not two, because the
 *  two choices are structurally the same decision and differ only in which
 *  decline Move ends them (`.claude/rules` § extract-after-the-second).
 *
 *  Both were answered by a HARDCODED decline before this (`brain.ts`, ADR 0016
 *  minimal-legal policy), and because neither kind had a generator the head
 *  choice was not a decision node at all: `enumerateMoves` returned an empty
 *  list while it was open, so the playout simply stopped. The observable result
 *  was that a Madness card the Bot discarded was a card it threw away, and a
 *  Rebound spell was a spell it cast exactly once — and the exile-cast candidate
 *  set issue #2971 added was unreachable for a madness-exiled card, since the
 *  enumerator never ran while the blocking choice was open.
 *
 *  FAIL CLOSED (the issue's own rule): the decline is emitted ALWAYS and FIRST,
 *  and a cast branch is emitted only when the production enumerator itself
 *  offers one. An unaffordable madness cost and a rebound recast with no legal
 *  target both yield `[]` from `enumerateCastMoves`, so this returns the decline
 *  alone — never a cast the executor could not complete.
 *
 *  Self-pruning (property 1): the answer space here is not combinatorial to
 *  begin with — it is one specific card's own cast variants (modes, `{X}`,
 *  target groups), which `enumerateCastMoves` already bounds by
 *  `MAX_COMBINATIONS`, and `CHOICE_TOP_K` caps what actually opens. */
function castWindowCandidates(
    state: GameState,
    choice: PendingChoice,
    declineMove: Move
): Omit<ChoiceCandidate, "prior">[] {
    // The decline leads: it is the branch that is legal unconditionally, so a
    // node always has at least one answer and the search can never stall on
    // this window however the cast half resolves.
    const out: Omit<ChoiceCandidate, "prior">[] = [
        { key: `${choice.kind}:decline`, move: declineMove },
    ];

    const cardInstanceId = choice.cardInstanceId;
    if (!cardInstanceId) return out;
    const caster = state.players.find((p) => p.id === choice.playerId);
    if (!caster) return out;

    // CR 400.7 — the card sits in its OWNER's exile, which for both mechanisms
    // is the chooser's own; scanning every player's pile anyway costs nothing
    // and mirrors the enumerator's own cross-player exile scan (issue #2971).
    let zoneOwner: PlayerState | undefined;
    let card: CardInstanceState | undefined;
    const pList = state.players;
    for (let i = 0; i < pList.length; i++) {
        const p = pList[i];
        const found = p.exile.find((c) => c.id === cardInstanceId);
        if (found) {
            zoneOwner = p;
            card = found;
            break;
        }
    }
    if (!card || !zoneOwner) return out;

    // The SAME two gates the enumerator's exile branch applies (`moves.ts`), in
    // the same order — this is not a second legality opinion, it is the one the
    // server would apply to the `announceCast` the executor is about to fire.
    if (!exileCastPermitted(state, card, caster.id)) return out;
    if (
        !getLegalActions(state, zoneOwner, card, false, caster.id).includes(
            "cast"
        )
    ) {
        return out;
    }

    const seen = new Set<string>();
    const moveList = enumerateCastMoves(state, caster, card, {
        castFromZone: "exile",
    });
    for (let i = 0; i < moveList.length; i++) {
        const move = moveList[i];
        // Self-pruning (contract property 1), and here it is also what KEEPS
        // the decline (PR #2995 review finding 2). `choiceCandidates` slices
        // the node to `CHOICE_TOP_K` by prior, and every cast variant carries
        // the same prior — strictly above the decline's. So with 8 or more
        // variants the decline sorted last and was cut, and the tree held no
        // branch in which the Bot declined at all: for a targeted madness card
        // with many legal "any target" choices (Fiery Temper), putting the card
        // in the graveyard — the very decision this issue exists to give it —
        // became unreachable. Stopping one short of K, with the decline already
        // in `out`, makes the emitted set survive the slice intact. Same
        // `out.length >= CHOICE_TOP_K` idiom `handPickCandidates` uses above.
        if (out.length >= CHOICE_TOP_K) break;
        const key = `${choice.kind}:cast:${stableCardIdentity(card)}:${castVariantIdentity(move)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ key, move });
    }
    return out;
}

/** CR 702.35a — the Madness cast window. Declining bins the card
 *  (`declineMadness`, gre/madness.ts), so the decline is a REAL cost here:
 *  the card is gone either way, the only question is whether it is gone to the
 *  graveyard or onto the stack. */
const madnessCastCandidates: ChoiceCandidateGenerator = (state, choice) =>
    castWindowCandidates(state, choice, { kind: "madness-decline" });

/** CR 702.88a — the Rebound cast window. Declining leaves the card exiled
 *  (CR 702.88c) with its markers cleared, so the recast is lost for good; the
 *  cast half costs nothing but the targets it must legally name. */
const reboundCastCandidates: ChoiceCandidateGenerator = (state, choice) =>
    castWindowCandidates(state, choice, { kind: "rebound-decline" });

// ---------------------------------------------------------------------------
// Ordered top-of-library placement — Scry (CR 701.22), Surveil (CR 701.25),
// Ponder-style reordering, and Explore's keep-or-bin tail (CR 701.44a).
// Issue #2996.
// ---------------------------------------------------------------------------

/** How many policy answers `orderTopCandidates` ever emits — property 1 of this
 *  file's contract, made a number.
 *
 *  The honest answer space is "which SUBSET of the looked-at cards stays on
 *  top, in which ORDER": `sum_k C(n,k)·k!` — 5 answers at n=2, 16 at n=3, 65 at
 *  n=4. Enumerating it and letting `CHOICE_TOP_K` truncate would make the
 *  ADMISSION alphabetical rather than considered, which is exactly the failure
 *  `libraryTargetWorth`'s doc calls out for `search-library`. So the generator
 *  emits four POLICY answers instead, independent of `n`: keep everything, bin
 *  the single worst, keep only the best, bin everything. Deduplicated by key,
 *  they collapse to exactly two at `n = 1` — which IS Explore's keep-or-bin —
 *  and never exceed four however wide the look window.
 *
 *  ORDER within the kept list is never a branch: the kept cards always go back
 *  best-first (the pre-#2996 default, and the draw order that follows from
 *  wanting the best card next). A reorder-only choice therefore has nothing to
 *  decide, and this generator declines it outright (see
 *  {@link orderTopIsSearchable}). */
export const ORDER_TOP_MAX_CANDIDATES = 4;

/** Whether an `order-top` choice is a real decision at all.
 *
 *  `destination: "none"` (Ponder / Index — "put them back in any order") is the
 *  reorder-only shape: every looked-at card stays on top and only the ORDER
 *  changes, which this generator does not branch on. It is also the one shape
 *  where a non-empty second list is not merely pointless but WRONG —
 *  `SpellContext.orderTop` moves nothing for `"none"`, then reorders the kept
 *  cards assuming they are the library's top run, and throws when they are not.
 *  Declining it here keeps the minimal-legal default (`brain.ts`) answering it,
 *  exactly as before.
 *
 *  Fewer than two looked-at cards is not a decline: at `n = 1` the keep-or-bin
 *  IS the decision (Explore, CR 701.44a). An EMPTY window is (a choice the
 *  engine never raises — `orderTop` returns early on an empty library). */
function orderTopIsSearchable(choice: PendingChoice): boolean {
    if (choice.kind !== "order-top") return false;
    if (choice.destination === undefined || choice.destination === "none") {
        return false;
    }
    return (choice.candidateIds?.length ?? 0) > 0;
}

/** What ONE looked-at card is worth in each of the two zones it can land in.
 *
 *  `kept` is its worth as the next draw — `libraryTargetWorth` with no
 *  destination, the same pricing every other library-facing generator uses (a
 *  land is priced against the searcher's own mana development, everything else
 *  through `OP_VALUERS`).
 *
 *  `binned` is its worth AFTER the choice sends it away, and the whole point is
 *  that this is a different number per destination, not a constant zero:
 *
 *    * `library-bottom` (scry, CR 701.22) — the card is gone for the rest of
 *      the game in any realistic line, so it is worth nothing. This is what
 *      makes binning a dead card free.
 *    * `graveyard` (surveil, CR 701.25; Explore's nonland tail, CR 701.44a) —
 *      a graveyard is a DEAD ZONE by default but not always, and
 *      `libraryTargetWorth`'s own graveyard leg (issue #3041) already answers
 *      "what is this card worth in a graveyard" against real reach: recursion
 *      the owner holds, or the card being usable from there on its own. Reused
 *      verbatim rather than re-derived, so a reanimation target surveilled into
 *      the yard prices HIGH and binning it reads as a gain — with zero card
 *      names and no archetype classifier (ADR 0102).
 *
 *  The DIFFERENCE (`kept - binned`) is what a bin gives up, and it is the
 *  number the hint carries. */
function orderTopCardWorth(
    state: GameState,
    searcherId: string,
    card: CardInstanceState,
    destination: LibraryDestination,
    recursionAccess?: { playerId: string; hasAccess: boolean }
): { kept: number; binned: number } {
    const kept = libraryTargetWorth(state, searcherId, card);
    if (destination !== "graveyard") return { kept, binned: 0 };
    return {
        kept,
        binned: libraryTargetWorth(state, searcherId, card, undefined, {
            destination: "graveyard",
            ...(recursionAccess ? { recursionAccess } : {}),
        }),
    };
}

/** `order-top` (CR 701.22 Scry / 701.25 Surveil / 701.44a Explore): the four
 *  policy partitions of the looked-at window described on
 *  {@link ORDER_TOP_MAX_CANDIDATES}.
 *
 *  POLARITY. `PendingChoice.zoneOwnerId` names a library that is NOT the
 *  chooser's (CR 701.29 fateseal — Jace, the Mind Sculptor's +2 looks at the
 *  TARGET player's library and the CONTROLLER decides). The ranking is the same
 *  question with the sign flipped: for your own library the best card belongs
 *  on top, for theirs it belongs at the bottom. Handled as a single comparator
 *  flip rather than a second code path — the worth functions are the same ones
 *  either way, and the pricing is asked of the LIBRARY OWNER (whose draw it
 *  is, whose graveyard the card would land in per CR 400.7), never of the
 *  chooser.
 *
 *  KEY STABILITY (property 2). Keys name the POLICY, not the cards: the same
 *  four keys appear in every determinization, so the node's statistics
 *  accumulate across iterations even though the ids inside each move are
 *  re-read from the current world. That is the property an id- or
 *  identity-derived key would lose here, and it costs nothing — the policies
 *  are exhaustive over what the generator will ever answer. */
const orderTopCandidates: ChoiceCandidateGenerator = (state, choice) => {
    if (!orderTopIsSearchable(choice)) return [];
    const destination = choice.destination as LibraryDestination;
    const ownerId = choice.zoneOwnerId ?? choice.playerId;
    const owner = getPlayer(state, ownerId);
    const forOpponent = ownerId !== choice.playerId;

    const allow = new Set(choice.candidateIds ?? []);
    // The window must still be the library's TOP RUN, not merely present
    // somewhere in it. That is the invariant `SpellContext.orderTop`'s resume
    // actually requires: after the second-zone cards leave it does
    // `library.splice(0, m)` and throws `Card … not in kept top of library` if
    // the kept cards are not the top `m`. The submit path cannot catch it —
    // it validates MEMBERSHIP and the partition, never POSITION — and the only
    // other thing upholding it inside the search is `determinize`'s peek pin,
    // two modules away and keyed on the queue HEAD. Checking it here makes the
    // generator self-sufficient: a world whose top run has been disturbed
    // yields no candidates, and the choice falls back to the minimal-legal
    // default instead of an uncaught throw out of `applyMoveInSearch`
    // (PR review finding 3).
    const looked = owner.library.slice(0, allow.size);
    if (looked.length === 0 || looked.length !== allow.size) return [];
    if (!looked.every((c) => allow.has(c.id))) return [];

    // Hoisted once per node, not once per card — the player-level half of the
    // graveyard reach gate (see `graveyardFindWorth`'s note; it measured 3.6x
    // on a graveyard-bound pool).
    const recursionAccess =
        destination === "graveyard"
            ? graveyardRecursionAccessFor(state, owner.id)
            : undefined;

    const priced = looked.map((card) => ({
        card,
        ...orderTopCardWorth(
            state,
            owner.id,
            card,
            destination,
            recursionAccess
        ),
    }));
    // What keeping this card on top is worth TO THE CHOOSER.
    //
    // `kept - binned` is what leaving it on top gives up relative to sending it
    // away, priced from the LIBRARY OWNER's point of view — it is their draw
    // and, per CR 400.7, their graveyard. For an ordinary scry the chooser IS
    // the owner and the two coincide. For CR 701.29 fateseal they are
    // opposites: a bomb on the opponent's top is worth NEGATIVE to the player
    // deciding where it goes.
    //
    // The flip therefore belongs HERE, in the one value function, not in the
    // ranking comparator alone. It used to live only in the comparator, so the
    // ordering was right while the HINT the prior reads was still owner's-eye:
    // burying the opponent's Craw Wurm scored as `materialGivenUp`, and
    // `orderTopPrior` ranked Jace, the Mind Sculptor's whole +2 BELOW leaving
    // the bomb on top (PR review finding 1).
    const chooserValue = (p: (typeof priced)[number]): number =>
        forOpponent ? p.binned - p.kept : p.kept - p.binned;

    // Highest chooser-value on top: the best card for your own library, the
    // worst for theirs. Ties break on the stable card identity so the ordering
    // — and therefore every emitted move — is deterministic across worlds.
    const ranked = priced.slice().sort((a, b) => {
        const delta = chooserValue(b) - chooserValue(a);
        if (delta !== 0) return delta;
        const ka = stableCardIdentity(a.card);
        const kb = stableCardIdentity(b.card);
        return ka < kb ? -1 : ka > kb ? 1 : 0;
    });

    const submit = (
        keep: (typeof ranked)[number][],
        bin: (typeof ranked)[number][]
    ): Move => ({
        kind: "resolution-choice",
        stackItemId: choice.stackItemId,
        step: choice.step,
        choiceId: choice.choiceId,
        cardInstanceIds: keep.map((p) => p.card.id),
        secondZoneIds: bin.map((p) => p.card.id),
    });

    // The four policies, in the order they are written into the answer set.
    // `split(k)` keeps the first k of `ranked` and bins the rest.
    const split = (k: number): { keep: number } | null =>
        k < 0 || k > ranked.length ? null : { keep: k };
    const policies = [
        split(ranked.length), // keep everything (the pre-#2996 default)
        split(ranked.length - 1), // bin the single worst
        split(1), // keep only the best
        split(0), // bin everything
    ];

    // What a binned card is REPLACED BY — the axis the whole decision turns on.
    //
    // An ordered-top answer never destroys material: it decides WHICH CARD YOU
    // SEE NEXT. So a bin costs its card's worth only relative to whatever takes
    // its place in the draw order, and that is the REST OF THE LIBRARY's mean
    // worth, priced with the same function as the window itself. Measured
    // against an absolute zero instead, every bin reads as a pure loss and the
    // prior can order the policies but never prefer one; measured against the
    // window's OWN mean it collapses to zero exactly when the window is
    // homogeneous — which is the commonest shape there is ("I scryed two and
    // they are both blanks"), and the one where binning is most obviously
    // right.
    //
    // Determinism across iterations: for the observer's OWN library
    // `determinize` re-orders but never re-deals, so this mean is invariant
    // across worlds and the node's statistics accumulate cleanly. For a
    // fateseal (CR 701.29) it is genuinely uncertain and varies per world, as
    // it should — the candidate KEYS name the policy rather than the number,
    // so the node still accumulates.
    //
    // The whole remainder is read, never a prefix: a prefix would depend on
    // `determinize`'s shuffle and make the prior differ between two worlds that
    // hold the same cards. This is the same O(library) pass
    // `searchLibraryCandidates` already pays at a tutor node, and it is paid
    // once per choice-node visit (`choiceCandidates` memoizes).
    const remainder = owner.library.slice(looked.length);
    const remainderMean =
        remainder.length === 0
            ? // Nothing left to draw instead (CR 704.5b territory): binning
              // gains nothing and gives up whatever it gives up.
              0
            : remainder.reduce(
                  (sum, card) =>
                      sum + libraryTargetWorth(state, owner.id, card),
                  0
              ) / remainder.length;
    // Same currency as `chooserValue`, so the fateseal flip applies here too:
    // for a foreign library a good replacement is bad news for the chooser.
    const replacement = forOpponent ? -remainderMean : remainderMean;

    const out: Omit<ChoiceCandidate, "prior">[] = [];
    const seen = new Set<string>();
    for (let i = 0; i < policies.length; i++) {
        const policy = policies[i];
        if (!policy) continue;
        // `split(n)` and `split(n-1)` coincide at n = 1, as do `split(1)` and
        // `split(0)` — dedupe by the policy key so a one-card window opens
        // exactly the two branches it has (keep / bin).
        const key = `order-top:keep${policy.keep}of${ranked.length}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const keep = ranked.slice(0, policy.keep);
        const bin = ranked.slice(policy.keep);
        // Per binned card: how much WORSE than the replacement it was
        // (`gained` — binning it is an upgrade) or how much BETTER
        // (`givenUp` — binning it throws value away), both in `chooserValue`'s
        // currency, so a fateseal reads correctly without a second branch.
        //
        // The replacement is subtracted PER BINNED CARD, not once: binning two
        // blanks off a scry 2 promotes two draws, not one.
        let givenUp = 0;
        let gained = 0;
        for (let j = 0; j < bin.length; j++) {
            const p = bin[j];
            const delta = chooserValue(p) - replacement;
            if (delta > 0) givenUp += delta;
            else gained += -delta;
        }
        out.push({
            key,
            move: submit(keep, bin),
            hint: { materialGivenUp: givenUp, materialGained: gained },
        });
    }
    // The cap is applied to the OUTPUT rather than trusted of the loop: the
    // policy list above is four entries and dedupe only shrinks it, so this
    // never binds today — but that is a property of this function's body, not
    // of its contract, and the contract is what callers and `CHOICE_TOP_K`
    // budget against (PR review nit).
    return out.slice(0, ORDER_TOP_MAX_CANDIDATES);
};

// ---------------------------------------------------------------------------
// Look and distribute (look-distribute)
// ---------------------------------------------------------------------------

/** `look-distribute` (CR 401.4 — Impulse, Stock Up, Narset, Thassa's Oracle):
 *  look at the top N, KEEP up to `max` of them (to the hand or back on top,
 *  `keepTo`), the rest to `destination`.
 *
 *  Issue #4899 — the kind had no generator, so it was no decision node and,
 *  worse, a wall for every settle: `choiceCandidates` answered `[]`, the 1-ply
 *  probe bailed on the suspended resolution, and whatever the SAME resolution
 *  does after the keep never reached a scored state. Thassa's Oracle is the
 *  sharp shape: its win check (CR 104.2b) is the Op after the keep, so a cast
 *  that wins on the spot read as a 1/3 body.
 *
 *  The answers are the search-library ones (property 1): one candidate LED BY
 *  each distinct keep-eligible identity, the remaining keep slots filled
 *  greedily by the same ranking, then the empty keep when the count admits it
 *  ("up to one", `optional`). Keys name the kept cards' identities
 *  (`stableSetIdentity`), never ids (property 2). The un-kept cards ride the
 *  submission's auto-bottom (no `secondZoneIds`) — every shipped user is a
 *  random or unordered rest, and the submit handler accepts the keep alone.
 *
 *  ORDER IS THE PRIOR. `heuristicChoicePrior` is flat for this kind, so
 *  `topKByPrior` keeps the order written here and the node opens the best keep
 *  first and the empty keep LAST (PR review). No `materialGained` hint either:
 *  nothing reads one for this kind, and a keep to the library top or to a
 *  face-down exile (Hideaway, the same kind) is not hand worth gained.
 *
 *  POLARITY, as for `order-top`: the worth is priced for the LIBRARY OWNER
 *  (it is their hand or their next draw), and a chooser who is not the owner
 *  (an opponent choosing from the owner's window — "an opponent chooses one of
 *  them") ranks it the other way round. That branch is reached only inside the
 *  search's OWN worlds: `determinize` pins the window for the chooser alone, so
 *  at the root of a search by the library's owner the window is unpinned,
 *  fails the top-run check below and yields nothing — the settle then stops
 *  at the choice exactly as it did before this generator existed.
 *
 *  The window must still be the library's top run, as for `order-top`: a
 *  disturbed world yields no candidates rather than a throw. */
const lookDistributeCandidates: ChoiceCandidateGenerator = (state, choice) => {
    const ownerId = choice.zoneOwnerId ?? choice.playerId;
    const owner = getPlayer(state, ownerId);
    const forOpponent = ownerId !== choice.playerId;

    const allow = new Set(choice.candidateIds ?? []);
    const looked = owner.library.slice(0, allow.size);
    if (looked.length === 0 || looked.length !== allow.size) return [];
    if (!looked.every((c) => allow.has(c.id))) return [];

    const submit = (cards: CardInstanceState[]): Move => ({
        kind: "resolution-choice",
        stackItemId: choice.stackItemId,
        step: choice.step,
        choiceId: choice.choiceId,
        cardInstanceIds: cards.map((c) => c.id),
    });

    const min = getPendingChoiceMin(choice.count);
    const none: Omit<ChoiceCandidate, "prior">[] =
        min <= 0 ? [{ key: "look-distribute:none", move: submit([]) }] : [];
    // The empty keep keeps its slot under the cap.
    const leadCap = CHOICE_TOP_K - none.length;

    // Narset's "noncreature, nonland" gate (issue #1266): only `eligibleIds`
    // may be KEPT; the rest of the window can only go to `destination`.
    const eligible = choice.eligibleIds ? new Set(choice.eligibleIds) : null;
    const pool = eligible ? looked.filter((c) => eligible.has(c.id)) : looked;
    const take = Math.min(getPendingChoiceMax(choice.count), pool.length);
    if (take <= 0 || take < min) return none;

    const ranked = pool
        .map((card) => {
            const worth = libraryTargetWorth(state, ownerId, card);
            return {
                card,
                identity: stableCardIdentity(card),
                value: forOpponent ? -worth : worth,
            };
        })
        .sort(
            (a, b) =>
                b.value - a.value ||
                (a.identity < b.identity ? -1 : a.identity > b.identity ? 1 : 0)
        );

    const out: Omit<ChoiceCandidate, "prior">[] = [];
    const categories = choice.categories;
    const seenIdentities = new Set<string>();
    const seenKeys = new Set<string>();
    for (let i = 0; i < ranked.length; i++) {
        const lead = ranked[i];
        if (out.length >= leadCap) break;
        if (seenIdentities.has(lead.identity)) continue;
        seenIdentities.add(lead.identity);
        const picked = [lead];
        for (let j = 0; j < ranked.length; j++) {
            const other = ranked[j];
            if (picked.length >= take) break;
            if (other.card.id === lead.card.id) continue;
            // Issue #1364 (Atraxa) — a categorised keep admits only sets with
            // an injective card → category assignment; an illegal submission
            // throws out of the search, so it is pruned here.
            if (
                categories &&
                !canAddCategorizedPick(
                    categories,
                    picked.map((p) => p.card.id),
                    other.card.id
                )
            ) {
                continue;
            }
            picked.push(other);
        }
        if (picked.length < min) continue;
        const cards = picked.map((p) => p.card);
        const key = `look-distribute:${stableSetIdentity(cards)}`;
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);
        out.push({ key, move: submit(cards) });
    }
    return out.concat(none);
};

// ---------------------------------------------------------------------------
// Pick from a known library window (choose-library-card)
// ---------------------------------------------------------------------------

/** The `choose-library-card` picks this generator answers: the chooser picks
 *  from its OWN library. Another player's window is an ADVERSARIAL pick
 *  (Intuition asks the opponent which card its caster keeps) and a categorised
 *  one owes a card per category; both stay on the `brain.ts` policy. */
function ownLibraryPickIsSearchable(choice: PendingChoice): boolean {
    return (
        (choice.zoneOwnerId ?? choice.playerId) === choice.playerId &&
        choice.categories === undefined
    );
}

/** `choose-library-card` (CR 701.20e, issue #14640): pick among the cards of
 *  the chooser's own library that an earlier Op of the same effect showed it
 *  ("you may reveal a creature card … from among them", "you may put it onto
 *  the battlefield").
 *
 *  Without a generator the minimal-legal default answered it: nothing for a
 *  "you may", and the WORST card for a mandatory pick, the adversarial answer
 *  another player's window wants.
 *
 *  The answers are the look-and-distribute ones: one candidate led by each
 *  distinct identity, best first, the remaining slots filled by the same
 *  ranking, and the empty pick last when the count admits it (the prior is flat
 *  for this kind, so the order written here is the order the node opens). The
 *  pool is `candidateIds` alone: the engine already applied the effect's
 *  filter, so the candidates need not be the library's top run. */
const libraryPickCandidates: ChoiceCandidateGenerator = (state, choice) => {
    if (!ownLibraryPickIsSearchable(choice)) return [];
    const allow = new Set(choice.candidateIds ?? []);
    const pool = getPlayer(state, choice.playerId).library.filter((c) =>
        allow.has(c.id)
    );
    const submit = (cards: CardInstanceState[]): Move => ({
        kind: "resolution-choice",
        stackItemId: choice.stackItemId,
        step: choice.step,
        choiceId: choice.choiceId,
        cardInstanceIds: cards.map((c) => c.id),
    });

    const min = getPendingChoiceMin(choice.count);
    const none: Omit<ChoiceCandidate, "prior">[] =
        min <= 0 ? [{ key: "choose-library-card:none", move: submit([]) }] : [];
    const take = Math.min(getPendingChoiceMax(choice.count), pool.length);
    if (take <= 0 || take < min) return none;

    const ranked = pool
        .map((card) => ({
            card,
            identity: stableCardIdentity(card),
            worth: libraryTargetWorth(state, choice.playerId, card),
        }))
        .sort(
            (a, b) =>
                b.worth - a.worth ||
                (a.identity < b.identity ? -1 : a.identity > b.identity ? 1 : 0)
        );
    const out: Omit<ChoiceCandidate, "prior">[] = [];
    const seen = new Set<string>();
    for (let i = 0; i < ranked.length; i++) {
        const lead = ranked[i];
        // The empty pick keeps its slot under the cap.
        if (out.length >= CHOICE_TOP_K - none.length) break;
        const cards = [lead, ...ranked.filter((r) => r !== lead)]
            .slice(0, take)
            .map((r) => r.card);
        const key = `choose-library-card:${stableSetIdentity(cards)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ key, move: submit(cards) });
    }
    return out.concat(none);
};

// ---------------------------------------------------------------------------
// Simultaneous-trigger ordering (trigger-order)
// ---------------------------------------------------------------------------

/** `trigger-order` (CR 603.3b, ADR 0058): ONE candidate, the slice in
 *  collection order — the identical canonical answer `legalActions.ts` gives
 *  the human path and `chooseResolution` (`src/lib/ai/brain.ts`) gives outside
 *  the search. Self-ordering one's OWN triggers is tactically immaterial, so
 *  the move space stays flat (one action, not N!) and the ISMCTS budget is
 *  spent on decisions that matter.
 *
 *  Registered because an UNREGISTERED kind is not "answered by a default" — it
 *  is a wall: `choiceCandidates` returns `[]`, `decidingPlayer` returns null,
 *  and both the descent and the rollout stop and leaf-score the position right
 *  there. For a trigger batch raised at declare-attackers that means an attack
 *  branch scored with its attackers tapped and NO combat damage, against a
 *  `pass` branch that rolls out in full — attacking systematically undervalued
 *  exactly where the batch is commonest (two DIFFERENT attack triggers: a
 *  battle-cry creature beside an exalted one, two distinct Hierarchs). Issue
 *  #3222 made the emission reach the search; this is what keeps the search
 *  able to walk past it. */
const triggerOrderCandidates: ChoiceCandidateGenerator = (_state, choice) => [
    {
        key: "trigger-order:collection",
        move: {
            kind: "resolution-choice",
            stackItemId: choice.stackItemId,
            step: choice.step,
            choiceId: choice.choiceId,
            cardInstanceIds: (choice.candidateIds ?? []).slice(),
        },
    },
];

/** The applicability gate `sacrificePermanentsCandidates` declines on — hoisted
 *  out so gate and generator are ONE predicate (the same discipline
 *  `handPickIsSearchable` follows). A choice that forces nothing
 *  (`max === 0`) is no decision. */
function sacrificePermanentsIsSearchable(choice: PendingChoice): boolean {
    return getPendingChoiceMax(choice.count) > 0;
}

/** `sacrifice-permanents` (CR 701.21a), issue #3377.
 *
 *  Registered as an in-tree node for a reason that is NOT primarily about
 *  picking better victims: with no generator at all, `settleStackForBreakdown`
 *  cannot get past the suspended choice, so every probe that resolves a spell
 *  or ability leading to one SCORES THE BODY WITHOUT THE COST. Measured on
 *  Kjeldoran Dead (a 3/1 whose ETB sacrifices one of your own creatures,
 *  CR 701.21): the settle stopped with `pendingChoices: ["sacrifice-permanents"]`
 *  still standing and the margin read 512 with BOTH creatures on the
 *  battlefield — the entering body credited, the sacrifice it pays for
 *  invisible. That is the same shape issue #3293 documents for `policyValue`:
 *  a suspended resolution is not a ply boundary, and scoring one is how the
 *  policy learns to want a body that is already dead.
 *
 *  Covers MANDATORY picks (`min > 0`), deliberately unlike
 *  `handPickCandidates`, which scopes itself to the optional shape and leaves
 *  mandatory hand picks off the tree as "costs already priced elsewhere". A
 *  forced sacrifice is exactly a cost that was NOT priced anywhere: it is the
 *  gap this generator closes.
 *
 *  Self-pruning the same way (property 1): one branch per distinct card
 *  IDENTITY, cheapest-first, top-K — never the 2^n subset lattice. A `count`
 *  above 1 (annihilator N, CR 702.86a; Portal to Phyrexia) takes the
 *  cheapest-worth PREFIX led by each distinct identity rather than enumerating
 *  combinations, the same containment `searchLibraryCandidates` and
 *  `handPickCandidates` use.
 *
 *  The POLICY is the cheapest-first top-K admission cut itself, stated plainly
 *  rather than dressed up (review finding 4): `heuristicChoicePrior` has no
 *  `sacrifice-permanents` leg, so every candidate this emits carries
 *  `NEUTRAL_PRIOR` and the ordering that survives is which branches were
 *  emitted at all. On a pool wider than `CHOICE_TOP_K` distinct identities the
 *  expensive victims are therefore pruned out of the answer set, not merely
 *  ranked below — "a candidate that was never emitted is one no amount of
 *  reward can choose". `materialGivenUp` is carried anyway, as the hook a
 *  prior leg would read; it is not consulted today.
 *
 *  The ranking is `sacrificeRankWorths` — battlefield worth, ordered so a mana
 *  rock goes before any creature or nonbasic land and a basic before any
 *  nonbasic land
 *  — and every set is closed under those orders. One extra set keeps the
 *  untapped creatures for as long as the rest can pay. */
const sacrificePermanentsCandidates: ChoiceCandidateGenerator = (
    state,
    choice
) => {
    if (!sacrificePermanentsIsSearchable(choice)) return [];
    const owner = getPlayer(state, choice.zoneOwnerId ?? choice.playerId);
    const allow = choice.candidateIds ? new Set(choice.candidateIds) : null;
    // Through the SAME two gates `pendingChoiceSubmit` enforces — the
    // eligibility allow-list and `matchesPermanentFilter` over the EFFECTIVE
    // view (CR 202.2, so colour/tapped filters see populated colours). A
    // candidate this generator emits that the submit path would reject is not
    // a worse branch, it is a THROW mid-search, so the two must read the same
    // predicate rather than two copies of it.
    const pool = owner.battlefield.filter(
        (c) =>
            (!allow || allow.has(c.id)) &&
            (!choice.filter ||
                matchesPermanentFilter(
                    effectivePermanentView(state, c),
                    choice.filter
                ))
    );
    if (pool.length === 0) return [];

    // CR 608.2b — the requirement clamps to what is actually there.
    const max = Math.min(getPendingChoiceMax(choice.count), pool.length);
    const min = Math.min(
        Math.max(0, getPendingChoiceMin(choice.count)),
        pool.length
    );
    const pick = Math.max(min, 1);
    if (pick > max) return [];

    const submit = (cards: CardInstanceState[]): Move => ({
        kind: "resolution-choice",
        stackItemId: choice.stackItemId,
        step: choice.step,
        choiceId: choice.choiceId,
        cardInstanceIds: cards.map((c) => c.id),
    });

    const out: Omit<ChoiceCandidate, "prior">[] = [];
    // The DECLINE branch, for an OPTIONAL sacrifice (`min: 0` — "you MAY
    // sacrifice"). Registering this kind without it does not fix the gap, it
    // FLIPS ITS SIGN: before, the choice was not a search node at all and the
    // ADR 0016 heuristic declined; with the kind searchable and no empty
    // submission, the search has only sacrificing branches to pick from and
    // the bot can never say no. Measured on Gut, True Soul Zealot
    // (`sets/clb/red.cards.ts`, `count: { min: 0, max: 1 }`): the sole candidate was
    // the 6/4 Craw Wurm, so the bot ate its best creature to make a 4/1
    // Skeleton. Grist, the Hunger Tide's −2 (`sets/mh2/multicolor.cards.ts`) is the
    // other shipped shape. The driver's `chooseOwedChoiceAction` safety net
    // cannot cover it, because the search DOES yield a move.
    //
    // Emitted the same way `searchLibraryCandidates` emits its own decline, and
    // for the same reason: declining an optional cost can be right, so it must
    // be a branch that is weighed rather than one that is missing.
    if (min <= 0) {
        out.push({
            key: "sacrifice-permanents:none",
            move: submit([]),
            hint: { materialGivenUp: 0 },
        });
    }

    const rank = sacrificeRankWorths(state, pool);
    const givenList = cheapestPrefixSets(
        state,
        pool,
        pick,
        CHOICE_TOP_K - out.length,
        {
            worth: (card) => rank.get(card.id)!,
            goesFirst: sacrificeGoesFirst,
            // CR 509.1a — only an untapped creature can block, and a forced
            // sacrifice before blocks (annihilator, CR 702.86a) decides which
            // ones are left. Without a set that keeps them, every branch gives
            // up the same cheapest bodies and no reward can choose to block.
            spare: (card) => isCreature(card) && !card.isTapped,
        }
    );
    for (let i = 0; i < givenList.length; i++) {
        const given = givenList[i];
        out.push({
            key: `sacrifice-permanents:${given.setKey}`,
            move: submit(given.cards),
            hint: { materialGivenUp: given.worth },
        });
    }
    return out;
};

/** How {@link cheapestPrefixSets} ranks a pool. Omitted, every member is
 *  priced by the zone-blind `prospectiveCardWorth` and no order is imposed.
 *
 *  - `worth`: the ranking currency (a forced sacrifice passes
 *    `sacrificeRankWorths`, already a linear extension of `goesFirst`).
 *  - `goesFirst(a, b)`: `a` must be in any emitted set that holds `b`. A lead
 *    brings its own predecessors along, and the fill walks the ranking in
 *    order, so every emitted set is closed under it.
 *  - `spare`: members one extra set keeps for as long as the rest can pay —
 *    the cheapest set drawn with them ranked last.
 *  - `spareEach`: every identity is left out of at least one set — for each
 *    one the prefix sets always give up, the cheapest set without it
 *    (issue #12175). At `pool.length <= limit` the guarantee is whole. */
type PrefixRanking = {
    worth?: (card: CardInstanceState) => number;
    goesFirst?: (a: CardInstanceState, b: CardInstanceState) => boolean;
    spare?: (card: CardInstanceState) => boolean;
    spareEach?: boolean;
};

type PrefixSet = { cards: CardInstanceState[]; setKey: string; worth: number };

/** The `pick`-member sets a chooser gives up from `pool`, at most `limit` of
 *  them: one per distinct card IDENTITY leading a cheapest-first prefix
 *  (issue #3377), never the 2^n subset lattice — plus, under
 *  `ranking.spare`, the cheapest set that keeps the spared members, second
 *  so the limit never cuts it.
 *
 *  Distinct SETS, not distinct orders (review finding 2). The prefix walk
 *  reaches the same set from several leads — measured, three of five branches
 *  on a 5-creature pool at `count: 3` were one set in three orders — and
 *  duplicates cost twice: top-K slots that carry nothing, and an in-tree split
 *  of one set's UCB visits across siblings, which makes it look LESS explored
 *  than a single-node rival with the same total. */
function cheapestPrefixSets(
    state: GameState,
    pool: readonly CardInstanceState[],
    pick: number,
    limit: number,
    ranking: PrefixRanking = {}
): PrefixSet[] {
    if (pick <= 0 || limit <= 0) return [];
    const worthOf =
        ranking.worth ?? ((card) => prospectiveCardWorth(state, card));
    const goesFirst = ranking.goesFirst ?? (() => false);
    type Ranked = {
        card: CardInstanceState;
        identity: string;
        worth: number;
    };
    const ranked: Ranked[] = pool
        .map((card) => ({
            card,
            identity: stableCardIdentity(card),
            worth: worthOf(card),
        }))
        .sort(
            (a, b) =>
                a.worth - b.worth ||
                (a.identity < b.identity ? -1 : a.identity > b.identity ? 1 : 0)
        );
    const toSet = (picked: Ranked[]): PrefixSet => {
        const cards = picked.map((p) => p.card);
        return {
            cards,
            setKey: stableSetIdentity(cards),
            worth: picked.reduce((sum, p) => sum + p.worth, 0),
        };
    };
    /** `seed` plus the cheapest of `order` until `pick`, or `undefined` when
     *  `seed` alone overflows it. `order` is a linear extension of
     *  `goesFirst`, so the in-order fill keeps the set closed. */
    const fill = (seed: Ranked[], order: Ranked[]): Ranked[] | undefined => {
        if (seed.length > pick) return undefined;
        const picked = seed.slice();
        for (let i = 0; i < order.length; i++) {
            const other = order[i];
            if (picked.length >= pick) break;
            if (!picked.includes(other)) picked.push(other);
        }
        return picked.length < pick ? undefined : picked;
    };

    const out: PrefixSet[] = [];
    const seen = new Set<string>();
    const seenSets = new Set<string>();
    for (let i = 0; i < ranked.length; i++) {
        const lead = ranked[i];
        if (out.length >= limit) break;
        if (seen.has(lead.identity)) continue;
        seen.add(lead.identity);
        const before = ranked.filter(
            (r) => r !== lead && goesFirst(r.card, lead.card)
        );
        const picked = fill([lead].concat(before), ranked);
        if (!picked) continue;
        const set = toSet(picked);
        if (seenSets.has(set.setKey)) continue;
        seenSets.add(set.setKey);
        out.push(set);
    }

    if (ranking.spareEach) {
        // Issue #12175 — every set above is the cheapest prefix led by one
        // identity, so with `pick >= 2` the two cheapest members are in all of
        // them and the chooser can NEVER hold either. For each identity the
        // emitted sets always give up, one more set: the cheapest `pick`
        // drawn without ONE instance of it (a second copy still ranks, so the
        // keep differs by exactly that card). Highest worth first — the
        // dropped card most likely to be the one worth holding — and these
        // displace the costliest leads, never the cheapest set: at
        // `pool <= limit` both kinds fit (`1 + keep` leads, `pick` spares,
        // one shared), above it the spares go first.
        const spared = (r: Ranked) =>
            out.some((set) => !set.cards.includes(r.card));
        const alwaysGiven: Ranked[] = [];
        const givenIds = new Set<string>();
        for (let i = ranked.length - 1; i >= 0; i--) {
            const r = ranked[i];
            if (givenIds.has(r.identity)) continue;
            givenIds.add(r.identity);
            if (!spared(r)) alwaysGiven.push(r);
        }
        const extra: PrefixSet[] = [];
        for (let i = 0; i < alwaysGiven.length; i++) {
            const held = alwaysGiven[i];
            const picked = fill(
                [],
                ranked.filter((r) => r !== held)
            );
            if (!picked) continue;
            // `held` stays, so a set holding a member `held` must go before
            // is not closed under `goesFirst`: skip it.
            if (picked.some((r) => goesFirst(held.card, r.card))) continue;
            const set = toSet(picked);
            if (seenSets.has(set.setKey)) continue;
            seenSets.add(set.setKey);
            extra.push(set);
        }
        if (extra.length > 0) {
            const head = out.slice(0, 1);
            const rest = out.slice(1);
            out.length = 0;
            out.push(...head, ...extra, ...rest);
            out.length = Math.min(out.length, limit);
        }
    }

    const spare = ranking.spare;
    if (spare) {
        // A stable partition keeps the ranking's order inside each half, and
        // moving the spared members later never breaks `goesFirst`: no spared
        // member is required BEFORE an unspared one by either shipped order.
        const spareLast = ranked
            .filter((r) => !spare(r.card))
            .concat(ranked.filter((r) => spare(r.card)));
        const picked = fill([], spareLast);
        const set = picked && toSet(picked);
        if (set && !seenSets.has(set.setKey)) {
            out.splice(Math.min(1, out.length), 0, set);
            if (out.length > limit) out.pop();
        }
    }
    return out;
}

/** `keep-permanents` / `keep-hand` (CR 608.2d), issue #5559 — "choose N to
 *  keep, then the rest go": Balance's three steps. With no generator the
 *  settle could not get past the suspended keep, so a cast of Balance scored
 *  the card gone from hand and nothing it does — every search held it, on
 *  every board.
 *
 *  Keeping N is giving up the REST, so each candidate is the complement of
 *  one {@link cheapestPrefixSets} set of the pool size minus N: the chooser
 *  keeps its best and the answer set is the same cheapest-first containment
 *  `sacrifice-permanents` reads, widened so every card of the pool is kept
 *  by at least one candidate (issue #12175). The pool is what the submit path accepts —
 *  the allow-list, and on the battlefield the filter over the effective view
 *  — so no emitted keep can throw mid-search. */
function keepCandidates(
    state: GameState,
    choice: PendingChoice,
    pool: readonly CardInstanceState[]
): Omit<ChoiceCandidate, "prior">[] {
    const keep = Math.min(getPendingChoiceMin(choice.count), pool.length);
    if (keep <= 0) return [];
    const submit = (cards: readonly CardInstanceState[]): Move => ({
        kind: "resolution-choice",
        stackItemId: choice.stackItemId,
        step: choice.step,
        choiceId: choice.choiceId,
        cardInstanceIds: cards.map((c) => c.id),
    });
    if (keep >= pool.length) {
        return [{ key: `${choice.kind}:all`, move: submit(pool), hint: {} }];
    }
    // `spareEach` (issue #12175): with two or more to give up, the cheapest
    // prefix holds the two lowest-ranked cards in every set, so no keep held
    // either. Each card is now kept by some candidate.
    const given = cheapestPrefixSets(
        state,
        pool,
        pool.length - keep,
        CHOICE_TOP_K,
        { spareEach: true }
    );
    return given.map((g) => {
        const gone = new Set(g.cards.map((c) => c.id));
        return {
            key: `${choice.kind}:${g.setKey}`,
            move: submit(pool.filter((c) => !gone.has(c.id))),
            hint: { materialGivenUp: g.worth },
        };
    });
}

const keepPermanentsCandidates: ChoiceCandidateGenerator = (state, choice) => {
    const owner = getPlayer(state, choice.zoneOwnerId ?? choice.playerId);
    const allow = choice.candidateIds ? new Set(choice.candidateIds) : null;
    const pool = owner.battlefield.filter(
        (c) =>
            (!allow || allow.has(c.id)) &&
            (!choice.filter ||
                matchesPermanentFilter(
                    effectivePermanentView(state, c),
                    choice.filter
                ))
    );
    return keepCandidates(state, choice, pool);
};

const keepHandCandidates: ChoiceCandidateGenerator = (state, choice) => {
    const owner = getPlayer(state, choice.zoneOwnerId ?? choice.playerId);
    const allow = choice.candidateIds ? new Set(choice.candidateIds) : null;
    const pool = allow ? owner.hand.filter((c) => allow.has(c.id)) : owner.hand;
    return keepCandidates(state, choice, pool);
};

/** The permanents attached to `host` (Auras, Equipment, CR 301.5 / 303.4),
 *  each side of `chooserId` apart. */
function attachmentsOf(
    state: GameState,
    host: CardInstanceState,
    chooserId: string
): { mine: CardInstanceState[]; theirs: CardInstanceState[] } {
    const all = state.players
        .flatMap((p) => p.battlefield)
        .filter((c) => c.attachedTo === host.id);
    return {
        mine: all.filter((c) => c.controllerId === chooserId),
        theirs: all.filter((c) => c.controllerId !== chooserId),
    };
}

/** The copies a `legend-keep` choice (CR 704.5j) offers, the one the chooser
 *  most wants to keep first: the bigger body, then more counters (loyalty),
 *  then its own attachments over the other side's, then the copy it can use
 *  now (untapped, not summoning sick), then the less damaged. Ties keep the
 *  battlefield order, so the ranking is the same in every world. It orders the
 *  search's candidates and is the live Brain's fallback (`bot-view.ts`): the
 *  fallback names the copy the search opens with, and only a value the search
 *  itself read can move the search off it. */
export function legendKeepBestFirst(
    state: GameState,
    choice: PendingChoice
): CardInstanceState[] {
    const allow = new Set(choice.candidateIds ?? []);
    const chooserId = choice.playerId;
    const ranked = getPlayer(state, choice.zoneOwnerId ?? chooserId)
        .battlefield.filter((c) => allow.has(c.id))
        .map((card) => {
            const attached = attachmentsOf(state, card, chooserId);
            return {
                card,
                keys: [
                    permanentWorth(state, card),
                    // A stun counter (CR 122.1d) only holds its bearer back.
                    Object.entries(card.counters ?? {}).reduce(
                        (sum, [kind, n]) => sum + (kind === "stun" ? -n : n),
                        0
                    ),
                    attached.mine.length - attached.theirs.length,
                    card.isTapped ? 0 : 1,
                    card.isSummoningSick ? 0 : 1,
                    -(card.damageMarked ?? 0),
                ],
            };
        });
    ranked.sort((a, b) => {
        const i = a.keys.findIndex((key, k) => key !== b.keys[k]);
        return i < 0 ? 0 : b.keys[i] - a.keys[i];
    });
    return ranked.map((r) => r.card);
}

/** `legend-keep` (CR 704.5j, issue #14198) — which of the same-name legends
 *  stays. With no generator the tree walk, the rollout and the settle all
 *  stopped at the choice and scored the board with every copy alive, so a
 *  redundant legend read as a free extra body and the Bot cast it.
 *
 *  A node rather than one forced answer: the copies can differ in what the
 *  evaluation reads (tapped, counters, attachments, summoning sickness), and
 *  a small untapped blocker can be worth more than a grown tapped copy. One
 *  candidate per distinct copy, best first; copies nothing tells apart are one
 *  answer. Everything in the key is public battlefield state, never an
 *  instance id (property 2). */
const legendKeepCandidates: ChoiceCandidateGenerator = (state, choice) => {
    const chooserId = choice.playerId;
    const names = (cards: CardInstanceState[]) => stableSetIdentity(cards);
    const seen = new Set<string>();
    const out: Omit<ChoiceCandidate, "prior">[] = [];
    legendKeepBestFirst(state, choice).forEach((card) => {
        const attached = attachmentsOf(state, card, chooserId);
        const key = [
            `legend-keep:${sidedPickIdentity(state, card, chooserId)}`,
            card.isSummoningSick ? "sick" : "",
            card.isToken ? "token" : "",
            card.copiedFrom ? `was ${card.copiedFrom}` : "",
            card.ownerId === chooserId ? "" : "borrowed",
            attached.mine.length > 0 ? `with ${names(attached.mine)}` : "",
            attached.theirs.length > 0 ? `under ${names(attached.theirs)}` : "",
        ]
            .filter((part) => part !== "")
            .join(" · ");
        if (seen.has(key)) return;
        seen.add(key);
        out.push({
            key,
            move: {
                kind: "resolution-choice",
                stackItemId: choice.stackItemId,
                step: choice.step,
                choiceId: choice.choiceId,
                cardInstanceIds: [card.id],
            },
        });
    });
    return out;
};

/** The applicability gate `choosePermanentsCandidates` declines on — ONE
 *  predicate for gate and generator, as `sacrificePermanentsIsSearchable`.
 *
 *  Two clauses, and the second is not redundant with anything:
 *
 *  - `max > 0` — a choice that picks nothing is no decision. Mandatory picks
 *    (`min > 0`) are IN scope, deliberately: the gap this closes is first a
 *    settle that cannot get past the suspended choice (a probe scoring half a
 *    resolution), and that does not depend on `min` at all.
 *  - no `asEntersCardId` — the ADR 0100 as-enters `copy` family (Clone, Copy
 *    Artifact, Vesuvan Doppelganger, Phyrexian Metamorph, Phantasmal Image,
 *    CR 614.1c / 707.5) stays on its hand-written policy in `brain.ts`'s
 *    minimal-legal answer, beside its `discard` twin (issue #2389). Two
 *    reasons: those policies are argued and measured, and this is the only
 *    sub-case where registering the kind would REPLACE a heuristic with an
 *    unmeasured search. The walk still has to get past the park (a permanent
 *    in `stagedEntries` with an empty `stackItemId`), and does through
 *    `forcedChoiceAnswer`, as its `discard` twin does (issue #8177). */
function choosePermanentsIsSearchable(choice: PendingChoice): boolean {
    return (
        getPendingChoiceMax(choice.count) > 0 &&
        choice.asEntersCardId === undefined
    );
}

/** A `choose-permanents` pick's stable identity (property 2): the card's
 *  definition identity, which SIDE of the chooser it sits on, whether it is
 *  tapped, and the public state that makes two same-named permanents
 *  different answers — effective power/toughness (counters, copies, anthems),
 *  marked damage and counters. Unlike a sacrifice (always the chooser's own
 *  permanents), this pool can span controllers (`allControllers`), so
 *  "Island" alone would give "untap my Island" and "untap their Island" one
 *  tree key and merge the only interesting wrong answer into the right one;
 *  and on the counter / damage sites a name-only key would merge "the damaged
 *  Bears" with "the healthy Bears" and the set dedupe would drop one of them
 *  (PR review finding 1). Every part is public battlefield state, so the key
 *  is still identical across determinizations. */
function sidedPickIdentity(
    state: GameState,
    card: CardInstanceState,
    chooserId: string
): string {
    const side = card.controllerId === chooserId ? "mine" : "theirs";
    const pt = getEffectivePT(state, card);
    const body = card.types.includes("Creature")
        ? ` ${pt.power}/${pt.toughness}`
        : "";
    const damage = card.damageMarked ? ` dmg${card.damageMarked}` : "";
    const counters = Object.entries(card.counters ?? {})
        .filter(([, n]) => n > 0)
        .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
        .map(([kind, n]) => ` ${kind}x${n}`)
        .join("");
    return `${side}${card.isTapped ? " tapped" : ""}:${stableCardIdentity(card)}${body}${damage}${counters}`;
}

/** CR 701.34a / 122.1 (issue #10532) — whether giving `playerId` one more of
 *  each player-counter kind they have favours `chooserId`: a resource
 *  (energy, experience) on the chooser or an attack (poison) on an opponent
 *  counts for, the reverse against, and the kinds present are summed. A tie
 *  (an opponent with poison AND energy) is not favoured — the players-only
 *  candidate with every player is still offered for the search to score. */
function playerCountersFavour(
    state: GameState,
    playerId: string,
    chooserId: string
): boolean {
    const player = getPlayer(state, playerId);
    const self = playerId === chooserId;
    let net = 0;
    for (let i = 0; i < PLAYER_COUNTER_KINDS.length; i++) {
        const kind = PLAYER_COUNTER_KINDS[i];
        if (readPlayerCounters(player, kind) <= 0) continue;
        net += PLAYER_COUNTER_IS_RESOURCE[kind] === self ? 1 : -1;
    }
    return net > 0;
}

/** `choose-permanents` (CR 608.2), issue #3545 — every mid-resolution
 *  "choose [up to] N permanents" the DSL `choice` Op or `ctx.requestChoice`
 *  raises (Frantic Search's untap, Magnetic Mountain's pay-per-pick, Kudzu's
 *  re-attach, Time Spiral's all-controllers untap).
 *
 *  Two failures closed, and the first is the larger. With no generator,
 *  `settleStackForBreakdown` cannot get past the suspended choice, so every
 *  probe resolving a spell or ability that leads to one scored HALF a
 *  resolution — the `sacrifice-permanents` shape (issue #3377), live on every
 *  mandatory site. And the minimal-legal default in `brain.ts` submits exactly
 *  `min`, so every "up to N" was answered with nothing.
 *
 *  SIGN-AGNOSTIC. The generator never derives whether a pick helps or harms
 *  its subjects: of the optional sites only a few are pure upside (untap your
 *  own lands); the rest are trade-offs — a -1/-1 counter on a creature you
 *  control or 3 damage, a per-pick mana payment — where zero can be right. It
 *  emits both directions and lets the search score the resulting states, the
 *  discipline `sacrificePermanentsCandidates` follows.
 *
 *  CARDINALITY IS THE DECISION. For "up to N" a fixed-size emitter would offer
 *  singletons and the decline for "untap up to three lands" — this very bug in
 *  a new form. So the pool is ranked two ways (prospective worth ascending and
 *  descending; the tapped tie-break flips with the direction, so two lands of
 *  equal worth still give two distinct sets) and prefixes are emitted across
 *  the `[min, max]` ladder, spending the `CHOICE_TOP_K` budget in order:
 *
 *   1. the decline, whenever `min <= 0` — without it the kind becomes
 *      searchable with only acting branches and the bot can never say no
 *      (measured on Gut, True Soul Zealot for `sacrifice-permanents`);
 *   2. both extremes at `max`;
 *   3. where the pool spans controllers, the `max` prefix with the OTHER side
 *      first — ownership is a tie-break, never a filter: the chooser's own
 *      permanents sort ahead at equal worth so own-side sets are seeded first,
 *      but a branch never emitted is one whose rejection cannot be shown;
 *   4. intermediate cardinalities from the centre outward, alternating
 *      direction — they only matter where a per-pick cost exists, which is a
 *      minority of sites, so they are what truncation eats.
 *
 *  The pool is `eligibleZonePickCards` — the same authority `legalActions`
 *  enumerates with and the submit path validates against (zone membership
 *  including the all-controllers case, the filter over the effective view,
 *  the allow-list). A candidate the submit path rejects is a THROW mid-search.
 *
 *  Bounded by the mover: the settle refuses a choice owed to anyone but the
 *  player it models before any generator is consulted, so the settle half of
 *  the fix reaches only choices owed to the mover (issue #3545 property 6).
 *
 *  No `hint`: a pick gives up no material and gains none of its own —
 *  `materialGivenUp` / `materialGained` would be a sign this generator
 *  deliberately does not derive. */
const choosePermanentsCandidates: ChoiceCandidateGenerator = (
    state,
    choice
) => {
    if (!choosePermanentsIsSearchable(choice)) return [];
    const chooserId = choice.playerId;
    const pool = eligibleZonePickCards(state, choice);

    // The requirement clamps to what is actually there — the same clamp the
    // interpreter applies when it raises the choice (issue #677), so on a
    // live choice `min <= pool.length` already holds.
    const max = Math.min(getPendingChoiceMax(choice.count), pool.length);
    const min = Math.min(
        Math.max(0, getPendingChoiceMin(choice.count)),
        pool.length
    );

    // CR 701.34a (issue #10532) — a proliferate pick admits PLAYERS beside
    // its permanents. Every acting set carries the players whose counters
    // favour the chooser (`playerCountersFavour` — a property of the counter
    // KINDS, never of the board); the decline stays empty. `[]` on every other
    // producer, so their candidates and keys are unchanged.
    const players = choosePermanentsPlayerIds(choice);
    const favoured = players.filter((pid) =>
        playerCountersFavour(state, pid, chooserId)
    );

    const submit = (cards: CardInstanceState[], playerIds: string[]): Move => ({
        kind: "resolution-choice",
        stackItemId: choice.stackItemId,
        step: choice.step,
        choiceId: choice.choiceId,
        cardInstanceIds: cards.map((c) => c.id).concat(playerIds),
    });

    const out: Omit<ChoiceCandidate, "prior">[] = [];
    const seenSets = new Set<string>();
    const emit = (
        cards: CardInstanceState[],
        playerIds: string[] = favoured
    ): void => {
        if (out.length >= CHOICE_TOP_K) return;
        const setKey = cards
            .map((c) => sidedPickIdentity(state, c, chooserId))
            .concat(playerIds.map((pid) => `player:${pid}`))
            .sort()
            .join(" | ");
        if (seenSets.has(setKey)) return;
        seenSets.add(setKey);
        out.push({
            key: `choose-permanents:${setKey || "none"}`,
            move: submit(cards, playerIds),
        });
    };

    if (min <= 0) emit([], []);
    if (players.length > 0) {
        // The players alone, favoured first — the whole answer when no
        // permanent carries a counter worth adding to.
        emit([]);
        emit([], players);
    }
    if (max <= 0) return out;

    const entries = pool.map((card) => ({
        card,
        identity: sidedPickIdentity(state, card, chooserId),
        worth: prospectiveCardWorth(state, card),
        mine: card.controllerId === chooserId,
    }));
    type Entry = (typeof entries)[number];
    // `sidePrimary` orders by controller side BEFORE worth. The own-first
    // rankings keep worth primary (ownership is a tie-break at equal worth);
    // the other-side-first prefix must not, or it collapses into the
    // ascending prefix whenever the two sides' worths differ, and an opponent
    // permanent in the MIDDLE of the worth order is never offered at all (PR
    // review finding 2).
    const rank = (
        direction: "ascending" | "descending",
        mineFirst: boolean,
        sidePrimary = false
    ): CardInstanceState[] =>
        entries
            .slice()
            .sort((a: Entry, b: Entry) => {
                const byWorth =
                    direction === "ascending"
                        ? a.worth - b.worth
                        : b.worth - a.worth;
                const bySide =
                    a.mine === b.mine ? 0 : a.mine === mineFirst ? -1 : 1;
                const byTapped =
                    a.card.isTapped === b.card.isTapped
                        ? 0
                        : a.card.isTapped === (direction === "ascending")
                          ? -1
                          : 1;
                // Flips with the direction too, like the tapped tie-break:
                // two same-worth permanents told apart only by their key
                // (a damaged and a healthy Bears) must lead the two
                // directions differently, or both prefixes are one set and
                // the dedupe leaves a single branch.
                const byIdentity =
                    (direction === "ascending" ? 1 : -1) *
                    (a.identity < b.identity
                        ? -1
                        : a.identity > b.identity
                          ? 1
                          : 0);
                return (
                    (sidePrimary ? bySide || byWorth : byWorth || bySide) ||
                    byTapped ||
                    byIdentity
                );
            })
            .map((e) => e.card);

    const ascending = rank("ascending", true);
    const descending = rank("descending", true);
    emit(ascending.slice(0, max));
    emit(descending.slice(0, max));
    const spansSides =
        entries.some((e) => !e.mine) && entries.some((e) => e.mine);
    if (spansSides) {
        emit(rank("ascending", false, true).slice(0, max));
    }
    // CR 701.34a — an "any number" pick spanning both sides (proliferate):
    // each SIDE whole is the answer a worth-ordered prefix rarely is — one more
    // counter on everything of mine, or on everything of theirs (their -1/-1
    // creatures). Sign-agnostic still: both sides are offered, the search
    // scores them.
    if (spansSides && min <= 0 && max >= entries.length) {
        emit(entries.filter((e) => e.mine).map((e) => e.card));
        emit(entries.filter((e) => !e.mine).map((e) => e.card));
    }

    const lo = Math.max(min, 1);
    const hi = max - 1;
    const centre = (lo + hi) / 2;
    const sizes: number[] = [];
    for (let size = lo; size <= hi; size++) sizes.push(size);
    sizes.sort((a, b) => Math.abs(a - centre) - Math.abs(b - centre) || a - b);
    sizes.forEach((size, i) => {
        const [first, second] =
            i % 2 === 0 ? [ascending, descending] : [descending, ascending];
        emit(first.slice(0, size));
        emit(second.slice(0, size));
    });
    return out;
};

/** The applicability gate `graveyardExileCandidates` declines on — ONE
 *  predicate for gate and generator. Only the as-enters graveyard picks are
 *  search nodes here: "exile any number of <filter> cards from your graveyard"
 *  (CR 614.12a, Sutured Ghoul) and "enter as a copy of a card in a graveyard"
 *  (CR 707.2, on this shape only with a graveyard source). A Recall-style `choose-graveyard-card` stays on the
 *  greedy value-max default in `brain.ts` (ADR 0018). */
function graveyardExileIsSearchable(choice: PendingChoice): boolean {
    return (
        (remakesOwnLibrary(choice) ||
            choice.asEntersKind === "exileFromGraveyard" ||
            choice.asEntersKind === "copy") &&
        getPendingChoiceMax(choice.count) > 0
    );
}

/** The graveyard half of a pile that becomes the whole library: the ONE
 *  answer that completes what `libraryPileCandidates` left to it, its cards
 *  ranked the same way: the winning card if the graveyard has one, else the
 *  draws that reach the one the library half kept. Ranked so whether or not
 *  the win can be seen from here: a library half that found no winning pile
 *  leaves nothing at stake in which cards fill it. */
function pileGraveyardCandidates(
    state: GameState,
    choice: PendingChoice
): Omit<ChoiceCandidate, "prior">[] {
    const pool = eligibleZonePickCards(state, choice)
        .map((card) => ({
            card,
            identity: stableCardIdentity(card),
            worth: prospectiveCardWorth(state, card),
        }))
        .sort(
            (a, b) =>
                b.worth - a.worth ||
                (a.identity < b.identity ? -1 : a.identity > b.identity ? 1 : 0)
        )
        .map((entry) => entry.card);
    const ranked = (rankPile(state, choice.playerId, pool, true) ?? []).map(
        (p) => p.card
    );
    const picked = ranked.slice(0, getPendingChoiceMax(choice.count));
    if (picked.length < getPendingChoiceMin(choice.count)) return [];
    return [
        {
            key: `choose-graveyard-card:${stableSetIdentity(picked)}`,
            move: {
                kind: "resolution-choice",
                stackItemId: choice.stackItemId,
                step: choice.step,
                choiceId: choice.choiceId,
                cardInstanceIds: picked.map((c) => c.id),
            },
        },
    ];
}

/** Whether a `reorder-library` is an in-tree node: only the ordering of a
 *  library the chooser has just remade. Any other permutation of a looked-at
 *  top keeps its one forced answer (`forcedChoiceAnswer`, best card first). */
function reorderLibraryIsSearchable(choice: PendingChoice): boolean {
    return choice.kind === "reorder-library" && remakesOwnLibrary(choice);
}

/** `reorder-library` over a remade library (CR 401.4): the winning card at each
 *  depth under the draws that reach it (`pileOrders`). With no winning card the
 *  order is the ordinary best-first one. */
const remadeLibraryOrderCandidates: ChoiceCandidateGenerator = (
    state,
    choice
) => {
    if (!reorderLibraryIsSearchable(choice)) return [];
    const bestFirst = reorderBestFirst(state, choice);
    const library = getPlayer(state, choice.playerId).library;
    const pile = bestFirst.flatMap(
        (id) => library.find((c) => c.id === id) ?? []
    );
    // A library that does not show every card to order (a state rebuilt without
    // the chooser's view of them) has no legal answer to offer.
    if (pile.length < bestFirst.length) return [];
    const orders = pileOrders(state, choice.playerId, pile) ?? [pile];
    const out: Omit<ChoiceCandidate, "prior">[] = [];
    const seen = new Set<string>();
    for (let i = 0; i < orders.length; i++) {
        const key = `reorder-library:${orders[i].map(stableCardIdentity).join(" > ")}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({
            key,
            move: {
                kind: "resolution-choice",
                stackItemId: choice.stackItemId,
                step: choice.step,
                choiceId: choice.choiceId,
                cardInstanceIds: orders[i].map((c) => c.id),
            },
        });
    }
    return out;
};

/** `choose-graveyard-card` as-enters (CR 614.12a / 607.2b) — "As this enters,
 *  exile any number of <filter> cards from your graveyard".
 *
 *  An as-enters choice parks the permanent in `stagedEntries` until it is
 *  answered, so with no generator a probe of the cast stopped at the prompt and
 *  scored seven mana spent for a body that never reached the battlefield — the
 *  card read as `never-chosen` in the Bot-play sweep. The answer is also the
 *  card's whole strength (the linked pile sizes a characteristic-defining
 *  P/T), so it is a real decision, not a default.
 *
 *  SIGN-AGNOSTIC like `choosePermanentsCandidates`: exiling spends graveyard
 *  cards the chooser may want elsewhere, so the decline (`min <= 0`) is always
 *  offered beside the best-worth-first prefixes across the `[min, max]` ladder,
 *  and the search scores the resulting states. The pool is the live allow-list
 *  the prompt carries, narrowed to the chooser's graveyard. */
const graveyardExileCandidates: ChoiceCandidateGenerator = (state, choice) => {
    if (!graveyardExileIsSearchable(choice)) return [];
    if (remakesOwnLibrary(choice))
        return pileGraveyardCandidates(state, choice);
    const pool = eligibleZonePickCards(state, choice)
        .map((card) => ({
            card,
            identity: stableCardIdentity(card),
            worth: prospectiveCardWorth(state, card),
        }))
        .sort(
            (a, b) =>
                b.worth - a.worth ||
                (a.identity < b.identity ? -1 : a.identity > b.identity ? 1 : 0)
        );
    const max = Math.min(getPendingChoiceMax(choice.count), pool.length);
    const min = Math.min(
        Math.max(0, getPendingChoiceMin(choice.count)),
        pool.length
    );

    const out: Omit<ChoiceCandidate, "prior">[] = [];
    const seen = new Set<string>();
    const emit = (size: number): void => {
        if (out.length >= CHOICE_TOP_K) return;
        const picked = pool.slice(0, size);
        const setKey = picked
            .map((e) => e.identity)
            .sort()
            .join(" | ");
        if (seen.has(setKey)) return;
        seen.add(setKey);
        out.push({
            key: `choose-graveyard-card:${setKey || "none"}`,
            move: {
                kind: "resolution-choice",
                stackItemId: choice.stackItemId,
                step: choice.step,
                choiceId: choice.choiceId,
                cardInstanceIds: picked.map((e) => e.card.id),
            },
        });
    };

    if (min <= 0) emit(0);
    for (let size = max; size >= Math.max(min, 1); size--) emit(size);
    return out;
};

/** `pick-source` (CR 609.7a), issue #5601 — "a source of your choice": ONE
 *  permanent of either seat or ONE spell on the stack, never targeted (the
 *  Circle of Protection cycle, Pentagram of the Ages). With no generator the
 *  choice was no decision node, so a probe of the activation stopped at the
 *  suspended pick and never scored the shield it buys — and the Circle,
 *  whose source used to be an announced TARGET the search saw, would have
 *  read as {1} spent for nothing.
 *
 *  The pool is `eligibleZonePickCards` — the authority the submit path
 *  validates against (the CR 609.7a pool and its filtered allow-list). One
 *  singleton per candidate, because the answer is exactly one source; the
 *  search scores which shield is worth having. Ownership only orders the
 *  `CHOICE_TOP_K` budget — the opponent's objects first, the chooser's own
 *  after, each in the pool's topmost-spell-first order — it never filters.
 *  Two permanents of one identity are one answer; a spell keys on its stack
 *  position as well, since two copies of one spell can aim at different
 *  things, and so does the departed source of an ability on the stack. No `hint`: a pick gives up and gains no material of its own. */
const pickSourceCandidates: ChoiceCandidateGenerator = (state, choice) => {
    const chooserId = choice.playerId;
    const pool = eligibleZonePickCards(state, choice);
    const ordered = pool
        .filter((c) => c.controllerId !== chooserId)
        .concat(pool.filter((c) => c.controllerId === chooserId));
    const out: Omit<ChoiceCandidate, "prior">[] = [];
    const seen = new Set<string>();
    for (let i = 0; i < ordered.length; i++) {
        const card = ordered[i];
        if (out.length >= CHOICE_TOP_K) break;
        const offBoard = isOffBoardSourceId(card.id);
        const stackIndex = state.stack.findIndex((s) =>
            offBoard
                ? !isSpellStackItem(s) && abilitySourceKey(state, s) === card.id
                : s.id === card.id && isSpellStackItem(s)
        );
        const identity =
            stackIndex >= 0 || offBoard
                ? `${offBoard ? "departed" : "spell"}@${stackIndex} ${card.controllerId === chooserId ? "mine" : "theirs"}:${stableCardIdentity(card)}`
                : sidedPickIdentity(state, card, chooserId);
        if (seen.has(identity)) continue;
        seen.add(identity);
        out.push({
            key: `pick-source:${identity}`,
            move: {
                kind: "resolution-choice",
                stackItemId: choice.stackItemId,
                step: choice.step,
                choiceId: choice.choiceId,
                cardInstanceIds: [card.id],
            },
        });
    }
    return out;
};

/** ADR 0053 — the DIVIDER's half of a "separate into two piles" effect. The
 *  submission is pile A; the rest is pile B, and a DIFFERENT player picks one
 *  of the two afterwards (`pick-pile`, the chooser's own node). With no
 *  generator the settle stopped at the split, so every rollout of the spell
 *  scored it spent with nothing destroyed, exiled or returned.
 *
 *  The answers, over the pool ranked by `prospectiveCardWorth` (best first):
 *  everything in one pile (the chooser decides all or nothing), each best-k
 *  prefix against the rest (the best card alone, the best two, …), and the
 *  split that balances worth greedily. The chooser's node scores which pile it
 *  takes, so the search reads each split by the pile it would lose. A split
 *  and its mirror are one answer: the key names the two piles unordered. */
const dividePilesCandidates: ChoiceCandidateGenerator = (state, choice) => {
    const pool = eligibleZonePickCards(state, choice);
    const worth = new Map(
        pool.map((c) => [c.id, prospectiveCardWorth(state, c)])
    );
    const ranked = pool
        .slice()
        .sort((a, b) => worth.get(b.id)! - worth.get(a.id)!);
    const balanced: CardInstanceState[] = [];
    let a = 0;
    let b = 0;
    for (let i = 0; i < ranked.length; i++) {
        const card = ranked[i];
        const w = Math.max(0, worth.get(card.id)!);
        if (a <= b) {
            balanced.push(card);
            a += w;
        } else b += w;
    }
    // The balanced split goes before the best-k ones, so a wide pool's
    // prefixes cannot crowd it out of `CHOICE_TOP_K`.
    const splits: CardInstanceState[][] = [ranked, balanced];
    for (let k = 1; k < ranked.length; k++) splits.push(ranked.slice(0, k));
    const out: Omit<ChoiceCandidate, "prior">[] = [];
    const seen = new Set<string>();
    for (let i = 0; i < splits.length; i++) {
        const pileA = splits[i];
        const inA = new Set(pileA.map((c) => c.id));
        const pileB = ranked.filter((c) => !inA.has(c.id));
        const identity = [stableSetIdentity(pileA), stableSetIdentity(pileB)]
            .sort()
            .join(" / ");
        if (seen.has(identity)) continue;
        seen.add(identity);
        out.push({
            key: `divide-piles:${identity}`,
            move: {
                kind: "resolution-choice",
                stackItemId: choice.stackItemId,
                step: choice.step,
                choiceId: choice.choiceId,
                cardInstanceIds: pileA.map((c) => c.id),
            },
        });
        if (out.length >= CHOICE_TOP_K) break;
    }
    return out;
};

/** ADR 0053 — the CHOOSER's half: pile "A" or pile "B", both always legal (an
 *  empty pile is a legal pick). The search scores what each pick leaves. */
const pickPileCandidates: ChoiceCandidateGenerator = (_state, choice) =>
    PILE_LABELS.map((label) => ({
        key: `pick-pile:${label}`,
        move: {
            kind: "resolution-choice",
            stackItemId: choice.stackItemId,
            step: choice.step,
            choiceId: choice.choiceId,
            cardInstanceIds: [label],
        },
    }));

/** `choose-damage-target` (CR 115.1 / CR 601.2c), issue #9148 — ONE target
 *  for a spell the chooser casts mid-resolution (`castDuringResolution`'s
 *  target step: cascade, Etali, Crabomination), for the spell Word of Command
 *  makes its controller cast, or the opponent's "any target" pick (Cuombajj
 *  Witches). With no generator the pick was no decision node: the Bot fell to
 *  the minimal-legal worst-first default over a pool that held battlefield
 *  permanents only, so a graveyard or stack target left it nothing to submit.
 *
 *  The pool is `eligibleZonePickCards` (the allow-list resolved across every
 *  public zone, the authority the submit path validates against) plus the
 *  `candidatePlayerIds`. One singleton per candidate — the answer is exactly
 *  one target — and the search scores the cast that follows each. Ownership
 *  only orders the `CHOICE_TOP_K` budget (opponents first, players before
 *  objects), it never filters. Identity carries the zone: a graveyard card
 *  and a permanent of one name are different answers, a spell keys on its
 *  stack position. No `hint`: picking a target gives up no material. */
const chooseDamageTargetCandidates: ChoiceCandidateGenerator = (
    state,
    choice
) => {
    const chooserId = choice.playerId;
    const side = (mine: boolean) => (mine ? "mine" : "theirs");
    const onBattlefield = (id: string) =>
        state.players.some((p) => p.battlefield.some((c) => c.id === id));
    type Answer = { id: string; mine: boolean; identity: string };
    const objectAnswer = (card: CardInstanceState): Answer => {
        const stackIndex = state.stack.findIndex((s) => s.id === card.id);
        if (stackIndex >= 0 && !onBattlefield(card.id)) {
            const mine = card.controllerId === chooserId;
            return {
                id: card.id,
                mine,
                identity: `spell@${stackIndex} ${side(mine)}:${stableCardIdentity(card)}`,
            };
        }
        const zoneList = ["graveyard", "exile"] as const;
        for (let i = 0; i < zoneList.length; i++) {
            const zone = zoneList[i];
            const owner = state.players.find((p) =>
                p[zone].some((c) => c.id === card.id)
            );
            if (owner) {
                const mine = owner.id === chooserId;
                return {
                    id: card.id,
                    mine,
                    identity: `${zone} ${side(mine)}:${stableCardIdentity(card)}`,
                };
            }
        }
        return {
            id: card.id,
            mine: card.controllerId === chooserId,
            identity: sidedPickIdentity(state, card, chooserId),
        };
    };
    const players: Answer[] = (choice.candidatePlayerIds ?? []).map((id) => ({
        id,
        mine: id === chooserId,
        identity: `player:${side(id === chooserId)}`,
    }));
    const objects = eligibleZonePickCards(state, choice).map(objectAnswer);
    const ordered = players
        .filter((a) => !a.mine)
        .concat(
            objects.filter((a) => !a.mine),
            players.filter((a) => a.mine),
            objects.filter((a) => a.mine)
        );
    const out: Omit<ChoiceCandidate, "prior">[] = [];
    const seen = new Set<string>();
    for (let i = 0; i < ordered.length; i++) {
        const { id, identity } = ordered[i];
        if (out.length >= CHOICE_TOP_K) break;
        if (seen.has(identity)) continue;
        seen.add(identity);
        out.push({
            key: `choose-damage-target:${identity}`,
            move: {
                kind: "resolution-choice",
                stackItemId: choice.stackItemId,
                step: choice.step,
                choiceId: choice.choiceId,
                cardInstanceIds: [id],
            },
        });
    }
    return out;
};

/** The board an applicability gate may read — a `GameState` or the projected
 *  public one: the battlefield for a graveyard-position reader, the stack for
 *  the script a name window resolves through. */
export type CandidateGateBoard = ReaderBoard &
    NameSeekingBoard &
    Pick<NameLockBoard, "stagedEntries">;

/** The applicability gate `graveyardOrderCandidates` declines on — ONE
 *  predicate for gate and generator. CR 404.3 (issue #9555): the arrangement
 *  of a graveyard batch is a decision only while its owner controls a
 *  graveyard-position reader (`graveyardTopReadTypes`); otherwise no
 *  evaluation term reads the order and the forced engine order stands.
 *  Reads the board, so the client-side `searchable` gate must pass the
 *  state (`isSearchableChoiceNode`). */
function graveyardOrderIsSearchable(
    choice: PendingChoice,
    state: ReaderBoard | undefined
): boolean {
    if (!state) return false;
    return (
        graveyardTopReadTypes(state, choice.zoneOwnerId ?? choice.playerId)
            .size > 0
    );
}

/** `graveyard-order` (CR 404.3) — "the owner of those cards may arrange them
 *  in any order", decided by what the owner's graveyard-position readers want
 *  on TOP (issue #9555, the self-mill × top-of-graveyard reader class: a
 *  whole library put into the graveyard by a reveal, then read by a permanent
 *  that takes the top creature card's text).
 *
 *  One candidate per DISTINCT card the readers can read, placed on top with
 *  the rest left in engine order — never the N! permutations — plus the
 *  engine order itself as the baseline, so the search may still decline to
 *  arrange. Best-worth-first, `materialGained` = the top card's worth, which
 *  is the prior's signal; the reward decides, on the presented text the SBA
 *  re-sweep installs right after the answer (`syncFullTextEffects`). */
const graveyardOrderCandidates: ChoiceCandidateGenerator = (state, choice) => {
    if (!graveyardOrderIsSearchable(choice, state)) return [];
    const ownerId = choice.zoneOwnerId ?? choice.playerId;
    const readTypes = graveyardTopReadTypes(state, ownerId);
    const owner = state.players.find((p) => p.id === ownerId);
    const engineOrder = (choice.candidateIds ?? []).slice();
    const batch = engineOrder.flatMap((id) => {
        const card = owner?.graveyard.find((c) => c.id === id);
        return card ? [card] : [];
    });
    // CR 108.2b — a token in the batch is no card for a reader.
    const readable = batch
        .filter(
            (card) =>
                card.isToken !== true &&
                card.types.some((type) => readTypes.has(type))
        )
        .map((card) => ({
            card,
            identity: stableCardIdentity(card),
            worth: prospectiveCardWorth(state, card),
        }))
        .sort(
            (a, b) =>
                b.worth - a.worth ||
                (a.identity < b.identity ? -1 : a.identity > b.identity ? 1 : 0)
        );

    const out: Omit<ChoiceCandidate, "prior">[] = [];
    const seenIdentity = new Set<string>();
    const seenOrder = new Set<string>();
    const emit = (
        ids: string[],
        key: string,
        hint?: ChoiceCandidateHint
    ): void => {
        const orderKey = ids.join(",");
        if (seenOrder.has(orderKey)) return;
        seenOrder.add(orderKey);
        out.push({
            key,
            move: {
                kind: "resolution-choice",
                stackItemId: choice.stackItemId,
                step: choice.step,
                choiceId: choice.choiceId,
                cardInstanceIds: ids,
            },
            ...(hint ? { hint } : {}),
        });
    };
    for (let i = 0; i < readable.length; i++) {
        const { card, identity, worth } = readable[i];
        if (out.length >= CHOICE_TOP_K - 1) break;
        if (seenIdentity.has(identity)) continue;
        seenIdentity.add(identity);
        emit(
            [card.id].concat(engineOrder.filter((id) => id !== card.id)),
            `graveyard-order:top=${identity}`,
            { materialGained: worth }
        );
    }
    emit(engineOrder, "graveyard-order:engine");
    return out;
};

/** The registry: choice kind → candidate generator. A kind with NO generator is
 *  not yet an in-tree decision node — the search treats it exactly as before
 *  (no decider, playout stops there), so adding a tranche is purely additive. */
export const CHOICE_CANDIDATE_GENERATORS: Partial<
    Record<PendingChoiceKind, ChoiceCandidateGenerator>
> = {
    "may-pay": mayPayCandidates,
    // CR 107.1b / 107.3f (issue #1701) — the numeric nomination. Without a
    // generator the settle could not get past the suspended prompt at all and
    // the minimal-legal fallback would answer every "you may pay {X}" with
    // zero, which is the whole card unplayed (Decree of Justice cycles into no
    // Soldiers at all).
    "number-pick": numberPickCandidates,
    "land-entry-tapped": landEntryCandidates,
    "draw-replacement": drawReplacementCandidates,
    "replacement-order": replacementOrderCandidates,
    // CR 702.94a — the miracle reveal: one policy candidate (see the
    // generator), so the kind is a node that never returns `[]`.
    "miracle-reveal": miracleRevealCandidates,
    "option-pick": optionPickCandidates,
    // CR 603.3c (issue #2461) — announcing a modal trigger's mode IS a real
    // decision (which half of Deceiver Exarch's "untap yours / tap theirs" the
    // trigger becomes), so it is an in-tree search node, not a minimal-legal
    // default. Same `options`-shaped submission as `option-pick`, so the same
    // generator serves it.
    "trigger-mode": optionPickCandidates,
    "search-library": searchLibraryCandidates,
    // CR 400.11b — see `outsideGamePickCandidates`.
    "choose-outside-game-card": outsideGamePickCandidates,
    "random-reveal": randomRevealAckCandidates,
    "choose-hand-card": handPickCandidates,
    // CR 702.35a / 702.88a (issue #2983) — the two reflexive CAST WINDOWS.
    // Neither needs a `CHOICE_GENERATOR_APPLIES` row: the generator emits the
    // decline unconditionally, so it never returns `[]` and the kind is always
    // a real decision node. What varies is whether the CAST half is offered,
    // and that is the generator's own output — the one authority, never a
    // state-free restatement that could disagree with it.
    "madness-cast": madnessCastCandidates,
    "rebound-cast": reboundCastCandidates,
    // CR 701.22 / 701.25 / 701.44a (issue #2996) — the whole ordered-top
    // family. Before this it was the one choice kind whose ANSWER SHAPE the
    // `Move` union could not express (an `order-top` submission carries two
    // ordered lists), so the bot answered every scry, every surveil and every
    // Explore with the minimal-legal "keep everything on top" and never sent a
    // card to the bottom or the graveyard.
    "order-top": orderTopCandidates,
    // CR 401.4 (issue #4899) — the keep-and-distribute look. Without a
    // generator the settle stopped at the keep, and every Op of the same
    // resolution after it (Thassa's Oracle's win check) was never scored.
    "look-distribute": lookDistributeCandidates,
    // CR 701.20e (issue #14640) — see `libraryPickCandidates`: without a
    // generator every "you may" pick from a looked-at window took nothing.
    "choose-library-card": libraryPickCandidates,
    // CR 603.3b (ADR 0058, issue #3222) — the degenerate ordering, registered
    // so a simultaneous-trigger batch is a node the search can DESCEND past
    // rather than a wall it leaf-scores at. See the generator's own header.
    "trigger-order": triggerOrderCandidates,
    // CR 701.21a (issue #3377) — see `sacrificePermanentsCandidates`: without a
    // generator the settle cannot get past the suspended choice, so a probe
    // scores the entering body and never the sacrifice that pays for it.
    "sacrifice-permanents": sacrificePermanentsCandidates,
    // CR 608.2d (issue #5559) — see `keepCandidates`: without a generator the
    // settle stopped at Balance's first keep and never scored its sacrifices.
    "keep-permanents": keepPermanentsCandidates,
    "keep-hand": keepHandCandidates,
    // CR 704.5j (issue #14198) — see `legendKeepCandidates`: without a
    // generator every walk stopped with both copies of the legend alive.
    "legend-keep": legendKeepCandidates,
    // CR 608.2 (issue #3545) — see `choosePermanentsCandidates`: the settle
    // could not get past a suspended "choose [up to] N permanents", and the
    // minimal-legal default answered every "up to N" with nothing.
    "choose-permanents": choosePermanentsCandidates,
    // CR 614.12a — the as-enters graveyard exile; see `graveyardExileCandidates`.
    "choose-graveyard-card": graveyardExileCandidates,
    // CR 401.4 — see `remadeLibraryOrderCandidates`.
    "reorder-library": remadeLibraryOrderCandidates,
    // CR 404.3 (issue #9555) — the arrangement of a graveyard batch, a node
    // only under a graveyard-position reader (`graveyardOrderIsSearchable`).
    "graveyard-order": graveyardOrderCandidates,
    // CR 609.7a (issue #5601) — see `pickSourceCandidates`: without a
    // generator the settle stopped at the source pick and never scored the
    // shield the Circle of Protection buys.
    "pick-source": pickSourceCandidates,
    // CR 601.2c (issue #9148) — see `chooseDamageTargetCandidates`: the free
    // cast's target, scored by the search instead of a worst-first default.
    "choose-damage-target": chooseDamageTargetCandidates,
    // CR 201.4 — a name the effect seeks in the chooser's own library
    // (`librarySoughtNameCandidates`) or in a hand its script discards from
    // (`handSoughtNameCandidates`, CR 701.9). Every other name window declines
    // (`CHOICE_GENERATOR_APPLIES`) and keeps `forcedChoiceAnswer`.
    "name-card": nameCardCandidates,
    // CR 733.2b — see `shortcutResponseCandidates`: without a generator the
    // non-proposing Bot had no answer and the game waited on it.
    "shortcut-response": shortcutResponseCandidates,
    // ADR 0053 — see `dividePilesCandidates` / `pickPileCandidates`: without
    // them the settle stopped at the split and a pile spell read as spent.
    "divide-piles": dividePilesCandidates,
    "pick-pile": pickPileCandidates,
};

/** Per-kind APPLICABILITY predicate, read from the `PendingChoice` alone.
 *
 *  Registry membership answers "is this KIND ever an in-tree node?"; a
 *  registered generator may still legitimately decline a PARTICULAR choice —
 *  `handPickCandidates` returns `[]` for a MANDATORY (`min > 0`) own-hand pick. The
 *  authority on "will this generator emit anything" is the generator's output
 *  (`decidingPlayer` / `keyedMovesFor` have always used it), but the CLIENT-side
 *  `searchable` gate (`src/lib/ai/bot-view.ts`) only ever holds the projected
 *  wire state and so cannot run a generator. This table is the state-free
 *  restatement it can run — and it is not a second copy of the rule: the
 *  generator itself calls the SAME predicate, so the two cannot disagree
 *  (PR #1914 review finding 2).
 *
 *  A kind with no entry applies unconditionally, which is the historical
 *  behavior of every pre-#1888 tranche. */
const CHOICE_GENERATOR_APPLIES: Partial<
    Record<
        PendingChoiceKind,
        (
            choice: PendingChoice,
            state: CandidateGateBoard | undefined
        ) => boolean
    >
> = {
    "choose-hand-card": handPickIsSearchable,
    // Issue #2996 — a reorder-only `order-top` (`destination: "none"`, Ponder /
    // Index) has no keep-or-bin to decide and this generator emits nothing for
    // it, so the client-side `searchable` gate must say so too rather than pay
    // a Worker round-trip that enumerates nothing.
    "order-top": orderTopIsSearchable,
    "choose-library-card": ownLibraryPickIsSearchable,
    "sacrifice-permanents": sacrificePermanentsIsSearchable,
    // Issue #3545 — excludes the as-enters `copy` family, which stays on its
    // own `brain.ts` policy; see `choosePermanentsIsSearchable`.
    "choose-permanents": choosePermanentsIsSearchable,
    "choose-graveyard-card": graveyardExileIsSearchable,
    "reorder-library": reorderLibraryIsSearchable,
    "name-card": nameCardIsSearchable,
    // Issue #9555 — reads the BOARD (is a graveyard-position reader out?), so
    // it is the one gate that needs the state beside the choice.
    "graveyard-order": graveyardOrderIsSearchable,
};

/** Whether `kind` is an in-tree choice node (has a registered generator).
 *  Membership only — see {@link isSearchableChoiceNode} for the per-choice
 *  test the `searchable` gate must use. */
export function hasChoiceCandidateGenerator(kind: PendingChoiceKind): boolean {
    return CHOICE_CANDIDATE_GENERATORS[kind] !== undefined;
}

/** Whether THIS choice is an in-tree decision node the ISMCTS search must
 *  answer: a registered generator that also applies to it. The single authority
 *  for the client-side `searchable` gate (`buildOwedChoice`,
 *  `src/lib/ai/bot-view.ts`) — gating on bare registry membership instead sent
 *  every mandatory hand pick (a Brainstorm putback, a discard cost) on a Worker
 *  round-trip that enumerates nothing and lands on the driver's emergency
 *  fallback (PR #1914 review finding 2). */
export function isSearchableChoiceNode(
    choice: PendingChoice,
    state?: CandidateGateBoard
): boolean {
    if (CHOICE_CANDIDATE_GENERATORS[choice.kind] === undefined) return false;
    const applies = CHOICE_GENERATOR_APPLIES[choice.kind];
    return applies ? applies(choice, state) : true;
}

/** Stable-sort by prior, highest first, then take the top K. Ties keep
 *  generator order, so the whole pipeline stays deterministic. */
export function topKByPrior(
    candidates: ChoiceCandidate[],
    k: number = CHOICE_TOP_K
): ChoiceCandidate[] {
    return candidates
        .slice()
        .map((c, i) => ({ c, i }))
        .sort((a, b) => b.c.prior - a.c.prior || a.i - b.i)
        .slice(0, k)
        .map(({ c }) => c);
}

/** One-slot memo (issue #1520): `decidingPlayer` (`search.ts`) computes a head
 *  choice's candidates to check non-emptiness, then the caller independently
 *  recomputes the IDENTICAL candidates a moment later (`keyedMovesFor` /
 *  `enumerateMoves`) to actually use them — 2x the generator + `priorFor`
 *  (board-scan) cost at every choice ply, in both tree descent and rollout.
 *  `choiceCandidates` is documented pure IN A SINGLE-GENERATION window — safe
 *  to cache on the call's own inputs PROVIDED the two calls bracket no state
 *  mutation and no `setChoicePriorFn` swap. True of every real call site:
 *  `decidingPlayer`/`keyedMovesFor`/`enumerateMoves` are always invoked
 *  back-to-back on the same (unmutated) state within one node visit, and the
 *  installed provider never changes mid-search. Reference equality (not deep
 *  equality) is the cheap, correct proxy for "same inputs" under that
 *  invariant — a fresh determinization or a requeued choice is a distinct
 *  object and misses the cache, recomputing correctly; `getChoicePriorGeneration`
 *  additionally guards the test-only pluggability seam (`setChoicePriorFn`),
 *  so a test that swaps providers between two calls over the same
 *  `(state, choice)` still observes a fresh computation. */
let lastCandidatesState: GameState | null = null;
let lastCandidatesChoice: PendingChoice | null = null;
let lastCandidatesK: number | null = null;
let lastCandidatesGeneration: number | null = null;
let lastCandidatesResult: ChoiceCandidate[] | null = null;

/** The choice node's opened branches: the registered generator's self-pruned
 *  set, scored through the `priorFor` seam and truncated to the top K. Returns
 *  `[]` for a kind with no generator (not an in-tree node). Pure — and memoized
 *  on its own inputs (see the note above `lastCandidatesState`) so a node visit
 *  never pays for the generator + prior pass twice. */
export function choiceCandidates(
    state: GameState,
    choice: PendingChoice,
    k: number = CHOICE_TOP_K
): ChoiceCandidate[] {
    const generation = getChoicePriorGeneration();
    if (
        lastCandidatesResult &&
        lastCandidatesState === state &&
        lastCandidatesChoice === choice &&
        lastCandidatesK === k &&
        lastCandidatesGeneration === generation
    ) {
        return lastCandidatesResult;
    }
    const generate = CHOICE_CANDIDATE_GENERATORS[choice.kind];
    // Issue #6935 — answers proved worse on tap status alone are dropped
    // before the prior pass: the rollout horizon washes that difference out,
    // so the search cannot rank them itself (`pruneTapDominatedAnswers`).
    const result = generate
        ? topKByPrior(
              pruneTapDominatedAnswers(
                  state,
                  choice,
                  generate(state, choice)
              ).map((c) => ({
                  ...c,
                  prior: priorFor(state, choice, c),
              })),
              k
          )
        : [];
    lastCandidatesState = state;
    lastCandidatesChoice = choice;
    lastCandidatesK = k;
    lastCandidatesGeneration = generation;
    lastCandidatesResult = result;
    return result;
}

/** FIRST-PLAY URGENCY: which not-yet-opened candidate the node opens next.
 *  An unopened branch has no statistics, so its prior IS its value estimate —
 *  the node opens branches in descending prior order rather than uniformly at
 *  random. `rand` breaks ties (and drives the whole pick when no candidate
 *  carries a prior, e.g. an ordinary priority node) so existing search
 *  determinism is preserved. Returns null when everything is already open. */
export function selectOpeningCandidate<T extends { prior: number }>(
    unopened: T[],
    rand: () => number
): T | null {
    if (unopened.length === 0) return null;
    const best = unopened.reduce((m, c) => (c.prior > m.prior ? c : m));
    if (best.prior <= 0) return unopened[Math.floor(rand() * unopened.length)];
    const tied = unopened.filter((c) => c.prior === best.prior);
    return tied[Math.floor(rand() * tied.length)];
}
