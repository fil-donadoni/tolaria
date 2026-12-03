import { describe, it, expect, vi } from "vitest";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import {
    planBatch,
    parseAreaModels,
    parseTargetFiles,
    resolveModel,
    pathsOverlap,
    normalizePath,
    isAppendOnlyPath,
    EVERYTHING,
    buildPlanRecord,
    planFilename,
    redRefusal,
    priorityRank,
    effectivePriority,
    bandIsInherited,
    lineageRefusal,
    repairItems,
    parkedPrItems,
    resumeItems,
    unqueuedDocsPrs,
    UNPRIORITIZED,
    type BatchPlan,
    type BoardPriority,
    type IssueDetail,
    type PlanConfig,
    type QueueIssue,
    type QueuePort,
} from "../lib/queue-plan";
import {
    isRateLimitError,
    isCacheFresh,
    liveFetchBoardPriority,
    formatSnapshotAge,
    resolveBoardPriority,
    boardPriorityForArgv,
    rateLimitFallbackMessage,
    readBoardPriorityCache,
    writeBoardPriorityCache,
    readWholeQueue,
    blockerState,
    NO_PRIORITY_MESSAGE,
    type BoardPriorityDeps,
    type BoardPrioritySnapshot,
} from "../queue-plan";
import { VALID_PRIORITIES } from "../lib/board-priority";

/**
 * Queue planner — the loop's scheduling contract (issue #2181, PRD #2180).
 *
 * `/process-gh-issues` used to derive its batch by having a model read ~150
 * lines of prose and hand-roll a `jq` query every pass. That layer's failures
 * are SILENT and PLAUSIBLE: a wrong batch looks exactly like a right one, and
 * the documented `index("bug")` trap inverted the bug priority across half the
 * queue while skipping five older bugs — with nothing red anywhere.
 *
 * So every test here asserts an externally observable DECISION — the exact
 * batch, in the exact order, with the exact skips — never an intermediate such
 * as a comparator's return value. The fixture set is the incident list: each
 * shape below is a failure the loop actually paid for.
 */

const FIXTURES = path.resolve(__dirname, "fixtures", "queue");

/** The real `gh issue list` payload, captured 2026-08-04. Its job is shape
 *  compatibility: if the CLI's response changes, a test breaks instead of the
 *  loop. */
const LIVE_QUEUE = JSON.parse(
    fs.readFileSync(path.join(FIXTURES, "live-queue.json"), "utf8")
) as QueueIssue[];

const NOW = "2026-08-04T12:00:00Z";

const CONFIG: PlanConfig = {
    batchCap: 4,
    staleClaimHours: 24,
    defaultImplModel: "sonnet",
    now: NOW,
};

// ─────────────────────────────────────────────────────────────────────────────
// Fixture builders.
//
// These synthesize the incident shapes. They are tied to reality by
// `matches the real gh payload shape` below — a synthetic fixture that has
// drifted from the CLI's actual response tests nothing.
// ─────────────────────────────────────────────────────────────────────────────

function issue(
    number: number,
    opts: {
        title?: string;
        labels?: string[];
        parent?: number | null;
        /** The parent's lifecycle — OPEN unless a case is about an orphan or a
         *  dead umbrella's band (issue #4105). */
        parentState?: "OPEN" | "CLOSED";
        assignees?: string[];
        updatedAt?: string;
    } = {}
): QueueIssue {
    return {
        number,
        title: opts.title ?? `issue ${number}`,
        labels: (opts.labels ?? ["enhancement", "ready-for-agent"]).map(
            (name) => ({
                id: `LA_${name}`,
                name,
                description: "",
                color: "ffffff",
            })
        ),
        parent:
            opts.parent == null
                ? null
                : {
                      id: `I_${opts.parent}`,
                      number: opts.parent,
                      state: opts.parentState ?? "OPEN",
                      title: `parent ${opts.parent}`,
                      url: `https://example.invalid/${opts.parent}`,
                  },
        assignees: (opts.assignees ?? []).map((login) => ({ login })),
        updatedAt: opts.updatedAt ?? NOW,
    };
}

/**
 * A realistic issue body.
 *
 * It carries acceptance criteria and a full prose paragraph because the planner
 * now runs `lintIssue` before admitting (issue #2188), and a stub body is
 * itself a blocking finding — as it should be: an issue with no spec wastes a
 * full implement + review cycle. A fixture that would be rejected in production
 * is not a fixture, it is a different scenario.
 */
function body(opts: {
    targetFiles?: string[] | null;
    blockedBy?: number[];
    prose?: string;
}): string {
    const parts = [
        "## What to build",
        "",
        opts.prose ??
            "Some behaviour the loop needs, described at enough length that the body is a spec rather than a title repeated twice.",
        "",
        "## Acceptance criteria",
        "",
        "- [ ] the behaviour above works end to end",
        "- [ ] a test covers it and has been proven to fail",
        "",
    ];
    if (opts.blockedBy?.length) {
        parts.push("## Blocked by", "");
        for (const n of opts.blockedBy) parts.push(`- #${n}`);
        parts.push("");
    }
    if (opts.targetFiles !== null) {
        parts.push("## Target files", "");
        for (const f of opts.targetFiles ?? ["src/default.ts"])
            parts.push(`- \`${f}\``);
    }
    return parts.join("\n");
}

/** A port backed by in-memory maps, counting round-trips — the planner's call
 *  count is part of its contract (two-stage selection).
 *
 *  `nativeCalls` is counted separately from `calls` on purpose (issue #3794):
 *  the native blocked-by read is its own REST round-trip with no bulk form, so
 *  folding it into the `issueDetail` tally would hide a regression in either
 *  one behind the other's number. */
function makePort(
    details: Record<
        number,
        Partial<IssueDetail> & { body?: string; nativeBlockedBy?: number[] }
    >,
    openPr: number[] = [],
    priority: Record<number, BoardPriority> = {}
): QueuePort & { calls: number[]; nativeCalls: number[] } {
    const calls: number[] = [];
    const nativeCalls: number[] = [];
    return {
        calls,
        nativeCalls,
        issuesWithOpenPr: openPr,
        priority,
        issueDetail(number: number): IssueDetail {
            calls.push(number);
            const d = details[number];
            if (!d) throw new Error(`no fixture detail for #${number}`);
            return {
                state: d.state ?? "OPEN",
                stateReason: d.stateReason ?? null,
                labels: d.labels ?? ["enhancement", "ready-for-agent"],
                body: d.body ?? "",
            };
        },
        nativeBlockedBy(number: number): number[] {
            nativeCalls.push(number);
            return details[number]?.nativeBlockedBy ?? [];
        },
    };
}

const numbers = (plan: BatchPlan) => plan.batch.map((b) => b.number);
const deferredNumbers = (plan: BatchPlan) => plan.deferred.map((d) => d.number);

describe("queue planner — fixture shape (issue #2181)", () => {
    it("matches the real gh payload shape", () => {
        const real = LIVE_QUEUE[0];
        const synthetic = issue(1, { parent: 2 });
        // Every key the real payload carries must exist on the builder, or the
        // synthetic fixtures below are testing a shape the CLI never returns.
        for (const key of Object.keys(real)) {
            expect(synthetic).toHaveProperty(key);
        }
        for (const key of Object.keys(real.labels[0] ?? {})) {
            expect(synthetic.labels[0]).toHaveProperty(key);
        }
        const realParent = LIVE_QUEUE.find((i) => i.parent != null)!.parent!;
        for (const key of Object.keys(realParent)) {
            expect(synthetic.parent).toHaveProperty(key);
        }
    });

    it("plans the real captured queue without throwing, and resolves a model for every admitted issue", () => {
        const details: Record<number, { body: string }> = {};
        for (const i of LIVE_QUEUE)
            details[i.number] = { body: body({ targetFiles: null }) };
        const plan = planBatch(LIVE_QUEUE, CONFIG, makePort(details));

        expect(plan.batch.length).toBeGreaterThan(0);
        expect(plan.batch.length).toBeLessThanOrEqual(CONFIG.batchCap);
        for (const admitted of plan.batch) {
            expect(admitted.model).toBeTruthy();
        }
        // The plan must survive the wire — the CLI prints it as JSON.
        expect(() => JSON.stringify(plan)).not.toThrow();
    });
});

describe("queue planner — priority (issue #2181)", () => {
    it("puts bugs first even when `bug` is the FIRST label (the falsy-index regression)", () => {
        // The jq trap: `index("bug")` returns position 0 for a first-position
        // label, and 0 is falsy — so "bug is first" classified identically to
        // "no bug label at all". Observed 2026-08-04: inverted the key on half
        // the queue and silently skipped five older bugs.
        const issues = [
            issue(10, { labels: ["enhancement", "ready-for-agent"] }),
            issue(20, { labels: ["bug", "ready-for-agent"] }), // bug FIRST
            issue(30, { labels: ["ready-for-agent", "bug"] }), // bug LAST
        ];
        const details = {
            10: { body: body({ targetFiles: ["src/a.ts"] }) },
            20: { body: body({ targetFiles: ["src/b.ts"] }) },
            30: { body: body({ targetFiles: ["src/c.ts"] }) },
        };
        const plan = planBatch(issues, CONFIG, makePort(details));
        expect(numbers(plan)).toEqual([20, 30, 10]);
    });

    it("sorts by lineage (parent number), so an old umbrella's children do not starve behind the queue", () => {
        const issues = [
            issue(500, { parent: null }), // standalone, older than the child
            issue(900, { parent: 100 }), // child of a much older PRD
            issue(600, { parent: null }),
        ];
        const details = {
            500: { body: body({ targetFiles: ["src/a.ts"] }) },
            600: { body: body({ targetFiles: ["src/b.ts"] }) },
            900: { body: body({ targetFiles: ["src/c.ts"] }) },
        };
        const plan = planBatch(issues, CONFIG, makePort(details));
        expect(numbers(plan)).toEqual([900, 500, 600]);
    });

    it("sorts a slice with no parent edge on its own number — graceful degradation, not an error", () => {
        const issues = [
            issue(900, { parent: null }),
            issue(800, { parent: null }),
        ];
        const details = {
            800: { body: body({ targetFiles: ["src/a.ts"] }) },
            900: { body: body({ targetFiles: ["src/b.ts"] }) },
        };
        const plan = planBatch(issues, CONFIG, makePort(details));
        expect(numbers(plan)).toEqual([800, 900]);
    });
});

/**
 * The board's `Priority` field — the maintainer's live override.
 *
 * The keys below it (bug, lineage, number) are DEFAULTS: reasonable guesses for
 * the issues nobody has ruled on, which is nearly all of them. Priority is the
 * one input whose criteria change week to week, so it is the zeroth key and it
 * beats every default, `bug` included. These tests pin that ordering, because
 * "a P2 sorted above a bug" reads like a regression to anyone who does not know
 * it is the entire point.
 */
describe("priority axis — the rank table and its sentinel (issue #4051)", () => {
    // The vocabulary lives in two modules and BOTH have to agree: the union +
    // rank table the comparator reads (`lib/queue-plan.ts`) and the set the
    // board reader accepts (`lib/board-priority.ts`). A value the board can
    // hold but the reader rejects is a NON-rate-limit failure, and those
    // hard-stop every session on the machine (issue #2520).

    it("ranks P3 strictly ABOVE unprioritized — the sentinel-collision guard", () => {
        // `UNPRIORITIZED` is "one past the last named rank" written as a
        // number. Leave it at 3 while `P3: 3` joins the table and this is the
        // ONLY thing that notices: the comparator returns 0 for a pair the
        // whole axis exists to separate, and no other test goes red.
        expect(priorityRank("P3")).toBeLessThan(priorityRank(null));
        expect(priorityRank("P3")).toBeLessThan(priorityRank(undefined));
        expect(UNPRIORITIZED).toBe(priorityRank("P3") + 1);
    });

    it("orders the whole axis strictly: P0 < P1 < P2 < P3 < unprioritized", () => {
        const ranks = [
            priorityRank("P0"),
            priorityRank("P1"),
            priorityRank("P2"),
            priorityRank("P3"),
            priorityRank(null),
        ];
        for (let i = 1; i < ranks.length; i++) {
            expect(ranks[i - 1]).toBeLessThan(ranks[i]);
        }
    });

    it("gives every accepted board value a rank — no value can reach the comparator as undefined", () => {
        for (const p of VALID_PRIORITIES) {
            expect(Number.isInteger(priorityRank(p))).toBe(true);
            expect(priorityRank(p)).toBeLessThan(UNPRIORITIZED);
        }
    });
});

describe("priority axis — the parent PRD governs the band (issue #3212, issue #4051, issue #4371)", () => {
    const P3_CHILD = {
        number: 20,
        parent: { number: 100, state: "OPEN" as const },
    };

    /**
     * The band, AND that every value the case names is a RANKED one.
     *
     * The label alone does not discriminate (PR #4059 review, finding 4): a
     * `P3` missing from `PRIORITY_RANK` ranks `undefined`, and a band rule
     * that consults the rank table can fall through to a branch that returns
     * the expected LABEL anyway while the comparator it feeds has already
     * stopped ordering. Asserting the rank keeps the table and its sentinel
     * inside the assertion whatever the rule's shape: `undefined < 4` is red,
     * and so is a `P3` that collides with unprioritized.
     */
    function expectBand(
        priority: Record<number, BoardPriority>,
        expected: BoardPriority
    ): void {
        expect(effectivePriority(P3_CHILD, priority)).toBe(expected);
        for (const p of Object.values(priority)) {
            expect(priorityRank(p)).toBeLessThan(UNPRIORITIZED);
        }
    }

    it("lifts a P3 child of a P1 parent into the P1 band", () => {
        expectBand({ 100: "P1", 20: "P3" }, "P1");
    });

    it("DEMOTES a P1 child of a P3 parent — the parent governs (issue #4371)", () => {
        // The reversal. A per-slice `Priority` is set once at filing time and
        // rots there; the umbrella is the row a maintainer re-reads. Taking
        // the stronger of the two turned every stale child value into a
        // board-wide override nobody ruled on again.
        expectBand({ 100: "P3", 20: "P1" }, "P3");
    });

    it("keeps a P3 child of a P3 parent in the P3 band, NOT unprioritized", () => {
        expectBand({ 100: "P3", 20: "P3" }, "P3");
    });

    it("degrades to the child's own P3 when the parent is not on the board", () => {
        expectBand({ 20: "P3" }, "P3");
    });

    it("inherits P3 from the parent when the child itself has no value", () => {
        expectBand({ 100: "P3" }, "P3");
    });

    it("reports the band as inherited only when the parent carries a value", () => {
        // The key that puts a standalone ahead of a slice in the same band.
        // An unprioritised umbrella governs nothing, so its children compete
        // as standalones — the same degradation the band itself makes.
        expect(bandIsInherited(P3_CHILD, { 100: "P0", 20: "P1" })).toBe(true);
        expect(bandIsInherited(P3_CHILD, { 20: "P1" })).toBe(false);
        expect(bandIsInherited({ number: 20 }, { 20: "P1" })).toBe(false);
        expect(
            bandIsInherited({ number: 20, parent: null }, { 20: "P1" })
        ).toBe(false);
    });

    // ── A CLOSED parent governs nothing (issue #4105) ───────────────────────
    //
    // `gh issue list --json parent` returns the parent whether it is open or
    // closed, and the board map keeps carrying a closed umbrella's value. So
    // an orphan under a dead P0 epic went on competing in the P0 band — and
    // since issue #4371 made the parent GOVERN, its own value could no longer
    // outrank the corpse.
    const DEAD_PARENT = {
        number: 20,
        parent: { number: 100, state: "CLOSED" as const },
    };

    it("degrades the band to the child's own value when the parent is CLOSED", () => {
        expect(effectivePriority(DEAD_PARENT, { 100: "P0", 20: "P3" })).toBe(
            "P3"
        );
    });

    it("does not LIFT a child into a closed parent's band", () => {
        // The symmetric half: with no value of its own, a child of a dead P0
        // umbrella is unprioritized, not P0.
        expect(effectivePriority(DEAD_PARENT, { 100: "P0" })).toBe(null);
        expect(
            priorityRank(effectivePriority(DEAD_PARENT, { 100: "P0" }))
        ).toBe(UNPRIORITIZED);
    });

    it("does not DEMOTE a child into a closed parent's weaker band", () => {
        // Demotion is the live-umbrella rule (issue #4371) and it must not
        // survive the umbrella: a P0 child of a closed P3 tracker competes as
        // a P0.
        expect(effectivePriority(DEAD_PARENT, { 100: "P3", 20: "P0" })).toBe(
            "P0"
        );
    });

    it("reports a closed parent's band as NOT inherited — the child competes as a standalone", () => {
        expect(bandIsInherited(DEAD_PARENT, { 100: "P0", 20: "P3" })).toBe(
            false
        );
    });
});

