#!/usr/bin/env bun
// `bun run playbook:deck-fingerprint` — one fingerprint per deck, the
// computed deck identity of the Playbook Policy experiment (PRD issue
// #12502): the Generated Vector's card columns summed over the list, plus
// the Deck Needs columns (`scripts/lib/playbook-deck-fingerprint.ts` says
// how they are read). Every deck of the Synthetic Verdict population and
// every retired list the Playbook store still names (issue #13360), or the
// `--deck` ids; an id neither holds is refused by name. How to run it:
// `docs/guides/playbook-synthetic.md` § The exam for the Playbook Policy.
//
// The lists are the public presets and `[VC]` lists, so a row holds nothing
// of the Playbook; it is written as JSON Lines to `--out`, else to the system
// temp directory.
import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
    deckFingerprintOf,
    fingerprintDecks,
    parsePlaybookDeckFingerprintArgs,
} from "./lib/playbook-deck-fingerprint";
import {
    retiredDecks,
    syntheticPopulation,
} from "./lib/playbook-synthetic-population";

function main(): void {
    const root = process.cwd();
    const args = parsePlaybookDeckFingerprintArgs(process.argv.slice(2));
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const out = resolve(
        args.out ?? join(tmpdir(), `playbook-deck-fingerprints-${stamp}.jsonl`)
    );
    const { decks, left } = syntheticPopulation(root);
    const retired = retiredDecks();
    if (retired.left.length > 0) {
        throw new Error(
            `a retired list no longer resolves: ${retired.left.join("; ")}`
        );
    }
    const chosen = fingerprintDecks(decks, left, args.decks, retired.decks);
    const rows = chosen.map((deck) => deckFingerprintOf(deck));
    writeFileSync(out, rows.map((r) => `${JSON.stringify(r)}\n`).join(""));
    const columns = new Set(rows.flatMap((r) => Object.keys(r.columns)));
    console.log(
        [
            `playbook:deck-fingerprint — ${rows.length} decks (${chosen.filter((d) => retired.decks.includes(d)).length} retired), ${columns.size} columns`,
            ...(args.decks === undefined && left.length > 0
                ? [`  left out of the population: ${left.length}`]
                : []),
            `  → ${out}`,
        ].join("\n")
    );
}

try {
    main();
} catch (error: unknown) {
    console.error(
        `playbook:deck-fingerprint: ${error instanceof Error ? error.message : String(error)}`
    );
    process.exit(1);
}
