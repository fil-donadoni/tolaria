// Opponent deck recognition: name the registered list a seat is playing from
// the cards it has SHOWN, or answer "unknown".
//
// WHAT IT READS. Only what the observing seat has legitimately seen, by the
// rule Deck Knowledge already uses (`seenPublicCards`, `gre/deckKnowledge.ts`):
// the seat's cards in every public zone by ownership, its spells on the stack,
// plus the two public facts that scan leaves to its caller — a HAND card the
// observer has been shown (`knownTo` names it: a reveal, a look-at-hand) and the
// revealed companion (CR 702.139a). Library contents are never read, not even a
// known top card: the wire keeps a library card's identity only at a position
// the viewer may know (ADR 0026), so counting the full state's `knownTo` there
// would answer differently from the state the live Bot actually holds.
// Tokens (CR 111.1) and face-down spells (CR 708.2) carry an id that names no
// card of any deck, so they are not evidence.
//
// THE MODEL. A naive Bayes classifier over the registered lists plus one more
// hypothesis, UNREGISTERED — "some other deck of the same format". Each
// distinct shown card is one observation:
//
//   P(card | list L)       = (1 − OFF_LIST_RATE)   · copies_L(card) / size_L
//                          +  OFF_LIST_RATE        / FORMAT_POOL
//   P(card | UNREGISTERED) = (1 − UNREGISTERED_OFF_LIST_RATE) · mean_L(copies_L(card) / size_L)
//                          +  UNREGISTERED_OFF_LIST_RATE / FORMAT_POOL
//
// Every acceptance shape falls out of that one model, with no special case:
//
//   * a card in ONE list multiplies that list's odds by roughly the number of
//     lists, so a handful of distinctive cards recognises it;
//   * a card in EVERY list (a basic land, a format staple) is about as likely
//     under UNREGISTERED as under any list — the mean over lists is its own
//     share — and a card in many lists moves each of them little, tempered
//     further below: staples never decide alone;
//   * two lists that both hold every shown card split the posterior between
//     them, and neither reaches the floor: "unknown", not a guess;
//   * a card in no list is OFF_LIST_RATE / UNREGISTERED_OFF_LIST_RATE as likely
//     under a list as under UNREGISTERED, so a deck of unregistered cards sinks
//     every list: "unknown".
//
// SHARED CARDS ARE TEMPERED. Naive Bayes takes every card as an independent
// observation, and the cards many lists hold are exactly where that is false:
// an unregistered deck in the same colours holds the same lands and staples
// together, so five such cards are not five independent clues. Each card's
// log-likelihood is therefore weighted 1/k under EVERY hypothesis, k the
// number of lists that hold it (1 for a card no list holds): a card one list
// holds is a full observation, a card six hold is a sixth of one. However
// many staples are shown, they cannot add up to a name; a deck's own cards
// still name it in two or three.
//
// Distinct cards, not copies: a second copy of a card already shown says
// almost nothing new about the list, and treating it as a fresh draw would let
// one four-of carry the answer.
//
// Pure and deterministic: no engine run, no rng, no async. Shown ids are sorted
// before the log-likelihoods are summed, so the floating-point result does not
// depend on the board's iteration order.

import { PLACEHOLDER_CARD_ID } from "../constants";
import { seenPublicCards } from "../deckKnowledge";
import type { CardInstanceState, GameState } from "../state";

/** One registered decklist the recogniser can name. `cardIds` are card
 *  DEFINITION ids, each repeated by its count — Maindeck and Sideboard
 *  together, since a seat may show a Sideboard card from its second Game. */
export type RegisteredDeckList = { slug: string; cardIds: readonly string[] };

/** The recogniser's answer. `confidence` is the posterior of the named list,
 *  or — on "unknown" — of the best list there was. `reason` says why no list
 *  was named: `"too-close"` when the best two lists TOGETHER reach the floor
 *  (it is one of them, but which), `"no-near-list"` otherwise — the evidence
 *  points away from the registered lists, or is too thin to point at all. */
export type DeckRecognition =
    | { kind: "recognised"; slug: string; confidence: number }
    | {
          kind: "unknown";
          reason: "no-near-list" | "too-close";
          confidence: number;
      };

