// The Bot trace across a page refresh (issue #15034).
//
// The ring lives in memory, so a refresh lost the decision a tester was about
// to report. It is mirrored in localStorage under the id of the game it
// belongs to: a refresh of that game brings it back, another game removes it,
// and so does the end of the game.
//
// A store written by another build is dropped rather than read: a trace's
// shape moves with the search, and the panel draws it unchecked.

import { collectBuildIdentity } from "~/lib/diagnostics/build-identity";
import {
    clearAiTraces,
    getAiTraceSource,
    getAiTraces,
    restoreAiTraces,
    subscribeAiTrace,
    type AiTraceEntry,
} from "./trace-store";

export const TRACE_STORAGE_KEY = "tolaria:botTrace:v1";

type StoredTraces = { gameId: string; build: string; entries: AiTraceEntry[] };

const build = () => collectBuildIdentity().commit;

let stopSaving: (() => void) | null = null;

/** Bring back `gameId`'s decisions, then mirror every change of the ring.
 *  The returned function leaves the game: the ring empties, the stored copy
 *  stays for a refresh. */
export function keepAiTraces(gameId: string): () => void {
    stopSaving?.();
    const stored = readStored();
    if (stored?.gameId === gameId) restoreAiTraces(stored.entries);
    else removeStored();
    const stop = subscribeAiTrace(() => save(gameId));
    stopSaving = stop;
    return () => {
        stop();
        if (stopSaving === stop) stopSaving = null;
        clearAiTraces();
    };
}

/** The game is over: nothing of it stays stored. The ring keeps showing it
 *  until the board is left. */
export function forgetStoredAiTraces(): void {
    stopSaving?.();
    stopSaving = null;
    removeStored();
}

function save(gameId: string): void {
    let entries: AiTraceEntry[] = getAiTraces().map((record) => ({
        record,
        source: getAiTraceSource(record.id),
    }));
    // Over the browser's quota: the oldest decisions go first.
    while (entries.length > 0) {
        try {
            const value: StoredTraces = { gameId, build: build(), entries };
            localStorage.setItem(TRACE_STORAGE_KEY, JSON.stringify(value));
            return;
        } catch {
            entries = entries.slice(1);
        }
    }
    removeStored();
}

function removeStored(): void {
    try {
        localStorage.removeItem(TRACE_STORAGE_KEY);
    } catch {
        // Storage refused: nothing is stored either.
    }
}

function readStored(): StoredTraces | null {
    try {
        const value = JSON.parse(
            localStorage.getItem(TRACE_STORAGE_KEY) ?? "null"
        ) as Partial<StoredTraces> | null;
        if (
            typeof value?.gameId !== "string" ||
            value.build !== build() ||
            !Array.isArray(value.entries) ||
            !value.entries.every(isEntry)
        ) {
            return null;
        }
        return value as StoredTraces;
    } catch {
        return null;
    }
}

function isEntry(entry: Partial<AiTraceEntry> | null): boolean {
    const record = entry?.record;
    return (
        typeof record?.id === "number" &&
        typeof record.trace?.chosen === "string" &&
        Array.isArray(record.trace.candidates)
    );
}
