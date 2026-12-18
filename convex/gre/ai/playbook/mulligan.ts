// The opening hand as a Playbook position (ADR 0187, issue #12022): a
// mulligan spot (`./mulliganCandidates`) written in the Scenario Spec
// vocabulary, and the Generated Vectors of it and of each of its candidates.
//
// THE POSITION. The hand is the seat's `hand` cards, by name; the deck is
// its Deck Knowledge, by name; play or draw is `activePlayer` (CR 103.1: the
// starting player is the first turn's active player); the mulligans already
// taken are `mulligansTaken` (CR 103.5); the library holds the rest of the
// deck, counted (`libraryCount`). The seat is always `me`.
//
// WHAT LIKENESS READS OF THE SITUATION. Play or draw is the side of the one
// `step` column the position counts; the mulligans taken are the `mulligans`
// column. The spec opens no MULLIGAN window, so the count is put on the built
// board here, the one place a mulligan position becomes a vector. A position
// stored before the count was recorded reads none at the declaration and the
// cards to bottom at the bottoming, which is what it was.
//
// ONE PATH FOR BOTH SIDES. The question the Bot asks lowers its live window
// to a spot and builds the spot's position through the Verdict builder; an
// entry's vectors are rebuilt from its stored position through the same
// builder. One spot reads one vector, whichever side read it.
//
// THE CANDIDATES' AFTER-STATES. The search applies no mulligan (the window
// is answered outside it), so each candidate's board is probed here: keep
// leaves the hand; a mulligan puts the whole hand into the library and counts
// one more mulligan taken; a bottoming puts the named cards into the library.
// The change a candidate makes is then its hand cards leaving, the library
// growing and that count — what the contract's direction mapping compares
// (`changeCosineDistance`).
//
// Reaches the engine (the position is built): never imported by the page.

import { tryGetDefinition } from "../../../cards/registry";
import { cloneGameState } from "../../clone";
import { knowledgeFor, type DeckKnowledgeBySeat } from "../../deckKnowledge";
import { makeMulliganState } from "../../mulligan";
import type { CardInstanceState, GameState } from "../../state";
import { bladeDeckKnowledge } from "../blade/runner";
import { seatPlayerId } from "../blade/matcher";
import { generatedVector } from "../generatedVector/generate";
import { sortedNamedEntries } from "../generatedVector/vector";
import { buildVerdictState, scenarioOfVerdict } from "../verdicts/position";
import type { Verdict } from "../verdicts/types";
import { playbookRequestOf } from "./contract";
import {
    mulliganCandidateKey,
    mulliganCandidateOfKey,
    mulliganCandidates,
    mulliganPosition,
    type MulliganCandidate,
    type MulliganSpot,
} from "./mulliganCandidates";
import type { PlaybookQuestionAsked } from "./question";
import type { PlaybookPosition, PlaybookVectors } from "./types";

// The position and its candidates are written by the leaf, so a script can
// deal one without the engine (`playbook:synthetic plan --deck`, issue #12023).
export {
    mulliganPosition,
    mulliganVerdictCandidates,
} from "./mulliganCandidates";

/** The spot a position and its candidate keys write, or `null` when they
 *  are not a mulligan question: every key a mulligan candidate, of one
 *  window, and exactly the candidates the spot offers. */
export function mulliganSpotOf(
    position: PlaybookPosition,
    keys: readonly string[]
): MulliganSpot | null {
    const candidates = keys.map(mulliganCandidateOfKey);
    if (candidates.length === 0 || candidates.some((c) => c === null)) {
        return null;
    }
    const first = candidates[0] as MulliganCandidate;
    const bottomCount = first.kind === "mulligan" ? 0 : first.cards.length;
    if (position.seat !== "me" || position.setup?.length) return null;
    const hand: string[] = [];
    const specCards = position.spec.cards;
    for (let c = 0; c < specCards.length; c++) {
        const card = specCards[c];
        if (card.owner !== "me" || card.zone !== "hand") return null;
        for (let i = 0; i < (card.count ?? 1); i++) hand.push(card.name);
    }
    const deck =
        position.deckKnowledge?.find((k) => k.seat === "me")?.cards ?? [];
    const opponentDeck = position.deckKnowledge?.find(
        (k) => k.seat === "opp"
    )?.cards;
    const spot: MulliganSpot = {
        hand,
        deck: deck.slice(),
        ...(opponentDeck?.length ? { opponentDeck: opponentDeck.slice() } : {}),
        onThePlay: position.spec.activePlayer !== "opp",
        bottomCount,
        mulligansTaken: position.spec.mulligansTaken?.me ?? bottomCount,
    };
    const offered = mulliganCandidates(spot).map(mulliganCandidateKey);
    if (
        offered.length !== keys.length ||
        offered.some((key, i) => key !== keys[i])
    ) {
        return null;
    }
    return spot;
}

/** Whether `keys` are a mulligan question's — what sends an entry's vectors
 *  down this module's path rather than the search's. */
export function isMulliganQuestion(keys: readonly string[]): boolean {
    return keys.length > 0 && keys.every((k) => mulliganCandidateOfKey(k));
}

/** The Generated Vectors of the spot and of each candidate's after-state,
 *  for the seat, in candidate order. Throws when the position does not
 *  build (a name no card has). */
