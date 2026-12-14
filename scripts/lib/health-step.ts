/**
 * The health gate's step runner (issue #3487).
 *
 * `health-main.ts` runs three long steps in series, and each child's output is
 * the per-sha log's business, not the terminal's. It used to be captured
 * wholesale by `spawnSync`, which made a queued gate, a running `test:bot` and
 * a wedged process one indistinguishable blank terminal for 10+ minutes. This
 * runner keeps the log byte-identical to that capture and adds, on `out`:
 *
 *   - a START line before the child runs (`[2/3] check:all — start`),
 *   - every `[gate] …` line the child prints, LIVE — the mutex-wait lines
 *     exist precisely to tell a queue from a hang, and they were swallowed,
 *   - a liveness line every `livenessMs` while the step runs — and a machine
 *     reading with it, beside one at each edge (issue #5939),
 *   - an END line with the exit status and the wall-clock elapsed.
 *
 * Plain appended lines, no TTY tricks, so the output stays greppable.
 *
 * Node builtins plus `lib/health-verdict.ts`
 * (which `health-verdict.ts` already loads) — `health-main.ts` carries the
 * same constraint.
 */
import { spawn } from "node:child_process";
import { appendFileSync } from "node:fs";
import { DERIVED_LATE_MARK } from "./derive-sync";
import { infraCause, isBrowserStep, type InfraCause } from "./health-verdict";

export interface HealthStep {
    /** 1-based position in the run, and the run's step count. */
    ordinal: number;
    total: number;
    /** What the terminal lines and the RED verdict call this step. */
    name: string;
    cmd: string;
    args: string[];
    /** Run here instead of the batch worktree (`StepRunOptions.cwd`) — a step
     *  that writes to the primary checkout (`gaps:sync`, issue #4944). */
    cwd?: string;
    /** Extra environment for this step only, over `StepRunOptions.env`
     *  (`BLADE_ROBUSTNESS_LABELS`, issue #5078). */
    env?: Record<string, string>;
}

export interface StepRunOptions {
    cwd: string;
    env: NodeJS.ProcessEnv;
    /** Per-sha log — receives the child's full output, as the old capture did. */
    logPath: string;
    /** Where the progress lines go (one call per line, newline included). */
    out?: (line: string) => void;
    /** Interval between liveness lines while the step runs. */
    livenessMs?: number;
}

export interface StepResult {
    ok: boolean;
    /** Child exit code; null when it died on a signal (as `spawnSync` reported). */
    status: number | null;
    /** The signal that killed it, when one did — an OOM-killed `test` says so. */
    signal: NodeJS.Signals | null;
    elapsedMs: number;
    /** The child's stdout then stderr, as the log received them — what a
     *  browser step's verdict is read from (`walkRunVerdict`, issue #4962). */
    output: string;
}

const PREFIX = "health-main:";
export const DEFAULT_LIVENESS_MS = 60_000;

