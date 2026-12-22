import { describe, it, expect } from "vitest";
import * as fs from "fs";
import * as path from "path";
import {
    inFlightSet,
    ownerWaitPrsOf,
    planBatch,
    type IssueDetail,
    type PlanConfig,
    type QueueIssue,
    type QueuePort,
} from "../lib/queue-plan";
import {
    claimFate,
    type JudgedClaim,
    isTrusted,
    pick,
    type IssueProvenance,
    type PickerInput,
    type TrustPolicy,
} from "../lib/picker";

/**
 * The picker (issue #5648) is `planBatch` plus two admission facts: who wrote
 * the issue, and whether a claim has a live workflow run. Order is NOT
 * re-derived — the first block pins that to the old planner on the recorded
 * queue; the rest pin the two additions.
 */

const LIVE_QUEUE = JSON.parse(
    fs.readFileSync(
        path.resolve(__dirname, "fixtures", "queue", "live-queue.json"),
        "utf8"
    )
) as QueueIssue[];

const CONFIG: PlanConfig = {
    batchCap: 4,
    staleClaimHours: 24,
    defaultImplModel: "sonnet",
    now: "2026-08-04T12:00:00Z",
};

const TRUST: TrustPolicy = { owner: "owner", trustedAuthors: ["maintainer"] };

const BODY = [
    "## What to build",
    "",
    "Some behaviour the loop needs, described at enough length that the body is a spec rather than a title repeated twice.",
    "",
    "## Acceptance criteria",
    "",
    "- [ ] the behaviour above works end to end",
    "- [ ] a test covers it and has been proven to fail",
    "",
    "## Target files",
    "",
].join("\n");

function port(files: Record<number, string> = {}): QueuePort {
    return {
        issuesWithOpenPr: [],
        priority: {},
        issueDetail(n: number): IssueDetail {
            return {
                state: "OPEN",
                stateReason: null,
                labels: ["enhancement", "ready-for-agent"],
                body: `${BODY}- \`${files[n] ?? `src/f${n}.ts`}\`\n`,
            };
        },
        nativeBlockedBy: () => [],
    };
}

function issue(n: number, labels: string[] = ["ready-for-agent"]): QueueIssue {
    return {
        number: n,
        title: `issue ${n}`,
        labels: labels.map((name) => ({ name })),
        parent: null,
        assignees: [],
        updatedAt: CONFIG.now,
    };
}

const byOwner: IssueProvenance = { author: "owner", readyBy: null };
const stranger: IssueProvenance = { author: "stranger", readyBy: null };

function input(over: Partial<PickerInput>): PickerInput {
    return {
        issues: [],
        config: CONFIG,
        port: port(),
        trust: TRUST,
        provenance: {},
        claims: [],
        ...over,
    };
}

describe("picker — order parity with queue:plan (issue #5648)", () => {
    it("returns the same plan as planBatch on the recorded queue", () => {
        const provenance = Object.fromEntries(
            LIVE_QUEUE.map((i) => [i.number, byOwner])
        );
        const p = port();
        const expected = planBatch(LIVE_QUEUE, CONFIG, p);
        const got = pick(input({ issues: LIVE_QUEUE, provenance, port: p }));
        expect(expected.batch.length).toBeGreaterThan(0);
        expect(got.plan).toEqual(expected);
        expect(got.untrusted).toEqual([]);
    });
});

