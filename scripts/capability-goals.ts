#!/usr/bin/env bun
// `bun run capability:goals` — on real lists, how many cards sit on each side
// of every goal (ADR 0192 Amendment I, `scripts/lib/capability-goals.ts`).
// Prints a markdown report for a research note; gates nothing.
//
//   bun run capability:goals                            # every deck-list Target
//   bun run capability:goals -- --target modern-metagame
import { resolve } from "node:path";
import "../convex/cards";
import { catalogueIdByName } from "../convex/cards/catalogue";
import { tryGetDefinition } from "../convex/cards/registry";
import {
    formatGoalReport,
    goalTargets,
    parseCapabilityGoalsArgs,
    readDeckGoals,
    resolveGoalDeck,
} from "./lib/capability-goals";
import { deckListDecks, readTargetRegistry } from "./lib/targets";

function main(): void {
    const named = parseCapabilityGoalsArgs(process.argv.slice(2));
    const root = resolve(import.meta.dirname, "..");
    const lookup = (name: string) => {
        const id = catalogueIdByName(name);
        return id === null ? null : tryGetDefinition(id);
    };
    const reads = goalTargets(readTargetRegistry(root), named).flatMap((row) =>
        deckListDecks(row, root).map((deck) =>
            readDeckGoals(
                resolveGoalDeck(
                    { id: `${row.id}/${deck.slug}`, entries: deck.main },
                    lookup
                )
            )
        )
    );
    process.stdout.write(formatGoalReport(reads));
}

try {
    main();
} catch (error: unknown) {
    console.error(
        `capability:goals: ${error instanceof Error ? error.message : String(error)}`
    );
    process.exit(1);
}
