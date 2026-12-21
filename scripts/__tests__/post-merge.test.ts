import {
    afterAll,
    afterEach,
    beforeAll,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from "vitest";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { ALLOWLIST_PATH } from "../check-gaps";
import { ALLOWLIST_COMMIT_SUBJECT } from "../gaps-sync";
import { BASE_BRANCH } from "../lib/branches";
import {
    cwdInside,
    mergedPrNumbers,
    mergedWorktree,
    pushRange,
    syncNotice,
} from "../lib/post-merge";
import {
    fastForward,
    fastForwardRefusal,
    gitErrorLine,
    removeMergedWorktree,
    strandedAllowlistOnly,
    syncSteps,
    tipHeldLine,
    type MergedWorktreeIo,
    type SyncIo,
} from "../post-merge";

describe("strandedAllowlistOnly (issue #5873)", () => {
    it("is true only for gaps:sync's own allowlist commits, all of them", () => {
        const sync = {
            subject: ALLOWLIST_COMMIT_SUBJECT,
            files: [ALLOWLIST_PATH],
        };
        expect(strandedAllowlistOnly([sync])).toBe(true);
        expect(strandedAllowlistOnly([sync, sync])).toBe(true);
        expect(strandedAllowlistOnly([])).toBe(false);
        expect(
            strandedAllowlistOnly([sync, { subject: "wip", files: ["a.ts"] }])
        ).toBe(false);
        expect(
            strandedAllowlistOnly([
                { ...sync, files: [ALLOWLIST_PATH, "a.ts"] },
            ])
        ).toBe(false);
        expect(
            strandedAllowlistOnly([{ ...sync, subject: "gaps:sync — other" }])
        ).toBe(false);
    });
});

describe("fastForwardRefusal (issue #6018)", () => {
    const untracked =
        "error: The following untracked working tree files would be overwritten by merge:\n\tc\nPlease move or remove them before you merge.\nAborting";

    it("reports git's own line, never 'diverged', when HEAD is on the base", () => {
        const msg = fastForwardRefusal({
            gitError: untracked,
            headOnBase: true,
            local: [],
        });
        expect(msg).not.toMatch(/diverged/);
        expect(msg).toContain(
            "git: error: The following untracked working tree files would be overwritten by merge:"
        );
    });

    it("says 'diverged' when HEAD is not an ancestor of the base, naming the local commits", () => {
        const msg = fastForwardRefusal({
            gitError: "fatal: Not possible to fast-forward, aborting.",
            headOnBase: false,
            local: [{ subject: "wip" }],
        });
        expect(msg).toMatch(/^it diverged from the base/);
        expect(msg).toContain('1 local commit(s) not on the base: "wip"');
        expect(msg).toContain(
            "git: fatal: Not possible to fast-forward, aborting."
        );
    });

    it("gitErrorLine takes the first non-blank line, with a fallback for silence", () => {
        expect(gitErrorLine("\n  fatal: x\nmore")).toBe("fatal: x");
        expect(gitErrorLine("")).toBe("git printed no error");
    });
});

describe("syncNotice (issue #5873)", () => {
    it("a green leg has none; a red one is keyed by its failing steps, so notifyOnce sends each distinct failure once", () => {
        expect(syncNotice([], "h")).toBeNull();
        expect(syncNotice(["fast-forward of /p"], "huawei")).toEqual({
            key: "fast-forward of /p",
            message: "post-merge sync red on huawei: fast-forward of /p",
        });
        expect(
            syncNotice(["fast-forward of /p", "worktree of PR #7"], "huawei")!
                .key
        ).toBe("fast-forward of /p; worktree of PR #7");
    });
});

describe("pushRange", () => {
    it("is before..after for a push onto an existing branch", () => {
        expect(pushRange("a1", "b2")).toBe("a1..b2");
    });
    it("is the tip alone when the push created the branch", () => {
        expect(pushRange("0".repeat(40), "b2")).toBe("b2~1..b2");
    });
});

describe("mergedPrNumbers", () => {
    it("reads the squash suffix, oldest first, once each", () => {
        expect(
            mergedPrNumbers([
                "feat: a (issue #5) (#12)",
                "gaps:sync allowlist",
                "fix: b (#9)",
                "again (#12)",
            ])
        ).toEqual([12, 9]);
    });
    it("ignores a number that is not the subject's suffix", () => {
        expect(mergedPrNumbers(["see #12 for why", "(#7) first"])).toEqual([]);
    });
});

describe("mergedWorktree", () => {
    it("derives the wt:new path from the head branch", () => {
        expect(mergedWorktree("/w/tolaria", "feat/issue-5644")).toBe(
            "/w/tolaria-issue-5644"
        );
        expect(mergedWorktree("/w/tolaria", "fix/issue-7")).toBe(
            "/w/tolaria-issue-7"
        );
    });
    it("reads a head branch as `gh()` prints it, trailing newline and all (issue #6083)", () => {
        // `gh()` keeps the newline; `issue-(\d+)$` did not match before it, so
        // every merged PR's worktree was silently skipped.
        expect(mergedWorktree("/w/tolaria", "fix/issue-6066\n")).toBe(
            "/w/tolaria-issue-6066"
        );
    });
    it("is null for a branch naming no issue", () => {
        expect(mergedWorktree("/w/tolaria", "hand-made-branch")).toBeNull();
    });
});

describe("removeMergedWorktree (issue #6083)", () => {
    const io = (head: string, exists = true) => {
        const lines: string[] = [];
        const calls: string[][] = [];
        const fake: MergedWorktreeIo = {
            headOf: () => head,
            exists: () => exists,
            cwds: () => "",
            git: (args) => {
                calls.push(args);
                return { ok: true };
            },
            log: (l) => lines.push(l),
        };
        return { fake, lines, calls };
    };

    it("removes the issue worktree of a head branch read with its trailing newline", () => {
        const { fake, lines, calls } = io("fix/issue-6066\n");
        expect(removeMergedWorktree("/w/tolaria", 6074, fake)).toBe(true);
        expect(calls).toContainEqual([
            "worktree",
            "remove",
            "--force",
            "/w/tolaria-issue-6066",
        ]);
        expect(lines).toEqual([
            "post-merge: PR #6074: worktree /w/tolaria-issue-6066 removed",
        ]);
    });

    it("logs a branch that maps to no issue worktree — never a silent success", () => {
        const { fake, lines, calls } = io("chore/some-slug\n");
        expect(removeMergedWorktree("/w/tolaria", 7, fake)).toBe(true);
        expect(calls).toEqual([]);
        expect(lines).toEqual([
            'post-merge: PR #7: head branch "chore/some-slug" maps to no issue worktree — nothing to remove',
        ]);
    });

    it("logs a worktree this machine does not hold", () => {
        const { fake, lines } = io("feat/issue-9", false);
        expect(removeMergedWorktree("/w/tolaria", 8, fake)).toBe(true);
        expect(lines).toEqual([
            "post-merge: PR #8: worktree /w/tolaria-issue-9 not on this machine",
        ]);
    });

    it("is red when the head branch cannot be read", () => {
        const { fake } = io("");
        fake.headOf = () => {
            throw new Error("gh: HTTP 502");
        };
        const err = vi.spyOn(console, "error").mockImplementation(() => {});
        expect(removeMergedWorktree("/w/tolaria", 9, fake)).toBe(false);
        err.mockRestore();
    });
});

describe("cwdInside", () => {
    const out = "p1\nn/w/other\np2\nn/w/tolaria-issue-5/convex";
    it("is true for a process working under the directory", () => {
        expect(cwdInside(out, "/w/tolaria-issue-5")).toBe(true);
    });
    it("is false for a sibling sharing the prefix", () => {
        expect(cwdInside("n/w/tolaria-issue-50/x", "/w/tolaria-issue-5")).toBe(
            false
        );
        expect(cwdInside(out, "/w/tolaria-issue-50")).toBe(false);
        expect(cwdInside("n/w/tolaria-issue-5", "/w/tolaria-issue-50")).toBe(
            false
        );
    });
});

/**
 * A fresh, isolated copy of a prepared fixture root (`origin.git` + the
 * `primary` and `pusher` clones). The fixture's git history is ~12-17 `git`
 * spawns; building it once per `describe` and copying it per test keeps every
 * test on an identical, unshared state without paying the spawns each time
 * (issue #7859: a fixed hook budget over a growing spawn count timed out under
 * batch health). A clone records its remote as an absolute path, so each copy's
 * `origin` is repointed at its own `origin.git`.
 */
function copyFixture(template: string, to: string): void {
    cpSync(template, to, { recursive: true });
    for (const who of ["primary", "pusher"]) {
        const r = spawnSync(
            "git",
            ["remote", "set-url", "origin", join(to, "origin.git")],
            { cwd: join(to, who), encoding: "utf8" }
        );
        // A silent failure would leave the copy pushing into the template.
        if (r.status !== 0) {
            throw new Error(
                `copyFixture: set-url failed for ${who}: ${r.stderr}`
            );
        }
    }
}

/** The template build is ~17 git spawns: give it its own budget, not the 10 s hook default. */
const FIXTURE_BUILD_TIMEOUT_MS = 60_000;

const removeDir = (path: string) =>
    rmSync(path, {
        recursive: true,
        force: true,
        maxRetries: 10,
        retryDelay: 100,
    });

describe("fastForward", () => {
    let dir: string;
    let template: string;
    const git = (args: string[], cwd: string) =>
        spawnSync("git", args, { cwd, encoding: "utf8" });

    beforeAll(() => {
        template = mkdtempSync(join(tmpdir(), "post-merge-template-"));
        const dir = template;
        git(["init", "-q", "--bare", "-b", BASE_BRANCH, "origin.git"], dir);
        git(["clone", "-q", "origin.git", "primary"], dir);
        git(["clone", "-q", "origin.git", "pusher"], dir);
        for (const [who, file] of [
            ["primary", "a"],
            ["pusher", "b"],
        ]) {
            const cwd = join(dir, who);
            git(["config", "user.email", "t@t"], cwd);
            git(["config", "user.name", "t"], cwd);
            git(["checkout", "-q", "-B", BASE_BRANCH], cwd);
            writeFileSync(join(cwd, file), file);
            git(["add", "."], cwd);
            git(["commit", "-qm", file], cwd);
        }
        git(["push", "-q", "origin", BASE_BRANCH], join(dir, "primary"));
        git(["fetch", "-q"], join(dir, "pusher"));
        git(
            ["reset", "-q", "--hard", `origin/${BASE_BRANCH}`],
            join(dir, "pusher")
        );
        writeFileSync(join(dir, "pusher", "c"), "c");
        git(["add", "."], join(dir, "pusher"));
        git(["commit", "-qm", "c"], join(dir, "pusher"));
        git(["push", "-q", "origin", BASE_BRANCH], join(dir, "pusher"));
    }, FIXTURE_BUILD_TIMEOUT_MS);
    afterAll(() => removeDir(template));

    beforeEach(() => {
        dir = mkdtempSync(join(tmpdir(), "post-merge-"));
        copyFixture(template, dir);
    });
    afterEach(() => removeDir(dir));

    it("moves the base branch onto the pushed tip", () => {
        const primary = join(dir, "primary");
        expect(fastForward(primary)).toBe(true);
        expect(git(["rev-parse", "HEAD"], primary).stdout).toBe(
            git(["rev-parse", `origin/${BASE_BRANCH}`], primary).stdout
        );
    });

    it("heals a primary whose only divergence is stranded gaps:sync allowlist commits (issue #5873)", () => {
        const primary = join(dir, "primary");
        mkdirSync(join(primary, dirname(ALLOWLIST_PATH)), { recursive: true });
        writeFileSync(join(primary, ALLOWLIST_PATH), "{}");
        git(["add", "--", ALLOWLIST_PATH], primary);
        git(
            ["commit", "-qm", ALLOWLIST_COMMIT_SUBJECT, "--", ALLOWLIST_PATH],
            primary
        );
        // Diverged for real: the base moved under it (fetched), the local
        // commit is not on it.
        git(["fetch", "-q"], primary);
        expect(
            git(["merge", "--ff-only", `origin/${BASE_BRANCH}`], primary).status
        ).not.toBe(0);
        expect(fastForward(primary)).toBe(true);
        expect(git(["rev-parse", "HEAD"], primary).stdout).toBe(
            git(["rev-parse", `origin/${BASE_BRANCH}`], primary).stdout
        );
        expect(
            git(
                ["rev-list", `origin/${BASE_BRANCH}..HEAD`],
                primary
            ).stdout.trim()
        ).toBe("");
    });

    it("names git's refusal, not 'diverged', when an untracked file blocks a clean fast-forward (issue #6018)", () => {
        const primary = join(dir, "primary");
        writeFileSync(join(primary, "c"), "in the way");
        const errors: string[] = [];
        const spy = vi
            .spyOn(console, "error")
            .mockImplementation((m: string) => void errors.push(m));
        try {
            expect(fastForward(primary)).toBe(false);
        } finally {
            spy.mockRestore();
        }
        expect(errors.join("\n")).not.toMatch(/diverged/);
        expect(errors.join("\n")).toMatch(/untracked working tree files/);
    });

    it("refuses — and leaves standing — any other local commit", () => {
        const primary = join(dir, "primary");
        writeFileSync(join(primary, "wip.ts"), "x");
        git(["add", "."], primary);
        git(["commit", "-qm", "wip"], primary);
        const before = git(["rev-parse", "HEAD"], primary).stdout;
        expect(fastForward(primary)).toBe(false);
        expect(git(["rev-parse", "HEAD"], primary).stdout).toBe(before);
    });

    it("leaves a checkout on another branch alone", () => {
        const primary = join(dir, "primary");
        git(["checkout", "-q", "-b", "wip"], primary);
        const before = git(["rev-parse", "HEAD"], primary).stdout;
        expect(fastForward(primary)).toBe(false);
        expect(git(["rev-parse", "HEAD"], primary).stdout).toBe(before);
    });

    /** The pusher lands one more commit `d` after `c`; returns `c`'s sha. */
    const pushD = (): string => {
        const pusher = join(dir, "pusher");
        const c = git(["rev-parse", "HEAD"], pusher).stdout.trim();
        writeFileSync(join(pusher, "d"), "d");
        git(["add", "."], pusher);
        git(["commit", "-qm", "d"], pusher);
        git(["push", "-q", "origin", BASE_BRANCH], pusher);
        return c;
    };

    it("fast-forwards to the GIVEN tip, not past it (ADR 0157, issue #6247)", () => {
        const primary = join(dir, "primary");
        const c = pushD();
        expect(fastForward(primary, c)).toBe(true);
        expect(git(["rev-parse", "HEAD"], primary).stdout.trim()).toBe(c);
        expect(git(["rev-parse", "HEAD"], primary).stdout).not.toBe(
            git(["rev-parse", `origin/${BASE_BRANCH}`], primary).stdout
        );
    });

    describe("syncSteps — the derived-fresh predicate decides the move (ADR 0157 § Option 1b)", () => {
        const io = (judge: SyncIo["judge"]): SyncIo => ({
            judge,
            removeWorktree: () => true,
        });
        const quiet = () => {
            const spy = vi.spyOn(console, "log").mockImplementation(() => {});
            return () => spy.mockRestore();
        };

        it("a derived-stale tip holds the primary where it is — and is not a failed step", () => {
            const primary = join(dir, "primary");
            const before = git(["rev-parse", "HEAD"], primary).stdout.trim();
            const after = git(
                ["rev-parse", "HEAD"],
                join(dir, "pusher")
            ).stdout.trim();
            const restore = quiet();
            try {
                expect(
                    syncSteps(
                        primary,
                        before,
                        after,
                        io(() => ({ kind: "stale", why: "header drift" }))
                    )
                ).toEqual([]);
            } finally {
                restore();
            }
            expect(git(["rev-parse", "HEAD"], primary).stdout.trim()).toBe(
                before
            );
        });

        it("a derived-fresh tip is fast-forwarded to", () => {
            const primary = join(dir, "primary");
            const before = git(["rev-parse", "HEAD"], primary).stdout.trim();
            const after = git(
                ["rev-parse", "HEAD"],
                join(dir, "pusher")
            ).stdout.trim();
            expect(
                syncSteps(
                    primary,
                    before,
                    after,
                    io(() => ({ kind: "fresh" }))
                )
            ).toEqual([]);
            expect(git(["rev-parse", "HEAD"], primary).stdout.trim()).toBe(
                after
            );
        });

        it("tipHeldLine: silent on fresh, says 'regardless' on unjudged, names the stale reason and the ADR", () => {
            expect(tipHeldLine("abc", "/p", { kind: "fresh" })).toBeNull();
            expect(
                tipHeldLine("abcdef0123456789", "/p", {
                    kind: "unjudged",
                    why: "elsewhere",
                })
            ).toMatch(/abcdef0123 .*elsewhere.*regardless/);
            expect(
                tipHeldLine("abcdef0123456789", "/p", {
                    kind: "stale",
                    why: "header drift",
                })
            ).toMatch(/derived-stale \(header drift\) — \/p stays .*ADR 0157/);
        });
    });
});
