import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import {
    ACK_MARKER,
    agedRepairLines,
    agedRepairNotice,
    budgetReading,
    failureStreak,
    idleDispatchLine,
    idleDispatchNotice,
    HOST_STREAK_MAX_READS,
    hostStreaks,
    quarantineLine,
    quarantineToNotify,
    UNKNOWN_HOST,
    holdFor,
    holdReleases,
    isLostRun,
    PASS_RECORD_UPLOAD_STEP,
    PASS_STEP,
    hostOfRunnerName,
    livePassIssues,
    repairAttempted,
    mayClaim,
    parseAfkDispatchConfig,
    parsePassRecord,
    parseTrustedAuthors,
    passRunIssue,
    passSlots,
    planDispatch,
    deviceRoute,
    devicePreflight,
    machineHost,
    devicePlacement,
    parseDeviceHosts,
    hostAdmission,
    parseHostBudget,
    DEFAULT_HOST_BUDGET,
    type HostLoadInput,
    type HostLoadReading,
    queueAdmission,
    redPile,
    redPileLine,
    redAdmission,
    dispatchAdmission,
    queueDepth,
    usageLimitResetAt,
    breakResumes,
    emptyResumeCounts,
    zombieComment,
    zombieHandBackArgs,
    zombieLine,
    zombieTrips,
    DEFAULT_ZOMBIE_RESUMES,
    type FailureStreak,
    type Hold,
    type HoldInput,
    type OpenPr,
    type PassRecord,
    type RunnerRow,
    type WorkflowRun,
} from "../lib/afk-dispatch";
import { claimFate, pick, type PickResult } from "../lib/picker";
import type { HostLoadReport } from "../lib/host-load";
import { classifyClaims } from "../lib/claim-verdict";
import {
    ownerWaitLine,
    planBatch,
    planHoldLines,
    priorityHoldLine,
    repairItems,
    type IssueDetail,
    type PlanConfig,
    type QueueIssue,
    type QueuePort,
} from "../lib/queue-plan";

// The AFK dispatcher's decisions (issue #5649). Every hold, the claim-facts
// rules and the slot arithmetic are pinned here on hand-built facts; the
// one-run-at-a-time guarantee is the workflow's concurrency group, pinned by
// the structure guard (scripts/__tests__/workflow-structure.test.ts) — and
// by the double-claim block below, which drives two dispatcher runs in
// sequence through the real picker.

const NOW = Date.parse("2026-10-16T12:00:00Z");
const iso = (minutesAgo: number) =>
    new Date(NOW - minutesAgo * 60_000).toISOString();

function run(
    id: number,
    title: string,
    over: Partial<WorkflowRun> = {}
): WorkflowRun {
    return {
        id,
        title,
        status: "completed",
        conclusion: "success",
        createdAt: iso(100 - id),
        updatedAt: iso(90 - id),
        ...over,
    };
}

const passRun = (id: number, issue: number, over: Partial<WorkflowRun> = {}) =>
    run(id, `afk-pass #${issue}`, over);

function record(over: Partial<PassRecord> = {}): PassRecord {
    return {
        version: 1,
        issue: 1,
        pr: null,
        outcome: "handed-off",
        host: "huawei",
        startedAt: iso(60),
        endedAt: iso(30),
        durationS: 1800,
        models: {
            "claude-sonnet-5-5": {
                input: 1000,
                output: 0,
                cacheCreation: 0,
                cacheRead: 0,
            },
        },
        costUsd: 1,
        usageLimitResetAt: null,
        ...over,
    };
}

/** The dispatcher's claim verdicts — `classifyClaims`, the one authority
 *  (issue #6223) — over runs, pushed branches and PRs, with no journal owner
 *  and no local branch (this machine's evidence is pinned in
 *  `claim-verdict.test.ts`). Every claim was taken well before the runs listed
 *  (a run after the claim is the pipeline's evidence), unless `at` says
 *  otherwise. */
function facts(
    claimed: number[],
    runs: WorkflowRun[],
    branches: string[],
    prs: OpenPr[],
    at: Record<number, string | null> = {}
) {
    const prMap = new Map(prs.map((p) => [p.headRefName, p.number]));
    const landQueue = new Map(
        prs.flatMap((p) =>
            p.labels.includes("land-failed")
                ? [[p.headRefName, "failed" as const]]
                : p.labels.includes("ready-to-land")
                  ? [[p.headRefName, "ready" as const]]
                  : []
        )
    );
    return classifyClaims(
        claimed.map((n) => ({
            number: n,
            title: "x",
            updatedAt: iso(0),
            claimedAt: n in at ? at[n] : iso(500),
        })),
        {
            prBranches: new Set(prMap.keys()),
            prs: prMap,
            landQueue,
            branches: { local: [], remote: branches },
            baseRef: "origin/staging",
            now: NOW,
            passRuns: runs,
        }
    ).map((c) => ({ issue: c.issue, state: c.verdict.state, pr: c.pr }));
}

/** One host's streak as the dispatcher's per-host reading (issue #10632):
 *  the only online host, so its quarantine is the whole loop's hold. */
const onHw = (s: FailureStreak): Partial<HoldInput> => ({ streaks: { hw: s } });

function holdInput(over: Partial<HoldInput> = {}): HoldInput {
    return {
        dispatcherActive: true,
        passWorkflowActive: true,
        missingRecords: 0,
        streaks: {},
        onlineHosts: ["hw"],
        usageLimitResetAt: null,
        budget: { budget: 10_000, maxPct: 80, hours: 5 },
        reading: { weighted: 1000, pct: 10, remote: 0 },
        ...over,
    };
}

describe("afk-dispatch holds (issue #5649)", () => {
    it("dispatches when nothing holds", () => {
        expect(holdFor(holdInput())).toBeNull();
    });

    it("a spent budget holds dispatch", () => {
        const h = holdFor(
            holdInput({ reading: { weighted: 8000, pct: 80, remote: 0 } })
        );
        expect(h?.kind).toBe("budget");
        expect(
            holdFor(
                holdInput({
                    reading: { weighted: 7999, pct: 79.99, remote: 0 },
                })
            )
        ).toBeNull();
    });

    it("an unset budget holds (never unbudgeted, ADR 0109)", () => {
        const h = holdFor(
            holdInput({ budget: { budget: 0, maxPct: 80, hours: 5 } })
        );
        expect(h?.kind).toBe("no-budget");
    });

    it("the budget counts the other machine's passes, never this machine's twice", () => {
        const local = {
            "claude-sonnet-5-5": {
                input: 1000,
                output: 0,
                cacheCreation: 0,
                cacheRead: 0,
            },
        };
        const since = NOW - 5 * 3_600_000;
        const here = record({ host: "macbook" });
        const there = record({ host: "huawei" });
        const old = record({ host: "huawei", endedAt: iso(6 * 60) });
        const r = budgetReading(
            local,
            [here, there, old],
            "macbook",
            since,
            10_000
        );
        // Sonnet input weighs 1: 1000 local + 1000 from huawei's in-window pass.
        expect(r.remote).toBe(1000);
        expect(r.weighted).toBe(2000);
        expect(r.pct).toBe(20);
    });

    it("a usage-limit reset time in the future holds until it passes", () => {
        const until = iso(-45);
        const at = usageLimitResetAt(
            [
                record({ usageLimitResetAt: iso(10) }),
                record({ usageLimitResetAt: until }),
            ],
            NOW
        );
        expect(at).toBe(until);
        const h = holdFor(holdInput({ usageLimitResetAt: at }));
        expect(h).toMatchObject({ kind: "usage-limit", until });
        expect(
            usageLimitResetAt([record({ usageLimitResetAt: iso(1) })], NOW)
        ).toBeNull();
    });

    it("the kill switch holds a run queued before it", () => {
        expect(holdFor(holdInput({ dispatcherActive: false }))?.kind).toBe(
            "disabled"
        );
    });

    it("unknown facts hold: a missing pass record, a zero window", () => {
        expect(holdFor(holdInput({ missingRecords: 1 }))?.kind).toBe(
            "records-unknown"
        );
        expect(
            holdFor(
                holdInput({ budget: { budget: 10_000, maxPct: 80, hours: 0 } })
            )?.kind
        ).toBe("no-budget");
    });

    it("a missing pass workflow holds before anything else", () => {
        const h = holdFor(
            holdInput({
                passWorkflowActive: false,
                missingRecords: 1,
            })
        );
        expect(h?.kind).toBe("no-pass-workflow");
    });
});

