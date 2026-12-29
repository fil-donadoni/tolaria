// PROTOTYPE — a new deck not saved yet, kept in localStorage at every edit.
import type { FormatId } from "@convex/formats";
import type { DeckCard } from "~/types/game";

const DRAFT = "tolaria:proto:newDeckDraft";
/** Lives as long as the tab. Leaving by a link clears it and a refresh cannot,
 *  so finding it on arrival means the page was refreshed. */
const OPEN = "tolaria:proto:newDeckOpen";

export interface NewDeckDraft {
    name: string;
    format: FormatId;
    art: string | null;
    main: DeckCard[];
    side: DeckCard[];
}

/** Storage may be full, blocked or hold something else: never a crash. */
function attempt<T>(run: () => T): T | null {
    try {
        return run();
    } catch {
        return null;
    }
}

export function readDraft(): NewDeckDraft | null {
    const draft = attempt(
        () => JSON.parse(localStorage.getItem(DRAFT) ?? "null") as NewDeckDraft
    );
    return draft && Array.isArray(draft.main) && Array.isArray(draft.side)
        ? draft
        : null;
}
export const writeDraft = (draft: NewDeckDraft) =>
    attempt(() => localStorage.setItem(DRAFT, JSON.stringify(draft)));
export const clearDraft = () => attempt(() => localStorage.removeItem(DRAFT));

export const wasRefreshed = () =>
    attempt(() => sessionStorage.getItem(OPEN)) !== null;
export const markOpen = () => attempt(() => sessionStorage.setItem(OPEN, "1"));
export const markLeft = () => attempt(() => sessionStorage.removeItem(OPEN));
