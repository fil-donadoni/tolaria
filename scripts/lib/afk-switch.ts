// The AFK switch — the pure half of `bun run afk status|start|stop` (issue
// #13707, the owner's `/afk`).
//
// The switch is the dispatcher's kill switch (docs/guides/github-pipeline.md
// § Kill switch): `afk-dispatch.yml` enabled = AFK on, disabled = off. A
// disabled dispatcher starts no pass; a pass already running finishes. `start`
// enables the workflow and dispatches one run, so passes start now rather than
// at the next schedule tick; on an enabled workflow it does nothing.

export const DISPATCH_WORKFLOW = "afk-dispatch.yml";
export const PASS_WORKFLOW = "afk-pass.yml";

export type AfkAction = "status" | "start" | "stop";

export function parseAction(arg: string | undefined): AfkAction | null {
    const a = (arg ?? "status").trim().toLowerCase() || "status";
    return a === "status" || a === "start" || a === "stop" ? a : null;
}

/** GitHub's workflow `state`: `active`, `disabled_manually`,
 *  `disabled_inactivity`, … — only `active` dispatches. */
export function isActive(state: string): boolean {
    return state.trim() === "active";
}

/** The `gh` calls an action makes on a workflow in `state`; `[]` = no-op. */
export function switchCommands(action: AfkAction, state: string): string[][] {
    if (action === "start" && !isActive(state))
        return [
            ["workflow", "enable", DISPATCH_WORKFLOW],
            ["workflow", "run", DISPATCH_WORKFLOW],
        ];
    if (action === "stop" && isActive(state))
        return [["workflow", "disable", DISPATCH_WORKFLOW]];
    return [];
}

/** The dispatcher's own report lines (`afk-dispatch: …`) out of a
 *  `gh run view --log` dump, prefix and timestamp stripped, first sight kept. */
export function dispatcherLines(log: string): string[] {
    const seen = new Set<string>();
    for (const line of log.split("\n")) {
        const m = /afk-dispatch: (.*?)\s*$/.exec(line);
        if (m && m[1] !== "" && !seen.has(m[1])) seen.add(m[1]);
    }
    return [...seen];
}

export type RunRow = {
    databaseId: number;
    status: string;
    conclusion: string;
    createdAt: string;
    displayTitle: string;
    event?: string;
};

const LIVE = new Set([
    "in_progress",
    "queued",
    "waiting",
    "pending",
    "requested",
]);

/** The newest dispatcher run that ran to an end: a `skipped` run (an `issues`
 *  event its job condition filtered out) carries no report. */
export function lastReportingRun(runs: readonly RunRow[]): RunRow | null {
    return (
        runs.find(
            (r) => r.status === "completed" && r.conclusion !== "skipped"
        ) ?? null
    );
}

export function liveRuns(runs: readonly RunRow[]): RunRow[] {
    return runs.filter((r) => LIVE.has(r.status));
}

/** `HH:MM` on the machine's clock (the owner's zone), the date when not today. */
export function localTime(iso: string, now: Date = new Date()): string {
    const d = new Date(iso);
    const hm = d.toLocaleTimeString("en-GB", {
        hour: "2-digit",
        minute: "2-digit",
    });
    return d.toDateString() === now.toDateString()
        ? hm
        : `${d.toLocaleDateString("en-GB", { day: "2-digit", month: "2-digit" })} ${hm}`;
}

export type AfkStatus = {
    state: string;
    passes: readonly RunRow[];
    lastDispatch: RunRow | null;
    dispatchLines: readonly string[];
    dispatchLive: boolean;
};

export function renderStatus(s: AfkStatus, now: Date = new Date()): string {
    const out = [
        `AFK: ${isActive(s.state) ? "ON" : "OFF"} (${DISPATCH_WORKFLOW} ${s.state})`,
    ];
    out.push(
        s.passes.length === 0
            ? "passes running: none"
            : `passes running: ${s.passes.length}\n` +
                  s.passes
                      .map(
                          (p) =>
                              `  ${p.displayTitle} — ${p.status} since ${localTime(p.createdAt, now)}`
                      )
                      .join("\n")
    );
    if (s.dispatchLive) out.push("dispatcher: a run is in flight now");
    if (s.lastDispatch === null) out.push("last dispatcher run: none");
    else {
        const r = s.lastDispatch;
        out.push(
            `last dispatcher run: ${localTime(r.createdAt, now)} (${r.event ?? "?"}, ${r.conclusion || r.status})`
        );
        out.push(...s.dispatchLines.map((l) => `  ${l}`));
    }
    return out.join("\n");
}