/**
 * The full gate, in series, stopping at the first red — the name of the
 * failing entry is what the RED verdict records as `failedStep`.
 *
 * `smoke:browser` (issue #12426) is the one step that is not offline: it
 * needs the local deployment and a browser, which is why it is not in
 * `check:all`. It is LAST, after every offline verdict, and it is a RELEASE
 * step: `bun run release` (`--release`) runs it, batch health never does
 * (issue #5378). It runs OUTSIDE the heavy-mutex hold, in its
 * own worktree when the offline half already stands. The verdict is still ONE
 * record per tip: offline green + browser green = GREEN. A browser step the
 * environment cut short is `infra` (`lib/health-verdict.ts`); one the tree
 * failed is RED.
 *
 * `check:ui --all`, the every-surface walk, is in NO automated run: 52 walks over three weeks found zero tree defects, and a layout
 * change comes only from a `src/**` diff, which pays its own scoped walk. It
 * stays a command run by hand (`PR_RECEIPT_GUARDS` below).
 *
 * THE RULE IS COST, NOT PHASE: a guard whose measured cost is
 * ≤ 10 s on the heavy tier belongs in the lane (`check:lane`, paid once by
 * `land`); health-only is for guards that cost more, and each one is named in
 * `HEALTH_ONLY_GUARDS` below with its measured cost. A new guard states its
 * measured cost in its PR. The rule it replaced — "a new guard goes on
 * `health`, never on a PR-phase gate" — protected PRs from
 * COST, and applied to guards that cost nothing it only moved their failure
 * to the most expensive place: 19 of 40 RED tips in 14 days were violations
 * a 3-second check would have refused at `land`.
 *
 * `check:gaps`, `check:targets` and `check:test-hygiene` are the script
 * cheap guards (`CHEAP_GUARDS` in `check-lane.ts`, with their measured costs
 * and admission paths). They run in the lane on every diff that can move them
 * AND stay here, because health is the full gate — the lane is only where a
 * violation is first seen. The fourth row, `blade-index`, is a
 * bot-node vitest file, not a script: health runs it in the `test` step
 * (`test:bot`), never as an entry of this list. Here they run AFTER `check:all`, which holds
 * `check:oracle`: an un-regenerated lockfile is lockfile DRIFT, and that is
 * the error a reader must see, not a census computed off a stale file.
 * `check:targets` reads the same lockfile and allowlist as `check:gaps`, and
 * follows it.
 *
 * Exported so `check-gaps.test.ts` can assert the membership rather than
 * re-derive it from a regex over `health-main.ts` (which carries the gate's
 * zero-import constraint and cannot be imported by a test — it runs `main()`
 * on load).
 */
export const HEALTH_SCRIPTS: readonly string[] = [
    "worktree:init",
    "check:all",
    "check:gaps",
    "check:targets",
    "check:cube-ratings",
    "check:test-hygiene",
    "check:issue-log-comments",
    "check:duplicate-test-blocks",
    "test",
    "smoke:browser",
];

/**
 * The guards that are not vitest, run by Scheduled Health's `guards` job
 * (`scripts/health-guards.ts`, issue #12436): the whole-tree scans, ratchets
 * and censuses, and `check:ts` over the test files too — the Batch Gate
 * type-checks product code only. Each runs whatever the one before said and
 * reports through `health:report`; none blocks. A row that was a lane guard
 * (`CHEAP_GUARDS`, `check:all:inner`) and is not in `GUARD_TABLE` must be
 * here — `health-guards.test.ts` refuses the gap. Formatting is not a guard
 * (ADR 0191 §7, issue #12438): Prettier formats at commit and nothing checks
 * it. The diff-only guards
 * (`check:baseline-shrink`, `check:derived-in-diff`, `check:weight-noise`)
 * compare a PR to its merge base: on the base tip they have nothing to read.
 */
export const HEALTH_GUARD_STEPS: readonly string[] = [
    "lint",
    "check:ts",
    "check:index",
    "check:stubs",
    "check:oracle",
    "check:bundle",
    "check:convex-bundle",
    "check:gaps",
    "check:targets",
    "check:cube-ratings",
    "check:test-hygiene",
    "check:issue-log-comments",
    "check:duplicate-test-blocks",
    "cr:lint",
];

/**
 * The guards no SCOPED lane (`engine`, `skin`, `cards`, `docs`) runs, each
 * with its MEASURED cost — the only legal reason to keep a guard out of
 * `check:lane` (issue #4963: ≤ 10 s on the heavy tier belongs in the lane;
 * ADR 0154 §3). The `full` lane is `check:pr` verbatim but its bot half
 * (ADR 0154 §11) and may still compose one of them. `check-lane.test.ts`'s census reds on a `check:*` package
 * script that is in neither a lane plan nor this list, and on an entry here
 * whose measured cost is within the lane budget or that a scoped lane runs.
 *
 * `check:lane` itself is not a guard but the lane's runner, and is the one
 * name the census exempts.
 */
export const LANE_COST_BUDGET_S = 10;

export const HEALTH_ONLY_GUARDS: Readonly<
    Record<string, { measuredCostS: number; measured: string }>
