// The Bot is offered, out of its graveyard, exactly the faces a permission
// covers (CR 601.3e), each paying that permission's own cost in search.

import { describe, expect, it } from "vitest";
import { getCardByName, registerTokenDefinition } from "../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import type { CardDefinition } from "../../cards/types";
import { adventureCastAltCostId } from "../adventure";
import { applyMoveForSearch } from "../applyMove";
import { enumerateMoves } from "../moves";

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

const FOOD = define("test-gy-face-bot-food", {
    types: ["Artifact"],
    subtypes: ["Food"],
});
const FORAGE = define("test-gy-face-bot-forage", {
    types: ["Enchantment"],
    graveyardPlayPermission: {
        actions: ["cast"],
        cardTypes: ["Creature"],
        additionalCost: "forage",
        entersWithCounter: "finality",
    },
});
const LIFE = define("test-gy-face-bot-life", {
    types: ["Enchantment"],
    graveyardPlayPermission: {
        actions: ["cast"],
        cardTypes: ["Instant", "Sorcery"],
        additionalLife: 1,
    },
});

const giant = getCardByName("Bonecrusher Giant")!;
const STOMP = adventureCastAltCostId(giant);
const nantuko = getCardByName("Springheart Nantuko")!;
const mine = { ownerId: "p1", controllerId: "p1" } as const;

const position = (
    cardId: string,
    permissions: string[],
    { food = true } = {}
) =>
    makeState({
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
                    ...(food
                        ? [makeInstance(FOOD, { id: "food", ...mine })]
                        : []),
                    makeInstance(giant.id, { id: "host", ...mine }),
                    ...permissions.map((id) =>
                        makeInstance(id, { id, ...mine })
                    ),
                ],
            }),
            makePlayer("p2"),
        ],
    });

const castsOf = (state: ReturnType<typeof position>) =>
    enumerateMoves(state, "p1").flatMap((m) =>
        m.kind === "cast-spell" && m.cardInstanceId === "card" ? [m] : []
    );
const facesOf = (state: ReturnType<typeof position>) => [
    ...new Set(castsOf(state).map((m) => m.alternativeCostId)),
];

describe("Bot — a graveyard permission covers the face being cast", () => {
    it("forages for the creature face, never the Adventure or the Aura", () => {
        expect(facesOf(position(giant.id, [FORAGE]))).toEqual([undefined]);
        expect(facesOf(position(nantuko.id, [FORAGE]))).toEqual([undefined]);

        const state = position(giant.id, [FORAGE]);
        const next = applyMoveForSearch(state, "p1", castsOf(state)[0]!);
        const ids = next.players[0].battlefield.map((c) => c.id);
        expect(ids).toContain("card");
        expect(ids).not.toContain("food");
    });

    it("pays life for the Adventure, never the creature face", () => {
        const state = position(giant.id, [LIFE]);
        expect(facesOf(state)).toEqual([STOMP]);
        const atFace = castsOf(state).find((m) =>
            m.targets.some((t) => t.id === "p2")
        )!;
        const next = applyMoveForSearch(state, "p1", atFace);
        expect(next.players[0].life).toBe(19);
        expect(next.players[1].life).toBe(18);
    });

    it("prices each face by its own permission", () => {
        const both = position(giant.id, [FORAGE, LIFE]);
        for (const move of castsOf(both))
            expect(
                [move.additionalCostLegId, move.payLife],
                `${move.alternativeCostId}`
            ).toEqual(
                move.alternativeCostId === STOMP
                    ? [undefined, 1]
                    : ["forage-sacrifice", undefined]
            );
        expect(facesOf(both)).toHaveLength(2);
        // No payable forage: the Adventure is still there.
        expect(
            facesOf(position(giant.id, [FORAGE, LIFE], { food: false }))
        ).toEqual([STOMP]);
    });
});
