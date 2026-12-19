#!/usr/bin/env bun
// `bun run playbook:coverage -- --store <entries.jsonl> [--min-games K]
// [--primers <dir>]` — the deck coverage census of the Playbook's store
// (issue #13541): per deck of the playable population, the decided games and
// read decisions behind it, by Decision Class, its plan and whether its Deck
// Primer is approved; the population's decks the store never names with
// zeros, the retired lists apart. What is counted:
// `scripts/lib/playbook-coverage.ts`. How to read it:
// `docs/guides/playbook-synthetic.md` § The deck coverage census.
//
// It prints counts, deck ids and Primer statuses only — never an entry, never
// a Primer's words — so its output may be quoted. The Primers are read from
// `--primers`, else `../tolaria-playbook/primers/decks` beside the checkout;
// with neither, the primer column reads `?`.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { playbookEntriesOfFiles } from "../convex/gre/ai/playbook/entriesFile";
import {
    deckPrimerOf,
    formatPlaybookCoverage,
    parsePlaybookCoverageArgs,
    playbookCoverageOf,
    type CoverageEntry,
    type DeckPrimer,
} from "./lib/playbook-coverage";
import { RETIRED_DECKS, planOfDeck } from "./lib/playbook-synthetic-decks";
import { syntheticPopulation } from "./lib/playbook-synthetic-population";

const DEFAULT_PRIMERS = join("..", "tolaria-playbook", "primers", "decks");

/** The Deck Primers of `dir` (`<deck>.md`, the README skipped), or `null`
 *  when there is no such directory. */
function readPrimers(dir: string): DeckPrimer[] | null {
    if (!existsSync(dir)) return null;
    return readdirSync(dir)
        .filter((f) => f.endsWith(".md") && f !== "README.md")
        .sort()
        .flatMap((f) => {
            const p = deckPrimerOf(readFileSync(join(dir, f), "utf8"));
            return p ? [p] : [];
        });
}

function main(): void {
    const root = process.cwd();
    const args = parsePlaybookCoverageArgs(process.argv.slice(2));
    const store = resolve(args.store);
    if (!existsSync(store)) throw new Error(`no file at ${store}`);
    const primersDir = resolve(args.primers ?? DEFAULT_PRIMERS);
    if (args.primers !== null && !existsSync(primersDir)) {
        throw new Error(`no Deck Primer directory at ${primersDir}`);
    }
    const entries = playbookEntriesOfFiles([
        { name: store, text: readFileSync(store, "utf8") },
    ]) as CoverageEntry[];
    const { decks } = syntheticPopulation(root);
    const census = playbookCoverageOf(entries, {
        population: decks.map((d) => ({ id: d.id, plan: d.plan })),
        retired: RETIRED_DECKS.map((d) => ({
            id: d.id,
            plan: planOfDeck(d.id),
        })),
        primers: readPrimers(primersDir),
        minGames: args.minGames,
    });
    console.log(`store: ${entries.length} entries — ${store}`);
    console.log(formatPlaybookCoverage(census));
}

if (import.meta.main) {
    try {
        main();
    } catch (error: unknown) {
        console.error(
            `playbook:coverage: ${error instanceof Error ? error.message : String(error)}`
        );
        process.exit(1);
    }
}