> = {
    // The browser smoke (issue #12426, ADR 0191 §2): a `vite build`, then a
    // Solo and a Bot game in Chromium against the deployment — log in, Start
    // match, the board, one move, the Bot's answer — each game's card-data
    // download measured on the way (issue #5618). A browser step
    // (`isBrowserStep`), offline `check:lane` cannot run it. `release` runs it
    // (`--release`), never batch health: a regression waits on the base for
    // the next release.
    "smoke:browser": {
        measuredCostS: 149,
        measured:
            "`bun run smoke:browser` 149 s at load ~29 (2026-12-12; build 42 s, two games, one move and the Bot's answer)",
    },
    // The client bundle build (ADR 0154 §3, issue #5464): a full `vite build`
    // every lane paid for the duplicate-import class, now health's
    // `check:all`. `check:convex-bundle` is NOT here — 2 s, it rides the lane.
    "check:bundle": {
        measuredCostS: 24,
        measured:
            "`bun run check:bundle` 24 s at load ~10 (2026-10-12); 12.2/12.4/12.5/20.7 s in land logs land-4954/-4983/-5170/-4775",
    },
    // The bot fast lane (ADR 0154 §3, issue #5464): `TOLARIA_BOT_FAST=1` over
    // `bot-node` + `bot-dom` — `test:bot` with `HEAVY_BOT_GLOB` empty since
    // issue #2436. Its byte-identity pins (mana census, forced-pass pins) were
    // 29 of 34 vitest reds at `land` in 14 days, all base drift. Health runs
    // it as `test` → `test:bot`; the `full` lane runs the files a diff
    // reaches as `vitest(bot)`, whole on a Bot input (issue #6149).
    "test:bot": {
        measuredCostS: 100,
        measured:
            "bot fast lane in land logs: 99.6/100.1/107.8/176.2 s (land-4954/-4983/-5170/-4775, 2026-10)",
    },
};

/**
 * The third tier: `check:*` scripts that are NEVER GATED (issue #5458) — a
 * diagnostic report whose verdict no tip waits for. `bun run maintenance`
 * runs them by hand (`scripts/maintenance.ts`) and prints each report; no
 * lane, no health run and no `release` composes them. `check-lane.test.ts`'s
 * census accepts a `check:*` script here as placed, and reds on one that is
 * also in a lane or in `HEALTH_ONLY_GUARDS`.
 *
 * Membership is a JUDGMENT, not a cost: the report measures a capacity the
 * tree is not yet asked to hold, so a red one is a planning input, not a
 * broken tip. A guard that protects the tree as it is belongs in a lane or in
 * health, whatever it costs.
 */
export const MAINTENANCE_SCRIPTS: Readonly<
    Record<string, { measuredCostS: number; measured: string; why: string }>
> = {
    // The heap of one call per isolate module, today and at 35k cards (issue
    // #4853), armed by issue #4862: ~480 bundles + node probes, exit 1 on a
    // module over budget at TARGET scale, the client catalogue included. It
    // was 9–17 min of every health run (issue #5458).
    "check:convex-heap": {
        measuredCostS: 753,
        measured:
            "`bun run check:convex-heap` full walk, 478 modules: 753 s, load ~2-4 (2026-10-04)",
        why: "a 35k-card capacity analysis: over budget at target scale is a plan, not a red tip",
    },
};

/**
 * The `check:*` scripts a PR pays BY HAND and proves with a pasted receipt
 * that `land` re-derives — never a lane step (it needs a deployment and a
 * browser; `check:lane` is offline), never a health or `release` step (issue
 * #6143). `check-lane.test.ts`'s census accepts a `check:*` script here as
 * placed, and reds on one that is also in a lane, in `HEALTH_ONLY_GUARDS` or
 * among `HEALTH_SCRIPTS`.
 */
export const PR_RECEIPT_GUARDS: Readonly<
    Record<string, { measuredCostS: number; measured: string; why: string }>
