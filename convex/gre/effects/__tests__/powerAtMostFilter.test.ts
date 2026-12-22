// `EffectCardFilter.powerAtMost`, the quality of "a creature card with power 2
// or less" (CR 208.1). Two readers, one bound:
//
//  1. LIBRARY — a filtered `lookDistribute` window keeps only the creature
//     cards whose power there is at most the ceiling, through the real
//     `getLibraryCards` reader and `resolveTopOfStack`. A card whose power is
//     set by a characteristic-defining ability (CR 208.2a) has no value the
//     reader computes off the battlefield, so it is never eligible.
//  2. BATTLEFIELD — a battlefield count propagates the bound onto
//     `PermanentFilter.powerAtMost`, which reads the EFFECTIVE power.
//  3. GRAVEYARD — the same bound over a graveyard count.
//  4. VALIDATOR — a non-negative integer literal only.

import { describe, it, expect } from "vitest";
import type { EffectOp } from "../../../cards/types";
import { registerTokenDefinition } from "../../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../../cards/__tests__/setup.helper";
import { resolveTopOfStack } from "../../state";
import { validateEffectScript, type EffectScriptHost } from "../validate";

const creature = (id: string, power: number) => {
    registerTokenDefinition({
        id,
        name: id,
        rarity: "common",
        manaCost: { G: 1 },
        types: ["Creature"],
        power,
        toughness: 1,
    });
    return id;
};
const POWER_1 = creature("test-powerAtMost-p1", 1);
const POWER_2 = creature("test-powerAtMost-p2", 2);
const POWER_3 = creature("test-powerAtMost-p3", 3);
// CR 208.2a — printed 0/0, the real value set by a CDA ("equal to the number
// of creature cards in all graveyards").
const CDA_ID = "test-powerAtMost-cda";
registerTokenDefinition({
    id: CDA_ID,
    name: CDA_ID,
    rarity: "common",
    manaCost: { G: 1 },
    types: ["Creature"],
    power: 0,
    toughness: 0,
    compiledStaticEffects: [
        {
            kind: "pt-cda",
            appliesTo: "self",
            count: { kind: "graveyard-cards", types: ["Creature"] },
            toughnessPlus: 1,
        },
    ],
});
const SORCERY_ID = "test-powerAtMost-sorcery";
registerTokenDefinition({
    id: SORCERY_ID,
    name: SORCERY_ID,
    rarity: "common",
    manaCost: { U: 1 },
    types: ["Sorcery"],
    effects: [],
});

const register = (id: string, effects: EffectOp[]) => {
    registerTokenDefinition({
        id,
        name: id,
        rarity: "common",
        manaCost: { W: 1 },
        types: ["Sorcery"],
        effects,
    });
    return id;
};

describe("EffectCardFilter.powerAtMost — a looked-at window (CR 208.1)", () => {
    it("keeps only the creature cards with power at most the ceiling", () => {
        const id = register("test-powerAtMost-look", [
            {
                op: "lookDistribute",
                keepTo: "hand",
                player: "controller",
                look: 5,
                take: 1,
                filter: { type: "Creature", powerAtMost: 2 },
                optional: true,
                reveal: "kept",
                randomBottom: true,
            },
        ]);
        const library = [
            ["c3", POWER_3],
            ["c2", POWER_2],
            ["cda", CDA_ID],
            ["s", SORCERY_ID],
            ["c1", POWER_1],
        ].map(([cid, def]) =>
            makeInstance(def!, {
                id: cid!,
                controllerId: "p1",
                ownerId: "p1",
                zone: "library",
            })
        );
        const state = makeState({
            players: [makePlayer("p1", { library }), makePlayer("p2")],
        });
        pushSpell(state, id, "p1");
        expect(resolveTopOfStack(state)).toBeNull();
        const head = state.pendingChoices![0]!;
        expect(head.candidateIds).toEqual(["c3", "c2", "cda", "s", "c1"]);
        expect(head.eligibleIds).toEqual(["c2", "c1"]);
    });
});

describe("EffectCardFilter.powerAtMost — a battlefield count (CR 613.4)", () => {
    it("counts the creatures whose effective power is at most the ceiling", () => {
        // Gain 1 life per creature you control with power 2 or less.
        const id = register("test-powerAtMost-battlefield", [
            {
                op: "gainLife",
                player: "controller",
                amount: {
                    count: {
                        zone: "battlefield",
                        controller: "controller",
                        filter: { type: "Creature", powerAtMost: 2 },
                    },
                },
            } as unknown as EffectOp,
        ]);
        const battlefield = [
            ["b1", POWER_1],
            ["b2", POWER_2],
            ["b3", POWER_3],
        ].map(([cid, def]) =>
            makeInstance(def!, {
                id: cid!,
                controllerId: "p1",
                ownerId: "p1",
                zone: "battlefield",
            })
        );
        const state = makeState({
            players: [makePlayer("p1", { battlefield }), makePlayer("p2")],
        });
        const before = state.players[0]!.life;
        pushSpell(state, id, "p1");
        resolveTopOfStack(state);
        expect(state.players[0]!.life - before).toBe(2);
    });
});

describe("EffectCardFilter.powerAtMost — a graveyard count (CR 208.1)", () => {
    it("counts the cards whose power there is at most the ceiling", () => {
        const id = register("test-powerAtMost-graveyard", [
            {
                op: "gainLife",
                player: "controller",
                amount: {
                    count: {
                        zone: "graveyard",
                        controller: "controller",
                        filter: { type: "Creature", powerAtMost: 2 },
                    },
                },
            } as unknown as EffectOp,
        ]);
        const graveyard = [
            ["g1", POWER_1],
            ["g3", POWER_3],
            ["gcda", CDA_ID],
            ["gs", SORCERY_ID],
        ].map(([cid, def]) =>
            makeInstance(def!, {
                id: cid!,
                controllerId: "p1",
                ownerId: "p1",
                zone: "graveyard",
            })
        );
        const state = makeState({
            players: [makePlayer("p1", { graveyard }), makePlayer("p2")],
        });
        const before = state.players[0]!.life;
        pushSpell(state, id, "p1");
        resolveTopOfStack(state);
        expect(state.players[0]!.life - before).toBe(1);
    });
});

describe("EffectCardFilter.powerAtMost — validator", () => {
    const host = (filter: Record<string, unknown>): EffectScriptHost => ({
        id: "test-host",
        name: "Test Host",
        effects: [
            {
                op: "lookDistribute",
                keepTo: "hand",
                player: "controller",
                look: 4,
                take: 1,
                filter,
                optional: true,
            } as never,
        ],
    });

    it("accepts a non-negative integer ceiling", () => {
        expect(validateEffectScript(host({ powerAtMost: 0 }))).toEqual([]);
        expect(validateEffectScript(host({ powerAtMost: 3 }))).toEqual([]);
    });

    it("rejects a negative or fractional ceiling", () => {
        expect(
            validateEffectScript(host({ powerAtMost: -1 })).length
        ).toBeGreaterThan(0);
        expect(
            validateEffectScript(host({ powerAtMost: 1.5 })).length
        ).toBeGreaterThan(0);
    });
});
