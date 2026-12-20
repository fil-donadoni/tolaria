/**
 * The repository a checkout belongs to, and the `gh` call that reaches it.
 *
 * These helpers lived in the health verdict store until issue #12440 deleted
 * the store (ADR 0191 §9): the heartbeat, `owner-merge` and `pr-gate` still
 * need the repository name, the machine name and an injectable `gh`.
 */
import { spawnSync } from "node:child_process";
import { hostname } from "node:os";

export interface GhResult {
    status: number | null;
    stdout: string;
    stderr: string;
}

/** Runs `gh <args>`; injectable so tests drive a caller with a fake. */
export type GhRunner = (args: string[]) => GhResult;

export const realGh: GhRunner = (args) => {
    const r = spawnSync("gh", args, { encoding: "utf8", timeout: 30_000 });
    return {
        status: r.status,
        stdout: r.stdout ?? "",
        stderr: r.stderr ?? r.error?.message ?? "",
    };
};

/** `owner/name` from the origin remote URL (ssh or https). */
export function repoFromRemote(url: string): string | null {
    const m = /github\.com[:/]([^/\s]+\/[^/\s]+?)(?:\.git)?\/?$/.exec(
        url.trim()
    );
    return m ? m[1] : null;
}

/** The mark a GitHub-hosted runner's machine name carries (issue #5858):
 *  its hostname is an ephemeral VM's, so without it a hosted heartbeat reads
 *  like any other machine's. */
export const HOSTED_MACHINE_PREFIX = "github-hosted/";

/** This machine's name — prefixed on a GitHub-hosted runner. */
export function machineName(env: NodeJS.ProcessEnv = process.env): string {
    const host = hostname().replace(/\.local$/, "");
    return env.GITHUB_ACTIONS === "true" &&
        env.RUNNER_ENVIRONMENT === "github-hosted"
        ? `${HOSTED_MACHINE_PREFIX}${host}`
        : host;
}

/** `owner/name` of the repository `root` is a checkout of. */
export function originRepo(root: string): string {
    // `gh`'s own override (`OWNER/REPO`): a checkout whose origin is not the
    // repository meant — a fixture, a mirror — names it here.
    const pinned = process.env.GH_REPO;
    if (pinned && /^[^/\s]+\/[^/\s]+$/.test(pinned)) return pinned;
    const r = spawnSync("git", ["remote", "get-url", "origin"], {
        cwd: root,
        encoding: "utf8",
    });
    const repo = r.status === 0 ? repoFromRemote(r.stdout) : null;
    if (repo === null)
        throw new Error(
            `the origin remote of ${root} names no GitHub repository`
        );
    return repo;
}