> = {
    // The browser lane (issue #2580): `--surface=` by hand to see a change,
    // `--all` once a night on a hosted runner (`ui-nightly.yml`, issue #12435).
    "check:ui": {
        measuredCostS: 879,
        measured:
            "`check:ui --all` in health: 14m39s green, 45m37s red (detach.log, 2026-10); 39 green full walks 2026-09-30..10-20, mean ~17 min",
        why: "needs a deployment and a browser, so never a lane step; no PR owes it — the nightly walk files issues (ADR 0191 §6, issue #12435)",
    },
    // The Draft Table Audit (issue #8895, PRD #8772): over 10 s, so not a lane
    // step. A diff touching the drafter, Auto-Build, the Card Profiles, the
    // Archetype Catalogue or the Capability registry pastes one `draft:audit:`
    // line per scope and `pr:checks draft-audit` re-derives it.
    "draft:audit": {
        measuredCostS: 14,
        measured:
            "`draft:audit --scope vintage-cube` 9 s + `--scope lea` 5 s, eight seeds each, 14 s for the pair a receipt re-derives (2026-11-10, load ~40); baseline 8.9 s + 10.1 s (docs/research/draft-table-audit-baseline.md, issue #8894)",
        why: "the pair is above the 10 s lane ceiling (issue #4963); the receipt keeps the cost off every diff that cannot move a build",
    },
};

/**
 * The grace a derived-stale tip gets before it is RED (ADR 0157 § Option
 * 1b, "Health", issue #6248): one housekeeping period. `derive:sync` runs
 * in `post-merge.yml`'s `housekeeping` on every push and hourly at `:17`
 * (its backstop for a coalesced push), so a tip still stale an hour after
 * its commit has outlived the backstop: the writer is broken, and that is a
 * RED with cause `derive:sync`, not a wait. The same grace is what a LATE
 * Bot state gets before `derive:sync --settled` files its issue (ADR 0159):
 * there it decides a filing, never a verdict.
 */
export const DERIVED_GRACE_MS = 60 * 60 * 1000;

export type DerivePredicateAnswer =
    /** Fresh, and gated; `late` when a maintenance job owes the tip's Bot
     *  state (ADR 0159) — reported on the verdict, never held or redded. */
    | { kind: "fresh"; late?: string }
    | { kind: "stale"; why: string }
    /** No verdict: a crash, a signal, a missing script — never a wait. */
    | { kind: "broken"; why: string };

/**
 * What `bun run derive:sync --settled` (or `--fresh`) answered, pure. Exit 0 is fresh
 * (`late` when its own `derived state is late` line is there — the tail
 * after the dash); exit 1
 * WITH its own `derived-stale` line is stale, the reason after the dash;
 * anything else — a crash on import, a timeout's signal, `bun run` finding
 * no script — is `broken`: a predicate that gave no verdict must not read as
 * "stale, wait an hour" (an hour of ungated tips) nor as fresh.
 */
export function derivePredicateAnswer(input: {
    status: number | null;
    signal: string | null;
    output: string;
}): DerivePredicateAnswer {
    // Its own line, not `bun run`'s trailing `error: script … exited with code 1`.
    const lines = input.output
        .split("\n")
        .map((l) => l.trim())
        .filter((l) => l !== "" && !/^(error: script |\$ )/.test(l));
    if (input.status === 0) {
        const late = lines.find((l) => l.includes(DERIVED_LATE_MARK));
        return late === undefined
            ? { kind: "fresh" }
            : { kind: "fresh", late: late.replace(/^.*? — /, "") };
    }
    const own = lines.find((l) => l.includes("derived-stale"));
    if (input.status === 1 && own !== undefined)
        return {
            kind: "stale",
            why: own.replace(/^derive:sync: this tree is derived-stale — /, ""),
        };
    return {
        kind: "broken",
        why: `${input.status === null ? `killed by ${input.signal ?? "?"}` : `exit ${input.status}`}${lines.length > 0 ? `: ${lines[lines.length - 1]}` : ""}`,
    };
}

export type DerivedTipVerdict =
    /** Gated; `late` rides onto the GREEN record (ADR 0159). */
    | { kind: "fresh"; late?: string }
    /** Stale within the grace: nothing gated, re-judged next run. */
    | { kind: "pending"; reason: string }
    /** Stale past the grace: RED at `derive:sync`. */
    | { kind: "red"; reason: string }
    /** The predicate was cut short by the machine (a sleep): not the tree's
     *  fault, no RED (issue #9292). */
    | { kind: "infra"; cause: InfraCause; reason: string };

/**
 * The verdict on a derive:sync predicate that gave no answer (`broken`):
 * `infra` when the machine slept at or after the predicate started — the
 * same classification a gate step gets (`infraCause`) — else RED, the
 * predicate itself being broken on an awake machine (issue #9292).
 */