describe("picker — trusted authors (issue #5648)", () => {
    it("trusts the owner, a trusted author, and the owner's ready label", () => {
        expect(isTrusted(byOwner, TRUST)).toBe(true);
        expect(isTrusted({ author: "maintainer", readyBy: null }, TRUST)).toBe(
            true
        );
        expect(isTrusted({ author: "stranger", readyBy: "owner" }, TRUST)).toBe(
            true
        );
    });

    it("distrusts a stranger, a stranger labelled by a stranger, and unknown provenance", () => {
        expect(isTrusted(stranger, TRUST)).toBe(false);
        expect(isTrusted({ author: "stranger", readyBy: "other" }, TRUST)).toBe(
            false
        );
        expect(isTrusted({ author: null, readyBy: null }, TRUST)).toBe(false);
        expect(isTrusted(undefined, TRUST)).toBe(false);
    });

    it("skips an untrusted author's issue and plans the rest", () => {
        const got = pick(
            input({
                issues: [issue(1), issue(2), issue(3)],
                provenance: {
                    1: stranger,
                    2: byOwner,
                    3: { author: "stranger", readyBy: "owner" },
                },
            })
        );
        expect(got.untrusted).toEqual([1]);
        expect(got.plan.batch.map((b) => b.number).sort()).toEqual([2, 3]);
    });
});

describe("picker — claim fate from the one verdict (issue #6223)", () => {
    it("maps every verdict state to a fate; a missing verdict holds the claim", () => {
        const fate = (state: JudgedClaim["state"]) =>
            claimFate({ issue: 1, state, pr: null });
        expect(fate("live")).toBe("live");
        expect(fate("suspect")).toBe("live");
        expect(fate("pr-open")).toBe("live");
        expect(fate("stranded")).toBe("resume");
        expect(fate("recoverable")).toBe("resume");
        expect(fate("orphan")).toBe("release");
        expect(claimFate(undefined)).toBe("live");
    });

    it("a stranded claim is a resume pick", () => {
        const got = pick(
            input({
                issues: [
                    issue(7, ["ready-for-agent", "in-progress"]),
                    issue(8),
                ],
                provenance: { 7: byOwner, 8: byOwner },
                claims: [{ issue: 7, state: "stranded", pr: 70 }],
            })
        );
        expect(got.resume.map((r) => [r.number, r.pr, r.state])).toEqual([
            [7, 70, "stranded"],
        ]);
        expect(got.release).toEqual([]);
        expect(got.plan.batch.map((b) => b.number)).toEqual([8]);
    });

    it("an orphan claim is released, not resumed", () => {
        const got = pick(
            input({
                issues: [issue(7, ["ready-for-agent", "in-progress"])],
                provenance: { 7: byOwner },
                claims: [{ issue: 7, state: "orphan", pr: null }],
            })
        );
        expect(got.release).toEqual([7]);
        expect(got.resume).toEqual([]);
    });

    it("a live claim is held, never resumed or released", () => {
        const got = pick(
            input({
                issues: [issue(7, ["ready-for-agent", "in-progress"])],
                provenance: { 7: byOwner },
                claims: [{ issue: 7, state: "live", pr: null }],
            })
        );
        expect(got.live).toEqual([7]);
        expect(got.resume).toEqual([]);
        expect(got.release).toEqual([]);
    });

    it("a live claim older than staleClaimHours is never in staleClaims", () => {
        const old = {
            ...issue(7, ["ready-for-agent", "in-progress"]),
            updatedAt: "2026-01-01T00:00:00Z",
        };
        const got = pick(
            input({
                issues: [old],
                provenance: { 7: byOwner },
                claims: [{ issue: 7, state: "live", pr: null }],
            })
        );
        expect(got.plan.staleClaims).toEqual([]);
        expect(got.plan.activeClaims).toEqual([7]);
    });

    it("duplicate verdicts merge toward held", () => {
        for (const order of [
            ["suspect", "orphan"],
            ["orphan", "suspect"],
        ] as const) {
            const got = pick(
                input({
                    issues: [issue(7, ["ready-for-agent", "in-progress"])],
                    provenance: { 7: byOwner },
                    claims: order.map((state) => ({
                        issue: 7,
                        state,
                        pr: null,
                    })),
                })
            );
            expect(got.live).toEqual([7]);
            expect(got.release).toEqual([]);
        }
    });
});