describe("afk-dispatch failure streak (issue #5649)", () => {
    const failed = (id: number, minutesAgo: number) =>
        passRun(id, id, {
            conclusion: "failure",
            updatedAt: iso(minutesAgo),
            createdAt: iso(minutesAgo + 10),
        });

    it("three consecutive failed passes hold, and the first run notifies", () => {
        const runs = [failed(1, 30), failed(2, 20), failed(3, 10)];
        const s = failureStreak(runs, []);
        expect(s.runs.map((r) => r.id)).toEqual([3, 2, 1]);
        expect(s.notify).toBe(true);
        expect(holdFor(holdInput(onHw(s)))).toMatchObject({
            kind: "failure-streak",
            notify: true,
        });
    });

    it("notifies once: a failed dispatcher run after the streak silences it", () => {
        const runs = [failed(1, 30), failed(2, 20), failed(3, 10)];
        const emailed = run(50, "afk-dispatch", {
            conclusion: "failure",
            createdAt: iso(5),
            updatedAt: iso(4),
        });
        const s = failureStreak(runs, [emailed]);
        expect(s.runs).toHaveLength(3);
        expect(s.notify).toBe(false);
    });

    it("the dispatcher run the third failing pass sent counts as the email, though created before it completed", () => {
        const runs = [failed(1, 30), failed(2, 20), failed(3, 10)];
        // Created while pass 3 still ran (11 min ago), failed after it (8).
        const emailed = run(51, "afk-dispatch", {
            conclusion: "failure",
            createdAt: iso(11),
            updatedAt: iso(8),
        });
        expect(failureStreak(runs, [emailed]).notify).toBe(false);
        // An older failure (before the streak) is not this streak's email.
        const stale = run(52, "afk-dispatch", {
            conclusion: "failure",
            createdAt: iso(40),
            updatedAt: iso(39),
        });
        expect(failureStreak(runs, [stale]).notify).toBe(true);
    });

    it("a success in between breaks the streak; a cancelled run is passed over", () => {
        const ok = passRun(9, 9, { updatedAt: iso(25) });
        expect(
            failureStreak([failed(1, 30), ok, failed(2, 20), failed(3, 10)], [])
                .runs
        ).toHaveLength(2);
        const killed = passRun(8, 8, {
            conclusion: "cancelled",
            updatedAt: iso(15),
        });
        expect(
            failureStreak(
                [failed(1, 30), failed(2, 20), killed, failed(3, 10)],
                []
            ).runs
        ).toHaveLength(3);
    });

    it("the owner's acknowledgement ends the streak", () => {
        const runs = [failed(1, 30), failed(2, 20), failed(3, 10)];
        const ack = run(60, `afk-dispatch (${ACK_MARKER})`, {
            createdAt: iso(5),
        });
        const s = failureStreak(runs, [ack]);
        expect(s.runs).toHaveLength(0);
        expect(holdFor(holdInput(onHw(s)))).toBeNull();
    });

    describe("runs lost with their runner (issue #8315)", () => {
        const lostIds =
            (...ids: number[]) =>
            (r: WorkflowRun) =>
                ids.includes(r.id);

        it("three lost runs in a row hold nothing and leave a pass slot free", () => {
            const runs = [failed(1, 30), failed(2, 20), failed(3, 10)];
            const s = failureStreak(runs, [], lostIds(1, 2, 3));
            expect(s.runs).toHaveLength(0);
            expect(holdFor(holdInput(onHw(s)))).toBeNull();
            const slots = passSlots(
                [runner("mbp-pass-1", "mbp")],
                "mbp-pass-1",
                []
            );
            expect(slots.free).toEqual(["mbp"]);
        });

        it("a lost run older than the budget window is passed over too", () => {
            const old = failed(1, 60 * 5);
            const s = failureStreak(
                [old, failed(2, 20), failed(3, 10)],
                [],
                lostIds(1)
            );
            expect(s.runs.map((r) => r.id)).toEqual([3, 2]);
        });

        it("three real failures still hold, with a lost run between them", () => {
            const runs = [
                failed(1, 40),
                failed(2, 30),
                failed(3, 20),
                failed(4, 10),
            ];
            const s = failureStreak(runs, [], lostIds(3));
            expect(s.runs.map((r) => r.id)).toEqual([4, 2, 1]);
            expect(holdFor(holdInput(onHw(s)))).toMatchObject({
                kind: "failure-streak",
            });
        });

        it("a lost run does not break a streak of real failures", () => {
            const runs = [
                failed(1, 40),
                failed(2, 30),
                failed(3, 20),
                failed(4, 10),
            ];
            const s = failureStreak(runs, [], lostIds(2));
            expect(s.runs).toHaveLength(3);
            expect(holdFor(holdInput(onHw(s)))?.kind).toBe("failure-streak");
        });

        it("a failed run whose jobs cannot be read counts as failed", () => {
            // The caller's reading answers false for an unreadable job list.
            const runs = [failed(1, 30), failed(2, 20), failed(3, 10)];
            const s = failureStreak(runs, [], () => false);
            expect(s.runs).toHaveLength(3);
        });
    });

    it("a running pass does not count", () => {
        const runs = [
            failed(1, 30),
            failed(2, 20),
            passRun(3, 3, { status: "in_progress", conclusion: null }),
        ];
        expect(failureStreak(runs, []).runs).toHaveLength(2);
    });
});

describe("afk-dispatch aged repair picks (issue #5957)", () => {
    const CONFIG = parseAfkDispatchConfig({});
    const HOLD: Hold = {
        kind: "no-pass-workflow",
        message: "afk-pass.yml is absent",
    };
    const hoursAgo = (h: number) => iso(h * 60);
    const repair = (pr: number, failedHoursAgo: number | null) => ({
        pr,
        failedAt: failedHoursAgo === null ? null : hoursAgo(failedHoursAgo),
        createdAt: hoursAgo(30),
    });
    const failedDispatch = (id: number, minutesAgo: number) =>
        run(id, "afk-dispatch", {
            conclusion: "failure",
            createdAt: iso(minutesAgo + 1),
            updatedAt: iso(minutesAgo),
        });

    it("a hold with a land-failed PR past the threshold fails the run, naming the PR, its age and the hold", () => {
        const n = agedRepairNotice(
            HOLD,
            [repair(10, 20), repair(11, 1)],
            [],
            CONFIG,
            NOW
        );
        expect(n.notify).toBe(true);
        expect(n.aged.map((a) => a.pr)).toEqual([10]);
        const [line] = agedRepairLines(n.aged, HOLD);
        expect(line).toContain("PR #10");
        expect(line).toContain("20.0 h");
        expect(line).toContain("no-pass-workflow");
    });

    it("the following runs, with the same condition, exit 0", () => {
        // The first run failed 2 h ago, after PR #10 crossed (16 h ago).
        const n = agedRepairNotice(
            HOLD,
            [repair(10, 20)],
            [failedDispatch(70, 120)],
            CONFIG,
            NOW
        );
        expect(n.aged).toHaveLength(1);
        expect(n.notify).toBe(false);
        // A second pick ageing while the first still waits is the same
        // condition: no second email.
        expect(
            agedRepairNotice(
                HOLD,
                [repair(10, 20), repair(12, 5)],
                [failedDispatch(70, 120)],
                CONFIG,
                NOW
            ).notify
        ).toBe(false);
    });

    it("the condition clears and returns: a pick ageing after the last email notifies again", () => {
        // The email 10 h ago was for an older condition; PR #13 crossed 1 h ago.
        expect(
            agedRepairNotice(
                HOLD,
                [repair(13, 5)],
                [failedDispatch(71, 600)],
                CONFIG,
                NOW
            ).notify
        ).toBe(true);
    });

    it("without an aged repair pick, or without a hold, nothing fails", () => {
        expect(
            agedRepairNotice(HOLD, [repair(11, 1)], [], CONFIG, NOW)
        ).toEqual({ aged: [], notify: false });
        expect(agedRepairNotice(HOLD, [], [], CONFIG, NOW).notify).toBe(false);
        expect(
            agedRepairNotice(null, [repair(10, 20)], [], CONFIG, NOW).notify
        ).toBe(false);
        // The kill switch is the owner's own stop: no email for it.
        expect(
            agedRepairNotice(
                { kind: "disabled", message: "off" },
                [repair(10, 20)],
                [],
                CONFIG,
                NOW
            ).notify
        ).toBe(false);
    });

    it("an unreadable label time counts from the PR's creation", () => {
        const n = agedRepairNotice(HOLD, [repair(14, null)], [], CONFIG, NOW);
        expect(n.aged.map((a) => a.pr)).toEqual([14]);
        expect(n.aged[0].ageHours).toBeCloseTo(30);
    });

    it("the threshold is config, with a default for a missing block", () => {
        expect(
            parseAfkDispatchConfig({ afkDispatch: { repairAgeHours: 9 } })
        ).toMatchObject({ repairAgeHours: 9 });
        expect(parseAfkDispatchConfig({})).toMatchObject({
            repairAgeHours: 4,
        });
        expect(
            agedRepairNotice(
                HOLD,
                [repair(10, 20)],
                [],
                { ...CONFIG, repairAgeHours: 24 },
                NOW
            ).notify
        ).toBe(false);
    });
});

describe("a failure streak quarantines its host, never the loop (issue #10632)", () => {
    // The 2026-11-20 shape: `claude` logged out on one machine, every pass
    // routed there exits 1 in 2 s, the other machine's passes succeed in
    // between. The global streak paused the loop for three days.
    const at = (id: number, minutesAgo: number, conclusion: string) =>
        passRun(id, 100 + id, {
            conclusion,
            updatedAt: iso(minutesAgo),
            createdAt: iso(minutesAgo + 1),
        });
    const runs = [
        at(1, 60, "failure"),
        at(2, 55, "success"),
        at(3, 40, "failure"),
        at(4, 30, "failure"),
        at(6, 10, "failure"),
    ];
    const hostById: Record<number, string> = {
        1: "hw",
        2: "mbp",
        3: "hw",
        4: "hw",
        6: "hw",
    };
    const hostOf = (r: WorkflowRun) => hostById[r.id] ?? null;
    const never = () => false;

    it("the logged-out host is quarantined and the healthy one is not", () => {
        // The global reading would hold: three failures since the last success.
        expect(failureStreak(runs, []).runs).toHaveLength(3);
        const s = hostStreaks(runs, [], never, hostOf, ["hw", "mbp"]);
        // Closed at the limit: run 1, an older failure, is never read.
        expect(s.hw.runs.map((r) => r.id)).toEqual([6, 4, 3]);
        expect(s.mbp).toBeUndefined();
        expect(
            holdFor(holdInput({ streaks: s, onlineHosts: ["hw", "mbp"] }))
        ).toBeNull();
        expect(quarantineLine(s)).toMatch(/^quarantined: 1 pass host\(s\)/);
    });

    it("holds once every online host is quarantined", () => {
        const s = hostStreaks(runs, [], never, hostOf, ["hw", "mbp"]);
        expect(
            holdFor(holdInput({ streaks: s, onlineHosts: ["hw"] }))
        ).toMatchObject({ kind: "failure-streak", notify: true });
        const both = hostStreaks(
            [
                ...runs.slice(0, 4),
                at(7, 25, "failure"),
                at(8, 15, "failure"),
                at(9, 5, "failure"),
            ],
            [],
            never,
            (r) => hostById[r.id] ?? "mbp",
            ["hw", "mbp"]
        );
        expect(
            holdFor(holdInput({ streaks: both, onlineHosts: ["hw", "mbp"] }))
                ?.kind
        ).toBe("failure-streak");
    });

    it("failures on runners that cannot be read hold everything (fail closed)", () => {
        const s = hostStreaks(runs, [], never, () => null, ["hw", "mbp"]);
        expect(Object.keys(s)).toEqual([UNKNOWN_HOST]);
        expect(
            holdFor(holdInput({ streaks: s, onlineHosts: ["hw", "mbp"] }))?.kind
        ).toBe("failure-streak");
    });

    it("the quarantine mails once: a failed dispatcher run after it silences it", () => {
        const s = hostStreaks(runs, [], never, hostOf, ["hw", "mbp"]);
        expect(quarantineToNotify(s)).toEqual(["hw"]);
        const emailed = run(70, "afk-dispatch", {
            conclusion: "failure",
            createdAt: iso(9),
            updatedAt: iso(8),
        });
        expect(
            quarantineToNotify(
                hostStreaks(runs, [emailed], never, hostOf, ["hw", "mbp"])
            )
        ).toEqual([]);
    });

    it("the owner's ack lifts every quarantine", () => {
        const ack = run(71, `afk-dispatch (${ACK_MARKER})`, {
            createdAt: iso(5),
        });
        expect(hostStreaks(runs, [ack], never, hostOf, ["hw", "mbp"])).toEqual(
            {}
        );
    });

    it("reads a host only until every known host is closed, and never past the bound", () => {
        const asked: number[] = [];
        const tracking = (r: WorkflowRun) => (asked.push(r.id), hostOf(r));
        const closedBoth = [...runs, at(10, 2, "success")];
        hostById[10] = "hw";
        hostStreaks(closedBoth, [], never, tracking, ["hw", "mbp"]);
        // Newest first: 10 closes hw; 6, 4, 3 are hw's, read and passed
        // over; 2 closes mbp — the walk stops before run 1.
        expect(asked).toEqual([10, 6, 4, 3, 2]);
        const many = Array.from({ length: 100 }, (_, i) =>
            at(200 + i, 500 - i, "failure")
        );
        let reads = 0;
        hostStreaks(many, [], never, () => (reads++, "hw"), ["hw", "idle"]);
        expect(reads).toBe(HOST_STREAK_MAX_READS);
    });

    it("a quarantine closes its host: the walk stops once every host is placed", () => {
        const older = Array.from({ length: 50 }, (_, i) =>
            at(300 + i, 200 + i, "success")
        );
        const asked: number[] = [];
        const s = hostStreaks(
            [
                at(20, 3, "failure"),
                at(21, 2, "failure"),
                at(22, 1, "failure"),
                at(23, 4, "success"),
                ...older,
            ],
            [],
            never,
            (r) => (
                asked.push(r.id),
                r.id === 23 || r.id >= 300 ? "mbp" : "hw"
            ),
            ["hw", "mbp"]
        );
        expect(Object.keys(s)).toEqual(["hw"]);
        expect(asked).toEqual([22, 21, 20, 23]);
    });

    it("probation: once the bound of newer passes ran elsewhere, the host is tried again", () => {
        const failures = [
            at(30, 900, "failure"),
            at(31, 890, "failure"),
            at(32, 880, "failure"),
        ];
        const healthy = (n: number) =>
            Array.from({ length: n }, (_, i) =>
                at(400 + i, 800 - i, "success")
            );
        // The healthy host is not in `known`, so its runs never stop the walk.
        const hostOfIt = (r: WorkflowRun) => (r.id < 400 ? "hw" : "mbp");
        const within = hostStreaks(
            [...failures, ...healthy(HOST_STREAK_MAX_READS - 3)],
            [],
            never,
            hostOfIt,
            ["hw"]
        );
        expect(within.hw?.runs).toHaveLength(3);
        const past = hostStreaks(
            [...failures, ...healthy(HOST_STREAK_MAX_READS)],
            [],
            never,
            hostOfIt,
            ["hw"]
        );
        expect(past).toEqual({});
    });

    it("a quarantined host offers no slot, is not online, and pins every dispatch", () => {
        const rows = [
            runner("hw-pass-1", "hw"),
            runner("hw-pass-2", "hw"),
            runner("mbp-pass-1", "mbp"),
            runner("mbp-pass-2", "mbp"),
        ];
        expect(passSlots(rows, null, []).pinned).toBeUndefined();
        const slots = passSlots(rows, null, [], ["hw"]);
        expect(slots).toEqual({
            free: ["mbp", "mbp"],
            online: ["mbp"],
            pinned: true,
        });
        const labels: Record<number, string[]> = {
            1: ["ready-for-agent"],
            7: ["ready-for-agent", "in-progress"],
        };
        const plan = planDispatch(
            pick({
                issues: queue(labels),
                config: CONFIG,
                port: port(labels),
                trust: TRUST,
                provenance: OWNED([1, 7]),
                claims: facts(
                    [7],
                    [passRun(1, 7, { conclusion: "failure" })],
                    ["feat/issue-7"],
                    []
                ),
            }),
            slots,
            // Issue 7's dead pass ran on the quarantined host.
            () => "hw"
        );
        expect(plan.dispatch).toMatchObject([
            { issue: 7, resume: true, host: "mbp" },
            { issue: 1, resume: false, host: "mbp" },
        ]);
    });
});