export function brokenPredicateVerdict(input: {
    why: string;
    startedAt: number;
    lastSleepAt: number | null;
}): Extract<DerivedTipVerdict, { kind: "red" | "infra" }> {
    const reason = `derive:sync --settled gave no verdict (${input.why}) — the predicate itself is broken on this tip, not waited on`;
    const cause = infraCause({
        ok: false,
        startedAt: input.startedAt,
        lastSleepAt: input.lastSleepAt,
        step: "derive:sync",
    });
    return cause === null
        ? { kind: "red", reason }
        : { kind: "infra", cause, reason };
}

/** One `post-merge` run as `gh run list` / `gh run view --json` report it. */
export interface PostMergeRunView {
    createdAt: string;
    jobs: { name: string; status: string }[];
}

/**
 * The oldest `housekeeping` job still waiting for a runner, pure (issue
 * #7855): a derive commit that never started is a different repair from one
 * that ran and failed, and the RED must say which. Null when none queues.
 */
export function queuedHousekeeping(
    runs: readonly PostMergeRunView[],
    nowMs: number
): string | null {
    const queued = runs
        .filter((r) =>
            r.jobs.some(
                (j) => j.name === "housekeeping" && j.status === "queued"
            )
        )
        .map((r) => Date.parse(r.createdAt))
        .filter((t) => Number.isFinite(t));
    if (queued.length === 0) return null;
    const minutes = Math.max(
        0,
        Math.round((nowMs - Math.min(...queued)) / 60_000)
    );
    return `housekeeping queued ${minutes} min, no runner`;
}

/**
 * What a derived-stale tip is to health, pure: the tip's committer time
 * against now. A FRESH tip is gated as ever. A stale one younger than the
 * grace is `pending` — `derive:sync`'s commit is on its way, and gating a
 * tree the base will rewrite in a minute proves nothing the next tip will
 * not prove; stale at or past the grace is `red`.
 *
 * RED, never AMBER (decided in issue #7068): AMBER is a landed repair
 * awaiting health's confirmation, and the lineage reads a RED after it as
 * the SECOND red that stops the loop — a stale tip has no repair yet. Past
 * the grace, housekeeping's backstop has failed: it re-runs `derive:sync`
 * once and files the issue that repairs this RED, with the cause.
 */
export function derivedTipVerdict(input: {
    /** `derive:sync --settled`'s answer on the tip: null = fresh, else why not. */
    stale: string | null;
    /** A fresh tip whose Bot state a maintenance job is late with (ADR
     *  0159): carried through, decides nothing. */
    late?: string | null;
    /** The tip's committer time, ms since the epoch. */
    committedAtMs: number;
    nowMs: number;
    graceMs?: number;
    /** `queuedHousekeeping`'s line: the derive job never got a runner. */
    housekeepingQueued?: string | null;
}): DerivedTipVerdict {
    if (input.stale === null)
        return input.late
            ? { kind: "fresh", late: input.late }
            : { kind: "fresh" };
    const grace = input.graceMs ?? DERIVED_GRACE_MS;
    const age = input.nowMs - input.committedAtMs;
    const minutes = Math.max(0, Math.round(age / 60_000));
    if (age < grace)
        return {
            kind: "pending",
            reason: `derived-stale (${input.stale}) ${minutes} min after its commit — derive:sync writes it within the hour; nothing gated, re-judged next run (ADR 0157)`,
        };
    if (input.housekeepingQueued)
        return {
            kind: "red",
            reason: `derived-stale (${input.stale}) ${minutes} min after its commit, past the ${Math.round(grace / 60_000)}-minute grace — ${input.housekeepingQueued}: the derive commit never started; check \`bun run runner status\` for a \`derive\` runner online (issue #7855, ADR 0157)`,
        };
    return {
        kind: "red",
        reason: `derived-stale (${input.stale}) ${minutes} min after its commit, past the ${Math.round(grace / 60_000)}-minute grace — derive:sync did not write it: see \`bun run derive:sync --dry-run\` on the tip and post-merge.yml's housekeeping runs (ADR 0157)`,
    };
}

/** The `bun run` argv for one `HEALTH_SCRIPTS` entry: the script name, then
 *  any flags the entry carries after it. */
