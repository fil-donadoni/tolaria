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

// ── The position an entry judges, and the Unsettled set ─────────────────────

/** The position an entry judges: its game and decision index
 *  (`<gameId>#<seq>`), or — when no game names it — its own Verdict id, a
 *  position no other source shares. Two entries of one position are two
 *  judgements of one decision, whatever their sources. */
export function playbookPositionIdOf(
    entry: Pick<PlaybookEntry, "game" | "verdictId">
): string {
    const game = entry.game;
    if (game && game.gameId.length > 0 && game.seq !== undefined) {
        return `${game.gameId}#${game.seq}`;
    }
    return entry.verdictId;
}

/** The Unsettled set's line layout. A reader refuses any other. */
export const UNSETTLED_VERDICTS_SCHEMA = 1;

/** An Unsettled Verdict (`GLOSSARY.md`): a re-judged position whose three
 *  answers did not agree, out of the store until the owner has looked. One
 *  JSON line of the Unsettled set, kept beside the store in the private
 *  repository; every synthetic entry of `positionId` is left out of the
 *  entries file the service loads. */
export type UnsettledVerdict = {
    schema: typeof UNSETTLED_VERDICTS_SCHEMA;
    positionId: string;
    /** The entry the re-judge asked about, and its source. */
    entryId: string;
    sourceId: string;
    decisionClass: string;
    deck: string | null;
    /** The store's answer before the re-judge: the entry's right moves. */
    rightIndexes: number[];
    /** The re-judge's answers, one per pass, in pass order. */
    answers: { verdictIndexes: number[]; move: string | null }[];
    /** Set when the three answers agreed on a move that does not lower. */
    refused?: string;
};

/** The Unsettled Verdicts of a set file's text. Refuses a line of another
 *  layout, naming `name` and the line. */
export function unsettledVerdictsOfText(
    text: string,
    name: string
): UnsettledVerdict[] {
    const out: UnsettledVerdict[] = [];
    const lines = text.split("\n");
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i].trim();
        if (line === "") continue;
        const where = `${name}:${i + 1}`;
        let value: Partial<UnsettledVerdict> | null;
        try {
            value = JSON.parse(line) as Partial<UnsettledVerdict> | null;
        } catch {
            throw new Error(`${where}: not JSON`);
        }
        if (
            !value ||
            value.schema !== UNSETTLED_VERDICTS_SCHEMA ||
            typeof value.positionId !== "string" ||
            value.positionId === ""
        ) {
            throw new Error(
                `${where}: not an Unsettled Verdict of schema ${UNSETTLED_VERDICTS_SCHEMA}`
            );
        }
        out.push(value as UnsettledVerdict);
    }
    return out;
}

/** `entries` without any synthetic entry standing on an Unsettled Verdict's
 *  position: those leave the store until the owner has looked. Entries of
 *  another source kind are kept. */
export function withoutUnsettled<E extends PlaybookEntry>(
    entries: readonly E[],
    unsettled: readonly Pick<UnsettledVerdict, "positionId">[]
): { kept: E[]; left: E[] } {
    const positions = new Set(unsettled.map((u) => u.positionId));
    const kept: E[] = [];
    const left: E[] = [];
    for (let i = 0; i < entries.length; i++) {
        const e = entries[i];
        const out =
            e.source.kind === "synthetic" &&
            positions.has(playbookPositionIdOf(e));
        (out ? left : kept).push(e);
    }
    return { kept, left };
}
