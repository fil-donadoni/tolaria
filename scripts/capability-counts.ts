#!/usr/bin/env bun
// `bun run capability:counts` — over the catalogue, per family, how many
// enablers have a count a rule can read (ADR 0192 Amendment I, point 6,
// `scripts/lib/capability-counts.ts`). Prints a markdown table for a research
// note; gates nothing.
import { catalogueDefinitions } from "../convex/cards";
import { isPlayableDefinition } from "./lib/capabilities-derive";
import {
    formatCountReport,
    formatGoalQuantityReport,
    readEnablerCounts,
    readGoalQuantities,
} from "./lib/capability-counts";

try {
    const playable = [...catalogueDefinitions()].filter(isPlayableDefinition);
    process.stdout.write(
        `${formatCountReport(readEnablerCounts(playable))}\n${formatGoalQuantityReport(readGoalQuantities(playable))}`
    );
} catch (error: unknown) {
    console.error(
        `capability:counts: ${error instanceof Error ? error.message : String(error)}`
    );
    process.exit(1);
}
