// Issue #14671 — a card that can be cast from the graveyard by its OWN
// mechanism (retrace, CR 702.81a; an unscoped "you may cast this card from your
// graveyard", CR 601.3) while a graveyard play permission that charges a cost
// also covers it: the caster chooses which permission applies (CR 601.3,
// CR 601.2b). Only the chosen one is charged, and only its riders apply.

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
import { resolveTopOfStack, type GameState } from "../state";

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

/** "You may cast instant and sorcery spells from your graveyard by paying 3
 *  life in addition to their other costs." */
const LIFE_PERMISSION = define("test-gy-choice-life-permission", {
    types: ["Enchantment"],
    graveyardPlayPermission: {
        actions: ["cast"],
        cardTypes: ["Instant", "Sorcery"],
        yourTurnOnly: true,
        additionalLife: 3,
    },
});
/** "You may cast creature spells from your graveyard by foraging … that
 *  creature enters with a finality counter on it." */
const FORAGE_PERMISSION = define("test-gy-choice-forage-permission", {
    types: ["Enchantment"],
    graveyardPlayPermission: {
        actions: ["cast"],
        cardTypes: ["Creature"],
        additionalCost: "forage",
        entersWithCounter: "finality",
    },
});
/** CR 702.81a — retrace. */
const RETRACE_INSTANT = define("test-gy-choice-retrace-instant", {
    types: ["Instant"],
    manaCost: { R: 1 },
    staticAbilities: ["retrace"],
    effects: [{ op: "draw", player: "controller", count: 1 }],
});
/** Its own unscoped "you may cast this card from your graveyard". */
const OWN_PERMISSION_CREATURE = define("test-gy-choice-own-creature", {
    types: ["Creature"],
    manaCost: { G: 1 },
    power: 2,
    toughness: 2,
    castableFromOwnGraveyard: true,
});
const LAND = define("test-gy-choice-land", { types: ["Land"] });
const FOOD = define("test-gy-choice-food", {
    types: ["Artifact"],
    subtypes: ["Food"],
});

const mine = { ownerId: "p1", controllerId: "p1" } as const;

function retracePosition(opts: { land: boolean }): GameState {
    return makeState({
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        phase: "PRECOMBAT_MAIN",
        players: [
            makePlayer("p1", {
                life: 20,
                manaPool: { R: 1 },
                battlefield: [
                    makeInstance(LIFE_PERMISSION, { id: "source", ...mine }),
                ],
                hand: opts.land
                    ? [
                          makeInstance(LAND, {
                              id: "land",
                              zone: "hand",
                              ...mine,
                          }),
                      ]
                    : [],
                graveyard: [
                    makeInstance(RETRACE_INSTANT, {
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

function ownPermissionPosition(): GameState {
    return makeState({
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        phase: "PRECOMBAT_MAIN",
        players: [
            makePlayer("p1", {
                manaPool: { G: 1 },
                battlefield: [
                    makeInstance(FORAGE_PERMISSION, { id: "source", ...mine }),
                    makeInstance(FOOD, { id: "food", ...mine }),
                ],
                graveyard: [
                    makeInstance(OWN_PERMISSION_CREATURE, {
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

const wire = (state: GameState) =>
    projectPublicState(state, 1, "p1").players[0].graveyard.find(
        (c) => c.id === "spell"
    )!;

async function cast(
    state: GameState,
    args: { viaGraveyardPermission?: boolean; additionalCostLegId?: string }
): Promise<GameState> {
    const harness = makeMutationCtx("p1", [gameStateSeed(state)]);
    await runMutation(
        announceCast as unknown as Handler<never, void>,
        harness.ctx,
        {
            gameId: "game-1" as Id<"games">,
            playerId: "p1",
            cardInstanceId: "spell",
            ...args,
        } as never
    );
    return harness.state();
}

describe("retrace beside a permission that charges life (CR 702.81a, CR 601.2b)", () => {
    it("WIRE — the affordance offers both, and names the permission's charge", () => {
        const spell = wire(retracePosition({ land: true }));
        expect(spell.legalActions).toContain("cast");
        expect(spell.castPermissionChoice).toEqual({ additionalLife: 3 });
    });

    it("by default the cast is the retrace cast: a land, no life", async () => {
        const [p1] = (await cast(retracePosition({ land: true }), {})).players;
        expect(p1.life).toBe(20);
        expect(p1.hand).toHaveLength(0);
        expect(p1.graveyard.map((c) => c.id)).toEqual(["land"]);
    });

    it("announced under the permission: the life, no land", async () => {
        const [p1] = (
            await cast(retracePosition({ land: true }), {
                viaGraveyardPermission: true,
            })
        ).players;
        expect(p1.life).toBe(17);
        expect(p1.hand.map((c) => c.id)).toEqual(["land"]);
    });

    it("the announced choice does not outlive the cast", async () => {
        const state = await cast(retracePosition({ land: true }), {
            viaGraveyardPermission: true,
        });
        expect(state.stack[0]?.castUnderGraveyardPermission).toBeUndefined();
    });

    it("with no land to discard only the permission's cast is open", async () => {
        const state = retracePosition({ land: false });
        const spell = wire(state);
        expect(spell.legalActions).toContain("cast");
        expect(spell.castPermissionChoice).toEqual({
            additionalLife: 3,
            ownCastUnavailable: true,
        });
        await expect(cast(state, {})).rejects.toThrow();
        const after = await cast(state, { viaGraveyardPermission: true });
        expect(after.players[0].life).toBe(17);
        expect(after.stack.map((s) => s.id)).toEqual(["spell"]);
    });
});

describe("a card's own graveyard permission beside a forage permission (CR 601.3)", () => {
    it("WIRE — the affordance names the forage", () => {
        expect(wire(ownPermissionPosition()).castPermissionChoice).toEqual({
            forage: true,
        });
    });

    it("by default its own permission: no forage, no finality counter", async () => {
        const state = await cast(ownPermissionPosition(), {});
        expect(state.players[0].battlefield.map((c) => c.id)).toContain("food");
        resolveTopOfStack(state);
        const creature = state.players[0].battlefield.find(
            (c) => c.id === "spell"
        );
        expect(creature?.counters?.finality).toBeUndefined();
    });

    it("announced under the permission: the forage and its finality rider", async () => {
        const state = await cast(ownPermissionPosition(), {
            viaGraveyardPermission: true,
            additionalCostLegId: "forage-sacrifice",
        });
        expect(state.players[0].battlefield.map((c) => c.id)).not.toContain(
            "food"
        );
        resolveTopOfStack(state);
        const creature = state.players[0].battlefield.find(
            (c) => c.id === "spell"
        );
        expect(creature?.counters?.finality).toBe(1);
    });
});

describe("the announcement chooses nothing elsewhere (fail closed)", () => {
    it("is refused for a card no charging permission covers", async () => {
        const state = retracePosition({ land: true });
        state.players[0].battlefield = [];
        expect(wire(state).castPermissionChoice).toBeUndefined();
        await expect(
            cast(state, { viaGraveyardPermission: true })
        ).rejects.toThrow();
    });
});
