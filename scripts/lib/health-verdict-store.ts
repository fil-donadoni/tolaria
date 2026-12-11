/**
 * The health verdict as SHARED state (issue #5462, ADR 0154 §9).
 *
 * A health verdict used to be a local file — `last.json` plus the `RED`
 * marker under `.claude/telemetry/health/` — so a second machine could not
 * see a red found on the first: its `queue:plan` kept picking from a tip it
 * could not know was broken. Every reader now goes through ONE interface,
 * `VerdictStore`, a commit status on the gated sha, `context=health` — state
 * success / failure / error / pending for GREEN / RED / infra / AMBER, the
 * description `STATUS · step · machine[ · tests: …][ · more: N][ · log: …]`, the target
 * URL the log when it is one. Read back with one GraphQL call over the base
 * branch's history. (A second, local-file backend lived here until issue
 * #5655: with the pass and the workflows on GitHub, one machine's files no
 * longer carry a verdict.) `health-main` keeps writing its own run record,
 * `last.json`, beside its logs — a record no store carries.
 *
 * Semantics:
 *
 *  - **Last writer per sha wins** — except that an `infra` write never
 *    replaces a GREEN or RED for the same sha (an infra run proves nothing,
 *    so it may not erase what a completed run proved).
 *  - **AMBER.** A repair PR for a RED tip landed, AND its lane ran the
 *    failing test files the RED verdict names, explicitly (`land`'s repair
 *    proof). The lineage is then AMBER: picks and non-repair landings resume
 *    at once instead of waiting the 35–45 min a health run takes to confirm.
 *    The next GREEN clears it. A RED on an AMBER lineage is the SECOND RED —
 *    the repair did not hold — and stops the loop with a notification.
 *  - **A Contained RED** (ADR 0163) stops the release, not the queue. It stays
 *    a RED — the status stays `failure`, the description carries the class —
 *    so the two questions a lineage answers come apart: `lineageBlocks` (does
 *    the queue hold?) lets it through, `lineageRedStands` (is there a RED to
 *    repair?) does not. A RED with no class blocks: a classification bug stops
 *    the queue instead of letting it run.
 *  - The **lineage** is the run of verdicts since the last GREEN, newest
 *    first in COMMIT order: a RED written late about a tip OLDER than the
 *    repair is not a second red (the repair is already ahead of it).
 *
 * Node builtins plus `lib/branches.ts` only: `health-main.ts` imports this,
 * and it runs before `node_modules` may exist.
 */
import { spawnSync } from "node:child_process";
import { hostname } from "node:os";
import { join } from "node:path";
import { BASE_BRANCH } from "./branches";
import { failingFiles, isEvidenceFor } from "./health-evidence";
import type { HealthStatus } from "./health-verdict";

/** Where `health-main`'s run record and logs live, relative to the primary checkout. */
export const HEALTH_DIR_REL = join(".claude", "telemetry", "health");

/** The GitHub commit-status context the verdict is written under. */
export const HEALTH_CONTEXT = "health";

/** A GitHub commit description is capped at 140 characters. */
export const DESCRIPTION_MAX = 140;

export type VerdictBackend = "github";

export type VerdictStatus = "green" | "red" | "infra" | "amber";

/** The class a RED can carry (ADR 0163); no class is a blocking RED. */
export type RedClass = "contained";

/** The description's field for `RedClass`, and the `LineageKind` it yields. */
const CONTAINED = "contained";

/** The one failure kind a Contained RED can be (ADR 0163 §2). */
const CONTAINED_FAILURE = "assertion";

/** `Verdict.browser`'s two values. */
export type BrowserVerdict = "owed" | "green";

