// Full path (GRE → wire projection → client picker → game.ts) for a graveyard
// play permission that covers one face of a card (CR 601.3e): the spell being
// cast is what the permission is asked of, never the card in the graveyard.
import { describe, expect, it } from "vitest";
import { announceCast, autoTapForPayment, selectTarget } from "@convex/game";
import {
    getCardByName,
    getDefinition,
    registerTokenDefinition,
} from "@convex/cards";
import type { CardDefinition } from "@convex/cards/types";
import { projectPublicState } from "@convex/gameProjections";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "@convex/cards/__tests__/setup.helper";
import { adventureCastAltCostId } from "@convex/gre/adventure";
import { parkedCastFaceId } from "@convex/gre/castMode";
import { MORPH_CAST_ALT_COST_ID } from "@convex/gre/morph";
import { getLegalActions } from "@convex/gre/rules";
import { splitCastAltCostId } from "@convex/gre/splitCast";
import { resolveTopOfStack, type GameState } from "@convex/gre/state";
import type { Id } from "@convex/_generated/dataModel";
import {
    gameStateSeed,
    makeMutationCtx,
    runMutation,
    type Handler,
} from "@convex/__tests__/gameMutationHarness.fixture";
import { affordableAltCostsForCard } from "../card-utils";
import type { CardInstance, Player } from "~/types/game";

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

const FOOD = define("test-gy-face-food", {
    types: ["Artifact"],
    subtypes: ["Food"],
});
/** "You may cast creature spells from your graveyard by foraging …" */
const FORAGE = define("test-gy-face-forage", {
    types: ["Enchantment"],
    graveyardPlayPermission: {
        actions: ["cast"],
        cardTypes: ["Creature"],
        additionalCost: "forage",
        entersWithCounter: "finality",
    },
});
/** "… instant and sorcery spells from your graveyard by paying 1 life …" */
const LIFE = define("test-gy-face-life", {
    types: ["Enchantment"],
    graveyardPlayPermission: {
        actions: ["cast"],
        cardTypes: ["Instant", "Sorcery"],
        additionalLife: 1,
    },
});
/** Castable face down as a 2/2 creature spell (CR 702.37c), or as itself. */
const MORPH_ARTIFACT = define("test-gy-face-morph", {
    types: ["Artifact"],
    manaCost: { X: 1 },
    morph: { X: 1 },
});

const giant = getCardByName("Bonecrusher Giant")!;
const STOMP = adventureCastAltCostId(giant);
const nantuko = getCardByName("Springheart Nantuko")!;

const mine = { ownerId: "p1", controllerId: "p1" } as const;

function board(cardId: string, ...permissions: string[]): GameState {
    return makeState({
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        phase: "PRECOMBAT_MAIN",
        players: [
            makePlayer("p1", {
                manaPool: { R: 5, G: 5 },
                graveyard: [
                    makeInstance(cardId, {
                        id: "card",
                        zone: "graveyard",
                        ...mine,
                    }),
                ],
                battlefield: [
                    makeInstance(FOOD, { id: "food", ...mine }),
                    // A creature on the battlefield is a legal bestow host.
                    makeInstance(giant.id, { id: "host", ...mine }),
                    ...permissions.map((id) =>
                        makeInstance(id, { id, ...mine })
                    ),
                ],
            }),
            makePlayer("p2"),
        ],
    });
}

const graveCard = (state: GameState) => state.players[0].graveyard[0]!;

/** What the client offers: the printed cast, and each alternative row. */
function offered(state: GameState) {
    const players = projectPublicState(state, 1, "p1")
        .players as unknown as Player[];
    const card = players[0]!.graveyard[0] as CardInstance;
    const castable = card.legalActions?.includes("cast") ?? false;
    return {
        printed: castable && !card.printedCostCastUnavailable,
        options: castable
            ? affordableAltCostsForCard(card, "p1", players, "p1").map(
                  (alt) => alt.id
              )
            : [],
    };
}

async function cast(
    state: GameState,
    announcement: {
        alternativeCostId?: string;
        additionalCostLegId?: string;
        target?: string;
    }
): Promise<GameState> {
    const { target, ...choices } = announcement;
    const harness = makeMutationCtx("p1", [gameStateSeed(state)]);
    const who = { gameId: "game-1" as Id<"games">, playerId: "p1" };
    await runMutation(
        announceCast as unknown as Handler<never, void>,
        harness.ctx,
        { ...who, cardInstanceId: "card", ...choices } as never
    );
    if (target !== undefined)
        await runMutation(
            selectTarget as unknown as Handler<never, void>,
            harness.ctx,
            { ...who, targetType: "player", targetId: target } as never
        );
    return harness.state();
}

const FORAGED = { additionalCostLegId: "forage-sacrifice" };

