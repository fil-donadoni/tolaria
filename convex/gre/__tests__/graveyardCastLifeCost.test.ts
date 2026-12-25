// "During your turn, you may cast instant and sorcery spells from your
// graveyard by paying N life in addition to their other costs" (CR 601.3,
// CR 601.2b, CR 119.4): the continuous graveyard play permission that charges
// life, through the legality gate, the wire, `announceCast` and the Bot.

import { describe, expect, it } from "vitest";
import { registerTokenDefinition } from "../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import type { CardDefinition } from "../../cards/types";
import { announceCast } from "../../game";
import { projectPublicState } from "../../gameProjections";
import {
    gameStateSeed,
    makeMutationCtx,
    runMutation,
    type Handler,
} from "../../__tests__/gameMutationHarness.fixture";
import type { Id } from "../../_generated/dataModel";
import { withPermissionCosts } from "../graveyardPermissionCost";
import type { GameState } from "../state";

const define = (
    id: string,
    def: Omit<CardDefinition, "id" | "name" | "rarity">
): string => {
    registerTokenDefinition({
        id,
        name: id,
        rarity: "common",
        ...def,
    } as CardDefinition);
    return id;
};

const PERMISSION = define("test-gy-life-permission", {
    types: ["Enchantment"],
    graveyardPlayPermission: {
        actions: ["cast"],
        cardTypes: ["Instant", "Sorcery"],
        yourTurnOnly: true,
        additionalLife: 3,
    },
});
const INSTANT = define("test-gy-life-instant", {
    types: ["Instant"],
    manaCost: { R: 1 },
    effects: [{ op: "draw", player: "controller", count: 1 }],
});
const CREATURE = define("test-gy-life-creature", {
    types: ["Creature"],
    manaCost: { R: 1 },
    power: 1,
    toughness: 1,
});
/** An additional cost of its own: the two add up (CR 601.2f). */
const OWN_LIFE = define("test-gy-life-own-life", {
    types: ["Sorcery"],
    manaCost: { R: 1 },
    additionalCosts: { payLife: 2 },
    effects: [{ op: "draw", player: "controller", count: 1 }],
});
/** A caster-chosen disjunction, one leg of which pays life. */
const LEGS = define("test-gy-life-legs", {
    types: ["Sorcery"],
    manaCost: { R: 1 },
    additionalCosts: {
        oneOf: [
            { id: "discard", label: "Discard a card", discard: { count: 1 } },
            { id: "life", label: "Pay 2 life", payLife: 2 },
        ],
    },
    effects: [{ op: "draw", player: "controller", count: 1 }],
});

/** Castable for 4 life instead of its mana cost (CR 118.9). */
const LIFE_INSTEAD = define("test-gy-life-alternative", {
    types: ["Sorcery"],
    manaCost: { R: 5 },
    alternativeCosts: [{ id: "life", description: "Pay 4 life", life: 4 }],
    effects: [{ op: "draw", player: "controller", count: 1 }],
});

/** "As an additional cost to cast this spell, pay X life." */
const PAY_X = define("test-gy-life-pay-x", {
    types: ["Sorcery"],
    manaCost: { R: 1 },
    additionalCosts: { payXLife: true },
    effects: [{ op: "draw", player: "controller", count: 1 }],
});