export interface Verdict {
    sha: string;
    status: VerdictStatus | HealthStatus;
    /** The failed step (`test:app`), or what a GREEN ran last. */
    step?: string;
    /** `os.hostname()` of the machine that wrote it. */
    machine?: string;
    /** Log pointer — a path on `machine`, or a URL. */
    log?: string;
    /** ISO time the verdict was written. */
    at?: string;
    /** RED only: the failing test FILES — what a repair's lane must run. */
    tests?: string[];
    /** RED only: how many more failing test files the description had no
     *  room for (issue #7656) — the published evidence names them all. */
    testsMore?: number;
    /** RED only: what KIND of failure it was (`FailureKind`, issue #5589) —
     *  so a RED naming no test says why instead of saying nothing. */
    failure?: string;
    /** RED only: the class that stops the release and not the queue (ADR
     *  0163). Absent is blocking. The grant requires `failure: assertion`, so
     *  the description carries the class in that field's place. */
    redClass?: RedClass;
    /** AMBER only: the RED sha the repair landed against. */
    repairOf?: string;
    /** Written by a repair proof run (issue #7657): a GREEN earned on the
     *  RED's evidence (its `step` carries `REPAIR_PROOF_MARK` too), or a RED
     *  that run found — whose own run proved nothing a second proof could
     *  trust (`repairProofPlan` falls to the full gate on it). */
    proof?: "repair";
    /** `infra` only: what to do (`INFRA_REMEDY`). */
    reason?: string;
    /** GREEN only (issue #12398): `owed` — the offline gates of a `--release`
     *  run passed and its browser steps have not (they are `release`'s);
     *  `green` — they passed on this sha too. Absent: batch health's GREEN,
     *  which ran no browser step. `release` promotes only on `green`. */
    browser?: BrowserVerdict;
    /** The `health-fix` context only: the `/health-fix` issues recorded
     *  against this RED sha (issue #5593) — what `land` reads to recognise
     *  the closing PR as a repair, from whichever machine recorded them. */
    issues?: number[];
    /** The `health-fix` context only: the subset of `issues` the RED
     *  ladder's own attempt recorded (issue #6554) — the rest were declared
     *  by an interactive session, whose PR the ladder never closes. */
    ladderIssues?: number[];
}

/**
 * The lineage's state, the one thing a refusal reads:
 *  - `red` / `second-red` — refuse new picks and non-repair landings;
 *    `second-red` also stops the loop and notifies;
 *  - `contained` — the standing RED and every RED back to the last GREEN or
 *    AMBER carry the class: the release stays refused, nothing else is;
 *  - `amber` — a proved repair landed: resume, health confirms later;
 *  - `green` / `infra` / `none` — nothing to refuse on.
 */
export type LineageKind =
    | "none"
    | "green"
    | "infra"
    | "red"
    | "amber"
    | "second-red"
    | "contained";

export interface Lineage {
    kind: LineageKind;
    /** The verdict the kind is about: the standing RED for `red` /
     *  `second-red` / `contained`, the AMBER for `amber`, the newest
     *  otherwise. */
    verdict: Verdict | null;
    /** A RED kind only: the standing RED and every RED before it
     *  back to the last GREEN or AMBER, newest first — the REDs a repair
     *  declared on any of them still answers (issue #7139). */
    reds?: Verdict[];
}

export interface WriteOutcome {
    written: boolean;
    /** Why a write was declined. */
    reason?: string;
}

export interface VerdictStore {
    readonly backend: VerdictBackend;
    /** The verdict for one sha, or null when none was written. */
    read(sha: string): Verdict | null;
    write(verdict: Verdict): WriteOutcome;
    /** The verdict of the newest gated tip, or null. */
    latest(): Verdict | null;
    lineage(): Lineage;
}

/**
 * The mark a GREEN's `step` carries when a declared repair's tip was proven
 * by the RED's own evidence (issue #7657, ADR 0156 Amendment V): the RED's
 * failing files plus the health steps the RED's run never reached, never the
 * steps that run passed on the RED tip. `repair: failing files + 2 unreached
 * steps green`. The same vocabulary as the flake path's `flake: …`, so no new
 * verdict state: the lineage reads it as GREEN. `release` does not (ADR
 * 0116): it gates such a tip whole (`isRepairProofGreen`).
 */
export const REPAIR_PROOF_MARK = "repair: ";

/** Whether a verdict is a GREEN earned by a repair proof — a GREEN for the
 *  lineage, not the full gate `release` requires on the exact tip. */
export function isRepairProofGreen(
    v: { status: string; step?: string } | null | undefined
): boolean {
    return (
        v?.status === "green" &&
        ((v.step ?? "").startsWith(REPAIR_PROOF_MARK) ||
            (v as { proof?: string }).proof === "repair")
    );
}

/** Whether the lineage refuses a new pick / a non-repair landing: the QUEUE's
 *  question. A Contained RED does not (ADR 0163). */
