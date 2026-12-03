/**
 * `worktree:init` retries a failed `bun install` once (issue #11703): a
 * registry fault on a fresh hosted VM must not red a job whose code never
 * ran, and a real install fault must still red it.
 */
import { describe, expect, it } from "vitest";
import { INSTALL_ATTEMPTS, runWithRetry } from "../lib/install-retry";

/** An install that fails its first `failures` runs, then passes. */
function flaky(failures: number) {
    let calls = 0;
    return {
        attempt: () => ++calls > failures,
        calls: () => calls,
    };
}

describe("runWithRetry (bun install in worktree:init)", () => {
    it("a transient fault clears on the second run", () => {
        const install = flaky(1);
        const retries: number[] = [];
        expect(
            runWithRetry(install.attempt, INSTALL_ATTEMPTS, (n) =>
                retries.push(n)
            )
        ).toBe(true);
        expect(install.calls()).toBe(2);
        expect(retries).toEqual([2]);
    });

    it("a fault on every run stays red after INSTALL_ATTEMPTS runs", () => {
        const install = flaky(Infinity);
        expect(runWithRetry(install.attempt)).toBe(false);
        expect(install.calls()).toBe(INSTALL_ATTEMPTS);
    });

    it("a first-run success installs once", () => {
        const install = flaky(0);
        expect(runWithRetry(install.attempt)).toBe(true);
        expect(install.calls()).toBe(1);
    });
});
