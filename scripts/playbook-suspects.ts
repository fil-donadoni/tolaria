#!/usr/bin/env bun
// `bun run playbook:suspects -- --store <entries.jsonl>[,…] --out
// <suspects.jsonl> [--k N]` — the Suspect Verdicts of a Playbook store
// (issue #13797): every Synthetic Verdict asked back with its own game left
// out, a contrary proposal ranked by its confidence, and two synthetic judges
// at one position with no right move in common. No model is asked. What is
// counted: `scripts/lib/playbook-suspects.ts`. How to read it:
// `docs/guides/playbook-synthetic.md` § Suspect Verdicts.
//
// The suspects file names entries and positions: `--out` is refused inside
// the checkout. The printed report is counts only, so it may be quoted.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { playbookEntriesOfFiles } from "../convex/gre/ai/playbook/entriesFile";
import { isInsideCheckout } from "./lib/playbook-export";
import {
    formatPlaybookSuspects,
    parsePlaybookSuspectsArgs,
    playbookSuspectsOf,
    playbookSuspectsText,
    type SuspectStoreEntry,
} from "./lib/playbook-suspects";

function main(): void {
    const root = process.cwd();
    const args = parsePlaybookSuspectsArgs(process.argv.slice(2));
    const store = args.store.map((f) => resolve(f));
    for (const f of store) {
        if (!existsSync(f)) throw new Error(`no file at ${f}`);
    }
    const out = resolve(args.out);
    if (isInsideCheckout(root, out)) {
        throw new Error(
            `${out} is inside the checkout: the suspects file names Playbook entries, never published with the code (ADR 0187)`
        );
    }
    const entries = playbookEntriesOfFiles(
        store.map((name) => ({ name, text: readFileSync(name, "utf8") }))
    ) as SuspectStoreEntry[];
    const census = playbookSuspectsOf(entries, args.k);
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, playbookSuspectsText(census));
    console.log(formatPlaybookSuspects(census));
    console.log(`\nsuspects file: ${census.suspects.length} lines`);
}

if (import.meta.main) {
    try {
        main();
    } catch (error: unknown) {
        console.error(
            `playbook:suspects: ${error instanceof Error ? error.message : String(error)}`
        );
        process.exit(1);
    }
}