/** The posterior a list must reach to be named.
 *
 *  Why 0.9: a wrong name costs more than no name. The answer's consumer is a
 *  Sideboarding Plan, and a plan applied against the wrong deck takes live
 *  cards out of the Maindeck, while "unknown" only keeps the Maindeck — the
 *  Bot as it plays today. So a list is named only when the model would be
 *  wrong at most one time in ten. It gates recognition alone, never the
 *  choice of a move. */
export const RECOGNITION_FLOOR = 0.9;

/** Prior mass of UNREGISTERED, the rest split evenly over the lists: an
 *  opponent is taken to be as likely on an unregistered deck as on any of the
 *  registered ones together, so recognition owes evidence, never a default. */
const UNREGISTERED_PRIOR = 0.5;

/** Share of a registered deck's shown cards that sit outside its list — the
 *  flex slots a real pilot changes. Without it one off-list card would rule a
 *  list out for good. */
const OFF_LIST_RATE = 0.1;

/** Share of an unregistered deck's shown cards that sit in none of the
 *  registered lists. Higher than {@link OFF_LIST_RATE}, which is what makes an
 *  off-list card evidence AGAINST the registered lists. */
const UNREGISTERED_OFF_LIST_RATE = 0.5;

/** Distinct cards an off-list draw is spread over — the order of a format's
 *  playable pool. It scales an off-list card's likelihood alike under every
 *  hypothesis, so only its order matters. */
const FORMAT_POOL = 5000;

/** Does this instance name a card whose identity carries evidence? A
 *  placeholder (a hidden card on a wire-rebuilt state) and an id-less instance
 *  name none; a token is not a card (CR 111.1). */
function namesACard(cardId: string, isCard: boolean): boolean {
    return isCard && cardId !== "" && cardId !== PLACEHOLDER_CARD_ID;
}

function cardIdOf(card: CardInstanceState): string {
    return String(card.card.id ?? "");
}

/**
 * The distinct card ids `seatId` has shown `observerId` in this Game, sorted.
 * A Match's evidence is the union of each Game's answer — the caller keeps it
 * across Games, since a Game's state holds only that Game.
 */
export function shownCardIds(
    state: GameState,
    seatId: string,
    observerId: string
): string[] {
    const shown = new Set<string>();
    const publicCards = seenPublicCards(state, seatId, observerId);
    for (let i = 0; i < publicCards.length; i++) {
        const { cardId, isCard } = publicCards[i];
        if (namesACard(cardId, isCard)) shown.add(cardId);
    }
    const seat = state.players.find((p) => p.id === seatId);
    if (seat) {
        // A hand card the observer has been SHOWN — the same `knownTo` grant
        // `determinize` keeps a revealed hand card by.
        const hand = seat.hand;
        for (let i = 0; i < hand.length; i++) {
            const c = hand[i];
            if (c.knownTo?.includes(observerId) !== true) continue;
            const id = cardIdOf(c);
            if (namesACard(id, c.isToken !== true)) shown.add(id);
        }
        // The companion is revealed before the game begins (CR 702.139a).
        const companion = seat.companion?.instance;
        if (companion) {
            const id = cardIdOf(companion);
            if (namesACard(id, true)) shown.add(id);
        }
    }
    return [...shown].sort();
}

/** Each list's per-card share `copies / size`. */
function listShares(list: RegisteredDeckList): Map<string, number> {
    const shares = new Map<string, number>();
    const size = list.cardIds.length;
    if (size === 0) return shares;
    for (let i = 0; i < list.cardIds.length; i++) {
        const id = list.cardIds[i];
        shares.set(id, (shares.get(id) ?? 0) + 1 / size);
    }
    return shares;
}

/** Log-sum-exp, the stable normaliser for the log posteriors. */
function logSumExp(values: readonly number[]): number {
    let max = -Infinity;
    for (let i = 0; i < values.length; i++) {
        if (values[i] > max) max = values[i];
    }
    if (max === -Infinity) return max;
    let sum = 0;
    for (let i = 0; i < values.length; i++) sum += Math.exp(values[i] - max);
    return max + Math.log(sum);
}

/**
 * Name the registered list nearest to the `shown` cards, or "unknown" when
 * none reaches {@link RECOGNITION_FLOOR} — because the evidence points away
 * from every list, or because two or more lists explain it alike.
 */
