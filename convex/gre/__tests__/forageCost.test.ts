// Forage as a COST (CR 701.61a, CR 118.3, CR 602.2b): "{2}, Forage: …" and
// "{T}, Forage: …". The payer picks the half at announcement; the chosen half
// is paid through the ordinary exile / sacrifice legs, and the payment queues
// FORAGED so "Whenever you forage" sees it.

import { describe, expect, it } from "vitest";
import {
    activateAbilityOnState,
    beginNonStackFilterCostActivation,
} from "../../game";
import { getEffectiveActivatedAbilities } from "../activatedAbilities";
import { registerTokenDefinition } from "../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import type { CardDefinition } from "../../cards/types";
import { processPendingActionTriggers, type GameState } from "../state";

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

const MANA_FORAGER = "test-forage-cost-mana";
registerTokenDefinition({
    id: MANA_FORAGER,
    name: "Test Mana Forager",
    rarity: "common",
    manaCost: { G: 1 },
    types: ["Artifact"],
    activatedAbilities: [
        {
            id: "test-forage-cost-mana-ability",
            oracleText: "{T}, Forage: Add {G}.",
            cost: { tap: true, forage: true },
            useStack: false,
            manaProduced: { G: 1 },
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

const WATCHER = "test-forage-cost-watcher";
registerTokenDefinition({
    id: WATCHER,
    name: "Test Cost Watcher",
    rarity: "common",
    manaCost: { G: 1 },
    types: ["Enchantment"],
    triggerDescriptors: [
        {
            id: "test-forage-cost-watcher-trigger",
            oracleText: "Whenever you forage, you gain 2 life.",
            head: { kind: "foraged", scope: "you" },
            effects: [{ op: "gainLife", player: "controller", amount: 2 }],
        },
    ],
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
                    card(WATCHER, "watcher", "battlefield"),
                    ...(opts.food ? [card(FOOD, "food", "battlefield")] : []),
                ],
            }),
            makePlayer("p2"),
        ],
    });
}

const activate = (state: GameState, forageHalf?: "exile" | "sacrifice") =>
    activateAbilityOnState(state, {
        playerId: "p1",
        cardInstanceId: "forager",
        abilityId: "test-forage-cost-ability",
        ...(forageHalf ? { forageHalf } : {}),
    });

const triggered = (state: GameState) => {
    processPendingActionTriggers(state);
    return state.stack.some(
        (s) => s.triggeredAbilityId === "test-forage-cost-watcher-trigger"
    );
};

describe("forage as an activation cost (CR 701.61a)", () => {
    it("the Food half sacrifices the Food and is a forage", () => {
        const state = board({ food: true });
        activate(state);
        expect(state.players[0].battlefield.map((c) => c.id)).not.toContain(
            "food"
        );
        expect(triggered(state)).toBe(true);
    });

    it("CR 118.3 — no Food and two graveyard cards: the activation is illegal", () => {
        const state = board({ graveyard: 2 });
        expect(() => activate(state)).toThrow(/can't forage/);
        expect(state.stack).toHaveLength(0);
    });

    it("CR 602.2b — both halves open: the payer must name one", () => {
        const state = board({ graveyard: 3, food: true });
        expect(() => activate(state)).toThrow(/Choose how to forage/);
    });

    it("the graveyard half owes three exiles and keeps the Food", () => {
        const state = board({ graveyard: 3, food: true });
        activate(state, "exile");
        expect(state.pendingActivation?.exileFromGraveyardChoice?.count).toBe(
            3
        );
        expect(state.players[0].battlefield.map((c) => c.id)).toContain("food");
    });
});

describe("forage as a mana ability's cost (CR 605.3b)", () => {
    it("pays the Food half inline, adds the mana and is a forage", () => {
        const state = board({ food: true });
        const player = state.players[0];
        const source = card(MANA_FORAGER, "mana-forager", "battlefield");
        player.battlefield.push(source);
        const [{ ability }] = getEffectiveActivatedAbilities(source);
        beginNonStackFilterCostActivation(
            state,
            player,
            source,
            ability,
            ability.id
        );
        expect(player.battlefield.map((c) => c.id)).not.toContain("food");
        expect(player.manaPool.G).toBe(1);
        expect(triggered(state)).toBe(true);
    });
});