describe("afk-dispatch claim facts (issue #5649)", () => {
    const pr = (issue: number, labels: string[] = []) => ({
        number: 9000 + issue,
        headRefName: `feat/issue-${issue}`,
        labels,
    });

    it("a claim with no afk-pass run at all belongs to a session outside the pipeline: held", () => {
        const [f] = facts([7], [], [], []);
        expect(claimFate(f)).toBe("live");
    });

    it("a claim newer than every run of its issue is held: a human's, or a dispatch not listed yet", () => {
        const old = passRun(1, 7, {
            conclusion: "failure",
            createdAt: iso(300),
        });
        const [f] = facts([7], [old], ["feat/issue-7"], [], { 7: iso(5) });
        expect(claimFate(f)).toBe("live");
        const [g] = facts([7], [old], [], [], { 7: iso(5) });
        expect(claimFate(g)).toBe("live");
        // Unknown claim time: held.
        const [h] = facts([7], [old], [], [], { 7: null });
        expect(claimFate(h)).toBe("live");
        // The run the claim dispatched (created after it): the pipeline's.
        const [k] = facts([7], [old], [], [], { 7: iso(400) });
        expect(claimFate(k)).toBe("release");
    });

    it("a claim with a running pass is held", () => {
        const [f] = facts(
            [7],
            [passRun(1, 7, { status: "in_progress", conclusion: null })],
            [],
            []
        );
        expect(f.state).toBe("live");
    });

    it("a claim whose PR waits in the queue is held; a land-failed PR is a dead pass's work", () => {
        const runs = [passRun(1, 7), passRun(2, 8)];
        const [queued, failed] = facts(
            [7, 8],
            runs,
            [],
            [pr(7, ["ready-to-land"]), pr(8, ["land-failed"])]
        );
        expect(queued.state).toBe("pr-open");
        expect(claimFate(queued)).toBe("live");
        expect(failed).toEqual({ issue: 8, state: "stranded", pr: 9008 });
        expect(claimFate(failed)).toBe("resume");
    });

    it("a dead pass with a pushed branch resumes; with none it is an orphan", () => {
        const runs = [passRun(1, 7, { conclusion: "failure" }), passRun(2, 8)];
        const [pushed, orphan] = facts(
            [7, 8],
            runs,
            ["fix/issue-7", "main"],
            []
        );
        expect(pushed.state).toBe("stranded");
        expect(orphan.state).toBe("orphan");
    });

    it("parses the pass run name and the runner name", () => {
        expect(passRunIssue("afk-pass #5649")).toBe(5649);
        expect(passRunIssue("afk-pass #5649 (resume)")).toBe(5649);
        expect(passRunIssue("afk-dispatch")).toBeNull();
        expect(hostOfRunnerName("huawei-pass-2")).toBe("huawei");
        expect(hostOfRunnerName("filippo-mbp-lane-1")).toBe("filippo-mbp");
        expect(hostOfRunnerName("random")).toBeNull();
    });

    it("claims only an issue still queued and unclaimed", () => {
        expect(mayClaim(["ready-for-agent"])).toBe(true);
        expect(mayClaim(["ready-for-agent", "in-progress"])).toBe(false);
        expect(mayClaim(["enhancement"])).toBe(false);
    });
});

const runner = (
    name: string,
    host: string,
    over: Partial<RunnerRow> = {}
): RunnerRow => ({
    name,
    status: "online",
    busy: false,
    labels: ["self-hosted", "pass", `host:${host}`],
    ...over,
});

describe("afk-dispatch slots (issue #5649)", () => {
    it("counts idle online pass runners, this runner, minus waiting passes", () => {
        const runners = [
            runner("mbp-pass-1", "mbp"),
            runner("mbp-pass-2", "mbp", { busy: true }),
            runner("hw-pass-1", "hw", { busy: true }),
            runner("hw-pass-2", "hw", { status: "offline" }),
            runner("hw-lane-1", "hw", {
                labels: ["self-hosted", "lane", "host:hw"],
            }),
        ];
        const s = passSlots(runners, "hw-pass-1", []);
        expect(s.free).toEqual(["mbp", "hw"]);
        expect(s.online.sort()).toEqual(["hw", "mbp"]);
        const waiting = [passRun(1, 1, { status: "queued", conclusion: null })];
        expect(passSlots(runners, "hw-pass-1", waiting).free).toEqual(["mbp"]);
    });
});

const CONFIG: PlanConfig = {
    batchCap: 4,
    staleClaimHours: 24,
    defaultImplModel: "sonnet",
    now: new Date(NOW).toISOString(),
    excludeHitl: true,
};

const BODY = (file: string) =>
    [
        "## What to build",
        "",
        "Some behaviour the loop needs, described at enough length that the body is a spec rather than a title repeated twice.",
        "",
        "## Acceptance criteria",
        "",
        "- [ ] the behaviour above works end to end",
        "",
        "## Target files",
        "",
        `- \`${file}\``,
        "",
    ].join("\n");

function queue(labels: Record<number, string[]>): QueueIssue[] {
    return Object.entries(labels).map(([n, ls]) => ({
        number: Number(n),
        title: `issue ${n}`,
        labels: ls.map((name) => ({ name })),
        parent: null,
        assignees: [],
        updatedAt: CONFIG.now,
    }));
}

function port(labels: Record<number, string[]>): QueuePort {
    return {
        issuesWithOpenPr: [],
        priority: {},
        issueDetail(n: number): IssueDetail {
            return {
                state: "OPEN",
                stateReason: null,
                labels: labels[n] ?? ["ready-for-agent"],
                body: BODY(`src/f${n}.ts`),
            };
        },
        nativeBlockedBy: () => [],
    };
}

const TRUST = { owner: "owner", trustedAuthors: [] };
const OWNED = (ns: number[]) =>
    Object.fromEntries(ns.map((n) => [n, { author: "owner", readyBy: null }]));

