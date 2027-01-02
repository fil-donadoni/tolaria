// `bun run release --pick <sha>` — one base commit on the release branch,
// without the rest of the base (ADR 0191 §4 amendment, issue #15700).
//
//   1. the commit is cherry-picked onto the release tip in a throwaway
//      worktree, and the tree it makes is checked there: no gate ever saw it;
//   2. the base gets a merge commit whose parents are the base tip and the
//      pick and whose tree is the base's own. The base already holds the
//      change, so nothing is merged and nothing can conflict; what it buys is
//      that the release branch stays an ancestor of the base and the next
//      `release` is a fast-forward again;
//   3. both branches are pushed with `--atomic`: both move or neither does.
//
// A commit that sits directly on the released content needs none of it: the
// release branch fast-forwards to it. Nothing here passes `--force`.

import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { BranchConfig } from "./branches";

/** The pick cannot be released. Nothing was pushed. */
export class PickRefusal extends Error {}

/** How often the push is rebuilt when the base moves under it. */
const PUSH_ATTEMPTS = 3;

export interface PickOptions {
    cwd: string;
    /** The commit to ship, as it landed on the base branch. */
    ref: string;
    branches: BranchConfig;
    dryRun: boolean;
    /** Judges the picked tree in `dir`; null = good, else why not. */
    check: (dir: string) => string | null;
    log: (line: string) => void;
}

function tryGit(
    args: string[],
    cwd: string
): { ok: boolean; out: string; err: string } {
    const r = spawnSync("git", args, {
        encoding: "utf8",
        cwd,
        // The messages read here are git's English ones.
        env: { ...process.env, LC_ALL: "C" },
    });
    return {
        ok: r.status === 0,
        out: (r.stdout ?? "").trim(),
        err: (r.stderr ?? "").trim(),
    };
}

function git(args: string[], cwd: string): string {
    const r = tryGit(args, cwd);
    if (!r.ok) throw new Error(`git ${args.join(" ")} failed: ${r.err}`);
    return r.out;
}

/**
 * Cherry-picks `sha` in `dir` (at the release tip); returns the new commit.
 *
 * The `regenerated` merge driver (`.gitattributes`) is switched to one that
 * always fails: the real one keeps one side, reports success and leaves the
 * file to a regeneration step a release never runs, so the pick would ship
 * without its half of that file. Failing makes it the conflict it is.
 */
function cherryPick(sha: string, dir: string, release: string): string {
    const r = tryGit(
        ["-c", "merge.regenerated.driver=false", "cherry-pick", "-x", sha],
        dir
    );
    if (r.ok) return git(["rev-parse", "HEAD"], dir);
    const conflicts = git(["diff", "--name-only", "--diff-filter=U"], dir);
    if (conflicts !== "")
        throw new PickRefusal(
            `${sha.slice(0, 8)} conflicts with ${release} in ${conflicts.split("\n").join(", ")}: it needs commits that are not released yet`
        );
    if (/is now empty/.test(`${r.out}\n${r.err}`))
        throw new PickRefusal(
            `the change of ${sha.slice(0, 8)} is already on ${release}`
        );
    throw new Error(`git cherry-pick ${sha} failed: ${r.err}`);
}

/**
 * Ships `ref` alone and returns the sha the release branch now holds (on a dry
 * run, the sha it would hold). Throws `PickRefusal`, with nothing pushed, when
 * the commit cannot be released this way.
 */
export function releasePick(o: PickOptions): string {
    const { cwd, log } = o;
    const { base, release } = o.branches;
    const fetchTips = () => {
        git(["fetch", "-q", "origin", base, release], cwd);
        return {
            baseTip: git(["rev-parse", `origin/${base}`], cwd),
            releaseTip: git(["rev-parse", `origin/${release}`], cwd),
        };
    };
    const isAncestor = (a: string, b: string) =>
        tryGit(["merge-base", "--is-ancestor", a, b], cwd).ok;
    const tree = (sha: string) => git(["rev-parse", `${sha}^{tree}`], cwd);

    const { baseTip, releaseTip } = fetchTips();
    const parsed = tryGit(
        ["rev-parse", "--verify", "--quiet", `${o.ref}^{commit}`],
        cwd
    );
    if (!parsed.ok) throw new PickRefusal(`${o.ref} is not a commit`);
    const sha = parsed.out;
    const short = sha.slice(0, 8);
    if (isAncestor(sha, releaseTip))
        throw new PickRefusal(`${short} is already on ${release}`);
    if (!isAncestor(sha, baseTip))
        throw new PickRefusal(`${short} is not on ${base}: merge its PR first`);
    if (!isAncestor(releaseTip, baseTip))
        throw new PickRefusal(
            `${release} has a commit ${base} lacks: merge ${release} into ${base} first`
        );
    if (tryGit(["rev-parse", "--verify", "--quiet", `${sha}^2`], cwd).ok)
        throw new PickRefusal(`${short} is a merge commit`);

    if (isAncestor(releaseTip, sha) && tree(`${sha}^`) === tree(releaseTip)) {
        if (o.dryRun) {
            log(`would fast-forward ${release} to ${short}`);
            return sha;
        }
        git(
            ["push", "--no-verify", "origin", `${sha}:refs/heads/${release}`],
            cwd
        );
        log(`${release} → ${short} (fast-forward)`);
        return sha;
    }

    const tmp = mkdtempSync(join(tmpdir(), "release-pick-"));
    const dir = join(tmp, "tree");
    try {
        git(["worktree", "add", "-q", "--detach", dir, releaseTip], cwd);
        const picked = cherryPick(sha, dir, release);
        if (o.dryRun) {
            log(`${short} applies cleanly; would ship it alone on ${release}`);
            return picked;
        }
        const failure = o.check(dir);
        if (failure !== null)
            throw new PickRefusal(
                `${short} does not stand alone on ${release}: ${failure}`
            );
        pushBoth(picked, short, fetchTips);
        return picked;
    } finally {
        tryGit(["worktree", "remove", "--force", dir], cwd);
        try {
            rmSync(tmp, { recursive: true, force: true });
        } catch {
            log(`left behind: ${tmp}`);
        }
        tryGit(["worktree", "prune"], cwd);
    }

    function pushBoth(
        picked: string,
        of: string,
        tips: typeof fetchTips
    ): void {
        let refusal = "";
        for (let attempt = 1; attempt <= PUSH_ATTEMPTS; attempt++) {
            const now = tips();
            // A push whose answer was lost may still have landed.
            if (now.releaseTip === picked) return;
            const reconciled = git(
                [
                    "commit-tree",
                    tree(now.baseTip),
                    "-p",
                    now.baseTip,
                    "-p",
                    picked,
                    "-m",
                    `release: reconcile ${release} after the pick of ${of}`,
                ],
                cwd
            );
            const push = tryGit(
                [
                    "push",
                    "--no-verify",
                    "--atomic",
                    "origin",
                    `${picked}:refs/heads/${release}`,
                    `${reconciled}:refs/heads/${base}`,
                ],
                cwd
            );
            if (push.ok) {
                log(
                    `${release} → ${picked.slice(0, 8)} (pick of ${of}); ${base} → ${reconciled.slice(0, 8)}`
                );
                return;
            }
            refusal = push.err;
        }
        throw new PickRefusal(
            `the push was rejected ${PUSH_ATTEMPTS} times, neither branch moved: ${refusal}`
        );
    }
}
