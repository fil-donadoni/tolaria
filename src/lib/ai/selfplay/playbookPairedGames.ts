// The Playbook in real games (issue #12396): one Bot-against-Bot game played
// in one of two arms, so the same game on the same seed can be compared with
// the Playbook and without it.
//
//   - `without`: the focus seat searches as the shipped Bot does — no
//     Playbook (`ABSENT_PLAYBOOK`), the shipped weights;
//   - `with`: the focus seat hands the search an in-memory Playbook under the
//     weight-1 variant (`playbook-root-weight-1`, the one that would ship:
//     the proposal pulls the root by `1 · pull`, the pull off the store's
//     fitted curve). At every real decision where the Playbook proposed with
//     a pull above zero, the SAME search is run again on the same root and
//     seed without the pull — the Bot's own pick. A decision where the two
//     picks differ is a Playbook-moved decision, and it is lowered as a
//     position (as `syntheticPositions.ts` lowers one) for the model and the
//     owner to judge.
//
// The opponent never reads the Playbook and searches under the shipped
// weights in both arms. Both seats hold both decklists, as the Brain's live
// search does and as every Playbook entry's vectors were read
// (`bladeDeckKnowledge`): a question read without them would sit far from
// every entry for a reason that is not the board.
//
// THE PAIRING. Both arms draw the per-decision seeds from one stream of the
// game's seed (`runHeadlessGame`), the Playbook asks nothing of the stream,
// and the counterfactual search clones the root like any search: so the two
// arms play the same game, move for move, up to the first decision the
// Playbook moves. From there they are two games.
//
// The game id is `syntheticGameIdOf`'s, so the split reads it as it reads a
// sampled game: an exam-side game is never played, and no position of it
// exists to be judged.

import {
    createInitialGameState,
    searchWithTrace,
    type GameState,
    type Move,
} from "@convex/gre";
import { getCardByName } from "@convex/cards/catalogue";
import type { DeckKnowledgeBySeat } from "@convex/gre/deckKnowledge";
import { describeMove } from "@convex/gre/describeMove";
import {
    decisionClassOfMove,
    type DecisionClass,
} from "@convex/gre/ai/verdicts/coverage";
import {
    lowerDecision,
    UNCAPTURED_NOTE_PREFIX,
} from "@convex/gre/ai/verdicts/lowering";
import type { Playbook } from "@convex/gre/ai/playbook/consult";
import { playbookSideOfGame } from "@convex/gre/ai/playbook/split";
import type { SyntheticPosition } from "@convex/gre/ai/playbook/syntheticTypes";
import {
    LADDER_VARIANTS,
    setSearchVariant,
} from "@convex/gre/ai/searchVariant";
import { deckToPlayerInput } from "./decks";
import { runHeadlessGame, type GameEndReason } from "./playGame";
import {
    maskOpponentHands,
    syntheticGameIdOf,
    type SyntheticDeck,
    type SyntheticGameSpec,
} from "./syntheticPositions";

/** The arm a game is played in. */
export type PairedArm = "with" | "without";

/** The variant the `with` arm's focus seat searches under: the one that
 *  would ship (issue #12396 measures it, ships nothing). */
export const PAIRED_PLAYBOOK_VARIANT = "playbook-root-weight-1";

/** The same arm when the Playbook proposes with its Policy (issue #13712):
 *  weight 1, the weight the owner ruled when none keeps `must` green. */
export const PAIRED_POLICY_VARIANT = "playbook-policy-weight-1";

/** What the Playbook did at one real decision of the focus seat. */
export type PairedPlaybookOutcome =
    /** A proposal with a pull above zero: it could steer the root. */
    | "proposed"
    /** A proposal with no pull (no curve, or a curve at chance). */
    | "no-pull"
    /** The store holds no entry at a move kind the question asks (a hole). */
    | "hole"
    /** Asked and nothing came back. */
    | "silent";

/** Why a moved decision has no position for the model to judge. */
export type PairedLoweringSkip =
    /** The two picks lower to one candidate: interchangeable twins. */
    | "twins"
    /** The lowering refused the position (its refusal kind). */
    | string;

/** One real decision of the focus seat. */
export type PairedDecision = {
    /** The decision's index in its game, counted over both seats. */
    seq: number;
    turn: number;
    /** The class of the move played. */
    decisionClass: DecisionClass;
    /** Root candidates the search weighed. */
    candidates: number;
    /** `with` only — absent in the `without` arm. */
    playbook?: {
        outcome: PairedPlaybookOutcome;
        uncovered?: string[];
        distance: number | null;
        pull: number | null;
        confidence: number | null;
        /** The class of the move proposed (issue #13712), whether or not
         *  the search played it. */
        proposedClass?: DecisionClass;
        /** The Policy's top score less its second, when it proposed. */
        margin?: number;
        /** The search's pick differs from the pick without the pull. */
        moved: boolean;
        /** Moved: the class of the Bot's own pick (the one without the
         *  pull). */
        ownClass?: DecisionClass;
        /** Moved: the position id the model judges, when it lowered. */
        positionId?: string;
        /** Moved: the Verdict indexes of the two picks in the position. */
        playbookPickIndex?: number;
        ownPickIndex?: number;
        /** Moved, lowered: the facts the position could not carry
         *  (`uncapturedAsNotes`, ADR 0189 fields PRD issue #11509 has not
         *  mapped yet) — judged past, and listed in the owner's file. */
        notCaptured?: string[];
        /** Moved, no position: why. */
        skipped?: PairedLoweringSkip;
        /** The pick without the pull, ms (only where it was searched). */
        counterfactualMs?: number;
    };
    /** Wall-clock of the search that chose the move played, ms — in the
     *  `with` arm it includes asking the Playbook. */
    ms: number;
};

