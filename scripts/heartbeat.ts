// heartbeat — the pipeline's fallback clock (issue #7445, ADR 0156 Amendment
// IV): dispatch `afk-dispatch.yml` and health's `gate` when GitHub dropped
// their schedules. Run every ten minutes by the `com.tolaria.heartbeat`
// launchd agent / `tolaria-heartbeat.timer` (`bun run runner install`); the
// decisions are scripts/lib/heartbeat.ts.
//
//   bun run heartbeat [--dry-run]
//
// Also flags a silent queue stall (issue #9065): a pr-gate / owner-merge
// `startup_failure`, or a queued PR with no `trusted-author` status.
//
// Also publishes this host's Host Load Report (ADR 0156
// Amendment X): a `HOST_LOAD_<MACHINE>` Actions variable; `--dry-run`
// prints it, a failed sample writes nothing.
//
// Writes the tick to ~/.cache/tolaria/heartbeat/last.json (`bun run runner status`
// prints it). Exits 1 when a read or a dispatch
// failed, so the service manager's status shows it; otherwise 0.
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { availableParallelism, homedir, loadavg, platform } from "node:os";
import { dirname } from "node:path";
import { BASE_BRANCH } from "./lib/branches";
import { deploymentSizes, WEDGE_THRESHOLD_MS } from "./lib/convex-wedge";
import { gh } from "./lib/gh";
import { RUN_IN_FLIGHT_MAX_MS } from "./lib/health-batch-due";
import { pivotRunInFlight } from "./lib/health-pivot";
import {
    machineName,
    originRepo,
    verdictStore,
} from "./lib/health-verdict-store";
import {
    HEARTBEAT_STATE,
    heartbeatLines,
    type ConvexOutcome,
    QUEUE_GATE_WORKFLOWS,
    settlesTip,
    tick,
    type QueuedPrFact,
    type RunFact,
    type WorkflowClock,
} from "./lib/heartbeat";
import {
    classifyHostLoad,
    encodeHostLoad,
    hostLoadVariable,
    isCandidate,
    parseMemoryPressureFree,
    parseMeminfo,
    parsePressureLevel,
    parsePs,
    parsePsiSome60,
    parseSwapUsage,
    type HostFacts,
    type HostLoadReport,
} from "./lib/host-load";
import { primaryCheckout } from "./lib/primary-checkout";

const root = primaryCheckout();
const repo = originRepo(root);
const dryRun = process.argv.includes("--dry-run");

function clock(workflow: string): WorkflowClock {
    const state = gh([
        "api",
        `repos/${repo}/actions/workflows/${workflow}`,
        "--jq",
        ".state",
    ]).trim();
    const runs = JSON.parse(
        gh([
            "run",
            "list",
            "--repo",
            repo,
            "--workflow",
            workflow,
            "--limit",
            // Skipped label runs crowd the list (several an hour).
            "20",
            "--json",
            "createdAt,status,conclusion",
        ])
    ) as RunFact[];
    return { active: state === "active", runs };
}

/** Per tick: 2 run lists + 1 PR list + 1 status read per queued PR. */
function queueGateFacts() {
    const workflows = QUEUE_GATE_WORKFLOWS.map((workflow) => ({
        workflow,
        runs: JSON.parse(
            gh([
                "run",
                "list",
                "--repo",
                repo,
                "--workflow",
                workflow,
                "--limit",
                "30",
                "--json",
                "createdAt,status,conclusion,url",
            ])
        ) as RunFact[],
    }));
    const open = JSON.parse(
        gh([
            "pr",
            "list",
            "--repo",
            repo,
            "--state",
            "open",
            "--limit",
            "100",
            "--json",
            "number,headRefName,headRefOid,labels,updatedAt",
        ])
    ) as {
        number: number;
        headRefName: string;
        headRefOid: string;
        labels: { name: string }[];
        updatedAt: string;
    }[];
    const prs: QueuedPrFact[] = open
        .filter(
            (p) =>
                p.headRefName.startsWith("mergify/merge-queue/") ||
                p.labels.some((l) => l.name === "ready-to-land")
        )
        .map((p) => {
            const contexts = gh([
                "api",
                `repos/${repo}/commits/${p.headRefOid}/statuses?per_page=100`,
                "--jq",
                '[.[].context] | join("\\n")',
            ])
                .trim()
                .split("\n");
            return {
                number: p.number,
                sha: p.headRefOid.slice(0, 8),
                hasTrustedAuthor: contexts.includes("trusted-author"),
                updatedAt: p.updatedAt,
            };
        });
    return { workflows, prs };
}

