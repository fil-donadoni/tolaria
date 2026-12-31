// What a failed text search reports (issue #15354): Scryfall answers 404 to a
// text no card matches, which is a person typing, not a failure.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import * as Sentry from "@sentry/react";

vi.mock("@sentry/react", () => ({ captureException: vi.fn() }));
import { enableHandledErrorReports } from "~/lib/diagnostics/handled-errors";
import { useScryfallTextSearch } from "../scryfallApi";

describe("useScryfallTextSearch reports", () => {
    beforeEach(() => enableHandledErrorReports());
    afterEach(() => {
        enableHandledErrorReports(false);
        vi.restoreAllMocks();
        vi.mocked(Sentry.captureException).mockReset();
    });

    it.each([
        [404, 0],
        [400, 0],
        [503, 1],
    ])("a %i sends %i events", async (status, events) => {
        vi.spyOn(globalThis, "fetch").mockResolvedValue(
            new Response("", { status })
        );
        const { result } = renderHook(() =>
            useScryfallTextSearch("lightnig bo", 0, true)
        );
        await waitFor(() => expect(result.current.error).toMatch(`${status}`));
        expect(Sentry.captureException).toHaveBeenCalledTimes(events);
    });
});
