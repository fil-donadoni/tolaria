// A new deck nobody saved yet (issue #15196): kept in `localStorage` at every
// edit, one per user and per kind, until its first save succeeds. Storage may
// be full, blocked or hold something else: that means no draft, never a crash.
import {
    fromStoredDeckColumnLayout,
    type StoredDeckColumnLayout,
} from "@convex/deckLayout";
import { DECK_CREATION_FORMATS, type FormatId } from "@convex/formats";
import type { DeckBuilderKind } from "~/lib/deckBuilderDispatch";
import type { DeckCard } from "~/types/game";

export interface NewDeckDraft {
    name: string;
    format: FormatId;
    cards: DeckCard[];
    sideboard: DeckCard[];
    featuredCardId?: string;
    layout?: StoredDeckColumnLayout;
}

export interface DraftOwner {
    userId: string;
    kind: DeckBuilderKind;
}

const draftKey = ({ userId, kind }: DraftOwner) =>
    `tolaria:newDeckDraft:${kind}:${userId}`;
/** Lives as long as the tab. Leaving by a link clears it and a refresh cannot,
 *  so finding it on arrival means the page was refreshed. */
const openKey = ({ kind }: DraftOwner) => `tolaria:newDeckOpen:${kind}`;

function attempt<T>(run: () => T): T | null {
    try {
        return run();
    } catch {
        return null;
    }
}

const isCards = (value: unknown): value is DeckCard[] =>
    Array.isArray(value) &&
    value.every(
        (c: Partial<DeckCard> | null) =>
            typeof c?.cardId === "string" && typeof c.cardName === "string"
    );

const VIEW = { grouping: "mv", ordering: "name" } as const;

export function readNewDeckDraft(owner: DraftOwner): NewDeckDraft | null {
    const draft = attempt(
        () =>
            JSON.parse(
                localStorage.getItem(draftKey(owner)) ?? "null"
            ) as Partial<NewDeckDraft> | null
    );
    if (
        typeof draft?.name !== "string" ||
        !DECK_CREATION_FORMATS.includes(draft.format as FormatId) ||
        !isCards(draft.cards) ||
        !isCards(draft.sideboard)
    )
        return null;
    const layout = attempt(() => {
        fromStoredDeckColumnLayout(draft.layout, {
            maindeck: VIEW,
            sideboard: VIEW,
        });
        return draft.layout;
    });
    return { ...draft, layout: layout ?? undefined } as NewDeckDraft;
}

export function writeNewDeckDraft(owner: DraftOwner, draft: NewDeckDraft) {
    attempt(() => localStorage.setItem(draftKey(owner), JSON.stringify(draft)));
}

export function clearNewDeckDraft(owner: DraftOwner) {
    attempt(() => localStorage.removeItem(draftKey(owner)));
}

/** Whether this page view is a refresh of the creation page. A document that
 *  was loaded somewhere else got here by navigation. */
export function creationWasRefreshed(owner: DraftOwner): boolean {
    if (attempt(() => sessionStorage.getItem(openKey(owner))) === null)
        return false;
    const [load] =
        attempt(() => performance.getEntriesByType("navigation")) ?? [];
    return (
        !load?.name ||
        attempt(() => new URL(load.name).pathname) === location.pathname
    );
}

export function markCreationOpen(owner: DraftOwner) {
    attempt(() => sessionStorage.setItem(openKey(owner), "1"));
}

export function markCreationLeft(owner: DraftOwner) {
    attempt(() => sessionStorage.removeItem(openKey(owner)));
}