describe("queue planner — orphaned sub-issues (issue #4105)", () => {
    /**
     * An open child of a parent closed as `not planned` is ABANDONED work.
     *
     * The shape used to be ambiguous — `/audit-tracker` wired every survivor
     * slice to its tracker and then closed the tracker as `not planned`, so
     * "open child under a NOT_PLANNED parent" meant either a live slice or
     * dead work, and nothing could tell them apart. Phase 7 now keeps a
     * tracker with live children OPEN as a retired umbrella, which is what
     * makes this refusal safe.
     *
     * The case that paid for it: issue #3016 was `ready-for-agent`, on the
     * board, and obsolete — a session picked it, read it, and closed it
     * instead of implementing it.
     */
    const ORPHAN_BODY = body({ targetFiles: ["scripts/a.ts"] });

    it("refuses an issue whose parent is closed as `not planned`, naming the parent", () => {
        const plan = planBatch(
            [issue(200, { parent: 100, parentState: "CLOSED" })],
            CONFIG,
            makePort({
                200: { body: ORPHAN_BODY },
                100: { state: "CLOSED", stateReason: "NOT_PLANNED" },
            })
        );
        expect(numbers(plan)).toEqual([]);
        expect(plan.skipped).toContainEqual(
            expect.objectContaining({ number: 200, action: "close-orphan" })
        );
        expect(plan.skipped[0].reason).toContain("#100");
    });

    it("admits an issue whose parent closed as COMPLETED — a discharged umbrella is not abandonment", () => {
        // The direction that must never flip: closing a child because its
        // umbrella was marked done destroys live work over a mis-picked close
        // reason. `NOT_PLANNED` is the only reason a human picks to DROP work.
        const plan = planBatch(
            [issue(200, { parent: 100, parentState: "CLOSED" })],
            CONFIG,
            makePort({
                200: { body: ORPHAN_BODY },
                100: { state: "CLOSED", stateReason: "COMPLETED" },
            })
        );
        expect(numbers(plan)).toEqual([200]);
    });

    it("admits an issue under an OPEN parent without paying a round-trip to look at it", () => {
        // The Stage-1 list already says the parent is OPEN, and an open parent
        // can never be abandoned. Resolving it anyway would add one detail
        // fetch per candidate to every pass — two-stage selection's whole
        // point is that the queue's cost is the batch's, not the queue's.
        const port = makePort({ 200: { body: ORPHAN_BODY } });
        const plan = planBatch([issue(200, { parent: 100 })], CONFIG, port);
        expect(numbers(plan)).toEqual([200]);
        expect(port.calls).not.toContain(100);
    });

    it("skips the orphan and keeps planning — the next candidate is admitted", () => {
        // A refusal that aborted the pass would let one abandoned issue at the
        // head of the queue wedge the loop shut.
        const plan = planBatch(
            [
                issue(200, { parent: 100, parentState: "CLOSED" }),
                issue(201, {}),
            ],
            CONFIG,
            makePort({
                200: { body: ORPHAN_BODY },
                201: { body: body({ targetFiles: ["scripts/b.ts"] }) },
                100: { state: "CLOSED", stateReason: "NOT_PLANNED" },
            })
        );
        expect(numbers(plan)).toEqual([201]);
        expect(plan.skipped).toContainEqual(
            expect.objectContaining({ number: 200, action: "close-orphan" })
        );
    });

    it("never fetches an orphan's own body — the refusal comes before the spec read", () => {
        // The refusal is decided on lineage alone, so it costs the parent
        // resolution and nothing else. A whole abandoned epic at the head of
        // the queue must not make every pass pay a body fetch per dead child.
        const port = makePort({
            200: { body: ORPHAN_BODY },
            201: { body: ORPHAN_BODY },
            100: { state: "CLOSED", stateReason: "NOT_PLANNED" },
        });
        const plan = planBatch(
            [200, 201].map((n) =>
                issue(n, { parent: 100, parentState: "CLOSED" })
            ),
            CONFIG,
            port
        );
        expect(plan.skipped.map((sk) => sk.number)).toEqual([200, 201]);
        expect(port.calls).toEqual([100, 100]);
    });
});

describe("queue planner — board priority (GitHub Project `Priority` field)", () => {
    const disjoint = (...ns: number[]) =>
        Object.fromEntries(
            ns.map((n) => [
                n,
                { body: body({ targetFiles: [`src/f${n}.ts`] }) },
            ])
        );

    it("lifts prioritized issues above everything unprioritized, ordered P0 → P1 → P2", () => {
        const issues = [issue(10), issue(20), issue(30), issue(40), issue(50)];
        const plan = planBatch(
            issues,
            { ...CONFIG, batchCap: 5 },
            makePort(disjoint(10, 20, 30, 40, 50), [], {
                50: "P0",
                30: "P1",
                40: "P2",
            })
        );
        expect(numbers(plan)).toEqual([50, 30, 40, 10, 20]);
    });

    it("sorts a P3 issue below P2 and still ABOVE anything unprioritized (issue #4051)", () => {
        // The comparator, not `priorityRank` in isolation: #60 is ruled-on
        // and last, #10/#20 were never looked at. Collapse the two onto one
        // rank and this order becomes the lineage tie-break's, not the
        // board's.
        const issues = [issue(10), issue(20), issue(40), issue(50), issue(60)];
        const plan = planBatch(
            issues,
            { ...CONFIG, batchCap: 5 },
            makePort(disjoint(10, 20, 40, 50, 60), [], {
                50: "P0",
                40: "P2",
                60: "P3",
            })
        );
        expect(numbers(plan)).toEqual([50, 40, 60, 10, 20]);
    });

    it("puts a P2 above an unprioritized BUG — the human override outranks the default", () => {
        // The whole reason the field exists. If this inverts, the board is
        // decorative: the maintainer sets a priority and the loop ignores it in
        // favour of a heuristic that has never seen this week's context.
        const issues = [
            issue(10, { labels: ["bug", "ready-for-agent"] }),
            issue(20, { labels: ["enhancement", "ready-for-agent"] }),
        ];
        const plan = planBatch(
            issues,
            CONFIG,
            makePort(disjoint(10, 20), [], { 20: "P2" })
        );
        expect(numbers(plan)).toEqual([20, 10]);
    });

    it("leaves the existing bug → lineage → number order intact BELOW the prioritized ones", () => {
        const issues = [
            issue(500, { parent: null }),
            issue(900, { parent: 100 }), // child of an old PRD
            issue(600, { labels: ["bug", "ready-for-agent"] }),
            issue(700, { parent: null }),
        ];
        const plan = planBatch(
            issues,
            CONFIG,
            makePort(disjoint(500, 600, 700, 900), [], { 700: "P1" })
        );
        // 700 jumps on priority; the rest keep bug-first, then oldest lineage.
        expect(numbers(plan)).toEqual([700, 600, 900, 500]);
    });

    it("treats 'on the board with no Priority set' exactly like 'not on the board'", () => {
        // A board where only the urgent few carry a value is the intended
        // steady state. If the planner distinguished the two, adding an issue
        // to the board would silently reorder it.
        const issues = [issue(10), issue(20)];
        const onBoardNoValue = planBatch(
            issues,
            CONFIG,
            makePort(disjoint(10, 20), [], {})
        );
        expect(numbers(onBoardNoValue)).toEqual([10, 20]);
    });

    it("echoes the priority on the admitted issue, and omits the key when there is none", () => {
        // The plan must say WHY an issue jumped. An unexplained reordering
        // reads as a planner bug and gets "fixed".
        const plan = planBatch(
            [issue(10), issue(20)],
            CONFIG,
            makePort(disjoint(10, 20), [], { 20: "P0" })
        );
        expect(plan.batch[0]).toMatchObject({ number: 20, priority: "P0" });
        expect(plan.batch[1]).not.toHaveProperty("priority");
    });
});

describe("queue planner — the PRD-governed priority band (issue #3212, issue #4371)", () => {
    const disjoint = (...ns: number[]) =>
        Object.fromEntries(
            ns.map((n) => [
                n,
                { body: body({ targetFiles: [`src/f${n}.ts`] }) },
            ])
        );

    it("clears every child of a P0 PRD before the P1 band opens", () => {
        // The rule's whole point. #20 is a P1 slice of a P0 umbrella; #30 is a
        // standalone P1. Without inheritance they tie on priority and #20 —
        // the thing standing between a P0 epic and its close — loses the
        // lineage tie-break to nothing in particular.
        const issues = [
            issue(30), // standalone P1
            issue(20, { parent: 100 }), // P1 slice of P0 PRD #100
        ];
        const plan = planBatch(
            issues,
            { ...CONFIG, batchCap: 5 },
            makePort(disjoint(20, 30), [], { 100: "P0", 20: "P1", 30: "P1" })
        );
        expect(numbers(plan)).toEqual([20, 30]);
    });

    it("orders INSIDE the band: standalone first, then the slices by their own priority", () => {
        // The maintainer's enumeration (issue #4371), read off one batch:
        // no PRD + P0, then PRD P0 + P0, then PRD P0 + anything weaker.
        const issues = [
            issue(20, { parent: 100 }), // P1 slice of P0 PRD
            issue(30, { parent: 100 }), // unprioritized slice of the same PRD
            issue(40), // standalone P0
            issue(50, { parent: 100 }), // P0 slice of the same PRD
        ];
        const plan = planBatch(
            issues,
            { ...CONFIG, batchCap: 5 },
            makePort(disjoint(20, 30, 40, 50), [], {
                100: "P0",
                20: "P1",
                40: "P0",
                50: "P0",
            })
        );
        // #40 leads on standalone-before-slice, not on the lineage tie-break:
        // its band is its own, #50's is the umbrella's. Then the slices by
        // own priority — P0, P1, unprioritized.
        expect(numbers(plan)).toEqual([40, 50, 20, 30]);
    });

    it("puts a standalone P0 ahead of a P0 PRD's P0 slice, whatever the lineage says", () => {
        // The discriminating pair for the standalone key: the slice's parent
        // is #10, OLDER than the standalone #40, so the lineage tie-break
        // would hand it the lead. `P0` on an issue with no umbrella points at
        // that issue and nothing else; a P0 slice is one of several ways into
        // the same epic.
        const issues = [issue(50, { parent: 10 }), issue(40)];
        const plan = planBatch(
            issues,
            { ...CONFIG, batchCap: 5 },
            makePort(disjoint(40, 50), [], { 10: "P0", 50: "P0", 40: "P0" })
        );
        expect(numbers(plan)).toEqual([40, 50]);
    });

    it("DEMOTES: a P0 child of a P2 umbrella competes in the P2 band (issue #4371)", () => {
        // The bug that filed issue #4371, in the small: the child's `P0` is a
        // per-slice value nobody re-reads, the umbrella's `P2` is the ruling
        // that gets maintained, and under "the stronger wins" the stale value
        // was jumping the whole queue.
        const issues = [issue(20, { parent: 100 }), issue(30)];
        const plan = planBatch(
            issues,
            { ...CONFIG, batchCap: 5 },
            makePort(disjoint(20, 30), [], { 100: "P2", 20: "P0", 30: "P1" })
        );
        expect(numbers(plan)).toEqual([30, 20]);
    });

    it("picks the unprioritized slice of a P0 umbrella over a mis-marked P0 under a P1 PRD", () => {
        // The reported shape, verbatim (issue #4371): the loop was taking #20
        // — hand-marked P0, correctly filed under a P1 PRD — ahead of #30,
        // which carries no value of its own but blocks a P0 umbrella's close.
        const issues = [issue(20, { parent: 100 }), issue(30, { parent: 200 })];
        const plan = planBatch(
            issues,
            { ...CONFIG, batchCap: 5 },
            makePort(disjoint(20, 30), [], { 100: "P1", 200: "P0", 20: "P0" })
        );
        expect(numbers(plan)).toEqual([30, 20]);
    });

    it("degrades to the child's own priority when the parent is not on the board", () => {
        // Most parents carry no Priority. Inheritance must be a no-op there,
        // not a demotion of every child of an unprioritized umbrella.
        const issues = [issue(20, { parent: 100 }), issue(30)];
        const plan = planBatch(
            issues,
            { ...CONFIG, batchCap: 5 },
            makePort(disjoint(20, 30), [], { 20: "P1" })
        );
        expect(numbers(plan)).toEqual([20, 30]);
    });

    it("keeps bug-first BELOW all three priority keys", () => {
        // The band, the standalone key and own priority are the maintainer's;
        // `bug` is the default for what nobody ruled on. A P1 slice of a P0
        // PRD outranks a standalone P1 bug, and inside the band the bug still
        // leads.
        const issues = [
            issue(30, { labels: ["bug", "ready-for-agent"] }), // standalone P1 bug
            issue(20, { parent: 100 }), // P1 slice of a P0 PRD
            issue(40, { parent: 100, labels: ["bug", "ready-for-agent"] }), // P1 bug slice
        ];
        const plan = planBatch(
            issues,
            { ...CONFIG, batchCap: 5 },
            makePort(disjoint(20, 30, 40), [], {
                100: "P0",
                20: "P1",
                30: "P1",
                40: "P1",
            })
        );
        expect(numbers(plan)).toEqual([40, 20, 30]);
    });

    it("echoes `priorityBand` only when the parent MOVED the issue off its own value", () => {
        // Present means "this did not compete on its own priority, here is the
        // band it competed in". Absent means the two agree and there is
        // nothing to explain — echoing it always would make the interesting
        // case invisible.
        const plan = planBatch(
            [issue(20, { parent: 100 }), issue(30)],
            { ...CONFIG, batchCap: 5 },
            makePort(disjoint(20, 30), [], { 100: "P0", 20: "P1", 30: "P1" })
        );
        expect(plan.batch[0]).toMatchObject({
            number: 20,
            priority: "P1",
            priorityBand: "P0",
        });
        expect(plan.batch[1]).not.toHaveProperty("priorityBand");
    });

    it("echoes `priorityBand` on a DEMOTION too — the reading that most needs it (issue #4371)", () => {
        // A P0 slice planned behind a P1 standalone reads as a planner bug
        // until the band is on the row beside it. Under the lift-only echo
        // this row said `priority: P0` and nothing else.
        const plan = planBatch(
            [issue(20, { parent: 100 }), issue(30)],
            { ...CONFIG, batchCap: 5 },
            makePort(disjoint(20, 30), [], { 100: "P2", 20: "P0", 30: "P1" })
        );
        expect(plan.batch[0]).toMatchObject({ number: 30, priority: "P1" });
        expect(plan.batch[0]).not.toHaveProperty("priorityBand");
        expect(plan.batch[1]).toMatchObject({
            number: 20,
            priority: "P0",
            priorityBand: "P2",
        });
    });
});

