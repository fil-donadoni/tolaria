#!/usr/bin/env bun
// `bun run census:latent-floor [--check]` — the Latent Floor census (issue
// #12186, `scripts/lib/latent-floor-census.ts`): every card the non-creature
// floor holds, attributed to its Blocker classes, read context-free over the
// whole catalogue (hand-written and compiled). Prints a markdown report;
// `--check` prints only the class guard's verdict and exits 1 on a red (an
// untracked class or a stale row of `data/latent-floor-blockers.json`).
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { catalogueDefinitions, handWrittenSetCodeOf } from "../convex/cards";
import {
    type BlockerTrackingRow,
    blockerClassCounts,
    checkBlockerTracking,
    floorHeld,
    formatBlockerGuard,
    formatCensus,
    incompleteCards,
} from "./lib/latent-floor-census";

const TABLE = fileURLToPath(
    new URL("../data/latent-floor-blockers.json", import.meta.url)
);

try {
    const rows = JSON.parse(
        readFileSync(TABLE, "utf8")
    ) as BlockerTrackingRow[];
    const incomplete = incompleteCards(
        catalogueDefinitions(),
        (id) => handWrittenSetCodeOf(id) !== undefined
    );
    const held = floorHeld(incomplete);
    const guard = formatBlockerGuard(
        checkBlockerTracking(
            blockerClassCounts(held),
            rows,
            blockerClassCounts(incomplete)
        )
    );
    if (!process.argv.includes("--check")) {
        process.stdout.write(formatCensus(incomplete, rows));
    }
    for (let i = 0; i < guard.length; i++) console.error(guard[i]);
    if (guard.length > 0) process.exit(1);
    if (process.argv.includes("--check")) {
        console.log(
            `census:latent-floor: ${held.length} floor-held cards, every class tracked`
        );
    }
} catch (error: unknown) {
    console.error(
        `census:latent-floor: ${error instanceof Error ? error.message : String(error)}`
    );
    process.exit(1);
}
