// The scenario test game plays a Preset Deck read by slug (issue #15505): the
// `decks.list` rows it subscribes to carry no cards.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, cleanup } from "@testing-library/react";
import { useScenarioTestGame } from "../useScenarioTestGame";

const useQueryMock = vi.fn();
const createSoloGame = vi.fn();

vi.mock("convex/react", () => ({
    useQuery: (...args: unknown[]) => useQueryMock(...args),
    useConvex: () => ({}),
    useMutation: (ref: { name?: string }) =>
        ref?.name === "createSoloGame" ? createSoloGame : vi.fn(),
}));

vi.mock("@convex/_generated/api", () => ({
    api: {
        decks: { list: "list", getPreset: "getPreset" },
        game: {
            createSoloGame: { name: "createSoloGame" },
            chooseFirstPlayer: {},
            debugSetupScenario: {},
            forfeitMatch: {},
        },
        gameManual: { manualConcedeMatch: {} },
        gameTable: { leaveGame: {} },
        gameReads: { myActiveGame: "myActiveGame" },
    },
}));

vi.mock("@tanstack/react-router", () => ({ useNavigate: () => vi.fn() }));
vi.mock("~/hooks/useCurrentUser", () => ({
    useCurrentUser: () => ({ _id: "u1", nickname: "Tester" }),
}));
vi.mock("~/hooks/usePreferredPrints", () => ({
    usePreferredPrints: () => ({ preferredFor: () => undefined }),
}));

const ROW = {
    presetId: "burn",
    name: "Burn",
    format: "freeform",
    description: "",
    colors: ["R"],
    cards: [],
    cardCount: 1,
    sideboardCount: 0,
    featuredCardId: null,
    isLegal: true,
    reasons: [],
};
const FULL = {
    ...ROW,
    cards: [{ cardId: "c1", cardName: "Bolt", definitionId: "c1" }],
    sideboard: [],
    cardCount: undefined,
    sideboardCount: undefined,
};

beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    createSoloGame.mockRejectedValue(new Error("stop here"));
    useQueryMock.mockImplementation((fn: string, args: unknown) => {
        if (args === "skip") return undefined;
        if (fn === "list") return [ROW];
        if (fn === "getPreset")
            return (args as { slug: string }).slug === "burn" ? FULL : null;
        return undefined;
    });
});
afterEach(cleanup);

describe("useScenarioTestGame deck", () => {
    it("starts the game with the first preset's cards, read by slug", async () => {
        const { result } = renderHook(() => useScenarioTestGame());
        await act(async () => {
            result.current.test({ _id: "s1", label: "Scenario", spec: {} });
            await Promise.resolve();
        });
        expect(createSoloGame).toHaveBeenCalledTimes(1);
        expect(createSoloGame.mock.calls[0]![0].deck).toMatchObject({
            id: "burn",
            cards: FULL.cards,
        });
    });

    it("refuses to start while the deck's cards are still loading", async () => {
        useQueryMock.mockImplementation((fn: string, args: unknown) =>
            fn === "list" ? [ROW] : args === "skip" ? undefined : undefined
        );
        const { result } = renderHook(() => useScenarioTestGame());
        await act(async () => {
            result.current.test({ _id: "s1", label: "Scenario", spec: {} });
            await Promise.resolve();
        });
        expect(createSoloGame).not.toHaveBeenCalled();
    });
});
