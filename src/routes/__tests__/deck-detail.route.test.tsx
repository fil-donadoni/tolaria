// /decks/$slug route wiring (issue #2591): Edit routes to the user-deck
// editor for a user deck, to the preset editor for an admin viewing a
// preset, and is absent for a non-admin viewing a preset — the same three-way
// gate `lobby.tsx`'s `handleEditDeck`/`handleEditPreset`/`isAdmin` already
// apply to the "My Decks"/"Preset Decks" panels. This is exactly the
// "frontend wiring" class of bug the per-component test can't catch: it
// proves the ROUTE, not just `DeckDetail`'s props in isolation.
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, fireEvent, cleanup, screen } from "@testing-library/react";
import { loadDeckPageView, saveDeckPageView } from "~/lib/deckViewPrefs";
import DeckDetailRoute from "../deck-detail.route";

const navigate = vi.fn();
const useQueryMock = vi.fn();
let currentUser: { _id: string; nickname: string; isAdmin?: boolean } | null =
    null;
let routeSlug = "mono-red-burn";
let routeSearch: { view?: "piles" | "list" } = {};

vi.mock("@tanstack/react-router", () => ({
    useNavigate: () => navigate,
    useParams: () => ({ slug: routeSlug }),
    useSearch: () => routeSearch,
}));

vi.mock("convex/react", () => ({
    useQuery: (...args: unknown[]) => useQueryMock(...args),
    useQueries: () => ({}),
    useMutation: () => vi.fn(),
}));

vi.mock("convex/server", async (original) => ({
    ...(await original<object>()),
    getFunctionName: () => "cardPrints:tokenPrintsForGame",
}));

vi.mock("@convex/_generated/api", () => {
    const apiProxy: unknown = new Proxy({}, { get: () => apiProxy });
    return { api: apiProxy };
});

vi.mock("~/hooks/useCurrentUser", () => ({
    useCurrentUser: () => currentUser,
}));

vi.mock("~/hooks/usePageVisible", () => ({ usePageVisible: () => true }));

const USER_DECK = {
    kind: "user" as const,
    presetId: "my-user-deck",
    userDeckId: "userdeck-1",
    name: "My User Deck",
    format: "old-school" as const,
    colors: ["R"],
    cards: [],
    featuredCardId: null,
    isLegal: true,
    reasons: [],
};

const MANUAL_USER_DECK = {
    kind: "user" as const,
    presetId: "my-manual-deck",
    userDeckId: "userdeck-manual-1",
    name: "My Manual Deck",
    format: "manual" as const,
    colors: ["U"],
    cards: [],
    featuredCardId: null,
    isLegal: true,
    reasons: [],
};

const LIMITED_USER_DECK = {
    ...USER_DECK,
    presetId: "my-limited-deck",
    userDeckId: "userdeck-limited-1",
    name: "My Limited Deck",
    format: "limited" as const,
};

vi.mock("~/hooks/useUserDecks", () => ({
    useUserDecks: () => [USER_DECK, MANUAL_USER_DECK, LIMITED_USER_DECK],
    useUserDeckMutations: () => ({ remove: vi.fn() }),
}));

// What `decks.list` sends (issue #15505): counts, no cards. The deck's cards
// come from `decks.getPreset`, read by slug.
const PRESET_DECK = {
    presetId: "mono-red-burn",
    name: "Mono Red Burn",
    format: "old-school",
    colors: ["R"],
    cards: [],
    cardCount: 1,
    sideboardCount: 0,
    featuredCardId: null,
    isLegal: true,
    reasons: [],
};

const FULL_PRESET_DECK = {
    ...PRESET_DECK,
    cards: [{ cardId: "c1", cardName: "Lightning Bolt", definitionId: "c1" }],
    sideboard: [],
    cardCount: undefined,
    sideboardCount: undefined,
};

beforeEach(() => {
    vi.clearAllMocks();
    currentUser = null;
    routeSlug = "mono-red-burn";
    routeSearch = {};
    useQueryMock.mockImplementation((_fn: unknown, args: unknown) =>
        args === "skip"
            ? undefined
            : typeof args === "object" && args !== null && "slug" in args
              ? FULL_PRESET_DECK
              : [PRESET_DECK]
    );
    localStorage.clear();
    // The manual-deck branch is catalogue-backed (`useFullCatalogue`), which
    // issues a real catalogue request; one still in flight at window teardown
    // is aborted by happy-dom and prints an AbortError. Never settle it: these
    // tests assert on the Play click, not on the loaded catalogue.
    vi.stubGlobal("fetch", () => new Promise<Response>(() => {}));
});

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
});

