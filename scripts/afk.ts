#!/usr/bin/env bun
// `bun run afk [status|start|stop]` — the AFK switch (issue #13707, the
// owner's `/afk`). The switch is the dispatcher's kill switch
// (docs/guides/github-pipeline.md § Kill switch); every decision is in
// lib/afk-switch.ts, this file only reads GitHub and runs what it returns.
//
//   status — ON/OFF, the `afk-pass` runs live now, and the last dispatcher
//            run's own report lines (holds, dispatches, budget);
//   start  — enable `afk-dispatch.yml` and dispatch one run; no-op when ON;
//   stop   — disable it; running passes finish; no-op when OFF.
//
// Every action ends with the status, so the answer reads the state it left.

import { gh } from "./lib/gh";
import {
    DISPATCH_WORKFLOW,
    PASS_WORKFLOW,
    dispatcherLines,
    isActive,
    lastReportingRun,
    liveRuns,
    parseAction,
    renderStatus,
    switchCommands,
    type RunRow,
} from "./lib/afk-switch";

const RUN_FIELDS = "databaseId,status,conclusion,createdAt,displayTitle,event";

function workflowState(): string {
    return gh([
        "api",
        `repos/{owner}/{repo}/actions/workflows/${DISPATCH_WORKFLOW}`,
        "--jq",
        ".state",
    ]).trim();
}

function runs(workflow: string, limit: number): RunRow[] {
    return JSON.parse(
        gh([
            "run",
            "list",
            "--workflow",
            workflow,
            "--limit",
            String(limit),
            "--json",
            RUN_FIELDS,
        ])
    ) as RunRow[];
}

function status(state: string): string {
    // Every `issues: labeled` event starts a dispatcher run that skips unless
    // the label is `ready-for-agent`: a busy half hour holds dozens of them
    // above the last run that reported, so read deep.
    const dispatches = runs(DISPATCH_WORKFLOW, 200);
    const last = lastReportingRun(dispatches);
    let lines: string[] = [];
    if (last !== null) {
        try {
            lines = dispatcherLines(
                gh(["run", "view", String(last.databaseId), "--log"])
            );
        } catch {
            lines = ["(log not readable)"];
        }
    }
    return renderStatus({
        state,
        passes: liveRuns(runs(PASS_WORKFLOW, 30)),
        lastDispatch: last,
        dispatchLines: lines,
        dispatchLive: liveRuns(dispatches).length > 0,
    });
}

const action = parseAction(process.argv[2]);
if (action === null) {
    console.error(
        `afk: unknown action "${process.argv[2]}" — status, start or stop`
    );
    process.exit(2);
}

const before = workflowState();
const commands = switchCommands(action, before);
if (action !== "status") {
    if (commands.length === 0)
        console.log(
            `afk ${action}: nothing to do, AFK is already ${isActive(before) ? "ON" : "OFF"}`
        );
    for (const c of commands) {
        gh(c);
        console.log(`afk ${action}: gh ${c.join(" ")}`);
    }
    if (action === "stop" && commands.length > 0)
        console.log("afk stop: running passes finish; no new pass starts");
    console.log("");
}
console.log(status(commands.length > 0 ? workflowState() : before));