describe("afk-dispatch plan (issue #5649)", () => {
    it("two dispatcher runs in sequence never dispatch the same issue", () => {
        // Run 1 sees two free slots and claims two issues.
        let labels: Record<number, string[]> = {
            1: ["ready-for-agent"],
            2: ["ready-for-agent"],
            3: ["ready-for-agent"],
        };
        const slots = { free: ["mbp", "hw"], online: ["mbp", "hw"] };
        const first = planDispatch(
            pick({
                issues: queue(labels),
                config: CONFIG,
                port: port(labels),
                trust: TRUST,
                provenance: OWNED([1, 2, 3]),
                claims: facts([], [], [], []),
            }),
            slots,
            () => null
        );
        const firstIssues = first.dispatch.map((d) => d.issue);
        expect(firstIssues).toHaveLength(2);

        // What run 1 left behind: claims, and the passes it dispatched.
        labels = { ...labels };
        for (const n of firstIssues)
            labels[n] = ["ready-for-agent", "in-progress"];
        const runs = firstIssues.map((n, i) =>
            passRun(i + 1, n, { status: "queued", conclusion: null })
        );
        const claimed = firstIssues;

        // Run 2 is triggered right after: it must not take run 1's issues.
        const second = planDispatch(
            pick({
                issues: queue(labels),
                config: CONFIG,
                port: port(labels),
                trust: TRUST,
                provenance: OWNED([1, 2, 3]),
                claims: facts(claimed, runs, [], []),
            }),
            slots,
            () => null
        );
        const secondIssues = second.dispatch.map((d) => d.issue);
        expect(secondIssues.filter((n) => firstIssues.includes(n))).toEqual([]);
        expect(second.release).toEqual([]);
    });

    it("resumes a dead pass first, pinned to its online host; caps at the slots", () => {
        const labels: Record<number, string[]> = {
            1: ["ready-for-agent"],
            2: ["ready-for-agent"],
            7: ["ready-for-agent", "in-progress", "model:opus"],
        };
        const picked = pick({
            issues: queue(labels),
            config: CONFIG,
            port: port(labels),
            trust: TRUST,
            provenance: OWNED([1, 2, 7]),
            claims: facts(
                [7],
                [passRun(1, 7, { conclusion: "failure" })],
                ["feat/issue-7"],
                []
            ),
        });
        const plan = planDispatch(
            picked,
            { free: ["mbp", "hw"], online: ["mbp", "hw"] },
            () => "hw"
        );
        expect(plan.dispatch[0]).toMatchObject({
            issue: 7,
            resume: true,
            host: "hw",
            model: "opus",
        });
        expect(plan.dispatch).toHaveLength(2);
        expect(plan.dispatch[1].resume).toBe(false);
    });

    it("a resume waits while its online host has no free slot, and goes anywhere once the host is offline", () => {
        const labels: Record<number, string[]> = {
            7: ["ready-for-agent", "in-progress"],
        };
        const picked = pick({
            issues: queue(labels),
            config: CONFIG,
            port: port(labels),
            trust: TRUST,
            provenance: OWNED([7]),
            claims: facts(
                [7],
                [passRun(1, 7, { conclusion: "failure" })],
                ["feat/issue-7"],
                []
            ),
        });
        const busy = planDispatch(
            picked,
            { free: ["mbp"], online: ["mbp", "hw"] },
            () => "hw"
        );
        expect(busy.dispatch).toEqual([]);
        expect(busy.waiting).toEqual([7]);
        const offline = planDispatch(
            picked,
            { free: ["mbp"], online: ["mbp"] },
            () => "hw"
        );
        expect(offline.dispatch[0]).toMatchObject({ issue: 7, host: null });
    });

    it("releases an orphan claim", () => {
        const labels: Record<number, string[]> = {
            7: ["ready-for-agent", "in-progress"],
        };
        const plan = planDispatch(
            pick({
                issues: queue(labels),
                config: CONFIG,
                port: port(labels),
                trust: TRUST,
                provenance: OWNED([7]),
                claims: facts([7], [passRun(1, 7)], [], []),
            }),
            { free: ["mbp"], online: ["mbp"] },
            () => null
        );
        expect(plan.release).toEqual([7]);
        expect(plan.dispatch).toEqual([]);
    });
});

describe("afk-dispatch repairs (issue #6795)", () => {
    const labels: Record<number, string[]> = {
        1: ["ready-for-agent"],
        2: ["ready-for-agent"],
        7: ["ready-for-agent", "in-progress"],
    };
    const repair = (number: number, pr: number) => ({
        number,
        pr,
        branch: `fix/issue-${number}`,
        model: "sonnet",
    });
    const picked = (claims: ReturnType<typeof facts>) =>
        pick({
            issues: queue(labels),
            config: CONFIG,
            port: port(labels),
            trust: TRUST,
            provenance: OWNED([1, 2, 7]),
            claims,
        });

    it("a land-failed repair takes a slot after the resumes and before the batch", () => {
        const plan = planDispatch(
            picked(
                facts(
                    [7],
                    [passRun(1, 7, { conclusion: "failure" })],
                    ["feat/issue-7"],
                    []
                )
            ),
            { free: ["mbp", "hw", "hw"], online: ["mbp", "hw"] },
            () => null,
            [repair(40, 400)]
        );
        expect(plan.dispatch.map((d) => d.issue)).toEqual([7, 40, 1]);
        expect(plan.dispatch[1]).toMatchObject({
            issue: 40,
            resume: true,
            host: null,
            pr: 400,
        });
    });

    it("repairs never exceed the free slots and never repeat a resume", () => {
        const plan = planDispatch(
            picked(
                facts(
                    [7],
                    [passRun(1, 7, { conclusion: "failure" })],
                    ["feat/issue-7"],
                    []
                )
            ),
            { free: ["mbp", "hw"], online: ["mbp", "hw"] },
            () => null,
            [repair(7, 70), repair(40, 400), repair(41, 410)]
        );
        expect(plan.dispatch.map((d) => d.issue)).toEqual([7, 40]);
    });

    it("a P0 hold empties the batch but never the repairs, and names itself (issue #8920)", () => {
        const base = picked(facts([], [], [], []));
        const hold = { number: 9, reason: "target files overlap in-flight #1" };
        const plan = planDispatch(
            { ...base, plan: { ...base.plan, batch: [], priorityHold: hold } },
            { free: ["mbp", "hw"], online: ["mbp", "hw"] },
            () => null,
            [repair(40, 400)]
        );
        expect(plan.dispatch.map((d) => d.issue)).toEqual([40]);
        expect(priorityHoldLine(hold)).toBe(
            "held for P0 #9 (target files overlap in-flight #1)"
        );
    });

    it("a P0 behind an owner merge prints its own line, not a hold (issue #9137)", () => {
        const wait = { number: 9, pr: 77 };
        expect(ownerWaitLine(wait)).toBe(
            "P0 #9 waits on owner merge of PR #77 (merge:manual) — not holding slots"
        );
        const lines = planHoldLines({ batch: [], ownerWaitP0: wait });
        expect(lines).toEqual([ownerWaitLine(wait)]);
        expect(lines.join("\n")).not.toMatch(/held for P0/);
        const hold = { number: 8, reason: "target files overlap in-flight #1" };
        expect(planHoldLines({ batch: [], priorityHold: hold })).toEqual([
            priorityHoldLine(hold),
        ]);
    });

    it("two land-failed PRs naming one issue repair it once", () => {
        const plan = planDispatch(
            picked(facts([], [], [], [])),
            { free: ["mbp", "hw", "hw"], online: ["mbp", "hw"] },
            () => null,
            [repair(40, 400), repair(40, 401)]
        );
        expect(plan.dispatch.filter((d) => d.issue === 40)).toHaveLength(1);
    });

    it("a repair a finished pass already tried since the label is not dispatched again", () => {
        const runs = [passRun(1, 40, { createdAt: iso(30) })];
        expect(repairAttempted(runs, 40, iso(60))).toBe(true);
        expect(repairAttempted(runs, 40, iso(10))).toBe(false);
        expect(repairAttempted(runs, 40, null)).toBe(false);
        expect(repairAttempted(runs, 41, iso(60))).toBe(false);
    });

    it("an issue a live pass run holds is not a repair pick", () => {
        const live = livePassIssues([
            passRun(1, 40, { status: "in_progress", conclusion: null }),
            passRun(2, 41),
        ]);
        expect([...live]).toEqual([40]);
        const items = repairItems(
            [
                { number: 400, headRefName: "fix/issue-40" },
                { number: 410, headRefName: "fix/issue-41" },
            ],
            () => ({ labels: [], body: "" }),
            CONFIG,
            live
        );
        expect(items.map((r) => r.number)).toEqual([41]);
    });
});

describe("afk-dispatch inputs (issue #5649)", () => {
    it("parses a pass record and refuses a torn one", () => {
        const r = record({ usageLimitResetAt: iso(-10) });
        expect(parsePassRecord(JSON.stringify(r))).toEqual(r);
        expect(parsePassRecord("{")).toBeNull();
        expect(
            parsePassRecord(JSON.stringify({ ...r, version: 2 }))
        ).toBeNull();
        expect(
            parsePassRecord(JSON.stringify({ ...r, endedAt: "never" }))
        ).toBeNull();
    });

    it("reads TRUSTED_AUTHORS separated by commas, spaces or lines", () => {
        expect(parseTrustedAuthors("a, @b\nc  d")).toEqual([
            "a",
            "b",
            "c",
            "d",
        ]);
        expect(parseTrustedAuthors(undefined)).toEqual([]);
    });

    it("the workflow's run name carries the acknowledgement the streak reads", () => {
        const wf = parse(
            readFileSync(
                join(
                    __dirname,
                    "..",
                    "..",
                    ".github",
                    "workflows",
                    "afk-dispatch.yml"
                ),
                "utf8"
            )
        ) as {
            "run-name": string;
            on: { workflow_dispatch: { inputs: object } };
        };
        expect(wf["run-name"]).toContain(ACK_MARKER);
        expect(wf["run-name"]).toContain("inputs.ack_failures");
        expect(Object.keys(wf.on.workflow_dispatch.inputs)).toContain(
            "ack_failures"
        );
    });
});

describe("a dead pass's claim from real-shaped run titles (issue #6194)", () => {
    // The titles the YAML-parsed run-name renders (the structure guard pins
    // that), not hand-built ones: bare `afk-pass` maps to nothing.
    const dead = (issue: number) =>
        run(10, `afk-pass #${issue}`, { conclusion: "failure" });

    it("no branch → release, pushed branch → resume", () => {
        const [orphan, pushed] = facts(
            [7, 8],
            [dead(7), { ...dead(8), id: 11 }],
            ["fix/issue-8"],
            []
        );
        expect(claimFate(orphan)).toBe("release");
        expect(claimFate(pushed)).toBe("resume");
    });

    it("a bare-titled run proves nothing, so the claim reads as live (the bug)", () => {
        const [f] = facts(
            [7],
            [run(10, "afk-pass", { conclusion: "failure" })],
            [],
            []
        );
        expect(claimFate(f)).toBe("live");
    });

    it("a resume run's title still names its issue", () => {
        const [f] = facts(
            [7],
            [run(10, "afk-pass #7 (resume)", { conclusion: "failure" })],
            [],
            []
        );
        expect(claimFate(f)).toBe("release");
    });
});

describe("orphan claims under a hold (issue #6194)", () => {
    const orphanFacts = facts(
        [7, 8, 9],
        [
            run(10, "afk-pass #7", { conclusion: "failure" }),
            run(11, "afk-pass #8", { conclusion: "failure" }),
        ],
        ["fix/issue-8"],
        []
    );
    const holds = [
        { kind: "failure-streak", message: "m", notify: false },
        { kind: "no-budget", message: "m" },
        { kind: "usage-limit", message: "m", until: "x" },
    ] as const;

    it("releases the orphan, not the resumable nor the foreign claim", () => {
        for (const h of holds)
            expect(holdReleases(h, orphanFacts)).toEqual([7]);
    });

    it("the kill switch releases nothing", () => {
        expect(
            holdReleases({ kind: "disabled", message: "m" }, orphanFacts)
        ).toEqual([]);
    });
});