describe("DeckDetailRoute Edit wiring (issue #2591)", () => {
    it("routes Edit to the user-deck editor for a user deck", () => {
        routeSlug = "my-user-deck";
        render(<DeckDetailRoute />);
        fireEvent.click(screen.getByText("Edit"));
        expect(navigate).toHaveBeenCalledWith({
            to: "/decks/$slug/edit",
            params: { slug: "my-user-deck" },
        });
    });

    it("routes Edit on a limited deck to that same route, where its Format picks the pool builder", () => {
        routeSlug = "my-limited-deck";
        render(<DeckDetailRoute />);
        fireEvent.click(screen.getByText("Edit"));
        expect(navigate).toHaveBeenCalledWith({
            to: "/decks/$slug/edit",
            params: { slug: "my-limited-deck" },
        });
    });

    it("routes Edit to the preset editor for an admin viewing a preset", () => {
        currentUser = { _id: "admin-1", nickname: "Admin", isAdmin: true };
        render(<DeckDetailRoute />);
        fireEvent.click(screen.getByText("Edit"));
        expect(navigate).toHaveBeenCalledWith({
            to: "/presets/$slug/edit",
            params: { slug: "mono-red-burn" },
        });
    });

    it("hides Edit for a non-admin viewing a preset", () => {
        currentUser = { _id: "user-1", nickname: "Player" };
        render(<DeckDetailRoute />);
        expect(screen.queryByText("Edit")).toBeNull();
    });
});

// Play opens the Match setup wizard on the deck (issue #12080); mode and
// format are derived there from the deck and the last setup, so no legacy
// key is written and the button is never "Selected".
describe("DeckDetailRoute 'Play' opens the setup wizard (issue #12080)", () => {
    it("navigates to the wizard on Your deck with the deck id", () => {
        localStorage.setItem("tolaria:playMode", "cockatrice");
        routeSlug = "my-manual-deck";
        render(<DeckDetailRoute />);
        fireEvent.click(screen.getByText("Play"));
        expect(navigate).toHaveBeenCalledWith({
            to: "/play/constructed",
            search: { step: "myDeck", deck: "my-manual-deck" },
        });
        expect(localStorage.getItem("tolaria:playMode")).toBe("cockatrice");
        expect(localStorage.getItem("tolaria:selectedDeckId")).toBeNull();
    });

    it("stays enabled when the legacy selected key matches the deck", () => {
        localStorage.setItem("tolaria:selectedDeckId", "my-user-deck");
        routeSlug = "my-user-deck";
        render(<DeckDetailRoute />);
        expect(screen.getByText("Play").hasAttribute("disabled")).toBe(false);
        expect(screen.queryByText("Selected")).toBeNull();
    });
});

describe("DeckDetailRoute reads a preset's cards by slug (issue #15505)", () => {
    it("waits for them: the list row has none, so no Play yet", () => {
        useQueryMock.mockImplementation((_fn: unknown, args: unknown) =>
            args === "skip"
                ? undefined
                : typeof args === "object" && args !== null && "slug" in args
                  ? undefined
                  : [PRESET_DECK]
        );
        render(<DeckDetailRoute />);
        expect(screen.getByText("Loading the deck")).toBeTruthy();
        expect(screen.queryByText("Play")).toBeNull();
    });

    it("shows the deck once its cards arrive", () => {
        render(<DeckDetailRoute />);
        expect(screen.getByText("Play")).toBeTruthy();
    });
});

describe("DeckDetailRoute keeps the view in the URL (issue #15161)", () => {
    const seven = {
        ...FULL_PRESET_DECK,
        cards: Array.from({ length: 7 }, () => ({
            cardId: "d05b92bd-797e-413f-a8b0-32e0937a1ee0",
            cardName: "Savannah Lions",
        })),
    };
    const checked = () =>
        screen.getByRole("radio", { checked: true, name: /Piles|List/ })
            .textContent;

    beforeEach(() =>
        useQueryMock.mockImplementation((_fn: unknown, args: unknown) =>
            args === "skip"
                ? undefined
                : typeof args === "object" && args !== null && "slug" in args
                  ? seven
                  : [{ ...PRESET_DECK, cards: [], cardCount: 7 }]
        )
    );

    it("opens on the last view used, and the URL's wins over it", () => {
        saveDeckPageView("list");
        render(<DeckDetailRoute />);
        expect(checked()).toBe("List");
        cleanup();
        routeSearch = { view: "piles" };
        render(<DeckDetailRoute />);
        expect(checked()).toBe("Piles");
    });

    it("a pick goes to the URL and is remembered", () => {
        render(<DeckDetailRoute />);
        fireEvent.click(screen.getByRole("radio", { name: "List" }));
        expect(navigate).toHaveBeenCalledWith(
            expect.objectContaining({
                to: "/decks/$slug",
                search: { view: "list" },
                replace: true,
            })
        );
        expect(loadDeckPageView()).toBe("list");
    });
});
