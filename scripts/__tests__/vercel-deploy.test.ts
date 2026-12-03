// The release waits for production (issue #11476): the `Vercel` commit status
// on the promoted sha decides when a release is complete, and a retry
// repeats only the deploy.
import { describe, expect, it } from "vitest";
import {
    deployState,
    settleDeploy,
    type CommitStatus,
} from "../lib/vercel-deploy";

const URL = "https://vercel.com/team/tolaria/abc";

function status(state: string, at: string, context = "Vercel"): CommitStatus {
    return { context, state, created_at: at, target_url: URL };
}

describe("deployState", () => {
    it("waits while no Vercel status exists", () => {
        expect(
            deployState([status("success", "2026-12-01T14:00:00Z", "health")])
        ).toEqual({ kind: "waiting", url: null });
    });

    it("waits on a pending build", () => {
        expect(
            deployState([status("pending", "2026-12-01T14:06:21Z")])
        ).toEqual({ kind: "waiting", url: URL });
    });

    it("is deployed when the NEWEST Vercel status is success, whatever the order", () => {
        const rows = [
            status("pending", "2026-11-30T08:23:33Z"),
            status("success", "2026-11-30T08:38:18Z"),
        ];
        expect(deployState(rows).kind).toBe("deployed");
    });

    it("reads a newest failure or error as failed", () => {
        expect(
            deployState([
                status("pending", "2026-12-01T14:06:00Z"),
                status("failure", "2026-12-01T14:20:00Z"),
            ])
        ).toEqual({ kind: "failed", state: "failure", url: URL });
        expect(
            deployState([status("error", "2026-12-01T14:20:00Z")]).kind
        ).toBe("failed");
    });

    it("ignores statuses older than a redeploy it triggered", () => {
        const rows = [status("failure", "2026-12-01T14:20:00Z")];
        expect(deployState(rows, Date.parse("2026-12-01T14:30:00Z")).kind).toBe(
            "waiting"
        );
    });
});

/** A scripted clock and status feed: each read returns the next frame. */
function harness(frames: CommitStatus[][], redeploy: string | null = null) {
    let t = Date.parse("2026-12-01T14:30:00Z");
    let i = 0;
    const calls = { redeploy: 0, reads: 0 };
    return {
        calls,
        io: {
            read: () => {
                calls.reads++;
                return frames[Math.min(i++, frames.length - 1)];
            },
            redeploy: async () => {
                calls.redeploy++;
                return redeploy;
            },
            sleep: async (ms: number) => {
                t += ms;
            },
            now: () => t,
            log: () => undefined,
        },
    };
}

const OPTS = { timeoutMs: 60_000, pollMs: 20_000 };

describe("settleDeploy", () => {
    it("waits through pending and completes on success", async () => {
        const h = harness([
            [status("pending", "2026-12-01T14:06:21Z")],
            [status("pending", "2026-12-01T14:06:21Z")],
            [status("success", "2026-12-01T14:21:00Z")],
        ]);
        expect(await settleDeploy("cde2d711", h.io, OPTS)).toEqual({
            ok: true,
            url: URL,
        });
        expect(h.calls.redeploy).toBe(0);
    });

    it("is red when the build fails while it waits", async () => {
        const h = harness([
            [status("pending", "2026-12-01T14:06:21Z")],
            [status("failure", "2026-12-01T14:21:00Z")],
        ]);
        const out = await settleDeploy("cde2d711", h.io, OPTS);
        expect(out.ok).toBe(false);
        expect(!out.ok && out.reason).toContain("ended failure");
    });

    it("is red on timeout, naming the deploy", async () => {
        const h = harness([[status("pending", "2026-12-01T14:06:21Z")]]);
        const out = await settleDeploy("cde2d711", h.io, OPTS);
        expect(out.ok).toBe(false);
        expect(!out.ok && out.reason).toContain("not finished");
        expect(!out.ok && out.reason).toContain(URL);
    });

    it("on a retry after a failed build, redeploys once and reads only the new build", async () => {
        const old = status("failure", "2026-12-01T14:20:00Z");
        const h = harness([
            [old],
            [old],
            [old, status("pending", "2026-12-01T14:31:00Z")],
            [old, status("success", "2026-12-01T14:45:00Z")],
        ]);
        expect((await settleDeploy("cde2d711", h.io, OPTS)).ok).toBe(true);
        expect(h.calls.redeploy).toBe(1);
    });

    it("is red when the failed build cannot be redeployed", async () => {
        const h = harness(
            [[status("failure", "2026-12-01T14:20:00Z")]],
            "VERCEL_DEPLOY_HOOK_URL is not set"
        );
        const out = await settleDeploy("cde2d711", h.io, OPTS);
        expect(out.ok).toBe(false);
        expect(!out.ok && out.reason).toContain("VERCEL_DEPLOY_HOOK_URL");
    });

    it("an already-deployed sha completes at once, no wait", async () => {
        const h = harness([[status("success", "2026-12-01T14:21:00Z")]]);
        expect((await settleDeploy("cde2d711", h.io, OPTS)).ok).toBe(true);
        expect(h.calls.reads).toBe(1);
    });
});
