// Invite antechamber (`/join/<gameId>`): the join page names the host, states
// the game's Match Format, and lists ONLY the visitor's decks it admits (ADR 0153). Picking a
// legal deck and confirming fires `joinGame` with that deck and enters /game.
// Not-joinable games (own game, started, full, missing) show a fallback instead
// of the deck picker. See `../join-game`.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, fireEvent, waitFor, cleanup } from "@testing-library/react";
import JoinGame from "../join-game";

const navigate = vi.fn();
const joinGame = vi.fn().mockResolvedValue(undefined);
const storeSession = vi.fn();

// Two presets: only the old-school one is admitted to an Old School Match — a
// Premodern deck no longer is (ADR 0153 narrowed #4611's family table); a
// Freeform Match admits both. Shape mirrors the preset source `toPresetLobbyDeck` accepts
// (server-derived legality present → used as-is).
const PRESET_DECKS = [
    {
        presetId: "mono-red-burn",
        name: "Mono Red Burn",
        description: "Burn",
        format: "old-school",
        colors: ["R"],
        cards: [{ cardId: "card-a", cardName: "Lightning Bolt" }],
        sideboard: [],
        featuredCardId: null,
        isLegal: true,
        reasons: [],
    },
    {
        presetId: "future-blue",
        name: "Future Blue",
        description: "Draw-Go",
        format: "premodern",
        colors: ["U"],
        cards: [{ cardId: "card-b", cardName: "Counterspell" }],
        sideboard: [],
        featuredCardId: null,
        isLegal: true,
        reasons: [],
    },
];

const JOINABLE_INFO = {
    gameId: "game-1",
    name: "Tester's game",
    hostName: "Tester",
    matchFormat: "old-school",
    gamesFormat: "bo1",
    status: "waiting",
    playerCount: 1,
    isHost: false,
    joinable: true,
};

const useQueryMock = vi.fn();
const useMutationMock = vi.fn();

vi.mock("@tanstack/react-router", () => ({
    useNavigate: () => navigate,
}));

vi.mock("convex/react", () => ({
    useQuery: (...args: unknown[]) => useQueryMock(...args),
    useMutation: (...args: unknown[]) => useMutationMock(...args),
}));

vi.mock("@convex/_generated/api", () => {
    const apiProxy: unknown = new Proxy({}, { get: () => apiProxy });
    return { api: apiProxy };
});

vi.mock("~/hooks/useCurrentUser", () => ({
    useCurrentUser: () => ({ _id: "user-2", nickname: "Joiner" }),
}));

vi.mock("~/hooks/useUserDecks", () => ({
    useUserDecks: () => [],
}));

vi.mock("~/hooks/usePreferredPrints", () => ({
    usePreferredPrints: () => ({
        preferredFor: (name: string) =>
            name === "Counterspell"
                ? { printId: "my-counterspell", setCode: "sta" }
                : undefined,
    }),
}));

vi.mock("~/lib/session", async (importOriginal) => ({
    ...(await importOriginal<object>()),
    storeSession: (...args: unknown[]) => storeSession(...args),
}));

beforeEach(() => {
    vi.clearAllMocks();
    // Query order in JoinGame: getJoinInfo, then decks.list (useUserDecks mocked).
    useMutationMock.mockReturnValue(joinGame);
});

type FullPreset = (typeof PRESET_DECKS)[number];

// `decks.list` sends rows without cards (issue #15505); the chosen deck's cards
// come from `decks.getPreset`, read by slug. `readable: false` leaves that
// read loading.
function renderJoin(
    info: unknown,
    presets: FullPreset[] = PRESET_DECKS,
    readable = true
) {
    useQueryMock.mockImplementation((_fn: unknown, args: unknown) => {
        if (args === "skip") return undefined;
        if (typeof args === "object" && args !== null && "slug" in args) {
            return readable
                ? presets.find((p) => p.presetId === args.slug)
                : undefined;
        }
        if (typeof args === "object" && args !== null && "gameId" in args) {
            return info;
        }
        return presets.map(({ cards, sideboard, ...row }) => ({
            ...row,
            cards: [],
            cardCount: cards.length,
            sideboardCount: sideboard.length,
        }));
    });
    return render(<JoinGame gameId={"game-1" as never} />);
}

