// Agent passes per machine (issue #12429, ADR 0191 §8): a schedule from
// `tolaria.config.json` (`afkSlots`), one override stored as a repository
// variable that expires by itself. Pure: plain data in, slots out. Times are
// Europe/Rome (`afkSlots.timeZone`).

export const SLOTS_VARIABLE = "AFK_SLOTS_OVERRIDE";
const DEFAULT_TIME_ZONE = "Europe/Rome";

export interface HostSchedule {
    /** Passes by day. */
    day: number;
    /** Passes by night. */
    night: number;
}

export interface SlotsSchedule {
    timeZone: string;
    /** Local `HH:MM` the day starts (night ends). */
    dayFrom: string;
    /** Local `HH:MM` the night starts. */
    nightFrom: string;
    hosts: Record<string, HostSchedule>;
}

export interface SlotsOverride {
    host: string;
    slots: number;
    /** Epoch ms the override ends. */
    until: number;
    /** `--now`: passes beyond the count are stopped, not drained. */
    now: boolean;
}

export interface HostSlots {
    host: string;
    slots: number;
    source: "schedule" | "override";
}

export interface SlotsReading {
    hosts: HostSlots[];
    /** Overrides read but past their end: ignored. */
    expired: SlotsOverride[];
    /** Overrides still standing. */
    active: SlotsOverride[];
}

export const DEFAULT_SCHEDULE: SlotsSchedule = {
    timeZone: DEFAULT_TIME_ZONE,
    dayFrom: "08:00",
    nightFrom: "22:00",
    hosts: {
        macbook: { day: 1, night: 3 },
        huawei: { day: 3, night: 3 },
    },
};

function count(v: unknown, fallback: number): number {
    return typeof v === "number" && Number.isInteger(v) && v >= 0
        ? v
        : fallback;
}

function hhmm(v: unknown, fallback: string): string {
    return typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v)
        ? v
        : fallback;
}

/** `afkSlots` from the parsed config file; a missing field takes its default. */
export function parseSlotsSchedule(raw: unknown): SlotsSchedule {
    const b = (raw as { afkSlots?: Record<string, unknown> } | null)?.afkSlots;
    if (!b) return DEFAULT_SCHEDULE;
    const hostsRaw = b.hosts as Record<string, Record<string, unknown>>;
    const hosts: Record<string, HostSchedule> = {};
    if (hostsRaw && typeof hostsRaw === "object") {
        for (const [h, v] of Object.entries(hostsRaw))
            hosts[h] = { day: count(v?.day, 1), night: count(v?.night, 1) };
    }
    return {
        timeZone:
            typeof b.timeZone === "string" ? b.timeZone : DEFAULT_TIME_ZONE,
        dayFrom: hhmm(b.dayFrom, DEFAULT_SCHEDULE.dayFrom),
        nightFrom: hhmm(b.nightFrom, DEFAULT_SCHEDULE.nightFrom),
        hosts: Object.keys(hosts).length > 0 ? hosts : DEFAULT_SCHEDULE.hosts,
    };
}

/** Minutes since local midnight in `timeZone` at `ms`. */
export function localMinutes(ms: number, timeZone: string): number {
    const parts = new Intl.DateTimeFormat("en-GB", {
        timeZone,
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
    }).formatToParts(new Date(ms));
    const get = (t: string) =>
        Number(parts.find((p) => p.type === t)?.value ?? 0);
    return get("hour") * 60 + get("minute");
}

function toMinutes(s: string): number {
    const [h, m] = s.split(":").map(Number);
    return h * 60 + m;
}

/** Whether `ms` is in the night window (`nightFrom` → `dayFrom`, wrapping). */
export function isNight(ms: number, s: SlotsSchedule): boolean {
    const m = localMinutes(ms, s.timeZone);
    const day = toMinutes(s.dayFrom);
    const night = toMinutes(s.nightFrom);
    return day <= night ? m < day || m >= night : m >= night && m < day;
}

export function scheduledSlots(
    host: string,
    ms: number,
    s: SlotsSchedule
): number | null {
    const h = s.hosts[host];
    if (!h) return null;
    return isNight(ms, s) ? h.night : h.day;
}

