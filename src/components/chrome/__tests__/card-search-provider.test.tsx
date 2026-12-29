// The global card search (issue #12184): hotkey, shared open state, the
// game-route and deck-builder carve-outs, submit, and the preview's identity
// with the deck builder's own matcher.
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import {
    render,
    cleanup,
    fireEvent,
    screen,
    waitFor,
} from "@testing-library/react";
import { renderHook } from "@testing-library/react";
import {
    fromSearchIndexWire,
    type SearchIndexWireRow,
} from "@convex/cards/searchIndex";

const h = vi.hoisted(() => ({
    pathname: "/",
    navigate: vi.fn(),
    indexReads: 0,
}));

vi.mock("@tanstack/react-router", () => ({
    useRouterState: () => h.pathname,
    useNavigate: () => h.navigate,
    Link: ({
        to,
        children,
        className,
    }: React.PropsWithChildren<{ to?: string; className?: string }>) => (
        <a href={to} className={className}>
            {children}
        </a>
    ),
}));
vi.mock("convex/react", () => ({ useQuery: () => undefined }));

const WIRE: SearchIndexWireRow[] = [
    [
        "a",
        "Ifh-Bíff Efreet",
        ["Creature"],
        ["Djinn"],
        [],
        ["G"],
        3,
        "Flash",
        "lea",
    ],
    [
        "b",
        "Lightning Bolt",
        ["Instant"],
        [],
        [],
        ["R"],
        1,
        "deals 3 damage",
        "lea",
    ],
    [
        "c",
        "Lightning Helix",
        ["Instant"],
        [],
        [],
        ["R", "W"],
        2,
        "deals 3 damage",
        "lea",
    ],
    [
        "d",
        "Urza's Tower",
        ["Land"],
        ["Urza's", "Tower"],
        [],
        [],
        0,
        "taps for mana",
        "lea",
    ],
];
const ROWS = fromSearchIndexWire(WIRE);

vi.mock("~/lib/searchIndex", () => ({
    useSearchIndex: () => {
        h.indexReads += 1;
        return { rows: ROWS, error: null };
    },
}));

import CardSearchProvider from "../card-search-provider";
import AppHeaderSearchButton from "../app-header-search-button";
import AppBottomNav from "../app-bottom-nav";
import { BOTTOM_NAV_ITEM_CLASS } from "../bottom-nav-item-class";
import SearchField from "~/components/lobby/deck-builder/editor/search-field";
import {
    DEFAULT_FILTERS,
    useCardSearch,
} from "~/components/lobby/deck-builder/useCardSearch";
import { decodeFilters } from "~/components/lobby/deck-builder/filterSearch";

vi.mock("~/hooks/useCurrentUser", () => ({ useCurrentUser: () => null }));
vi.mock("@convex-dev/auth/react", () => ({
    useAuthActions: () => ({ signOut: vi.fn() }),
}));
vi.mock("@convex/_generated/api", () => {
    const apiProxy: unknown = new Proxy({}, { get: () => apiProxy });
    return { api: apiProxy };
});
vi.mock("@/lib/adminGating", () => ({ canViewAdminSection: () => false }));

const press = (init: KeyboardEventInit = {}) =>
    fireEvent.keyDown(window, { key: "k", ctrlKey: true, ...init });
const overlayInput = () =>
    document.querySelector<HTMLInputElement>('[data-slot="command-input"]');
// The overlay is fetched on first open: wait for its input.
const openOverlay = async () => {
    press();
    await waitFor(() => expect(overlayInput()).not.toBeNull());
};
const rowNames = () =>
    [...document.querySelectorAll('[data-slot="command-item"]')].map(
        (el) => el.textContent
    );

beforeEach(() => {
    h.pathname = "/";
    h.indexReads = 0;
    h.navigate.mockReset();
});
afterEach(() => {
    cleanup();
    document.body.innerHTML = "";
});

describe("Mod + K opens the overlay", () => {
    it("opens it with the input focused, and prevents the browser default", async () => {
        render(<CardSearchProvider>x</CardSearchProvider>);
        expect(overlayInput()).toBeNull();
        const event = new KeyboardEvent("keydown", {
            key: "k",
            ctrlKey: true,
            cancelable: true,
            bubbles: true,
        });
        window.dispatchEvent(event);
        expect(event.defaultPrevented).toBe(true);
        await waitFor(() =>
            expect(document.activeElement).toBe(overlayInput())
        );
    });

    it("pressing it again closes it", async () => {
        render(<CardSearchProvider>x</CardSearchProvider>);
        await openOverlay();
        press();
        await waitFor(() => expect(overlayInput()).toBeNull());
    });

    it("closes from inside the input too: cmdk's Ctrl+K vim key must not eat it", async () => {
        render(<CardSearchProvider>x</CardSearchProvider>);
        await openOverlay();
        fireEvent.keyDown(overlayInput()!, { key: "k", ctrlKey: true });
        await waitFor(() => expect(overlayInput()).toBeNull());
    });

    it("does nothing while another dialog is open", () => {
        render(<CardSearchProvider>x</CardSearchProvider>);
        const other = document.createElement("div");
        other.setAttribute("role", "dialog");
        document.body.append(other);
        press();
        expect(overlayInput()).toBeNull();
    });

    it("does nothing on the game route (gameplay and Sideboarding)", () => {
        h.pathname = "/game";
        render(<CardSearchProvider>x</CardSearchProvider>);
        const event = new KeyboardEvent("keydown", {
            key: "k",
            ctrlKey: true,
            cancelable: true,
        });
        window.dispatchEvent(event);
        expect(event.defaultPrevented).toBe(false);
        expect(overlayInput()).toBeNull();
    });

    it("leaves the bare K and other chords alone", () => {
        render(<CardSearchProvider>x</CardSearchProvider>);
        fireEvent.keyDown(window, { key: "k" });
        press({ shiftKey: true });
        press({ ctrlKey: false, metaKey: true });
        expect(overlayInput()).toBeNull();
    });

    it("focuses and selects the builder's own search field instead", () => {
        render(
            <CardSearchProvider>
                <SearchField
                    search={{ text: "bolt", setText: () => {} } as never}
                />
            </CardSearchProvider>
        );
        press();
        const field = document.querySelector("input")!;
        expect(document.activeElement).toBe(field);
        expect(field.selectionEnd).toBe(4);
        expect(document.querySelectorAll("[role=dialog]")).toHaveLength(0);
    });
});

