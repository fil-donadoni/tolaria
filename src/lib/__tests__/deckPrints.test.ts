// Which printing a deck's card shows (issue #15196): chosen for the deck, then
// the user's, then the default.
import { describe, expect, it } from "vitest";
import type { FormatId } from "@convex/formats";
import type { DeckCard } from "~/types/game";
import { applyUserPrints, deckAsShown, followsUserPrints } from "../deckPrints";

const card = (cardId: string, cardName: string, more = {}): DeckCard => ({
    cardId,
    cardName,
    definitionId: `def-${cardName}`,
    ...more,
});
const BOLT = card("bolt-lea", "Lightning Bolt");
const RING = card("ring-lea", "Sol Ring");
const prefer = (prints: Record<string, string>) => (name: string) =>
    prints[name] ? { printId: prints[name], setCode: "sld" } : undefined;
const NICE_BOLT = prefer({ "Lightning Bolt": "bolt-sld" });
const deck = (cards: DeckCard[], more = {}) => ({
    format: "freeform" as FormatId,
    cards,
    sideboard: [] as DeckCard[],
    ...more,
});
const ids = (cards: readonly DeckCard[]) => cards.map((c) => c.cardId);

describe("applyUserPrints", () => {
    it("puts the user's printing over the default, in both zones", () => {
        const shown = applyUserPrints(
            deck([BOLT, RING, BOLT], { sideboard: [BOLT] }),
            NICE_BOLT
        );
        expect(ids(shown.cards)).toEqual(["bolt-sld", "ring-lea", "bolt-sld"]);
        expect(ids(shown.sideboard)).toEqual(["bolt-sld"]);
        expect(shown.cards[0].definitionId).toBe("def-Lightning Bolt");
    });

    it("leaves the printing chosen for this deck", () => {
        const mine = card("bolt-ice", "Lightning Bolt", { printChosen: true });
        const own = deck([mine, mine]);
        expect(applyUserPrints(own, NICE_BOLT)).toBe(own);
    });

    it("leaves a card mixed in two printings, even across the zones", () => {
        const own = deck([BOLT], {
            sideboard: [card("bolt-ice", "Lightning Bolt")],
        });
        expect(applyUserPrints(own, NICE_BOLT)).toBe(own);
    });

    it("keeps the default without a preference", () => {
        const own = deck([BOLT]);
        expect(applyUserPrints(own, prefer({}))).toBe(own);
    });

    it.each(["premodern", "old-school", "alpha-40", "limited"] as const)(
        "does not reach %s",
        (format) => {
            const own = deck([BOLT], { format });
            expect(applyUserPrints(own, NICE_BOLT)).toBe(own);
            expect(followsUserPrints(format)).toBe(false);
        }
    );

    it("carries the deck art and the Card Pin along", () => {
        const shown = applyUserPrints(
            deck([RING, BOLT], {
                featuredCardId: "bolt-lea",
                layout: {
                    maindeck: {
                        pins: {
                            "bolt-lea": { mv: "mv:3" },
                            "ring-lea": { mv: "mv:0" },
                        },
                    },
                },
            }),
            NICE_BOLT
        ) as ReturnType<typeof deck> & {
            featuredCardId: string;
            layout: { maindeck: { pins: unknown } };
        };
        expect(shown.featuredCardId).toBe("bolt-sld");
        expect(shown.layout.maindeck.pins).toEqual({
            "bolt-sld": { mv: "mv:3" },
            "ring-lea": { mv: "mv:0" },
        });
    });
});

describe("deckAsShown", () => {
    it("keeps the chosen printing and spends the mark", () => {
        const mine = card("bolt-ice", "Lightning Bolt", { printChosen: true });
        const shown = deckAsShown(deck([mine, RING]), NICE_BOLT);
        expect(ids(shown.cards)).toEqual(["bolt-ice", "ring-lea"]);
        expect(shown.cards.some((c) => "printChosen" in c)).toBe(false);
    });
});