describe("queue planner — eligibility (issue #2181)", () => {
    it("skips a `prd`-labelled umbrella and demands the stray ready-for-agent label be stripped", () => {
        // A PRD carrying ready-for-agent is a data defect: the loop skips it on
        // every pass forever AND it permanently falsifies the stop condition
        // ("no unclaimed ready-for-agent issues"), because it is never claimed.
        const issues = [
            issue(100, { labels: ["prd", "ready-for-agent"] }),
            issue(200, {}),
        ];
        const details = { 200: { body: body({ targetFiles: ["src/a.ts"] }) } };
        const plan = planBatch(issues, CONFIG, makePort(details));

        expect(numbers(plan)).toEqual([200]);
        expect(plan.skipped).toContainEqual(
            expect.objectContaining({ number: 100, action: "strip-ready" })
        );
    });

    it("leaves an issue claimed by another session alone, and does not call it stale while it is fresh", () => {
        const issues = [
            issue(100, {
                labels: ["ready-for-agent", "in-progress"],
                updatedAt: NOW,
            }),
            issue(200, {}),
        ];
        const details = { 200: { body: body({ targetFiles: ["src/a.ts"] }) } };
        const plan = planBatch(issues, CONFIG, makePort(details));

        expect(numbers(plan)).toEqual([200]);
        expect(plan.staleClaims).toEqual([]);
        expect(deferredNumbers(plan)).toContain(100);
    });

    it("reports a claim past the stale threshold with no open PR", () => {
        const issues = [
            issue(100, {
                labels: ["ready-for-agent", "in-progress"],
                updatedAt: "2026-08-01T12:00:00Z", // 3 days old
            }),
        ];
        const plan = planBatch(issues, CONFIG, makePort({}));
        expect(plan.staleClaims).toEqual([100]);
    });

    it("does not report a stale-looking claim that has an open PR — the PR is the liveness signal", () => {
        const issues = [
            issue(100, {
                labels: ["ready-for-agent", "in-progress"],
                updatedAt: "2026-08-01T12:00:00Z",
            }),
        ];
        const plan = planBatch(issues, CONFIG, makePort({}, [100]));
        expect(plan.staleClaims).toEqual([]);
    });

    it("reports the LIVE claims separately from the stale ones — the session cap's input (issue #3775)", () => {
        // The complement of `staleClaims` within the claimed set, computed
        // once, here. The wrapper's first cut re-derived it from the raw
        // labels and had no way to know an umbrella claim was already skipped.
        const issues = [
            issue(100, {
                labels: ["ready-for-agent", "in-progress"],
                updatedAt: NOW,
            }),
            issue(150, {
                labels: ["ready-for-agent", "in-progress"],
                updatedAt: "2026-08-01T12:00:00Z", // stale: nobody is on it
            }),
            issue(175, {
                labels: ["ready-for-agent", "in-progress", "prd"],
                updatedAt: NOW,
            }),
            issue(200, {}),
        ];
        const details = { 200: { body: body({ targetFiles: ["src/a.ts"] }) } };
        const plan = planBatch(issues, CONFIG, makePort(details));

        expect(plan.activeClaims).toEqual([100]);
        expect(plan.staleClaims).toEqual([150]);
        // An umbrella is skipped BEFORE the claim branch is reached, so it is
        // neither live nor stale — and must not hold a session slot.
        expect(plan.skipped.map((sk) => sk.number)).toContain(175);
    });

    it("counts a stale-looking claim with an open PR as LIVE — the PR is the liveness signal", () => {
        const issues = [
            issue(100, {
                labels: ["ready-for-agent", "in-progress"],
                updatedAt: "2026-08-01T12:00:00Z",
            }),
        ];
        const plan = planBatch(issues, CONFIG, makePort({}, [100]));
        expect(plan.activeClaims).toEqual([100]);
        expect(plan.staleClaims).toEqual([]);
    });

    it("leaves an assigned issue out of the batch", () => {
        const issues = [issue(100, { assignees: ["someone"] }), issue(200, {})];
        const details = { 200: { body: body({ targetFiles: ["src/a.ts"] }) } };
        const plan = planBatch(issues, CONFIG, makePort(details));
        expect(numbers(plan)).toEqual([200]);
    });
});

describe("queue planner — unmergeable work (issue #2181)", () => {
    it("refuses CI-config work: pushing it needs an OAuth scope only an interactive refresh grants", () => {
        const issues = [issue(100, {}), issue(200, {})];
        const details = {
            100: {
                body: body({ targetFiles: [".github/workflows/test.yml"] }),
            },
            200: { body: body({ targetFiles: ["src/a.ts"] }) },
        };
        const plan = planBatch(issues, CONFIG, makePort(details));

        expect(numbers(plan)).toEqual([200]);
        expect(plan.skipped).toContainEqual(
            expect.objectContaining({ number: 100, action: "relabel-human" })
        );
    });

    it("refuses work whose files live outside the repository — no PR can carry it", () => {
        const issues = [issue(100, {}), issue(200, {})];
        const details = {
            100: {
                body: body({ targetFiles: ["~/.claude/skills/foo/SKILL.md"] }),
            },
            200: { body: body({ targetFiles: ["src/a.ts"] }) },
        };
        const plan = planBatch(issues, CONFIG, makePort(details));

        expect(numbers(plan)).toEqual([200]);
        expect(plan.skipped).toContainEqual(
            expect.objectContaining({ number: 100, action: "relabel-human" })
        );
    });
});

describe("queue planner — a PR blocker's state (issue #8257)", () => {
    // `gh issue view` answers for a pull request too: its state is OPEN,
    // CLOSED (unmerged) or MERGED.
    const dependent = (raw: string) => {
        const details = {
            100: {
                body: body({ targetFiles: ["src/a.ts"], blockedBy: [999] }),
            },
            999: { state: blockerState(raw), body: "" },
        };
        return planBatch([issue(100, {})], CONFIG, makePort(details));
    };

    it("a merged PR is no open blocker", () => {
        expect(blockerState("MERGED")).toBe("CLOSED");
        expect(numbers(dependent("MERGED"))).toEqual([100]);
    });

    it("an open issue or open PR still blocks", () => {
        expect(blockerState("OPEN")).toBe("OPEN");
        expect(deferredNumbers(dependent("OPEN"))).toEqual([100]);
    });

    it("a closed issue or closed-unmerged PR does not block", () => {
        expect(blockerState("CLOSED")).toBe("CLOSED");
        expect(numbers(dependent("CLOSED"))).toEqual([100]);
    });

    it("an unknown state fails closed: still blocks", () => {
        expect(blockerState("DRAFT")).toBe("OPEN");
        expect(blockerState("")).toBe("OPEN");
        expect(deferredNumbers(dependent("DRAFT"))).toEqual([100]);
    });
});

describe("queue planner — dependencies (issue #2181)", () => {
    it("defers an issue blocked by an open ticket, naming the blocker", () => {
        const issues = [issue(100, {}), issue(200, {})];
        const details = {
            100: {
                body: body({
                    targetFiles: ["src/a.ts"],
                    blockedBy: [999],
                }),
            },
            200: { body: body({ targetFiles: ["src/b.ts"] }) },
            999: { state: "OPEN" as const, body: "" },
        };
        const plan = planBatch(issues, CONFIG, makePort(details));

        expect(numbers(plan)).toEqual([200]);
        expect(plan.deferred).toContainEqual(
            expect.objectContaining({ number: 100, conflictsWith: 999 })
        );
    });

    it("admits an issue whose blocker is closed", () => {
        const issues = [issue(100, {})];
        const details = {
            100: {
                body: body({ targetFiles: ["src/a.ts"], blockedBy: [999] }),
            },
            999: { state: "CLOSED" as const, body: "" },
        };
        const plan = planBatch(issues, CONFIG, makePort(details));
        expect(numbers(plan)).toEqual([100]);
    });

    it("reads a prose dependency keyword, not only the Blocked-by section", () => {
        const issues = [issue(100, {})];
        const details = {
            100: {
                body: body({
                    targetFiles: ["src/a.ts"],
                    prose: "This one depends on #999 landing first.",
                }),
            },
            999: { state: "OPEN" as const, body: "" },
        };
        const plan = planBatch(issues, CONFIG, makePort(details));
        expect(numbers(plan)).toEqual([]);
        expect(deferredNumbers(plan)).toEqual([100]);
    });

    it("ignores a self-reference — an issue that blocks itself would starve forever", () => {
        // Silent starvation: the planner would ask the port for its own state,
        // get OPEN, and defer the issue on every pass for the rest of time.
        const issues = [issue(100, {})];
        const details = {
            100: {
                body: body({
                    targetFiles: ["src/a.ts"],
                    prose: "Supersedes the cleanup left over after #100.",
                }),
            },
        };
        const plan = planBatch(issues, CONFIG, makePort(details));
        expect(numbers(plan)).toEqual([100]);
    });

    it("does not mistake the Parent reference for a dependency", () => {
        const issues = [issue(100, { parent: 50 })];
        const details = {
            100: {
                body: `## Parent\n\n#50\n\n${body({ targetFiles: ["src/a.ts"] })}`,
            },
        };
        const plan = planBatch(issues, CONFIG, makePort(details));
        expect(numbers(plan)).toEqual([100]);
    });

    it("defers on a NATIVE-only edge to an open issue (issue #3794)", () => {
        // The regression this closes: the dependency lived only in GitHub's
        // dependency graph, the planner read only the body, so it admitted the
        // issue and the session bounced off an unmerged prerequisite.
        const issues = [issue(100, {}), issue(200, {})];
        const details = {
            100: {
                body: body({ targetFiles: ["src/a.ts"] }),
                nativeBlockedBy: [999],
            },
            200: { body: body({ targetFiles: ["src/b.ts"] }) },
            999: { state: "OPEN" as const, body: "" },
        };
        const port = makePort(details);
        const plan = planBatch(issues, CONFIG, port);

        expect(numbers(plan)).toEqual([200]);
        expect(plan.deferred).toContainEqual(
            expect.objectContaining({
                number: 100,
                reason: "blocked by #999",
                conflictsWith: 999,
            })
        );
    });

    it("admits on a native-only edge whose blocker is CLOSED", () => {
        const issues = [issue(100, {})];
        const details = {
            100: {
                body: body({ targetFiles: ["src/a.ts"] }),
                nativeBlockedBy: [999],
            },
            999: { state: "CLOSED" as const, body: "" },
        };
        expect(numbers(planBatch(issues, CONFIG, makePort(details)))).toEqual([
            100,
        ]);
    });

    it("ignores a native self-edge — it would starve the issue forever", () => {
        const issues = [issue(100, {})];
        const details = {
            100: {
                body: body({ targetFiles: ["src/a.ts"] }),
                nativeBlockedBy: [100],
            },
        };
        expect(numbers(planBatch(issues, CONFIG, makePort(details)))).toEqual([
            100,
        ]);
    });

    it("costs exactly ONE native read per Stage-2 candidate, and none for a blocker or a parent", () => {
        // The call-count contract (issue #3794). The native edge set has no
        // bulk form, so a planner that read it for every blocker it resolves —
        // or twice per candidate, once for the lint and once for the
        // dependency check — would multiply the queue's most expensive
        // per-candidate cost.
        const issues = [issue(100, { parent: 50 }), issue(200, {})];
        const details = {
            50: { state: "OPEN" as const, body: "" },
            100: {
                body: body({ targetFiles: ["src/a.ts"] }),
                nativeBlockedBy: [999],
            },
            200: { body: body({ targetFiles: ["src/b.ts"] }) },
            999: { state: "OPEN" as const, body: "" },
        };
        const port = makePort(details);
        planBatch(issues, CONFIG, port);

        expect(port.nativeCalls).toEqual([100, 200]);
    });

    it("never puts an issue and its blocker in the same batch", () => {
        const issues = [issue(100, {}), issue(200, {})];
        const details = {
            100: { body: body({ targetFiles: ["src/a.ts"] }) },
            200: {
                body: body({ targetFiles: ["src/b.ts"], blockedBy: [100] }),
            },
        };
        const plan = planBatch(issues, CONFIG, makePort(details));
        expect(numbers(plan)).toEqual([100]);
        expect(deferredNumbers(plan)).toEqual([200]);
    });
});

