// A Verdict lowered to a Playbook entry (ADR 0187): the judgement kept whole,
// its source and game named, and the Generated Vector of the position and of
// the position after each recorded candidate computed under one catalogue
// version.
//
// THE VECTORS are read as `candidateFeatures` reads an Eval Pair — off the
// candidate's settled 1-ply probe (`candidateSettledState`) — for the
// deciding seat, with the deck knowledge the Verdict records. When that holds
// the seat's own list, its library is the live Bot's and not the filler an
// Eval Pair's board keeps (`./rebuiltLibrary`, issue #13934). The
// candidates are the RECORDED ones, resolved on the rebuilt position
// (`resolveVerdictMoves`), in the Verdict's order: entry index i is
// Verdict candidate i.
//
// REBUILT FROM THE POSITION. `rebuildEntryVectors` reads nothing but the
// entry's stored position and candidates, through the same path, so a change
// to the columns is a recomputation, never a migration of numbers.
//
// Reaches the engine (the position is rebuilt): kept out of any barrel a leaf
// evaluation imports.

import { bladeDeckKnowledge } from "../blade/runner";
import { seatPlayerId } from "../blade/matcher";
import { generatedVector } from "../generatedVector/generate";
import { sortedNamedEntries } from "../generatedVector/vector";
import { verdictDecisionClass } from "../verdicts/coverage";
import {
    candidateSettledState,
    resolveVerdictMoves,
} from "../verdicts/evalPairs";
import { agreesWithVerdict, isIndifferent } from "../verdicts/grade";
import { canonicalJson } from "../verdicts/identity";
import { buildVerdictState, scenarioOfVerdict } from "../verdicts/position";
import { sha256Hex } from "../verdicts/sha256";
import {
    isMulliganQuestion,
    mulliganSpotOf,
    mulliganVectors,
} from "./mulligan";
import { withRebuiltLibraries } from "./rebuiltLibrary";
import type { Verdict } from "../verdicts/types";
import type { Move } from "../../moves";
import type { GameState } from "../../state";
import {
    PLAYBOOK_ENTRY_SCHEMA,
    type PlaybookEntry,
    type NamedVector,
    type PlaybookGame,
    type PlaybookSource,
    type PlaybookVectors,
} from "./types";

/** The prefix of an entry id; versions the encoding, never the payload. */
export const PLAYBOOK_ENTRY_ID_PREFIX = "pb1-";

/** The content name of an entry: the judgement (its Verdict id), the source
 *  and the game. Two sources holding one judgement are two entries; one
 *  source recomputing its vectors is the same entry. */
export function playbookEntryIdOf(
    entry: Pick<PlaybookEntry, "verdictId" | "source" | "game">
): string {
    return `${PLAYBOOK_ENTRY_ID_PREFIX}${sha256Hex(
        canonicalJson({
            verdictId: entry.verdictId,
            source: { id: entry.source.id, kind: entry.source.kind },
            game: entry.game,
        })
    )}`;
}

/** The candidates playing which agrees with `verdict`, ascending. */
export function playbookRightIndexes(
    verdict: Pick<Verdict, "answer" | "reading" | "candidates">
): number[] {
    const out: number[] = [];
    for (let i = 0; i < verdict.candidates.length; i++) {
        if (agreesWithVerdict(verdict, i)) out.push(i);
    }
    return out;
}

/** The Generated Vectors of `verdict`'s position and recorded candidates.
 *  Throws when the position no longer rebuilds or a candidate no longer
 *  resolves — a vector of a board that is not the judged one is worse than
 *  none. */
export function playbookVectorsOf(
    verdict: Pick<
        Verdict,
        "id" | "spec" | "setup" | "seat" | "deckKnowledge" | "candidates"
    >
): PlaybookVectors {
    // An opening-hand question (issue #12022) has no Move to resolve: its
    // candidates are by name and its after-states are probed by `./mulligan`.
    const keys = verdict.candidates.map((c) => c.key);
    if (isMulliganQuestion(keys)) {
        const spot = mulliganSpotOf(verdict, keys);
        if (!spot) {
            throw new Error(
                `playbook vectors of ${verdict.id}: not a mulligan question`
            );
        }
        return mulliganVectors(spot);
    }
    const { state, seatId, moves, read } = rebuiltPlaybookDecision(verdict);
    return {
        position: read(state),
        candidates: moves.map((move) =>
            read(candidateSettledState(state, seatId, move))
        ),
    };
}

