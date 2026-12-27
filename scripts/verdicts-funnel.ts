#!/usr/bin/env bun
// `bun run verdicts:funnel <log>…` — the Verdict Proposal funnel report
// (ADR 0129 §8): reads the `[verdict-funnel]` lines a measured game printed
// to the browser console (pasted into one or more files, or piped on stdin)
// and prints the per-class table and the per-game median. Offline; the lines
// carry counts only. Turning the measurement on: `src/lib/ai/verdict-funnel.ts`.
import { readFileSync } from "node:fs";
import {
    formatFunnelReport,
    parseFunnelLines,
} from "../convex/gre/ai/verdicts/funnel";

function main(): void {
    const files = process.argv.slice(2);
    const text =
        files.length === 0
            ? readFileSync(0, "utf8")
            : files.map((f) => readFileSync(f, "utf8")).join("\n");
    const games = parseFunnelLines(text);
    if (games.length === 0) {
        throw new Error("no [verdict-funnel] line found");
    }
    process.stdout.write(formatFunnelReport(games));
}

try {
    main();
} catch (error: unknown) {
    console.error(
        `verdicts:funnel: ${error instanceof Error ? error.message : String(error)}`
    );
    process.exit(1);
}
