// The in-play Verdict judge's queue (issue #10242): a judge job starts only
// while the Bot's Brain is idle, in the order queued, one at a time; a job
// waiting for an idle Bot mid-way waits again; leaving drops the queue.

import { describe, expect, it, vi } from "vitest";
import {
    JUDGE_IDLE_GRACE_MS,
    openJudgeScheduler,
    type BusySignal,
    type JudgeJob,
} from "../judge-scheduler";

/** The Bot's busy signal, driven by hand. */
function botSignal(): BusySignal & { set: (busy: boolean) => void } {
    let busy = false;
    const listeners = new Set<(busy: boolean) => void>();
    return {
        isBusy: () => busy,
        onChange: (listener) => {
            listeners.add(listener);
            return () => void listeners.delete(listener);
        },
        set: (next) => {
            busy = next;
            for (const listener of [...listeners]) listener(next);
        },
    };
}

/** Every pending continuation has run. */
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

/** A job that records its start, then holds until `finish` is called. */
function heldJobs(): {
    started: string[];
    job: (name: string) => JudgeJob;
    finish: (name: string) => void;
} {
    const started: string[] = [];
    const finishers = new Map<string, () => void>();
    return {
        started,
        job: (name) => () =>
            new Promise<void>((resolve) => {
                started.push(name);
                finishers.set(name, resolve);
            }),
        finish: (name) => finishers.get(name)!(),
    };
}

describe("issue #10242 — the judge works in the Bot's idle time", () => {
    it("with the Bot searching no job starts; once it is idle the queue runs in order, one at a time", async () => {
        const bot = botSignal();
        const jobs = heldJobs();
        const scheduler = openJudgeScheduler(bot, 0);
        bot.set(true);
        scheduler.enqueue("a", jobs.job("a"));
        scheduler.enqueue("b", jobs.job("b"));
        await flush();
        expect(jobs.started).toEqual([]);

        bot.set(false);
        await flush();
        expect(jobs.started).toEqual(["a"]);
        jobs.finish("a");
        await flush();
        expect(jobs.started).toEqual(["a", "b"]);
    });

    it("a job running when the Bot starts is let finish, and the next waits for the Bot", async () => {
        const bot = botSignal();
        const jobs = heldJobs();
        const scheduler = openJudgeScheduler(bot, 0);
        scheduler.enqueue("a", jobs.job("a"));
        scheduler.enqueue("b", jobs.job("b"));
        await flush();
        expect(jobs.started).toEqual(["a"]);
        bot.set(true);
        jobs.finish("a");
        await flush();
        expect(jobs.started).toEqual(["a"]);
        bot.set(false);
        await flush();
        expect(jobs.started).toEqual(["a", "b"]);
    });

    it("a job's `idle()` waits for the Bot to stop searching before its next step", async () => {
        const bot = botSignal();
        const steps: string[] = [];
        const scheduler = openJudgeScheduler(bot, 0);
        scheduler.enqueue("a", async (idle) => {
            steps.push("identify");
            bot.set(true);
            await idle();
            steps.push("consult");
        });
        await flush();
        expect(steps).toEqual(["identify"]);
        bot.set(false);
        await flush();
        expect(steps).toEqual(["identify", "consult"]);
    });

    it("a Bot pause shorter than the grace starts nothing: the gap between two Bot consults is no idle time", async () => {
        vi.useFakeTimers();
        try {
            const bot = botSignal();
            const jobs = heldJobs();
            bot.set(true);
            const scheduler = openJudgeScheduler(bot);
            scheduler.enqueue("a", jobs.job("a"));
            bot.set(false);
            await vi.advanceTimersByTimeAsync(JUDGE_IDLE_GRACE_MS - 1);
            bot.set(true);
            bot.set(false);
            await vi.advanceTimersByTimeAsync(JUDGE_IDLE_GRACE_MS - 1);
            expect(jobs.started).toEqual([]);
            await vi.advanceTimersByTimeAsync(1);
            expect(jobs.started).toEqual(["a"]);
        } finally {
            vi.useRealTimers();
        }
    });

    it("a key is run once, however often it is queued", async () => {
        const bot = botSignal();
        const run = vi.fn(async () => {});
        const scheduler = openJudgeScheduler(bot, 0);
        scheduler.enqueue("a", run);
        scheduler.enqueue("a", run);
        await flush();
        scheduler.enqueue("a", run);
        await flush();
        expect(run).toHaveBeenCalledTimes(1);
    });

    it("closing drops the queue: nothing queued, nor queued afterwards, starts once the Bot is idle", async () => {
        const bot = botSignal();
        const started: string[] = [];
        const scheduler = openJudgeScheduler(bot, 0);
        bot.set(true);
        for (const key of ["a", "b"]) {
            scheduler.enqueue(key, async () => void started.push(key));
        }
        scheduler.close();
        bot.set(false);
        scheduler.enqueue("c", async () => void started.push("c"));
        await flush();
        expect(started).toEqual([]);
    });

    it("a job that throws costs itself alone", async () => {
        const bot = botSignal();
        vi.spyOn(console, "warn").mockImplementation(() => {});
        const after = vi.fn(async () => {});
        const scheduler = openJudgeScheduler(bot, 0);
        scheduler.enqueue("a", async () => {
            throw new Error("boom");
        });
        scheduler.enqueue("b", after);
        await flush();
        expect(after).toHaveBeenCalledTimes(1);
    });
});