/** The next instant, strictly after `from`, whose local time is `HH:MM`. */
export function nextLocalTime(
    from: number,
    time: string,
    timeZone: string
): number {
    const target = toMinutes(time);
    let t = Math.floor(from / 60_000) * 60_000 + 60_000;
    for (let i = 0; i < 24 * 60 + 61; i++, t += 60_000)
        if (localMinutes(t, timeZone) === target) return t;
    throw new Error(`no instant at ${time}`);
}

/** The variable's JSON → overrides; anything unreadable → none (fail open). */
export function parseOverrides(
    raw: string | null | undefined
): SlotsOverride[] {
    if (!raw) return [];
    try {
        const v = JSON.parse(raw);
        if (!Array.isArray(v)) return [];
        return v
            .filter(
                (o): o is SlotsOverride =>
                    typeof o?.host === "string" &&
                    Number.isInteger(o.slots) &&
                    o.slots >= 0 &&
                    Number.isFinite(o.until)
            )
            .map((o) => ({
                host: o.host,
                slots: o.slots,
                until: o.until,
                now: o.now === true,
            }));
    } catch {
        return [];
    }
}

/** Slots per host: the schedule, replaced by a standing override; an
 *  override for one host never touches another's count. */
export function slotsNow(
    schedule: SlotsSchedule,
    overrides: readonly SlotsOverride[],
    nowMs: number
): SlotsReading {
    const active = overrides.filter((o) => o.until > nowMs);
    const expired = overrides.filter((o) => o.until <= nowMs);
    const hosts: HostSlots[] = Object.keys(schedule.hosts).map((host) => {
        const o = active.find((x) => x.host === host);
        return o
            ? { host, slots: o.slots, source: "override" as const }
            : {
                  host,
                  slots: scheduledSlots(host, nowMs, schedule) ?? 0,
                  source: "schedule" as const,
              };
    });
    // An override for a host the schedule does not name still binds it.
    for (const o of active)
        if (!hosts.some((h) => h.host === o.host))
            hosts.push({ host: o.host, slots: o.slots, source: "override" });
    return { hosts, expired, active };
}

/** `slots` per host as a map; a host not in it is not capped. */
export function capsOf(reading: SlotsReading): Record<string, number> {
    return Object.fromEntries(reading.hosts.map((h) => [h.host, h.slots]));
}

/** Overrides after setting `next`: it replaces its host's, expired ones go. */
export function withOverride(
    current: readonly SlotsOverride[],
    next: SlotsOverride,
    nowMs: number
): SlotsOverride[] {
    return [
        ...current.filter((o) => o.host !== next.host && o.until > nowMs),
        next,
    ];
}

/** `3h`, `90m` → ms; null when unreadable. */
export function parseDuration(s: string): number | null {
    const m = /^(\d+(?:\.\d+)?)(h|m)$/.exec(s);
    if (!m) return null;
    return Math.round(Number(m[1]) * (m[2] === "h" ? 3_600_000 : 60_000));
}

export function describeSlots(
    reading: SlotsReading,
    timeZone: string
): string[] {
    const fmt = (ms: number) =>
        new Date(ms).toLocaleString("en-GB", { timeZone, hour12: false });
    return [
        ...reading.hosts.map((h) => `${h.host}: ${h.slots} (${h.source})`),
        ...reading.active.map(
            (o) =>
                `override ${o.host}=${o.slots} until ${fmt(o.until)} ${timeZone}${o.now ? " (--now)" : ""}`
        ),
        ...reading.expired.map(
            (o) => `override ${o.host}=${o.slots} expired at ${fmt(o.until)}`
        ),
    ];
}

/** Running passes on `host` beyond its cap, newest first to stop (`--now`). */
export function excessToStop<T extends { startedAt: number }>(
    running: readonly T[],
    cap: number
): T[] {
    return [...running]
        .sort((a, b) => b.startedAt - a.startedAt)
        .slice(0, Math.max(0, running.length - cap));
}
