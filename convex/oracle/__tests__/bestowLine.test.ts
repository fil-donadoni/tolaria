// The "Bestow [cost]" keyword line (CR 702.103a) and the Aura's bonus per
// +1/+1 counter on itself (CR 122.1 + CR 613.4c).
//
//  1. GOLDENS — a real corpus card per accepted form, compiled whole: the cost
//     lands on `CardDefinition.bestow`, the field `getAlternativeCost`
//     resolves and `cards/abilities/bestow.ts` expands.
//  2. REFUSALS — the neighbours the rules must NOT read (ADR 0105 § 2).
//  3. ENGINE — the compiled X card on a real board: the X paid for the bestow
//     cost is the X its counters read (CR 107.3a), and the counters stay when
//     it stops being an Aura (CR 702.103e, 702.103f).

import { describe, expect, it } from "vitest";
import { finalizeTargetSelection } from "../../game";
import { withTemporaryDefinition } from "../../cards/registry";
import { getDefinition } from "../../cards/registry";
import type { CardDefinition } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { projectPublicState } from "../../gameProjections";
import { getEffectivePower, getEffectiveToughness } from "../../gre/layers";
import { checkStateBasedActions } from "../../gre/sba";
import { getPlayer, resolveTopOfStack, type GameState } from "../../gre/state";
import { compileCard } from "../compile";
import type { OracleCard } from "../types";
import { oracleCard } from "./oracle.fixture";

const REMINDER =
    "(If you cast this card for its bestow cost, it's an Aura spell with enchant creature. It becomes a creature again if it's not attached.)";

function compiled(card: OracleCard) {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed")
        throw new Error(
            `${card.name} unparsed: ${JSON.stringify(outcome.gaps)}`
        );
    return outcome.definition;
}
const refused = (card: OracleCard): boolean =>
    compileCard(card).state === "unparsed";

const BOON_SATYR_TEXT = `Flash\nBestow {3}{G}{G} ${REMINDER}\nEnchanted creature gets +4/+2.`;
const BOON_SATYR = oracleCard({
    name: "Boon Satyr",
    manaCost: "{1}{G}{G}",
    typeLine: "Enchantment Creature — Satyr",
    oracleText: BOON_SATYR_TEXT,
    power: "4",
    toughness: "2",
});

const HYDRA_TEXT = `Bestow {X}{G}{G} ${REMINDER}\nReach, trample\nThis permanent enters with X +1/+1 counters on it.\nEnchanted creature gets +1/+1 for each +1/+1 counter on this Aura and has reach and trample.`;
const HYDRA = oracleCard({
    name: "Nyxborn Hydra",
    manaCost: "{X}{G}",
    typeLine: "Enchantment Creature — Hydra",
    oracleText: HYDRA_TEXT,
    power: "0",
    toughness: "1",
});

const bestowCreature = (
    bestowLine: string,
    rest = "Enchanted creature gets +1/+1."
) =>
    oracleCard({
        name: "Probe Eidolon",
        manaCost: "{1}{W}",
        typeLine: "Enchantment Creature — Spirit",
        oracleText: `${bestowLine}\n${rest}`,
        power: "1",
        toughness: "1",
    });

describe("Bestow [cost] — goldens (CR 702.103a)", () => {
    it("Boon Satyr: a mana bestow cost beside Flash and a host bonus", () => {
        expect(compiled(BOON_SATYR)).toEqual({
            name: "Boon Satyr",
            types: ["Enchantment", "Creature"],
            subtypes: ["Satyr"],
            manaCost: { X: 1, G: 2 },
            power: 4,
            toughness: 2,
            oracleText: BOON_SATYR_TEXT,
            staticAbilities: ["flash"],
            bestow: {
                id: "bestow",
                description: "Bestow {3}{G}{G}",
                mana: { X: 3, G: 2 },
            },
            compiledStaticEffects: [
                {
                    kind: "pt-buff",
                    appliesTo: "host",
                    power: 4,
                    toughness: 2,
                },
            ],
        });
    });

    it("Nyxborn Hydra: an {X} bestow cost, X counters, a bonus per counter on this Aura", () => {
        expect(compiled(HYDRA)).toEqual({
            name: "Nyxborn Hydra",
            types: ["Enchantment", "Creature"],
            subtypes: ["Hydra"],
            manaCost: { X: "X", G: 1 },
            power: 0,
            toughness: 1,
            oracleText: HYDRA_TEXT,
            staticAbilities: ["reach", "trample"],
            bestow: {
                id: "bestow",
                description: "Bestow {X}{G}{G}",
                mana: { X: "X", G: 2 },
            },
            entersWith: { counters: [{ type: "+1/+1", count: "X" }] },
            compiledStaticEffects: [
                {
                    kind: "pt-buff",
                    appliesTo: "host",
                    power: 1,
                    toughness: 1,
                    count: { kind: "source-counters", counterType: "+1/+1" },
                },
                {
                    kind: "keyword-grant",
                    appliesTo: "host",
                    keyword: "reach",
                },
                {
                    kind: "keyword-grant",
                    appliesTo: "host",
                    keyword: "trample",
                },
            ],
        });
    });
});

describe("Bestow [cost] and the per-counter bonus — refused neighbours (fail-closed)", () => {
    it.each([
        [
            "a dashed bestow cost with a non-mana leg (Detective's Phoenix)",
            bestowCreature("Bestow—{R}, Collect evidence 6."),
        ],
        ["a bestow line with no cost", bestowCreature("Bestow")],
        [
            "a doubled {X}{X} bestow cost, no card prints it",
            bestowCreature("Bestow {X}{X}{G}"),
        ],
        ["a Phyrexian bestow pip", bestowCreature("Bestow {1}{G/P}")],
        [
            "the counters \"on it\" — the host's, not the Aura's",
            bestowCreature(
                "Bestow {1}{W}",
                "Enchanted creature gets +1/+1 for each +1/+1 counter on it."
            ),
        ],
        [
            "a counter kind the engine names no P/T for (-1/-1 on a host bonus)",
            bestowCreature(
                "Bestow {1}{W}",
                "Enchanted creature gets +1/+1 for each -1/-1 counter on this Aura."
            ),
        ],
    ])("%s", (_, card) => {
        expect(refused(card)).toBe(true);
    });
});

