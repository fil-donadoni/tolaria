/**
 * The merge queue's two gates (issue #5637, ADR 0156 §3 and §8):
 * `trusted-author` and `base-health`, as `pr-gate.yml` posts them. Pure —
 * `scripts/pr-gate.ts` is the I/O.
 */
import { describe, expect, it } from "vitest";
import { lineageOf, type Lineage } from "../lib/health-verdict-store";
import { failingFiles } from "../lib/health-evidence";
import { lastRequeueSince } from "../lib/land-requeue";
import {
    BASE_HEALTH_CONTEXT,
    baseHealthStatus,
    clipDescription,
    DECLARED_REPAIR_CONTEXT,
    declaredRepairStatus,
    declaredRepairUpdate,
    gatePlan,
    gatePrOf,
    healthAdmission,
    heldPrAction,
    laneRedPredatesRelease,
    holdsBeforeRed,
    isMergifyQueuePr,
    needsRequeue,
    ownRedAction,
    parseTrustedAuthors,
    POSTED_CONTEXTS,
    protectedPaths,
    queuedPrs,
    redOwnership,
    stripLogTimestamps,
    REQUEUE_GRACE_MS,
    TRUSTED_AUTHOR_CONTEXT,
    trustedAuthorStatus,
    type GatePr,
    type RestPr,
} from "../lib/pr-gate";

const REPO = "fil-donadoni/tolaria";

const pr = (over: Partial<GatePr> = {}): GatePr => ({
    number: 42,
    author: "fil-donadoni",
    body: "",
    headSha: "a".repeat(40),
    headRef: "feat/issue-42",
    headRepo: REPO,
    baseRepo: REPO,
    files: ["scripts/lib/x.ts"],
    ...over,
});

const TRUSTED = ["fil-donadoni"];

describe("since the cut, pr-gate posts trusted-author only and holds nothing (ADR 0191 §3, issue #12645)", () => {
    it("posts no base-health and no declared-repair status", () => {
        expect(POSTED_CONTEXTS).toEqual([TRUSTED_AUTHOR_CONTEXT]);
        expect(POSTED_CONTEXTS).not.toContain(BASE_HEALTH_CONTEXT);
        expect(POSTED_CONTEXTS).not.toContain(DECLARED_REPAIR_CONTEXT);
    });

    it("a leftover queue:held label is removed; any other PR is left alone", () => {
        expect(
            gatePlan({ labels: ["ready-to-land", "queued", "queue:held"] })
        ).toEqual({ removeLabels: ["queue:held"] });
        expect(gatePlan({ labels: ["ready-to-land", "queued"] })).toEqual({
            removeLabels: [],
        });
    });
});

describe("parseTrustedAuthors — the TRUSTED_AUTHORS repository variable", () => {
    it("splits on commas and whitespace, drops `@`, lowercases", () => {
        expect(parseTrustedAuthors(" Fil-Donadoni, @other\nthird ")).toEqual([
            "fil-donadoni",
            "other",
            "third",
        ]);
    });

    it("an unset or empty variable trusts nobody", () => {
        expect(parseTrustedAuthors(undefined)).toEqual([]);
        expect(parseTrustedAuthors(" , ")).toEqual([]);
    });
});