export function healthStepArgs(entry: string): string[] {
    return ["run", ...entry.split(/\s+/)];
}

/** `bun run test`'s chain, in `package.json` order (`test:app && test:bot &&
 *  test:blade`; `health-step.test.ts` pins the two together). */
export const TEST_CHAIN_SCRIPTS: readonly string[] = [
    "test:app",
    "test:bot",
    "test:blade",
];

/** The step whose chain an early run runs without bail. */
const NO_BAIL_STEP = "test";

/**
 * The shell line that runs every script of `scripts` whatever the one before
 * it did, and exits 1 when any failed (issue #7656) — 77 when the only
 * failures were gates that never ran (INFRA, as `bun run test` passed it). Each `bun run` echoes
 * its `$ bun scripts/gate.ts …` start line as the `&&` chain does, so the
 * retry (`lib/health-retry.ts`) reads every suite as started.
 */
export function noBailChain(scripts: readonly string[]): string {
    for (const s of scripts)
        if (!/^[\w:-]+$/.test(s))
            throw new Error(`not a package script name: ${JSON.stringify(s)}`);
    // A suite's own exit 77 (its gate never ran, `infraCause`) survives only
    // when no suite failed: a red suite is the RED, with its files.
    return `rc=0; for s in ${scripts.join(" ")}; do bun run "$s"; c=$?; if [ $c -eq 77 ]; then [ $rc -eq 0 ] && rc=77; elif [ $c -ne 0 ]; then rc=1; fi; done; exit $rc`;
}

/**
 * The command of one `HEALTH_SCRIPTS` entry. `noBail` is the hosted early
 * run's (issue #7656): its `test` step runs every suite of the chain
 * (`noBailChain`) instead of `bun run test`'s `&&`, so the RED carries every
 * failing file of every vitest project — stacked REDs, one per suite, are
 * then bisected in one run instead of one per gate. Every other entry, and
 * every self-hosted run, is `bun run <entry>` unchanged.
 */
export function healthStepCommand(
    entry: string,
    opts: { noBail?: boolean } = {}
): { cmd: string; args: string[] } {
    if (opts.noBail && entry === NO_BAIL_STEP)
        return { cmd: "sh", args: ["-c", noBailChain(TEST_CHAIN_SCRIPTS)] };
    return { cmd: "bun", args: healthStepArgs(entry) };
}

/** What a fresh step worktree runs first (the browser steps', the nightly
 *  refresh's and the audits'): its bootstrap. */
export const WORKTREE_BOOTSTRAP = "worktree:init";

/**
 * One run's gates cut in two (issue #4962): `offline` — everything that is not
 * a browser step, in order, the Bot gates included — and `browser`, the
 * release-only steps (`isBrowserStep`), which run after the heavy mutex is
 * released and only under `--release` (issue #6143).
 */
export function splitHealthGates(gates: readonly string[]): {
    offline: string[];
    browser: string[];
} {
    return {
        offline: gates.filter((g) => !isBrowserStep(g)),
        browser: gates.filter((g) => isBrowserStep(g)),
    };
}

/**
 * The environment every health step runs under. The health gate must queue on
 * the machine mutex like any other heavy gate — so the hold `land`'s locked
 * shell exported is scrubbed — and it must prove every pure drift guard from
 * scratch rather than trust a cached PASS recorded by some earlier run
 * (issue #3646): that is what makes `release` the full gate. The literal is
 * `GUARD_CACHE_BYPASS_ENV` in `guard-cache.ts`, restated because this module
 * imports builtins only; `guard-cache.test.ts` pins the two together.
 *
 * `keepHold` is the one exception, and it exists for the per-batch gate (ADR
 * 0136 §6, issue #3780): there the WHOLE run is wrapped in one `gate.ts yield`
 * acquisition, so the three steps must pass THROUGH that hold instead of
 * queuing behind it three times. Scrubbing the hold there would break the
 * property the yield rule is built on — health takes the mutex once, for one
 * uninterrupted block, and every queued land waits exactly that block rather
 * than racing into two gaps. `release` does not pass it and is unchanged.
 */
