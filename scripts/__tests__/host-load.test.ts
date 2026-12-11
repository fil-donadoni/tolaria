// Host Load Report (issue #12058, ADR 0156 Amendment X): the classifier tells
// an owner's hand-run session from a runner job's by ancestry, the parsers read
// both OSes, the wire form round-trips, and a failed sample publishes nothing.
import { describe, expect, it } from "vitest";
import { HOST_LOAD_STALE_MS, tick, type HeartbeatDeps } from "../lib/heartbeat";
import {
    classifyHostLoad,
    decodeHostLoad,
    encodeHostLoad,
    hostLoadContext,
    parseMemoryPressureFree,
    parseMeminfo,
    parsePressureLevel,
    parsePs,
    parsePsiSome60,
    parseSwapUsage,
    readHostLoad,
    type HostFacts,
    type PsRow,
} from "../lib/host-load";

const NOW = Date.parse("2026-12-11T10:00:00Z");
const FACTS: HostFacts = {
    memFreePct: 40,
    swapUsedPct: 25.5,
    pressure: { source: "level", level: "normal" },
    load1: 3.2,
    ncpu: 8,
};
const WORKER =
    "/Users/o/actions-runner/macbook-pass-2/bin.2.338.2/Runner.Worker spawnclient 1 2";
const row = (pid: number, ppid: number, command: string): PsRow => ({
    pid,
    ppid,
    command,
});
const classify = (ps: PsRow[]) =>
    classifyHostLoad({ ps, facts: FACTS, now: NOW });

describe("classifyHostLoad — ancestry decides whose process it is (ADR 0156 Amendment X)", () => {
    it("a runner-descended claude is not manual", () => {
        const r = classify([
            row(1, 0, "/sbin/launchd"),
            row(10, 1, WORKER),
            row(11, 10, "bash -c run"),
            row(12, 11, "/Users/o/.local/bin/claude -p /next-ticket 1"),
        ]);
        expect(r.manualSessions).toBe(0);
        expect(r.passes).toBe(1);
    });

    it("a terminal claude is manual; its subagent claude counts once", () => {
        const r = classify([
            row(1, 0, "/sbin/launchd"),
            row(20, 1, "-zsh"),
            row(21, 20, "claude --model opus"),
            row(22, 21, "claude --agent review"),
        ]);
        expect(r.manualSessions).toBe(1);
    });

    it("a path or argument that merely says claude is not a session", () => {
        const r = classify([
            row(1, 0, "/sbin/launchd"),
            row(2, 1, "vim /Users/o/.claude/CLAUDE.md"),
            row(3, 1, "bun run claude-sync"),
        ]);
        expect(r.manualSessions).toBe(0);
    });

    it("a runner-descended vitest is not manualHeavy", () => {
        const r = classify([
            row(10, 1, WORKER),
            row(11, 10, "node /w/node_modules/.bin/vitest run a.test.ts"),
            row(12, 11, "node vitest worker"),
        ]);
        expect(r.manualHeavy).toBe(0);
    });

    it("a hand-run vitest is manualHeavy, once with its workers", () => {
        const r = classify([
            row(1, 0, "/sbin/launchd"),
            row(30, 1, "node /w/node_modules/.bin/vitest run a.test.ts"),
            row(31, 30, "node vitest worker"),
            row(32, 30, "node vitest worker"),
        ]);
        expect(r.manualHeavy).toBe(1);
    });

    it("a hand-run headless Chrome and Vite are manualHeavy; a headed Chrome is not", () => {
        const r = classify([
            row(
                40,
                1,
                "/Applications/Google Chrome --headless=new --remote-debugging-port=0"
            ),
            row(41, 1, "node /w/node_modules/vite/bin/vite.js"),
            row(
                42,
                1,
                "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
            ),
        ]);
        expect(r.manualHeavy).toBe(2);
    });

    it("passes counts pass runners only, not lane or maint", () => {
        const r = classify([
            row(10, 1, WORKER),
            row(11, 1, WORKER.replace("pass-2", "pass-3")),
            row(12, 1, WORKER.replace("pass-2", "lane-1")),
            row(13, 1, WORKER.replace("pass-2", "maint-1")),
        ]);
        expect(r.passes).toBe(2);
    });

    it("carries the facts and the sample time through", () => {
        const r = classify([row(1, 0, "init")]);
        expect(r).toMatchObject({
            ...FACTS,
            sampledAt: "2026-12-11T10:00:00.000Z",
        });
    });

    it("survives a parent cycle", () => {
        expect(() => classify([row(1, 2, "a"), row(2, 1, "b")])).not.toThrow();
    });
});