describe("admission by queue depth (issue #6988)", () => {
    const LIMITS = { queueMax: 6, failedMax: 4 };
    const labels: Record<number, string[]> = {
        1: ["ready-for-agent"],
        2: ["ready-for-agent"],
        7: ["ready-for-agent", "in-progress"],
    };
    // A dead pass's pushed claim (#7) and two fresh picks (#1, #2).
    const picked = pick({
        issues: queue(labels),
        config: CONFIG,
        port: port(labels),
        trust: TRUST,
        provenance: OWNED([1, 2, 7]),
        claims: facts(
            [7],
            [passRun(1, 7, { conclusion: "failure" })],
            ["feat/issue-7"],
            []
        ),
    });
    const SLOTS = { free: ["mbp", "hw", "hw", "hw"], online: ["mbp", "hw"] };
    const REPAIR = {
        number: 40,
        pr: 400,
        branch: "fix/issue-40",
        model: "sonnet",
    };
    const rows = (ready: number, failed: number) => [
        ...Array.from({ length: ready }, (_, i) => ({
            headRefName: `feat/issue-${100 + i}`,
            labels: [{ name: "ready-to-land" }, { name: "queue:held" }],
        })),
        ...Array.from({ length: failed }, (_, i) => ({
            headRefName: `feat/issue-${200 + i}`,
            // A stale ready-to-land beside land-failed counts as failed.
            labels: [{ name: "ready-to-land" }, { name: "land-failed" }],
        })),
        { headRefName: "feat/issue-300", labels: [] },
    ];
    const plan = (ready: number, failed: number) =>
        planDispatch(
            picked,
            SLOTS,
            () => null,
            [REPAIR],
            queueAdmission(queueDepth(rows(ready, failed)), LIMITS)
        );

    it("counts ready-to-land and land-failed PRs from the pr list", () => {
        expect(queueDepth(rows(6, 3))).toEqual({ ready: 6, failed: 3 });
    });

    it("6 ready-to-land at queueMax 6: no new pick; the resume and the repair still run", () => {
        const p = plan(6, 0);
        expect(p.dispatch.map((d) => d.issue)).toEqual([7, 40]);
        expect(p.held).toEqual([1, 2]);
        expect(queueAdmission({ ready: 6, failed: 0 }, LIMITS)).toEqual({
            kind: "queue",
            message: "queue 6 ≥ 6 — no new pick",
        });
    });

    it("4 land-failed at failedMax 4: repairs only", () => {
        const p = plan(0, 4);
        expect(p.dispatch.map((d) => d.issue)).toEqual([40]);
        expect(p.held).toEqual([7, 1, 2]);
        expect(queueAdmission({ ready: 0, failed: 4 }, LIMITS).kind).toBe(
            "failed"
        );
    });

    it("a resume held under failedMax is still repaired when its PR is land-failed", () => {
        const p = planDispatch(
            picked,
            SLOTS,
            () => null,
            [{ ...REPAIR, number: 7, pr: 70 }],
            queueAdmission({ ready: 0, failed: 4 }, LIMITS)
        );
        expect(p.dispatch).toEqual([
            { issue: 7, model: "sonnet", resume: true, host: null, pr: 70 },
        ]);
        expect(p.held).toEqual([1, 2]);
    });

    it("both limits crossed: failedMax wins, repairs only", () => {
        expect(plan(6, 4).dispatch.map((d) => d.issue)).toEqual([40]);
    });

    it("5 ready-to-land and 3 land-failed: picks as today", () => {
        const p = plan(5, 3);
        expect(p.dispatch.map((d) => d.issue)).toEqual([7, 40, 1, 2]);
        expect(p.held).toEqual([]);
        expect(p).toEqual(planDispatch(picked, SLOTS, () => null, [REPAIR]));
    });

    it("the limits are config, with the measured defaults", () => {
        expect(parseAfkDispatchConfig({})).toMatchObject(LIMITS);
        expect(
            parseAfkDispatchConfig({
                afkDispatch: { queueMax: 9, failedMax: 2 },
            })
        ).toMatchObject({ queueMax: 9, failedMax: 2 });
        const repo = JSON.parse(
            readFileSync(join(__dirname, "../../tolaria.config.json"), "utf8")
        );
        expect(parseAfkDispatchConfig(repo)).toMatchObject(LIMITS);
    });
});

describe("afk-dispatch lost runs (issue #8062)", () => {
    const step = (name: string, conclusion: string | null) => ({
        name,
        conclusion,
    });
    // A runner that lost contact: the job's steps never concluded.
    const LOST = [
        [
            step("Set up job", "success"),
            step("Run the pass", null),
            step(PASS_RECORD_UPLOAD_STEP, null),
        ],
    ];
    // A live runner whose pass failed: the always-run upload concluded.
    const FAILED_ALIVE = [
        [
            step("Run the pass", "failure"),
            step(PASS_RECORD_UPLOAD_STEP, "success"),
        ],
    ];

    it("a run lost with its runner is lost; a failed pass on a live runner is not", () => {
        expect(isLostRun(LOST)).toBe(true);
        expect(isLostRun(FAILED_ALIVE)).toBe(false);
    });

    it("the upload step the lost-run reading keys on exists in afk-pass.yml", () => {
        const yml = readFileSync(
            join(__dirname, "../../.github/workflows/afk-pass.yml"),
            "utf8"
        );
        expect(yml).toContain(`name: ${PASS_RECORD_UPLOAD_STEP}`);
    });

    it("a pass cancelled by a failed renewjob is lost though its upload step concluded (issue #8400)", () => {
        const CANCELLED = [
            [
                step(PASS_STEP, "cancelled"),
                step(PASS_RECORD_UPLOAD_STEP, "success"),
            ],
        ];
        expect(isLostRun(CANCELLED)).toBe(true);
        // A normally concluded pass with an unreadable record still holds.
        for (const c of ["success", "failure"]) {
            expect(
                isLostRun([
                    [
                        step(PASS_STEP, c),
                        step(PASS_RECORD_UPLOAD_STEP, "success"),
                    ],
                ])
            ).toBe(false);
        }
    });

    it("a cancelled-pass run is skipped by the failure streak (issue #8400)", () => {
        const f = (id: number, m: number) =>
            passRun(id, id, {
                conclusion: "failure",
                updatedAt: iso(m),
                createdAt: iso(m + 10),
            });
        const cancelled = [
            [
                step(PASS_STEP, "cancelled"),
                step(PASS_RECORD_UPLOAD_STEP, "success"),
            ],
        ];
        const s = failureStreak(
            [f(1, 30), f(2, 20), f(3, 10)],
            [],
            (r) => r.id === 3 && isLostRun(cancelled)
        );
        expect(s.runs.map((r) => r.id)).toEqual([2, 1]);
    });

    it("the pass step the cancelled reading keys on exists in afk-pass.yml", () => {
        const yml = readFileSync(
            join(__dirname, "../../.github/workflows/afk-pass.yml"),
            "utf8"
        );
        expect(yml).toContain(`name: ${PASS_STEP}`);
    });

    it("a run with no job read is unknown, never lost", () => {
        expect(isLostRun([])).toBe(false);
    });

    it("lost runs add no unreadable record: no records-unknown hold, a pass slot stays free", () => {
        // passRecords counts a lost run in `lost`, not `missing`.
        expect(holdFor(holdInput({ missingRecords: 0 }))).toBeNull();
        const slots = passSlots(
            [
                runner("mbp-pass-1", "mbp"),
                runner("hw-pass-1", "hw", { status: "offline" }),
            ],
            "mbp-pass-1",
            []
        );
        expect(slots.free).toEqual(["mbp"]);
    });

    it("a record that exists but cannot be read still holds records-unknown", () => {
        // The upload step concluded: a record was uploaded, so the run is
        // not lost and the unreadable record stays an unknown fact.
        expect(isLostRun(FAILED_ALIVE)).toBe(false);
        expect(holdFor(holdInput({ missingRecords: 1 }))?.kind).toBe(
            "records-unknown"
        );
    });
});

describe("afk-dispatch silent stall (issue #10716)", () => {
    const CONFIG = parseAfkDispatchConfig({});
    const FACTS = {
        freeSlots: 3,
        admissionOpen: true,
        explained: true,
        dispatched: 0,
        deferred: 320,
    };
    const hours = (h: number) => h * 60;
    const failedDispatch = (id: number, minutesAgo: number) =>
        run(id, "afk-dispatch", {
            conclusion: "failure",
            createdAt: iso(minutesAgo + 1),
            updatedAt: iso(minutesAgo),
        });
    const lastPass = (minutesAgo: number) => [
        passRun(5, 7, { createdAt: iso(minutesAgo) }),
    ];

    it("reads afkDispatch.idleHours, default 4", () => {
        expect(CONFIG.idleHours).toBe(4);
        expect(
            parseAfkDispatchConfig({ afkDispatch: { idleHours: 9 } }).idleHours
        ).toBe(9);
        expect(
            parseAfkDispatchConfig({ afkDispatch: { idleHours: -1 } }).idleHours
        ).toBe(4);
    });

    it("free slots, nothing dispatched, candidates deferred, no pass for 16 h → fails the run once", () => {
        const first = idleDispatchNotice(
            FACTS,
            lastPass(hours(16)),
            [],
            CONFIG,
            NOW
        );
        expect(first).toMatchObject({ idle: true, notify: true });
        // The next runs of the same episode: the failure already emailed.
        const next = idleDispatchNotice(
            FACTS,
            lastPass(hours(16)),
            [failedDispatch(70, hours(10))],
            CONFIG,
            NOW
        );
        expect(next).toMatchObject({ idle: true, notify: false });
    });

    it("a new episode (a pass ran after the last failure) mails again", () => {
        const n = idleDispatchNotice(
            FACTS,
            lastPass(hours(5)),
            [failedDispatch(70, hours(10))],
            CONFIG,
            NOW
        );
        expect(n).toMatchObject({ idle: true, notify: true });
    });

    it("a genuinely empty queue (nothing deferred) never fails", () => {
        expect(
            idleDispatchNotice(
                { ...FACTS, deferred: 0 },
                lastPass(hours(40)),
                [],
                CONFIG,
                NOW
            )
        ).toMatchObject({ idle: false, notify: false });
    });

    it.each([
        ["no free slot", { freeSlots: 0 }],
        ["queue admission closed", { admissionOpen: false }],
        ["a P0 hold explains it", { explained: false }],
        ["a pass is dispatched", { dispatched: 1 }],
    ])("%s → quiet", (_why, over) => {
        expect(
            idleDispatchNotice(
                { ...FACTS, ...over },
                lastPass(hours(16)),
                [],
                CONFIG,
                NOW
            ).notify
        ).toBe(false);
    });

    it("a pass started inside the window, or one still running, is quiet", () => {
        expect(
            idleDispatchNotice(FACTS, lastPass(hours(2)), [], CONFIG, NOW).idle
        ).toBe(false);
        expect(
            idleDispatchNotice(
                FACTS,
                [
                    passRun(5, 7, {
                        createdAt: iso(hours(30)),
                        status: "in_progress",
                        conclusion: null,
                    }),
                ],
                [],
                CONFIG,
                NOW
            ).idle
        ).toBe(false);
    });

    it("the line names the PRs deferring the most candidates and the merge:manual wait", () => {
        const deferred = [
            ...Array.from({ length: 5 }, () => ({ conflictsWith: 10347 })),
            ...Array.from({ length: 2 }, () => ({ conflictsWith: 10495 })),
            { conflictsWith: null },
        ];
        const line = idleDispatchLine(
            deferred,
            { 10347: 10701, 10495: 10700 },
            new Set([10708])
        );
        expect(line).toContain("PR #10701 (5), PR #10700 (2)");
        expect(line).toContain("waiting on owner merge: #10708");
        expect(line).toContain("8 candidate(s) deferred");
    });
});

