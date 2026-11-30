// The in-play Verdict judge's answers, kept per captured decision (issue
// #10242), so the game-end sample finds them instead of asking again.
//
// KEYED BY THE DECISION: the deciding seat and the `seq` of the state it
// decided on — one decision per `seq` in a capture (`captureHumanDecision`
// ignores a repeat). A decision the reservoir later evicts keeps its row and
// simply goes unused.
//
// RELOAD-SAFE, with the capture's lifetime: every answer is written through
// to the `judged` store (`verdict-proposal-persistence.ts`, best-effort), and
// a cache opened for the same game reads them back. One game at a time — a
// cache opened for another game drops the previous game's rows. A row also
// names the budget and seed it was searched at, so a row from another
// configuration is never taken for an answer.
//
// Only answers are kept: a consult that failed or timed out leaves no row, so
// the game-end path asks again.

import type { Move } from "@convex/gre";
import type { AiTraceSource } from "./trace-store";
import {
    readProposalStore,
    writeProposalStore,
} from "./verdict-proposal-persistence";

/** What a cached answer was searched at. */
export type JudgeBudget = { iterations: number; seed: number };

type JudgedRow = JudgeBudget & { gameId: string; move: Move };

export type VerdictJudgeCache = {
    /** Resolves once the stored answers are read (at once without storage). */
    ready: Promise<void>;
    /** The answer kept for `source`, or `undefined` when none is. */
    answered: (source: AiTraceSource) => Move | undefined;
    /** Keep `move` as the answer for `source` — in memory now, in storage
     *  once the stored rows are read. A no-op after `close()`. */
    remember: (source: AiTraceSource, move: Move) => void;
    /** Stop writing: the game was left. Idempotent. */
    close: () => void;
};

/** The decision `source` was captured as: its seat and its state's `seq`. */
export function judgedDecisionKey(source: AiTraceSource): string {
    return `${source.botId}@${source.state.seq}`;
}

function isJudgedRow(x: unknown): x is JudgedRow {
    if (typeof x !== "object" || x === null) return false;
    const row = x as Partial<JudgedRow>;
    return (
        typeof row.gameId === "string" &&
        typeof row.iterations === "number" &&
        typeof row.seed === "number" &&
        typeof row.move === "object" &&
        row.move !== null
    );
}

/** Open `gameId`'s cache of answers searched at `budget`. */
export function openVerdictJudgeCache(
    gameId: string,
    budget: JudgeBudget
): VerdictJudgeCache {
    const answers = new Map<string, Move>();
    let closed = false;
    const belongs = (row: unknown): row is JudgedRow =>
        isJudgedRow(row) &&
        row.gameId === gameId &&
        row.iterations === budget.iterations &&
        row.seed === budget.seed;

    const ready = (async () => {
        const rows = await readProposalStore("judged");
        const kept: Record<string, JudgedRow> = {};
        let foreign = false;
        for (const [key, row] of Object.entries(rows)) {
            if (belongs(row)) kept[key] = row;
            else foreign = true;
        }
        for (const [key, row] of Object.entries(kept)) {
            // An answer remembered while storage was read is the same one.
            if (!answers.has(key)) answers.set(key, row.move);
        }
        // Another game's rows (or another budget's) go before this game's
        // first write.
        if (foreign && !closed) await writeProposalStore("judged", kept, true);
    })();

    return {
        ready,
        answered: (source) => answers.get(judgedDecisionKey(source)),
        remember: (source, move) => {
            if (closed) return;
            const key = judgedDecisionKey(source);
            answers.set(key, move);
            const row: JudgedRow = { gameId, ...budget, move };
            void ready.then(() => {
                if (!closed) void writeProposalStore("judged", { [key]: row });
            });
        },
        close: () => {
            closed = true;
        },
    };
}