/** A recorded decision rebuilt: its position (the libraries as the live Bot
 *  reads them, `withRebuiltLibraries`), the deciding seat, its
 *  candidates resolved in order, and the Generated Vector read of any board
 *  for that seat with the Verdict's deck knowledge. Throws when the position
 *  no longer rebuilds or a candidate no longer resolves. */
export function rebuiltPlaybookDecision(
    verdict: Pick<
        Verdict,
        "id" | "spec" | "setup" | "seat" | "deckKnowledge" | "candidates"
    >
): {
    state: GameState;
    seatId: string;
    moves: Move[];
    read: (board: GameState) => NamedVector;
} {
    // The rebuild reads the position and the candidate keys only; the answer
    // is filled so the record is a well-formed Verdict, never read.
    const asVerdict: Verdict = {
        ...verdict,
        answer: { kind: "right", rightIndexes: [] },
        author: "playbook",
        createdAt: "",
        source: "authored",
    };
    const built = buildVerdictState(asVerdict);
    const seatId = seatPlayerId(built, verdict.seat);
    const deckKnowledge = bladeDeckKnowledge(
        built,
        scenarioOfVerdict(asVerdict)
    );
    const state = withRebuiltLibraries(built, verdict, seatId, deckKnowledge);
    const resolved = resolveVerdictMoves(asVerdict, state, seatId);
    if ("error" in resolved) {
        throw new Error(`playbook vectors of ${verdict.id}: ${resolved.error}`);
    }
    const read = (board: GameState): NamedVector =>
        sortedNamedEntries(
            generatedVector(board, seatId, undefined, deckKnowledge)
        );
    return { state, seatId, moves: resolved.moves, read };
}

/** What a Verdict that does not lower says instead. */
export type PlaybookRefusal = { verdictId: string; refused: string };

/** `verdict` as a Playbook entry of `source`, or why it is none. A Verdict
 *  that states no preference is refused — an Indifferent one, or one every
 *  candidate (or none) agrees with: it would propose nothing. The game is
 *  the Verdict's own `origin` unless `game` is handed in. */
export function playbookEntryOf(
    verdict: Verdict,
    options: {
        source: PlaybookSource;
        catalogueVersion: string;
        game?: PlaybookGame | null;
    }
): { entry: PlaybookEntry } | PlaybookRefusal {
    const refuse = (refused: string): PlaybookRefusal => ({
        verdictId: verdict.id,
        refused,
    });
    if (isIndifferent(verdict)) {
        return refuse("an Indifferent Verdict proposes no move");
    }
    const rightIndexes = playbookRightIndexes(verdict);
    if (rightIndexes.length === 0) {
        return refuse("no candidate agrees with the judgement");
    }
    if (rightIndexes.length === verdict.candidates.length) {
        return refuse("every candidate agrees with the judgement");
    }
    const game = options.game !== undefined ? options.game : gameOf(verdict);
    let vectors: PlaybookVectors;
    try {
        vectors = playbookVectorsOf(verdict);
    } catch (error) {
        return refuse(error instanceof Error ? error.message : String(error));
    }
    const named = { verdictId: verdict.id, source: options.source, game };
    return {
        entry: {
            schema: PLAYBOOK_ENTRY_SCHEMA,
            id: playbookEntryIdOf(named),
            verdictId: verdict.id,
            position: {
                spec: verdict.spec,
                ...(verdict.setup?.length ? { setup: verdict.setup } : {}),
                seat: verdict.seat,
                ...(verdict.deckKnowledge?.length
                    ? { deckKnowledge: verdict.deckKnowledge }
                    : {}),
            },
            candidates: verdict.candidates.map((c) => ({
                key: c.key,
                description: c.description,
            })),
            rightIndexes,
            decisionClass: verdictDecisionClass(verdict) ?? "unclassified",
            source: options.source,
            game,
            catalogueVersion: options.catalogueVersion,
            vectors,
        },
    };
}

/** The entry's vectors recomputed from its stored position and candidates
 *  alone, under the catalogue of this build. */
export function rebuildEntryVectors(entry: PlaybookEntry): PlaybookVectors {
    return playbookVectorsOf({
        id: entry.verdictId,
        ...entry.position,
        candidates: entry.candidates,
    });
}

function gameOf(verdict: Verdict): PlaybookGame | null {
    const gameId = verdict.origin?.gameId;
    if (gameId === undefined || gameId.length === 0) return null;
    const seq = verdict.origin?.seq;
    return seq === undefined ? { gameId } : { gameId, seq };
}