describe("the resume breaker (issue #12065)", () => {
    const LIMIT = { zombieResumes: 3 };
    // One pass of issue 50, ending `minutesAgo` before NOW.
    const pass = (
        minutesAgo: number,
        over: Partial<PassRecord> = {}
    ): PassRecord =>
        record({
            issue: 50,
            pr: 500,
            outcome: "no-hand-off",
            endedAt: iso(minutesAgo),
            resume: true,
            prHead: "aaa111",
            prLabels: ["ui-owed"],
            ...over,
        });
    // A fresh pick that opened the PR, then `n` resumes that changed nothing.
    const loop = (n: number): PassRecord[] => [
        pass(200, { resume: false }),
        ...Array.from({ length: n }, (_, i) => pass(150 - 15 * i)),
    ];

    it("three no-progress resumes trip the breaker", () => {
        expect(zombieTrips(loop(3), [50], LIMIT)).toEqual([
            { issue: 50, resumes: 3, head: "aaa111", pr: 500 },
        ]);
        expect(zombieTrips(loop(2), [50], LIMIT)).toEqual([]);
    });

    it("a resume that moved the head resets the count", () => {
        const recs = [
            ...loop(2),
            pass(100, { prHead: "bbb222" }),
            pass(90, { prHead: "bbb222" }),
            pass(80, { prHead: "bbb222" }),
        ];
        expect(zombieTrips(recs, [50], LIMIT)).toEqual([]);
        expect(
            zombieTrips([...recs, pass(70, { prHead: "bbb222" })], [50], LIMIT)
        ).toEqual([{ issue: 50, resumes: 3, head: "bbb222", pr: 500 }]);
    });

    it("a resume that added a PR label is progress", () => {
        const recs = [
            ...loop(2),
            pass(100, { prLabels: ["ui-owed", "ready-to-land"] }),
            pass(90, { prLabels: ["ui-owed", "ready-to-land"] }),
        ];
        expect(zombieTrips(recs, [50], LIMIT)).toEqual([]);
        // A label taken OFF is no progress: the set is no bigger.
        const dropped = [...loop(2), pass(100, { prLabels: [] })];
        expect(zombieTrips(dropped, [50], LIMIT)).toHaveLength(1);
    });

    it("a fresh pick never counts, and ends the run before it", () => {
        const fresh = loop(3).map((r) => ({ ...r, resume: false }));
        expect(zombieTrips(fresh, [50], LIMIT)).toEqual([]);
        expect(
            zombieTrips([...loop(3), pass(10, { resume: false })], [50], LIMIT)
        ).toEqual([]);
    });

    it("fails open on a missing fact: no PR, an older record, an unread PR", () => {
        const noPr = loop(3).map((r) => ({ ...r, prHead: null, pr: null }));
        expect(zombieTrips(noPr, [50], LIMIT)).toEqual([]);
        // An older record: written before the fields existed.
        const old = loop(3).map((r) => {
            const rest = { ...r };
            delete rest.prHead;
            delete rest.prLabels;
            return rest;
        });
        expect(zombieTrips(old, [50], LIMIT)).toEqual([]);
        const torn = parsePassRecord(
            JSON.stringify({ ...pass(5), prHead: 42, prLabels: "x" })
        )!;
        expect(zombieTrips([...loop(2), torn], [50], LIMIT)).toEqual([]);
    });

    it("judges only the issues this run would resume, records in any order", () => {
        const recs = [...loop(3)].reverse();
        expect(zombieTrips(recs, [51], LIMIT)).toEqual([]);
        expect(zombieTrips(recs, [50, 50], LIMIT)).toHaveLength(1);
    });

    it("drops a tripped issue from the resumes and the repairs, nothing else", () => {
        const labels: Record<number, string[]> = {
            1: ["ready-for-agent"],
            50: ["ready-for-agent", "in-progress"],
        };
        const picked = pick({
            issues: queue(labels),
            config: CONFIG,
            port: port(labels),
            trust: TRUST,
            provenance: OWNED([1, 50]),
            claims: facts(
                [50],
                [passRun(1, 50, { conclusion: "success" })],
                ["fix/issue-50"],
                []
            ),
        });
        expect(picked.resume.map((r) => r.number)).toEqual([50]);
        const repair = {
            number: 50,
            pr: 500,
            branch: "fix/issue-50",
            model: "sonnet",
        };
        const other = { ...repair, number: 60, pr: 600 };
        const broken = breakResumes(picked, [repair, other], loop(3), LIMIT);
        expect(broken.trips.map((t) => t.issue)).toEqual([50]);
        expect(broken.picked.resume).toEqual([]);
        expect(broken.repairs).toEqual([other]);
        const slots = { free: ["hw", "hw", "hw"], online: ["hw"] };
        const plan = planDispatch(
            broken.picked,
            slots,
            () => null,
            broken.repairs
        );
        expect(plan.dispatch.map((d) => d.issue)).not.toContain(50);
        expect(plan.dispatch.map((d) => d.issue)).toEqual([60, 1]);
        // No trip: the lists pass through untouched.
        const intact = breakResumes(picked, [repair], loop(2), LIMIT);
        expect(intact.trips).toEqual([]);
        expect(intact.picked).toEqual(picked);
        expect(intact.repairs).toEqual([repair]);
    });

    it("the hand-back takes the issue out of the queue, so a later run never resumes it", () => {
        const args = zombieHandBackArgs(50);
        expect(args.slice(0, 3)).toEqual(["issue", "edit", "50"]);
        const removed = args.flatMap((a, i) =>
            args[i - 1] === "--remove-label" ? [a] : []
        );
        const added = args.flatMap((a, i) =>
            args[i - 1] === "--add-label" ? [a] : []
        );
        expect(removed).toEqual(
            expect.arrayContaining(["in-progress", "ready-for-agent"])
        );
        expect(added).toEqual(["ready-for-human"]);
        expect(args).toContain("--remove-assignee");
        // What the edit leaves: the dispatcher's queue read (`--label
        // ready-for-agent`) no longer lists it, and no claim stands.
        const after = ["ready-for-agent", "in-progress", "bug"]
            .filter((l) => !removed.includes(l))
            .concat(added);
        expect(after).not.toContain("ready-for-agent");
        expect(after).not.toContain("in-progress");
        expect(mayClaim(after)).toBe(false);
    });

    it("the comment names the run count, the head and the verdict", () => {
        const trip = { issue: 50, resumes: 4, head: "aaa111", pr: 500 };
        const body = zombieComment(trip, "`stranded` — pushed branch, PR open");
        expect(body).toContain("4 consecutive resumed passes");
        expect(body).toContain("PR #500");
        expect(body).toContain("`aaa111`");
        expect(body).toContain("`stranded` — pushed branch, PR open");
        expect(body).toContain("ready-for-human");
        expect(zombieLine(trip)).toContain("#50 handed back — 4 empty resumes");
    });

    it("counts empty resumes per issue for the weekly report", () => {
        const recs = [
            ...loop(3),
            pass(100, { issue: 51, resume: false }),
            pass(90, { issue: 51 }),
            pass(80, { issue: 51, prHead: "ccc333" }),
        ];
        expect(emptyResumeCounts(recs)).toEqual([
            { issue: 50, empty: 3, resumes: 3 },
            { issue: 51, empty: 1, resumes: 2 },
        ]);
    });

    it("the limit is config, 3 by default and in the repo", () => {
        expect(DEFAULT_ZOMBIE_RESUMES).toBe(3);
        expect(parseAfkDispatchConfig({}).zombieResumes).toBe(3);
        expect(
            parseAfkDispatchConfig({ afkDispatch: { zombieResumes: 5 } })
                .zombieResumes
        ).toBe(5);
        const repo = JSON.parse(
            readFileSync(join(__dirname, "../../tolaria.config.json"), "utf8")
        );
        expect(parseAfkDispatchConfig(repo).zombieResumes).toBe(3);
        expect(repo.afkDispatch.zombieResumes).toBe(3);
    });
});