describe("planner — in-flight overlap (issue #6195)", () => {
    const deferredFor = (plan: ReturnType<typeof planBatch>, n: number) =>
        plan.deferred.find((d) => d.number === n);

    it("defers a candidate overlapping a live claim's files, admits a disjoint one", () => {
        const got = pick(
            input({
                issues: [
                    issue(1, ["ready-for-agent", "in-progress"]),
                    issue(2),
                    issue(3),
                ],
                port: port({
                    1: "scripts/a.ts",
                    2: "scripts/a.ts",
                    3: "scripts/b.ts",
                }),
                provenance: { 1: byOwner, 2: byOwner, 3: byOwner },
                claims: [{ issue: 1, state: "live", pr: null }],
            })
        );
        expect(deferredFor(got.plan, 2)).toMatchObject({
            reason: "target files overlap in-flight #1",
            conflictsWith: 1,
        });
        expect(got.plan.batch.map((b) => b.number)).toEqual([3]);
    });

    it("an open PR occupies its changed files, not its declared Target files", () => {
        const base = {
            issues: [
                issue(1, ["ready-for-agent", "in-progress"]),
                issue(2),
                issue(3),
            ],
            port: port({
                1: "scripts/a.ts",
                2: "scripts/a.ts",
                3: "scripts/pr.ts",
            }),
            provenance: { 1: byOwner, 2: byOwner, 3: byOwner },
            claims: [{ issue: 1, state: "pr-open", pr: 90 }],
            prFiles: { 90: ["scripts/pr.ts"] },
        };
        const got = pick(input(base));
        expect(got.plan.batch.map((b) => b.number)).toEqual([2]);
        expect(deferredFor(got.plan, 3)?.reason).toBe(
            "target files overlap in-flight #1"
        );
    });

    it("a released claim occupies nothing", () => {
        const got = pick(
            input({
                issues: [
                    issue(1, ["ready-for-agent", "in-progress"]),
                    issue(2),
                ],
                port: port({ 1: "scripts/a.ts", 2: "scripts/a.ts" }),
                provenance: { 1: byOwner, 2: byOwner },
                claims: [{ issue: 1, state: "orphan", pr: null }],
            })
        );
        expect(got.release).toEqual([1]);
        expect(got.plan.batch.map((b) => b.number)).toEqual([2]);
    });

    it("an unknown-radius in-flight issue occupies nothing and is named", () => {
        const noFiles: QueuePort = {
            ...port(),
            issueDetail: (n) => ({
                state: "OPEN",
                stateReason: null,
                labels: ["enhancement", "ready-for-agent"],
                body:
                    n === 1
                        ? "no files section"
                        : `${BODY}- \`src/f${n}.ts\`\n`,
            }),
        };
        const got = pick(
            input({
                issues: [
                    issue(1, ["ready-for-agent", "in-progress"]),
                    issue(2),
                ],
                port: noFiles,
                provenance: { 1: byOwner, 2: byOwner },
                claims: [{ issue: 1, state: "live", pr: null }],
            })
        );
        expect(got.plan.inFlightUnknown).toEqual([1]);
        // Issue #8934: an unknown in-flight entry is a warning, not a hold.
        expect(got.plan.batch.map((b) => b.number)).toEqual([2]);
        expect(got.plan.deferred.map((d) => d.reason)).not.toContainEqual(
            expect.stringMatching(/radius unknown/)
        );
    });

    it("a candidate is never deferred by its own in-flight entry", () => {
        const plan = planBatch(
            [issue(5)],
            { ...CONFIG, inFlight: [{ number: 5, files: ["scripts/a.ts"] }] },
            port({ 5: "scripts/a.ts" })
        );
        expect(plan.batch.map((b) => b.number)).toEqual([5]);
    });

    it("append-only paths in flight do not occupy", () => {
        const plan = planBatch(
            [issue(2)],
            {
                ...CONFIG,
                inFlight: [{ number: 1, files: ["convex/cards/index.ts"] }],
            },
            port({ 2: "convex/cards/index.ts" })
        );
        expect(plan.batch.map((b) => b.number)).toEqual([2]);
    });
});