export function lineageBlocks(kind: LineageKind): boolean {
    return kind === "red" || kind === "second-red";
}

/** Whether a RED stands to be repaired, contained or not: the question of the
 *  ladder, the bisect, the repair proof and the pivot, which read a Contained
 *  RED exactly as any other (ADR 0163 §1). */
export function lineageRedStands(kind: LineageKind): boolean {
    return lineageBlocks(kind) || kind === CONTAINED;
}

/** The lineage's kind as `health:status` prints it. */
export function lineageLabel(kind: LineageKind): string {
    return kind === CONTAINED ? "RED (contained)" : kind.toUpperCase();
}

/** How long ago `v` was written, or null when it carries no time. */
export function verdictAgeMs(v: Verdict | null, now: number): number | null {
    if (!v?.at) return null;
    const at = Date.parse(v.at);
    return Number.isFinite(at) ? Math.max(0, now - at) : null;
}

/** Last writer wins, except that `infra` never replaces a GREEN, a RED or
 *  an AMBER: the lineage skips infra, so an infra over AMBER would bring the
 *  repaired RED back (a saturated confirming run, review of issue #5462). */
export function mayOverwrite(
    existing: Verdict | null,
    incoming: Verdict
): boolean {
    if (incoming.status !== "infra" || existing === null) return true;
    return (
        existing.status !== "green" &&
        existing.status !== "red" &&
        existing.status !== "amber"
    );
}

/**
 * The lineage of a verdict history, NEWEST FIRST in commit order. Pure: the
 * GitHub backend hands it the base branch's history; the decision is the
 * same whatever the backend.
 */
export function lineageOf(history: readonly Verdict[]): Lineage {
    const decided = history.filter((v) => v.status !== "infra");
    const head = decided[0];
    if (head === undefined)
        return history.length === 0
            ? { kind: "none", verdict: null }
            : { kind: "infra", verdict: history[0] };
    if (head.status === "green") return { kind: "green", verdict: head };
    if (head.status === "amber") return { kind: "amber", verdict: head };
    if (head.status !== "red") return { kind: "none", verdict: head };
    // A RED. Second when an AMBER stands between it and the last GREEN.
    const reds = [head];
    for (const v of decided.slice(1)) {
        if (v.status === "green") break;
        if (v.status === "amber")
            return { kind: "second-red", verdict: head, reds };
        if (v.status === "red") reds.push(v);
    }
    return {
        kind: reds.every((r) => r.redClass === CONTAINED) ? CONTAINED : "red",
        verdict: head,
        reds,
    };
}

/** The failing test files named in a vitest run's output — what a repair's
 *  lane must run (`land`'s repair proof). Sorted, unique. */
export function failedTestFiles(output: string): string[] {
    return failingFiles(output);
}

// ─────────────────────────────────────────────────────────────────────────────
// GitHub backend
// ─────────────────────────────────────────────────────────────────────────────

export interface GhResult {
    status: number | null;
    stdout: string;
    stderr: string;
}

/** Runs `gh <args>`; injectable so tests drive the backend with a fake. */
export type GhRunner = (args: string[]) => GhResult;

export const realGh: GhRunner = (args) => {
    const r = spawnSync("gh", args, { encoding: "utf8", timeout: 30_000 });
    return {
        status: r.status,
        stdout: r.stdout ?? "",
        stderr: r.stderr ?? r.error?.message ?? "",
    };
};

type GhState = "success" | "failure" | "error" | "pending";

const STATE_OF: Record<VerdictStatus, GhState> = {
    green: "success",
    red: "failure",
    infra: "error",
    amber: "pending",
};

const STATUS_OF: Record<string, VerdictStatus> = {
    success: "green",
    failure: "red",
    error: "infra",
    pending: "amber",
};

const SEP = " · ";

/** The commit-status description: `STATUS · step · machine`, then the
 *  optional fields while they fit in `DESCRIPTION_MAX` — whole, never cut.
 *  The failing tests come BEFORE a local log path: they are what a repair
 *  proof runs, and a ~70-character path read first left no room for one. */
