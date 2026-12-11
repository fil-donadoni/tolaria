// Host Load Report (issue #12058, ADR 0156 Amendment X): what ONE host can
// carry right now, published by its heartbeat so the dispatcher (a sibling
// ticket) can admit a pass by load instead of by free runner slots alone.
//
// This file is PURE: a `ps` table plus memory facts in, the report out; the
// parsers turn what `sysctl` / `memory_pressure` / `/proc` print into those
// facts. The sampling and the publishing are I/O in `scripts/heartbeat.ts`.
//
// A hand-run session is a process the owner started in a terminal. It is told
// from AFK work by ancestry: anything below a runner's `Runner.Worker` is a
// job's, everything else is the owner's. The dispatcher cannot see the owner's
// sessions any other way.
/** One row of `ps -axo pid=,ppid=,command=`. */
export interface PsRow {
    pid: number;
    ppid: number;
    command: string;
    /** Working directory, read only for `isCandidate` rows: a gate detached
     *  by `gate-run.sh` is reparented to init, so ancestry alone loses it. */
    cwd?: string;
}

/** macOS `kern.memorystatus_vm_pressure_level`: 1 / 2 / 4. */
export type PressureLevel = "normal" | "warn" | "critical";

/** The pressure reading: macOS's level, or Linux PSI `some avg60` (percent of
 *  the last minute some task stalled on memory). */
export type Pressure =
    | { source: "level"; level: PressureLevel }
    | { source: "psi"; some60: number };

/** What the host's memory and CPU say, before any process is counted. */
export interface HostFacts {
    memFreePct: number;
    swapUsedPct: number;
    pressure: Pressure;
    load1: number;
    ncpu: number;
}

export interface HostLoadReport extends HostFacts {
    /** ISO time of the sample. */
    sampledAt: string;
    /** `claude` processes not descended from a runner: an owner's session. */
    manualSessions: number;
    /** vitest / headless Chrome / Vite processes not descended from a runner:
     *  a hand-run gate or `check:ui` in flight. */
    manualHeavy: number;
    /** Running `pass`-runner jobs on this host. */
    passes: number;
}

/** The repository Actions variable a host publishes under, one per machine:
 *  overwritten in place, so nothing piles up on a commit and no verdict is
 *  crowded out of a status page. */
export const hostLoadVariable = (machine: string): string =>
    `HOST_LOAD_${machine.toUpperCase().replace(/[^A-Z0-9]+/g, "_")}`;

const RUNNER_WORKER = /\bRunner\.Worker\b/;
/** A pass runner's directory is `<host>-pass-<n>` (`bun run runner install`). */
const PASS_RUNNER = /\/[^/\s]*-pass-\d+\/bin[^/\s]*\/Runner\.Worker\b/;

/** `claude` as the program (a path ending `/claude`, or the Claude Code CLI
 *  script), never a file or argument that merely mentions it. */
const CLAUDE_PROGRAM =
    /^(?:\S*\/)?claude(?:\s|$)|^\S*\bnode\S*\s+\S*claude-code\/\S*cli\S*(?:\s|$)/;

const HEAVY: readonly RegExp[] = [
    /\bvitest\b/,
    /\b(?:chrome|chromium)\b.*--headless|--headless.*\b(?:chrome|chromium)\b/i,
    /\bvite(?:\s|$)|\/vite(?:\/bin\/vite\.js)?(?:\s|$)/,
];

/** A runner's job checkout: `…/actions-runner/<name>/_work/…`. */
const RUNNER_WORK_DIR = /\/actions-runner\/[^/]+\/_work(?:\/|$)/;

const isClaude = (command: string): boolean => CLAUDE_PROGRAM.test(command);
const isHeavy = (command: string): boolean =>
    HEAVY.some((r) => r.test(command));

/** Rows whose working directory the sampler should read. */
export const isCandidate = (command: string): boolean =>
    isClaude(command) || isHeavy(command);