describe("queue planner — disjointness (issue #2181)", () => {
    it("defers an issue that shares a target file with one already admitted", () => {
        const issues = [issue(100, {}), issue(200, {}), issue(300, {})];
        const details = {
            100: { body: body({ targetFiles: ["src/shared.ts"] }) },
            200: { body: body({ targetFiles: ["src/shared.ts"] }) },
            300: { body: body({ targetFiles: ["src/other.ts"] }) },
        };
        const plan = planBatch(issues, CONFIG, makePort(details));

        expect(numbers(plan)).toEqual([100, 300]);
        expect(plan.deferred).toContainEqual(
            expect.objectContaining({ number: 200, conflictsWith: 100 })
        );
    });

    it("treats a glob and a file underneath it as an overlap", () => {
        const issues = [issue(100, {}), issue(200, {})];
        const details = {
            100: { body: body({ targetFiles: ["src/components/**"] }) },
            200: { body: body({ targetFiles: ["src/components/Card.tsx"] }) },
        };
        const plan = planBatch(issues, CONFIG, makePort(details));
        expect(numbers(plan)).toEqual([100]);
    });

    it("does not serialize a batch over an append-only registration point", () => {
        // Shared files where every issue merely ADDS an entry are absorbed by
        // the merge-train's rebase; treating them as edges would serialize
        // every batch that ships a card.
        const config: PlanConfig = {
            ...CONFIG,
            appendOnlyPaths: ["convex/cards/index.ts"],
        };
        const issues = [issue(100, {}), issue(200, {})];
        const details = {
            100: {
                body: body({
                    targetFiles: [
                        "convex/cards/sets/lea/red.cards.ts",
                        "convex/cards/index.ts",
                    ],
                }),
            },
            200: {
                body: body({
                    targetFiles: [
                        "convex/cards/sets/lea/blue.cards.ts",
                        "convex/cards/index.ts",
                    ],
                }),
            },
        };
        const plan = planBatch(issues, config, makePort(details));
        expect(numbers(plan)).toEqual([100, 200]);
    });

    it("plans an issue with no declared target files SOLO — an unknown blast radius overlaps everything", () => {
        const issues = [issue(100, {}), issue(200, {})];
        const details = {
            100: { body: body({ targetFiles: null }) },
            200: { body: body({ targetFiles: ["src/a.ts"] }) },
        };
        const plan = planBatch(issues, CONFIG, makePort(details));

        expect(numbers(plan)).toEqual([100]);
        expect(plan.batch[0].blastRadius).toBe("unknown");
        expect(deferredNumbers(plan)).toEqual([200]);
    });

    it("plans a declared `- *` blast radius SOLO too", () => {
        const issues = [issue(100, {}), issue(200, {})];
        const details = {
            100: { body: body({ targetFiles: ["*"] }) },
            200: { body: body({ targetFiles: ["src/a.ts"] }) },
        };
        const plan = planBatch(issues, CONFIG, makePort(details));
        expect(numbers(plan)).toEqual([100]);
        expect(plan.batch[0].blastRadius).toBe("everything");
    });

    it("does not admit a solo issue alongside one already in the batch", () => {
        const issues = [issue(100, {}), issue(200, {})];
        const details = {
            100: { body: body({ targetFiles: ["src/a.ts"] }) },
            200: { body: body({ targetFiles: null }) },
        };
        const plan = planBatch(issues, CONFIG, makePort(details));
        expect(numbers(plan)).toEqual([100]);
        expect(deferredNumbers(plan)).toEqual([200]);
    });

    it("batches an issue whose file set the orchestrator inferred, and tags it as inferred", () => {
        // Most of the existing queue predates the `Target files:` convention. A
        // planner that only refuses would degenerate to a solo batch on nearly
        // every pass — measured against the live queue, the first candidate
        // closed the batch and the other 20 were deferred behind it. The
        // judgment stays with the model; the arithmetic stays in the planner.
        const issues = [issue(100, {}), issue(200, {})];
        const details = {
            100: { body: body({ targetFiles: null }) },
            200: { body: body({ targetFiles: ["src/b.ts"] }) },
        };
        const plan = planBatch(
            issues,
            { ...CONFIG, inferredTargetFiles: { 100: ["src/a.ts"] } },
            makePort(details)
        );

        expect(numbers(plan)).toEqual([100, 200]);
        expect(plan.batch[0].blastRadius).toBe("inferred");
        expect(plan.batch[0].targetFiles).toEqual(["src/a.ts"]);
    });

    it("applies disjointness to an inferred set exactly as to a declared one", () => {
        const issues = [issue(100, {}), issue(200, {})];
        const details = {
            100: { body: body({ targetFiles: null }) },
            200: { body: body({ targetFiles: ["src/shared.ts"] }) },
        };
        const plan = planBatch(
            issues,
            { ...CONFIG, inferredTargetFiles: { 100: ["src/shared.ts"] } },
            makePort(details)
        );

        expect(numbers(plan)).toEqual([100]);
        expect(plan.deferred).toContainEqual(
            expect.objectContaining({ number: 200, conflictsWith: 100 })
        );
    });

    it("lets a declaration beat an override — the issue's own section is authoritative", () => {
        const issues = [issue(100, {}), issue(200, {})];
        const details = {
            100: { body: body({ targetFiles: ["src/declared.ts"] }) },
            200: { body: body({ targetFiles: ["src/guessed.ts"] }) },
        };
        const plan = planBatch(
            issues,
            { ...CONFIG, inferredTargetFiles: { 100: ["src/guessed.ts"] } },
            makePort(details)
        );

        // If the override had won, #100 would own `src/guessed.ts` and #200
        // would have been deferred as an overlap.
        expect(numbers(plan)).toEqual([100, 200]);
        expect(plan.batch[0].blastRadius).toBe("declared");
    });

    it("honours the batch cap", () => {
        const issues = [100, 200, 300, 400, 500].map((n) => issue(n, {}));
        const details = Object.fromEntries(
            [100, 200, 300, 400, 500].map((n) => [
                n,
                { body: body({ targetFiles: [`src/${n}.ts`] }) },
            ])
        );
        const plan = planBatch(
            issues,
            { ...CONFIG, batchCap: 2 },
            makePort(details)
        );
        expect(numbers(plan)).toEqual([100, 200]);
    });
});

describe("queue planner — lane homogeneity (issue #2743, closing PRD #2738)", () => {
    // Every case here classifies `lane` from `targetFiles` with the SAME
    // `classifyPath`/`laneFor` predicate `check:lane` runs against a real
    // diff (scripts/check-lane.ts) — never from the issue's `area:*` label,
    // which none of these fixtures even sets. That is the point: the label
    // is a hypothesis a human writes before the code exists, and the planner
    // never reads it for this decision.

    it("admits two skin-only issues into one batch and tags them `skin`", () => {
        const issues = [issue(100, {}), issue(200, {})];
        const details = {
            100: { body: body({ targetFiles: ["src/a.ts"] }) },
            200: { body: body({ targetFiles: ["src/b.tsx"] }) },
        };
        const plan = planBatch(issues, CONFIG, makePort(details));

        expect(numbers(plan)).toEqual([100, 200]);
        expect(plan.lane).toBe("skin");
        expect(plan.batch.map((b) => b.lane)).toEqual(["skin", "skin"]);
    });

    it("admits two engine-only issues into one batch and tags them `engine`", () => {
        const issues = [issue(100, {}), issue(200, {})];
        const details = {
            100: { body: body({ targetFiles: ["convex/gre/state.ts"] }) },
            200: { body: body({ targetFiles: ["scripts/gate.ts"] }) },
        };
        const plan = planBatch(issues, CONFIG, makePort(details));

        expect(numbers(plan)).toEqual([100, 200]);
        expect(plan.lane).toBe("engine");
        expect(plan.batch.every((b) => b.lane === "engine")).toBe(true);
    });

    it("defers a skin issue that would join an engine batch — cross-lane, not just disjoint", () => {
        // The two issues' files do not even overlap (`convex/gre/state.ts` vs
        // `src/a.ts`), so the pre-#2743 disjointness check alone would have
        // admitted both. Lane homogeneity is a SEPARATE, stricter rule.
        const issues = [issue(100, {}), issue(200, {})];
        const details = {
            100: { body: body({ targetFiles: ["convex/gre/state.ts"] }) },
            200: { body: body({ targetFiles: ["src/a.ts"] }) },
        };
        const plan = planBatch(issues, CONFIG, makePort(details));

        expect(numbers(plan)).toEqual([100]);
        expect(plan.lane).toBe("engine");
        expect(plan.deferred).toContainEqual(
            expect.objectContaining({
                number: 200,
                conflictsWith: 100,
                reason: expect.stringContaining("lane mismatch"),
            })
        );
    });

    it("computes lane from real target files, never from the area:* label — a UI-labelled issue whose diff reaches convex/** is `engine` (the mixed case, issue #6989), and it does not corrupt the batch (acceptance criterion 2)", () => {
        const issues = [
            issue(100, { labels: ["area:ui-ux", "ready-for-agent"] }),
            // Mislabelled: carries the UI hypothesis but its OWN declared
            // files also reach convex/**, so its real lane is `engine`.
            issue(200, { labels: ["area:ui-ux", "ready-for-agent"] }),
            issue(300, { labels: ["area:ui-ux", "ready-for-agent"] }),
        ];
        const details = {
            100: { body: body({ targetFiles: ["src/a.ts"] }) },
            200: {
                body: body({
                    targetFiles: [
                        "src/b.ts",
                        "convex/cards/sets/lea/red.cards.ts",
                    ],
                }),
            },
            300: { body: body({ targetFiles: ["src/c.ts"] }) },
        };
        const plan = planBatch(issues, CONFIG, makePort(details));

        // #100 sets the batch lane to `skin`. #200's real files land in
        // `engine` despite its `area:ui-ux` label, so it is deferred — the
        // mislabel degrades it to a stricter gate, it does not corrupt
        // anyone else's admission. #300, genuinely skin, still joins.
        expect(numbers(plan)).toEqual([100, 300]);
        expect(plan.lane).toBe("skin");
        expect(plan.deferred).toContainEqual(
            expect.objectContaining({
                number: 200,
                conflictsWith: 100,
                reason: expect.stringContaining("lane mismatch"),
            })
        );
        expect(plan.deferred.find((d) => d.number === 200)!.reason).toContain(
            "engine"
        );
    });

    it("computes lane from the diff even when the area:* label points the other way — an area:mechanics issue touching only src/** is `skin`", () => {
        const issues = [
            issue(100, { labels: ["area:mechanics", "ready-for-agent"] }),
        ];
        const details = {
            100: { body: body({ targetFiles: ["src/only.ts"] }) },
        };
        const plan = planBatch(issues, CONFIG, makePort(details));

        expect(plan.batch[0].lane).toBe("skin");
    });

    it("lets `full`-lane issues keep batching together exactly as before #2743 (no new constraint among themselves)", () => {
        // Neither file matches ANY lane rule, so both are individually `full`
        // by the fail-closed default — and were already batchable together
        // under plain disjointness before this issue. (`.agents/**` is the
        // fixture rather than `docs/**`: prose under `docs/` classifies `docs`
        // since the docs lane landed, which would make this assert the wrong
        // lane while still passing for the wrong reason.)
        const issues = [issue(100, {}), issue(200, {})];
        const details = {
            100: { body: body({ targetFiles: [".agents/a.md"] }) },
            200: { body: body({ targetFiles: [".agents/b.md"] }) },
        };
        const plan = planBatch(issues, CONFIG, makePort(details));

        expect(numbers(plan)).toEqual([100, 200]);
        expect(plan.lane).toBe("full");
    });

    /**
     * `lane` is `laneFor(targetFiles.map(classifyPath))` per issue — the SAME
     * predicate `check:lane` runs against a real diff — so an issue whose OWN
     * target files span prose and code takes whatever that predicate says.
     * Under ADR 0136 §3 that is the CODE's lane (prose rides with the code;
     * `check:lane` appends the `check:docs` node files to the plan), never
     * `full` and never `docs`. This test used to assert `full` under the
     * "prose mixes with nothing" rule; it now pins the planner to the
     * classifier's current answer, so a divergence between the two shows up
     * here rather than as a batch gated in one lane and landed in another.
     */
    it("an issue whose own target files mix prose and code takes the code's lane (ADR 0136 §3)", () => {
        const plan = planBatch(
            [issue(100, {})],
            CONFIG,
            makePort({
                100: {
                    body: body({
                        targetFiles: [
                            "docs/adr/0111.md",
                            "convex/gre/phases.ts",
                        ],
                    }),
                },
            })
        );
        expect(plan.batch[0].lane).toBe("engine");
    });

    it("treats `docs` as its own homogeneity class, and defers a cross-lane candidate", () => {
        const proseOnly = planBatch(
            [issue(100, {}), issue(200, {})],
            CONFIG,
            makePort({
                100: { body: body({ targetFiles: ["docs/adr/0111.md"] }) },
                200: { body: body({ targetFiles: ["GLOSSARY.md"] }) },
            })
        );
        expect(numbers(proseOnly)).toEqual([100, 200]);
        expect(proseOnly.lane).toBe("docs");

        // A prose issue cannot join an engine batch: its own lane is `docs`,
        // so the homogeneity check defers it like any cross-lane candidate.
        const mixed = planBatch(
            [issue(100, {}), issue(200, {})],
            CONFIG,
            makePort({
                100: { body: body({ targetFiles: ["convex/gre/phases.ts"] }) },
                200: { body: body({ targetFiles: ["docs/adr/0111.md"] }) },
            })
        );
        expect(numbers(mixed)).toEqual([100]);
        expect(mixed.lane).toBe("engine");
    });

    it("leaves `lane` undefined on an empty batch", () => {
        const plan = planBatch([], CONFIG, makePort({}));
        expect(plan.batch).toEqual([]);
        expect(plan.lane).toBeUndefined();
    });
});

describe("queue planner — model routing (issue #2181)", () => {
    it("resolves the tier from the label, and falls back to the configured default", () => {
        const issues = [
            issue(100, { labels: ["ready-for-agent", "model:opus"] }),
            issue(200, {}),
        ];
        const details = {
            100: { body: body({ targetFiles: ["src/a.ts"] }) },
            200: { body: body({ targetFiles: ["src/b.ts"] }) },
        };
        const plan = planBatch(issues, CONFIG, makePort(details));

        expect(plan.batch[0].model).toBe("opus");
        expect(plan.batch[1].model).toBe("sonnet");
    });

    it("takes the most capable tier when an issue carries several, and reports the ambiguity", () => {
        const issues = [
            issue(100, {
                labels: ["ready-for-agent", "model:sonnet", "model:opus"],
            }),
        ];
        const details = { 100: { body: body({ targetFiles: ["src/a.ts"] }) } };
        const plan = planBatch(issues, CONFIG, makePort(details));

        expect(plan.batch[0].model).toBe("opus");
        expect(plan.batch[0].modelAmbiguity).toEqual(["sonnet", "opus"]);
    });

    it("routes an unlabelled issue by its area, and lets a model label win (issue #7654)", () => {
        const routed: PlanConfig = {
            ...CONFIG,
            areaModels: parseAreaModels(
                JSON.parse(
                    fs.readFileSync(
                        path.resolve(
                            __dirname,
                            "..",
                            "..",
                            "tolaria.config.json"
                        ),
                        "utf8"
                    )
                )
            ),
        };
        const at = (labels: string[]) =>
            resolveModel(issue(1, { labels }), routed);

        expect(at(["area:game-bot"])).toEqual({
            model: "opus",
            routedBy: "area:game-bot",
        });
        expect(at(["area:limited-bot"]).model).toBe("opus");
        expect(at(["area:mechanics"]).model).toBe("opus");
        expect(at(["area:cards"])).toEqual({ model: "sonnet" });
        expect(at(["area:game-bot", "model:fable"])).toEqual({
            model: "fable",
        });
        expect(at(["area:game-bot", "model:sonnet", "model:opus"])).toEqual({
            model: "opus",
            ambiguity: ["sonnet", "opus"],
        });
    });

    it("names the routing area in the plan's batch entry", () => {
        const plan = planBatch(
            [issue(100, { labels: ["ready-for-agent", "area:game-bot"] })],
            { ...CONFIG, areaModels: { "area:game-bot": "opus" } },
            makePort({ 100: { body: body({ targetFiles: ["src/a.ts"] }) } })
        );
        expect(plan.batch[0].model).toBe("opus");
        expect(plan.batch[0].modelRoutedBy).toBe("area:game-bot");
    });

    it("refuses a malformed area table rather than route nothing", () => {
        expect(parseAreaModels({})).toEqual({});
        expect(() =>
            parseAreaModels({ modelRouting: { areas: { "area:x": "gpt" } } })
        ).toThrow(/must be one of/);
        expect(() =>
            parseAreaModels({ modelRouting: { areas: { bot: "opus" } } })
        ).toThrow(/not an area/);
        expect(() => parseAreaModels({ modelRouting: {} })).toThrow(
            /must be an object/
        );
    });

    it("marks a bug as a fix and everything else as a feat", () => {
        const issues = [
            issue(100, { labels: ["bug", "ready-for-agent"] }),
            issue(200, {}),
        ];
        const details = {
            100: { body: body({ targetFiles: ["src/a.ts"] }) },
            200: { body: body({ targetFiles: ["src/b.ts"] }) },
        };
        const plan = planBatch(issues, CONFIG, makePort(details));
        expect(plan.batch.map((b) => b.type)).toEqual(["fix", "feat"]);
    });

    it("carries the HITL flag through so the loop leaves the PR for a human", () => {
        const issues = [issue(100, {})];
        const details = {
            100: {
                body: `⚠️ HITL\n\n${body({ targetFiles: ["src/a.ts"] })}`,
            },
        };
        const plan = planBatch(issues, CONFIG, makePort(details));
        expect(plan.batch[0].hitl).toBe(true);
    });
});