export function encodeDescription(v: Verdict): string {
    let out = [
        (v.status as string).toUpperCase(),
        v.step ?? "-",
        v.machine ?? "-",
    ].join(SEP);
    const fit = (extra: string) => {
        if (out.length + SEP.length + extra.length <= DESCRIPTION_MAX)
            out += SEP + extra;
    };
    if (v.repairOf) fit(`repair-of: ${v.repairOf}`);
    // Before the failure and the tests: a proof-written RED must never lose
    // the mark to a long file list (the next proof would trust it).
    if (v.proof) fit(`proof: ${v.proof}`);
    // Before the failure and the tests: `release` reads it (issue #12398).
    if (v.browser) fit(`browser: ${v.browser}`);
    // The class stands in for the failure kind it implies: shorter, so a
    // Contained RED keeps every test path the same RED would have kept
    // blocking. No room for it reads as blocking, the safe side.
    const contained = v.status === "red" && v.redClass === CONTAINED;
    if (contained) fit(CONTAINED);
    if (v.failure && !(contained && v.failure === CONTAINED_FAILURE))
        fit(`failure: ${v.failure}`);
    out += testsField(out.length, v.tests ?? [], v.testsMore ?? 0);
    if (v.issues && v.issues.length > 0) fit(`issues: ${v.issues.join(",")}`);
    if (v.ladderIssues && v.ladderIssues.length > 0)
        fit(`ladder-issues: ${v.ladderIssues.join(",")}`);
    if (v.log && !isUrl(v.log)) fit(`log: ${v.log}`);
    return out;
}

/**
 * The failing tests' part of a description already `used` characters long
 * (issue #7656): the longest prefix of whole paths that fits, then — when
 * any is left out — `more: N`, room for which is reserved, so a reader is
 * told the list is cut and by how much (the evidence names every file). A
 * hosted early run reports every suite's failing files, more than 140
 * characters ever held; the old encoder dropped the rest silently.
 */
function testsField(
    used: number,
    tests: readonly string[],
    /** Files an earlier write already cut: a decoded verdict written back (a
     *  class granted or removed) must not forget them. */
    alreadyCut: number
): string {
    const at = (k: number) => {
        const more = tests.length - k + alreadyCut;
        return (
            (k > 0 ? `${SEP}tests: ${tests.slice(0, k).join(",")}` : "") +
            (more > 0 ? `${SEP}${MORE_FIELD}: ${more}` : "")
        );
    };
    for (let k = tests.length; k > 0; k--)
        if (used + at(k).length <= DESCRIPTION_MAX) return at(k);
    return used + at(0).length <= DESCRIPTION_MAX ? at(0) : "";
}

/** The description field naming how many failing tests had no room. */
const MORE_FIELD = "more";

/** Inverse of `encodeDescription`; `state` decides the status. */
export function decodeStatus(input: {
    sha: string;
    state: string;
    description: string | null;
    targetUrl: string | null;
    createdAt: string | null;
}): Verdict | null {
    const status = STATUS_OF[input.state.toLowerCase()];
    if (status === undefined) return null;
    const [, step, machine, ...rest] = (input.description ?? "").split(SEP);
    const v: Verdict = { sha: input.sha, status };
    if (step && step !== "-") v.step = step;
    if (machine && machine !== "-") v.machine = machine;
    if (input.createdAt) v.at = input.createdAt;
    if (input.targetUrl) v.log = input.targetUrl;
    for (const field of rest) {
        if (field === CONTAINED && status === "red") {
            v.redClass = CONTAINED;
            v.failure ??= CONTAINED_FAILURE;
        }
        const m = /^([a-z-]+): (.*)$/.exec(field);
        if (!m) continue;
        if (m[1] === "tests") v.tests = m[2].split(",").filter(Boolean);
        if (m[1] === MORE_FIELD && /^\d+$/.test(m[2]))
            v.testsMore = Number(m[2]);
        if (m[1] === "repair-of") v.repairOf = m[2];
        if (m[1] === "proof" && m[2] === "repair") v.proof = "repair";
        if (m[1] === "browser" && (m[2] === "owed" || m[2] === "green"))
            v.browser = m[2];
        const numbers = () =>
            m[2]
                .split(",")
                .map(Number)
                .filter((n) => Number.isInteger(n) && n > 0);
        if (m[1] === "issues") v.issues = numbers();
        if (m[1] === "ladder-issues") v.ladderIssues = numbers();
        if (m[1] === "failure") v.failure = m[2];
        if (m[1] === "log" && !v.log) v.log = m[2];
    }
    return v;
}