/** Walk `row`'s ancestors (itself excluded), guarded against a cycle. */
function ancestors(row: PsRow, byPid: ReadonlyMap<number, PsRow>): PsRow[] {
    const out: PsRow[] = [];
    const seen = new Set<number>([row.pid]);
    let parent = byPid.get(row.ppid);
    while (parent && !seen.has(parent.pid)) {
        out.push(parent);
        seen.add(parent.pid);
        parent = byPid.get(parent.ppid);
    }
    return out;
}

/** The report for one `ps` table. Pure. */
export function classifyHostLoad(input: {
    ps: readonly PsRow[];
    facts: HostFacts;
    now: number;
}): HostLoadReport {
    const byPid = new Map(input.ps.map((r) => [r.pid, r]));
    let manualSessions = 0;
    let manualHeavy = 0;
    let passes = 0;
    for (const row of input.ps) {
        if (PASS_RUNNER.test(row.command)) passes++;
        const above = ancestors(row, byPid);
        // Below a runner's worker: a job's process, never the owner's.
        if (above.some((a) => RUNNER_WORKER.test(a.command))) continue;
        if (RUNNER_WORKER.test(row.command)) continue;
        // Detached from its job (`gate-run.sh`), still working in its checkout.
        if (row.cwd !== undefined && RUNNER_WORK_DIR.test(row.cwd)) continue;
        // One session / one gate counts once: a `claude` under a `claude`
        // (a subagent) and a vitest worker under its vitest are the same unit.
        if (isClaude(row.command) && !above.some((a) => isClaude(a.command)))
            manualSessions++;
        if (isHeavy(row.command) && !above.some((a) => isHeavy(a.command)))
            manualHeavy++;
    }
    return {
        ...input.facts,
        sampledAt: new Date(input.now).toISOString(),
        manualSessions,
        manualHeavy,
        passes,
    };
}

/** `ps -axo pid=,ppid=,command=` output → rows; a malformed line is skipped. */
export function parsePs(text: string): PsRow[] {
    const rows: PsRow[] = [];
    for (const line of text.split("\n")) {
        const m = /^\s*(\d+)\s+(\d+)\s+(.*\S)\s*$/.exec(line);
        if (m) rows.push({ pid: +m[1], ppid: +m[2], command: m[3] });
    }
    return rows;
}

const pct = (n: number): number => Math.round(n * 10) / 10;

/** `memory_pressure`'s "System-wide memory free percentage: 53%". */
export function parseMemoryPressureFree(text: string): number | null {
    const m = /memory free percentage:\s*(\d+(?:\.\d+)?)%/i.exec(text);
    return m ? +m[1] : null;
}

/** `sysctl -n vm.swapusage`: "total = 11264.00M  used = 10000.12M ...". A host
 *  with no swap configured is 0% used. */
export function parseSwapUsage(text: string): number | null {
    const total = /total\s*=\s*([\d.]+)M/.exec(text);
    const used = /used\s*=\s*([\d.]+)M/.exec(text);
    if (!total || !used) return null;
    return +total[1] === 0 ? 0 : pct((+used[1] / +total[1]) * 100);
}

/** `sysctl -n kern.memorystatus_vm_pressure_level`: 1 normal, 2 warn, 4 critical. */
export function parsePressureLevel(text: string): PressureLevel | null {
    switch (text.trim()) {
        case "1":
            return "normal";
        case "2":
            return "warn";
        case "4":
            return "critical";
        default:
            return null;
    }
}

/** `/proc/meminfo`: MemAvailable and swap, as percentages. */
export function parseMeminfo(
    text: string
): { memFreePct: number; swapUsedPct: number } | null {
    const kb = (key: string): number | null => {
        const m = new RegExp(`^${key}:\\s*(\\d+)\\s*kB`, "m").exec(text);
        return m ? +m[1] : null;
    };
    const total = kb("MemTotal");
    const avail = kb("MemAvailable");
    const swapTotal = kb("SwapTotal");
    const swapFree = kb("SwapFree");
    if (!total || avail === null || swapTotal === null || swapFree === null)
        return null;
    return {
        memFreePct: pct((avail / total) * 100),
        swapUsedPct:
            swapTotal === 0
                ? 0
                : pct(((swapTotal - swapFree) / swapTotal) * 100),
    };
}