/** Issue #9227: `convex:ensure` with the wedge probe restarts an answering
 *  but wedged service (a down one is its ordinary job, so it starts that too);
 *  the sizes are stat calls. A machine with no local deployment is `skipped`. */
function convexTick(): ConvexOutcome {
    if (!process.env.CONVEX_DEPLOYMENT?.startsWith("local:") && !localEnv()) {
        return { probe: "skipped", detail: "no local deployment" };
    }
    const sizes = deploymentSizes(root, Date.now());
    if (dryRun) return { probe: "skipped", detail: "dry run", sizes };
    const r = spawnSync(
        "bun",
        [
            "scripts/convex-ensure.ts",
            "--start-timeout-ms",
            "60000",
            "--wedge-threshold-ms",
            String(WEDGE_THRESHOLD_MS),
        ],
        { cwd: root, encoding: "utf8", timeout: 5 * 60_000 }
    );
    const out = `${r.stdout ?? ""}${r.stderr ?? ""}`.trim().split("\n").pop();
    if (r.status !== 0) {
        return { probe: "failed", detail: out || r.error?.message, sizes };
    }
    return {
        probe: /was wedged/.test(r.stdout ?? "") ? "restarted" : "ok",
        detail: /was wedged/.test(r.stdout ?? "") ? out : undefined,
        sizes,
    };
}

function out(cmd: string, args: string[]): string {
    const r = spawnSync(cmd, args, {
        encoding: "utf8",
        timeout: 30_000,
        maxBuffer: 64 * 1024 * 1024,
    });
    if (r.status !== 0)
        throw new Error(`${cmd} failed (${r.status ?? r.error?.message})`);
    return r.stdout;
}

const need = <T>(v: T | null, what: string): T => {
    if (v === null) throw new Error(`host load: cannot read ${what}`);
    return v;
};

/** This host's memory facts. THROWS on any unreadable one, so a
 *  failed sample writes nothing (never a fake zero). macOS and Linux only. */
function hostFacts(): HostFacts {
    const base = {
        load1: Math.round(loadavg()[0] * 100) / 100,
        ncpu: availableParallelism(),
    };
    if (platform() === "darwin") {
        const level = need(
            parsePressureLevel(
                out("sysctl", ["-n", "kern.memorystatus_vm_pressure_level"])
            ),
            "kern.memorystatus_vm_pressure_level"
        );
        return {
            ...base,
            memFreePct: need(
                parseMemoryPressureFree(out("memory_pressure", [])),
                "memory_pressure"
            ),
            swapUsedPct: need(
                parseSwapUsage(out("sysctl", ["-n", "vm.swapusage"])),
                "vm.swapusage"
            ),
            pressure: { source: "level", level },
        };
    }
    if (platform() === "linux") {
        const mem = need(
            parseMeminfo(readFileSync("/proc/meminfo", "utf8")),
            "/proc/meminfo"
        );
        return {
            ...base,
            ...mem,
            pressure: {
                source: "psi",
                some60: need(
                    parsePsiSome60(
                        readFileSync("/proc/pressure/memory", "utf8")
                    ),
                    "/proc/pressure/memory"
                ),
            },
        };
    }
    throw new Error(`host load: unsupported platform ${platform()}`);
}

/** A process's working directory (`lsof`, macOS and Linux); undefined when it
 *  is gone or unreadable, which leaves the row classified by ancestry alone. */
function cwdOf(pid: number): string | undefined {
    const r = spawnSync("lsof", ["-a", "-d", "cwd", "-p", String(pid), "-Fn"], {
        encoding: "utf8",
        timeout: 10_000,
    });
    return /^n(.+)$/m.exec(r.stdout ?? "")?.[1];
}