function isUrl(s: string): boolean {
    return /^https?:\/\//.test(s);
}

/** `owner/name` from the origin remote URL (ssh or https). */
export function repoFromRemote(url: string): string | null {
    const m = /github\.com[:/]([^/\s]+\/[^/\s]+?)(?:\.git)?\/?$/.exec(
        url.trim()
    );
    return m ? m[1] : null;
}

/** Commits of base history the lineage reads — far more than one batch. */
export const HISTORY_DEPTH = 60;

export const historyQuery = (context: string) =>
    `query($owner:String!,$name:String!,$ref:String!,$n:Int!){repository(owner:$owner,name:$name){ref(qualifiedName:$ref){target{... on Commit{history(first:$n){nodes{oid status{context(name:"${context}"){state description targetUrl createdAt}}}}}}}}}`;

export interface GithubStoreOptions {
    /** `owner/name`. */
    repo: string;
    /** The branch whose history is the lineage. */
    branch?: string;
    run?: GhRunner;
    /** The commit-status context; `health` unless a caller names another. */
    context?: string;
}

function ghJson<T>(run: GhRunner, args: string[]): T {
    const r = run(args);
    if (r.status !== 0)
        throw new Error(
            `gh ${args.slice(0, 2).join(" ")} failed (exit ${r.status}): ${r.stderr.trim()}`
        );
    return JSON.parse(r.stdout) as T;
}

/**
 * The commit-status backend. Every read is a network call and THROWS when
 * GitHub does not answer; each consumer decides what an unreadable store
 * means for it (`readVerdictLineage`).
 */
export function githubVerdictStore(opts: GithubStoreOptions): VerdictStore {
    const run = opts.run ?? realGh;
    const branch = opts.branch ?? BASE_BRANCH;
    const context = opts.context ?? HEALTH_CONTEXT;
    const [owner, name] = opts.repo.split("/");
    const history = (): Verdict[] => {
        type Node = {
            oid: string;
            status: {
                context: {
                    state: string;
                    description: string | null;
                    targetUrl: string | null;
                    createdAt: string | null;
                } | null;
            } | null;
        };
        const doc = ghJson<{
            data?: {
                repository?: {
                    ref?: {
                        target?: { history?: { nodes?: Node[] } };
                    } | null;
                };
            };
        }>(run, [
            "api",
            "graphql",
            "-f",
            `query=${historyQuery(context)}`,
            "-F",
            `owner=${owner}`,
            "-F",
            `name=${name}`,
            "-F",
            `ref=refs/heads/${branch}`,
            "-F",
            `n=${HISTORY_DEPTH}`,
        ]);
        const nodes = doc.data?.repository?.ref?.target?.history?.nodes ?? [];
        const out: Verdict[] = [];
        for (const n of nodes) {
            const c = n.status?.context;
            if (!c) continue;
            const v = decodeStatus({ sha: n.oid, ...c });
            if (v) out.push(v);
        }
        return out;
    };
    const store: VerdictStore = {
        backend: "github",
        read(sha) {
            const list = ghJson<
                Array<{
                    context: string;
                    state: string;
                    description: string | null;
                    target_url: string | null;
                    created_at: string | null;
                }>
            >(run, [
                "api",
                `repos/${opts.repo}/commits/${sha}/statuses?per_page=100`,
            ]);
            // Newest first: the last writer wins.
            const s = list.find((x) => x.context === context);
            if (!s) return null;
            return decodeStatus({
                sha,
                state: s.state,
                description: s.description,
                targetUrl: s.target_url,
                createdAt: s.created_at,
            });
        },
        write(v) {
            if (v.status === "running")
                return { written: false, reason: "running is not a verdict" };
            if (v.status === "infra") {
                const existing = store.read(v.sha);
                if (!mayOverwrite(existing, v))
                    return {
                        written: false,
                        reason: `infra never overwrites ${existing?.status.toUpperCase()} @ ${v.sha.slice(0, 8)}`,
                    };
            }
            const args = [
                "api",
                "-X",
                "POST",
                `repos/${opts.repo}/statuses/${v.sha}`,
                "-f",
                `state=${STATE_OF[v.status as VerdictStatus]}`,
                "-f",
                `context=${context}`,
                "-f",
                `description=${encodeDescription(v)}`,
            ];
            if (v.log && isUrl(v.log)) args.push("-f", `target_url=${v.log}`);
            const r = run(args);
            if (r.status !== 0)
                throw new Error(
                    `gh api statuses failed (exit ${r.status}): ${r.stderr.trim()}`
                );
            return { written: true };
        },
        latest() {
            return history()[0] ?? null;
        },
        lineage() {
            return lineageOf(history());
        },
    };
    return store;
}

