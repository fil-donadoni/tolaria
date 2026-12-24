// Forage as a cost, Bot side (CR 701.61a): one move per half the player can
// pay, and the search pays the chosen half.

import { describe, expect, it } from "vitest";
import { enumerateMoves } from "../moves";
import {
    applyActivationCostsForSearch,
    applyMoveForSearch,
} from "../applyMove";
import { registerTokenDefinition } from "../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import type { CardDefinition } from "../../cards/types";
import type { GameState } from "../state";

const FORAGER = "test-forage-cost-forager";
registerTokenDefinition({
    id: FORAGER,
    name: "Test Forager",
    rarity: "common",
    manaCost: { G: 1 },
    types: ["Creature"],
    subtypes: ["Squirrel"],
    power: 1,
    toughness: 1,
    activatedAbilities: [
        {
            id: "test-forage-cost-ability",
            oracleText: "Forage: You gain 1 life.",
            cost: { forage: true },
            useStack: true,
            effects: [{ op: "gainLife", player: "controller", amount: 1 }],
        },
    ],
} satisfies CardDefinition);

const FOOD = "test-forage-cost-food";
registerTokenDefinition({
    id: FOOD,
    name: "Test Cost Food",
    rarity: "common",
    types: ["Artifact"],
    subtypes: ["Food"],
} satisfies CardDefinition);

function card(cardId: string, id: string, zone: "battlefield" | "graveyard") {
    return makeInstance(cardId, {
        id,
        controllerId: "p1",
        ownerId: "p1",
        zone,
    });
}

function board(opts: { graveyard?: number; food?: boolean }): GameState {
    return makeState({
        players: [
            makePlayer("p1", {
                graveyard: Array.from({ length: opts.graveyard ?? 0 }, (_, i) =>
                    card(FOOD, `gy${i}`, "graveyard")
                ),
                battlefield: [
                    card(FORAGER, "forager", "battlefield"),
                    ...(opts.food ? [card(FOOD, "food", "battlefield")] : []),
                ],
            }),
            makePlayer("p2"),
        ],
    });
}

const moves = (state: GameState) =>
    enumerateMoves(state, "p1").filter((m) => m.kind === "activate-ability");

const SPELL = "test-forage-cost-spell";
registerTokenDefinition({
    id: SPELL,
    name: "Test Forage Cost Spell",
    rarity: "common",
    manaCost: { B: 1 },
    types: ["Instant"],
    additionalCosts: {
        oneOf: [
            {
                id: "forage-exile",
                label: "Forage: exile three cards from your graveyard",
                forage: true,
                exileFromGraveyard: { count: 3 },
            },
            {
                id: "forage-sacrifice",
                label: "Forage: sacrifice a Food",
                forage: true,
                sacrificeFilter: { subtypes: "Food" },
            },
            { id: "pay-mana", label: "Pay {B}", mana: { B: 1 } },
        ],
    },
    effects: [{ op: "gainLife", player: "controller", amount: 1 }],
} satisfies CardDefinition);

function castBoard(): GameState {
    const state = board({ graveyard: 3, food: true });
    state.players[0].hand.push(
        makeInstance(SPELL, {
            id: "spell",
            controllerId: "p1",
            ownerId: "p1",
            zone: "hand",
        })
    );
    state.players[0].manaPool = { B: 1 };
    return state;
}

describe("Bot — forage cost halves (CR 701.61a)", () => {
    it("enumerates one move per payable half", () => {
        const halves = moves(board({ graveyard: 3, food: true })).map(
            (m) => m.forageHalf
        );
        expect(halves.sort()).toEqual(["exile", "sacrifice"]);
    });

    it("enumerates nothing when neither half is payable (CR 118.3)", () => {
        expect(moves(board({ graveyard: 2 }))).toEqual([]);
    });

    it("the search pays the half the move names", () => {
        const state = board({ graveyard: 3, food: true });
        const exile = moves(state).find((m) => m.forageHalf === "exile")!;
        expect(applyActivationCostsForSearch(state, "p1", exile)).toBe(true);
        expect(state.pendingEvents).toContainEqual({
            type: "FORAGED",
            playerId: "p1",
        });
        expect(state.players[0].exile).toHaveLength(3);
        expect(state.players[0].battlefield.map((c) => c.id)).toContain("food");
    });

    it.each([
        ["forage-exile", 0, true],
        ["forage-sacrifice", 3, false],
    ] as const)(
        "the search pays the %s leg of a cast",
        (legId, graveyardLeft, foodLeft) => {
            const state = castBoard();
            const move = enumerateMoves(state, "p1").find(
                (m) =>
                    m.kind === "cast-spell" && m.additionalCostLegId === legId
            )!;
            const after = applyMoveForSearch(state, "p1", move);
            const me = after.players[0];
            expect(
                me.graveyard.filter((c) => !["spell", "food"].includes(c.id))
                    .length
            ).toBe(graveyardLeft);
            expect(me.battlefield.some((c) => c.id === "food")).toBe(foodLeft);
        }
    );

    it("the mana leg is not enumerated without the extra mana", () => {
        const legs = () =>
            enumerateMoves(state, "p1").flatMap((m) =>
                m.kind === "cast-spell" ? [m.additionalCostLegId] : []
            );
        const state = castBoard();
        expect(legs()).not.toContain("pay-mana");
        state.players[0].manaPool = { B: 2 };
        expect(legs()).toContain("pay-mana");
    });
});