export function recogniseDeck(
    shown: Iterable<string>,
    lists: readonly RegisteredDeckList[]
): DeckRecognition {
    const evidence = [...new Set(shown)].sort();
    const usable = lists.filter((l) => l.cardIds.length > 0);
    if (usable.length === 0) {
        return { kind: "unknown", reason: "no-near-list", confidence: 0 };
    }
    const shares = usable.map(listShares);
    const offList = OFF_LIST_RATE / FORMAT_POOL;
    const unregisteredOffList = UNREGISTERED_OFF_LIST_RATE / FORMAT_POOL;

    const logListPrior = Math.log((1 - UNREGISTERED_PRIOR) / usable.length);
    const logPosterior = usable.map(() => logListPrior);
    let logUnregistered = Math.log(UNREGISTERED_PRIOR);

    for (let e = 0; e < evidence.length; e++) {
        const id = evidence[e];
        let meanShare = 0;
        let holders = 0;
        for (let i = 0; i < shares.length; i++) {
            const share = shares[i].get(id) ?? 0;
            meanShare += share / shares.length;
            if (share > 0) holders++;
        }
        // A card `holders` lists hold counts as 1/holders of an observation.
        const weight = 1 / Math.max(holders, 1);
        for (let i = 0; i < shares.length; i++) {
            const share = shares[i].get(id) ?? 0;
            logPosterior[i] +=
                weight * Math.log((1 - OFF_LIST_RATE) * share + offList);
        }
        logUnregistered +=
            weight *
            Math.log(
                (1 - UNREGISTERED_OFF_LIST_RATE) * meanShare +
                    unregisteredOffList
            );
    }

    const logTotal = logSumExp([...logPosterior, logUnregistered]);
    let best = 0;
    for (let i = 1; i < logPosterior.length; i++) {
        if (logPosterior[i] > logPosterior[best]) best = i;
    }
    let second = -1;
    for (let i = 0; i < logPosterior.length; i++) {
        if (i === best) continue;
        if (second === -1 || logPosterior[i] > logPosterior[second]) second = i;
    }
    const confidence = Math.exp(logPosterior[best] - logTotal);
    if (confidence >= RECOGNITION_FLOOR) {
        return { kind: "recognised", slug: usable[best].slug, confidence };
    }
    const pairMass =
        second === -1
            ? confidence
            : confidence + Math.exp(logPosterior[second] - logTotal);
    return {
        kind: "unknown",
        reason: pairMass >= RECOGNITION_FLOOR ? "too-close" : "no-near-list",
        confidence,
    };
}

/**
 * The deck `seatId` is playing, as far as `observerId` can tell from this
 * Game's state and the cards shown in the Match's earlier Games.
 */
export function recogniseOpponentDeck(
    state: GameState,
    seatId: string,
    observerId: string,
    lists: readonly RegisteredDeckList[],
    shownEarlier: Iterable<string> = []
): DeckRecognition {
    return recogniseDeck(
        [...shownEarlier, ...shownCardIds(state, seatId, observerId)],
        lists
    );
}

/** The shape of a registered deck file (`data/modern-metagame-decks.json`,
 *  `data/modern-preset-decks.json`): one entry per deck, cards by name. */
export type DeckListFile = {
    decks: {
        slug: string;
        main: { count: number; name: string }[];
        sideboard?: { count: number; name: string }[];
    }[];
};

/**
 * Lower a registered deck file to {@link RegisteredDeckList}s. `idOf` maps a
 * card name to its definition id, or `undefined` for a card the catalogue does
 * not hold — such a card can never be shown, so it is left out of the list.
 */
export function registeredDeckLists(
    file: DeckListFile,
    idOf: (name: string) => string | undefined
): RegisteredDeckList[] {
    return file.decks.map((deck) => {
        const cardIds: string[] = [];
        const entries = [...deck.main, ...(deck.sideboard ?? [])];
        for (let i = 0; i < entries.length; i++) {
            const id = idOf(entries[i].name);
            if (id === undefined) continue;
            for (let n = 0; n < entries[i].count; n++) cardIds.push(id);
        }
        return { slug: deck.slug, cardIds };
    });
}
