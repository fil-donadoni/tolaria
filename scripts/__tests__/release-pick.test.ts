// `bun run release --pick <sha>` (issue #15700): one base commit reaches the
// release branch alone, and the release branch stays an ancestor of the base
// so the next fast-forward still works. Real git, on throwaway repositories.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PickRefusal, releasePick } from "../lib/release-pick";

const branches = { base: "base", release: "prod" };
let root: string;
let repo: string;

function git(...args: string[]): string {
    return execFileSync("git", args, {
        cwd: repo,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
    }).trim();
}

/** Commits `content` to `file` on the base branch and pushes it. */
function land(file: string, content: string): string {
    writeFileSync(join(repo, file), content);
    git("add", "-A");
    git("commit", "-q", "-m", `change ${file}`);
    git("push", "-q", "origin", "base");
    return git("rev-parse", "HEAD");
}

const remote = (branch: string) =>
    git("ls-remote", "origin", `refs/heads/${branch}`).split("\t")[0];
const fileAt = (sha: string, file: string) => git("show", `${sha}:${file}`);
const isAncestor = (a: string, b: string) => {
    try {
        git("merge-base", "--is-ancestor", a, b);
        return true;
    } catch {
        return false;
    }
};

function pick(
    ref: string,
    over: {
        dryRun?: boolean;
        check?: (dir: string) => string | null;
    } = {}
): string {
    return releasePick({
        cwd: repo,
        ref,
        branches,
        dryRun: false,
        check: () => null,
        log: () => {},
        ...over,
    });
}

beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "release-pick-test-"));
    repo = join(root, "repo");
    execFileSync("git", ["init", "-q", "--bare", join(root, "origin.git")]);
    execFileSync("git", ["init", "-q", "-b", "base", repo]);
    git("config", "user.email", "t@example.com");
    git("config", "user.name", "t");
    git("config", "commit.gpgsign", "false");
    git("remote", "add", "origin", join(root, "origin.git"));
    writeFileSync(join(repo, "a.txt"), "a0\n");
    writeFileSync(join(repo, "b.txt"), "b0\n");
    git("add", "-A");
    git("commit", "-q", "-m", "start");
    git("push", "-q", "origin", "base", "base:prod");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("releasePick", () => {
    it("ships the picked commit alone and keeps the next release a fast-forward", () => {
        land("a.txt", "unreleased\n");
        const fix = land("b.txt", "fixed\n");
        const baseBefore = remote("base");

        const shipped = pick(fix);

        expect(remote("prod")).toBe(shipped);
        expect(fileAt(shipped, "b.txt")).toBe("fixed");
        expect(fileAt(shipped, "a.txt")).toBe("a0");
        // The base holds the same tree as before, and now contains the pick.
        expect(git("rev-parse", `${remote("base")}^{tree}`)).toBe(
            git("rev-parse", `${baseBefore}^{tree}`)
        );
        expect(isAncestor(baseBefore, remote("base"))).toBe(true);
        expect(isAncestor(remote("prod"), remote("base"))).toBe(true);
    });

    it("picks a second time after a first pick", () => {
        land("a.txt", "unreleased\n");
        pick(land("b.txt", "fixed\n"));
        git("pull", "-q", "--ff-only", "origin", "base");
        const shipped = pick(land("b.txt", "fixed twice\n"));
        expect(fileAt(shipped, "b.txt")).toBe("fixed twice");
        expect(fileAt(shipped, "a.txt")).toBe("a0");
        expect(isAncestor(remote("prod"), remote("base"))).toBe(true);
    });

    it("fast-forwards when the fix is the next unreleased commit, leaving later ones behind", () => {
        const fix = land("b.txt", "fixed\n");
        const later = land("a.txt", "unreleased\n");
        expect(pick(fix)).toBe(fix);
        expect(remote("prod")).toBe(fix);
        expect(remote("base")).toBe(later);
    });

    it("refuses a conflict and pushes nothing", () => {
        land("b.txt", "unreleased rewrite\n");
        const fix = land("b.txt", "fix on the rewrite\n");
        const before = [remote("prod"), remote("base")];
        expect(() => pick(fix)).toThrow(PickRefusal);
        expect(() => pick(fix)).toThrow(/b\.txt/);
        expect([remote("prod"), remote("base")]).toEqual(before);
    });

    it("refuses when both sides changed a regenerated file, whose merge driver would drop the pick's half", () => {
        // `.gitattributes` `merge=regenerated`: the driver keeps one side and
        // reports success, for a later step that a release never runs.
        git("config", "merge.regenerated.driver", "true");
        land(".gitattributes", "gen.txt merge=regenerated\n");
        land("gen.txt", "g0\n");
        git("push", "-q", "origin", "base:prod");
        land("gen.txt", "unreleased\n");
        const fix = land("gen.txt", "fix\n");
        const before = [remote("prod"), remote("base")];
        expect(() => pick(fix)).toThrow(/conflicts.*gen\.txt/);
        expect([remote("prod"), remote("base")]).toEqual(before);
    });

    it("refuses when the check on the picked tree fails, and pushes nothing", () => {
        land("a.txt", "unreleased\n");
        const fix = land("b.txt", "fixed\n");
        const before = [remote("prod"), remote("base")];
        expect(() => pick(fix, { check: () => "tsc: 1 error" })).toThrow(
            /tsc: 1 error/
        );
        expect([remote("prod"), remote("base")]).toEqual(before);
    });

    it("checks the picked tree, not the base's", () => {
        land("a.txt", "unreleased\n");
        const fix = land("b.txt", "fixed\n");
        let seen = "";
        pick(fix, {
            check: (dir) => {
                seen = execFileSync("cat", ["a.txt", "b.txt"], {
                    cwd: dir,
                    encoding: "utf8",
                });
                return null;
            },
        });
        expect(seen).toBe("a0\nfixed\n");
    });

    it("pushes nothing on a dry run, and leaves no worktree", () => {
        land("a.txt", "unreleased\n");
        const fix = land("b.txt", "fixed\n");
        const before = [remote("prod"), remote("base")];
        pick(fix, { dryRun: true });
        expect([remote("prod"), remote("base")]).toEqual(before);
        expect(git("worktree", "list").split("\n")).toHaveLength(1);
    });

    it("rebuilds the reconciliation when the base moved during the check", () => {
        land("a.txt", "unreleased\n");
        const fix = land("b.txt", "fixed\n");
        let moved = "";
        const shipped = pick(fix, {
            check: () => {
                moved = land("c.txt", "landed meanwhile\n");
                return null;
            },
        });
        expect(remote("prod")).toBe(shipped);
        expect(isAncestor(moved, remote("base"))).toBe(true);
        expect(fileAt(remote("base"), "c.txt")).toBe("landed meanwhile");
    });

    it("refuses a commit already released, picked before, or not on the base", () => {
        expect(() => pick(remote("prod"))).toThrow(/already/);

        land("a.txt", "unreleased\n");
        const fix = land("b.txt", "fixed\n");
        pick(fix);
        expect(() => pick(fix)).toThrow(/already/);

        git("checkout", "-q", "-b", "side");
        writeFileSync(join(repo, "d.txt"), "side\n");
        git("add", "-A");
        git("commit", "-q", "-m", "side");
        expect(() => pick(git("rev-parse", "HEAD"))).toThrow(/not on base/);
        expect(() => pick("nope")).toThrow(/not a commit/);
    });
});
