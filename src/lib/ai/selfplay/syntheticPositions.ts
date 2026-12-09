// Positions for Synthetic Verdicts, taken from Bot-against-Bot games (ADR 0187
// Decision 5, issue #11346).
//
// One game between two decks at a FIXED iteration budget and seed — so the
// same game is played on any machine — with every search decision of either
// seat lowered as the deciding seat sees it:
//
//   - the opponent's hand is masked to opaque placeholders before lowering,
//     so the spec carries its SIZE (`hiddenHand`), never its cards — headless
//     self-play holds perfect information, a player never does;
//   - a decision the lowering refuses, or that offers fewer than two
//     candidates, is left out. What the lowering carries with a routine loss
//     (`dropped`: library contents, live-only bookkeeping) is kept, as every
//     captured Verdict is: `lowerDecision` refuses the losses that change the
//     decision (a lost stack, a lost combat, a candidate list that no longer
//     matches the live one);
//   - only a DECIDED game yields positions: one that ended on a harness guard
//     (`max-plies`, a search error) is a game nobody won, and its positions
//     are dropped whole.
//
// Every decision is also COUNTED under the kind of the move the Bot played
// (`byKind`, issue #12173): how many the game asked, how many became
// positions, why the rest did not, and — on a `stack-not-lowerable` refusal —
// which field blocked the stack. At a pending choice every candidate is of
// that kind, so this is the supply a hole round (`plan --kind`) draws on, and
// a kind with none says whether the decks never ask it or the lowering
// refuses it. It counts an undecided game's decisions too: the reason a
// kind is missing is the same in a game nobody won.
//
// A game on the exam side of the split (`playbookSideOfGame`) is never
// played: its id is computed first and the game is skipped, so no position
// of it exists to be judged.

import { createInitialGameState, search, type GameState } from "@convex/gre";
import { PLACEHOLDER_CARD_ID } from "@convex/gre/constants";
import { describeMove } from "@convex/gre/describeMove";
import { decisionClassOfKey } from "@convex/gre/ai/verdicts/coverage";
import {
    lowerDecision,
    type VerdictRefusalKind,
} from "@convex/gre/ai/verdicts/lowering";
import { playbookSideOfGame } from "@convex/gre/ai/playbook/split";
import type { SyntheticPosition } from "@convex/gre/ai/playbook/syntheticTypes";
import { deckToPlayerInput, type SeatableDeck } from "./decks";
import { runHeadlessGame, type GameEndReason } from "./playGame";

/** A deck of the population, with the plan it is played under. */
export type SyntheticDeck = SeatableDeck & { plan: string };

/** One game to play. */
export type SyntheticGameSpec = {
    pool: string;
    deckA: SyntheticDeck;
    deckB: SyntheticDeck;
    seed: number;
    /** ISMCTS iterations per decision, both seats — never wall-clock. */
    iterations: number;
};

/** Why a decision yielded no position. */
export type SyntheticSkip = VerdictRefusalKind | "single-candidate" | "no-move";

/** What one move kind's decisions came to in one game. */
export type SyntheticKindTally = {
    /** Decisions whose played move was of the kind. */
    decisions: number;
    /** Of those, the ones that became positions (before the decided-game
     *  filter: an undecided game's are counted, never kept). */
    positions: number;
    skipped: Partial<Record<SyntheticSkip, number>>;
    /** `stack-not-lowerable` refusals by blocking field (`triggerEvent`,
     *  `pendingTriggerBatch`, `target:<type>`, …): one count per refusal
     *  and field. */
    blockers?: Record<string, number>;
};

/** The kind a decision with no move is counted under. */
export const NO_MOVE_KIND = "none";

export type SyntheticGameOutcome = {
    gameId: string;
    side: "playbook" | "exam";
    /** False for an exam-side game (never played) and a guard stop. */
    decided: boolean;
    reason: GameEndReason | "exam-side";
    decisions: number;
    positions: SyntheticPosition[];
    skipped: Partial<Record<SyntheticSkip, number>>;
    /** Every decision of the game, by the kind of the move played. */
    byKind: Record<string, SyntheticKindTally>;
};

const SEAT_A = "A";
const SEAT_B = "B";

/** The game's identity: pool, decks, seed and budget. The split reads it
 *  alone, so the side of a game never depends on what happened in it. */
