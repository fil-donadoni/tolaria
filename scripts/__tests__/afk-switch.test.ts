import { describe, expect, it } from "vitest";
import {
    dispatcherLines,
    lastReportingRun,
    liveRuns,
    parseAction,
    renderStatus,
    switchCommands,
    type RunRow,
} from "../lib/afk-switch";

describe("the AFK switch (issue #13707)", () => {
    it("reads status by default and refuses an unknown action", () => {
        expect(parseAction(undefined)).toBe("status");
        expect(parseAction("")).toBe("status");
        expect(parseAction("STOP")).toBe("stop");
        expect(parseAction("pause")).toBeNull();
    });

    it("start on a disabled dispatcher enables it and dispatches one run now", () => {
        expect(switchCommands("start", "disabled_manually")).toEqual([
            ["workflow", "enable", "afk-dispatch.yml"],
            ["workflow", "run", "afk-dispatch.yml"],
        ]);
    });

    it("start on an active dispatcher and stop on a disabled one do nothing", () => {
        expect(switchCommands("start", "active")).toEqual([]);
        expect(switchCommands("stop", "disabled_manually")).toEqual([]);
        expect(switchCommands("status", "active")).toEqual([]);
    });

    it("stop disables the dispatcher and nothing else: running passes finish", () => {
        expect(switchCommands("stop", "active")).toEqual([
            ["workflow", "disable", "afk-dispatch.yml"],
        ]);
    });

    it("extracts the dispatcher's own lines from a run log, once each", () => {
        const log = [
            "dispatch passes\tafk:dispatch\t2026-12-20T17:40:03.6355830Z afk-dispatch: free pass slots: 4",
            "dispatch passes\tafk:dispatch\t2026-12-20T17:40:03.6378040Z afk-dispatch: held for P0 #13678 (unknown radius)",
            "dispatch passes\tSet up job\t2026-12-20T17:34:51.0277090Z Runner name: 'macbook-pass-3'",
            "afk-dispatch: free pass slots: 4",
        ].join("\n");
        expect(dispatcherLines(log)).toEqual([
            "free pass slots: 4",
            "held for P0 #13678 (unknown radius)",
        ]);
    });

    it("reports from the newest run that ran, past skipped `issues` runs", () => {
        const rows = [
            {
                databaseId: 3,
                status: "in_progress",
                conclusion: "",
                createdAt: "",
                displayTitle: "",
            },
            {
                databaseId: 2,
                status: "completed",
                conclusion: "skipped",
                createdAt: "",
                displayTitle: "",
            },
            {
                databaseId: 1,
                status: "completed",
                conclusion: "success",
                createdAt: "",
                displayTitle: "",
            },
        ];
        expect(lastReportingRun(rows)?.databaseId).toBe(1);
        expect(lastReportingRun(rows.slice(0, 2))).toBeNull();
    });

    it("renders ON/OFF, the live passes and the last dispatcher run", () => {
        const run = (over: Partial<RunRow>): RunRow => ({
            databaseId: 1,
            status: "completed",
            conclusion: "success",
            createdAt: "2026-12-20T17:34:47Z",
            displayTitle: "afk-dispatch",
            event: "schedule",
            ...over,
        });
        const passes = liveRuns([
            run({ displayTitle: "afk-pass #13676", status: "in_progress" }),
            run({ displayTitle: "afk-pass #13694" }),
        ]);
        const out = renderStatus(
            {
                state: "disabled_manually",
                passes,
                lastDispatch: run({}),
                dispatchLines: ["dispatch: none"],
                dispatchLive: false,
            },
            new Date("2026-12-20T18:00:00Z")
        );
        expect(out).toMatch(
            /^AFK: OFF \(afk-dispatch\.yml disabled_manually\)/
        );
        expect(out).toMatch(
            /passes running: 1\n {2}afk-pass #13676 — in_progress since/
        );
        expect(out).not.toMatch(/#13694/);
        expect(out).toMatch(
            /last dispatcher run: .*\(schedule, success\)\n {2}dispatch: none/
        );
    });
});
