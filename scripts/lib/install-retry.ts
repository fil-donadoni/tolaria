/**
 * `worktree:init`'s `bun install`, retried once before the step is recorded
 * failed (issue #11703).
 *
 * A fresh GitHub-hosted VM fetches every tarball from the registry. A registry
 * glitch there (PR #11547's `audit plan` job, run 46891797176:
 * `Integrity check failed for tarball: pixi-filters` after a 5-minute stall)
 * reds a job whose code never ran, and a red entry check is a `land-failed`
 * repair pick. A second fetch clears a transient fault; a real fault (a
 * drifted `bun.lock` under `--frozen-lockfile`, a missing package) fails
 * both times and stays red.
 *
 * Builtins only, like every module `bootstrap-worktree.ts` imports
 * (`worktree-bootstrap.test.ts` pins it): it runs before `node_modules`
 * exists.
 */
import { spawnSync } from "node:child_process";

/** One retry: the fault this covers is transient, and each attempt can take
 *  minutes on a stalled registry. */
export const INSTALL_ATTEMPTS = 2;

/**
 * Runs `attempt` until it returns true or `attempts` runs have failed.
 * `onRetry(n)` is called before run `n` (2, 3, …), so the log says why a
 * second install starts.
 */
export function runWithRetry(
    attempt: () => boolean,
    attempts: number = INSTALL_ATTEMPTS,
    onRetry: (n: number) => void = () => {}
): boolean {
    for (let n = 1; n <= attempts; n++) {
        if (n > 1) onRetry(n);
        if (attempt()) return true;
    }
    return false;
}

/** `bun install` in `cwd`, `--frozen-lockfile` when `frozen`, with output on
 *  the job log; true when one of the `INSTALL_ATTEMPTS` runs passed. */
export function installDeps(cwd: string, frozen: boolean): boolean {
    const args = ["install", ...(frozen ? ["--frozen-lockfile"] : [])];
    return runWithRetry(
        () => spawnSync("bun", args, { stdio: "inherit", cwd }).status === 0,
        INSTALL_ATTEMPTS,
        (n) =>
            console.error(
                `worktree:init — bun install failed, attempt ${n} of ${INSTALL_ATTEMPTS}`
            )
    );
}