describe("one overlay, three triggers", () => {
    it("the header icon opens it, and a second trigger never stacks another", async () => {
        render(
            <CardSearchProvider>
                <AppHeaderSearchButton />
            </CardSearchProvider>
        );
        fireEvent.click(screen.getByRole("button", { name: "Search cards" }));
        await waitFor(() => expect(overlayInput()).not.toBeNull());
        expect(document.querySelectorAll("[role=dialog]")).toHaveLength(1);
        press();
        await waitFor(() =>
            expect(document.querySelectorAll("[role=dialog]")).toHaveLength(0)
        );
    });

    it("the bottom nav shows Search as its fourth item, a button that is never current", async () => {
        render(
            <CardSearchProvider>
                <AppBottomNav />
            </CardSearchProvider>
        );
        const nav = document.querySelector('[data-slot="app-bottom-nav"]')!;
        const items = [...nav.children];
        expect(items).toHaveLength(4);
        const search = items[3] as HTMLElement;
        expect(search.tagName).toBe("BUTTON");
        expect(search.textContent).toBe("Search");
        expect(search.getAttribute("aria-current")).toBeNull();
        // The recipe is shared with the Me trigger, never copied into a
        // second hand-rolled item.
        expect(search.className).toBe(BOTTOM_NAV_ITEM_CLASS);
        expect((items[2] as HTMLElement).className).toContain(
            BOTTOM_NAV_ITEM_CLASS
        );
        fireEvent.click(search);
        await waitFor(() => expect(overlayInput()).not.toBeNull());
        expect(document.querySelectorAll("[role=dialog]")).toHaveLength(1);
    });
});

describe("the card index", () => {
    it("is not read until the overlay first opens", async () => {
        render(<CardSearchProvider>x</CardSearchProvider>);
        expect(h.indexReads).toBe(0);
        await openOverlay();
        expect(h.indexReads).toBeGreaterThan(0);
    });
});

describe("submit", () => {
    const type = (text: string) =>
        fireEvent.change(overlayInput()!, { target: { value: text } });

    it("shows the hint under the minimum length and does not navigate", async () => {
        render(<CardSearchProvider>x</CardSearchProvider>);
        await openOverlay();
        type("bo");
        expect(screen.getByText(/at least 3 characters/i)).toBeTruthy();
        fireEvent.keyDown(overlayInput()!, { key: "Enter" });
        expect(h.navigate).not.toHaveBeenCalled();
    });

    it("shows the shared empty state when nothing matches", async () => {
        render(<CardSearchProvider>x</CardSearchProvider>);
        await openOverlay();
        type("zzzzzz");
        expect(
            document.querySelector('[data-slot="empty-state"]')
        ).not.toBeNull();
    });

    it("Enter opens the builder in create mode with q in the URL", async () => {
        render(<CardSearchProvider>x</CardSearchProvider>);
        await openOverlay();
        type("lightning");
        fireEvent.keyDown(overlayInput()!, { key: "Enter" });
        await waitFor(() =>
            expect(h.navigate).toHaveBeenCalledWith({
                to: "/decks/create",
                search: { q: "lightning" },
            })
        );
        expect(overlayInput()).toBeNull();
    });

    it("choosing a row navigates with the card's exact name, quoted", async () => {
        render(<CardSearchProvider>x</CardSearchProvider>);
        await openOverlay();
        type("lightning");
        fireEvent.click(screen.getByText("Lightning Helix"));
        await waitFor(() =>
            expect(h.navigate).toHaveBeenCalledWith({
                to: "/decks/create",
                search: { q: '"Lightning Helix"' },
            })
        );
    });
});

describe("the preview is the deck builder's matcher", () => {
    // One query fed to both: the overlay's rows must be the first of the
    // builder's results — accent folding, quoted phrase, rules text.
    const queries = ["ifh-biff", '"lightning bolt"', "deals 3", "urza's tower"];
    for (const q of queries) {
        it(`${q}`, async () => {
            const built = renderHook(() =>
                useCardSearch(decodeFilters({ q }))
            ).result.current.entries.map((e) => e.name);
            expect(built.length).toBeGreaterThan(0);

            render(<CardSearchProvider>x</CardSearchProvider>);
            await openOverlay();
            fireEvent.change(overlayInput()!, { target: { value: q } });
            const shown = rowNames()
                .filter((t) => t && !/deck builder/i.test(t))
                .map((t) => built.find((n) => t!.startsWith(n)));
            expect(shown).toEqual(built.slice(0, shown.length));
            expect(shown).toHaveLength(Math.min(built.length, 8));
        });
    }

    it("builds the same filters the builder decodes", () => {
        expect(decodeFilters({ q: "bolt" }).text).toBe(
            { ...DEFAULT_FILTERS, text: "bolt" }.text
        );
    });
});
