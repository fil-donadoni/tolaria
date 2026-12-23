// SNC (Streets of New Capenna) — colorless: the five Triomes (issue #689).
// Cycling is exercised end-to-end in convex/gre/__tests__/cycling.test.ts;
// these tests lock the `makeTriome` factory output for each card.

import { describe, it, expect } from "vitest";
import type { CardDefinition } from "../../../types";
import { getDefinition } from "../../../index";
import { getManaTapOptions } from "../../../../gre/constants";
import {
    makeInstance,
    makePlayer,
    makeState,
    resolveActivated,
} from "../../../__tests__/setup.helper";
import { beginApplyingStaticEffects } from "../../../../gre/state";
import {
    getEffectivePower,
    getEffectiveToughness,
} from "../../../../gre/layers";
import { projectPublicState } from "../../../../gameProjections";
import { preloadDefinitions } from "../../../registry";
import { resolveCardExport } from "../../../defineCard";
import { unlicensedHearse as hearseModuleExport } from "../colorless.cards";

const jetmirsGarden = getDefinition("26d40e03-6de4-4373-9fbf-04c1dd79e995");
const xandersLounge = getDefinition("54f449ff-4025-465e-9ec5-a5cf42c4c9d3");
const sparasHeadquarters = getDefinition(
    "7363f1fb-9af3-4212-921f-d59533faf0e5"
);
const ziatorasProvingGround = getDefinition(
    "75fdce80-e338-4a50-bdc6-786511feaeef"
);
const raffinesTower = getDefinition("a2c56479-4bee-4edb-80d7-4af010b7c793");

function expectTriome(
    card: CardDefinition,
    subtypes: string[],
    colors: string[]
) {
    expect(card.types).toEqual(["Land"]);
    expect(card.subtypes).toEqual(subtypes);
    expect(card.entersTapped).toBe(true);
    // CR 305.6 — no printed mana ability: each basic land type is an
    // intrinsic "{T}: Add" the engine offers as its own tap option, in
    // printed order (issue #5623).
    expect(card.activatedAbilities?.some((a) => !a.useStack)).toBe(false);
    expect(getManaTapOptions(makeInstance(card.id))).toEqual(
        colors.map((c) => ({ [c]: 1 }))
    );
    const cycling = card.activatedAbilities?.find((a) => a.id === "cycling");
    expect(cycling?.activateFromHand).toBe(true);
    expect(cycling?.cost.discardThis).toBe(true);
    expect(cycling?.cost.mana).toEqual({ generic: 3 });
}

describe("SNC Triomes (CR 702.29 Cycling, CR 305.6 nonbasic land)", () => {
    it("Jetmir's Garden — Mountain Forest Plains, taps R/G/W", () => {
        expectTriome(
            jetmirsGarden,
            ["Mountain", "Forest", "Plains"],
            ["R", "G", "W"]
        );
    });
    it("Xander's Lounge — Island Swamp Mountain, taps U/B/R", () => {
        expectTriome(
            xandersLounge,
            ["Island", "Swamp", "Mountain"],
            ["U", "B", "R"]
        );
    });
    it("Spara's Headquarters — Forest Plains Island, taps G/W/U", () => {
        expectTriome(
            sparasHeadquarters,
            ["Forest", "Plains", "Island"],
            ["G", "W", "U"]
        );
    });
    it("Ziatora's Proving Ground — Swamp Mountain Forest, taps B/R/G", () => {
        expectTriome(
            ziatorasProvingGround,
            ["Swamp", "Mountain", "Forest"],
            ["B", "R", "G"]
        );
    });
    it("Raffine's Tower — Plains Island Swamp, taps W/U/B", () => {
        expectTriome(
            raffinesTower,
            ["Plains", "Island", "Swamp"],
            ["W", "U", "B"]
        );
    });
});

// The PR head carries no `definition-index.json` row for the card (derived
// state is regenerated post-merge), so register the module's own definition.
preloadDefinitions([resolveCardExport(hearseModuleExport)!]);
const hearseDef = getDefinition("93ee60f7-31dd-4bc6-b71f-57a1a0d19d20");
const bears = getDefinition("ef5297cb-e763-4871-9cd3-0e2dbcc52095");

function hearseBoard() {
    const hearse = makeInstance(hearseDef.id, {
        id: "hearse",
        controllerId: "p1",
        ownerId: "p1",
    });
    const gy = ["a", "b", "c"].map((id) =>
        makeInstance(bears.id, {
            id,
            controllerId: "p2",
            ownerId: "p2",
            zone: "graveyard",
        })
    );
    const state = makeState({
        players: [
            makePlayer("p1", { battlefield: [hearse] }),
            makePlayer("p2", { graveyard: gy }),
        ],
    });
    beginApplyingStaticEffects(state, hearse);
    return { state, hearse };
}

describe("Unlicensed Hearse (CR 604.3, CR 607.2a, CR 301.7)", () => {
    it("exiles up to two cards and its P/T tracks the linked pile, as a creature", () => {
        const { state, hearse } = hearseBoard();
        resolveActivated(state, hearse, "unlicensed-hearse-exile", [
            { type: "graveyard-card", id: "a", playerId: "p2" },
            { type: "graveyard-card", id: "b", playerId: "p2" },
        ]);
        expect(state.players[1].exile.map((c) => c.id).sort()).toEqual([
            "a",
            "b",
        ]);
        // Crewed: the animation must not overwrite the CDA with a printed 0/0.
        resolveActivated(state, hearse, "unlicensed-hearse-crew", []);
        expect(hearse.types).toContain("Creature");
        expect(getEffectivePower(state, hearse)).toBe(2);
        expect(getEffectiveToughness(state, hearse)).toBe(2);
    });

    it("survives projectPublicState (wire format)", () => {
        const { state, hearse } = hearseBoard();
        resolveActivated(state, hearse, "unlicensed-hearse-exile", [
            { type: "graveyard-card", id: "c", playerId: "p2" },
        ]);
        resolveActivated(state, hearse, "unlicensed-hearse-crew", []);
        const projected = projectPublicState(state, 1, "p2");
        const slim = projected.players[0].battlefield.find(
            (c) => c.id === "hearse"
        )!;
        expect(getEffectivePower(projected, slim)).toBe(1);
    });
});
