import { describe, expect, it } from "vitest";
import {
    gateRedRefusal,
    gateWait,
    latestGateRun,
    manualMergeVerdict,
    type CheckRunView,
    type ManualMergeInput,
} from "../lib/merge-manual";

// Issue #6238: PR #6218 (a `merge:manual` PR) was rebased onto a new guard
// and merged by hand 80 s later, its lane still running; the lane
// went red on that guard and the base tip went RED. The manual merge is
// admitted only on a green lane over the up-to-date head.

const HEAD = "5758b50b79706e45df368a5eed4f7954b8d64f80";
const lane = (over: Partial<CheckRunView> = {}): CheckRunView => ({
    id: 1,
    name: "gate",
    headSha: HEAD,
    status: "completed",
    conclusion: "success",
    ...over,
});
const input = (over: Partial<ManualMergeInput> = {}): ManualMergeInput => ({
    state: "OPEN",
    labels: ["ready-to-land", "merge:manual"],
    headSha: HEAD,
    behindBy: 0,
    checkRuns: [lane()],
    ...over,
});

describe("merge-manual — manualMergeVerdict", () => {
    it("admits a labelled, up-to-date PR whose lane is green on its head", () => {
        expect(manualMergeVerdict(input())).toEqual({ kind: "merge" });
    });

    it("refuses while the lane is still running (the PR #6218 shape)", () => {
        const v = manualMergeVerdict(
            input({
                checkRuns: [lane({ status: "in_progress", conclusion: null })],
            })
        );
        expect(v).toMatchObject({
            kind: "refuse",
            reason: expect.stringMatching(/still in_progress/),
        });
    });

    it("refuses a red lane", () => {
        const v = manualMergeVerdict(
            input({ checkRuns: [lane({ conclusion: "failure" })] })
        );
        expect(v.kind).toBe("refuse");
    });

    it("refuses with no lane run on the head — a green run on an older head does not count", () => {
        const v = manualMergeVerdict(
            input({ checkRuns: [lane({ headSha: "0".repeat(40) })] })
        );
        expect(v.kind).toBe("refuse");
    });

    it("refuses a head the base has moved past, even with a green lane", () => {
        expect(manualMergeVerdict(input({ behindBy: 1 })).kind).toBe("refuse");
    });

    it("refuses a queue PR (no merge:manual label)", () => {
        expect(
            manualMergeVerdict(input({ labels: ["ready-to-land"] })).kind
        ).toBe("refuse");
    });

    it("refuses a PR that is not open", () => {
        expect(manualMergeVerdict(input({ state: "MERGED" })).kind).toBe(
            "refuse"
        );
    });
});

describe("merge-manual — latestGateRun", () => {
    it("a re-run supersedes the earlier run on the same head", () => {
        const runs = [
            lane({ id: 7, conclusion: "failure" }),
            lane({ id: 9, conclusion: "success" }),
            lane({ id: 8, conclusion: "failure" }),
            lane({ id: 99, name: "scenario" }),
        ];
        expect(latestGateRun(runs, HEAD)?.id).toBe(9);
        expect(manualMergeVerdict(input({ checkRuns: runs })).kind).toBe(
            "merge"
        );
        const redRerun = [
            lane({ id: 7 }),
            lane({ id: 8, conclusion: "failure" }),
        ];
        expect(manualMergeVerdict(input({ checkRuns: redRerun })).kind).toBe(
            "refuse"
        );
    });
});

// Issue #8181: PR #8151 and PR #8157 were labelled `ready-to-land` with the
// lane already red on the handed-off head; Mergify bounced both.
describe("gateRedRefusal", () => {
    it("refuses a head whose gate concluded failure, naming the run", () => {
        const r = gateRedRefusal(
            [lane({ id: 77, conclusion: "failure" })],
            HEAD
        );
        expect(r).toContain("77");
        expect(r).toContain("concluded failure");
    });
    it("does not refuse a lane still running, green, or absent on the head", () => {
        expect(
            gateRedRefusal(
                [lane({ status: "in_progress", conclusion: null })],
                HEAD
            )
        ).toBeNull();
        expect(gateRedRefusal([lane()], HEAD)).toBeNull();
        expect(gateRedRefusal([], HEAD)).toBeNull();
    });
    it("does not refuse a head moved past the red run (restoreDerivedState)", () => {
        const red = lane({ conclusion: "failure" });
        expect(gateRedRefusal([red], "f".repeat(40))).toBeNull();
    });
    it("a re-run that went green supersedes the red one", () => {
        expect(
            gateRedRefusal(
                [
                    lane({ id: 1, conclusion: "failure" }),
                    lane({ id: 2, conclusion: "success" }),
                ],
                HEAD
            )
        ).toBeNull();
    });
});

// ADR 0191 §5, issue #12433 — a session waits for the gate on its PR head.
describe("gateWait — the Batch Gate's verdict on a PR head", () => {
    it("is green or red only on a completed gate run of that head", () => {
        expect(gateWait([lane({ id: 4 })], HEAD)).toEqual({
            kind: "green",
            run: 4,
        });
        expect(
            gateWait([lane({ id: 5, conclusion: "failure" })], HEAD)
        ).toEqual({ kind: "red", run: 5, conclusion: "failure" });
        expect(
            gateWait([lane({ id: 6, conclusion: "timed_out" })], HEAD).kind
        ).toBe("red");
    });

    it("keeps waiting on no run, a run still going, another head's run and a superseded (cancelled) run", () => {
        expect(gateWait([], HEAD).kind).toBe("running");
        expect(
            gateWait([lane({ status: "in_progress", conclusion: null })], HEAD)
                .kind
        ).toBe("running");
        expect(gateWait([lane()], "f".repeat(40)).kind).toBe("running");
        expect(gateWait([lane({ conclusion: "skipped" })], HEAD).kind).toBe(
            "running"
        );
        expect(gateWait([lane({ conclusion: "cancelled" })], HEAD).kind).toBe(
            "running"
        );
    });

    it("reads the latest run: a green re-run supersedes a red one, and another job's red is not the gate's", () => {
        expect(
            gateWait(
                [
                    lane({ id: 1, conclusion: "failure" }),
                    lane({ id: 2 }),
                    lane({ id: 3, name: "tests", conclusion: "failure" }),
                ],
                HEAD
            )
        ).toEqual({ kind: "green", run: 2 });
    });
});
