// The in-play Verdict judge's queue (issue #10242): work that must never slow
// the Bot runs here, one job at a time, only while the Bot's Brain is idle.
//
// The Bot's Brain channel raises its busy signal before a consult's search
// starts and lowers it once the consult settled (`brain-client.ts`,
// `isBrainBusy` / `onBrainBusyChange`). This queue:
//
//   - starts a job only while the signal is down, in the order the jobs were
//     queued, one at a time;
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

/** One queued piece of work. `idle` resolves once the Bot is not searching —
 *  at once when it is not — and never after `close()`. */
export type JudgeJob = (idle: () => Promise<void>) => Promise<void>;

export type JudgeScheduler = {
    /** Queue `job` under `key`; a key queued or run before is ignored, as is
     *  any job after `close()`. */
    enqueue: (key: string, job: JudgeJob) => void;
    /** Drop the queue and stop listening. A job running keeps running; its
     *  `idle()` never resolves again. Idempotent. */
    close: () => void;
};

export function openJudgeScheduler(busy: BusySignal): JudgeScheduler {
    const queue: { key: string; job: JudgeJob }[] = [];
    const seen = new Set<string>();
    let running = false;
    let closed = false;
    /** Jobs waiting in `idle()` for the signal to drop. */
    let waiters: (() => void)[] = [];

    const unsubscribe = busy.onChange((isBusy) => {
        if (isBusy || closed) return;
        const ready = waiters;
        waiters = [];
        for (const wake of ready) wake();
        pump();
    });

    const idle = (): Promise<void> =>
        new Promise((resolve) => {
            if (closed) return;
            if (!busy.isBusy()) resolve();
            else waiters.push(resolve);
        });

    function pump(): void {
        if (running || closed || busy.isBusy()) return;
        const next = queue.shift();
        if (!next) return;
        running = true;
        void (async () => {
            try {
                await next.job(idle);
            } catch (cause: unknown) {
                console.warn("verdict judge: in-play job failed", cause);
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
            unsubscribe();
        },
    };
}