describe("trusted-author", () => {
    it("is green for a trusted author, case-insensitively", () => {
        const s = trustedAuthorStatus(pr({ author: "Fil-Donadoni" }), TRUSTED);
        expect(s.context).toBe(TRUSTED_AUTHOR_CONTEXT);
        expect(s.state).toBe("success");
    });

    it("is red for an author outside TRUSTED_AUTHORS", () => {
        const s = trustedAuthorStatus(pr({ author: "outsider" }), TRUSTED);
        expect(s.state).toBe("failure");
        expect(s.description).toMatch(/@outsider is not in TRUSTED_AUTHORS/);
    });

    it("is red for everyone when the variable is empty", () => {
        expect(trustedAuthorStatus(pr(), []).state).toBe("failure");
    });

    it("is red for a trusted author whose PR touches .github/", () => {
        const s = trustedAuthorStatus(
            pr({ files: ["src/a.ts", ".github/workflows/pr-gate.yml"] }),
            TRUSTED
        );
        expect(s.state).toBe("failure");
        expect(s.description).toMatch(/\.github\/workflows\/pr-gate\.yml/);
        expect(
            trustedAuthorStatus(
                pr({
                    files: [".github/a.yml", ".github/b.yml", ".mergify.yml"],
                }),
                TRUSTED
            ).description
        ).toMatch(/\.github\/a\.yml \(\+2 more\)/);
        expect(s.description).toMatch(/owner merges it by hand/);
    });

    it("is red for a PR touching Mergify's other config directory", () => {
        expect(
            trustedAuthorStatus(pr({ files: [".mergify/config.yml"] }), TRUSTED)
                .state
        ).toBe("failure");
    });

    it("is red when the file list is truncated — it proves nothing", () => {
        const s = trustedAuthorStatus(
            pr({ files: ["a.ts"], changedFiles: 3500 }),
            TRUSTED
        );
        expect(s.state).toBe("failure");
        expect(s.description).toMatch(/truncated \(1 of 3500\)/);
        expect(
            trustedAuthorStatus(
                pr({ files: ["a.ts"], changedFiles: 1 }),
                TRUSTED
            ).state
        ).toBe("success");
    });

    it("never echoes a control character from a path", () => {
        const s = trustedAuthorStatus(
            pr({ files: [".github/x\n::error::forged"] }),
            TRUSTED
        );
        expect(s.description).not.toMatch(/[\n\r]/);
    });

    it("is red for a PR touching .mergify.yml", () => {
        const s = trustedAuthorStatus(pr({ files: [".mergify.yml"] }), TRUSTED);
        expect(s.state).toBe("failure");
    });

    it("exempts Mergify's own queue PR, which is no trusted author", () => {
        const queue = pr({
            author: "mergify[bot]",
            headRef: "mergify/merge-queue/0123abcd",
        });
        expect(trustedAuthorStatus(queue, TRUSTED).state).toBe("success");
    });

    it("never exempts a lookalike: a fork's branch, or a human on the queue's prefix", () => {
        expect(
            isMergifyQueuePr(
                pr({
                    author: "mergify[bot]",
                    headRef: "mergify/merge-queue/x",
                    headRepo: "outsider/tolaria",
                })
            )
        ).toBe(false);
        expect(
            trustedAuthorStatus(
                pr({ author: "outsider", headRef: "mergify/merge-queue/x" }),
                TRUSTED
            ).state
        ).toBe("failure");
    });
});

describe("protectedPaths", () => {
    it("names .github/ and .mergify.yml paths only — never a lookalike", () => {
        expect(
            protectedPaths([
                ".github/actions/job-setup/action.yml",
                "src/.github/notes.ts",
                ".mergify.yml",
                "a/.mergify.yml",
                ".github-like/x",
            ])
        ).toEqual([".github/actions/job-setup/action.yml", ".mergify.yml"]);
    });
});

const RED_SHA = "b".repeat(40);
const lineage = (kind: Lineage["kind"]): Lineage => ({
    kind,
    verdict:
        kind === "none"
            ? null
            : { sha: RED_SHA, status: kind === "second-red" ? "red" : kind },
});

describe("healthAdmission — the land-runner's RED rule, extracted", () => {
    it("admits everything off RED", () => {
        expect(
            healthAdmission({ red: false, prBody: "", repairIssues: [] })
        ).toEqual({ admit: true, repairOf: null });
    });

    it("under RED admits only a PR closing a declared repair issue", () => {
        expect(
            healthAdmission({
                red: true,
                prBody: "Fixes #777",
                repairIssues: [777],
            })
        ).toEqual({ admit: true, repairOf: 777 });
        expect(
            healthAdmission({
                red: true,
                prBody: "Closes #12",
                repairIssues: [777],
            })
        ).toEqual({ admit: false });
    });
});