function sampleHostLoad(): HostLoadReport {
    const facts = hostFacts();
    const ps = parsePs(out("ps", ["-axo", "pid=,ppid=,command="])).map((r) =>
        isCandidate(r.command) ? { ...r, cwd: cwdOf(r.pid) } : r
    );
    if (ps.length === 0) throw new Error("host load: empty process table");
    return classifyHostLoad({ ps, facts, now: Date.now() });
}

/** The host the runners declare (`machine.json`, `host:<name>` label), so the
 *  key matches what a dispatcher knows; null when none is installed. */
function declaredHost(): string | null {
    try {
        const d = JSON.parse(
            readFileSync(
                `${homedir()}/.local/share/tolaria/actions-runner/machine.json`,
                "utf8"
            )
        ) as { host?: unknown };
        return typeof d.host === "string" && d.host !== "" ? d.host : null;
    } catch {
        return null;
    }
}

/** One Actions variable per host, `HOST_LOAD_<MACHINE>`, overwritten in place
 *  (a commit status per tick would crowd the health verdict off the tip's
 *  first status page). Update first; a missing variable is created. */
function publishHostLoad(report: HostLoadReport): void {
    const name = hostLoadVariable(declaredHost() ?? machineName());
    const fields = [
        "-f",
        `name=${name}`,
        "-f",
        `value=${encodeHostLoad(report)}`,
    ];
    try {
        gh([
            "api",
            "-X",
            "PATCH",
            `repos/${repo}/actions/variables/${name}`,
            ...fields,
        ]);
    } catch (e) {
        // Only a missing variable is created; a 403 or 5xx keeps its cause.
        if (!/404|Not Found/i.test(String(e))) throw e;
        gh(["api", "-X", "POST", `repos/${repo}/actions/variables`, ...fields]);
    }
}

function readEnvText(dir: string): string {
    try {
        return readFileSync(`${dir}/.env.local`, "utf8");
    } catch {
        return "";
    }
}

function localEnv(): boolean {
    return /^\s*CONVEX_DEPLOYMENT\s*=\s*["']?local:/m.test(readEnvText(root));
}

const state = tick({
    host: machineName(),
    now: Date.now,
    dryRun,
    afkDispatchClock: () => clock("afk-dispatch.yml"),
    healthFacts: () => {
        const tip = gh([
            "api",
            `repos/${repo}/commits/${BASE_BRANCH}`,
            "--jq",
            ".sha",
        ]).trim();
        return {
            ...clock("health.yml"),
            tip: tip.slice(0, 8),
            tipHasVerdict: settlesTip(verdictStore(root).read(tip)?.status),
            pivotInFlight:
                pivotRunInFlight(root, Date.now(), RUN_IN_FLIGHT_MAX_MS) !==
                null,
        };
    },
    queueGateFacts,
    convexTick,
    sampleHostLoad,
    publishHostLoad,
    // No `--ref`: the default branch, as afk-pass.yml dispatches it.
    dispatchAfk: () =>
        void gh(["workflow", "run", "afk-dispatch.yml", "--repo", repo]),
    dispatchHealthGate: () =>
        void gh([
            "workflow",
            "run",
            "health.yml",
            "--repo",
            repo,
            "--ref",
            BASE_BRANCH,
            "-f",
            "job=gate",
        ]),
});

const text = `${JSON.stringify(state, null, 4)}\n`;
if (!dryRun) {
    mkdirSync(dirname(HEARTBEAT_STATE), { recursive: true });
    writeFileSync(HEARTBEAT_STATE, text);
}
for (const line of heartbeatLines(text, Date.parse(state.at)))
    console.log(line.trimStart());
// A flag is a failure too (issue #9065): the service status shows a stalled queue.
process.exit(
    state.convex?.probe === "failed" ||
        state.afkDispatch.error ||
        state.health.error ||
        state.queueGate?.error ||
        state.queueGate?.flags.length ||
        state.hostLoad?.error
        ? 1
        : 0
);
