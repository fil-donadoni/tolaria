// The Bot reaches a graveyard cast that costs life (CR 601.2b, CR 119.4): the
// enumerator offers it priced, and the search pays the life.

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

const PERMISSION = "test-gy-life-bot-permission";
registerTokenDefinition({
    id: PERMISSION,
    name: PERMISSION,
    rarity: "common",
    types: ["Enchantment"],
    graveyardPlayPermission: {
        actions: ["cast"],
        cardTypes: ["Instant", "Sorcery"],
        yourTurnOnly: true,
        additionalLife: 3,
    },
} satisfies CardDefinition);

const SPELL = "test-gy-life-bot-spell";
registerTokenDefinition({
    id: SPELL,
    name: SPELL,
    rarity: "common",
    manaCost: { R: 1 },
    types: ["Sorcery"],
    effects: [{ op: "gainLife", player: "controller", amount: 1 }],
} satisfies CardDefinition);

const LEGS = "test-gy-life-bot-legs";
registerTokenDefinition({
    id: LEGS,
    name: LEGS,
    rarity: "common",
    manaCost: { R: 1 },
    types: ["Sorcery"],
    additionalCosts: {
        oneOf: [
            { id: "life", label: "Pay 2 life", payLife: 2 },
            { id: "discard", label: "Discard a card", discard: { count: 1 } },
        ],
    },
    effects: [{ op: "gainLife", player: "controller", amount: 1 }],
} satisfies CardDefinition);

/** Castable for 4 life instead of its mana cost (CR 118.9). */
const LIFE_INSTEAD = "test-gy-life-bot-alternative";
registerTokenDefinition({
    id: LIFE_INSTEAD,
    name: LIFE_INSTEAD,
    rarity: "common",
    manaCost: { R: 5 },
    types: ["Sorcery"],
    alternativeCosts: [{ id: "life", description: "Pay 4 life", life: 4 }],
    effects: [{ op: "gainLife", player: "controller", amount: 1 }],
} satisfies CardDefinition);

const PAY_X = "test-gy-life-bot-pay-x";
registerTokenDefinition({
    id: PAY_X,
    name: PAY_X,
    rarity: "common",
    manaCost: { R: 1 },
    types: ["Sorcery"],
    additionalCosts: { payXLife: true },
    effects: [{ op: "gainLife", player: "controller", amount: 1 }],
} satisfies CardDefinition);

const mine = { ownerId: "p1", controllerId: "p1" } as const;

const position = (cardId: string, life = 20) =>
    makeState({
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        phase: "PRECOMBAT_MAIN",
        players: [
            makePlayer("p1", {
                life,
                manaPool: { R: 1 },
                battlefield: [
                    makeInstance(PERMISSION, { id: "source", ...mine }),
                ],
                graveyard: [
                    makeInstance(cardId, {
                        id: "spell",
                        zone: "graveyard",
                        ...mine,
                    }),
                ],
            }),
            makePlayer("p2"),
        ],
    });

const castsOf = (state: ReturnType<typeof position>) =>
    enumerateMoves(state, "p1").filter((m) => m.kind === "cast-spell");

describe("Bot — graveyard cast that costs life", () => {
    it("is enumerated once and paid in search", () => {
        const state = position(SPELL);
        const casts = castsOf(state);
        expect(casts).toHaveLength(1);
        const next = applyMoveForSearch(state, "p1", casts[0]!);
        // 20 − 3 for the permission, + 1 from the spell.
        expect(next.players[0].life).toBe(18);
    });

    it("is not enumerated when the life is short", () => {
        expect(castsOf(position(SPELL, 2))).toHaveLength(0);
    });

    it("charges the permission once beside the card's own chosen leg", () => {
        const state = position(LEGS);
        const casts = castsOf(state);
        expect(casts).toHaveLength(1);
        const next = applyMoveForSearch(state, "p1", casts[0]!);
        // 20 − (2 + 3), + 1 from the spell.
        expect(next.players[0].life).toBe(16);
    });

    it("caps a chosen X at the life the permission leaves (CR 119.4)", () => {
        const paid = castsOf(position(PAY_X, 5)).map((m) =>
            m.kind === "cast-spell" ? m.payLife : undefined
        );
        expect(paid.length).toBeGreaterThan(0);
        expect(Math.max(...paid.map((life) => life ?? 0))).toBe(5);
    });

    it("adds to a life paid instead of the mana cost (CR 118.9d)", () => {
        expect(castsOf(position(LIFE_INSTEAD, 6))).toHaveLength(0);
        const casts = castsOf(position(LIFE_INSTEAD, 7));
        expect(casts).toHaveLength(1);
        expect(casts[0]).toMatchObject({ payLife: 7 });
    });
});