// ADR 0191 §3, issue #12437: the dispatcher admits only health's issues while
// red tests pile up.
describe("red pile admission", () => {
    const NOW = Date.parse("2026-12-14T12:00:00Z");
    const CFG = parseAfkDispatchConfig({});
    const hoursAgo = (h: number) => new Date(NOW - h * 3_600_000).toISOString();
    const red = (issue: number, tests: number, h: number) => ({
        issue,
        tests,
        createdAt: hoursAgo(h),
    });

    it("defaults: more than 10 red tests, or one older than 48 h", () => {
        expect(CFG).toMatchObject({
            redMaxCount: 10,
            redMaxAgeHours: 48,
            knownRedIssues: [],
        });
        expect(
            parseAfkDispatchConfig({
                afkDispatch: { redMaxCount: 3, knownRedIssues: [3590, "x"] },
            })
        ).toMatchObject({ redMaxCount: 3, knownRedIssues: [3590] });
    });

    it("below both thresholds admits anything", () => {
        const pile = redPile([red(1, 10, 48)], CFG, NOW);
        expect(pile).toMatchObject({ count: 10, active: false });
        expect(redAdmission(pile)).toEqual({ kind: "open" });
    });

    it("11 red tests: active", () => {
        const pile = redPile([red(1, 6, 1), red(2, 5, 1)], CFG, NOW);
        expect(pile.active).toBe(true);
        expect(redAdmission(pile).kind).toBe("red");
    });

    it("one red older than 48 h: active", () => {
        const pile = redPile([red(1, 1, 49)], CFG, NOW);
        expect(pile.active).toBe(true);
        expect(pile.oldestHours).toBeCloseTo(49);
    });

    it("known reds are ignored", () => {
        const cfg = { ...CFG, knownRedIssues: [3590] };
        const pile = redPile([red(3590, 20, 500), red(2, 1, 1)], cfg, NOW);
        expect(pile).toMatchObject({ count: 1, active: false });
    });

    it("a testless family counts one; no reds: no oldest", () => {
        expect(redPile([red(1, 0, 1)], CFG, NOW).count).toBe(1);
        expect(redPile([], CFG, NOW)).toEqual({
            count: 0,
            oldestHours: null,
            active: false,
        });
    });

    it("the summary line states count, oldest age and mode", () => {
        const line = redPileLine(redPile([red(1, 11, 3)], CFG, NOW), CFG);
        expect(line).toContain("red tests: 11 (max 10)");
        expect(line).toContain("oldest 3.0 h");
        expect(line).toContain("mode repairs-only");
    });

    it("a red admission dispatches health's issues, holds the rest; resumes and repairs run", () => {
        const q = (n: number) => ({ number: n, model: "sonnet" }) as never;
        const picked = {
            resume: [{ number: 7, model: "sonnet", pr: 70 }],
            plan: { batch: [q(1), q(2)] },
            release: [],
        } as never;
        const pile = redPile([red(9, 11, 1)], CFG, NOW);
        const p = planDispatch(
            picked,
            { free: ["a", "b", "c"], online: ["a"], pinned: false } as never,
            () => null,
            [],
            dispatchAdmission({ ready: 0, failed: 0 }, pile, CFG),
            new Set([2])
        );
        expect(p.dispatch.map((d) => d.issue)).toEqual([7, 2]);
        expect(p.held).toEqual([1]);
    });

    it("a closed queue door wins over the pile", () => {
        const pile = redPile([red(9, 11, 1)], CFG, NOW);
        expect(dispatchAdmission({ ready: 0, failed: 4 }, pile, CFG).kind).toBe(
            "failed"
        );
    });
});

// ─────────────────────────────────────────────────────────────────────────
// Admission by host load (ADR 0156 Amendment X, issue #12060)
// ─────────────────────────────────────────────────────────────────────────

describe("hostAdmission / planDispatch by host load (issue #12060)", () => {
    const budget = parseHostBudget({
        units: { mbp: 4 },
        manualReserve: 2,
        heavyReserve: 2,
        swapBrakePct: 80,
    });
    const report = (over: Partial<HostLoadReport> = {}): HostLoadReport => ({
        memFreePct: 50,
        swapUsedPct: 0,
        pressure: { source: "level", level: "normal" },
        load1: 1,
        ncpu: 8,
        sampledAt: "2026-12-08T10:00:00.000Z",
        manualSessions: 0,
        manualHeavy: 0,
        passes: 0,
        ...over,
    });

    it("an owner session present: a weight-3 pick waits, a weight-1 pick runs", () => {
        const r = report({ manualSessions: 1 });
        expect(hostAdmission(r, [], 3, budget, "mbp")).toMatchObject({
            admit: false,
            used: 2,
            units: 4,
            why: "budget",
        });
        expect(hostAdmission(r, [], 1, budget, "mbp").admit).toBe(true);
    });

    it("a hand-run gate reserves the heavy share on top", () => {
        const r = report({ manualSessions: 1, manualHeavy: 2 });
        const v = hostAdmission(r, [], 1, budget, "mbp");
        expect(v).toMatchObject({ admit: false, used: 4, heavy: true });
    });

    it("running passes count against the units", () => {
        expect(hostAdmission(report(), [2, 1], 1, budget, "mbp").admit).toBe(
            true
        );
        expect(hostAdmission(report(), [2, 2], 1, budget, "mbp").admit).toBe(
            false
        );
    });

    it("the brake admits nothing: pressure warn, critical, PSI, swap at the limit", () => {
        for (const over of [
            { pressure: { source: "level", level: "warn" } },
            { pressure: { source: "level", level: "critical" } },
            { pressure: { source: "psi", some60: 12 } },
            { swapUsedPct: 80 },
        ] as Partial<HostLoadReport>[])
            expect(
                hostAdmission(report(over), [], 1, budget, "mbp")
            ).toMatchObject({ admit: false, why: "brake" });
        expect(
            hostAdmission(report({ swapUsedPct: 79 }), [], 1, budget, "mbp")
                .admit
        ).toBe(true);
    });

    it("a stale or missing report admits at most one running pass", () => {
        expect(hostAdmission("stale", [], 3, budget, "mbp").admit).toBe(true);
        expect(hostAdmission(null, [], 3, budget, "mbp").admit).toBe(true);
        expect(hostAdmission("stale", [1], 1, budget, "mbp")).toMatchObject({
            admit: false,
            why: "stale",
        });
    });

    it("a host with no units entry carries its core count", () => {
        expect(
            hostAdmission(report({ ncpu: 12 }), [8], 3, budget, "hw").admit
        ).toBe(true);
        expect(
            hostAdmission(report({ ncpu: 12 }), [8], 5, budget, "hw").admit
        ).toBe(false);
    });

    it("the config parses with defaults for what is missing", () => {
        expect(parseHostBudget(undefined)).toEqual(DEFAULT_HOST_BUDGET);
        const doc = JSON.parse(
            readFileSync(join(__dirname, "../../tolaria.config.json"), "utf8")
        );
        expect(parseAfkDispatchConfig(doc).hostBudget).toEqual(
            DEFAULT_HOST_BUDGET
        );
    });

    const fresh = (n: number, weight: number) => ({
        number: n,
        model: "sonnet",
        checkCost: { weight, why: "test" },
    });
    const picked = (
        batch: ReturnType<typeof fresh>[],
        resume = []
    ): PickResult =>
        ({
            plan: { batch },
            resume,
            release: [],
            live: [],
            untrusted: [],
        }) as unknown as PickResult;
    const load = (
        reports: Record<string, HostLoadReading>,
        running: { host: string; weight: number }[] = [],
        weights: Record<number, number> = {}
    ): HostLoadInput => ({
        config: budget,
        reports,
        running,
        weightOf: (n) => weights[n] ?? 2,
    });

    it("a candidate that does not fit is skipped for a lighter one, in pick order", () => {
        const plan = planDispatch(
            picked([fresh(1, 3), fresh(2, 1), fresh(3, 1)]),
            { free: ["mbp", "mbp"], online: ["mbp"] },
            () => null,
            [],
            undefined,
            undefined,
            load({ mbp: report({ manualSessions: 1 }) })
        );
        expect(plan.dispatch.map((d) => d.issue)).toEqual([2, 3]);
        expect(plan.loadHeld).toEqual([1]);
        expect(plan.loadLines).toEqual([
            "host mbp: load 2/4 (manual 1, heavy n), #1 weight 3 — not admitted",
        ]);
    });

    it("an admitted pass counts against the next candidate in the same run", () => {
        const plan = planDispatch(
            picked([fresh(1, 2), fresh(2, 2), fresh(3, 1)]),
            { free: ["mbp", "mbp", "mbp"], online: ["mbp"] },
            () => null,
            [],
            undefined,
            undefined,
            load({ mbp: report({ manualSessions: 0 }) }, [
                { host: "mbp", weight: 1 },
            ])
        );
        // 1 running + 2 = 3, + #2's 2 = 5 > 4; #3 (1) fits.
        expect(plan.dispatch.map((d) => d.issue)).toEqual([1, 3]);
    });

    it("the brake admits 0 and a free slot on a calm host takes the pick", () => {
        const brake = planDispatch(
            picked([fresh(1, 1)]),
            { free: ["mbp"], online: ["mbp"] },
            () => null,
            [],
            undefined,
            undefined,
            load({ mbp: report({ swapUsedPct: 90 }) })
        );
        expect(brake.dispatch).toEqual([]);
        expect(brake.loadLines[0]).toContain("(memory brake)");
        const other = planDispatch(
            picked([fresh(1, 1)]),
            { free: ["mbp", "hw"], online: ["mbp", "hw"] },
            () => null,
            [],
            undefined,
            undefined,
            load({ mbp: report({ swapUsedPct: 90 }), hw: report() })
        );
        expect(other.dispatch).toMatchObject([{ issue: 1, host: "hw" }]);
    });

    it("a missing report: one pass, never zero, never more", () => {
        const l = load({});
        const two = planDispatch(
            picked([fresh(1, 3), fresh(2, 1)]),
            { free: ["mbp", "mbp"], online: ["mbp"] },
            () => null,
            [],
            undefined,
            undefined,
            l
        );
        expect(two.dispatch.map((d) => d.issue)).toEqual([1]);
    });

    it("a repair and a resume follow the same budget; a repair precedes a fresh pick", () => {
        const plan = planDispatch(
            picked([fresh(9, 1)], [
                { number: 7, pr: null, state: "stranded", model: "sonnet" },
            ] as never),
            { free: ["mbp", "mbp"], online: ["mbp"] },
            () => "mbp",
            [{ number: 40, pr: 400, branch: "fix/issue-40", model: "sonnet" }],
            undefined,
            undefined,
            load({ mbp: report({ manualSessions: 1 }) }, [], { 7: 3, 40: 2 })
        );
        // Resume 7 (weight 3) does not fit beside a session; repair 40 (2) does.
        expect(plan.dispatch.map((d) => d.issue)).toEqual([40]);
        expect(plan.waiting).toEqual([7]);
        expect(plan.loadHeld).toContain(9);
    });

    it("no load input keeps the slots-only behaviour", () => {
        const plan = planDispatch(
            picked([fresh(1, 3)]),
            { free: ["mbp"], online: ["mbp"] },
            () => null
        );
        expect(plan.dispatch).toMatchObject([{ issue: 1 }]);
        expect(plan.loadHeld).toEqual([]);
    });
});