function position(
    cardId: string,
    opts: { life?: number; active?: string; hand?: number } = {}
): GameState {
    const mine = { ownerId: "p1", controllerId: "p1" } as const;
    return makeState({
        activePlayerId: opts.active ?? "p1",
        priorityPlayerId: "p1",
        phase: "PRECOMBAT_MAIN",
        players: [
            makePlayer("p1", {
                life: opts.life ?? 20,
                manaPool: { R: 1 },
                battlefield: [
                    makeInstance(PERMISSION, { id: "source", ...mine }),
                ],
                hand: Array.from({ length: opts.hand ?? 0 }, (_, i) =>
                    makeInstance(CREATURE, {
                        id: `hand-${i}`,
                        zone: "hand",
                        ...mine,
                    })
                ),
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
}

/** The affordance the client reads: licensed from this zone AND payable. */
const castable = (state: GameState) =>
    projectPublicState(
        state,
        1,
        "p1"
    ).players[0].graveyard[0].legalActions?.includes("cast") ?? false;

async function cast(
    state: GameState,
    legId?: string,
    alternativeCostId?: string,
    chosenX?: number
): Promise<GameState> {
    const harness = makeMutationCtx("p1", [gameStateSeed(state)]);
    await runMutation(
        announceCast as unknown as Handler<never, void>,
        harness.ctx,
        {
            gameId: "game-1" as Id<"games">,
            playerId: "p1",
            cardInstanceId: "spell",
            ...(legId ? { additionalCostLegId: legId } : {}),
            ...(alternativeCostId ? { alternativeCostId } : {}),
            ...(chosenX !== undefined ? { chosenX } : {}),
        } as never
    );
    return harness.state();
}

describe("graveyard cast that costs life (CR 601.2b, CR 119.4)", () => {
    it("covers the named types, on its controller's turn only", () => {
        expect(castable(position(INSTANT))).toBe(true);
        expect(castable(position(CREATURE))).toBe(false);
        expect(castable(position(INSTANT, { active: "p2" }))).toBe(false);
    });

    it("needs the life to pay it, down to exactly 0 (CR 119.4)", () => {
        expect(castable(position(INSTANT, { life: 3 }))).toBe(true);
        expect(castable(position(INSTANT, { life: 2 }))).toBe(false);
    });

    it("charges the life beside the mana", async () => {
        const [p1] = (await cast(position(INSTANT))).players;
        expect(p1.life).toBe(17);
        expect(p1.manaPool.R ?? 0).toBe(0);
        expect(p1.graveyard).toHaveLength(0);
    });

    it("adds to the card's own life cost (CR 601.2f)", async () => {
        expect(castable(position(OWN_LIFE, { life: 4 }))).toBe(false);
        expect((await cast(position(OWN_LIFE))).players[0].life).toBe(15);
    });

    it("adds to whichever leg of the card's own choice is paid", async () => {
        const state = position(LEGS, { hand: 1 });
        expect((await cast(state, "life")).players[0].life).toBe(15);
        const discarded = (await cast(state, "discard")).players[0];
        expect(discarded.life).toBe(17);
        expect(discarded.hand).toHaveLength(0);
    });

    it("adds to a life paid instead of the mana cost (CR 118.9d)", async () => {
        const after = await cast(position(LIFE_INSTEAD), undefined, "life");
        expect(after.players[0].life).toBe(13);
        await expect(
            cast(position(LIFE_INSTEAD, { life: 6 }), undefined, "life")
        ).rejects.toThrow();
        expect(castable(position(LIFE_INSTEAD, { life: 7 }))).toBe(true);
        expect(castable(position(LIFE_INSTEAD, { life: 6 }))).toBe(false);
    });

    it("adds to a chosen X life: one payment, one life total (CR 119.4)", async () => {
        const withX = (x: number) =>
            cast(position(PAY_X, { life: 4 }), undefined, undefined, x);
        expect((await withX(1)).players[0].life).toBe(0);
        await expect(withX(2)).rejects.toThrow(/more life than you have/);
    });

    it("a permission that charges nothing is used first", () => {
        const state = position(INSTANT, { life: 1 });
        state.graveyardPlayPermissionThisTurn = [
            { playerId: "p1", sourceId: "will", actions: ["cast"] },
        ];
        expect(castable(state)).toBe(true);
    });

    it("leaves a card in another zone alone", () => {
        const state = position(INSTANT);
        const card = state.players[0].graveyard.pop()!;
        state.players[0].hand.push({ ...card, zone: "hand" });
        const def = { additionalCosts: undefined } as CardDefinition;
        expect(withPermissionCosts(state, "p1", card, def)).toBe(def);
    });

    it("WIRE — the affordance names the life it charges", () => {
        const spell = projectPublicState(position(INSTANT), 1, "p1").players[0]
            .graveyard[0];
        expect(spell.legalActions).toContain("cast");
        expect(spell.castAdditionalLife).toBe(3);
    });
});
