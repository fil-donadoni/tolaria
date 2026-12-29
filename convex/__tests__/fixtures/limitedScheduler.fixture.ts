// A `ctx.scheduler` that records what a Limited mutation scheduled and runs it
// on request, so a test can look at the table BETWEEN two transactions — what
// a player sees while the Bot decks are still being built — and can lose a job
// on purpose, as a Convex timeout does.
import { getFunctionName, type FunctionReference } from "convex/server";
import type { MutationCtx } from "../../_generated/server";
import {
    buildAutoBuiltDecks,
    recheckAutoBuiltDecks,
    runAutoDrivenPicks,
} from "../../limitedEvents";

export interface ScheduledJob {
    /** `module:function`, as Convex names it. */
    name: string;
    delayMs: number;
    args: Record<string, unknown>;
}

type Registered = {
    _handler: (ctx: MutationCtx, args: never) => Promise<unknown>;
};

export const BUILD_JOB = "limitedEvents:buildAutoBuiltDecks";
export const RECHECK_JOB = "limitedEvents:recheckAutoBuiltDecks";
export const PICKS_JOB = "limitedEvents:runAutoDrivenPicks";

const HANDLERS: Record<string, unknown> = {
    [BUILD_JOB]: buildAutoBuiltDecks,
    [RECHECK_JOB]: recheckAutoBuiltDecks,
    [PICKS_JOB]: runAutoDrivenPicks,
};

export interface LimitedScheduler {
    scheduler: MutationCtx["scheduler"];
    /** Every job not run yet, in the order it was scheduled. */
    jobs: ScheduledJob[];
    /** Runs the oldest queued job of that name; `false` when there is none. */
    runNext: (ctx: MutationCtx, name: string) => Promise<boolean>;
    /** Runs build jobs until none is queued; `afterEach` sees every step. */
    drainBuilds: (ctx: MutationCtx, afterEach?: () => void) => Promise<number>;
    /** Same, for the scheduled picks of auto-driven Seats. */
    drainPicks: (ctx: MutationCtx, afterEach?: () => void) => Promise<number>;
}

export function makeLimitedScheduler(): LimitedScheduler {
    const jobs: ScheduledJob[] = [];
    const record = (
        delayMs: number,
        ref: FunctionReference<"mutation", "internal">,
        args: Record<string, unknown> = {}
    ) => {
        jobs.push({
            name: getFunctionName(ref),
            delayMs,
            args: structuredClone(args),
        });
        return Promise.resolve(`job-${jobs.length}`);
    };
    const runNext = async (ctx: MutationCtx, name: string) => {
        const i = jobs.findIndex((job) => job.name === name);
        if (i === -1) return false;
        const [job] = jobs.splice(i, 1);
        await (HANDLERS[name] as Registered)._handler(ctx, job.args as never);
        return true;
    };
    const drain =
        (name: string) =>
        async (ctx: MutationCtx, afterEach = () => {}) => {
            let ran = 0;
            while (await runNext(ctx, name)) {
                ran++;
                afterEach();
                if (ran > 100) throw new Error(`${name} never ends`);
            }
            return ran;
        };
    return {
        scheduler: {
            runAfter: record,
            runAt: (at: number, ...rest: [never, never]) =>
                record(at - Date.now(), ...rest),
            cancel: async () => {},
        } as unknown as MutationCtx["scheduler"],
        jobs,
        runNext,
        drainBuilds: drain(BUILD_JOB),
        drainPicks: drain(PICKS_JOB),
    };
}
