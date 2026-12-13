#!/usr/bin/env bun
// `bun run afk:slots [<host> <n> [--for 3h | --until HH:MM] [--now]]`
// (issue #12429, ADR 0191 §8). No arguments: print the schedule, the
// override and when it ends. Otherwise store the override as the repository
// variable `AFK_SLOTS_OVERRIDE`, read by every machine. Times: Europe/Rome.

import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import {
    SLOTS_VARIABLE,
    describeSlots,
    nextLocalTime,
    parseDuration,
    parseOverrides,
    parseSlotsSchedule,
    slotsNow,
    withOverride,
} from "./lib/afk-slots";

function gh(
    args: string[],
    input?: string
): { ok: boolean; out: string; err: string } {
    const r = spawnSync("gh", args, { encoding: "utf8", input });
    return {
        ok: r.status === 0,
        out: (r.stdout ?? "").trim(),
        err: (r.stderr ?? "").trim(),
    };
}

function main(): void {
    const argv = process.argv.slice(2);
    const schedule = parseSlotsSchedule(
        JSON.parse(readFileSync("tolaria.config.json", "utf8"))
    );
    const now = Date.now();
    const read = gh(["variable", "get", SLOTS_VARIABLE]);
    if (!read.ok && !/not found|404/i.test(read.err)) {
        console.error(
            "could not read the repository variable; nothing changed"
        );
        process.exit(1);
    }
    const current = parseOverrides(read.ok ? read.out : null);

    if (argv.length === 0) {
        console.log(
            describeSlots(
                slotsNow(schedule, current, now),
                schedule.timeZone
            ).join("\n")
        );
        return;
    }
    const [host, nRaw, ...rest] = argv;
    const slots = Number(nRaw);
    if (!host || !Number.isInteger(slots) || slots < 0) {
        console.error(
            "usage: afk:slots <host> <n> [--for 3h | --until HH:MM] [--now]"
        );
        process.exit(2);
    }
    let until: number | null = null;
    let stopNow = false;
    for (let i = 0; i < rest.length; i++) {
        if (rest[i] === "--now") stopNow = true;
        else if (rest[i] === "--for") {
            const d = parseDuration(rest[++i] ?? "");
            if (d === null) {
                console.error("--for takes e.g. 3h or 90m");
                process.exit(2);
            }
            until = now + d;
        } else if (rest[i] === "--until") {
            const t = rest[++i] ?? "";
            if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(t)) {
                console.error("--until takes HH:MM (Europe/Rome)");
                process.exit(2);
            }
            until = nextLocalTime(now, t, schedule.timeZone);
        } else {
            console.error(`unknown argument ${rest[i]}`);
            process.exit(2);
        }
    }
    until ??= now + 3 * 3_600_000;
    const next = withOverride(
        current,
        { host, slots, until, now: stopNow },
        now
    );
    const set = spawnSync(
        "gh",
        ["variable", "set", SLOTS_VARIABLE, "--body", JSON.stringify(next)],
        { encoding: "utf8" }
    );
    if (set.status !== 0) {
        console.error("could not set the repository variable");
        process.exit(1);
    }
    console.log(
        describeSlots(slotsNow(schedule, next, now), schedule.timeZone).join(
            "\n"
        )
    );
}

main();
