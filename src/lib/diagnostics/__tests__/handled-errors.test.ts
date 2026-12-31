import { afterEach, describe, expect, it, vi } from "vitest";
import * as Sentry from "@sentry/react";

vi.mock("@sentry/react", () => ({ captureException: vi.fn() }));
import {
    enableHandledErrorReports,
    reportHandledError,
    wasReported,
} from "../handled-errors";

describe("reportHandledError (issue #15354)", () => {
    afterEach(() => {
        enableHandledErrorReports(false);
        vi.mocked(Sentry.captureException).mockReset();
    });

    it("sends nothing until a production build enables it", () => {
        const spy = vi.mocked(Sentry.captureException);
        reportHandledError(new Error("boom"), "brain-worker");
        expect(spy).not.toHaveBeenCalled();
    });

    it("sends one event, grouped by source, and marks the error", () => {
        const spy = vi.mocked(Sentry.captureException).mockReturnValue("id");
        enableHandledErrorReports();
        const error = new Error("boom");
        reportHandledError(error, "brain-worker");
        expect(spy).toHaveBeenCalledTimes(1);
        expect(spy.mock.calls[0]![1]).toMatchObject({
            fingerprint: ["handled-error", "brain-worker", "Error"],
            tags: { feature: "handled-error", source: "brain-worker" },
        });
        expect(wasReported(error)).toBe(true);
    });

    it("sends an error already reported only once", () => {
        const spy = vi.mocked(Sentry.captureException);
        enableHandledErrorReports();
        const error = new Error("boom");
        reportHandledError(error, "a");
        reportHandledError(error, "b");
        expect(spy).toHaveBeenCalledTimes(1);
    });

    it("turns a thrown string into an Error", () => {
        const spy = vi.mocked(Sentry.captureException).mockReturnValue("id");
        enableHandledErrorReports();
        reportHandledError("plain text", "x");
        expect(spy.mock.calls[0]![0]).toBeInstanceOf(Error);
    });

    it("never throws at its caller", () => {
        vi.mocked(Sentry.captureException).mockImplementation(() => {
            throw new Error("sdk down");
        });
        enableHandledErrorReports();
        expect(() => reportHandledError(new Error("a"), "x")).not.toThrow();
    });
});