// ── Engine: the compiled Hydra on a real board ──────────────────────────────

const HYDRA_ID = "nyxborn-hydra-compiled";
const registrable = (card: OracleCard, id: string) =>
    ({ ...compiled(card), id, rarity: "common" }) as unknown as CardDefinition;

// Registry seam (ADR 0114): Grizzly Bears, a vanilla 2/2 host.
const BEARS = "ce2d603a-3231-4a8c-bf39-1617586ea870";

function board(): GameState {
    return makeState({
        players: [
            makePlayer("p1", {
                hand: [
                    makeInstance(HYDRA_ID, {
                        id: "hydra",
                        controllerId: "p1",
                        ownerId: "p1",
                        zone: "hand",
                    }),
                ],
                battlefield: [
                    makeInstance(BEARS, {
                        id: "host",
                        controllerId: "p1",
                        ownerId: "p1",
                    }),
                ],
                manaPool: { W: 0, U: 0, B: 0, R: 0, G: 2, C: 3 },
            }),
            makePlayer("p2"),
        ],
    });
}

/** Casts the Hydra bestowed onto the Bears with X = 3 ({3}{G}{G}). */
function castBestowedX3(state: GameState) {
    finalizeTargetSelection(
        state,
        {
            playerId: "p1",
            cardInstanceId: "hydra",
            targetType: "Creature",
            count: 1,
            selected: [{ type: "permanent", id: "host" }],
            alternativeCostId: "bestow",
            chosenX: 3,
        },
        "p1"
    );
}

const hydraOf = (state: GameState) =>
    getPlayer(state, "p1").battlefield.find((c) => c.id === "hydra")!;
const hostOf = (state: GameState) =>
    getPlayer(state, "p1").battlefield.find((c) => c.id === "host")!;

describe("Nyxborn Hydra compiled — bestowed with X (CR 702.103, CR 107.3a)", () => {
    it("pays {X}{G}{G} and enters with X counters, the host gets +X/+X, reach and trample", () => {
        withTemporaryDefinition(registrable(HYDRA, HYDRA_ID), () => {
            const state = board();
            castBestowedX3(state);
            // CR 702.103a / 107.3a — the bestow cost with X = 3 is five mana.
            const pool = getPlayer(state, "p1").manaPool;
            expect(pool.G + pool.C).toBe(0);
            resolveTopOfStack(state);
            checkStateBasedActions(state);

            const hydra = hydraOf(state);
            expect(hydra.attachedTo).toBe("host");
            expect(hydra.bestowed).toBe(true);
            expect(hydra.counters?.["+1/+1"]).toBe(3);
            const host = hostOf(state);
            expect(getEffectivePower(state, host)).toBe(5);
            expect(getEffectiveToughness(state, host)).toBe(5);
            expect(host.staticAbilities).toContain("reach");
            expect(host.staticAbilities).toContain("trample");

            // Through the wire projection, as the client reads it.
            const projected = projectPublicState(state, 1, "p1");
            const slimHost = projected.players[0].battlefield.find(
                (c) => c.id === "host"
            )!;
            expect(getEffectivePower(projected, slimHost)).toBe(5);
            expect(getEffectiveToughness(projected, slimHost)).toBe(5);
        });
    });

    it("keeps its counters as a creature once its host leaves (CR 702.103f)", () => {
        withTemporaryDefinition(registrable(HYDRA, HYDRA_ID), () => {
            const state = board();
            castBestowedX3(state);
            resolveTopOfStack(state);
            checkStateBasedActions(state);
            const p1 = getPlayer(state, "p1");
            p1.battlefield = p1.battlefield.filter((c) => c.id !== "host");
            checkStateBasedActions(state);

            const hydra = hydraOf(state);
            expect(hydra.bestowed).toBeFalsy();
            expect(hydra.attachedTo).toBeUndefined();
            expect(hydra.counters?.["+1/+1"]).toBe(3);
            expect(getEffectivePower(state, hydra)).toBe(3);
            expect(getEffectiveToughness(state, hydra)).toBe(4);
        });
    });

    it("enters as a creature with X counters when its target is gone (CR 702.103e)", () => {
        withTemporaryDefinition(registrable(HYDRA, HYDRA_ID), () => {
            const state = board();
            castBestowedX3(state);
            const p1 = getPlayer(state, "p1");
            p1.battlefield = p1.battlefield.filter((c) => c.id !== "host");
            resolveTopOfStack(state);
            checkStateBasedActions(state);

            const hydra = hydraOf(state);
            expect(hydra.bestowed).toBeFalsy();
            expect(hydra.counters?.["+1/+1"]).toBe(3);
            expect(getEffectivePower(state, hydra)).toBe(3);
        });
    });
});

describe("Bestow — the compiled line feeds the engine's keyword expansion", () => {
    it("a compiled bestow card gains the layer-4 Aura effects at the getDefinition seam", () => {
        withTemporaryDefinition(
            registrable(BOON_SATYR, "boon-satyr-compiled"),
            () => {
                const kinds = (
                    getDefinition("boon-satyr-compiled").staticEffects ?? []
                ).map((e) => e.kind);
                expect(kinds).toContain("type-remove");
                expect(kinds).toContain("subtype-set");
            }
        );
    });
});
