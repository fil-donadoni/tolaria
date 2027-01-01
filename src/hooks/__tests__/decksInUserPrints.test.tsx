// The user's own printing of a card is retroactive (issue #15196): the deck
// lists every screen and every new game start from show it, in decks saved
// before the preference and in presets, and only a printing chosen for one
// deck stands above it.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook } from "@testing-library/react";
import { getFunctionName } from "convex/server";

const answers: Record<string, unknown> = {};
vi.mock("convex/react", () => ({
    useQuery: (query: Parameters<typeof getFunctionName>[0]) =>
        answers[getFunctionName(query)],
    useMutation: () => vi.fn(),
}));
vi.mock("~/hooks/useBanlistOverride", () => ({
    useBanlistOverridesByFormat: () => ({}),
}));

import { usePresetLobbyDecks } from "../usePresetLobbyDecks";
import { useUserDecks } from "../useUserDecks";

const BOLT = "d573ef03-4730-45aa-93dd-e45ac1dbaf4a";
const MINE = "my-bolt-print";
const bolt = { cardId: BOLT, cardName: "Lightning Bolt", definitionId: BOLT };
const userDeck = (cards: object[], format = "freeform") => ({
    _id: "d1",
    _creationTime: 0,
    userId: "u1",
    name: "Burn",
    format,
    colors: ["R"],
    cards,
    sideboard: [],
    featuredCardId: BOLT,
    createdAt: 0,
    updatedAt: 0,
});

beforeEach(() => {
    answers["userCardPrints:listMyCardPrints"] = [
        { cardKey: "lightning bolt", printId: MINE, setCode: "sta" },
    ];
});

describe("decks in the user's printings", () => {
    it("a deck saved before the preference shows it, deck art included", () => {
        answers["userDecks:listMine"] = [userDeck([bolt, bolt])];
        const [deck] = renderHook(() => useUserDecks()).result.current!;
        expect(deck.cards.map((c) => c.cardId)).toEqual([MINE, MINE]);
        expect(deck.featuredCardId).toBe(MINE);
    });

    it("a printing chosen for the deck stays, and its mark goes no further", () => {
        answers["userDecks:listMine"] = [
            userDeck([{ ...bolt, printChosen: true }]),
        ];
        const [deck] = renderHook(() => useUserDecks()).result.current!;
        expect(deck.cards).toEqual([bolt]);
    });

    it("a Format with its own sets keeps the deck's printing", () => {
        answers["userDecks:listMine"] = [userDeck([bolt], "premodern")];
        const [deck] = renderHook(() => useUserDecks()).result.current!;
        expect(deck.cards[0].cardId).toBe(BOLT);
    });

    it("a preset shows it too", () => {
        const rows = [
            {
                presetId: "burn",
                name: "Burn",
                format: "freeform",
                colors: ["R"],
                cards: [bolt],
                sideboard: [],
                isLegal: true,
                reasons: [],
            },
        ] as unknown as Parameters<typeof usePresetLobbyDecks>[0];
        const [deck] = renderHook(() => usePresetLobbyDecks(rows)).result
            .current;
        expect(deck.cards[0].cardId).toBe(MINE);
    });

    it("a list row without cards still shows the tile's art in it (issue #15505)", () => {
        const row = {
            presetId: "burn",
            name: "Burn",
            format: "freeform",
            colors: ["R"],
            cards: [],
            cardCount: 1,
            sideboardCount: 0,
            featuredCardId: BOLT,
            featuredCardName: "Lightning Bolt",
            isLegal: true,
            reasons: [],
        };
        const rows = [
            row,
            { ...row, presetId: "stay", format: "premodern" },
        ] as unknown as Parameters<typeof usePresetLobbyDecks>[0];
        const [mine, stays] = renderHook(() => usePresetLobbyDecks(rows)).result
            .current;
        expect(mine.featuredCardId).toBe(MINE);
        expect(stays.featuredCardId).toBe(BOLT);
    });
});
