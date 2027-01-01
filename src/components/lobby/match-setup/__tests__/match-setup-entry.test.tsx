// The Constructed setup flow's entry parameters (issue #12080): "change setup"
// opens on Your deck with the last setup restored; a deck page's Play applies
// the deck and its Format to the last setup and opens on Your deck.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, cleanup, screen } from "@testing-library/react";
import MatchSetupFlow from "../match-setup-flow";
import { MATCH_SETUP_STORAGE_KEY } from "~/lib/matchSetup";

const PRESET_DECKS = [
    {
        presetId: "mono-red-burn",
        name: "Mono Red Burn",
        format: "old-school",
        colors: ["R"],
        cards: [{ id: "card-a", cardName: "Lightning Bolt", quantity: 4 }],
        sideboard: [],
        featuredCardId: null,
        isLegal: true,
        reasons: [],
    },
    {
        presetId: "white-weenie",
        name: "White Weenie",
        format: "old-school",
        colors: ["W"],
        cards: [{ id: "card-b", cardName: "Savannah Lions", quantity: 4 }],
        sideboard: [],
        featuredCardId: null,
        isLegal: true,
        reasons: [],
    },
];

// `api` resolves every access to a token carrying its dotted path, so the
// mocks dispatch by FUNCTION, never by call order.
vi.mock("@convex/_generated/api", () => {
    const ref = (path: string): unknown =>
        new Proxy(
            { path },
            {
                get: (target, key) =>
                    key === "path"
                        ? target.path
                        : ref(path ? `${path}.${String(key)}` : String(key)),
            }
        );
    return { api: ref("") };
});

const queries: Record<string, unknown> = {};
const mutations: Record<string, unknown> = {};

vi.mock("@tanstack/react-router", () => ({
    useNavigate: () => vi.fn(),
    useRouter: () => ({ preloadRoute: vi.fn() }),
}));

vi.mock("convex/react", () => ({
    useQuery: (fn: { path: string }, args: unknown) => {
        if (args === "skip") return undefined;
        const answer = queries[fn.path];
        return typeof answer === "function" ? answer(args) : answer;
    },
    useMutation: (fn: { path: string }) =>
        mutations[fn.path] ?? vi.fn().mockResolvedValue(null),
    usePaginatedQuery: () => ({
        results: [],
        status: "Exhausted",
        loadMore: vi.fn(),
    }),
}));

vi.mock("~/hooks/useCurrentUser", () => ({
    useCurrentUser: () => ({ _id: "user-1", nickname: "Tester" }),
}));
vi.mock("~/hooks/useUserDecks", () => ({ useUserDecks: () => [] }));
vi.mock("~/hooks/useStartMatchPrefetch", () => ({
    useStartMatchPrefetch: () => {},
}));

const BOT_SETUP = {
    mode: "arena",
    opponent: "bot",
    matchFormat: "old-school",
    gamesFormat: 3,
    myDeckId: "mono-red-burn",
    opponentDeckId: "white-weenie",
    opponentDeckChosen: true,
};

const activeTitle = () =>
    document.querySelector('[data-slot="panel-title"]')?.textContent;

beforeEach(() => {
    cleanup();
    localStorage.clear();
    queries["decks.list"] = PRESET_DECKS;
    queries["gameReads.listOpenGames"] = [];
    queries["gameReads.myActiveGame"] = null;
    localStorage.setItem(MATCH_SETUP_STORAGE_KEY, JSON.stringify(BOT_SETUP));
});

describe("MatchSetupFlow entry parameters (issue #12080)", () => {
    it("without parameters an answered setup opens on its last step", () => {
        render(<MatchSetupFlow />);
        expect(activeTitle()).toBe("Bot deck");
    });

    it("entryStep myDeck opens on Your deck, later answers kept", () => {
        render(<MatchSetupFlow entryStep="myDeck" />);
        expect(activeTitle()).toBe("Your deck");
        expect(
            document.querySelector('[data-setup-step="opponentDeck"]')
                ?.textContent
        ).toContain("White Weenie");
    });

    it("entryDeckId selects that deck and opens on Your deck", () => {
        render(
            <MatchSetupFlow entryStep="myDeck" entryDeckId="white-weenie" />
        );
        expect(activeTitle()).toBe("Your deck");
        expect(
            document.querySelector('[data-setup-step="myDeck"]')?.textContent
        ).toContain("White Weenie");
    });
});

describe("MatchSetupFlow with card-less list rows (issue #15505)", () => {
    const rows = PRESET_DECKS.map((d) => ({
        ...d,
        cards: [],
        cardCount: d.cards.length,
        sideboardCount: 0,
    }));
    const readBySlug = (loaded: Set<string>) => (args: { slug: string }) =>
        loaded.has(args.slug)
            ? PRESET_DECKS.find((d) => d.presetId === args.slug)
            : undefined;
    const start = () =>
        screen.getByRole("button", {
            name: "Start match",
        }) as HTMLButtonElement;

    it("keeps Start off until the chosen decks' cards are read by slug", () => {
        queries["decks.list"] = rows;
        queries["decks.getPreset"] = readBySlug(new Set(["mono-red-burn"]));
        const { unmount } = render(<MatchSetupFlow entryStep="myDeck" />);
        // The opponent's deck is still loading.
        expect(start().disabled).toBe(true);
        unmount();
        queries["decks.getPreset"] = readBySlug(
            new Set(["mono-red-burn", "white-weenie"])
        );
        render(<MatchSetupFlow entryStep="myDeck" />);
        expect(start().disabled).toBe(false);
    });
});
