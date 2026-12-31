// The three pages that drive a Worker report what it handled (issue #15354): an
// error report arrives on the same channel as the answers, before or between
// them, and must be neither read as one nor lost.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as Sentry from "@sentry/react";
import type { PublicGameState } from "@convex/gameProjections";

vi.mock("@sentry/react", async (original) => ({
    ...(await original<typeof Sentry>()),
    captureException: vi.fn(),
}));
import { enableHandledErrorReports } from "~/lib/diagnostics/handled-errors";
import { WORKER_ERROR } from "~/lib/diagnostics/worker-errors";
import {
    clearFaceBitmaps,
    resampleFace,
    type ResampleWorker,
} from "~/lib/faceBitmaps";
import {
    BRAIN_CONSULT_TIMEOUT_MS,
    consultBrain,
    disposeBrain,
} from "../brain-client";
import { openJudgeBrain } from "../judge-brain";

const STATE = {} as unknown as PublicGameState;
const report = { kind: WORKER_ERROR, cause: new Error("shard"), source: "w" };

/** A Worker that posts an error report, then answers — or never does, or
 *  throws, as `mode` says. */
let mode: "answers" | "failed" | "silent" | "throws";
const prevented = vi.fn();
class ReportingWorker {
    onmessage: ((e: { data: unknown }) => void) | null = null;
    onerror: ((e: unknown) => void) | null = null;
    postMessage({ id }: { id: number }) {
        this.onmessage?.({ data: report });
        if (mode === "answers") {
            const data = { id, move: null, trace: null, blob: null };
            queueMicrotask(() => this.onmessage?.({ data }));
        }
        if (mode === "failed") {
            const error = { name: "Error", message: "shard", reported: true };
            const data = { id, move: null, trace: null, error };
            queueMicrotask(() => this.onmessage?.({ data }));
        }
        if (mode === "throws") {
            const e = { message: "boom", preventDefault: prevented };
            queueMicrotask(() => this.onerror?.(e));
        }
    }
    terminate() {}
}

const channels = {
    brain: () => consultBrain(STATE, "bot"),
    judge: () => {
        const judge = openJudgeBrain(1);
        return judge
            .consult({ state: STATE, botId: "bot", iterations: 1, seed: 1 })
            .finally(() => judge.close());
    },
    faces: () =>
        resampleFace(
            "https://cards.example/a.png",
            1,
            1,
            () => new ReportingWorker() as unknown as ResampleWorker
        ),
};
const NAMES = Object.keys(channels) as (keyof typeof channels)[];

/** The `source` of every report sent. */
const sources = () =>
    vi
        .mocked(Sentry.captureException)
        .mock.calls.map(
            ([, context]) =>
                (context as { tags: { source: string } }).tags.source
        );

describe("a Worker's page reports its errors (issue #15354)", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.spyOn(console, "warn").mockImplementation(() => {});
        vi.stubGlobal("Worker", ReportingWorker);
        // A fresh object: one error is sent once.
        report.cause = new Error("shard");
        enableHandledErrorReports();
    });
    afterEach(() => {
        enableHandledErrorReports(false);
        disposeBrain();
        clearFaceBitmaps();
        vi.mocked(Sentry.captureException).mockReset();
        prevented.mockReset();
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
        vi.useRealTimers();
    });

    it.each(NAMES)(
        "%s: a report is sent, and the answer read",
        async (name) => {
            mode = "answers";
            const answer = channels[name]();
            await vi.advanceTimersByTimeAsync(0);
            const settled = await answer;
            if (name === "faces") expect(settled).toBeNull();
            else expect(settled).toMatchObject({ outcome: "no-move" });
            expect(sources()).toEqual(["w"]);
        }
    );

    it.each([
        ["brain", "brain-timeout"],
        ["judge", "judge-timeout"],
        ["faces", "face-timeout"],
    ] as const)(
        "%s: a Worker that never answers is sent",
        async (name, source) => {
            mode = "silent";
            const answer = channels[name]();
            await vi.advanceTimersByTimeAsync(BRAIN_CONSULT_TIMEOUT_MS * 2);
            await answer;
            expect(sources()).toEqual(["w", source]);
        }
    );

    it.each(["brain", "judge"] as const)(
        "%s: a failure the Worker reported is not sent again with its answer",
        async (name) => {
            mode = "failed";
            const answer = channels[name]();
            await vi.advanceTimersByTimeAsync(0);
            expect(await answer).toMatchObject({ outcome: "search-error" });
            expect(sources()).toEqual(["w"]);
        }
    );

    it("a consult cut by the device's sleep is no timeout to report", async () => {
        mode = "silent";
        const answer = channels.brain();
        vi.setSystemTime(Date.now() + 60 * 60_000);
        await vi.advanceTimersByTimeAsync(BRAIN_CONSULT_TIMEOUT_MS);
        expect(await answer).toMatchObject({ outcome: "timeout" });
        expect(sources()).toEqual(["w"]);
    });

    it.each([
        ["brain", "brain-worker"],
        ["judge", "judge-worker"],
        ["faces", "face-worker"],
    ] as const)("%s: a Worker's throw is sent once", async (name, source) => {
        mode = "throws";
        const answer = channels[name]();
        await vi.advanceTimersByTimeAsync(0);
        await answer;
        expect(sources()).toEqual(["w", source]);
        // Left alone, the browser raises it on the page as well.
        expect(prevented).toHaveBeenCalledTimes(1);
    });
});