describe("HITL is not eligible for an unattended run (#3088)", () => {
    const hitlBody = (files: string[]) =>
        `⚠️ HITL\n\n${body({ targetFiles: files })}`;
    const AFK: PlanConfig = { ...CONFIG, excludeHitl: true };

    it("admits HITL by default — an interactive session IS the human the flag asks for", () => {
        const issues = [issue(100, {})];
        const plan = planBatch(
            issues,
            CONFIG,
            makePort({ 100: { body: hitlBody(["src/a.ts"]) } })
        );
        expect(plan.batch.map((b) => b.number)).toEqual([100]);
    });

    it("leaves an HITL issue out of the batch when asked to exclude it", () => {
        const issues = [issue(100, {})];
        const plan = planBatch(
            issues,
            AFK,
            makePort({ 100: { body: hitlBody(["src/a.ts"]) } })
        );
        expect(plan.batch).toEqual([]);
    });

    it("DEFERS it rather than skipping it — nothing is wrong with it and no human action is owed", () => {
        // A SkipAction means "the loop must DO this about the issue"
        // (relabel-human / strip-ready / needs-info). An HITL issue is
        // well-formed, unblocked and ready; it is simply not this caller's
        // work. Filing it as a skip would put good issues in front of whoever
        // triages malformed ones.
        const issues = [issue(100, {})];
        const plan = planBatch(
            issues,
            AFK,
            makePort({ 100: { body: hitlBody(["src/a.ts"]) } })
        );
        expect(plan.skipped).toEqual([]);
        expect(plan.deferred).toEqual([
            {
                number: 100,
                reason: "HITL — needs a human before it merges, so an unattended run never considers it",
                conflictsWith: null,
            },
        ]);
    });

    it("keeps draining PAST an HITL head instead of stopping at it", () => {
        // The behaviour the driver depends on: the pre-flight takes batch[0],
        // so an HITL issue at the head must yield the next ELIGIBLE issue, not
        // an empty batch. Dropping the head and stopping would stall the drain
        // exactly as the tier mismatch used to.
        const issues = [issue(100, {}), issue(101, {})];
        const plan = planBatch(
            issues,
            { ...AFK, batchCap: 1 },
            makePort({
                100: { body: hitlBody(["src/a.ts"]) },
                101: { body: body({ targetFiles: ["src/b.ts"] }) },
            })
        );
        expect(plan.batch.map((b) => b.number)).toEqual([101]);
    });
});

describe("queue planner — `--lineage <N>` scopes the batch to one umbrella (issue #2327)", () => {
    /**
     * The flag exists so "finish PRD #N" goes THROUGH the planner instead of
     * around it. Every test here therefore asserts that a restricted plan is
     * the same plan the unrestricted pipeline would have produced over that
     * subset — same sort, same disjointness, same model resolution — and never
     * that the restriction has rules of its own.
     */
    const LINEAGE: PlanConfig = { ...CONFIG, lineage: 900 };

    it("keeps only the umbrella's own children as candidates", () => {
        const issues = [
            issue(100, { parent: 900 }),
            issue(200, { parent: 901 }),
            issue(300, {}),
            issue(400, { parent: 900 }),
        ];
        const details = {
            100: { body: body({ targetFiles: ["src/a.ts"] }) },
            200: { body: body({ targetFiles: ["src/b.ts"] }) },
            300: { body: body({ targetFiles: ["src/c.ts"] }) },
            400: { body: body({ targetFiles: ["src/d.ts"] }) },
        };
        const plan = planBatch(issues, LINEAGE, makePort(details));

        expect(numbers(plan)).toEqual([100, 400]);
        // Out of lineage is not "deferred" — it was never a candidate, and a
        // deferral would claim the planner weighed it this pass.
        expect(deferredNumbers(plan)).not.toContain(200);
        expect(deferredNumbers(plan)).not.toContain(300);
    });

    it("reads the NATIVE sub-issue edge, not a prose parent line", () => {
        const issues = [issue(100, {}), issue(200, { parent: 900 })];
        const details = {
            // #100 SAYS it belongs to the umbrella and carries no edge. Prose
            // is documentation; the edge is the relationship.
            100: {
                body: `Split out of #900\n\n${body({ targetFiles: ["src/a.ts"] })}`,
            },
            200: { body: body({ targetFiles: ["src/b.ts"] }) },
        };
        const plan = planBatch(issues, LINEAGE, makePort(details));

        expect(numbers(plan)).toEqual([200]);
    });

    it("still counts claims OUTSIDE the lineage — the session cap is a whole-queue fact", () => {
        const issues = [
            issue(100, { parent: 900 }),
            issue(200, {
                parent: 901,
                labels: ["ready-for-agent", "in-progress"],
            }),
        ];
        const details = { 100: { body: body({ targetFiles: ["src/a.ts"] }) } };
        // #200's claim is live (it has an open PR), and it belongs to another
        // umbrella. Filtering before the claim classification would hide it
        // from the wrapper's `resume` classification.
        const plan = planBatch(issues, LINEAGE, makePort(details, [200]));

        expect(numbers(plan)).toEqual([100]);
        expect(plan.activeClaims).toEqual([200]);
    });

    it("resolves the model per issue exactly as an unrestricted plan does", () => {
        // #200 is out of lineage AND carries a different tier, so the two
        // plans are not the same batch — the assertion is that every admitted
        // entry is byte-identical to the one the unrestricted pass produced
        // for it, which a filter bug would break in either direction.
        const issues = [
            issue(100, {
                parent: 900,
                labels: ["ready-for-agent", "model:opus"],
            }),
            issue(200, {
                parent: 901,
                labels: ["ready-for-agent", "model:fable"],
            }),
            issue(400, { parent: 900 }),
        ];
        const details = {
            100: { body: body({ targetFiles: ["src/a.ts"] }) },
            200: { body: body({ targetFiles: ["src/b.ts"] }) },
            400: { body: body({ targetFiles: ["src/d.ts"] }) },
        };
        const scoped = planBatch(issues, LINEAGE, makePort(details));
        const whole = planBatch(issues, CONFIG, makePort(details));

        expect(scoped.batch.map((b) => b.number)).toEqual([100, 400]);
        expect(scoped.batch.map((b) => b.model)).toEqual(["opus", "sonnet"]);
        expect(whole.batch.map((b) => b.model)).toContain("fable");
        for (const entry of scoped.batch) {
            expect(entry).toEqual(
                whole.batch.find((b) => b.number === entry.number)
            );
        }
    });

    it("combines with the batch cap", () => {
        const issues = [
            issue(100, { parent: 900 }),
            issue(200, { parent: 900 }),
        ];
        const details = {
            100: { body: body({ targetFiles: ["src/a.ts"] }) },
            200: { body: body({ targetFiles: ["src/b.ts"] }) },
        };
        const plan = planBatch(
            issues,
            { ...LINEAGE, batchCap: 1 },
            makePort(details)
        );

        expect(numbers(plan)).toEqual([100]);
        expect(plan.deferred).toContainEqual({
            number: 200,
            reason: "batch is full",
            conflictsWith: null,
        });
    });

    it("combines with the inferred file sets", () => {
        const issues = [
            issue(100, { parent: 900 }),
            issue(200, { parent: 900 }),
        ];
        const details = {
            // Neither declares a blast radius — without the overrides the
            // planner refuses to guess and the batch goes solo.
            100: { body: body({ targetFiles: null }) },
            200: { body: body({ targetFiles: null }) },
        };
        const plan = planBatch(
            issues,
            {
                ...LINEAGE,
                inferredTargetFiles: {
                    100: ["src/a.ts"],
                    200: ["src/b.ts"],
                },
            },
            makePort(details)
        );

        expect(numbers(plan)).toEqual([100, 200]);
        expect(plan.batch.map((b) => b.blastRadius)).toEqual([
            "inferred",
            "inferred",
        ]);
    });

    it("applies disjointness inside the lineage — siblings that collide do not batch", () => {
        const issues = [
            issue(100, { parent: 900 }),
            issue(200, { parent: 900 }),
        ];
        const details = {
            100: { body: body({ targetFiles: ["src/shared.ts"] }) },
            200: { body: body({ targetFiles: ["src/shared.ts"] }) },
        };
        const plan = planBatch(issues, LINEAGE, makePort(details));

        expect(numbers(plan)).toEqual([100]);
        expect(plan.deferred[0].conflictsWith).toBe(100);
    });

    it("plans the whole queue when no lineage is configured", () => {
        const issues = [issue(100, { parent: 900 }), issue(200, {})];
        const details = {
            100: { body: body({ targetFiles: ["src/a.ts"] }) },
            200: { body: body({ targetFiles: ["src/b.ts"] }) },
        };
        // Both, and in the unrestricted order: the standalone #200 sorts on
        // its own number, the slice #100 on its umbrella's #900.
        expect(numbers(planBatch(issues, CONFIG, makePort(details)))).toEqual([
            200, 100,
        ]);
    });
});

describe("`--lineage <N>` refuses a target it cannot scope to (issue #2327)", () => {
    const umbrella: IssueDetail = {
        state: "OPEN",
        stateReason: null,
        labels: ["prd", "enhancement"],
        body: "",
    };

    it("admits an umbrella with open children", () => {
        expect(lineageRefusal(900, umbrella, [100, 400])).toEqual({
            admitted: true,
        });
    });

    it("refuses a target that is not an umbrella, and says which failure it was", () => {
        const refusal = lineageRefusal(
            100,
            { ...umbrella, labels: ["enhancement", "ready-for-agent"] },
            []
        );
        expect(refusal.admitted).toBe(false);
        if (refusal.admitted) throw new Error("unreachable");
        expect(refusal.refusal).toBe("lineage-not-umbrella");
        expect(refusal.message).toContain("#100");
        expect(refusal.message).toContain("`prd`");
    });

    it("refuses an umbrella with no open children, and says which failure it was", () => {
        const refusal = lineageRefusal(900, umbrella, []);
        expect(refusal.admitted).toBe(false);
        if (refusal.admitted) throw new Error("unreachable");
        expect(refusal.refusal).toBe("lineage-empty");
        expect(refusal.message).toContain("#900");
        expect(refusal.message).toContain("no open");
    });

    it("does not refuse an umbrella whose children are all claimed — that is an empty PLAN, not a bad target", () => {
        // The children exist; nothing is pickable right now. An unrestricted
        // pass over a fully-claimed queue prints an empty batch and exits 0,
        // and a scoped one must not invent a refusal the whole-queue path
        // does not have.
        expect(lineageRefusal(900, umbrella, [100])).toEqual({
            admitted: true,
        });
    });

    it("never falls back to the unrestricted queue — every refusal is terminal", () => {
        // The type is the enforcement: a refusal carries no plan, so the only
        // thing the wrapper can do with one is `die`.
        const cases: IssueDetail[] = [
            { ...umbrella, labels: ["enhancement"] },
            umbrella,
        ];
        for (const detail of cases) {
            const refusal = lineageRefusal(900, detail, []);
            expect(refusal.admitted).toBe(false);
            expect(Object.keys(refusal)).not.toContain("plan");
        }
    });
});

describe("queue planner — determinism and cost (issue #2181)", () => {
    it("returns the same plan for the same snapshot", () => {
        const details: Record<number, { body: string }> = {};
        for (const i of LIVE_QUEUE)
            details[i.number] = { body: body({ targetFiles: null }) };
        const a = planBatch(LIVE_QUEUE, CONFIG, makePort(details));
        const b = planBatch(LIVE_QUEUE, CONFIG, makePort(details));
        expect(a).toEqual(b);
    });

    it("reads no clock — a different injected `now` changes nothing when no claim is near the threshold", () => {
        const issues = [issue(100, {}), issue(200, {})];
        const details = {
            100: { body: body({ targetFiles: ["src/a.ts"] }) },
            200: { body: body({ targetFiles: ["src/b.ts"] }) },
        };
        const a = planBatch(issues, CONFIG, makePort(details));
        const b = planBatch(
            issues,
            { ...CONFIG, now: "2030-01-01T00:00:00Z" },
            makePort(details)
        );
        expect(a).toEqual(b);
    });

    it("fetches bodies only for the candidates it considers — selection cost scales with the batch, not the queue", () => {
        const issues = Array.from({ length: 40 }, (_, i) => issue(100 + i, {}));
        const details = Object.fromEntries(
            issues.map((i) => [
                i.number,
                { body: body({ targetFiles: [`src/${i.number}.ts`] }) },
            ])
        );
        const port = makePort(details);
        const plan = planBatch(issues, { ...CONFIG, batchCap: 4 }, port);

        expect(plan.batch).toHaveLength(4);
        // Four admitted, so four bodies. A planner that pulled the whole queue
        // would be at 40 — the exact cost two-stage selection exists to avoid.
        expect(port.calls).toEqual([100, 101, 102, 103]);
    });
});

describe("a broad declaration must not exempt itself from disjointness (live-queue defect)", () => {
    /**
     * The append-only exclusion asks "may I ignore this path when checking
     * disjointness". It used symmetric containment, so a DIRECTORY that merely
     * CONTAINS a registration point classified as append-only and vanished from
     * `comparable` — `convex/gre/**` contains `convex/gre/serialize.ts`, so the
     * whole engine directory was exempted and the issue read as conflict-free
     * with everything.
     *
     * Observed on the live queue: two issues both editing `convex/gre/state.ts`
     * landed in the same batch. That is the one wrong answer the fan-out cannot
     * survive — two subagents in overlapping trees.
     */
    it("a directory containing a registration point is NOT append-only", () => {
        expect(isAppendOnlyPath("convex/gre", "convex/gre/serialize.ts")).toBe(
            false
        );
        expect(isAppendOnlyPath("convex", "convex/cards/index.ts")).toBe(false);
    });

    it("the registration point itself still is", () => {
        // The direction that must keep working: without it every card-shipping
        // batch serialises on `convex/cards/index.ts`.
        expect(
            isAppendOnlyPath("convex/cards/index.ts", "convex/cards/index.ts")
        ).toBe(true);
    });

    it("keeps two engine issues out of the same batch when one declares a glob", () => {
        const issues = [issue(100, {}), issue(200, {})];
        const details = {
            100: { body: body({ targetFiles: ["convex/gre/**"] }) },
            200: { body: body({ targetFiles: ["convex/gre/state.ts"] }) },
        };
        const plan = planBatch(issues, CONFIG, makePort(details));
        expect(numbers(plan)).toEqual([100]);
    });
});

describe("`- *` means the whole repo", () => {
    it("normalizes to the everything-matcher", () => {
        // It survived every decoration strip and then collided with NOTHING,
        // so an issue declaring the whole repo batched beside all of them.
        expect(normalizePath("- `*`")).toBe(EVERYTHING);
        expect(normalizePath("- **")).toBe(EVERYTHING);
    });

    it("collides with every path", () => {
        expect(pathsOverlap(EVERYTHING, "convex/gre/state.ts")).toBe(true);
        expect(pathsOverlap("src/components/Hand.tsx", EVERYTHING)).toBe(true);
    });

    it("closes the batch around itself", () => {
        const issues = [issue(100, {}), issue(200, {})];
        const details = {
            100: { body: body({ targetFiles: ["*"] }) },
            200: { body: body({ targetFiles: ["src/components/Hand.tsx"] }) },
        };
        expect(numbers(planBatch(issues, CONFIG, makePort(details)))).toEqual([
            100,
        ]);
    });
});

