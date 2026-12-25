// The legs the client offers for a graveyard cast whose permission charges a
// cost of its own: a forage (CR 601.2b, CR 701.61a) or life (CR 119.4).

import { describe, expect, it } from "vitest";
import { registerTokenDefinition } from "@convex/cards/registry";
import type { CardInstance, Player } from "~/types/game";
import { payableAdditionalCostLegsForCard } from "../card-utils";

const card = (extra: Partial<CardInstance>) =>
    ({ id: "bear", card: { id: "no-such-card" }, ...extra }) as CardInstance;

const players = [
    {
        id: "p1",
        hand: [],
        graveyard: ["a", "b", "c", "bear"].map((id) => ({ id })),
        battlefield: [],
        life: 20,
    },
] as unknown as Player[];

describe("payableAdditionalCostLegsForCard — forage permission", () => {
    it("offers the exile half on three other graveyard cards", () => {
        expect(
            payableAdditionalCostLegsForCard(
                card({ castCostsForage: true }),
                "p1",
                players
            ).map((leg) => leg.id)
        ).toEqual(["forage-exile"]);
    });

    it("offers nothing on a cast that owes no forage", () => {
        expect(
            payableAdditionalCostLegsForCard(card({}), "p1", players)
        ).toEqual([]);
    });
});

describe("payableAdditionalCostLegsForCard — permission paid with life", () => {
    const id = "test-client-life-leg";
    registerTokenDefinition({
        id,
        name: id,
        rarity: "common",
        types: ["Sorcery"],
        additionalCosts: {
            oneOf: [{ id: "life", label: "Pay 2 life", payLife: 2 }],
        },
    });
    const legsAt = (life: number) =>
        payableAdditionalCostLegsForCard(
            card({ card: { id }, castAdditionalLife: 3 }),
            "p1",
            [{ ...players[0]!, life }]
        ).map((leg) => leg.id);

    it("adds the permission's life to the card's own leg", () => {
        expect(legsAt(5)).toEqual(["life"]);
        expect(legsAt(4)).toEqual([]);
    });
});

describe("payableAdditionalCostLegsForCard — forage beside the card's own cost", () => {
    const id = "test-client-forage-own-exile";
    registerTokenDefinition({
        id,
        name: id,
        rarity: "common",
        types: ["Creature"],
        additionalCosts: { exileFromGraveyard: { count: 1 } },
    });
    const graveyardOf = (n: number) => [
        {
            ...players[0]!,
            graveyard: [
                ...Array.from({ length: n }, (_, i) => ({ id: `g${i}` })),
                { id: "bear" },
            ],
        },
    ];
    const legsWith = (n: number, extra: Partial<CardInstance> = {}) =>
        payableAdditionalCostLegsForCard(
            card({ card: { id }, castCostsForage: true, ...extra }),
            "p1",
            graveyardOf(n) as unknown as Player[],
            extra.castOptionsOwnPermission?.[0]
        ).map((leg) => leg.id);

    // CR 118.8a — both exiles, from disjoint cards: four others.
    it("offers the exile half only on four other cards", () => {
        expect(legsWith(4)).toEqual(["forage-exile"]);
        expect(legsWith(3)).toEqual([]);
    });

    // CR 118.9b — the card's own permission charges no forage.
    it("offers no forage leg for a cast its own permission licenses", () => {
        expect(legsWith(4, { castOptionsOwnPermission: ["bestow"] })).toEqual(
            []
        );
    });
});