describe("parsers — macOS and Linux readings", () => {
    it("parses ps, skipping a malformed line", () => {
        expect(
            parsePs("  1     0 /sbin/launchd\nnope\n 22  1 claude -p x\n")
        ).toEqual([row(1, 0, "/sbin/launchd"), row(22, 1, "claude -p x")]);
    });

    it("macOS: free percentage, swap, pressure level", () => {
        expect(
            parseMemoryPressureFree("System-wide memory free percentage: 53%\n")
        ).toBe(53);
        expect(
            parseSwapUsage(
                "total = 11264.00M  used = 5632.00M  free = 5632.00M  (encrypted)"
            )
        ).toBe(50);
        expect(
            parseSwapUsage("total = 0.00M  used = 0.00M  free = 0.00M")
        ).toBe(0);
        expect(parsePressureLevel("4\n")).toBe("critical");
        expect(parsePressureLevel("2")).toBe("warn");
        expect(parsePressureLevel("junk")).toBeNull();
        expect(parseMemoryPressureFree("garbage")).toBeNull();
    });

    it("Linux: meminfo and PSI some avg60", () => {
        const meminfo =
            "MemTotal: 16000000 kB\nMemFree: 100 kB\nMemAvailable: 4000000 kB\nSwapTotal: 2000000 kB\nSwapFree: 1500000 kB\n";
        expect(parseMeminfo(meminfo)).toEqual({
            memFreePct: 25,
            swapUsedPct: 25,
        });
        expect(parseMeminfo("MemTotal: 1 kB\n")).toBeNull();
        expect(
            parsePsiSome60(
                "some avg10=0.00 avg60=1.25 avg300=0.50 total=9\nfull avg10=0 avg60=0.5 avg300=0 total=1\n"
            )
        ).toBe(1.25);
        expect(parsePsiSome60("")).toBeNull();
    });
});

describe("wire form and reader", () => {
    const report = classify([row(10, 1, WORKER), row(20, 1, "claude")]);

    it("round-trips and fits a commit-status description", () => {
        const text = encodeHostLoad(report);
        expect(text.length).toBeLessThanOrEqual(140);
        expect(decodeHostLoad(text)).toEqual(report);
        const psi = {
            ...report,
            pressure: { source: "psi" as const, some60: 1.25 },
        };
        expect(decodeHostLoad(encodeHostLoad(psi))).toEqual(psi);
    });

    it("rejects a description missing a field", () => {
        expect(decodeHostLoad("mem=1 swap=2")).toBeNull();
        expect(
            decodeHostLoad(
                encodeHostLoad(report).replace("pr=normal", "pr=weird")
            )
        ).toBeNull();
    });

    const status = (text: string, machine = "mac") => ({
        context: hostLoadContext(machine),
        description: text,
    });

    it("returns the report when fresh, `stale` past 2 × the heartbeat interval", () => {
        const text = encodeHostLoad(report);
        expect(
            readHostLoad(
                [status(text)],
                "mac",
                NOW + 60_000,
                HOST_LOAD_STALE_MS
            )
        ).toEqual(report);
        expect(
            readHostLoad(
                [status(text)],
                "mac",
                NOW + HOST_LOAD_STALE_MS,
                HOST_LOAD_STALE_MS
            )
        ).toEqual(report);
        expect(
            readHostLoad(
                [status(text)],
                "mac",
                NOW + HOST_LOAD_STALE_MS + 1_000,
                HOST_LOAD_STALE_MS
            )
        ).toBe("stale");
    });

    it("`stale` for another host's report, none, garbage or a future time", () => {
        const text = encodeHostLoad(report);
        expect(
            readHostLoad(
                [status(text, "other")],
                "mac",
                NOW,
                HOST_LOAD_STALE_MS
            )
        ).toBe("stale");
        expect(readHostLoad([], "mac", NOW, HOST_LOAD_STALE_MS)).toBe("stale");
        expect(
            readHostLoad([status("junk")], "mac", NOW, HOST_LOAD_STALE_MS)
        ).toBe("stale");
        expect(
            readHostLoad(
                [status(text)],
                "mac",
                NOW - 5 * 60_000,
                HOST_LOAD_STALE_MS
            )
        ).toBe("stale");
    });
});

describe("tick — a failed sample writes nothing, never a fake zero", () => {
    const base = (over: Partial<HeartbeatDeps>): HeartbeatDeps => ({
        host: "mac",
        now: () => NOW,
        afkDispatchClock: () => ({ active: true, runs: [] }),
        healthFacts: () => ({
            active: true,
            runs: [],
            tip: "abcdef12",
            tipHasVerdict: true,
            pivotInFlight: false,
        }),
        queueGateFacts: () => ({ workflows: [], prs: [] }),
        convexTick: () => ({ probe: "skipped" }),
        dispatchAfk: () => undefined,
        dispatchHealthGate: () => undefined,
        ...over,
    });
    const report = classify([row(1, 0, "init")]);

    it("publishes the sampled report", () => {
        const published: unknown[] = [];
        const s = tick(
            base({
                sampleHostLoad: () => report,
                publishHostLoad: (r) => void published.push(r),
            })
        );
        expect(published).toEqual([report]);
        expect(s.hostLoad).toEqual({ report, published: true });
    });

    it("a throwing sample publishes nothing and carries no report", () => {
        const published: unknown[] = [];
        const s = tick(
            base({
                sampleHostLoad: () => {
                    throw new Error("host load: cannot read vm.swapusage");
                },
                publishHostLoad: (r) => void published.push(r),
            })
        );
        expect(published).toEqual([]);
        expect(s.hostLoad).toEqual({
            published: false,
            error: "host load: cannot read vm.swapusage",
        });
    });

    it("a dry run samples, publishes nothing", () => {
        const published: unknown[] = [];
        const s = tick(
            base({
                dryRun: true,
                sampleHostLoad: () => report,
                publishHostLoad: (r) => void published.push(r),
            })
        );
        expect(published).toEqual([]);
        expect(s.hostLoad).toEqual({ report, published: false });
    });

    it("a failed publish is an error with the report kept", () => {
        const s = tick(
            base({
                sampleHostLoad: () => report,
                publishHostLoad: () => {
                    throw new Error("gh api statuses failed");
                },
            })
        );
        expect(s.hostLoad).toEqual({
            report,
            published: false,
            error: "gh api statuses failed",
        });
    });
});