describe("`Target files` is read in both forms the queue contains (issue #3535)", () => {
    // The Agent Brief template emitted a BOLD label while the reader matched a
    // markdown HEADING only, so a section that was there, with a real list of
    // paths under it, classified as ABSENT. Measured on the 200 open
    // `ready-for-agent` issues at filing time: 82 used the bold form only, and
    // 77 of them listed paths that were discarded — every one of those issues
    // was scheduled solo with the rest of the batch waiting behind it.
    it("reads the heading form", () => {
        expect(
            parseTargetFiles(
                ["## Target files", "", "- `scripts/lib/queue-plan.ts`"].join(
                    "\n"
                )
            )
        ).toEqual(["scripts/lib/queue-plan.ts"]);
    });

    it("reads the bold-label form the intake template emitted", () => {
        expect(
            parseTargetFiles(
                [
                    "**Target files:**",
                    "",
                    "- `scripts/lib/queue-plan.ts`",
                    "- `scripts/lib/queue-lint.ts`",
                ].join("\n")
            )
        ).toEqual(["scripts/lib/queue-plan.ts", "scripts/lib/queue-lint.ts"]);
    });

    it("reads the bold label with the colon outside the emphasis", () => {
        expect(
            parseTargetFiles(["**Target files**:", "", "- `src/`"].join("\n"))
        ).toEqual(["src"]);
    });

    it("stops at the explanatory prose that follows the list", () => {
        // The template's own shape: label, list, then a paragraph. The
        // paragraph is not a path, and nothing after it belongs to the section.
        expect(
            parseTargetFiles(
                [
                    "**Target files:**",
                    "",
                    "- `src/components/Hand.tsx`",
                    "",
                    "Coarse is fine; the implementer is not bound by this list.",
                    "",
                    "- `convex/gre/state.ts`",
                ].join("\n")
            )
        ).toEqual(["src/components/Hand.tsx"]);
    });

    it("keeps the preamble prose ahead of the list from ending the section", () => {
        expect(
            parseTargetFiles(
                [
                    "**Target files:**",
                    "",
                    "Scheduling metadata, module granularity:",
                    "",
                    "- `scripts/lib/queue-lint.ts`",
                ].join("\n")
            )
        ).toEqual(["scripts/lib/queue-lint.ts"]);
    });

    it("reads a `- *` everything-declaration through either form", () => {
        for (const label of ["## Target files", "**Target files:**"]) {
            expect(parseTargetFiles([label, "", "- *"].join("\n"))).toEqual([
                EVERYTHING,
            ]);
        }
    });

    it("does not swallow the next section's list items", () => {
        // A bold label has no `#` to stop at. Without a bold-label section
        // break, an empty `Target files` would adopt whatever list came next —
        // and declare the issue touches files nobody wrote there.
        expect(
            parseTargetFiles(
                [
                    "**Target files:**",
                    "",
                    "**Out of scope:**",
                    "",
                    "- `convex/gre/state.ts`",
                ].join("\n")
            )
        ).toBeNull();
    });

    it("reads the inline form — the whole declaration on the label line", () => {
        // Six open issues write it this way, with nothing at all underneath. A
        // reader that only looks BELOW the label discards every one of them.
        expect(
            parseTargetFiles(
                "**Target files:** `convex/gre/loyalty.ts`, `convex/game.ts`, `src/lib/card-utils.ts`\n"
            )
        ).toEqual([
            "convex/gre/loyalty.ts",
            "convex/game.ts",
            "src/lib/card-utils.ts",
        ]);
    });

    it("keeps a symbol annotated beside an inline path out of the file set", () => {
        // `botDrafter.ts` (`capabilityFitTerm`) — a function name harvested as a
        // path classifies to a lane of its own and can push the issue out of a
        // batch it belongs in.
        expect(
            parseTargetFiles(
                "**Target files:** `convex/limited/botDrafter.ts` (`capabilityFitTerm`), `data/card-profiles/vintage-cube.json`"
            )
        ).toEqual([
            "convex/limited/botDrafter.ts",
            "data/card-profiles/vintage-cube.json",
        ]);
    });

    it("an inline remainder with no code spans declares nothing", () => {
        // The refusal to infer from prose, kept: only backticked spans count,
        // so this stays honestly unknown rather than contributing a guess.
        expect(
            parseTargetFiles(
                "**Target files:** see scripts/lib/queue-plan.ts and the table above\n"
            )
        ).toBeNull();
    });

    it("an inline declaration wins over the lines under the next label", () => {
        expect(
            parseTargetFiles(
                [
                    "**Target files:** `scripts/lib/queue-plan.ts`",
                    "",
                    "**Preset scenario:** MANDATORY — the diff reaches `convex/gre/**`.",
                ].join("\n")
            )
        ).toEqual(["scripts/lib/queue-plan.ts"]);
    });

    it("a label with no list under it is absent, not a declared-empty set", () => {
        // Absent means unknown, and unknown runs solo. An empty DECLARED set
        // would mean "touches no file", which overlaps nothing and batches
        // beside everything — the one answer that is actively wrong.
        for (const label of ["## Target files", "**Target files:**"]) {
            expect(
                parseTargetFiles(`${label}\n\nnothing to declare.`)
            ).toBeNull();
        }
    });

    it("no section at all is still absent", () => {
        expect(
            parseTargetFiles("## Acceptance criteria\n\n- [ ] it works")
        ).toBeNull();
    });

    it("an issue declaring files under the bold label batches", () => {
        const issues = [issue(100, {}), issue(200, {})];
        const details = {
            100: {
                body: body({ targetFiles: null }).concat(
                    "\n\n**Target files:**\n\n- `src/components/Hand.tsx`\n"
                ),
            },
            200: {
                body: body({ targetFiles: null }).concat(
                    "\n\n**Target files:**\n\n- `src/components/Battlefield.tsx`\n"
                ),
            },
        };
        expect(numbers(planBatch(issues, CONFIG, makePort(details)))).toEqual([
            100, 200,
        ]);
    });
});

describe("normal paths keep their existing behaviour", () => {
    it("a glob still collides with a file underneath it", () => {
        expect(
            pathsOverlap(
                normalizePath("src/components/**"),
                normalizePath("src/components/Card.tsx")
            )
        ).toBe(true);
    });

    it("genuinely disjoint card files stay disjoint", () => {
        expect(
            pathsOverlap(
                "convex/cards/sets/ice/white.cards.ts",
                "convex/cards/sets/leg/red.cards.ts"
            )
        ).toBe(false);
    });

    it("a shared filename PREFIX is not containment", () => {
        expect(
            pathsOverlap("convex/gre/state.ts", "convex/gre/stateAdapter.ts")
        ).toBe(false);
    });
});

describe("plan artefact (issue #2518)", () => {
    // A hand-picked batch was indistinguishable from a planned one, after the
    // fact — nothing recorded which plan a pick came from. These tests pin
    // the artefact's shape, since a later reader (a shell `jq`, outside
    // vitest's reach) parses it against exactly this contract:
    // `record.session`, `record.noPriority` and `record.plan.batch[].number`.
    // A silent rename of any of those fields would not fail here — it would
    // fail SILENTLY in the hook, which is the whole failure mode this issue
    // exists to close.

    const SAMPLE_PLAN: BatchPlan = {
        version: 1,
        batch: [
            {
                number: 2511,
                title: "fix the P0",
                type: "fix",
                model: "sonnet",
                hitl: false,
                priority: "P0",
                targetFiles: ["convex/gre/state.ts"],
                blastRadius: "declared",
                reason: "admitted — declared target files, disjoint from the rest of the batch",
            },
        ],
        deferred: [
            {
                number: 1852,
                reason: "claimed by another session",
                conflictsWith: null,
            },
        ],
        skipped: [],
        staleClaims: [],
    };

    describe("buildPlanRecord", () => {
        it("names the session, the plan, and whether priority was applied", () => {
            const record = buildPlanRecord(
                SAMPLE_PLAN,
                "sess-A",
                "2026-08-18T00:00:00Z",
                false
            );
            expect(record).toEqual({
                version: 1,
                session: "sess-A",
                ts: "2026-08-18T00:00:00Z",
                noPriority: false,
                // An unrestricted plan records the restriction it did NOT
                // apply, explicitly (issue #2327): absent and "whole queue"
                // must not read the same on a later audit.
                lineage: null,
                plan: SAMPLE_PLAN,
            });
        });

        it("records --no-priority so a default-order plan cannot read back as prioritised", () => {
            const record = buildPlanRecord(
                SAMPLE_PLAN,
                "sess-A",
                "2026-08-18T00:00:00Z",
                true
            );
            expect(record.noPriority).toBe(true);
        });

        it("preserves the priority read for each admitted issue", () => {
            // The load-bearing field for the guard: a claim's plan lookup is
            // only as good as the admitted batch it can compare against.
            const record = buildPlanRecord(
                SAMPLE_PLAN,
                "sess-A",
                "2026-08-18T00:00:00Z",
                false
            );
            expect(record.plan.batch.map((p) => p.number)).toEqual([2511]);
            expect(record.plan.batch[0].priority).toBe("P0");
        });

        it("does not invent a session id — an absent one stays the empty string", () => {
            // A manual, non-Claude-Code invocation carries no session. Guessing
            // one would let a claim falsely join to some OTHER session's plan;
            // recording the absence is what lets a later reader tell the two
            // apart.
            const record = buildPlanRecord(
                SAMPLE_PLAN,
                "",
                "2026-08-18T00:00:00Z",
                false
            );
            expect(record.session).toBe("");
        });
    });

    describe("planFilename", () => {
        it("joins session and a sortable timestamp", () => {
            const name = planFilename("sess-A", "2026-08-18T00:00:00.000Z");
            expect(name).toBe(
                `sess-A-${Date.parse("2026-08-18T00:00:00.000Z")}.json`
            );
        });

        it("orders chronologically under a plain lexicographic sort", () => {
            // A reader finds "the latest plan for this session" with
            // `ls | sort | tail -1` — no JSON parsing. That only works if two
            // filenames for the same session sort the same way their
            // timestamps do.
            const earlier = planFilename("sess-A", "2026-08-18T00:00:00.000Z");
            const later = planFilename("sess-A", "2026-08-18T00:05:00.000Z");
            expect([later, earlier].sort()).toEqual([earlier, later]);
        });

        it("falls back to `unknown` for an empty session, never a bare leading dash", () => {
            // A bare `-<ts>.json` would glob-match `<anything>-*.json` equally
            // for every session's lookup and defeat the join entirely.
            const name = planFilename("", "2026-08-18T00:00:00.000Z");
            expect(name.startsWith("unknown-")).toBe(true);
        });
    });
});

/**
 * Board-priority cache + rate-limit fallback (issue #2520).
 *
 * The board read is a GraphQL call over a 400+-item board, run once per
 * pass, per session — the shared GraphQL budget was gone within the hour
 * with several sessions draining the queue, and the planner's ONLY response
 * to that was a hard stop (`GraphQL: API rate limit exceeded …`). The read
 * is ~100x cheaper since it stopped going through `gh project item-list`,
 * but the cache and its three outcomes are unchanged: cheaper is not free,
 * and a rate limit reached some other way must still degrade, not stop.
 *
 * Three distinct outcomes, kept distinct on purpose: fresh cache (reuse, no
 * live call at all), stale-but-present cache used ONLY when the live read
 * fails (announced with its age), and no snapshot at all (the hard stop is
 * unchanged, byte for byte). Conflating "stale" with "absent", or silently
 * using a stale snapshot as if it were fresh, is the failure mode these tests
 * guard against — so every test below asserts the SOURCE tag
 * (`cache-fresh` / `live` / `cache-stale-fallback`), never just the returned
 * priority map, which looks identical across all three.
 */
describe("board priority — isRateLimitError (issue #2520)", () => {
    it("matches the gh CLI's actual GraphQL rate-limit wording", () => {
        expect(
            isRateLimitError(
                "GraphQL: API rate limit exceeded for user ID 117459688."
            )
        ).toBe(true);
    });

    it("does not match an unrelated gh failure — a permission error must still hard-stop", () => {
        expect(
            isRateLimitError(
                "GraphQL: Resource not accessible by personal access token (user.projectV2)"
            )
        ).toBe(false);
    });
});

describe("board priority — isCacheFresh (issue #2520)", () => {
    const NOW = "2026-08-18T12:00:00Z";
    const TTL = 5 * 60 * 1000; // 5 minutes

    it("is fresh inside the TTL", () => {
        expect(isCacheFresh(NOW, "2026-08-18T11:58:00Z", TTL)).toBe(true);
    });

    it("is stale just past the TTL", () => {
        expect(isCacheFresh(NOW, "2026-08-18T11:54:00Z", TTL)).toBe(false);
    });

    it("treats a snapshot from the future (clock skew) as not fresh", () => {
        expect(isCacheFresh(NOW, "2026-08-18T12:05:00Z", TTL)).toBe(false);
    });
});

describe("board priority — formatSnapshotAge (issue #2520)", () => {
    it('matches the exact wording the issue specifies ("3m ago")', () => {
        expect(
            formatSnapshotAge("2026-08-18T12:03:00Z", "2026-08-18T12:00:00Z")
        ).toBe("3m");
    });

    it("floors sub-minute age to a readable label", () => {
        expect(
            formatSnapshotAge("2026-08-18T12:00:30Z", "2026-08-18T12:00:00Z")
        ).toBe("<1m");
    });

    it("switches to hours past 60 minutes", () => {
        expect(
            formatSnapshotAge("2026-08-18T13:05:00Z", "2026-08-18T12:00:00Z")
        ).toBe("1h5m");
        expect(
            formatSnapshotAge("2026-08-18T14:00:00Z", "2026-08-18T12:00:00Z")
        ).toBe("2h");
    });
});

describe("board priority — resolveBoardPriority (issue #2520)", () => {
    const NOW = "2026-08-18T12:05:00Z";
    const TTL = 5 * 60 * 1000;

    function deps(
        overrides: Partial<BoardPriorityDeps> & {
            cache?: BoardPrioritySnapshot;
        }
    ): BoardPriorityDeps & {
        fetchLiveCalls: number;
        writeCalls: BoardPrioritySnapshot[];
    } {
        const writeCalls: BoardPrioritySnapshot[] = [];
        let fetchLiveCalls = 0;
        return {
            now: NOW,
            ttlMs: TTL,
            readCache: () => overrides.cache,
            writeCache: (snapshot) => {
                writeCalls.push(snapshot);
                if (overrides.writeCache) overrides.writeCache(snapshot);
            },
            fetchLive: () => {
                fetchLiveCalls++;
                if (overrides.fetchLive) return overrides.fetchLive();
                return { 10: "P0" };
            },
            get fetchLiveCalls() {
                return fetchLiveCalls;
            },
            writeCalls,
        } as BoardPriorityDeps & {
            fetchLiveCalls: number;
            writeCalls: BoardPrioritySnapshot[];
        };
    }

    it("reuses a fresh cache and makes NO live call at all", () => {
        const d = deps({
            cache: {
                fetchedAt: "2026-08-18T12:02:00Z",
                priority: { 20: "P1" },
            },
        });
        const result = resolveBoardPriority(d);
        expect(result).toEqual({
            priority: { 20: "P1" },
            source: "cache-fresh",
        });
        expect(d.fetchLiveCalls).toBe(0);
    });

    it("re-fetches live when the cache is stale, and writes the new snapshot", () => {
        const d = deps({
            cache: {
                fetchedAt: "2026-08-18T11:00:00Z",
                priority: { 20: "P1" },
            },
        });
        const result = resolveBoardPriority(d);
        expect(result).toEqual({ priority: { 10: "P0" }, source: "live" });
        expect(d.fetchLiveCalls).toBe(1);
        expect(d.writeCalls).toEqual([
            { fetchedAt: NOW, priority: { 10: "P0" } },
        ]);
    });

    it("fetches live when there is no cache at all", () => {
        const d = deps({});
        const result = resolveBoardPriority(d);
        expect(result).toEqual({ priority: { 10: "P0" }, source: "live" });
    });

    it("falls back to a STALE cache on a rate-limit failure, announcing its age", () => {
        // The cache here is well past the TTL — the point of this test is
        // that the TTL governs the SKIP-FETCH decision, not usability as a
        // fallback: a stale snapshot is still enormously better than a stop.
        const d = deps({
            cache: {
                fetchedAt: "2026-08-18T11:00:00Z",
                priority: { 30: "P2" },
            },
            fetchLive: () => {
                throw new Error(
                    "GraphQL: API rate limit exceeded for user ID 117459688."
                );
            },
        });
        const result = resolveBoardPriority(d);
        expect(result).toEqual({
            priority: { 30: "P2" },
            source: "cache-stale-fallback",
            ageLabel: "1h5m",
        });
    });

    it("does NOT fall back on a rate-limit failure with no cache — the hard stop survives", () => {
        const d = deps({
            fetchLive: () => {
                throw new Error(
                    "GraphQL: API rate limit exceeded for user ID 117459688."
                );
            },
        });
        expect(() => resolveBoardPriority(d)).toThrow(/rate limit/i);
    });

    it("does NOT fall back on a NON-rate-limit failure even with a cache present", () => {
        // A permission error is not a rate limit, and a cache is never a
        // substitute for correct access — conflating the two would silently
        // paper over a broken `gh auth` with a snapshot that may be hours old
        // for the wrong reason.
        const d = deps({
            cache: {
                fetchedAt: "2026-08-18T11:00:00Z",
                priority: { 30: "P2" },
            },
            fetchLive: () => {
                throw new Error(
                    "GraphQL: Resource not accessible by personal access token (user.projectV2)"
                );
            },
        });
        expect(() => resolveBoardPriority(d)).toThrow(/not accessible/i);
    });

    it("a cache-write failure does NOT turn a successful live read into a thrown error (issue #2520 round 2)", () => {
        // `deps.writeCache` used to sit inside the same try as `fetchLive`, so
        // an EACCES/ENOSPC from the write — not rate-limit shaped — rethrew
        // and killed a live read that had ALREADY succeeded, with priorities
        // in hand. The caching layer added to prevent hard stops must not
        // itself become a new one.
        const d = deps({
            writeCache: () => {
                throw new Error("EACCES: permission denied");
            },
        });
        const result = resolveBoardPriority(d);
        expect(result).toEqual({ priority: { 10: "P0" }, source: "live" });
    });
});

