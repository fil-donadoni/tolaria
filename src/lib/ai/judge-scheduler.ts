import { reportHandledError } from "~/lib/diagnostics/handled-errors";

// The in-play Verdict judge's queue (issue #10242): work that must never slow
// the Bot runs here, one job at a time, only while the Bot's Brain is idle.
//
// The Bot's Brain channel raises its busy signal before a consult's search
// starts and lowers it once the consult settled (`brain-client.ts`,
// `isBrainBusy` / `onBrainBusyChange`). This queue:
//
//   - starts a job only once the signal has been down for a grace
//     ({@link JUDGE_IDLE_GRACE_MS}), in the order the jobs were queued, one at
//     a time — the signal drops between two Bot consults of one turn (each is
//     its own busy stretch, with the move's round trip between them), and a
//     judge search started in that gap would overlap the next one;
//   - hands each job `idle()`, a wait for the signal to be down, so a job of
//     several steps (identify the human's move, THEN consult the judge) waits
//     again before the step that searches — a Bot consult that started
//     meanwhile is never shared with a judge search that could still wait;
//   - lets a job already searching when the Bot starts finish: the judge's
//     Worker is not the Bot's, and abandoning it would cost a Worker respawn
//     and its card install on every Bot move for an answer that is the same
//     either way (fixed budget and seed);
//   - takes a key per job and runs a key once: the capture can announce the
//     same decision twice (a replay after its storage is read);
//   - drops everything still queued on `close()` — leaving the game, or the
//     game ending, where whatever is left becomes the game-end residue.
//
// A job that throws costs that job alone.

/** The Bot's "searching" signal, injected: the Bot's Brain channel in the app,
 *  a hand-driven flag in a test. */
export type BusySignal = {
    isBusy: () => boolean;
    /** Be told each time the signal changes; returns the unsubscribe. */
    onChange: (listener: (busy: boolean) => void) => () => void;
};

/** One queued piece of work. `idle` resolves once the Bot has stopped
 *  searching for the grace — at once when it has — and never after
 *  `close()`. */
export type JudgeJob = (idle: () => Promise<void>) => Promise<void>;

/** How long the Bot must have stopped searching before a judge job starts or
 *  resumes. Covers the gap between back-to-back Bot consults (its move
 *  submitted, the next state received); a human's thinking time dwarfs it. */
export const JUDGE_IDLE_GRACE_MS = 300;

export type JudgeScheduler = {
    /** Queue `job` under `key`; a key queued or run before is ignored, as is
     *  any job after `close()`. */
    enqueue: (key: string, job: JudgeJob) => void;
    /** Drop the queue and stop listening. A job running keeps running; its
     *  `idle()` never resolves again. Idempotent. */
    close: () => void;
};

export function openJudgeScheduler(
    busy: BusySignal,
    graceMs: number = JUDGE_IDLE_GRACE_MS
): JudgeScheduler {
    const queue: { key: string; job: JudgeJob }[] = [];
    const seen = new Set<string>();
    let running = false;
    let closed = false;
    /** The Bot has been idle for the grace (or since before this opened). */
    let settled = !busy.isBusy();
    let grace: ReturnType<typeof setTimeout> | null = null;
    /** Jobs waiting in `idle()` for the Bot to settle. */
    let waiters: (() => void)[] = [];

    const quiet = () => settled && !busy.isBusy();

    const unsubscribe = busy.onChange((isBusy) => {
        if (closed) return;
        if (grace !== null) clearTimeout(grace);
        grace = null;
        settled = false;
        if (isBusy) return;
        grace = setTimeout(() => {
            grace = null;
            if (closed || busy.isBusy()) return;
            settled = true;
            const ready = waiters;
            waiters = [];
            for (const wake of ready) wake();
            pump();
        }, graceMs);
    });

    const idle = (): Promise<void> =>
        new Promise((resolve) => {
            if (closed) return;
            if (quiet()) resolve();
            else waiters.push(resolve);
        });

    function pump(): void {
        if (running || closed || !quiet()) return;
        const next = queue.shift();
        if (!next) return;
        running = true;
        void (async () => {
            try {
                await next.job(idle);
            } catch (cause: unknown) {
                console.warn("verdict judge: in-play job failed", cause);
                reportHandledError(cause, "judge-job");
            } finally {
                running = false;
                pump();
            }
        })();
    }

    return {
        enqueue: (key, job) => {
            if (closed || seen.has(key)) return;
            seen.add(key);
            queue.push({ key, job });
            pump();
        },
        close: () => {
            if (closed) return;
            closed = true;
            queue.length = 0;
            waiters = [];
            if (grace !== null) clearTimeout(grace);
            unsubscribe();
        },
    };
}
