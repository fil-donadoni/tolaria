// The forward of a designated player's decisions (issue #11342, ADR 0187
// Decision 5): every decision the capture closes is lowered and sent to the
// Playbook intake (`playbookCapture.submitDecision`), one at a time, only
// while the Bot's Brain is idle — on the in-play judge's own queue
// (`openJudgeScheduler`), so a capture never delays a Bot move and a decision
// announced twice is sent once.
//
// WHAT CAN BE LOST, stated:
//   - nothing already sent: the server's outbox keeps each row until the
//     Verdict Store holds it, retrying a failed store on every drain;
//   - a send that fails on the wire is retried by the Convex client for as
//     long as the tab is open;
//   - DROPPED and counted: a decision whose move is not identified or whose
//     position does not lower, one the server refuses, and every decision
//     still queued when the game is left (the tab closed, another game
//     opened) — the queue lives in the tab.

import { openJudgeScheduler, type BusySignal } from "./judge-scheduler";
import type { CapturedDecision } from "./human-decision-capture";
import type {
    DesignatedDecisionArgs,
    DesignatedDropReason,
    DesignatedLowering,
} from "./designated-decision-lowering";

/** Why a decision was not stored: the lowering's reasons, plus the server's
 *  refusal. */
export type DesignatedForwardDrop = DesignatedDropReason | "refused";

export type DesignatedForwardTally = {
    sent: number;
    dropped: Partial<Record<DesignatedForwardDrop, number>>;
};

export type DesignatedForwardDeps = {
    busy: BusySignal;
    lower: (
        gameId: string,
        decision: CapturedDecision
    ) => Promise<DesignatedLowering>;
    submit: (args: DesignatedDecisionArgs) => Promise<unknown>;
    /** Told of each drop, with its reason. */
    onDrop?: (reason: DesignatedForwardDrop, detail: string) => void;
    /** The scheduler's grace, for tests. */
    graceMs?: number;
};

export type DesignatedForwarder = {
    gameId: string;
    /** Queue one closed decision. */
    decisionClosed: (decision: CapturedDecision) => void;
    /** Drop what is still queued and stop. Idempotent. */
    close: () => void;
    tally: DesignatedForwardTally;
};

export function openDesignatedForwarder(
    gameId: string,
    deps: DesignatedForwardDeps
): DesignatedForwarder {
    const scheduler = openJudgeScheduler(deps.busy, deps.graceMs);
    const tally: DesignatedForwardTally = { sent: 0, dropped: {} };
    const drop = (reason: DesignatedForwardDrop, detail: string) => {
        tally.dropped[reason] = (tally.dropped[reason] ?? 0) + 1;
        deps.onDrop?.(reason, detail);
    };
    return {
        gameId,
        tally,
        decisionClosed: (decision) => {
            const key = `${decision.source.botId}:${decision.source.state.seq}`;
            scheduler.enqueue(key, async (idle) => {
                await idle();
                const lowered = await deps.lower(gameId, decision);
                if (!lowered.ok) {
                    drop(lowered.reason, lowered.detail ?? "");
                    return;
                }
                await idle();
                try {
                    await deps.submit(lowered.args);
                    tally.sent++;
                } catch (cause: unknown) {
                    drop(
                        "refused",
                        cause instanceof Error ? cause.message : String(cause)
                    );
                }
            });
        },
        close: () => scheduler.close(),
    };
}