describe("board priority — readBoardPriorityCache / writeBoardPriorityCache (issue #2520 round 2)", () => {
    function tmpCachePath(): string {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), "queue-plan-cache-"));
        return path.join(dir, "board-priority.json");
    }

    it("round-trips a valid snapshot", () => {
        const cachePath = tmpCachePath();
        const snapshot: BoardPrioritySnapshot = {
            fetchedAt: "2026-08-18T12:00:00Z",
            priority: { 10: "P0", 20: "P1" },
        };
        writeBoardPriorityCache(cachePath, snapshot);
        expect(readBoardPriorityCache(cachePath)).toEqual(snapshot);
    });

    it("writes to a temp file and leaves no sibling behind on success", () => {
        const cachePath = tmpCachePath();
        writeBoardPriorityCache(cachePath, {
            fetchedAt: "2026-08-18T12:00:00Z",
            priority: { 10: "P0" },
        });
        const dirEntries = fs.readdirSync(path.dirname(cachePath));
        expect(dirEntries).toEqual(["board-priority.json"]);
    });

    // root ignores directory mode bits, so the read-only directory below
    // cannot make the rename fail there.
    it.skipIf(process.getuid?.() === 0)(
        "a crash between the temp write and the rename leaves the PREVIOUS snapshot intact, not a truncated one",
        () => {
            // The property the atomic-write fix protects: several loops share this
            // cache file. A bare `writeFileSync` (open O_TRUNC then write) lets a
            // concurrent reader observe a truncated/zero-filled file mid-write —
            // this is fail-safe (a torn file fails JSON.parse and is treated as
            // "no usable snapshot"), but it needlessly turns a recoverable
            // situation into a hard stop. Simulate the crash by making the rename
            // itself throw AFTER the temp file is fully written, and assert the
            // ORIGINAL target file is untouched — proof the write went to a side
            // file the whole time and never opened the target for truncation.
            //
            // The crash is made by the filesystem, not by a module mock (issue
            // #5020: this project runs `isolate: false`, where a `vi.mock` binds
            // nothing once a neighbour file has imported the module). The temp
            // file already exists and stays writable, so its write succeeds; the
            // directory is read-only, so the rename — which edits the directory —
            // fails with EACCES.
            const cachePath = tmpCachePath();
            const original: BoardPrioritySnapshot = {
                fetchedAt: "2026-08-18T11:00:00Z",
                priority: { 5: "P2" },
            };
            writeBoardPriorityCache(cachePath, original);
            const next: BoardPrioritySnapshot = {
                fetchedAt: "2026-08-18T12:00:00Z",
                priority: { 10: "P0" },
            };

            const dir = path.dirname(cachePath);
            // The implementation's temp name (`writeBoardPriorityCache`).
            const tmpPath = `${cachePath}.tmp.${process.pid}`;
            fs.writeFileSync(tmpPath, "");
            fs.chmodSync(dir, 0o555);
            try {
                expect(() => writeBoardPriorityCache(cachePath, next)).toThrow(
                    /EACCES|EPERM/
                );
            } finally {
                fs.chmodSync(dir, 0o755);
            }

            // The crash came AFTER the temp write, not before it.
            expect(JSON.parse(fs.readFileSync(tmpPath, "utf-8"))).toEqual(next);

            // The target file was never touched by the failed write — a BARE
            // `writeFileSync(cachePath, ...)` would have already truncated it by
            // this point, before any "crash" could occur.
            expect(readBoardPriorityCache(cachePath)).toEqual(original);
        }
    );

    it("rejects a snapshot whose fetchedAt does not parse — not just that it is a string", () => {
        const cachePath = tmpCachePath();
        fs.writeFileSync(
            cachePath,
            JSON.stringify({
                fetchedAt: "not-a-date",
                priority: { 10: "P0" },
            })
        );
        // Proof-of-failure: before this guard, an unparseable `fetchedAt`
        // still qualified as a usable snapshot and `formatSnapshotAge` printed
        // "NaNhNaNm ago" for it. Reject the snapshot outright instead.
        expect(readBoardPriorityCache(cachePath)).toBeUndefined();
    });

    it("accepts a snapshot carrying P3 — the fourth band is a ranked value, not an unknown one (issue #4051)", () => {
        const cachePath = tmpCachePath();
        const snapshot = {
            fetchedAt: "2026-09-18T12:00:00Z",
            priority: { 10: "P0", 20: "P3" },
        };
        fs.writeFileSync(cachePath, JSON.stringify(snapshot));
        expect(readBoardPriorityCache(cachePath)).toEqual(snapshot);
    });

    it("rejects a snapshot carrying a priority value outside VALID_PRIORITIES", () => {
        const cachePath = tmpCachePath();
        fs.writeFileSync(
            cachePath,
            JSON.stringify({
                fetchedAt: "2026-08-18T12:00:00Z",
                priority: { 10: "P0", 20: "P9" },
            })
        );
        // Proof-of-failure: before this guard, an unranked cached value
        // reached `PRIORITY_RANK[p]` as `undefined` and made the sort
        // comparator return `NaN` — the live path already refuses this via
        // `die()`; the cached path silently let it through.
        expect(readBoardPriorityCache(cachePath)).toBeUndefined();
    });

    it("still returns undefined for a missing file", () => {
        expect(
            readBoardPriorityCache("/nonexistent/path/board-priority.json")
        ).toBeUndefined();
    });
});

describe("board priority — boardPriorityForArgv (issue #2520)", () => {
    const NOW = "2026-08-18T12:05:00Z";
    const TTL = 5 * 60 * 1000;

    function deps(
        overrides: Partial<BoardPriorityDeps> & {
            cache?: BoardPrioritySnapshot;
        }
    ): BoardPriorityDeps {
        return {
            now: NOW,
            ttlMs: TTL,
            readCache: () => overrides.cache,
            writeCache: () => {},
            fetchLive: overrides.fetchLive ?? (() => ({ 10: "P0" })),
        };
    }

    it("--no-priority announces itself, touches neither cache nor live, and returns no priorities", () => {
        const readCache = vi.fn(() => undefined);
        const fetchLive = vi.fn(
            () => ({ 10: "P0" }) as Record<number, BoardPriority>
        );
        const result = boardPriorityForArgv(["--no-priority"], {
            now: NOW,
            ttlMs: TTL,
            readCache,
            writeCache: () => {},
            fetchLive,
        });
        expect(result).toEqual({ priority: {}, message: NO_PRIORITY_MESSAGE });
        expect(readCache).not.toHaveBeenCalled();
        expect(fetchLive).not.toHaveBeenCalled();
    });

    it("a normal live/fresh-cache read carries no message", () => {
        const result = boardPriorityForArgv(
            [],
            deps({ cache: { fetchedAt: NOW, priority: { 20: "P1" } } })
        );
        expect(result).toEqual({ priority: { 20: "P1" } });
        expect(result.message).toBeUndefined();
    });

    it("a rate-limit fallback carries the exact degraded-read announcement", () => {
        // Cache is past the 5-minute TTL, so the fresh-reuse path is not the
        // one under test here — this exercises the OTHER route to the same
        // cache: a live attempt that fails with a rate limit.
        const result = boardPriorityForArgv(
            [],
            deps({
                cache: {
                    fetchedAt: "2026-08-18T11:57:00Z", // 8 minutes before NOW
                    priority: { 30: "P2" },
                },
                fetchLive: () => {
                    throw new Error(
                        "GraphQL: API rate limit exceeded for user ID 117459688."
                    );
                },
            })
        );
        expect(result.priority).toEqual({ 30: "P2" });
        expect(result.message).toBe(rateLimitFallbackMessage("8m"));
        expect(result.message).toBe(
            "⚠ board unread (GraphQL rate limit); using the priority snapshot from 8m ago"
        );
    });
});

describe("board priority — liveFetchBoardPriority (issue #2520)", () => {
    // The seam the rebase onto #2519 created: the READ now lives in
    // `lib/board-priority.ts` and reports every degraded read through
    // `onError`, while the DEGRADE POLICY (fall back to a cached snapshot on a
    // rate limit) still lives here. Wiring `onError: die` straight through —
    // the shape `queue-plan.ts` had before this issue — would exit(2) inside
    // the reader and delete the whole fallback, silently: every test above
    // passes, because they inject `fetchLive` directly and never reach this
    // function.

    it("turns a reader failure into a THROW, so resolveBoardPriority can classify it", () => {
        expect(() =>
            liveFetchBoardPriority((opts) => {
                opts.onError(
                    "cannot read project fil-donadoni/2: GraphQL: API rate limit exceeded for user ID 117459688."
                );
                return {};
            })
        ).toThrow(/rate limit/i);

        // …and the thrown message is one `isRateLimitError` recognizes — the
        // single predicate that decides degrade-vs-hard-stop.
        try {
            liveFetchBoardPriority((opts) => {
                opts.onError(
                    "cannot read project fil-donadoni/2: GraphQL: API rate limit exceeded for user ID 117459688."
                );
                return {};
            });
            expect.unreachable("liveFetchBoardPriority must not return here");
        } catch (err) {
            expect(isRateLimitError((err as Error).message)).toBe(true);
        }
    });

    it("never asks the reader to handle --no-priority — that escape hatch is decided before the read", () => {
        // `boardPriorityForArgv` returns before the cache or the network is
        // touched. Passing `skip` here as well would route the deliberate skip
        // through the throwing `onError` above, which is exactly the shape PR
        // #2545's review found deletes the escape hatch.
        let seen: { skip?: boolean } | undefined;
        liveFetchBoardPriority((opts) => {
            seen = opts;
            return { 10: "P0" };
        });
        expect(seen?.skip).toBeFalsy();
    });

    it("passes no window size at all — the read is cursor-paginated, not a sized page", () => {
        // Was: `itemLimit: 2000`, the fallback for sizing an `item-list
        // --limit` window. The read is now one paginated GraphQL query for
        // the `Priority` field alone (768 GraphQL points down to 7, measured
        // 2026-09-07), and cursor pagination has no window to size and no
        // newest-first truncation to guard against — so a caller that still
        // handed one over would be describing a read that no longer exists.
        const seen: Record<string, unknown>[] = [];
        const priority = liveFetchBoardPriority((opts) => {
            seen.push(opts as unknown as Record<string, unknown>);
            return { 10: "P0" };
        });
        expect(priority).toEqual({ 10: "P0" });
        expect(seen[0]).not.toHaveProperty("itemLimit");
        expect(seen[0]).toMatchObject({ repo: expect.any(String) });
    });
});

// ─────────────────────────────────────────────────────────────────────────────
// Admission (ADR 0136 §6, issue #3775)
//
// One refusal in front of the planner: "the base every pass would branch from
// is broken". Silent if wrong in either direction, so each case asserts the
// DECISION and the WAY OUT the message names, never an intermediate.
// ─────────────────────────────────────────────────────────────────────────────

describe("admission — release health RED (ADR 0136 §6, issue #3775)", () => {
    it("refuses the pick, naming the sha, the failing step and the way out", () => {
        const verdict = redRefusal({
            sha: "deadbeefcafe1234",
            failedStep: "check:all",
            log: ".claude/telemetry/health/deadbeef.log",
        });
        expect(verdict.admitted).toBe(false);
        if (verdict.admitted) throw new Error("unreachable");
        expect(verdict.refusal).toBe("red");
        expect(verdict.message).toContain("deadbeef");
        expect(verdict.message).toContain("check:all");
        expect(verdict.message).toContain("bun run health:fix");
        expect(verdict.message).toContain(
            ".claude/telemetry/health/deadbeef.log"
        );
    });

    it("still refuses when the record says nothing — the MARKER is the verdict", () => {
        // `last.json` is written by another process and may be missing or
        // torn. Degrading the message is correct; degrading the decision to
        // "admitted" would hand a pass a broken base because a telemetry file
        // was mid-write.
        const verdict = redRefusal({});
        expect(verdict.admitted).toBe(false);
        if (verdict.admitted) throw new Error("unreachable");
        expect(verdict.message).toContain("bun run health:fix");
    });

    it("admits when no RED stands", () => {
        expect(redRefusal(null)).toEqual({ admitted: true });
    });
});

