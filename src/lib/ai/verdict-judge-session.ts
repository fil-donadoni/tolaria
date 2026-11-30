// The Verdict judge of ONE game, from its first captured decision to the
// game-end list (issue #10242, PRD issue #10240).
//
// DURING PLAY each decision the capture closes and holds is queued
// (`judge-scheduler.ts`): once the Bot's Brain is idle its human move is
// identified — a decision no legal move realises is never sampled, so never
// judged — and, the Bot still idle, the judge's Worker is consulted at the
// review's fixed budget and seed. The answer is kept per decision
// (`verdict-judge-cache.ts`, reload-safe). Everything captured is judged: the
// game-end sample is drawn from the whole capture, and judging all of it in
// advance is what leaves that sample as it was.
//
// AT GAME END the queue is dropped (`endPlay`) and `proposeVerdicts` takes
// the cached answers as they are; the residue — sampled decisions with none —
// is consulted at once, concurrently. A consult still running from play is
// joined, never asked twice.
//
// LEAVING drops the queue, the residue and the Workers (`close`); the cached
// answers stay in storage for a reload of the same game.

import type { Move } from "@convex/gre";
import type { DefinitionManifestEntry } from "@convex/definitionManifestEntry";
import type { CapturedDecision } from "./human-decision-capture";
import type { AiTraceSource } from "./trace-store";
import type { BrainJudge, CachedJudgement } from "./verdict-proposals";
import type {
    JudgeOutcomeTally,
    JudgeTimings,
} from "./verdict-proposal-telemetry";
import { openJudgeScheduler, type BusySignal } from "./judge-scheduler";
import {
    judgedDecisionKey,
    openVerdictJudgeCache,
    type JudgeBudget,
} from "./verdict-judge-cache";
import { openVerdictJudge, type VerdictJudge } from "./verdict-judge";
import { projectedToGameState } from "./state-adapter";
import { identifyHumanMove } from "./human-move-match";

export type VerdictJudgeSession = {
    gameId: string;
    /** Resolves once the cached answers are read back from storage. */
    ready: Promise<void>;
    /** Hand the judge's Workers a seat's Definition Manifest. */
    prime: (entries: readonly DefinitionManifestEntry[]) => void;
    /** A decision closed and held: queue it for judging in Bot idle time. */
    decisionClosed: (decision: CapturedDecision) => void;
    /** The game is over: no more in-play judging. Idempotent. */
    endPlay: () => void;
    /** The game-end consult for the residue — joins one already running. */
    judge: BrainJudge;
    /** The answers found during play. */
    cached: CachedJudgement;
    /** How every consult of this session ended — in play and at game end. */
    tally: JudgeOutcomeTally;
    /** Per answered consult of this session: search time, and the wait. */
    timings: JudgeTimings;
    /** Leave: the queue, the residue and the Workers go. Idempotent. */
    close: () => void;
};

/** Open `gameId`'s judge session: no Worker until the first consult. */
export function openVerdictJudgeSession(
    gameId: string,
    budget: JudgeBudget,
    busy: BusySignal,
    openJudge: () => VerdictJudge = openVerdictJudge
): VerdictJudgeSession {
    const judge = openJudge();
    const cache = openVerdictJudgeCache(gameId, budget);
    const scheduler = openJudgeScheduler(busy);
    /** Consults in flight, by decision — what the game end joins. */
    const inFlight = new Map<string, Promise<Move | null>>();
    let playing = true;
    let closed = false;

    function consult(source: AiTraceSource): Promise<Move | null> {
        const key = judgedDecisionKey(source);
        const running = inFlight.get(key);
        if (running) return running;
        const asked = judge
            .judge(source, { iterations: budget.iterations }, budget.seed)
            .then((move) => {
                if (move) cache.remember(source, move);
                return move;
            })
            .finally(() => inFlight.delete(key));
        inFlight.set(key, asked);
        return asked;
    }

    function decisionClosed(decision: CapturedDecision): void {
        if (!playing) return;
        const { source, calls } = decision;
        scheduler.enqueue(judgedDecisionKey(source), async (idle) => {
            await cache.ready;
            if (!playing || cache.answered(source)) return;
            await idle();
            const position = projectedToGameState(
                source.state,
                source.knowledge,
                source.botId
            );
            const humanMove = await identifyHumanMove(
                position,
                source.botId,
                calls
            );
            if (!humanMove) return;
            // Identifying took a while: the Bot may be searching by now.
            await idle();
            if (!playing) return;
            await consult(source);
        });
    }

    return {
        gameId,
        ready: cache.ready,
        prime: judge.prime,
        decisionClosed,
        endPlay: () => {
            playing = false;
            scheduler.close();
        },
        judge: (source) => (closed ? Promise.resolve(null) : consult(source)),
        cached: cache.answered,
        tally: judge.tally,
        timings: judge.timings,
        close: () => {
            if (closed) return;
            closed = true;
            playing = false;
            scheduler.close();
            cache.close();
            judge.close();
        },
    };
}
