// The Constructed deck editor mounted whole (issue #15196). Real: the editor,
// the deck page's tiles, the matcher, the formats, the filters' URL codec.
// Mocked: the router (a real store, so filters round-trip) and the modules that
// fetch; `convex/react` by each test file (`convexReactStub.ts`).
import { fireEvent, render, screen } from "@testing-library/react";
import { useState, useSyncExternalStore } from "react";
import { vi } from "vitest";
import {
    getExpandedCardByName,
    type CardPrinting,
} from "@convex/cards/catalogue";
import { toSearchIndexRow } from "@convex/cards/searchIndex";
import type { DeckEditorProps } from "../editorProps";
import type { DeckCard } from "~/types/game";

const h = vi.hoisted(() => ({
    search: {} as Record<string, unknown>,
    listeners: new Set<() => void>(),
    index: [] as unknown[],
    earliest: async () => new Map<string, string>(),
}));
vi.mock("@tanstack/react-router", () => ({
    useSearch: () =>
        useSyncExternalStore(
            (cb: () => void) => {
                h.listeners.add(cb);
                return () => h.listeners.delete(cb);
            },
            () => h.search
        ),
    useNavigate:
        () => (to: { search: (prev: unknown) => Record<string, unknown> }) => {
            const next = to.search(h.search);
            // The real router shares an unchanged search object.
            if (JSON.stringify(next) === JSON.stringify(h.search)) return;
            h.search = next;
            for (const cb of [...h.listeners]) cb();
        },
}));
vi.mock("~/lib/searchIndex", () => ({
    useSearchIndex: () => ({ rows: h.index, error: null }),
}));
vi.mock("~/lib/useEarliestPrintFetcher", () => ({
    useEarliestPrintFetcher: () => h.earliest,
}));
vi.mock("~/lib/useCardPrintings", async () => ({
    useCardPrintings: (
        await import("~/components/deckbuilder/__tests__/basicLandPrintRows")
    ).useCardPrintingsStub,
}));
vi.mock("~/lib/useScryfallSetNames", async () => ({
    useScryfallSetNames: (
        await import("~/components/deckbuilder/__tests__/basicLandPrintRows")
    ).useScryfallSetNamesStub,
}));
vi.mock("~/lib/useBasicLandPreferenceRows", async () => ({
    useBasicLandPreferenceRows: (
        await import("~/components/deckbuilder/__tests__/basicLandPrintRows")
    ).useBasicLandPreferenceRowsStub,
}));

import DeckEditor from "../deck-editor";

/** What the test drives and reads beside the screen. */
export const router = h;

const NAMES = [
    "Lightning Bolt",
    "Lightning Helix",
    "Counterspell",
    "Serra Angel",
    "Savannah Lions",
    "Wrath of God",
    "Sol Ring",
    "Black Lotus",
    "Swords to Plowshares",
    "Mountain",
    "Island",
    "Plains",
    "Forest",
    "Swamp",
];

export const card = (
    cardName: string,
    extra?: Partial<DeckCard>
): DeckCard => ({
    cardId: getExpandedCardByName(cardName).id,
    cardName,
    ...extra,
});
export const copies = (
    cardName: string,
    n: number,
    extra?: Partial<DeckCard>
) => Array.from({ length: n }, () => card(cardName, extra));

type Extra = Partial<Omit<DeckEditorProps, "sinks" | "initialDeck">> & {
    width?: number;
    preferred?: Record<string, CardPrinting>;
};

export function resetEditor() {
    localStorage.clear();
    sessionStorage.clear();
    h.search = {};
    h.listeners.clear();
    h.earliest = async () => new Map();
    h.index = NAMES.map((name) =>
        toSearchIndexRow(getExpandedCardByName(name))
    );
}

export function mountEditor(
    deck: Record<string, unknown> | null,
    { width = 1440, preferred = {}, ...props }: Extra = {}
) {
    window.innerWidth = width;
    const sinks = {
        user: {
            create: vi.fn().mockResolvedValue("deck-1"),
            update: vi.fn().mockResolvedValue(undefined),
        },
        preset: {
            create: vi.fn().mockResolvedValue("slug"),
            update: vi.fn().mockResolvedValue(undefined),
        },
    };
    const onClose = vi.fn();
    const prefer = vi.fn();
    function Host() {
        // `usePreferredPrints` shows a pick at once: so does this.
        const [own, setOwn] = useState(preferred);
        return (
            <DeckEditor
                kind="user"
                mode={deck ? "edit" : "create"}
                initialDeck={
                    deck &&
                    ({
                        id: "deck-1",
                        name: "Test Deck",
                        format: "freeform",
                        colors: [],
                        cards: [],
                        sideboard: [],
                        ...deck,
                    } as never)
                }
                initialIdentity={deck ? "deck-1" : null}
                initialDeckList={[]}
                sinks={sinks as never}
                userId="user-1"
                onClose={onClose}
                {...props}
                prints={{
                    loaded: true,
                    preferredFor: (name) => own[name],
                    prefer: (name, printing) => {
                        prefer(name, printing);
                        setOwn((o) => ({ ...o, [name]: printing }));
                    },
                }}
            />
        );
    }
    const view = render(<Host />);
    return { ...view, sinks, onClose, prefer };
}

/** Copies per zone, as the header says them. */
export function counts() {
    const [main, side] = [
        ...screen
            .getByRole("banner", { hidden: true })
            .querySelectorAll("[data-zone-count]"),
    ].map((el) => Number(el.textContent));
    return { main, side };
}
export const quickAdd = () =>
    screen.getByRole("combobox", { name: "Quick add" });
/** A card of the deck in the Piles or the List. */
export const tile = (name: string) =>
    screen.getAllByRole("button", {
        name: new RegExp(`^\\d+ ${name}`),
        hidden: true, // Behind an open sheet, too.
    })[0];
/** Piles, List or Text. */
export const showAs = (view: string) =>
    fireEvent.click(screen.getByRole("radio", { name: view }));
export const button = (name: string | RegExp) =>
    screen.getByRole("button", { name });
export function press(
    el: HTMLElement,
    pointerType: "mouse" | "touch" = "mouse"
) {
    fireEvent.pointerDown(el, { pointerType });
    fireEvent.click(el, { detail: 1 });
}
/** Types in a field and presses Enter with the given keys held. */
export function enter(
    field: HTMLElement,
    value: string,
    held: { shiftKey?: boolean; ctrlKey?: boolean } = {}
) {
    fireEvent.change(field, { target: { value } });
    fireEvent.keyDown(field, { key: "Enter", ...held });
}
export const openSearch = () => {
    press(button("Card search"));
    return screen.findByRole("dialog", { name: "Card search" });
};
/** A card in the search's results. */
export const result = (name: string) =>
    screen.findByRole(
        "button",
        { name: new RegExp(`^${name}, \\d+ in the maindeck`) },
        { timeout: 3000 }
    );