describe("planner — a deferred higher priority reserves its files (issue #6897)", () => {
    const prio = (
        files: Record<number, string>,
        priority: QueuePort["priority"]
    ): QueuePort => ({ ...port(files), priority });
    const inFlight = [{ number: 1, files: ["convex/cards/types.ts"] }];
    const reason = (plan: ReturnType<typeof planBatch>, n: number) =>
        plan.deferred.find((d) => d.number === n)?.reason;

    it("a lower priority on the reserved file waits; a disjoint one is admitted", () => {
        // #2 waits on `types.ts` and also touches `layers.ts`, which nothing
        // occupies: without the reservation #3 would take it first.
        const plan = planBatch(
            [issue(2), issue(3), issue(4)],
            { ...CONFIG, inFlight },
            prio(
                {
                    2: "convex/cards/types.ts`\n- `convex/gre/layers.ts",
                    3: "convex/gre/layers.ts",
                    4: "scripts/b.ts",
                },
                { 2: "P1", 3: "P3", 4: "P3" }
            )
        );
        expect(reason(plan, 2)).toBe("target files overlap in-flight #1");
        expect(reason(plan, 3)).toBe(
            "target files reserved by higher-priority #2"
        );
        expect(plan.batch.map((b) => b.number)).toEqual([4]);
    });

    it("an unknown-radius lower priority waits while a higher priority holds a reservation", () => {
        const base = prio({ 2: "convex/cards/types.ts" }, { 2: "P1", 3: "P3" });
        const noFiles: QueuePort = {
            ...base,
            issueDetail: (n) =>
                n === 3
                    ? {
                          state: "OPEN",
                          stateReason: null,
                          labels: ["enhancement", "ready-for-agent"],
                          body: BODY.replace("## Target files", ""),
                      }
                    : base.issueDetail(n),
        };
        const plan = planBatch(
            [issue(2), issue(3)],
            { ...CONFIG, inFlight },
            noFiles
        );
        // Issue #8406: an unknown candidate waits on any in-flight claim first.
        expect(reason(plan, 3)).toMatch(/runs solo, and #1 is in flight/);
        expect(plan.batch).toEqual([]);
    });

    it("an equal priority on the same file is not held back", () => {
        const plan = planBatch(
            [issue(2), issue(3)],
            { ...CONFIG, inFlight },
            prio(
                {
                    2: "convex/cards/types.ts`\n- `convex/gre/layers.ts",
                    3: "convex/gre/layers.ts",
                },
                { 2: "P1", 3: "P1" }
            )
        );
        expect(reason(plan, 2)).toBe("target files overlap in-flight #1");
        expect(plan.batch.map((b) => b.number)).toEqual([3]);
    });
    it("a repair whose own PR is in flight is not held by a reservation", () => {
        const plan = planBatch(
            [issue(2), issue(3)],
            {
                ...CONFIG,
                inFlight: [
                    ...inFlight,
                    { number: 3, files: ["convex/gre/layers.ts"] },
                ],
            },
            prio(
                {
                    2: "convex/cards/types.ts`\n- `convex/gre/layers.ts",
                    3: "convex/gre/layers.ts",
                },
                { 2: "P1", 3: "P3" }
            )
        );
        expect(plan.batch.map((b) => b.number)).toEqual([3]);
    });

    it("a deferred `*` radius reserves nothing", () => {
        const plan = planBatch(
            [issue(2), issue(3)],
            { ...CONFIG, inFlight },
            prio({ 2: "*", 3: "scripts/b.ts" }, { 2: "P1", 3: "P3" })
        );
        expect(plan.batch.map((b) => b.number)).toEqual([3]);
    });
});

describe("planner — a waiting P0 holds every lower slot (issue #8920)", () => {
    const NO_FILES = BODY.replace("## Target files", "");
    /** #2 is the P0; `bodies` overrides a body, `files` a declared file. */
    const queue = (
        priority: QueuePort["priority"],
        files: Record<number, string> = {},
        bodies: Record<number, string> = {},
        blockedBy: Record<number, number[]> = {}
    ): QueuePort => {
        const base = port(files);
        return {
            ...base,
            priority,
            issueDetail: (n) =>
                bodies[n] !== undefined
                    ? { ...base.issueDetail(n), body: bodies[n] }
                    : base.issueDetail(n),
            nativeBlockedBy: (n) => blockedBy[n] ?? [],
        };
    };
    const inFlight = [{ number: 1, files: ["convex/cards/types.ts"] }];
    const reason = (plan: ReturnType<typeof planBatch>, n: number) =>
        plan.deferred.find((d) => d.number === n)?.reason;

    it("a no-files P0 with work in flight holds a disjoint P2", () => {
        const plan = planBatch(
            [issue(2), issue(3)],
            { ...CONFIG, inFlight },
            queue({ 2: "P0", 3: "P2" }, { 3: "scripts/b.ts" }, { 2: NO_FILES })
        );
        expect(plan.batch).toEqual([]);
        expect(reason(plan, 2)).toMatch(/runs solo, and #1 is in flight/);
        expect(reason(plan, 3)).toMatch(/reserved by higher-priority #2/);
        expect(plan.priorityHold).toMatchObject({ number: 2 });
        expect(plan.priorityHold?.reason).toMatch(/runs solo/);
    });

    it("a no-files P1 with work in flight holds a disjoint P2 and P3, not another P1 (issue #14058)", () => {
        const plan = planBatch(
            [issue(2), issue(3), issue(4), issue(5)],
            { ...CONFIG, inFlight },
            queue(
                { 2: "P1", 3: "P2", 4: "P3", 5: "P1" },
                { 3: "scripts/b.ts", 4: "scripts/c.ts", 5: "scripts/d.ts" },
                { 2: NO_FILES }
            )
        );
        expect(reason(plan, 2)).toMatch(/runs solo, and #1 is in flight/);
        expect(reason(plan, 3)).toMatch(/reserved by higher-priority #2/);
        expect(reason(plan, 4)).toMatch(/reserved by higher-priority #2/);
        expect(plan.priorityHold).toMatchObject({ number: 2, priority: "P1" });
        expect(plan.batch.map((b) => b.number)).toEqual([5]);
    });

    it("without the P0 the same P2 is admitted", () => {
        const plan = planBatch(
            [issue(3)],
            { ...CONFIG, inFlight },
            queue({ 3: "P2" }, { 3: "scripts/b.ts" })
        );
        expect(plan.batch.map((b) => b.number)).toEqual([3]);
        expect(plan.priorityHold).toBeUndefined();
    });

    it("a declared P0 overlapping in-flight holds a P1 on disjoint files", () => {
        const plan = planBatch(
            [issue(2), issue(3)],
            { ...CONFIG, inFlight },
            queue(
                { 2: "P0", 3: "P1" },
                { 2: "convex/cards/types.ts", 3: "scripts/b.ts" }
            )
        );
        expect(reason(plan, 2)).toBe("target files overlap in-flight #1");
        expect(reason(plan, 3)).toMatch(/reserved by higher-priority #2/);
        expect(plan.batch).toEqual([]);
    });

    // Issue #9137: an in-flight PR labelled `merge:manual` is landed only by
    // the owner, so a P0 behind it must not freeze the lower priorities.
    const ownerWait = [
        { number: 1, files: ["convex/cards/types.ts"], awaitsOwnerPr: 77 },
    ];
    const p0OverlapQueue = () =>
        queue(
            { 2: "P0", 3: "P1" },
            { 2: "convex/cards/types.ts", 3: "scripts/b.ts" }
        );

    it("inFlightSet marks only the claims whose PR carries merge:manual (issue #9137)", () => {
        const prs = [
            {
                number: 77,
                issue: 1,
                labels: ["merge:manual"],
                files: [],
                headCommittedAt: null,
            },
            {
                number: 78,
                issue: 4,
                labels: ["ready-to-land"],
                files: [],
                headCommittedAt: null,
            },
        ];
        const set = inFlightSet(
            [
                { issue: 1, pr: 77 },
                { issue: 4, pr: 78 },
                { issue: 5, pr: null },
            ],
            { 77: ["a.ts"], 78: ["b.ts"] },
            () => "",
            {},
            new Set(),
            ownerWaitPrsOf(prs)
        );
        expect(set.map((f) => f.awaitsOwnerPr)).toEqual([
            77,
            undefined,
            undefined,
        ]);
    });

    it("a P0 behind a merge:manual PR is deferred but takes no hold; a disjoint P1 is admitted (issue #9137)", () => {
        const plan = planBatch(
            [issue(2), issue(3)],
            { ...CONFIG, inFlight: ownerWait },
            p0OverlapQueue()
        );
        expect(reason(plan, 2)).toBe("target files overlap in-flight #1");
        expect(plan.priorityHold).toBeUndefined();
        expect(plan.ownerWaitP0).toEqual({ number: 2, pr: 77 });
        expect(plan.batch.map((b) => b.number)).toEqual([3]);
    });

    it("the same shape without merge:manual still holds the P1 (issue #8920 guard)", () => {
        const plan = planBatch(
            [issue(2), issue(3)],
            { ...CONFIG, inFlight },
            p0OverlapQueue()
        );
        expect(plan.priorityHold).toMatchObject({ number: 2 });
        expect(plan.ownerWaitP0).toBeUndefined();
        expect(reason(plan, 3)).toMatch(/reserved by higher-priority #2/);
        expect(plan.batch).toEqual([]);
    });

    it("a no-files P0 behind ONLY a merge:manual PR is deferred but takes no hold; a disjoint P2 is admitted (issue #13719)", () => {
        const plan = planBatch(
            [issue(2), issue(3)],
            { ...CONFIG, inFlight: ownerWait },
            queue({ 2: "P0", 3: "P2" }, { 3: "scripts/b.ts" }, { 2: NO_FILES })
        );
        expect(reason(plan, 2)).toMatch(/runs solo, and #1 is in flight/);
        expect(plan.priorityHold).toBeUndefined();
        expect(plan.ownerWaitP0).toEqual({ number: 2, pr: 77 });
        expect(plan.batch.map((b) => b.number)).toEqual([3]);
    });

    it("a no-files P0 behind a merge:manual AND a drainable entry still holds (issue #13719)", () => {
        const plan = planBatch(
            [issue(2), issue(3)],
            {
                ...CONFIG,
                inFlight: [...ownerWait, { number: 4, files: ["src/z.ts"] }],
            },
            queue({ 2: "P0", 3: "P2" }, { 3: "scripts/b.ts" }, { 2: NO_FILES })
        );
        expect(reason(plan, 2)).toMatch(/runs solo, and #4 is in flight/);
        expect(plan.priorityHold).toMatchObject({ number: 2 });
        expect(plan.batch).toEqual([]);
    });

    it("a P0 overlapping both a merge:manual and a drainable entry still holds (issue #9137)", () => {
        const plan = planBatch(
            [issue(2), issue(3)],
            {
                ...CONFIG,
                inFlight: [
                    ...ownerWait,
                    { number: 4, files: ["convex/cards/types.ts"] },
                ],
            },
            p0OverlapQueue()
        );
        expect(plan.priorityHold).toMatchObject({ number: 2 });
        expect(plan.ownerWaitP0).toBeUndefined();
        expect(plan.batch).toEqual([]);
    });

    it("a not-held P0 still reserves its own files: an overlapping P1 is deferred (issue #9137)", () => {
        const plan = planBatch(
            [issue(2), issue(3)],
            { ...CONFIG, inFlight: ownerWait },
            queue(
                { 2: "P0", 3: "P1" },
                {
                    2: "convex/cards/types.ts\nscripts/b.ts",
                    3: "scripts/b.ts",
                }
            )
        );
        expect(reason(plan, 3)).toBe(
            "target files reserved by higher-priority #2"
        );
        expect(plan.batch).toEqual([]);
    });

    it("a `*` P0 waiting on in-flight work holds a lower priority", () => {
        const plan = planBatch(
            [issue(2), issue(3)],
            { ...CONFIG, inFlight },
            queue({ 2: "P0", 3: "P2" }, { 2: "*", 3: "scripts/b.ts" })
        );
        expect(reason(plan, 3)).toMatch(/reserved by higher-priority #2/);
        expect(plan.batch).toEqual([]);
    });

    it("another P0 is not held by the waiting one", () => {
        const plan = planBatch(
            [issue(2), issue(3)],
            { ...CONFIG, inFlight },
            queue({ 2: "P0", 3: "P0" }, { 3: "scripts/b.ts" }, { 2: NO_FILES })
        );
        expect(plan.batch.map((b) => b.number)).toEqual([3]);
    });

    it("a P0 blocked by an open edge reserves nothing", () => {
        const plan = planBatch(
            [issue(2), issue(3)],
            { ...CONFIG, inFlight },
            queue(
                { 2: "P0", 3: "P2" },
                { 3: "scripts/b.ts" },
                { 2: NO_FILES },
                { 2: [9] }
            )
        );
        expect(reason(plan, 2)).toBe("blocked by #9");
        expect(plan.batch.map((b) => b.number)).toEqual([3]);
        expect(plan.priorityHold).toBeUndefined();
    });

    it("a repair whose own PR is in flight is not held by a waiting P0", () => {
        const plan = planBatch(
            [issue(2), issue(3)],
            {
                ...CONFIG,
                inFlight: [...inFlight, { number: 3, files: null }],
            },
            queue({ 2: "P0", 3: "P2" }, { 3: "scripts/b.ts" }, { 2: NO_FILES })
        );
        expect(plan.batch.map((b) => b.number)).toEqual([3]);
    });

    it("once the in-flight set empties, the P0 is admitted", () => {
        const plan = planBatch(
            [issue(2), issue(3)],
            { ...CONFIG, inFlight: [] },
            queue({ 2: "P0", 3: "P2" }, { 3: "scripts/b.ts" }, { 2: NO_FILES })
        );
        expect(plan.batch.map((b) => b.number)).toEqual([2]);
        expect(reason(plan, 3)).toBe("batch closed — #2 runs solo");
        expect(plan.priorityHold).toBeUndefined();
    });

    it("within one plan, nothing below P0 is batched after a held P0", () => {
        // #4 (P0) is admitted first; #2 (P0, no files) cannot join it, so the
        // P1 behind it waits instead of joining #4's batch.
        const plan = planBatch(
            [issue(2), issue(3), issue(4, ["ready-for-agent", "bug"])],
            CONFIG,
            queue(
                { 2: "P0", 3: "P1", 4: "P0" },
                { 3: "scripts/b.ts", 4: "scripts/c.ts" },
                { 2: NO_FILES }
            )
        );
        expect(plan.batch.map((b) => b.number)).toEqual([4]);
        expect(reason(plan, 3)).toMatch(/reserved by higher-priority #2/);
    });
});

describe("picker — in-flight edge cases (issue #6195)", () => {
    it("an unlabelled issue with an open PR occupies the PR's files", () => {
        const got = pick(
            input({
                issues: [issue(2)],
                port: port({ 1: "scripts/a.ts", 2: "scripts/pr.ts" }),
                provenance: { 2: byOwner },
                prByIssue: { 1: 90 },
                prFiles: { 90: ["scripts/pr.ts"] },
            })
        );
        expect(got.plan.batch).toEqual([]);
        expect(got.plan.deferred[0].reason).toBe(
            "target files overlap in-flight #1"
        );
    });

    it("a claimed issue with no claim facts occupies its declared files", () => {
        const got = pick(
            input({
                issues: [
                    issue(1, ["ready-for-agent", "in-progress"]),
                    issue(2),
                ],
                port: port({ 1: "scripts/a.ts", 2: "scripts/a.ts" }),
                provenance: { 1: byOwner, 2: byOwner },
            })
        );
        expect(got.plan.batch).toEqual([]);
    });
});