describe("base-health", () => {
    it("is green on a GREEN or AMBER lineage, whatever the PR", () => {
        for (const kind of ["green", "amber"] as const) {
            const s = baseHealthStatus({
                lineage: lineage(kind),
                pr: pr({ body: "" }),
                repairIssues: [],
            });
            expect(s.context).toBe(BASE_HEALTH_CONTEXT);
            expect(s.state).toBe("success");
        }
    });

    it("is green with no verdict yet", () => {
        const s = baseHealthStatus({
            lineage: lineage("none"),
            pr: pr({ body: "" }),
            repairIssues: [],
        });
        expect(s.state).toBe("success");
        expect(s.description).toMatch(/no health verdict/);
    });

    it("under RED is red for a non-repair PR and names the declared repairs", () => {
        const s = baseHealthStatus({
            lineage: lineage("red"),
            pr: pr({ body: "Closes #12" }),
            repairIssues: [777],
        });
        expect(s.state).toBe("failure");
        expect(s.description).toMatch(/RED @ bbbbbbbb/);
        expect(s.description).toMatch(/#777/);
    });

    it("under RED is green for the declared repair", () => {
        const s = baseHealthStatus({
            lineage: lineage("red"),
            pr: pr({ body: "Closes #777" }),
            repairIssues: [777],
        });
        expect(s.state).toBe("success");
        expect(s.description).toMatch(/closes issue #777/);
    });

    it("a second RED holds a non-repair PR too", () => {
        const s = baseHealthStatus({
            lineage: lineage("second-red"),
            pr: pr({ body: "" }),
            repairIssues: [],
        });
        expect(s.state).toBe("failure");
        expect(s.description).toMatch(/second RED/);
        expect(s.description).toMatch(/no repair issue declared/);
    });

    it("a GREEN after the RED flips the same held PR back", () => {
        const input = { pr: pr({ body: "Closes #12" }), repairIssues: [777] };
        expect(
            baseHealthStatus({ ...input, lineage: lineage("red") }).state
        ).toBe("failure");
        expect(
            baseHealthStatus({ ...input, lineage: lineage("green") }).state
        ).toBe("success");
    });

    it("an unreadable store holds the PR pending — never a green that outlives the outage", () => {
        const s = baseHealthStatus({
            lineage: { kind: "none", verdict: null, error: "HTTP 502" },
            pr: pr({ body: "" }),
            repairIssues: [],
        });
        expect(s.state).toBe("pending");
        expect(s.description).toMatch(/unreadable/);
    });

    it("a Mergify queue draft is green under RED, second RED and an unreadable store (issue #5978)", () => {
        // Through `gatePrOf`, as `pr-gate.ts` builds it from the REST payload.
        const draft = gatePrOf(
            rest({
                user: { login: "mergify[bot]" },
                head: {
                    sha: "d".repeat(40),
                    ref: "mergify/merge-queue/1dcc8ee081",
                    repo: { full_name: REPO },
                },
            }),
            []
        );
        const lineages = [
            lineage("red"),
            lineage("second-red"),
            { kind: "none" as const, verdict: null, error: "HTTP 502" },
        ];
        for (const l of lineages) {
            const s = baseHealthStatus({
                lineage: l,
                pr: draft,
                repairIssues: [777],
            });
            expect(s.state).toBe("success");
            expect(s.description).toMatch(/Mergify queue PR/);
        }
    });

    it("a queue-draft lookalike is still judged on health", () => {
        const lookalikes = [
            pr({ headRef: "mergify/merge-queue/x" }),
            pr({ author: "mergify[bot]", headRef: "feat/x" }),
            pr({
                author: "mergify[bot]",
                headRef: "mergify/merge-queue/x",
                headRepo: "someone/tolaria",
            }),
        ];
        for (const p of lookalikes) {
            const s = baseHealthStatus({
                lineage: lineage("red"),
                pr: p,
                repairIssues: [],
            });
            expect(s.state).toBe("failure");
        }
    });

    it("every description fits GitHub's 140 characters", () => {
        const s = baseHealthStatus({
            lineage: lineage("red"),
            pr: pr({ body: "" }),
            repairIssues: Array.from({ length: 40 }, (_, i) => 1000 + i),
        });
        expect(s.description.length).toBeLessThanOrEqual(140);
        expect(clipDescription("x".repeat(200))).toHaveLength(140);
    });
});

const rest = (over: Partial<RestPr> = {}): RestPr => ({
    number: 7,
    user: { login: "fil-donadoni" },
    body: null,
    head: { sha: "c".repeat(40), ref: "feat/x", repo: { full_name: REPO } },
    base: { repo: { full_name: REPO } },
    labels: [],
    ...over,
});

describe("the REST pull_request, read", () => {
    it("gatePrOf maps the payload; a null body is empty, a deleted fork no repo", () => {
        const g = gatePrOf(
            rest({ head: { sha: "d".repeat(40), ref: "x", repo: null } }),
            ["a.ts"]
        );
        expect(g).toMatchObject({
            number: 7,
            author: "fil-donadoni",
            body: "",
            headSha: "d".repeat(40),
            headRepo: "",
            baseRepo: REPO,
            files: ["a.ts"],
        });
        expect(isMergifyQueuePr(g)).toBe(false);
    });

    it("queuedPrs keeps only the ready-to-land PRs a re-gate covers", () => {
        const prs = [
            rest({ number: 1, labels: [{ name: "ready-to-land" }] }),
            rest({ number: 2, labels: [{ name: "land-failed" }] }),
            rest({ number: 3, labels: undefined }),
        ];
        expect(queuedPrs(prs).map((p) => p.number)).toEqual([1]);
    });
});

describe("needsRequeue — the GREEN that releases a held PR (issue #6110)", () => {
    const held = {
        labels: ["ready-to-land"],
        prior: "failure" as const,
        next: "success" as const,
        trustedAuthor: "success" as const,
    };

    it("requeues a ready-to-land PR whose base-health went red → green", () => {
        expect(needsRequeue(held)).toBe(true);
        expect(needsRequeue({ ...held, prior: "pending" })).toBe(true);
    });

    it("does not repeat on a PR that simply waits its turn", () => {
        expect(needsRequeue({ ...held, prior: "success" })).toBe(false);
        expect(needsRequeue({ ...held, prior: undefined })).toBe(false);
    });

    it("stays out while the RED stands", () => {
        expect(needsRequeue({ ...held, next: "failure" })).toBe(false);
        expect(needsRequeue({ ...held, next: "pending" })).toBe(false);
    });

    it("leaves a repair pick, a queued PR and an unqueueable one alone", () => {
        const labels = (...l: string[]) => ({ ...held, labels: l });
        expect(needsRequeue(labels("ready-to-land", "land-failed"))).toBe(
            false
        );
        expect(needsRequeue(labels("ready-to-land", "queued"))).toBe(false);
        expect(needsRequeue(labels("enhancement"))).toBe(false);
        expect(needsRequeue({ ...held, trustedAuthor: "failure" })).toBe(false);
    });
});

describe("holdsBeforeRed — the hold is labelled before the failure that dequeues (issue #6986)", () => {
    it("labels a queue PR held on a base-health failure, and only then", () => {
        const ready = ["ready-to-land", "queued"];
        expect(
            holdsBeforeRed({
                labels: ready,
                baseHealth: "failure",
                trustedAuthor: "success",
            })
        ).toBe(true);
        expect(
            holdsBeforeRed({
                labels: ready,
                baseHealth: "success",
                trustedAuthor: "success",
            })
        ).toBe(false);
        expect(
            holdsBeforeRed({
                labels: ready,
                baseHealth: "pending",
                trustedAuthor: "success",
            })
        ).toBe(false);
        expect(
            holdsBeforeRed({
                labels: [...ready, "queue:held"],
                baseHealth: "failure",
                trustedAuthor: "success",
            })
        ).toBe(false);
        expect(
            holdsBeforeRed({
                labels: ["ready-to-land", "land-failed"],
                baseHealth: "failure",
                trustedAuthor: "success",
            })
        ).toBe(false);
        // Out of the queue on `trusted-author`: never dequeued, never held;
        // unread, it holds.
        expect(
            holdsBeforeRed({
                labels: ready,
                baseHealth: "failure",
                trustedAuthor: "failure",
            })
        ).toBe(false);
        expect(
            holdsBeforeRed({
                labels: ready,
                baseHealth: "failure",
                trustedAuthor: undefined,
            })
        ).toBe(true);
        expect(
            holdsBeforeRed({
                labels: [],
                baseHealth: "failure",
                trustedAuthor: "success",
            })
        ).toBe(false);
    });

    it("a RED that clears before Mergify's rules run leaves every queue PR ready-to-land and requeued", () => {
        // 2026-10-25: RED at 17:44, GREEN at 17:57, `base-health` green
        // again before Mergify judged the dequeues. The label was on every
        // PR before the failure, so the repair-pick rule
        // (`-label=queue:held`) cannot match; the GREEN's re-gate requeues
        // the dequeued ones and releases the ones Mergify kept queued.
        const now = Date.parse("2026-10-25T18:00:20Z");
        const queue = [["ready-to-land", "queued"], ["ready-to-land"]].map(
            (labels) =>
                holdsBeforeRed({
                    labels,
                    baseHealth: "failure",
                    trustedAuthor: "success",
                })
                    ? [...labels, "queue:held"]
                    : labels
        );
        expect(queue.every((l) => l.includes("queue:held"))).toBe(true);
        const dequeued = queue.map((l) => l.filter((x) => x !== "queued"));
        const offRed = (labels: string[]) =>
            heldPrAction({
                labels,
                lineage: { kind: "green" },
                baseHealth: "success",
                trustedAuthor: "success",
                lastRequeueAt: () => null,
                laneRedStale: () => false,
                twinHolds: () => false,
                now,
            });
        expect(dequeued.map(offRed)).toEqual(["requeue", "requeue"]);
        expect(offRed(queue[0]!)).toBe("release");
        expect(
            dequeued.every(
                (l) => l.includes("ready-to-land") && !l.includes("land-failed")
            )
        ).toBe(true);
    });
});

describe("heldPrAction — a queue:held PR off RED (issue #6957)", () => {
    const NOW = Date.parse("2026-10-25T15:00:00Z");
    const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();
    const held = {
        labels: ["ready-to-land", "queue:held"],
        lineage: { kind: "green" as const },
        baseHealth: "success" as const,
        trustedAuthor: "success" as const,
        lastRequeueAt: (): string | null => null,
        laneRedStale: () => false,
        twinHolds: () => false,
        now: NOW,
    };

    it("requeues a held PR whose base-health was already green — no transition needed — and keeps the label", () => {
        expect(heldPrAction(held)).toBe("requeue");
        expect(heldPrAction({ ...held, lineage: { kind: "amber" } })).toBe(
            "requeue"
        );
    });

    it("removes the label once the PR is queued again", () => {
        expect(
            heldPrAction({ ...held, labels: [...held.labels, "queued"] })
        ).toBe("release");
    });

    it("waits out a fresh requeue, releases one that did not take within the grace", () => {
        expect(heldPrAction({ ...held, lastRequeueAt: () => ago(2) })).toBe(
            "none"
        );
        expect(
            heldPrAction({
                ...held,
                lastRequeueAt: () => ago(REQUEUE_GRACE_MS / 60_000 + 1),
            })
        ).toBe("release-refused");
    });

    it("releases a PR already out of the queue's hands; keeps one an entry gate stops", () => {
        expect(
            heldPrAction({ ...held, labels: [...held.labels, "land-failed"] })
        ).toBe("release");
        expect(heldPrAction({ ...held, labels: ["queue:held"] })).toBe(
            "release"
        );
        expect(heldPrAction({ ...held, trustedAuthor: "failure" })).toBe(
            "none"
        );
    });

    it("does nothing on a non-repair under RED, a lineage it cannot read, nor a PR not held", () => {
        for (const kind of ["red", "second-red"] as const)
            expect(
                heldPrAction({
                    ...held,
                    lineage: { kind },
                    baseHealth: "failure",
                })
            ).toBe("none");
        expect(
            heldPrAction({ ...held, lineage: { kind: "none", error: "502" } })
        ).toBe("none");
        expect(heldPrAction({ ...held, baseHealth: "pending" })).toBe("none");
        expect(heldPrAction({ ...held, labels: ["ready-to-land"] })).toBe(
            "none"
        );
    });

    it("reads the comments only when the answer decides", () => {
        let reads = 0;
        const counted = {
            ...held,
            lastRequeueAt: () => {
                reads++;
                return null;
            },
        };
        heldPrAction({
            ...counted,
            lineage: { kind: "red" },
            baseHealth: "failure",
        });
        heldPrAction({ ...counted, labels: [...held.labels, "queued"] });
        expect(reads).toBe(0);
    });
});

describe("heldPrAction — a held PR whose lane is still the cleared RED's red (issue #7843)", () => {
    // 2026-11-02: GREEN @ a8590e9c at 09:10Z; twelve held PRs carried a
    // `check:lane (advisory)` red from 21:39–00:17Z. The requeue could not
    // take (`-check-failure=check:lane (advisory)`), and the grace's release
    // would have labelled all twelve `land-failed`.
    const NOW = Date.parse("2026-11-02T09:30:00Z");
    const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();
    const held = {
        labels: ["ready-to-land", "queue:held"],
        lineage: { kind: "green" as const },
        baseHealth: "success" as const,
        trustedAuthor: "success" as const,
        lastRequeueAt: (): string | null => null,
        laneRedStale: () => true,
        twinHolds: () => false,
        now: NOW,
    };

    it("never releases it once the requeue grace is over — it waits for pr-refresh's push", () => {
        expect(
            heldPrAction({
                ...held,
                lastRequeueAt: () => ago(REQUEUE_GRACE_MS / 60_000 + 1),
            })
        ).toBe("none");
    });

    it("posts no requeue the queue would refuse on that red", () => {
        expect(heldPrAction(held)).toBe("none");
    });

    it("still releases it once queued, or out of the queue's hands", () => {
        expect(
            heldPrAction({ ...held, labels: [...held.labels, "queued"] })
        ).toBe("release");
        expect(
            heldPrAction({ ...held, labels: [...held.labels, "land-failed"] })
        ).toBe("release");
    });
});

describe("laneRedPredatesRelease — the base's red, or the PR's own (issue #7843)", () => {
    const green = (at?: string): Pick<Lineage, "kind" | "verdict"> => ({
        kind: "green",
        verdict: { sha: "a8590e9c", status: "GREEN", at },
    });

    it("a failed lane run started before the GREEN was written is the RED's", () => {
        expect(
            laneRedPredatesRelease({
                laneFailedRunStartedAt: () => "2026-11-02T00:14:16Z",
                lineage: green("2026-11-02T09:10:17Z"),
            })
        ).toBe(true);
        expect(
            laneRedPredatesRelease({
                laneFailedRunStartedAt: () => "2026-11-02T00:14:16Z",
                lineage: { ...green("2026-11-02T09:10:17Z"), kind: "amber" },
            })
        ).toBe(true);
    });

    it("a failed lane run started after it ran on the cleared base: the PR's own", () => {
        expect(
            laneRedPredatesRelease({
                laneFailedRunStartedAt: () => "2026-11-02T09:40:00Z",
                lineage: green("2026-11-02T09:10:17Z"),
            })
        ).toBe(false);
    });

    it("no failed lane, a blocking lineage, or an unknown time is not stale", () => {
        const at = "2026-11-02T09:10:17Z";
        expect(
            laneRedPredatesRelease({
                laneFailedRunStartedAt: () => null,
                lineage: green(at),
            })
        ).toBe(false);
        for (const kind of ["red", "second-red", "infra", "none"] as const)
            expect(
                laneRedPredatesRelease({
                    laneFailedRunStartedAt: () => "2026-11-02T00:14:16Z",
                    lineage: { ...green(at), kind },
                })
            ).toBe(false);
        expect(
            laneRedPredatesRelease({
                laneFailedRunStartedAt: () => "2026-11-02T00:14:16Z",
                lineage: green(undefined),
            })
        ).toBe(false);
    });

    it("reads the head's lane only off RED", () => {
        let reads = 0;
        laneRedPredatesRelease({
            laneFailedRunStartedAt: () => {
                reads++;
                return null;
            },
            lineage: { ...green("2026-11-02T09:10:17Z"), kind: "red" },
        });
        expect(reads).toBe(0);
    });
});

describe("heldPrAction — a declared repair held under RED (issue #7140)", () => {
    // 2026-10-27: revert PR #7136 closed repair issue #7135, `base-health`
    // green under RED @ 5ab0781a, `queue:held` — never requeued, so the RED
    // that only its landing clears stood until a hand-posted requeue.
    const NOW = Date.parse("2026-10-27T15:00:00Z");
    const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();
    const repair = {
        labels: ["ready-to-land", "queue:held"],
        lineage: { kind: "red" as const },
        baseHealth: "success" as const,
        trustedAuthor: "success" as const,
        lastRequeueAt: (): string | null => null,
        laneRedStale: () => false,
        twinHolds: () => false,
        now: NOW,
    };

    it("requeues it under RED and second RED, keeping the label", () => {
        expect(heldPrAction(repair)).toBe("requeue");
        expect(
            heldPrAction({ ...repair, lineage: { kind: "second-red" } })
        ).toBe("requeue");
    });

    it("keeps a non-repair under RED held", () => {
        expect(heldPrAction({ ...repair, baseHealth: "failure" })).toBe("none");
        expect(heldPrAction({ ...repair, trustedAuthor: "failure" })).toBe(
            "none"
        );
    });

    it("keeps the grace and the release it has off RED", () => {
        expect(heldPrAction({ ...repair, lastRequeueAt: () => ago(2) })).toBe(
            "none"
        );
        expect(
            heldPrAction({
                ...repair,
                lastRequeueAt: () => ago(REQUEUE_GRACE_MS / 60_000 + 1),
            })
        ).toBe("release-refused");
        expect(
            heldPrAction({ ...repair, labels: [...repair.labels, "queued"] })
        ).toBe("release");
    });
});

describe("lastRequeueSince — one requeue per hold (issue #6957)", () => {
    const c = (body: string, createdAt: string) => ({
        author: { login: "github-actions[bot]" },
        body,
        createdAt,
    });
    const HELD_AT = "2026-10-25T14:48:00Z";

    it("returns the newest requeue posted since the hold, whitespace ignored", () => {
        expect(
            lastRequeueSince(
                [
                    c("@mergifyio requeue", "2026-10-25T15:00:00Z"),
                    c("@mergifyio requeue\n", "2026-10-25T15:20:00Z"),
                    c("unrelated", "2026-10-25T15:30:00Z"),
                ],
                HELD_AT
            )
        ).toBe("2026-10-25T15:20:00Z");
    });

    it("ignores a requeue of an earlier hold, and answers null when the hold time is unknown", () => {
        const old = [c("@mergifyio requeue", "2026-10-25T14:00:00Z")];
        expect(lastRequeueSince(old, HELD_AT)).toBeNull();
        expect(lastRequeueSince(old, null)).toBeNull();
    });
});

describe("a PR's own red under a base RED (issue #6652)", () => {
    const labels = ["ready-to-land"];
    const act = (over: Partial<Parameters<typeof ownRedAction>[0]> = {}) =>
        ownRedAction({
            labels,
            baseHealth: "failure",
            laneFailed: () => true,
            ownership: () => "own",
            ...over,
        });

    it("redOwnership: disjoint files are the PR's own, a shared file is not", () => {
        expect(redOwnership(["a.test.ts"], ["b.test.ts"])).toBe("own");
        expect(redOwnership(["a.test.ts", "b.test.ts"], ["b.test.ts"])).toBe(
            "overlap"
        );
    });

    it("redOwnership fails closed: an empty set on either side is unknown", () => {
        expect(redOwnership([], ["b.test.ts"])).toBe("unknown");
        expect(redOwnership(["a.test.ts"], [])).toBe("unknown");
    });

    it("labels a held PR land-failed when its red lane is disjoint from the RED", () => {
        expect(act()).toBe(true);
    });

    it.each([
        ["overlap", { ownership: () => "overlap" as const }],
        ["unknown", { ownership: () => "unknown" as const }],
        ["no RED (base-health green)", { baseHealth: "success" as const }],
        ["lane not red", { laneFailed: () => false }],
        ["already land-failed", { labels: ["ready-to-land", "land-failed"] }],
        ["not in the queue", { labels: [] }],
    ])("keeps the hold: %s", (_name, over) => {
        expect(act(over)).toBe(false);
    });

    it("reads an Actions log: timestamps stripped, FAIL lines found", () => {
        const log =
            "2026-10-27T01:02:03.4567890Z  FAIL  |node-engine| scripts/__tests__/a.test.ts > x\n" +
            "2026-10-27T01:02:04.0000000Z  ✓ other\n";
        expect(failingFiles(stripLogTimestamps(log))).toEqual([
            "scripts/__tests__/a.test.ts",
        ]);
        expect(failingFiles(log)).toEqual([]);
    });

    it("does not read the lane at all until the cheap facts hold", () => {
        let read = 0;
        act({
            baseHealth: "success",
            laneFailed: () => {
                read++;
                return true;
            },
        });
        expect(read).toBe(0);
    });

    it("does not read the lane's files until the cheap facts hold", () => {
        let read = 0;
        act({
            baseHealth: "success",
            ownership: () => {
                read++;
                return "own";
            },
        });
        expect(read).toBe(0);
    });
});

/**
 * A declared repair is never held by the RED it repairs, and jumps the queue
 * (issue #7658): `declared-repair` is green on it under a RED — the status
 * `.mergify.yml`'s priority rule reads — and `holdsBeforeRed` never labels
 * it `queue:held`, whatever `base-health` read. PR #7136 (a ladder revert)
 * sat `queue:held` 2 h 40 behind its own RED.
 */
describe("a declared repair under a RED — priority, never held (issue #7658)", () => {
    const repair = pr({ body: "Reverts PR #7093.\n\nCloses #7135" });
    const other = pr({ body: "Closes #12" });

    it("is green on `declared-repair` under a RED and a second RED, naming its issue", () => {
        for (const kind of ["red", "second-red"] as const) {
            const s = declaredRepairStatus({
                lineage: lineage(kind),
                pr: repair,
                repairIssues: [7135],
            });
            expect(s?.context).toBe(DECLARED_REPAIR_CONTEXT);
            expect(s?.state).toBe("success");
            expect(s?.description).toMatch(/#7135/);
        }
    });

    it("posts nothing off RED, for a PR closing no repair issue, or on a Mergify draft", () => {
        for (const kind of ["green", "amber", "none"] as const)
            expect(
                declaredRepairStatus({
                    lineage: lineage(kind),
                    pr: repair,
                    repairIssues: [7135],
                })
            ).toBeNull();
        expect(
            declaredRepairStatus({
                lineage: lineage("red"),
                pr: other,
                repairIssues: [7135],
            })
        ).toBeNull();
        const draft = pr({
            ...repair,
            author: "mergify[bot]",
            headRef: "mergify/merge-queue/1dcc8ee081",
        });
        expect(
            declaredRepairStatus({
                lineage: lineage("red"),
                pr: draft,
                repairIssues: [7135],
            })
        ).toBeNull();
    });

    it("a declared repair is never labelled queue:held: its base-health is green on the same set", () => {
        const ready = ["ready-to-land", "queued"];
        const hold = (body: string) =>
            holdsBeforeRed({
                labels: ready,
                baseHealth: baseHealthStatus({
                    lineage: lineage("red"),
                    pr: pr({ body }),
                    repairIssues: [7135],
                }).state,
                trustedAuthor: "success",
            });
        expect(hold(repair.body)).toBe(false);
        // The same PR closing no repair issue: held, as any PR under the RED.
        expect(hold(other.body)).toBe(true);
    });

    it("a green that no longer holds is withdrawn; an ordinary PR never wears the context", () => {
        const green = declaredRepairStatus({
            lineage: lineage("red"),
            pr: repair,
            repairIssues: [7135],
        });
        expect(declaredRepairUpdate({ next: green, prior: undefined })).toBe(
            green
        );
        const withdrawn = declaredRepairUpdate({
            next: null,
            prior: "success",
        });
        expect(withdrawn?.context).toBe(DECLARED_REPAIR_CONTEXT);
        expect(withdrawn?.state).toBe("failure");
        expect(
            declaredRepairUpdate({ next: null, prior: undefined })
        ).toBeNull();
        expect(
            declaredRepairUpdate({ next: null, prior: "failure" })
        ).toBeNull();
    });

    it("the queue admits it: base-health green on the same repair issues", () => {
        const s = baseHealthStatus({
            lineage: lineage("red"),
            pr: repair,
            repairIssues: [7135],
        });
        expect(s.state).toBe("success");
    });
});

describe("a Contained RED holds nothing at the queue (ADR 0163, issue #8074)", () => {
    const RED_SHA = "c".repeat(40);
    const containedLineage = (at = "2026-11-02T09:10:17Z") =>
        lineageOf([{ sha: RED_SHA, status: "red", redClass: "contained", at }]);

    it("base-health is green for a non-repair PR, and names what it is", () => {
        const s = baseHealthStatus({
            lineage: containedLineage(),
            pr: pr({ body: "" }),
            repairIssues: [],
        });
        expect(s.state).toBe("success");
        expect(s.description).toMatch(/RED \(contained\)/);
        expect(s.description).not.toMatch(/no RED stands/);
    });

    it("the same RED with no class holds the same PR", () => {
        const s = baseHealthStatus({
            lineage: lineageOf([{ sha: RED_SHA, status: "red" }]),
            pr: pr({ body: "" }),
            repairIssues: [],
        });
        expect(s.state).toBe("failure");
    });

    it("a declared repair keeps its queue priority: the repair is what ends the episode", () => {
        const s = declaredRepairStatus({
            lineage: containedLineage(),
            pr: pr({ body: "Closes #777" }),
            repairIssues: [777],
        });
        expect(s?.state).toBe("success");
    });

    it("an ordinary PR gets no priority", () => {
        expect(
            declaredRepairStatus({
                lineage: containedLineage(),
                pr: pr({ body: "Closes #12" }),
                repairIssues: [777],
            })
        ).toBeNull();
    });

    describe("the re-gate of a PR an earlier blocking RED held", () => {
        const heldInput = (labels: string[]) => {
            const lineage = containedLineage();
            return {
                labels,
                lineage,
                baseHealth: baseHealthStatus({
                    lineage,
                    pr: pr({ body: "" }),
                    repairIssues: [],
                }).state,
                trustedAuthor: "success" as const,
                lastRequeueAt: (): string | null => null,
                laneRedStale: () => false,
                twinHolds: () => false,
                now: Date.parse("2026-11-02T10:00:00Z"),
            };
        };

        it("requeues it, then releases the label once it is queued", () => {
            expect(
                heldPrAction(heldInput(["ready-to-land", "queue:held"]))
            ).toBe("requeue");
            expect(
                heldPrAction(
                    heldInput(["ready-to-land", "queue:held", "queued"])
                )
            ).toBe("release");
        });

        it("a blocking RED keeps it held", () => {
            const lineage = lineageOf([{ sha: RED_SHA, status: "red" }]);
            expect(
                heldPrAction({
                    ...heldInput(["ready-to-land", "queue:held"]),
                    lineage,
                    baseHealth: baseHealthStatus({
                        lineage,
                        pr: pr({ body: "" }),
                        repairIssues: [],
                    }).state,
                })
            ).toBe("none");
        });
    });

    describe("laneRedPredatesRelease: a lane red from before the class", () => {
        it("started before the class was written, it is the base's, and pr-refresh owes a push", () => {
            expect(
                laneRedPredatesRelease({
                    laneFailedRunStartedAt: () => "2026-11-02T00:14:16Z",
                    lineage: containedLineage("2026-11-02T09:10:17Z"),
                })
            ).toBe(true);
        });

        it("started after it, it is the PR's own", () => {
            expect(
                laneRedPredatesRelease({
                    laneFailedRunStartedAt: () => "2026-11-02T09:30:00Z",
                    lineage: containedLineage("2026-11-02T09:10:17Z"),
                })
            ).toBe(false);
        });

        it("under a blocking RED, nothing is stale", () => {
            expect(
                laneRedPredatesRelease({
                    laneFailedRunStartedAt: () => "2026-11-02T00:14:16Z",
                    lineage: lineageOf([
                        {
                            sha: RED_SHA,
                            status: "red",
                            at: "2026-11-02T09:10:17Z",
                        },
                    ]),
                })
            ).toBe(false);
        });
    });
});
