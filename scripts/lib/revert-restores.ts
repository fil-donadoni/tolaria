/**
 * Does a tree restore paths to the parent of the commits it reverts? The
 * predicate behind the lane's exemption (issue #7658): a **pure revert**
 * (`pureRevertOf`: every changed path, whatever its class) runs the short
 * `revert` lane (the lane classifier, `check-lane.ts`). `check:ui`'s twin exemption died with the
 * scoper (ADR 0191 §6, issue #12435).
 *
 * It says only this: these files return to bytes that already landed
 * through the gate; nothing else is claimed. Git is the only I/O, and any
 * read that fails answers "not restored": the exemption is lost, never
 * granted.
 */
import { execFileSync } from "node:child_process";

function gitIn(root: string): (args: string[]) => string | null {
    return (args) => {
        try {
            return execFileSync("git", args, {
                cwd: root,
                encoding: "utf8",
                stdio: ["ignore", "pipe", "ignore"],
                maxBuffer: 64 * 1024 * 1024,
            }).trim();
        } catch {
            return null;
        }
    };
}

/**
 * Does the tree at `root` (its HEAD) restore every one of `paths` to the
 * parent of the reverted commits? Each commit must be in HEAD's history — a
 * revert of a commit that never landed proves nothing — and each path's blob
 * at HEAD must equal its blob at the parent of the OLDEST reverted commit
 * touching it (a revert set, issue #6766: the culprit and the later commits
 * reverted with it), absent on both sides counting as equal; a path none of
 * them touched loses it. No commit → false; no path → true (the caller
 * decides whether an empty set may be exempt).
 */
export function restoresParent(
    reverted: string | readonly string[],
    paths: readonly string[],
    root: string
): boolean {
    const commits = typeof reverted === "string" ? [reverted] : reverted;
    if (commits.length === 0) return false;
    const git = gitIn(root);
    const own = new Map<string, Set<string>>();
    for (const c of commits) {
        if (git(["merge-base", "--is-ancestor", c, "HEAD"]) === null)
            return false;
        if (git(["rev-parse", "--verify", `${c}^`]) === null) return false;
        // Only the reverted commits' own paths: a PR that restores some
        // other file to an old state is not this revert.
        const touched = git([
            "diff-tree",
            "--no-commit-id",
            "--name-only",
            "-r",
            `${c}^`,
            c,
        ]);
        if (touched === null) return false;
        own.set(c, new Set(touched.split("\n").filter(Boolean)));
    }
    const isAncestor = (a: string, b: string) =>
        git(["merge-base", "--is-ancestor", a, b]) !== null;
    // `ls-tree` prints nothing for an absent path and fails on a git error:
    // absent on both sides is equal, an error on both sides is not.
    const blob = (rev: string, p: string) => git(["ls-tree", rev, "--", p]);
    return paths.every((p) => {
        const touching = commits.filter((c) => own.get(c)?.has(p));
        const oldest = touching.find((c) =>
            touching.every((o) => o === c || isAncestor(c, o))
        );
        if (oldest === undefined) return false;
        const head = blob("HEAD", p);
        const parent = blob(`${oldest}^`, p);
        return head !== null && parent !== null && head === parent;
    });
}

const REVERTS_COMMIT = /^This reverts commit ([0-9a-f]{40})\b/gm;

/**
 * The full shas the `This reverts commit <sha>` lines of `messages` name —
 * the line `git revert` writes, and the RED ladder's revert set carries one
 * per commit (`health-revert-set.ts`, `git revert --no-edit`). In first-seen
 * order, without repeats. Pure.
 */
export function revertedCommitsInMessages(messages: string): string[] {
    return [
        ...new Set([...messages.matchAll(REVERTS_COMMIT)].map((m) => m[1])),
    ];
}

/**
 * Is the diff `base...HEAD` at `root` a **pure revert** (issue #7658)? The
 * commits of the branch (`base..HEAD`) name the reverted commits, none of
 * which is itself a revert, and every changed path — deleted ones included,
 * renames split into their two sides — is byte-identical to its culprit's
 * parent (`restoresParent`). A hand edit on the branch, on a path the
 * culprit touched or on any other, loses it. Returns the reverted shas, or
 * null when the diff is not a pure revert or anything cannot be read.
 *
 * A revert of a revert ("Reapply …") is refused: its "parent" holds the
 * culprit's bytes, the very change a RED proved bad. Read from git, never a
 * PR body: the queue's draft carries Mergify's body, and the revert commits
 * survive its rebase with their messages.
 */
export function pureRevertOf(base: string, root: string): string[] | null {
    const git = gitIn(root);
    // `--no-renames`: a rename would list only its new side, and a deleted
    // path paired with a similar added one would never be judged.
    const diff = git([
        "diff",
        "-z",
        "--no-renames",
        "--name-only",
        `${base}...HEAD`,
    ]);
    if (diff === null) return null;
    const changed = diff.split("\0").filter((p) => p.length > 0);
    if (changed.length === 0) return null;
    const log = git(["log", "--format=%B", `${base}..HEAD`]);
    if (log === null) return null;
    const reverted = revertedCommitsInMessages(log);
    if (reverted.length === 0) return null;
    for (const c of reverted) {
        const message = git(["log", "-1", "--format=%B", c]);
        if (message === null || revertedCommitsInMessages(message).length > 0)
            return null;
    }
    return restoresParent(reverted, changed, root) ? reverted : null;
}

/**
 * The PR-body line the RED ladder's revert carries (issue #6071, ADR 0156
 * Amendment II): it names the reverted commit. It was `check:ui`'s exemption
 * line until the scoper was deleted (ADR 0191 §6, issue #12435); the
 * ladder's revert set still reads it back (`scenario-retire.ts`).
 */
export function revertRestoresLine(culpritSha: string): string {
    return `check:ui: revert of ${culpritSha} restores its parent on every DOM path`;
}
const REVERT_RESTORES_LINE =
    /^check:ui: revert of ([0-9a-f]{40}) restores its parent on every DOM path[ \t]*$/m;
/** Every full sha a `revertRestoresLine` names — one per reverted commit of
 *  a revert set (issue #6766) — in body order. */
export function revertedCommitsOf(prBody: string): string[] {
    return [
        ...prBody.matchAll(new RegExp(REVERT_RESTORES_LINE.source, "gm")),
    ].map((m) => m[1]);
}
/** The full sha a `revertRestoresLine` names, or `null` when there is none. */
export function revertedCommitOf(prBody: string): string | null {
    return REVERT_RESTORES_LINE.exec(prBody)?.[1] ?? null;
}
