import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as Sentry from "@sentry/react";

vi.mock("@sentry/react", () => ({ captureException: vi.fn() }));
import {
    enableHandledErrorReports,
    receiveWorkerError,
} from "../handled-errors";
import {
    reportFromWorker,
    reportWorkerRejections,
    type WorkerScope,
} from "../worker-errors";

/** A Worker scope whose messages cross a real structured clone. */
function worker() {
    const messages: unknown[] = [];
    let reject: (event: { reason: unknown }) => void = () => {};
    const scope: WorkerScope = {
        postMessage: (message) => messages.push(structuredClone(message)),
        addEventListener: (_type, listener) => (reject = listener),
    };
    return { scope, messages, reject: (reason: unknown) => reject({ reason }) };
}

describe("a Worker's handled errors reach Sentry (issue #15354)", () => {
    const captured = vi.mocked(Sentry.captureException);
    beforeEach(() => enableHandledErrorReports());
    afterEach(() => {
        enableHandledErrorReports(false);
        captured.mockReset();
    });

    it("the page reports the error, with its message, stack and source", () => {
        const { scope, messages } = worker();
        const cause = new Error("no such shard");
        reportFromWorker(cause, "brain-prime", scope);
        expect(messages.map(receiveWorkerError)).toEqual([true]);
        expect(captured).toHaveBeenCalledTimes(1);
        const [error, context] = captured.mock.calls[0]!;
        expect(error).toMatchObject({
            message: "no such shard",
            stack: cause.stack,
        });
        expect(context).toMatchObject({ tags: { source: "brain-prime" } });
    });

    it("what cannot be cloned still arrives as text", () => {
        const { scope, messages } = worker();
        reportFromWorker(() => "odd cause", "x", scope);
        expect(messages.map(receiveWorkerError)).toEqual([true]);
        expect(captured.mock.calls[0]![0]).toMatchObject({
            message: expect.stringContaining("odd cause"),
        });
    });

    it("two requests that fail on one cause send it once", () => {
        const { scope, messages } = worker();
        const cause = new Error("no such shard");
        reportFromWorker(cause, "brain-prime", scope);
        reportFromWorker(cause, "brain-residency", scope);
        expect(messages).toHaveLength(1);
    });

    it("an unhandled rejection is reported", () => {
        const { scope, messages, reject } = worker();
        reportWorkerRejections(scope);
        reject(new Error("lost"));
        expect(messages.map(receiveWorkerError)).toEqual([true]);
    });

    it("a broken channel costs the Worker nothing", () => {
        const { scope } = worker();
        scope.postMessage = () => {
            throw new Error("closed");
        };
        expect(() =>
            reportFromWorker(new Error("a"), "x", scope)
        ).not.toThrow();
    });

    it.each([[null], ["text"], [{ id: 1, move: null }]])(
        "%j is an answer, the page's to read",
        (message) => {
            expect(receiveWorkerError(message)).toBe(false);
            expect(captured).not.toHaveBeenCalled();
        }
    );
});
