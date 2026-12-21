#!/usr/bin/env bun
// `bun run device:preflight <issue>` — `/next-ticket` § 2's first step
// (issue #13902): exit 0 = this machine may claim the issue, exit 1 = it
// carries a `device:*` label for another host (a stop, before any claim; it
// hands nothing back and edits no label). The decision is `devicePreflight`.
import { readFileSync } from "node:fs";
import { CONFIG_PATH } from "./lib/branches";
import {
    devicePreflight,
    machineHost,
    parseAfkDispatchConfig,
} from "./lib/afk-dispatch";

const issue = Number(process.argv[2]);
if (!Number.isInteger(issue) || issue <= 0) {
    console.error("usage: bun run device:preflight <issue>");
    process.exit(2);
}
const config = parseAfkDispatchConfig(
    JSON.parse(readFileSync(CONFIG_PATH, "utf8"))
);
const proc = Bun.spawnSync([
    "gh",
    "issue",
    "view",
    String(issue),
    "--json",
    "labels",
    "--jq",
    '[.labels[].name] | join("\\n")',
]);
if (proc.exitCode !== 0) {
    console.error(`issue #${issue}: labels unreadable — not claimed`);
    process.exit(1);
}
const labels = proc.stdout.toString().split("\n").filter(Boolean);
const stop = devicePreflight(
    labels,
    config.deviceHosts,
    machineHost(process.env)
);
if (stop !== null) {
    console.error(`issue #${issue}: ${stop}`);
    process.exit(1);
}
console.log(`issue #${issue}: no device constraint for this machine`);