/** `/proc/pressure/memory`: the `some` line's `avg60`. */
export function parsePsiSome60(text: string): number | null {
    const m = /^some\b.*\bavg60=(\d+(?:\.\d+)?)/m.exec(text);
    return m ? +m[1] : null;
}

// ── The wire form: one short line ─────────────

const pressureToken = (p: Pressure): string =>
    p.source === "level" ? p.level : `psi:${p.some60}`;

/** `mem=53 swap=88.8 pr=normal load=3.2 cpu=8 man=2 heavy=1 pass=3 at=<epoch s>`. */
export function encodeHostLoad(r: HostLoadReport): string {
    return [
        `mem=${r.memFreePct}`,
        `swap=${r.swapUsedPct}`,
        `pr=${pressureToken(r.pressure)}`,
        `load=${r.load1}`,
        `cpu=${r.ncpu}`,
        `man=${r.manualSessions}`,
        `heavy=${r.manualHeavy}`,
        `pass=${r.passes}`,
        `at=${Math.floor(Date.parse(r.sampledAt) / 1000)}`,
    ].join(" ");
}

/** Inverse of `encodeHostLoad`; null when any field is missing or malformed. */
export function decodeHostLoad(text: string): HostLoadReport | null {
    const f = new Map<string, string>();
    for (const tok of text.trim().split(/\s+/)) {
        const i = tok.indexOf("=");
        if (i > 0) f.set(tok.slice(0, i), tok.slice(i + 1));
    }
    const num = (k: string): number | null => {
        const v = f.get(k);
        return v !== undefined && /^\d+(?:\.\d+)?$/.test(v) ? +v : null;
    };
    const mem = num("mem");
    const swap = num("swap");
    const load = num("load");
    const cpu = num("cpu");
    const man = num("man");
    const heavy = num("heavy");
    const pass = num("pass");
    const at = num("at");
    const pr = f.get("pr");
    if (
        [mem, swap, load, cpu, man, heavy, pass, at].some((v) => v === null) ||
        !pr
    )
        return null;
    let pressure: Pressure | null = null;
    if (pr.startsWith("psi:") && /^psi:\d+(?:\.\d+)?$/.test(pr))
        pressure = { source: "psi", some60: +pr.slice(4) };
    else {
        const level = parsePressureLevelName(pr);
        if (level) pressure = { source: "level", level };
    }
    if (!pressure) return null;
    return {
        memFreePct: mem!,
        swapUsedPct: swap!,
        pressure,
        load1: load!,
        ncpu: cpu!,
        manualSessions: man!,
        manualHeavy: heavy!,
        passes: pass!,
        sampledAt: new Date(at! * 1000).toISOString(),
    };
}

function parsePressureLevelName(s: string): PressureLevel | null {
    return s === "normal" || s === "warn" || s === "critical" ? s : null;
}

/** The reader: a host's report from its variable's value (`null` when the
 *  variable does not exist), or `"stale"` when it is missing, does not parse,
 *  or its `sampledAt` is older than `staleMs` (`HOST_LOAD_STALE_MS`,
 *  `lib/heartbeat.ts`: twice the heartbeat's period). A future `sampledAt`
 *  beyond a minute of clock skew reads as stale too. */
export function readHostLoad(
    value: string | null,
    now: number,
    staleMs: number
): HostLoadReport | "stale" {
    const report = value ? decodeHostLoad(value) : null;
    if (!report) return "stale";
    const age = now - Date.parse(report.sampledAt);
    return age >= -SKEW_MS && age <= staleMs ? report : "stale";
}

const SKEW_MS = 60_000;

/** The line `bun run heartbeat` prints for a report. */
export function hostLoadLine(r: HostLoadReport): string {
    return `mem free ${r.memFreePct}% · swap ${r.swapUsedPct}% · pressure ${pressureToken(r.pressure)} · load ${r.load1}/${r.ncpu} cpu · hand-run: ${r.manualSessions} session(s), ${r.manualHeavy} heavy · passes ${r.passes}`;
}