export function healthGateEnv(
    parent: NodeJS.ProcessEnv,
    opts: { keepHold?: boolean } = {}
): NodeJS.ProcessEnv {
    const env: NodeJS.ProcessEnv = { ...parent, TOLARIA_GUARD_CACHE: "off" };
    if (!opts.keepHold) {
        delete env.TOLARIA_GATE_HELD;
        delete env.TOLARIA_ALLOW_FULL_SUITE;
    }
    return env;
}

/** `4m12s`, `37s`, `1h02m` — same shape as `gate.ts`'s holder lines. */
export function fmtElapsed(ms: number): string {
    const s = Math.max(0, Math.floor(ms / 1000));
    if (s < 60) return `${s}s`;
    const m = Math.floor(s / 60);
    if (m < 60) return `${m}m${String(s % 60).padStart(2, "0")}s`;
    return `${Math.floor(m / 60)}h${String(m % 60).padStart(2, "0")}m`;
}

/** The lines a child prints that the terminal must see while it runs. */
export function isGateLine(line: string): boolean {
    return line.startsWith("[gate]");
}

/**
 * Splits a byte stream into complete lines, forwarding the `[gate]` ones.
 * A line split across two chunks is held until its newline arrives.
 */
function gateLineForwarder(out: (line: string) => void) {
    let pending = "";
    return {
        push(chunk: string) {
            pending += chunk;
            let nl = pending.indexOf("\n");
            while (nl !== -1) {
                const line = pending.slice(0, nl).replace(/\r$/, "");
                pending = pending.slice(nl + 1);
                if (isGateLine(line)) out(`${line}\n`);
                nl = pending.indexOf("\n");
            }
        },
        flush() {
            if (isGateLine(pending)) out(`${pending}\n`);
            pending = "";
        },
    };
}

export function runHealthStep(
    step: HealthStep,
    opts: StepRunOptions
): Promise<StepResult> {
    const out = opts.out ?? ((line: string) => process.stdout.write(line));
    const livenessMs = opts.livenessMs ?? DEFAULT_LIVENESS_MS;
    const tag = `${PREFIX} [${step.ordinal}/${step.total}] ${step.name}`;
    const t0 = Date.now();

    out(`${tag} — start\n`);

    return new Promise((resolvePromise) => {
        const child = spawn(step.cmd, step.args, {
            cwd: opts.cwd,
            env: step.env ? { ...opts.env, ...step.env } : opts.env,
            stdio: ["ignore", "pipe", "pipe"],
        });
        let stdout = "";
        let stderr = "";
        const fromOut = gateLineForwarder(out);
        const fromErr = gateLineForwarder(out);
        child.stdout.setEncoding("utf8");
        child.stderr.setEncoding("utf8");
        child.stdout.on("data", (c: string) => {
            stdout += c;
            fromOut.push(c);
        });
        child.stderr.on("data", (c: string) => {
            stderr += c;
            fromErr.push(c);
        });

        const liveness = setInterval(() => {
            out(
                `${tag} — still running, ${fmtElapsed(Date.now() - t0)} elapsed\n`
            );
        }, livenessMs);

        let settled = false;
        const finish = (
            status: number | null,
            signal: NodeJS.Signals | null
        ) => {
            if (settled) return;
            settled = true;
            clearInterval(liveness);
            fromOut.flush();
            fromErr.flush();
            // Byte-identical to the spawnSync capture this replaced: header,
            // then the whole stdout, then the whole stderr.
            appendFileSync(
                opts.logPath,
                `\n===== ${step.cmd} ${step.args.join(" ")} (exit ${status}) =====\n${stdout}${stderr}`
            );
            const elapsedMs = Date.now() - t0;
            const how =
                status !== null
                    ? `exit ${status}`
                    : signal
                      ? `killed by ${signal}`
                      : "no exit code (spawn failure)";
            out(`${tag} — ${how} after ${fmtElapsed(elapsedMs)}\n`);
            resolvePromise({
                ok: status === 0,
                status,
                signal,
                elapsedMs,
                output: `${stdout}${stderr}`,
            });
        };
        // `close`, not `exit`: it fires after both pipes have drained, so the
        // log never loses a tail the child wrote just before exiting.
        child.on("close", (code, signal) => finish(code, signal));
        child.on("error", (err) => {
            stderr += `${err.message}\n`;
            finish(null, null);
        });
    });
}
