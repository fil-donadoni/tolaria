// Issue #14671 — the Bot reaches both casts of a graveyard card that its own
// mechanism (retrace, CR 702.81a; its own "you may cast this card from your
// graveyard", CR 601.3) and a charging graveyard play permission both allow
// (CR 601.2b): one Move per choice, each paid in search the way the executor
// announces it.

import { describe, expect, it } from "vitest";
import { registerTokenDefinition } from "../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import type { CardDefinition } from "../../cards/types";
import { applyMoveForSearch } from "../applyMove";
import { enumerateMoves, type Move } from "../moves";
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

const LIFE_PERMISSION = define("test-gy-choice-bot-life-permission", {
    types: ["Enchantment"],
    graveyardPlayPermission: {
        actions: ["cast"],
        cardTypes: ["Instant", "Sorcery"],
        yourTurnOnly: true,
        additionalLife: 3,
    },
});
const FORAGE_PERMISSION = define("test-gy-choice-bot-forage-permission", {
    types: ["Enchantment"],
    graveyardPlayPermission: {
        actions: ["cast"],
        cardTypes: ["Creature"],
        additionalCost: "forage",
        entersWithCounter: "finality",
    },
});
const RETRACE_SORCERY = define("test-gy-choice-bot-retrace", {
    types: ["Sorcery"],
    manaCost: { R: 1 },
    staticAbilities: ["retrace"],
    effects: [{ op: "gainLife", player: "controller", amount: 1 }],
});
const OWN_PERMISSION_CREATURE = define("test-gy-choice-bot-own-creature", {
    types: ["Creature"],
    manaCost: { G: 1 },
    power: 2,
    toughness: 2,
    castableFromOwnGraveyard: true,
});
const LAND = define("test-gy-choice-bot-land", { types: ["Land"] });
const FOOD = define("test-gy-choice-bot-food", {
    types: ["Artifact"],
    subtypes: ["Food"],
});

const mine = { ownerId: "p1", controllerId: "p1" } as const;

function retracePosition(land: boolean): GameState {
    return makeState({
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        phase: "PRECOMBAT_MAIN",
        players: [
            makePlayer("p1", {
                manaPool: { R: 1 },
                battlefield: [
                    makeInstance(LIFE_PERMISSION, { id: "source", ...mine }),
                ],
                hand: land
                    ? [
                          makeInstance(LAND, {
                              id: "land",
                              zone: "hand",
                              ...mine,
                          }),
                      ]
                    : [],
                graveyard: [
                    makeInstance(RETRACE_SORCERY, {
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

type Cast = Extract<Move, { kind: "cast-spell" }>;
const castsOf = (state: GameState): Cast[] =>
    enumerateMoves(state, "p1").filter(
        (m): m is Cast =>
            m.kind === "cast-spell" && m.cardInstanceId === "spell"
    );

describe("Bot — retrace beside a permission that charges life (CR 702.81a, CR 601.2b)", () => {
    it("offers both casts, and pays each as announced", () => {
        const state = retracePosition(true);
        const casts = castsOf(state);
        const own = casts.filter((m) => !m.viaGraveyardPermission);
        const permission = casts.filter((m) => m.viaGraveyardPermission);
        expect(own).toHaveLength(1);
        expect(permission).toHaveLength(1);

        const retraced = applyMoveForSearch(state, "p1", own[0]!).players[0];
        expect(retraced.life).toBe(21);
        expect(retraced.hand).toHaveLength(0);

        const permitted = applyMoveForSearch(state, "p1", permission[0]!)
            .players[0];
        // 20 − 3 for the permission, + 1 from the spell; the land is kept.
        expect(permitted.life).toBe(18);
        expect(permitted.hand.map((c) => c.id)).toEqual(["land"]);
    });

    it("with no land, offers the permission's cast alone", () => {
        const casts = castsOf(retracePosition(false));
        expect(casts).toHaveLength(1);
        expect(casts[0]!.viaGraveyardPermission).toBe(true);
    });

    it("enumeration leaves the card un-stamped", () => {
        const state = retracePosition(true);
        castsOf(state);
        expect(
            state.players[0].graveyard[0]!.castUnderGraveyardPermission
        ).toBeUndefined();
    });
});

describe("Bot — its own graveyard permission beside a forage permission (CR 601.3)", () => {
    it("the permission's cast forages and carries its finality rider", () => {
        const state = ownPermissionPosition();
        const casts = castsOf(state);
        expect(casts.some((m) => !m.viaGraveyardPermission)).toBe(true);
        const permission = casts.find((m) => m.viaGraveyardPermission);
        expect(permission).toBeDefined();
        const next = applyMoveForSearch(state, "p1", permission!).players[0];
        expect(next.battlefield.map((c) => c.id)).not.toContain("food");
        const creature = next.battlefield.find((c) => c.id === "spell");
        expect(creature?.counters?.finality).toBe(1);
    });
});
