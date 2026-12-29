// The unsaved new deck in `localStorage` (issue #15196).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    clearNewDeckDraft,
    creationWasRefreshed,
    markCreationLeft,
    markCreationOpen,
    readNewDeckDraft,
    writeNewDeckDraft,
    type NewDeckDraft,
} from "../newDeckDraft";

const ME = { userId: "u1", kind: "user" } as const;
const DRAFT: NewDeckDraft = {
    name: "Burn",
    format: "premodern",
    cards: [{ cardId: "bolt", cardName: "Lightning Bolt" }],
    sideboard: [],
    featuredCardId: "bolt",
    layout: { maindeck: { pins: { bolt: { mv: "mv:3" } } } },
};

beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
});
afterEach(() => vi.restoreAllMocks());

describe("the new deck draft", () => {
    it("comes back whole, and is gone once cleared", () => {
        writeNewDeckDraft(ME, DRAFT);
        expect(readNewDeckDraft(ME)).toEqual(DRAFT);
        clearNewDeckDraft(ME);
        expect(readNewDeckDraft(ME)).toBeNull();
    });

    it("is one per user and per kind", () => {
        writeNewDeckDraft(ME, DRAFT);
        expect(readNewDeckDraft({ ...ME, userId: "u2" })).toBeNull();
        expect(readNewDeckDraft({ ...ME, kind: "preset" })).toBeNull();
    });

    it.each([
        ["not JSON", "{"],
        ["another shape", '{"name":"x"}'],
        [
            "a card without a name",
            '{"name":"x","format":"freeform","cards":[{"cardId":"a"}],"sideboard":[]}',
        ],
        [
            "a Format no deck is created in",
            '{"name":"x","format":"limited","cards":[],"sideboard":[]}',
        ],
    ])("reads %s as no draft", (_what, raw) => {
        writeNewDeckDraft(ME, DRAFT);
        const key = localStorage.key(0)!;
        localStorage.setItem(key, raw);
        expect(readNewDeckDraft(ME)).toBeNull();
    });

    it("keeps the cards of a draft whose Column Layout is broken", () => {
        writeNewDeckDraft(ME, {
            ...DRAFT,
            layout: { maindeck: { manualColumns: 7 } } as never,
        });
        const read = readNewDeckDraft(ME);
        expect(read?.cards).toEqual(DRAFT.cards);
        expect(read?.layout).toBeUndefined();
    });

    it("never throws when the storage is blocked", () => {
        const blocked = () => {
            throw new Error("blocked");
        };
        vi.stubGlobal("localStorage", { getItem: blocked, setItem: blocked });
        expect(() => writeNewDeckDraft(ME, DRAFT)).not.toThrow();
        expect(readNewDeckDraft(ME)).toBeNull();
        vi.unstubAllGlobals();
    });
});

describe("telling a refresh from a visit", () => {
    const loadedAt = (path: string) =>
        vi
            .spyOn(performance, "getEntriesByType")
            .mockReturnValue([
                { name: new URL(path, location.href).href },
            ] as never);

    it("is a refresh only while the page was left without leaving it", () => {
        loadedAt(location.pathname);
        expect(creationWasRefreshed(ME)).toBe(false);
        markCreationOpen(ME);
        expect(creationWasRefreshed(ME)).toBe(true);
        markCreationLeft(ME);
        expect(creationWasRefreshed(ME)).toBe(false);
    });

    it("is a visit when the document was loaded on another page", () => {
        markCreationOpen(ME);
        loadedAt("/somewhere/else");
        expect(creationWasRefreshed(ME)).toBe(false);
    });
});
