#!/usr/bin/env bun
// `bun run capability:coverage` — Capability coverage on the ranked Target
// decks (ADR 0192, Decision 9): every requirement no card of a deck provides,
// each with its cause (`scripts/lib/capability-coverage.ts` says what a
// requirement and a cause are). Prints a markdown report for a research
// note; gates nothing.
//
//   bun run capability:coverage                      # every deck Target ranked 1–2
//   bun run capability:coverage -- --max-priority 3  # a ranked set or format is skipped
//   bun run capability:coverage -- --target modern-metagame
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import "../convex/cards";
import { catalogueIdByName } from "../convex/cards/catalogue";
import { tryGetDefinition } from "../convex/cards/registry";
import {
    coverageTargets,
    deckCoverage,
    formatCoverageReport,
    parseCapabilityCoverageArgs,
    resolveDeck,
    targetDecks,
    type TargetReport,
} from "./lib/capability-coverage";
import {
    deckListDecks,
    parseNameList,
    readTargetRegistry,
} from "./lib/targets";

function main(): void {
    const args = parseCapabilityCoverageArgs(process.argv.slice(2));
    const root = resolve(import.meta.dirname, "..");
    const registry = readTargetRegistry(root);
    const lookup = (name: string) => {
        const id = catalogueIdByName(name);
        return id === null ? null : tryGetDefinition(id);
    };
    const reports: TargetReport[] = coverageTargets(registry, args).map(
        (row) => ({
            target: row.id,
            decks: targetDecks(row, {
                decks: (r) => deckListDecks(r, root),
                names: (r) =>
                    parseNameList(
                        readFileSync(join(root, r.source), "utf8"),
                        r.source
                    ),
            }).map((deck) => deckCoverage(resolveDeck(deck, lookup))),
        })
    );
    process.stdout.write(formatCoverageReport(reports));
}

try {
    main();
} catch (error: unknown) {
    console.error(
        `capability:coverage: ${error instanceof Error ? error.message : String(error)}`
    );
    process.exit(1);
}