describe("afk-dispatch device labels (issue #13902)", () => {
    const DEVICES = { "device:mac": "macbook" };
    const labels: Record<number, string[]> = {
        1: ["ready-for-agent", "device:mac"],
        2: ["ready-for-agent"],
        7: ["ready-for-agent", "in-progress", "device:mac"],
    };
    const routeOf = (n: number) => deviceRoute(labels[n] ?? [], DEVICES);
    const picked = (ids: number[], withResume = false) =>
        pick({
            issues: queue(labels).filter((i) => ids.includes(i.number)),
            config: {
                ...CONFIG,
                batchCap: 5,
                placeRefusal: devicePlacement(DEVICES, ["huawei"], (i) =>
                    i.labels.map((l) => l.name)
                ),
            },
            port: port(labels),
            trust: TRUST,
            provenance: OWNED(ids),
            claims: withResume
                ? facts(
                      [7],
                      [passRun(1, 7, { conclusion: "failure" })],
                      ["feat/issue-7"],
                      []
                  )
                : facts([], [], [], []),
        });

    it("a device issue with no free slot on its host is not dispatched, and another issue takes the slot", () => {
        const plan = planDispatch(
            picked([1, 2]),
            { free: ["huawei"], online: ["huawei"] },
            () => null,
            [],
            undefined,
            undefined,
            undefined,
            routeOf
        );
        expect(plan.dispatch).toMatchObject([{ issue: 2, host: null }]);
        expect(plan.dispatch.map((d) => d.issue)).not.toContain(1);
    });

    it("the picker spends no batch place on it: the next issue is admitted under a cap of one", () => {
        const p = pick({
            issues: queue(labels).filter((i) => [1, 2].includes(i.number)),
            config: {
                ...CONFIG,
                batchCap: 1,
                placeRefusal: devicePlacement(DEVICES, ["huawei"], (i) =>
                    i.labels.map((l) => l.name)
                ),
            },
            port: port(labels),
            trust: TRUST,
            provenance: OWNED([1, 2]),
            claims: facts([], [], [], []),
        });
        expect(p.plan.batch.map((b) => b.number)).toEqual([2]);
        expect(p.plan.deferred.find((d) => d.number === 1)?.reason).toMatch(
            /device:mac/
        );
    });

    it("with a free macbook slot the device issue is dispatched pinned to it", () => {
        const p = pick({
            issues: queue(labels).filter((i) => i.number === 1),
            config: {
                ...CONFIG,
                batchCap: 2,
                placeRefusal: devicePlacement(
                    DEVICES,
                    ["huawei", "macbook"],
                    (i) => i.labels.map((l) => l.name)
                ),
            },
            port: port(labels),
            trust: TRUST,
            provenance: OWNED([1]),
            claims: facts([], [], [], []),
        });
        const plan = planDispatch(
            p,
            { free: ["huawei", "macbook"], online: ["huawei", "macbook"] },
            () => null,
            [],
            undefined,
            undefined,
            undefined,
            routeOf
        );
        expect(plan.dispatch).toMatchObject([{ issue: 1, host: "macbook" }]);
    });

    it("a resume whose last host differs goes to the device host, or waits", () => {
        const both = planDispatch(
            picked([7], true),
            { free: ["huawei", "macbook"], online: ["huawei", "macbook"] },
            () => "huawei",
            [],
            undefined,
            undefined,
            undefined,
            routeOf
        );
        expect(both.dispatch).toMatchObject([
            { issue: 7, resume: true, host: "macbook" },
        ]);
        const only = planDispatch(
            picked([7], true),
            { free: ["huawei"], online: ["huawei"] },
            () => "huawei",
            [],
            undefined,
            undefined,
            undefined,
            routeOf
        );
        expect(only.dispatch).toEqual([]);
        expect(only.deviceLines).toHaveLength(1);
    });

    it("a repair of a device issue goes to the device host only", () => {
        const repair = {
            number: 1,
            pr: 9001,
            branch: "feat/issue-1",
            model: "sonnet",
        };
        const empty = picked([]);
        const wrong = planDispatch(
            empty,
            { free: ["huawei"], online: ["huawei"] },
            () => null,
            [repair],
            undefined,
            undefined,
            undefined,
            routeOf
        );
        expect(wrong.dispatch).toEqual([]);
        expect(wrong.deviceLines).toHaveLength(1);
        const right = planDispatch(
            empty,
            { free: ["huawei", "macbook"], online: ["huawei", "macbook"] },
            () => null,
            [repair],
            undefined,
            undefined,
            undefined,
            routeOf
        );
        expect(right.dispatch).toMatchObject([{ issue: 1, host: "macbook" }]);
    });

    it("an unmapped label and two device labels are dispatched nowhere, one line each", () => {
        const odd: Record<number, string[]> = {
            3: ["ready-for-agent", "device:typo"],
            4: ["ready-for-agent", "device:mac", "device:other"],
        };
        const route = (n: number) => deviceRoute(odd[n], DEVICES);
        expect(route(3)).toEqual({ kind: "unmapped", device: "device:typo" });
        expect(route(4).kind).toBe("several");
        const plan = planDispatch(
            pick({
                issues: queue(odd),
                config: { ...CONFIG, batchCap: 5 },
                port: port(odd),
                trust: TRUST,
                provenance: OWNED([3, 4]),
                claims: facts([], [], [], []),
            }),
            { free: ["huawei", "macbook"], online: ["huawei", "macbook"] },
            () => null,
            [],
            undefined,
            undefined,
            undefined,
            route
        );
        expect(plan.dispatch).toEqual([]);
        expect(plan.deviceLines).toHaveLength(2);
    });

    it("parseDeviceHosts keeps only device:* keys naming a host", () => {
        expect(
            parseDeviceHosts({
                "device:mac": "macbook",
                "device:x": "",
                other: "huawei",
            })
        ).toEqual({ "device:mac": "macbook" });
        expect(parseAfkDispatchConfig({ afkDispatch: {} }).deviceHosts).toEqual(
            {}
        );
    });
});

describe("device pre-flight (issue #13902)", () => {
    const D = { "device:mac": "macbook" };
    it("stops on a mismatched or unknown host, before any claim", () => {
        const l = ["ready-for-agent", "device:mac"];
        expect(devicePreflight(l, D, "huawei")).toMatch(/not claimed/);
        expect(devicePreflight(l, D, null)).toMatch(/unknown/);
        expect(devicePreflight(l, D, "macbook")).toBeNull();
        expect(devicePreflight(["ready-for-agent"], D, "huawei")).toBeNull();
        expect(devicePreflight(["device:typo"], D, "macbook")).toMatch(
            /no host/
        );
    });
    it("resolves the host from the runner name, else TOLARIA_HOST", () => {
        expect(machineHost({ RUNNER_NAME: "huawei-pass-2" })).toBe("huawei");
        expect(machineHost({ TOLARIA_HOST: " macbook " })).toBe("macbook");
        expect(machineHost({})).toBeNull();
    });
});

describe("device slot reservation (issue #13902)", () => {
    it("an unpinned pick leaves the device host's slot to the device issue behind it", () => {
        const D = { "device:mac": "macbook" };
        const l: Record<number, string[]> = {
            1: ["ready-for-agent"],
            2: ["ready-for-agent", "device:mac"],
        };
        const plan = planDispatch(
            pick({
                issues: queue(l),
                config: {
                    ...CONFIG,
                    batchCap: 2,
                    placeRefusal: devicePlacement(
                        D,
                        ["macbook", "huawei"],
                        (i) => i.labels.map((x) => x.name)
                    ),
                },
                port: port(l),
                trust: TRUST,
                provenance: OWNED([1, 2]),
                claims: facts([], [], [], []),
            }),
            { free: ["macbook", "huawei"], online: ["macbook", "huawei"] },
            () => null,
            [],
            undefined,
            undefined,
            undefined,
            (n) => deviceRoute(l[n], D)
        );
        expect(
            Object.fromEntries(plan.dispatch.map((d) => [d.issue, d.host]))
        ).toEqual({ 1: null, 2: "macbook" });
    });
});

describe("a P0 its host cannot admit blocks nothing behind it (issue #14282)", () => {
    const D = { "device:mac": "macbook" };
    const HOSTS = ["macbook", "huawei", "huawei"];
    const SHARED = "convex/gre/ai/shared.ts";
    const l: Record<number, string[]> = {
        1: ["ready-for-agent", "device:mac"],
        2: ["ready-for-agent", "bug"],
        3: ["ready-for-agent", "bug"],
        9: ["ready-for-agent", "in-progress"],
    };
    // #1 lane `full` (tolaria-playbook/), #2 and #3 lane `engine`; #3 shares a file with #1.
    const files: Record<number, string[]> = {
        1: ["tolaria-playbook/a.rs", SHARED],
        2: ["convex/gre/b.ts"],
        3: [SHARED],
        9: [SHARED],
    };
    const load = (manualSessions: number): HostLoadInput => {
        const idle: HostLoadReport = {
            memFreePct: 50,
            swapUsedPct: 0,
            pressure: { source: "level", level: "normal" },
            load1: 1,
            ncpu: 8,
            sampledAt: "2026-12-24T07:00:00.000Z",
            manualSessions: 0,
            manualHeavy: 0,
            passes: 0,
        };
        return {
            config: {
                units: { macbook: 4 },
                manualReserve: 2,
                heavyReserve: 2,
                swapBrakePct: 80,
            },
            reports: { macbook: { ...idle, manualSessions }, huawei: idle },
            running: [],
            weightOf: () => 3,
        };
    };
    const planPort: QueuePort = {
        ...port(l),
        priority: { 1: "P0", 2: "P1", 3: "P1" },
        issueDetail: (n) => ({
            state: "OPEN",
            stateReason: null,
            labels: l[n],
            body: BODY(files[n].join("`\n- `")),
        }),
    };
    const run14282 = (
        ids: number[],
        manualSessions: number,
        inFlight?: PlanConfig["inFlight"]
    ) => {
        const input = load(manualSessions);
        const plan = planBatch(
            queue(l).filter((i) => ids.includes(i.number)),
            {
                ...CONFIG,
                mixedLanes: true,
                ...(inFlight ? { inFlight } : {}),
                placeRefusal: devicePlacement(
                    D,
                    HOSTS,
                    (i) => i.labels.map((x) => x.name),
                    input
                ),
            },
            planPort
        );
        return planDispatch(
            { plan, resume: [], release: [], live: [], untrusted: [] },
            { free: HOSTS, online: HOSTS },
            () => null,
            [],
            undefined,
            undefined,
            input,
            (n) => deviceRoute(l[n] ?? [], D)
        ).dispatch.map((d) => [d.issue, d.host]);
    };

    it("lanes mix: the P1 of another lane runs beside the P0", () => {
        expect(run14282([1, 2], 0)).toEqual([
            [1, "macbook"],
            [2, "huawei"],
        ]);
    });

    it("host over budget: the P1s run, the one sharing its files included", () => {
        expect(run14282([1, 2, 3], 3)).toEqual([
            [2, "huawei"],
            [3, "huawei"],
        ]);
    });

    it("host over budget: its overlap with in-flight work reserves no slot", () => {
        expect(run14282([1, 2], 3, [{ number: 9, files: [SHARED] }])).toEqual([
            [2, "huawei"],
        ]);
    });

    it("the default plan stays single-lane", () => {
        const plan = planBatch(
            queue(l).filter((i) => [1, 2].includes(i.number)),
            CONFIG,
            planPort
        );
        expect(plan.batch.map((b) => b.number)).toEqual([1]);
    });
});
