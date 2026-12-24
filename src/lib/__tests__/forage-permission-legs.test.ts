// The legs the client offers for a graveyard cast that owes a forage
// (CR 601.2b, CR 701.61a).

import { describe, expect, it } from "vitest";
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