/** One game in one arm. */
export type PairedGameOutcome = {
    gameId: string;
    arm: PairedArm;
    side: "playbook" | "exam";
    focus: string;
    opponent: string;
    /** The seat the focus deck sits in (A in a mirror). */
    focusSeat: "A" | "B";
    /** Who won, from the focus deck's side; null when nobody did. */
    result: "win" | "loss" | null;
    reason: GameEndReason | "exam-side";
    turns: number;
    plies: number;
    decisions: PairedDecision[];
    /** Moved decisions that lowered, for the model to judge. */
    positions: SyntheticPosition[];
};

const SEAT_A = "A";
const SEAT_B = "B";

function namesOf(deck: SyntheticDeck): string[] {
    return deck.cards.map((c) => c.cardName);
}

/** Both seats' decklists, as definition ids — what `bladeDeckKnowledge`
 *  gives an entry's vectors. */
function bothDecklists(spec: SyntheticGameSpec): DeckKnowledgeBySeat {
    return [
        {
            playerId: SEAT_A,
            cardIds: namesOf(spec.deckA).map((n) => getCardByName(n).id),
        },
        {
            playerId: SEAT_B,
            cardIds: namesOf(spec.deckB).map((n) => getCardByName(n).id),
        },
    ];
}

/** The seat `focus` sits in: A when both seats hold it (the mirror). */
export function focusSeatOf(
    spec: Pick<SyntheticGameSpec, "deckA" | "deckB">,
    focus: string
): "A" | "B" {
    if (spec.deckA.id === focus) return SEAT_A;
    if (spec.deckB.id === focus) return SEAT_B;
    throw new Error(
        `${focus} sits in neither seat (${spec.deckA.id}, ${spec.deckB.id})`
    );
}

function sameMove(a: Move | null, b: Move | null): boolean {
    return JSON.stringify(a) === JSON.stringify(b);
}

function timed<T>(run: () => T): { value: T; ms: number } {
    const t0 = performance.now();
    const value = run();
    return { value, ms: performance.now() - t0 };
}

/** Play `spec` in `arm` with `focus` as the measured seat. `playbook` is read
 *  by the `with` arm only, under `variantName`. */