// ─────────────────────────────────────────────────────────────────────────────
// The one factory every consumer calls
// ─────────────────────────────────────────────────────────────────────────────

/** The mark a GitHub-hosted runner's machine name carries (issue #5858):
 *  its hostname is an ephemeral VM's, so without it a hosted verdict reads
 *  like any other machine's and the ladder cannot tell the runner class. */
export const HOSTED_MACHINE_PREFIX = "github-hosted/";

/** The machine name a verdict records — prefixed on a GitHub-hosted runner. */
export function machineName(env: NodeJS.ProcessEnv = process.env): string {
    const host = hostname().replace(/\.local$/, "");
    return env.GITHUB_ACTIONS === "true" &&
        env.RUNNER_ENVIRONMENT === "github-hosted"
        ? `${HOSTED_MACHINE_PREFIX}${host}`
        : host;
}

export function originRepo(root: string): string {
    // `gh`'s own override (`OWNER/REPO`): a checkout whose origin is not the
    // repository the store lives on — a fixture, a mirror — names it here.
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

/**
 * The store of the repository `root` is a checkout of — its origin remote.
 * `branch` is the base branch unless a test says otherwise.
 */
export function verdictStore(
    root: string,
    opts: { run?: GhRunner; branch?: string } = {}
): VerdictStore {
    return githubVerdictStore({
        repo: originRepo(root),
        branch: opts.branch,
        run: opts.run,
    });
}

/**
 * The lineage, total: a store that cannot be read (GitHub down, a torn
 * config) reads as `none` with the error, never a throw — a 502 must not
 * refuse every pick, nor block a landing. Callers print `error`.
 */
export function readVerdictLineage(store: () => VerdictStore): Lineage & {
    error?: string;
} {
    try {
        return store().lineage();
    } catch (e) {
        return { kind: "none", verdict: null, error: (e as Error).message };
    }
}

// ─────────────────────────────────────────────────────────────────────────────
// The RED evidence, on the same pivot as the verdict (issue #5589)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Where a RED's evidence (`lib/health-evidence.ts`) lives so EITHER machine
 * reads it: a commit comment on the gated sha — the same repository, the same
 * token scope as the commit status, found by the sha alone.
 *
 * `publish` returns the pointer the verdict carries in `log` (the comment's
 * URL, or the file's path) and THROWS when it could not publish; `read`
 * returns the newest body for a sha, or null when none was published.
 */
export interface EvidenceStore {
    readonly backend: VerdictBackend;
    publish(sha: string, body: string): string;
    read(sha: string): string | null;
}

export function githubEvidenceStore(opts: {
    repo: string;
    run?: GhRunner;
}): EvidenceStore {
    const run = opts.run ?? realGh;
    return {
        backend: "github",
        publish(sha, body) {
            const r = run([
                "api",
                "-X",
                "POST",
                `repos/${opts.repo}/commits/${sha}/comments`,
                "-f",
                `body=${body}`,
                "--jq",
                ".html_url",
            ]);
            const url = r.stdout.trim();
            if (r.status !== 0 || !isUrl(url))
                throw new Error(
                    `gh api commit comment failed (exit ${r.status}): ${r.stderr.trim() || "no URL returned"}`
                );
            return url;
        },
        read(sha) {
            const list = ghJson<Array<{ body: string | null }>>(run, [
                "api",
                `repos/${opts.repo}/commits/${sha}/comments?per_page=100`,
            ]);
            // Oldest first: the newest evidence (a re-gated sha) wins.
            const mine = list.filter((c) => isEvidenceFor(c.body, sha));
            return mine.length > 0
                ? (mine[mine.length - 1].body ?? null)
                : null;
        },
    };
}

/** The evidence store of the repository `root` is a checkout of. */
export function evidenceStore(
    root: string,
    opts: { run?: GhRunner } = {}
): EvidenceStore {
    return githubEvidenceStore({ repo: originRepo(root), run: opts.run });
}
