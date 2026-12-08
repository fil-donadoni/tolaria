// A Playbook entries file read back (ADR 0187): the JSON Lines `playbook:export`
// and `playbook:synthetic lower` write, one `PlaybookEntry` per line — the
// same file `playbook-service load` stores. A measurement that hands the
// search an in-memory Playbook (`./inMemory`) reads it here, so the reading
// and the service answer from one set of entries.
//
// Refuses rather than skips: a line that is not an entry of this schema, or
// an id read twice across the files, throws naming the file and the line. A
// store silently missing entries would read as a weaker Playbook.

import {
    PLAYBOOK_ENTRY_SCHEMA,
    type PlaybookEntry,
    type PlaybookVectors,
} from "./types";
import { PLAYBOOK_ENTRY_ID_PREFIX } from "./entry";

/** One file's text and the name its refusals cite. */
export type PlaybookEntriesFile = { name: string; text: string };

/** Every entry of `files`, in file then line order. */
export function playbookEntriesOfFiles(
    files: readonly PlaybookEntriesFile[]
): PlaybookEntry[] {
    const entries: PlaybookEntry[] = [];
    const seen = new Set<string>();
    for (let f = 0; f < files.length; f++) {
        const { name, text } = files[f];
        const lines = text.split("\n");
        for (let i = 0; i < lines.length; i++) {
            const line = lines[i].trim();
            if (line === "") continue;
            const where = `${name}:${i + 1}`;
            const entry = entryOfLine(line, where);
            if (seen.has(entry.id)) {
                throw new Error(`${where}: entry ${entry.id} is read twice`);
            }
            seen.add(entry.id);
            entries.push(entry);
        }
    }
    return entries;
}

function entryOfLine(line: string, where: string): PlaybookEntry {
    let value: unknown;
    try {
        value = JSON.parse(line);
    } catch {
        throw new Error(`${where}: not JSON`);
    }
    const e = value as Partial<PlaybookEntry> | null;
    if (!e || typeof e !== "object") throw new Error(`${where}: not an entry`);
    if (e.schema !== PLAYBOOK_ENTRY_SCHEMA) {
        throw new Error(
            `${where}: schema ${String(e.schema)}, expected ${PLAYBOOK_ENTRY_SCHEMA}`
        );
    }
    if (
        typeof e.id !== "string" ||
        !e.id.startsWith(PLAYBOOK_ENTRY_ID_PREFIX)
    ) {
        throw new Error(`${where}: no entry id`);
    }
    if (!Array.isArray(e.rightIndexes) || e.rightIndexes.length === 0) {
        throw new Error(`${where}: ${e.id} names no right candidate`);
    }
    if (!isVectors(e.vectors)) {
        throw new Error(`${where}: ${e.id} carries no vectors`);
    }
    if (e.vectors.candidates.length !== (e.candidates?.length ?? -1)) {
        throw new Error(
            `${where}: ${e.id} has ${e.vectors.candidates.length} candidate vectors for ${e.candidates?.length ?? 0} candidates`
        );
    }
    return e as PlaybookEntry;
}

function isVectors(v: unknown): v is PlaybookVectors {
    const x = v as Partial<PlaybookVectors> | null;
    return (
        !!x &&
        Array.isArray(x.position) &&
        Array.isArray(x.candidates) &&
        x.candidates.every(Array.isArray)
    );
}