export function playPairedGame(
    spec: SyntheticGameSpec,
    focus: string,
    arm: PairedArm,
    playbook: Playbook | null,
    variantName:
        | typeof PAIRED_PLAYBOOK_VARIANT
        | typeof PAIRED_POLICY_VARIANT = PAIRED_PLAYBOOK_VARIANT
): PairedGameOutcome {
    if (arm === "with" && !playbook) {
        throw new Error("the with arm needs a Playbook");
    }
    const gameId = syntheticGameIdOf(spec);
    const side = playbookSideOfGame(gameId);
    const focusSeat = focusSeatOf(spec, focus);
    const own = focusSeat === SEAT_A ? spec.deckA : spec.deckB;
    const other = focusSeat === SEAT_A ? spec.deckB : spec.deckA;
    const base = {
        gameId,
        arm,
        side,
        focus,
        opponent: other.id,
        focusSeat,
    };
    if (side === "exam") {
        return {
            ...base,
            result: null,
            reason: "exam-side",
            turns: 0,
            plies: 0,
            decisions: [],
            positions: [],
        };
    }
    const knowledge = bothDecklists(spec);
    const variant = LADDER_VARIANTS[variantName];
    // The Playbook as handed in, noting the class of the move it proposes;
    // `uncovered` and the rest are read through it.
    let proposedClass: DecisionClass | undefined;
    const watched: Playbook | null = playbook
        ? (Object.assign(Object.create(playbook) as Playbook, {
              propose: (question: Parameters<Playbook["propose"]>[0]) => {
                  const proposal = playbook.propose(question);
                  const move = proposal && question.moves[proposal.index];
                  proposedClass = move ? decisionClassOfMove(move) : undefined;
                  return proposal;
              },
          }) as Playbook)
        : null;
    const decisions: PairedDecision[] = [];
    const positions: SyntheticPosition[] = [];
    let seq = 0;

    const lowerMoved = (
        position: GameState,
        played: Move,
        ownPick: Move,
        at: number
    ): Pick<
        NonNullable<PairedDecision["playbook"]>,
        | "positionId"
        | "playbookPickIndex"
        | "ownPickIndex"
        | "skipped"
        | "notCaptured"
    > => {
        const masked = maskOpponentHands(position, focusSeat);
        const a = lowerDecision(
            masked,
            focusSeat,
            describeMove(played, position),
            { uncapturedAsNotes: true }
        );
        if (!a.ok) return { skipped: a.kind };
        const b = lowerDecision(
            masked,
            focusSeat,
            describeMove(ownPick, position),
            { uncapturedAsNotes: true }
        );
        if (!b.ok) return { skipped: b.kind };
        const keys = (c: { key: string }[]) => c.map((x) => x.key).join("\n");
        if (keys(a.lowered.candidates) !== keys(b.lowered.candidates)) {
            return { skipped: "candidates-differ" };
        }
        const playbookPickIndex = a.lowered.botPickIndex;
        const ownPickIndex = b.lowered.botPickIndex;
        if (playbookPickIndex === ownPickIndex) return { skipped: "twins" };
        const positionId = `${gameId}#${at}`;
        positions.push({
            positionId,
            gameId,
            seq: at,
            gameSource: "bot-vs-bot",
            pool: spec.pool,
            deck: own.id,
            plan: own.plan,
            opponentDeck: other.id,
            stratumClass: decisionClassOfMove(ownPick),
            botPickIndex: ownPickIndex,
            spec: b.lowered.spec,
            deckKnowledge: [
                { seat: "me", cards: namesOf(own) },
                { seat: "opp", cards: namesOf(other) },
            ],
            candidates: b.lowered.candidates,
        });
        const notCaptured = b.lowered.dropped
            .filter((note) => note.startsWith(UNCAPTURED_NOTE_PREFIX))
            .map((note) => note.slice(UNCAPTURED_NOTE_PREFIX.length));
        return {
            positionId,
            playbookPickIndex,
            ownPickIndex,
            ...(notCaptured.length > 0 ? { notCaptured } : {}),
        };
    };

    const deciding: Parameters<typeof runHeadlessGame>[4] = (
        position,
        playerId,
        budget,
        searchSeed,
        _knowledge,
        repetition
    ) => {
        const at = seq++;
        if (playerId !== focusSeat) {
            return searchWithTrace(
                position,
                playerId,
                budget,
                searchSeed,
                knowledge,
                repetition
            ).move;
        }
        if (arm === "without") {
            const { value, ms } = timed(() =>
                searchWithTrace(
                    position,
                    playerId,
                    budget,
                    searchSeed,
                    knowledge,
                    repetition
                )
            );
            if (value.trace && value.move) {
                decisions.push({
                    seq: at,
                    turn: position.turn,
                    decisionClass: decisionClassOfMove(value.move),
                    candidates: value.trace.candidates.length,
                    ms,
                });
            }
            return value.move;
        }
        setSearchVariant(variant);
        proposedClass = undefined;
        let steered;
        try {
            steered = timed(() =>
                searchWithTrace(
                    position,
                    playerId,
                    budget,
                    searchSeed,
                    knowledge,
                    repetition,
                    undefined,
                    watched as Playbook
                )
            );
        } finally {
            setSearchVariant(null);
        }
        const { move, trace } = steered.value;
        if (!trace || !move) return move;
        const read = trace.playbook;
        const outcome: PairedPlaybookOutcome = !read
            ? "silent"
            : read.uncovered
              ? "hole"
              : read.proposal === null
                ? "silent"
                : (read.pull ?? 0) > 0
                  ? "proposed"
                  : "no-pull";
        const decision: PairedDecision = {
            seq: at,
            turn: position.turn,
            decisionClass: decisionClassOfMove(move),
            candidates: trace.candidates.length,
            ms: steered.ms,
            playbook: {
                outcome,
                ...(read?.uncovered ? { uncovered: read.uncovered } : {}),
                distance: read?.nearestDistance ?? null,
                pull: read?.pull ?? null,
                confidence: read?.confidence ?? null,
                ...(proposedClass ? { proposedClass } : {}),
                ...(read?.policy ? { margin: read.policy.margin } : {}),
                moved: false,
            },
        };
        if (outcome === "proposed") {
            // The Bot's own pick: the same search on the same root and seed,
            // the shipped weights, no Playbook.
            const own = timed(
                () =>
                    searchWithTrace(
                        position,
                        playerId,
                        budget,
                        searchSeed,
                        knowledge,
                        repetition
                    ).move
            );
            const pb = decision.playbook!;
            pb.counterfactualMs = own.ms;
            if (own.value && !sameMove(move, own.value)) {
                pb.moved = true;
                pb.ownClass = decisionClassOfMove(own.value);
                Object.assign(pb, lowerMoved(position, move, own.value, at));
            }
        }
        decisions.push(decision);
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
        deciding
    );
    const decided = result.winnerId !== null;
    return {
        ...base,
        result: !decided
            ? null
            : result.winnerId === focusSeat
              ? "win"
              : "loss",
        reason: result.reason,
        turns: result.turns,
        plies: result.plies,
        decisions,
        // An undecided game's positions are kept too: the decision was
        // real whatever stopped the game later, and the measure is of the
        // decision, not of the outcome.
        positions,
    };
}