describe("planBatch — a blocker competes in the band of what it blocks (issue #4752)", () => {
    // Observed 2026-09-27: a P0-band issue waited on a prerequisite outside
    // the band, so the prerequisite queued behind every P1 and the P0 band
    // could not drain — "no P1 until every P0 is done" was false.
    const files = (n: number, blockedBy: number[] = []) => ({
        body: body({ targetFiles: [`src/f${n}.ts`], blockedBy }),
    });

    it("lifts an unprioritized blocker of a P0-band issue ahead of every P1, and names the lift", () => {
        // #20: child of P0 umbrella #100, blocked by #50 (unprioritized).
        // #30: standalone P1, older than #50.
        const plan = planBatch(
            [issue(20, { parent: 100 }), issue(30), issue(50)],
            { ...CONFIG, batchCap: 1 },
            makePort(
                { 20: files(20, [50]), 30: files(30), 50: files(50) },
                [],
                { 100: "P0", 30: "P1" }
            )
        );
        expect(numbers(plan)).toEqual([50]);
        expect(plan.batch[0]).toMatchObject({
            number: 50,
            priorityBand: "P0",
            bandLiftedBy: 20,
        });
        expect(plan.batch[0]).not.toHaveProperty("priority");
        expect(plan.deferred).toContainEqual(
            expect.objectContaining({ number: 20, reason: "blocked by #50" })
        );
    });

    it("lifts transitively through the native graph — a blocker's blocker joins the band too", () => {
        // #20 (P0 band) ← #50 ← #60 (native edge only), #30 standalone P1.
        const plan = planBatch(
            [issue(20, { parent: 100 }), issue(30), issue(50), issue(60)],
            { ...CONFIG, batchCap: 1 },
            makePort(
                {
                    20: files(20, [50]),
                    30: files(30),
                    50: { ...files(50), nativeBlockedBy: [60] },
                    60: files(60),
                },
                [],
                { 100: "P0", 30: "P1" }
            )
        );
        expect(numbers(plan)).toEqual([60]);
        expect(plan.batch[0]).toMatchObject({
            priorityBand: "P0",
            bandLiftedBy: 50,
        });
    });

    it("never DEMOTES a blocker — a stronger own band is kept, with no lift named", () => {
        const plan = planBatch(
            [issue(20), issue(50)],
            { ...CONFIG, batchCap: 1 },
            makePort({ 20: files(20, [50]), 50: files(50) }, [], {
                20: "P2",
                50: "P1",
            })
        );
        expect(numbers(plan)).toEqual([50]);
        expect(plan.batch[0]).not.toHaveProperty("bandLiftedBy");
        expect(plan.batch[0]).not.toHaveProperty("priorityBand");
    });

    it("names no lift when the blocker already competes in that band through its own umbrella", () => {
        // #50 is a P1 slice of P0 umbrella #100: its `priorityBand` is the
        // parent's, and crediting #20 for it would misname the reason.
        const plan = planBatch(
            [issue(20, { parent: 100 }), issue(50, { parent: 100 })],
            { ...CONFIG, batchCap: 1 },
            makePort({ 20: files(20, [50]), 50: files(50) }, [], {
                100: "P0",
                20: "P0",
                50: "P1",
            })
        );
        expect(numbers(plan)).toEqual([50]);
        expect(plan.batch[0]).toMatchObject({ priorityBand: "P0" });
        expect(plan.batch[0]).not.toHaveProperty("bandLiftedBy");
    });

    it("terminates on a blocker cycle, and every issue still lands exactly once", () => {
        const plan = planBatch(
            [issue(20, { parent: 100 }), issue(50), issue(30)],
            { ...CONFIG, batchCap: 4 },
            makePort(
                {
                    20: files(20, [50]),
                    50: files(50, [20]),
                    30: files(30),
                },
                [],
                { 100: "P0", 30: "P1" }
            )
        );
        expect(numbers(plan)).toEqual([30]);
        expect(deferredNumbers(plan).sort()).toEqual([20, 50]);
    });
});

describe("readWholeQueue — the planner reads the whole queue, never a window (issue #4752)", () => {
    // `gh issue list` is newest first and stops at `--limit`: with 402 queued
    // against a limit of 300, the 102 OLDEST issues never reached the planner.
    const QUEUE = Array.from({ length: 402 }, (_, i) => 2500 - i);
    const gh = (limits: number[]) => (limit: number) => {
        limits.push(limit);
        return QUEUE.slice(0, limit);
    };

    it("a queue larger than the first page is read whole, oldest issues included", () => {
        const limits: number[] = [];
        const read = readWholeQueue(gh(limits), 300);
        expect(read).toHaveLength(402);
        expect(read).toContain(Math.min(...QUEUE));
        expect(limits).toEqual([300, 600]);
    });

    it("a short first page is the whole queue — one read", () => {
        const limits: number[] = [];
        expect(readWholeQueue(gh(limits), 500)).toHaveLength(402);
        expect(limits).toEqual([500]);
    });

    it("fails loudly, naming the limit, when every page up to the ceiling comes back full", () => {
        expect(() => readWholeQueue(gh([]), 100, 200)).toThrow(
            /--limit 200 \(200 issues\)/
        );
    });
});

describe("resumeItems — dead passes' claims go to the next pass (issue #4763, issue #5174)", () => {
    const row = (
        n: number,
        state: "live" | "stranded" | "recoverable" | "orphan" | "suspect",
        pr: number | null
    ) => ({ issue: n, verdict: { state }, pr });

    it("lists stranded AND recoverable claims, oldest issue first, with PR, verdict and the label-routed tier", () => {
        const items = resumeItems(
            [
                row(4761, "live", 4770),
                row(4506, "stranded", 4760),
                row(4470, "stranded", null),
                row(4117, "recoverable", null),
                row(4118, "orphan", null),
                row(4119, "suspect", null),
            ],
            [
                issue(4761),
                issue(4506, {
                    labels: ["bug", "ready-for-agent", "model:opus"],
                }),
                issue(4470),
                issue(4117),
                issue(4118),
                issue(4119),
            ],
            CONFIG
        );
        expect(items).toEqual([
            { number: 4117, pr: null, state: "recoverable", model: "sonnet" },
            { number: 4470, pr: null, state: "stranded", model: "sonnet" },
            { number: 4506, pr: 4760, state: "stranded", model: "opus" },
        ]);
    });

    it("orders by BAND before issue number — a dead P0 claim is never resumed after a P1 (issue #5174)", () => {
        // The incident: P0 issue #4862's pass died with a local branch while
        // the loop picked P1 work past it. Once it is resumable it must also
        // be FIRST: the dispatcher takes `resume[0]`.
        const items = resumeItems(
            [
                row(4142, "stranded", 5160),
                row(4862, "recoverable", null),
                row(4143, "recoverable", null),
            ],
            [issue(4142), issue(4862), issue(4143)],
            CONFIG,
            () => "",
            { 4142: "P1", 4862: "P0" }
        );
        expect(items.map((r) => r.number)).toEqual([4862, 4142, 4143]);
    });

    it("drops a stranded issue the queue read no longer carries — no labels to route by", () => {
        expect(resumeItems([row(4506, "stranded", 4760)], [], CONFIG)).toEqual(
            []
        );
    });

    it("honours --exclude-hitl: a resumed pass ends in `land`, which merges", () => {
        const hitl = { ...CONFIG, excludeHitl: true };
        const body = (n: number) =>
            n === 4506 ? "⚠️ HITL — a human looks first" : "";
        expect(
            resumeItems(
                [row(4506, "stranded", 4760), row(4470, "stranded", 4762)],
                [issue(4506), issue(4470)],
                hitl,
                body
            ).map((r) => r.number)
        ).toEqual([4470]);
    });
});

describe("repairItems — a land-failed PR is the FIRST pick (issue #5469)", () => {
    // Fixture queue: three `land-failed` PRs as `gh pr list --label
    // land-failed` returns them (newest first), one on a docs branch.
    const failedPrs = [
        { number: 5520, headRefName: "fix/issue-5501" },
        { number: 5510, headRefName: "docs/adr-0156" },
        { number: 5505, headRefName: "feat/issue-5490" },
    ];
    const details: Record<number, { labels: string[]; body: string }> = {
        5501: { labels: ["bug", "model:opus"], body: "" },
        5490: { labels: ["enhancement"], body: "" },
    };

    it("lists each PR with its issue and branch, oldest PR first, on the issue's label-routed tier", () => {
        expect(
            repairItems(failedPrs, (n) => details[n] ?? null, CONFIG)
        ).toEqual([
            {
                number: 5490,
                pr: 5505,
                branch: "feat/issue-5490",
                model: "sonnet",
            },
            { number: 5501, pr: 5520, branch: "fix/issue-5501", model: "opus" },
        ]);
    });

    it("leaves out a PR naming no issue, and one whose issue cannot be read", () => {
        expect(
            repairItems(
                failedPrs,
                (n) => (n === 5490 ? details[n] : null),
                CONFIG
            ).map((r) => r.pr)
        ).toEqual([5505]);
    });

    it("leaves out a repair already under way — its claim reads live", () => {
        expect(
            repairItems(
                failedPrs,
                (n) => details[n] ?? null,
                CONFIG,
                new Set([5501])
            ).map((r) => r.number)
        ).toEqual([5490]);
    });

    it("holds an HITL issue for its human under --exclude-hitl, as resume does (#3088)", () => {
        const hitl = { labels: [], body: "## HITL\nhuman decides" };
        const plain = repairItems(failedPrs, () => hitl, CONFIG);
        const excluded = repairItems(failedPrs, () => hitl, {
            ...CONFIG,
            excludeHitl: true,
        });
        expect(plain.length).toBe(2);
        expect(excluded).toEqual([]);
    });
});

describe("parkedPrItems — an open PR no queue label covers is seen (issue #7646)", () => {
    // PR #7510 / issue #7388: handed back (`ready-for-human`). PR #7591 /
    // issue #3219: claim lost, no role label. Plus every covered shape.
    const row = (number: number, headRefName: string, ...labels: string[]) => ({
        number,
        headRefName,
        labels: labels.map((name) => ({ name })),
    });
    const rows = [
        row(7510, "feat/issue-7388"),
        row(7591, "feat/issue-3219"),
        row(7600, "feat/issue-7000"), // claimed
        row(7601, "feat/issue-7001", "ready-to-land"), // queue label
        row(7602, "merge-queue/pr-1"), // Mergify draft
        { ...row(7603, "feat/issue-7003"), isDraft: true },
        row(7604, "feat/issue-7004"), // ready-for-agent: batch re-picks
    ];
    const details: Record<number, string[]> = {
        7388: ["enhancement", "ready-for-human"],
        3219: ["enhancement", "model:opus"],
        7000: ["in-progress"],
        7003: [],
        7004: ["ready-for-agent"],
    };
    const detailOf = (n: number) =>
        details[n] ? { labels: details[n], body: "", open: true } : null;
    const at = Date.parse(CONFIG.now) - 22 * 3_600_000;

    it("hands the no-role-label PR out as resume on the issue's tier and lists the hand-back with its age", () => {
        const out = parkedPrItems(rows, detailOf, () => at, CONFIG);
        expect(out.resume).toEqual([
            { number: 3219, pr: 7591, state: "stranded", model: "opus" },
        ]);
        expect(out.ownerParked).toEqual([
            { number: 7388, pr: 7510, ageHours: 22 },
        ]);
    });

    it("skips an issue already taken by repair/resume, and a closed issue", () => {
        expect(
            parkedPrItems(rows, detailOf, () => at, CONFIG, new Set([3219]))
                .resume
        ).toEqual([]);
        expect(
            parkedPrItems(
                rows,
                (n) => ({ labels: details[n] ?? [], body: "", open: false }),
                () => at,
                CONFIG
            )
        ).toEqual({ resume: [], ownerParked: [] });
    });
});

describe("unqueuedDocsPrs — a docs PR whose hand-off died is listed (issue #11700)", () => {
    // PR #11512 (ADR 0189): open two days on `docs/*`, no queue label.
    const NOW = "2026-12-03T10:00:00Z";
    const hoursAgo = (h: number) =>
        new Date(Date.parse(NOW) - h * 3_600_000).toISOString();
    const row = (
        number: number,
        headRefName: string,
        ageH: number,
        ...labels: string[]
    ) => ({
        number,
        headRefName,
        createdAt: hoursAgo(ageH),
        labels: labels.map((name) => ({ name })),
    });
    const NO_MERGE_BODY =
        "Documentation only.\n\ndocs:ship --no-merge — left open for review, not handed to the merge queue.";

    it("lists an old unlabelled docs PR with its gate:run recovery command", () => {
        expect(
            unqueuedDocsPrs([row(11512, "docs/adr-0189", 36)], NOW, () => "")
        ).toEqual([
            {
                pr: 11512,
                branch: "docs/adr-0189",
                ageHours: 36,
                recovery: "bun run gate:run land:ready 11512",
            },
        ]);
    });

    it("leaves out a --no-merge PR, a queued or failed one, a young one, a draft and a non-docs branch", () => {
        const bodies: Record<number, string> = { 1: NO_MERGE_BODY };
        const rows = [
            row(1, "docs/review-me", 48),
            row(2, "docs/queued", 48, "ready-to-land"),
            row(3, "docs/red", 48, "land-failed"),
            row(8, "docs/by-hand", 48, "ready-to-land", "merge:manual"),
            row(9, "docs/owner-merges", 48, "merge:manual"),
            row(4, "docs/just-opened", 0.5),
            { ...row(5, "docs/draft", 48), isDraft: true },
            row(6, "feat/issue-6", 48),
        ];
        expect(unqueuedDocsPrs(rows, NOW, (n) => bodies[n] ?? "")).toEqual([]);
    });

    it("lists the PR when its body cannot be read — a stranded PR never hides behind a failed read", () => {
        expect(
            unqueuedDocsPrs([row(7, "docs/x", 2)], NOW, () => null).map(
                (u) => u.pr
            )
        ).toEqual([7]);
    });
});

describe("queue planner — bare Target files and unknown radius (issue #8406)", () => {
    const bare = (...files: string[]) =>
        body({ targetFiles: null }) +
        `\n## Target files\n\n${files.join("\n")}\n`;

    it("reads bare and backticked path lines, never prose", () => {
        expect(
            parseTargetFiles("## Target files\n\nsrc/a.ts\n`src/b.ts`\n")
        ).toEqual(["src/a.ts", "src/b.ts"]);
        expect(
            parseTargetFiles("## Target files\n\nsee the table above\n")
        ).toBeNull();
        expect(
            parseTargetFiles(
                "## Target files\n\nsrc/a.ts\n\nThen prose here.\n"
            )
        ).toEqual(["src/a.ts"]);
    });

    it("replays observed bare bodies one slot per round: the overlap is deferred", () => {
        const details = {
            1: { body: bare("scripts/lib/q.ts") },
            2: { body: bare("scripts/lib/q.ts") },
        };
        const plan = planBatch(
            [issue(2)],
            {
                ...CONFIG,
                inFlight: [{ number: 1, files: ["scripts/lib/q.ts"] }],
            },
            makePort(details)
        );
        expect(plan.batch.map((b) => b.number)).toEqual([]);
        expect(plan.deferred[0].reason).toMatch(
            /target files overlap in-flight #1/
        );
    });

    it("defers an unknown candidate while any claim is in flight, admits it when none is", () => {
        const details = { 5: { body: body({ targetFiles: null }) } };
        const held = planBatch(
            [issue(5)],
            { ...CONFIG, inFlight: [{ number: 9, files: ["src/z.ts"] }] },
            makePort(details)
        );
        expect(held.batch).toEqual([]);
        expect(held.deferred[0].reason).toMatch(
            /runs solo, and #9 is in flight/
        );
        const free = planBatch([issue(5)], CONFIG, makePort(details));
        expect(free.batch.map((b) => b.number)).toEqual([5]);
    });

    it("an unknown in-flight entry blocks nothing (issue #8934)", () => {
        const details = {
            5: { body: body({ targetFiles: ["src/a.ts"] }) },
            9: { body: body({ targetFiles: ["src/b.ts"] }) },
        };
        const config = {
            ...CONFIG,
            inFlight: [{ number: 9, files: null }],
        };
        const plan = planBatch([issue(5), issue(9)], config, makePort(details));
        // The unclassifiable claim holds no other candidate, and its own
        // repair pick is still admitted.
        expect(plan.batch.map((b) => b.number).sort()).toEqual([5, 9]);
        expect(plan.deferred.map((d) => d.reason)).not.toContainEqual(
            expect.stringMatching(/radius unknown/)
        );
        // It is still named, as a warning.
        expect(plan.inFlightUnknown).toEqual([9]);
        // An entry with known files still defers an overlapping candidate.
        const overlap = planBatch(
            [issue(5)],
            { ...CONFIG, inFlight: [{ number: 9, files: ["src/a.ts"] }] },
            makePort(details)
        );
        expect(overlap.batch).toEqual([]);
        expect(overlap.deferred[0].reason).toMatch(
            /target files overlap in-flight #9/
        );
    });
});