describe("a creature-spell permission that charges a forage (CR 601.3e)", () => {
    it("casts an adventurer card as its creature face", async () => {
        const state = board(giant.id, FORAGE);
        expect(offered(state)).toEqual({ printed: true, options: [] });

        const after = await cast(state, FORAGED);
        const ids = () => after.players[0].battlefield.map((c) => c.id);
        expect(ids()).not.toContain("food");
        resolveTopOfStack(after);
        const entered = after.players[0].battlefield.find(
            (c) => c.id === "card"
        );
        expect(entered?.counters?.finality).toBe(1);
    });

    it("refuses its Adventure (CR 716.3a)", async () => {
        await expect(
            cast(board(giant.id, FORAGE), {
                alternativeCostId: STOMP,
                ...FORAGED,
            })
        ).rejects.toThrow(/601\.3e/);
    });

    it("casts a bestow card as a creature spell, never bestowed (CR 702.103d)", async () => {
        const state = board(nantuko.id, FORAGE);
        expect(offered(state)).toEqual({ printed: true, options: [] });
        const after = await cast(state, FORAGED);
        expect(after.stack.map((s) => s.id)).toEqual(["card"]);

        await expect(
            cast(state, { alternativeCostId: "bestow", ...FORAGED })
        ).rejects.toThrow(/601\.3e/);
    });
});

describe("an instant-and-sorcery permission that charges life (CR 601.3e)", () => {
    it("casts the Adventure for the life, not the creature face", async () => {
        const state = board(giant.id, LIFE);
        expect(offered(state)).toEqual({ printed: false, options: [STOMP] });

        const after = await cast(state, {
            alternativeCostId: STOMP,
            target: "p2",
        });
        expect(after.stack.map((s) => s.id)).toEqual(["card"]);
        expect(after.players[0].life).toBe(19);
        await expect(cast(state, {})).rejects.toThrow(/601\.3e/);
    });

    it("is not castable when only the uncovered face is payable", () => {
        const state = board(giant.id, LIFE);
        expect(
            getLegalActions(state, state.players[0], graveCard(state))
        ).toContain("cast");
        state.players[0].life = 0;
        expect(
            getLegalActions(state, state.players[0], graveCard(state))
        ).not.toContain("cast");
        expect(offered(state)).toEqual({ printed: false, options: [] });
    });
});

describe("two permissions, one face each", () => {
    it("each cast pays the permission that covers it", async () => {
        const state = board(giant.id, FORAGE, LIFE);
        expect(offered(state)).toEqual({ printed: true, options: [STOMP] });

        const creature = (await cast(state, FORAGED)).players[0];
        expect(creature.life).toBe(20);
        expect(creature.battlefield.map((c) => c.id)).not.toContain("food");

        const adventure = (
            await cast(state, { alternativeCostId: STOMP, target: "p2" })
        ).players[0];
        expect(adventure.life).toBe(19);
        expect(adventure.battlefield.map((c) => c.id)).toContain("food");
    });
});

describe("a cast parked for its mana", () => {
    // CR 601.3e — the payment commits under the permission that was announced:
    // the forage permission's finality rider is not the Adventure's.
    it("commits the Adventure under the permission that covers it", async () => {
        const state = board(giant.id, FORAGE, LIFE);
        state.players[0].manaPool = {};
        const mountain = getCardByName("Mountain")!.id;
        for (const id of ["m1", "m2"])
            state.players[0].battlefield.push(
                makeInstance(mountain, { id, ...mine })
            );
        const parked = await cast(state, {
            alternativeCostId: STOMP,
            target: "p2",
        });
        expect(parked.pendingCast).toBeDefined();

        const harness = makeMutationCtx("p1", [gameStateSeed(parked)]);
        await runMutation(
            autoTapForPayment as unknown as Handler<never, void>,
            harness.ctx,
            { gameId: "game-1" as Id<"games">, playerId: "p1" } as never
        );
        const after = harness.state();
        expect(after.stack.map((s) => s.id)).toEqual(["card"]);
        expect(after.stack[0]!.entryCounterRiders).toBeUndefined();
        expect(after.players[0].life).toBe(19);
    });
});

describe("a noncreature card with morph (CR 601.3e, CR 702.37c)", () => {
    it("is offered and cast face down only", async () => {
        const state = board(MORPH_ARTIFACT, FORAGE);
        expect(offered(state)).toEqual({
            printed: false,
            options: [MORPH_CAST_ALT_COST_ID],
        });
        const after = await cast(state, {
            ...FORAGED,
            alternativeCostId: MORPH_CAST_ALT_COST_ID,
        });
        expect(after.stack.map((s) => s.id)).toEqual(["card"]);
        await expect(cast(state, FORAGED)).rejects.toThrow(/601\.3e/);
    });
});

describe("which spell a parked cast is of (CR 601.3e)", () => {
    const split = getCardByName("Fire // Ice")!;
    const morph = getDefinition(MORPH_ARTIFACT);
    it.each([
        ["bestow", nantuko, { bestowed: true }, nantuko.bestow!.id],
        ["morph", morph, { morphed: true }, MORPH_CAST_ALT_COST_ID],
        [
            "a split half",
            split,
            { castAsSplitHalf: "right" as const },
            splitCastAltCostId(split, "right"),
        ],
        ["the printed cast", nantuko, {}, undefined],
    ])("%s", (_mode, def, markers, id) => {
        expect(parkedCastFaceId(def, markers)).toBe(id);
    });
});