export function syntheticGameIdOf(spec: SyntheticGameSpec): string {
    return `bvb:${spec.pool}:${spec.deckA.id}:${spec.deckB.id}:${spec.seed}:${spec.iterations}`;
}

/** `state` as `viewerId` sees it for lowering: every other seat's hand is
 *  placeholders, so `specFromState` counts it into `hiddenHand`. */
export function maskOpponentHands(
    state: GameState,
    viewerId: string
): GameState {
    return {
        ...state,
        players: state.players.map((p) =>
            p.id === viewerId
                ? p
                : {
                      ...p,
                      hand: p.hand.map((c) => ({
                          ...c,
                          card: { id: PLACEHOLDER_CARD_ID },
                      })),
                  }
        ),
    } as GameState;
}

function cardNames(deck: SeatableDeck): string[] {
    return deck.cards.map((c) => c.cardName);
}

/** Play `spec`'s game and return the positions of its decisions. */
export function playSyntheticGame(
    spec: SyntheticGameSpec
): SyntheticGameOutcome {
    const gameId = syntheticGameIdOf(spec);
    const side = playbookSideOfGame(gameId);
    if (side === "exam") {
        return {
            gameId,
            side,
            decided: false,
            reason: "exam-side",
            decisions: 0,
            positions: [],
            skipped: {},
            byKind: {},
        };
    }
    const decks = new Map([
        [SEAT_A, { own: spec.deckA, other: spec.deckB }],
        [SEAT_B, { own: spec.deckB, other: spec.deckA }],
    ]);
    const positions: SyntheticPosition[] = [];
    const skipped: Partial<Record<SyntheticSkip, number>> = {};
    const byKind: Record<string, SyntheticKindTally> = {};
    const tallyOf = (kind: string): SyntheticKindTally =>
        (byKind[kind] ??= { decisions: 0, positions: 0, skipped: {} });
    const skip = (why: SyntheticSkip, tally: SyntheticKindTally) => {
        skipped[why] = (skipped[why] ?? 0) + 1;
        tally.skipped[why] = (tally.skipped[why] ?? 0) + 1;
    };
    let seq = 0;
    const observing: typeof search = (
        position,
        playerId,
        budget,
        searchSeed,
        knowledge,
        repetition
    ) => {
        const move = search(
            position,
            playerId,
            budget,
            searchSeed,
            knowledge,
            repetition
        );
        const at = seq++;
        const tally = tallyOf(move ? move.kind : NO_MOVE_KIND);
        tally.decisions++;
        if (!move) {
            skip("no-move", tally);
            return move;
        }
        const seat = decks.get(playerId);
        if (!seat) return move;
        const out = lowerDecision(
            maskOpponentHands(position, playerId),
            playerId,
            describeMove(move, position)
        );
        if (!out.ok) {
            skip(out.kind, tally);
            for (const { field } of out.blockers ?? []) {
                tally.blockers ??= {};
                tally.blockers[field] = (tally.blockers[field] ?? 0) + 1;
            }
            return move;
        }
        const { spec: lowered, candidates, botPickIndex } = out.lowered;
        if (candidates.length < 2) {
            skip("single-candidate", tally);
            return move;
        }
        tally.positions++;
        positions.push({
            positionId: `${gameId}#${at}`,
            gameId,
            seq: at,
            gameSource: "bot-vs-bot",
            pool: spec.pool,
            deck: seat.own.id,
            plan: seat.own.plan,
            opponentDeck: seat.other.id,
            stratumClass:
                decisionClassOfKey(candidates[botPickIndex].key) ??
                "unclassified",
            botPickIndex,
            spec: lowered,
            deckKnowledge: [
                { seat: "me", cards: cardNames(seat.own) },
                { seat: "opp", cards: cardNames(seat.other) },
            ],
            candidates,
        });
        return move;
    };
    const state = createInitialGameState(
        [
            deckToPlayerInput(spec.deckA, 0, SEAT_A),
            deckToPlayerInput(spec.deckB, 1, SEAT_B),
        ],
        spec.seed
    );
    const result = runHeadlessGame(
        state,
        { id: SEAT_A, budget: { iterations: spec.iterations } },
        { id: SEAT_B, budget: { iterations: spec.iterations } },
        spec.seed,
        observing
    );
    const decided = result.winnerId !== null;
    return {
        gameId,
        side,
        decided,
        reason: result.reason,
        decisions: seq,
        positions: decided ? positions : [],
        skipped,
        byKind,
    };
}