describe("JoinGame antechamber", () => {
    it("lists only decks in the game's format and names the host", () => {
        const { getByText, queryByText } = renderJoin(JOINABLE_INFO);
        // Host surfaced in the subtitle.
        expect(getByText(/invited you/)).toBeTruthy();
        // Old-school deck shown; the Premodern deck the Match does not admit
        // filtered out.
        expect(getByText("Mono Red Burn")).toBeTruthy();
        expect(queryByText("Future Blue")).toBeNull();
    });

    it("offers every non-Manual deck at a Freeform Match", () => {
        const { getByText } = renderJoin({
            ...JOINABLE_INFO,
            matchFormat: "freeform",
        });
        expect(getByText("Mono Red Burn")).toBeTruthy();
        expect(getByText("Future Blue")).toBeTruthy();
    });

    it("renders both the Your Decks and Preset Decks panels", () => {
        const { getByText } = renderJoin(JOINABLE_INFO);
        expect(getByText("Your Decks")).toBeTruthy();
        expect(getByText("Preset Decks")).toBeTruthy();
    });

    it("links to the deck builder seeded with the game's format", () => {
        const { getByText } = renderJoin(JOINABLE_INFO);
        fireEvent.click(getByText("+ New Deck"));
        expect(navigate).toHaveBeenCalledWith({
            to: "/decks/create",
            search: { format: "old-school" },
        });
    });

    it("joins with the selected deck, then enters the game", async () => {
        const { getByText, getAllByText } = renderJoin(JOINABLE_INFO);
        // Select the deck via its row "Select" control.
        fireEvent.click(getByText("Select"));
        // Confirm — the footer "Join game" button (the header is an <h2>).
        const joinButton = getAllByText("Join game")
            .map((n) => n.closest("button"))
            .filter((b): b is HTMLButtonElement => b !== null)
            .at(-1)!;
        fireEvent.click(joinButton);
        await waitFor(() => expect(joinGame).toHaveBeenCalledTimes(1));
        const arg = joinGame.mock.calls[0][0];
        expect(arg.gameId).toBe("game-1");
        expect(arg.deck.name).toBe("Mono Red Burn");
        expect(arg.deck.format).toBe("old-school");
        // The list row carried no cards: they are the by-slug read's.
        expect(arg.deck.cards).toEqual(PRESET_DECKS[0].cards);
        expect(storeSession).toHaveBeenCalledWith("game-1", "user-2");
        await waitFor(() =>
            expect(navigate).toHaveBeenCalledWith({ to: "/game" })
        );
    });

    it("brings a preset to the game in the user's own printing (issue #15196)", async () => {
        const { getByText, getAllByText } = renderJoin(
            { ...JOINABLE_INFO, matchFormat: "freeform" },
            [{ ...PRESET_DECKS[1], format: "freeform" }]
        );
        fireEvent.click(getByText("Select"));
        fireEvent.click(getAllByText("Join game").at(-1)!);
        await waitFor(() => expect(joinGame).toHaveBeenCalledTimes(1));
        expect(joinGame.mock.calls[0][0].deck.cards).toEqual([
            expect.objectContaining({ cardId: "my-counterspell" }),
        ]);
    });

    it("does not join with a preset whose cards have not loaded", () => {
        const { getByText, getAllByText } = renderJoin(
            JOINABLE_INFO,
            PRESET_DECKS,
            false
        );
        fireEvent.click(getByText("Select"));
        const joinButton = getAllByText("Join game")
            .map((n) => n.closest("button"))
            .filter((b): b is HTMLButtonElement => b !== null)
            .at(-1)!;
        fireEvent.click(joinButton);
        expect(joinGame).not.toHaveBeenCalled();
    });

    it("shows a fallback for the caller's own game (no deck picker)", () => {
        const { getByText, queryByText } = renderJoin({
            ...JOINABLE_INFO,
            isHost: true,
            joinable: false,
        });
        expect(getByText(/your own game/)).toBeTruthy();
        expect(queryByText("Mono Red Burn")).toBeNull();
    });

    it("shows a fallback for an unknown game id", () => {
        const { getByText } = renderJoin(null);
        expect(getByText(/no longer exists/)).toBeTruthy();
    });

    it("shows the loader while join info is still loading", () => {
        const { getByRole } = renderJoin(undefined);
        // The page model's loading state (issue #11636): the header stands,
        // the body is placeholders named for assistive technology only.
        expect(
            getByRole("heading", { level: 1, name: "Join game" })
        ).toBeTruthy();
        expect(getByRole("status", { name: "Loading game" })).toBeTruthy();
    });

    it("does not fire joinGame before a deck is selected", () => {
        const { getAllByText } = renderJoin(JOINABLE_INFO);
        const joinButton = getAllByText("Join game")
            .map((n) => n.closest("button"))
            .filter((b): b is HTMLButtonElement => b !== null)
            .at(-1)!;
        expect(joinButton.disabled).toBe(true);
        fireEvent.click(joinButton);
        expect(joinGame).not.toHaveBeenCalled();
    });
});

afterEach(() => cleanup());
