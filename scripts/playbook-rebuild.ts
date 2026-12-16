#!/usr/bin/env bun
// `bun run playbook:rebuild -- --store <entries.jsonl> [--out <file>]` — the
// store's entries with their vectors recomputed under the columns of this
// build (ADR 0192, Consequences: a Capability row admitted changes every
// stored vector). `scripts/lib/playbook-rebuild.ts` says what is kept; how to
// run it: `docs/guides/playbook-export.md` § Rebuilding the stored vectors.
//
// The entries are the Playbook — never written inside the checkout; `--out`
// defaults to the system temp directory.
import { readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { playbookJsonLines } from "../convex/gre/ai/playbook/contract";
import { playbookEntriesOfFiles } from "../convex/gre/ai/playbook/entriesFile";
import { playbookCatalogueVersion } from "./lib/playbook-catalogue-version";
import { isInsideCheckout } from "./lib/playbook-export";
import {
    parsePlaybookRebuildArgs,
    playbookRebuildReport,
    rebuildPlaybookEntries,
} from "./lib/playbook-rebuild";

function main(): void {
    const root = process.cwd();
    const args = parsePlaybookRebuildArgs(process.argv.slice(2));
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const out = resolve(
        args.out ?? join(tmpdir(), `playbook-entries-rebuilt-${stamp}.jsonl`)
    );
    if (isInsideCheckout(root, out)) {
        throw new Error(
            `--out ${out} is inside the checkout: the entries are the Playbook, kept out of the repository`
        );
    }
    const store = resolve(args.store);
    if (resolve(store) === out) {
        throw new Error(
            `--out is the --store file: write the rebuild beside it`
        );
    }
    const stored = playbookEntriesOfFiles([
        { name: store, text: readFileSync(store, "utf8") },
    ]);
    const version = playbookCatalogueVersion(root);
    const rebuilt = rebuildPlaybookEntries(stored, version);
    writeFileSync(out, playbookJsonLines(rebuilt.entries));
    console.log(playbookRebuildReport(rebuilt, stored.length, version, out));
}

try {
    main();
} catch (error: unknown) {
    console.error(
        `playbook:rebuild: ${error instanceof Error ? error.message : String(error)}`
    );
    process.exit(1);
}
