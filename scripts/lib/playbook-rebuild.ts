// `bun run playbook:rebuild` (ADR 0192, Consequences): the store's entries
// with their vectors recomputed under the columns of this build. An entry's
// vectors are DERIVED from its position and candidates (`types.ts`), so a
// change to the columns — a Capability row admitted, a family added — is a
// recomputation through `rebuildEntryVectors`, never a migration of numbers.
//
// Everything but the vectors and the catalogue they were computed under is
// kept, the order of the file included; the id is over the judgement, never
// the vectors, so the same entry keeps its id. A position that no longer
// rebuilds (a card renamed, a spec field gone) is named with its reason and
// left out, never written with stale numbers.
//
// The separability gate and the curve read distances between vectors, so
// they are recomputed after a rebuild by passing the rebuilt file to
// `playbook:export --store` (`docs/guides/playbook-export.md`).

import { rebuildEntryVectors } from "../../convex/gre/ai/playbook/entry";
import type {
    PlaybookEntry,
    PlaybookVectors,
} from "../../convex/gre/ai/playbook/types";

export const PLAYBOOK_REBUILD_USAGE =
    "usage: bun run playbook:rebuild -- --store <entries.jsonl> [--out <file>]";

export type PlaybookRebuildArgs = { store: string; out?: string };

export function parsePlaybookRebuildArgs(
    argv: readonly string[]
): PlaybookRebuildArgs {
    let store: string | undefined;
    let out: string | undefined;
    for (let i = 0; i < argv.length; i++) {
        const flag = argv[i];
        if (flag !== "--store" && flag !== "--out") {
            throw new Error(`unknown flag ${flag}\n${PLAYBOOK_REBUILD_USAGE}`);
        }
        const v = argv[i + 1];
        if (v === undefined || v.startsWith("--")) {
            throw new Error(`${flag} needs a value\n${PLAYBOOK_REBUILD_USAGE}`);
        }
        if (flag === "--store") store = v;
        else out = v;
        i++;
    }
    if (store === undefined) {
        throw new Error(`--store is required\n${PLAYBOOK_REBUILD_USAGE}`);
    }
    return out === undefined ? { store } : { store, out };
}

/** An entry whose position no longer rebuilds, and why. */
export type PlaybookRebuildRefusal = {
    id: string;
    verdictId: string;
    reason: string;
};

export type RebuiltPlaybookStore = {
    /** Every entry that rebuilt, in the order read. */
    entries: PlaybookEntry[];
    /** How many of them carry vectors other than the stored ones. */
    changed: number;
    refused: PlaybookRebuildRefusal[];
};

function sameVectors(a: PlaybookVectors, b: PlaybookVectors): boolean {
    return JSON.stringify(a) === JSON.stringify(b);
}

export function rebuildPlaybookEntries(
    stored: readonly PlaybookEntry[],
    catalogueVersion: string
): RebuiltPlaybookStore {
    const entries: PlaybookEntry[] = [];
    const refused: PlaybookRebuildRefusal[] = [];
    let changed = 0;
    for (const entry of stored) {
        let vectors: PlaybookVectors;
        try {
            vectors = rebuildEntryVectors(entry);
        } catch (error: unknown) {
            refused.push({
                id: entry.id,
                verdictId: entry.verdictId,
                reason: error instanceof Error ? error.message : String(error),
            });
            continue;
        }
        if (!sameVectors(vectors, entry.vectors)) changed++;
        entries.push({ ...entry, catalogueVersion, vectors });
    }
    return { entries, changed, refused };
}

export function playbookRebuildReport(
    rebuilt: RebuiltPlaybookStore,
    read: number,
    catalogueVersion: string,
    out: string
): string {
    return [
        `playbook:rebuild — catalogue ${catalogueVersion}`,
        `  read ${read}, rebuilt ${rebuilt.entries.length} (${rebuilt.changed} with new vectors), refused ${rebuilt.refused.length}`,
        ...rebuilt.refused.map(
            (r) => `    ${r.id} (${r.verdictId}): ${r.reason}`
        ),
        `  → ${out}`,
    ].join("\n");
}
