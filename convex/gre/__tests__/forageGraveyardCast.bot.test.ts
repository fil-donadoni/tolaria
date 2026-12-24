// The Bot reaches a graveyard cast that costs a forage (CR 601.2b, CR 701.61a):
// the enumerator offers the leg, and the search pays it and stamps the
// finality rider (CR 122.1h).

import { describe, expect, it } from "vitest";
import { registerTokenDefinition } from "../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import type { CardDefinition } from "../../cards/types";
import { applyMoveForSearch } from "../applyMove";
import { enumerateMoves } from "../moves";

const BEAR = "test-graveyard-forage-bot-bear";
registerTokenDefinition({
    id: BEAR,
    name: "Test Graveyard Bot Bear",
    rarity: "common",
    manaCost: { G: 1 },
    types: ["Creature"],
    subtypes: ["Bear"],
    power: 2,
    toughness: 2,
} satisfies CardDefinition);

const FOOD = "test-graveyard-forage-bot-food";
registerTokenDefinition({
    id: FOOD,
    name: "Test Forage Bot Food",
    rarity: "common",
    types: ["Artifact"],
    subtypes: ["Food"],
} satisfies CardDefinition);

const DASHER = "test-graveyard-forage-bot-dasher";
registerTokenDefinition({
    id: DASHER,
    name: "Test Graveyard Bot Dasher",
    rarity: "common",
    manaCost: { G: 1 },
    types: ["Creature"],
    power: 2,
    toughness: 2,
    dash: { id: "dash", description: "Dash", mana: { G: 1 } },
} satisfies CardDefinition);

const mine = { ownerId: "p1", controllerId: "p1" } as const;

const position = (definition = BEAR) =>
    makeState({
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        graveyardPlayPermissionThisTurn: [
            {
                playerId: "p1",
                sourceId: "adept",
                actions: ["cast"],
                cardTypes: ["Creature"],
                additionalCost: "forage",
                entersWithCounter: "finality",
            },
        ],
        players: [
            makePlayer("p1", {
                graveyard: [
                    makeInstance(definition, {
                        id: "bear",
                        zone: "graveyard",
                        ...mine,
                    }),
                ],
                battlefield: [
                    makeInstance(FOOD, {
                        id: "food",
                        zone: "battlefield",
                        ...mine,
                    }),
                ],
                manaPool: { G: 1 },
            }),
            makePlayer("p2"),
        ],
    });

describe("Bot — graveyard cast by foraging", () => {
    it("is enumerated with the payable half and applied in search", () => {
        const state = position();
        const casts = enumerateMoves(state, "p1").filter(
            (m) => m.kind === "cast-spell" && m.cardInstanceId === "bear"
        );
        expect(casts).toHaveLength(1);
        const next = applyMoveForSearch(state, "p1", casts[0]!);
        // The Food paid the forage, and the Bear resolved with its counter.
        expect(next.players[0].battlefield.map((c) => c.id)).toEqual(["bear"]);
        const bear = next.players[0].battlefield.find((c) => c.id === "bear");
        expect(bear?.counters?.finality).toBe(1);
    });

    // CR 601.2b — every way of casting it under the permission owes the forage.
    it("names a leg on the dash Move too", () => {
        const casts = enumerateMoves(position(DASHER), "p1").filter(
            (m) => m.kind === "cast-spell"
        );
        expect(casts.length).toBeGreaterThan(1);
        for (const move of casts)
            expect(move.kind === "cast-spell" && move.additionalCostLegId).toBe(
                "forage-sacrifice"
            );
    });
});
