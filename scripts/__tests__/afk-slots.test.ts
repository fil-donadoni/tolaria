// Agent passes per machine (issue #12429, ADR 0191 §8): plain data in.
import { describe, expect, it } from "vitest";
import {
    DEFAULT_SCHEDULE,
    capsOf,
    excessToStop,
    nextLocalTime,
    parseDuration,
    parseOverrides,
    parseSlotsSchedule,
    slotsNow,
    withOverride,
} from "../lib/afk-slots";
import { passSlots, type RunnerRow } from "../lib/afk-dispatch";

// 2026-12-14 Rome is CET (UTC+1): 10:00Z = 11:00 day, 23:30Z = 00:30 night.
const DAY = Date.parse("2026-12-14T10:00:00Z");
const NIGHT = Date.parse("2026-12-14T23:30:00Z");
const slotsOf = (r: ReturnType<typeof slotsNow>, h: string) =>
    r.hosts.find((x) => x.host === h)?.slots;

describe("slotsNow", () => {
    it("follows the schedule: one by day, three by night, huawei three", () => {
        const d = slotsNow(DEFAULT_SCHEDULE, [], DAY);
        expect(slotsOf(d, "macbook")).toBe(1);
        expect(slotsOf(d, "huawei")).toBe(3);
        const n = slotsNow(DEFAULT_SCHEDULE, [], NIGHT);
        expect(slotsOf(n, "macbook")).toBe(3);
    });
    it("an override for one host leaves the other unchanged", () => {
        const o = [
            { host: "macbook", slots: 0, until: DAY + 1000, now: false },
        ];
        const r = slotsNow(DEFAULT_SCHEDULE, o, DAY);
        expect(slotsOf(r, "macbook")).toBe(0);
        expect(slotsOf(r, "huawei")).toBe(3);
    });
    it("an expired override is ignored and reported expired", () => {
        const o = [{ host: "macbook", slots: 0, until: DAY - 1, now: false }];
        const r = slotsNow(DEFAULT_SCHEDULE, o, DAY);
        expect(slotsOf(r, "macbook")).toBe(1);
        expect(r.expired).toHaveLength(1);
        expect(r.active).toHaveLength(0);
    });
});

describe("parsing", () => {
    it("reads the config block and falls back", () => {
        expect(parseSlotsSchedule(null)).toEqual(DEFAULT_SCHEDULE);
        expect(
            parseSlotsSchedule({
                afkSlots: { hosts: { a: { day: 2, night: 4 } } },
            }).hosts.a
        ).toEqual({ day: 2, night: 4 });
    });
    it("unreadable override variable → none", () => {
        expect(parseOverrides("nope")).toEqual([]);
        expect(parseOverrides(null)).toEqual([]);
    });
    it("--until resolves to the next Rome HH:MM", () => {
        const t = nextLocalTime(DAY, "13:00", "Europe/Rome");
        expect(t).toBe(Date.parse("2026-12-14T12:00:00Z"));
        expect(nextLocalTime(DAY, "09:00", "Europe/Rome")).toBe(
            Date.parse("2026-12-15T08:00:00Z")
        );
    });
    it("durations and replacing a host's override", () => {
        expect(parseDuration("3h")).toBe(10_800_000);
        expect(parseDuration("x")).toBeNull();
        const a = { host: "m", slots: 1, until: DAY + 5, now: false };
        const b = { host: "m", slots: 2, until: DAY + 9, now: true };
        expect(withOverride([a], b, DAY)).toEqual([b]);
    });
    it("excess to stop is the newest first", () => {
        const runs = [{ startedAt: 1 }, { startedAt: 3 }, { startedAt: 2 }];
        expect(excessToStop(runs, 1).map((r) => r.startedAt)).toEqual([3, 2]);
    });
});

describe("dispatcher admission", () => {
    const row = (name: string, host: string, busy: boolean): RunnerRow => ({
        name,
        status: "online",
        busy,
        labels: ["pass", `host:${host}`],
    });
    it("admits no more on a host than its cap, busy passes counted", () => {
        const rows = [
            row("m1", "macbook", true),
            row("m2", "macbook", false),
            row("m3", "macbook", false),
            row("h1", "huawei", false),
            row("h2", "huawei", false),
        ];
        const caps = capsOf(slotsNow(DEFAULT_SCHEDULE, [], DAY));
        const s = passSlots(rows, null, [], [], caps);
        expect(s.free.filter((h) => h === "macbook")).toHaveLength(0);
        expect(s.free.filter((h) => h === "huawei")).toHaveLength(2);
        expect(s.pinned).toBe(true);
        expect(passSlots(rows, null, [], [], {}).pinned).toBeUndefined();
        const night = capsOf(slotsNow(DEFAULT_SCHEDULE, [], NIGHT));
        expect(
            passSlots(rows, null, [], [], night).free.filter(
                (h) => h === "macbook"
            )
        ).toHaveLength(2);
    });
});

describe("passSlots — a waiting pass costs its own host (issue #14058)", () => {
    const run = (id: number, pinnedHost?: string) => ({
        id,
        title: `afk-pass #${id}`,
        status: "queued",
        conclusion: null,
        createdAt: "2026-12-22T10:00:00Z",
        updatedAt: "2026-12-22T10:00:00Z",
        ...(pinnedHost ? { pinnedHost } : {}),
    });
    const runner = (name: string, host: string, status: string): RunnerRow => ({
        name,
        status,
        busy: false,
        labels: ["pass", `host:${host}`],
    });
    const rows = [
        runner("m1", "macbook", "online"),
        runner("h1", "huawei", "offline"),
    ];

    it("two passes waiting for an offline host leave the online host's slot", () => {
        const s = passSlots(rows, null, [run(1, "huawei"), run(2, "huawei")]);
        expect(s.free).toEqual(["macbook"]);
    });
    it("an unpinned waiting pass still takes the last slot", () => {
        expect(passSlots(rows, null, [run(1)]).free).toEqual([]);
    });
    it("a pass waiting for the online host takes its slot", () => {
        expect(passSlots(rows, null, [run(1, "macbook")]).free).toEqual([]);
    });
});