export function mulliganVectors(spot: MulliganSpot): PlaybookVectors {
    const position = mulliganPosition(spot);
    const verdict: Verdict = {
        id: "mulligan",
        ...position,
        candidates: [],
        answer: { kind: "right", rightIndexes: [] },
        author: "playbook",
        createdAt: "",
        source: "authored",
    };
    const state = buildVerdictState(verdict);
    const seatId = seatPlayerId(state, "me");
    withMulligansTaken(state, seatId, spot.mulligansTaken);
    const deckKnowledge = bladeDeckKnowledge(state, scenarioOfVerdict(verdict));
    const read = (board: GameState) =>
        sortedNamedEntries(
            generatedVector(board, seatId, undefined, deckKnowledge)
        );
    return {
        position: read(state),
        candidates: mulliganCandidates(spot).map((candidate) =>
            read(
                mulliganAfterState(
                    state,
                    seatId,
                    candidate,
                    spot.mulligansTaken
                )
            )
        ),
    };
}

/** Records on `state` that the seat has taken `taken` mulligans (CR 103.5). */
function withMulligansTaken(
    state: GameState,
    seatId: string,
    taken: number
): void {
    state.mulligan = {
        ...makeMulliganState(state),
        mulligansTaken: state.players.map((p) => (p.id === seatId ? taken : 0)),
    };
}

/** The board after `candidate`: the cards it sends away moved from the
 *  seat's hand to the bottom of its library (CR 103.5), and one more mulligan
 *  taken when it is one. */
function mulliganAfterState(
    state: GameState,
    seatId: string,
    candidate: MulliganCandidate,
    mulligansTaken: number
): GameState {
    if (candidate.kind === "mulligan" && candidate.decision === "keep") {
        return state;
    }
    const probe = cloneGameState(state);
    const player = probe.players.find((p) => p.id === seatId);
    if (!player) return probe;
    const leaving =
        candidate.kind === "mulligan"
            ? player.hand.slice()
            : pickByName(player.hand, candidate.cards);
    const gone = new Set(leaving.map((card) => card.id));
    player.hand = player.hand.filter((card) => !gone.has(card.id));
    player.library = [
        ...player.library,
        ...leaving.map((card) => ({ ...card, zone: "library" as const })),
    ];
    if (candidate.kind === "mulligan") {
        withMulligansTaken(probe, seatId, mulligansTaken + 1);
    }
    return probe;
}

function pickByName(
    hand: readonly CardInstanceState[],
    names: readonly string[]
): CardInstanceState[] {
    const out: CardInstanceState[] = [];
    for (let n = 0; n < names.length; n++) {
        const name = names[n];
        const card = hand.find(
            (c) => !out.includes(c) && nameOfCard(c) === name
        );
        if (card) out.push(card);
    }
    return out;
}

function nameOf(cardId: string): string | null {
    return tryGetDefinition(cardId)?.name ?? null;
}

function nameOfCard(card: CardInstanceState): string | null {
    const id = (card.card as { id?: string } | undefined)?.id;
    return id ? nameOf(id) : null;
}

/** The spot `seatId` owes in `state`, or `null` when it owes no mulligan
 *  decision or a card of its hand or deck has no definition. */
export function mulliganSpotOfState(
    state: GameState,
    seatId: string,
    deckKnowledge?: DeckKnowledgeBySeat
): MulliganSpot | null {
    if (state.phase !== "MULLIGAN" || !state.mulligan) return null;
    let bottomCount: number;
    const head = state.pendingChoices?.[0];
    if (state.mulligan.bottoming) {
        if (head?.kind !== "mulligan-bottom" || head.playerId !== seatId) {
            return null;
        }
        bottomCount =
            typeof head.count === "number" ? head.count : head.count.max;
        if (bottomCount <= 0) return null;
    } else {
        if (state.mulligan.declaringPlayerId !== seatId) return null;
        bottomCount = 0;
    }
    const seat = state.players.findIndex((p) => p.id === seatId);
    if (seat < 0) return null;
    const player = state.players[seat];
    const hand: string[] = [];
    for (let c = 0; c < player.hand.length; c++) {
        const card = player.hand[c];
        const name = nameOfCard(card);
        if (name === null) return null;
        hand.push(name);
    }
    const deck: string[] = [];
    const deckIds = knowledgeFor(deckKnowledge, seatId) ?? [];
    for (let d = 0; d < deckIds.length; d++) {
        const id = deckIds[d];
        const name = nameOf(id);
        if (name === null) return null;
        deck.push(name);
    }
    // The other seat's list, where the level grants it (ADR 0192, Amendment
    // VI): what its `opp` Deck Needs are read from. An id the catalogue does
    // not name is left out, as the Needs leave it out.
    const opponentDeck: string[] = [];
    const other = state.players.find((p) => p.id !== seatId);
    const otherIds = other ? (knowledgeFor(deckKnowledge, other.id) ?? []) : [];
    for (let d = 0; d < otherIds.length; d++) {
        const name = nameOf(otherIds[d]);
        if (name !== null) opponentDeck.push(name);
    }
    return {
        hand,
        deck,
        ...(opponentDeck.length > 0 ? { opponentDeck } : {}),
        onThePlay: state.activePlayerId === seatId,
        bottomCount,
        mulligansTaken: state.mulligan.mulligansTaken[seat] ?? 0,
    };
}

/** The question of `spot`: the request for the Playbook, and the
 *  candidates' keys in request order. */
export function mulliganQuestionOfSpot(
    spot: MulliganSpot,
    k: number
): PlaybookQuestionAsked {
    const candidates = mulliganCandidates(spot);
    const vectors = mulliganVectors(spot);
    return {
        request: playbookRequestOf(
            vectors.position,
            vectors.candidates,
            k,
            candidates.map((c) => c.kind)
        ),
        keys: candidates.map(mulliganCandidateKey),
    };
}
