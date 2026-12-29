// `EffectCardFilter.toughnessAtMost`, the quality of "a creature card with
// toughness 2 or less" (CR 208.1). The toughness twin of `powerAtMost`:
//
//  1. LIBRARY — a library search keeps only the creature cards whose
//     toughness there is at most the ceiling, through the real
//     `getLibraryCards` reader and `resolveTopOfStack`. A card whose toughness
//     is set by a characteristic-defining ability (CR 208.2a) has no value the
//     reader computes off the battlefield, so it is never eligible.
//  2. BATTLEFIELD — a battlefield count propagates the bound onto
//     `PermanentFilter.toughnessAtMost`, which reads the EFFECTIVE toughness.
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

// Power 3 on every creature, so a matcher reading POWER instead of toughness
// admits none of them and reds every case below.
const creature = (id: string, toughness: number) => {
    registerTokenDefinition({
        id,
        name: id,
        rarity: "common",
        manaCost: { G: 1 },
        types: ["Creature"],
        power: 3,
        toughness,
    });
    return id;
};
const TOUGHNESS_1 = creature("test-toughnessAtMost-t1", 1);
const TOUGHNESS_2 = creature("test-toughnessAtMost-t2", 2);
const TOUGHNESS_3 = creature("test-toughnessAtMost-t3", 3);
// CR 208.2a — printed 0/0, the real value set by a CDA ("equal to the number
// of creature cards in all graveyards").
const CDA_ID = "test-toughnessAtMost-cda";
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
const SORCERY_ID = "test-toughnessAtMost-sorcery";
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

describe("EffectCardFilter.toughnessAtMost — a library search (CR 208.1)", () => {
    it("offers only the creature cards with toughness at most the ceiling", () => {
        const id = register("test-toughnessAtMost-search", [
            {
                op: "choice",
                kind: "search-library",
                player: "controller",
                zone: "library",
                filter: { type: "Creature", toughnessAtMost: 2 },
                count: { min: 0, max: 1 },
                prompt: "Search your library for a creature card with toughness 2 or less.",
                bind: "$found",
            } as unknown as EffectOp,
        ]);
        const library = [
            ["c3", TOUGHNESS_3],
            ["c2", TOUGHNESS_2],
            ["cda", CDA_ID],
            ["s", SORCERY_ID],
            ["c1", TOUGHNESS_1],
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
        expect([...(head.candidateIds ?? [])].sort()).toEqual(["c1", "c2"]);
    });
});

describe("EffectCardFilter.toughnessAtMost — a battlefield count (CR 613.4)", () => {
    it("counts the creatures whose effective toughness is at most the ceiling", () => {
        const id = register("test-toughnessAtMost-battlefield", [
            {
                op: "gainLife",
                player: "controller",
                amount: {
                    count: {
                        zone: "battlefield",
                        controller: "controller",
                        filter: { type: "Creature", toughnessAtMost: 2 },
                    },
                },
            } as unknown as EffectOp,
        ]);
        // A counter moves a creature across the ceiling both ways: the
        // printed 2 with a +1/+1 counter is out, the printed 3 with a -1/-1
        // counter is in (CR 613.4c).
        const battlefield = [
            ["b1", TOUGHNESS_1, {}],
            ["b2", TOUGHNESS_2, {}],
            ["b3", TOUGHNESS_3, {}],
            ["b2up", TOUGHNESS_2, { "+1/+1": 1 }],
            ["b3down", TOUGHNESS_3, { "-1/-1": 1 }],
        ].map(([cid, def, counters]) =>
            makeInstance(def as string, {
                id: cid as string,
                controllerId: "p1",
                ownerId: "p1",
                zone: "battlefield",
                counters: counters as Record<string, number>,
            })
        );
        const state = makeState({
            players: [makePlayer("p1", { battlefield }), makePlayer("p2")],
        });
        const before = state.players[0]!.life;
        pushSpell(state, id, "p1");
        resolveTopOfStack(state);
        expect(state.players[0]!.life - before).toBe(3);
    });
});

describe("EffectCardFilter.toughnessAtMost — a graveyard count (CR 208.1)", () => {
    it("counts the cards whose toughness there is at most the ceiling", () => {
        const id = register("test-toughnessAtMost-graveyard", [
            {
                op: "gainLife",
                player: "controller",
                amount: {
                    count: {
                        zone: "graveyard",
                        controller: "controller",
                        filter: { type: "Creature", toughnessAtMost: 2 },
                    },
                },
            } as unknown as EffectOp,
        ]);
        const graveyard = [
            ["g1", TOUGHNESS_1],
            ["g3", TOUGHNESS_3],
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

describe("EffectCardFilter.toughnessAtMost — validator", () => {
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
        expect(validateEffectScript(host({ toughnessAtMost: 0 }))).toEqual([]);
        expect(validateEffectScript(host({ toughnessAtMost: 3 }))).toEqual([]);
    });

    it("rejects a negative or fractional ceiling", () => {
        expect(
            validateEffectScript(host({ toughnessAtMost: -1 })).length
        ).toBeGreaterThan(0);
        expect(
            validateEffectScript(host({ toughnessAtMost: 1.5 })).length
        ).toBeGreaterThan(0);
    });
});
