// Self cost reductions gated on the caster's board, and counted over the cards
// the caster owns in a zone (CR 601.2f, CR 404.1, CR 406.3a).
//
// Three shapes on `CardDefinition.selfCostReduction`, all read by the ONE
// CR 601.2f collector (`getCostModifiers`) every cast path, castability probe
// and Bot enumeration routes through:
//
//  - `ifControls`: "This spell costs {1} less to cast if you control an Otter"
//    (Pearl of Wisdom) — a flat reduction owed only while the CASTER controls
//    a matching permanent;
//  - the `"owned-cards"` census: "for each instant and sorcery card in your
//    graveyard" (Tolarian Terror) and "for each creature card you own in exile
//    and in your graveyard" (Huskburster Swarm), and "… that are instant
//    cards, sorcery cards, and/or have an Adventure" (Hearth Elemental,
//    CR 716.2a);
//  - the `measure` of a permanent count: "where X is the greatest mana value
//    among Elementals you control" (Sunderflock).

import { describe, expect, it } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { withTemporaryDefinition } from "../../cards/registry";
import type {
    CardDefinition,
    CostReductionMeasure,
    CountDrivenCostReduction,
} from "../../cards/types";
import {
    applyCostModifiers,
    getCostModifiers,
    normalizeManaCost,
    type CardInstanceState,
    type GameState,
} from "../state";
import { projectPublicState } from "../../gameProjections";

const SPELL_ID = "test-self-cost-reduction-census";

const PEARL: CardDefinition = {
    id: SPELL_ID,
    name: "Pearl Probe",
    rarity: "common",
    types: ["Sorcery"],
    manaCost: { X: 2, U: 1 },
    selfCostReduction: {
        costReduction: { X: 1 },
        ifControls: { subtypes: ["Otter"] },
    },
    effects: [{ op: "draw", player: "controller", count: 2 }],
};

const TERROR: CardDefinition = {
    id: SPELL_ID,
    name: "Terror Probe",
    rarity: "common",
    types: ["Creature"],
    subtypes: ["Serpent"],
    manaCost: { X: 6, U: 1 },
    power: 5,
    toughness: 5,
    selfCostReduction: {
        costReduction: {
            perCount: { X: 1 },
            countMode: "owned-cards",
            cardTypes: ["Instant", "Sorcery"],
            zones: ["graveyard"],
        },
    },
};

const SWARM: CardDefinition = {
    id: SPELL_ID,
    name: "Swarm Probe",
    rarity: "common",
    types: ["Creature"],
    subtypes: ["Elemental", "Insect"],
    manaCost: { X: 7, B: 1 },
    power: 6,
    toughness: 6,
    selfCostReduction: {
        costReduction: {
            perCount: { X: 1 },
            countMode: "owned-cards",
            cardTypes: ["Creature"],
            zones: ["exile", "graveyard"],
        },
    },
};

const HEARTH: CardDefinition = {
    ...TERROR,
    name: "Hearth Probe",
    selfCostReduction: {
        costReduction: {
            perCount: { X: 1 },
            countMode: "owned-cards",
            cardTypes: ["Instant", "Sorcery"],
            orHasAdventure: true,
            zones: ["graveyard"],
        },
    },
};

/** Brazen Borrower (ELD): a Faerie creature card that has an Adventure. */
const ADVENTURE_CARD_ID = "c2089ec9-0665-448f-bfe9-d181de127814";

/** The cast cost the payment path charges: printed cost, then every 601.2f
 *  modifier the shared collector returns for `casterId`. */
function castCost(
    def: CardDefinition,
    state: GameState,
    casterId = "p1"
): Record<string, number> {
    return withTemporaryDefinition(def, () => {
        const spell = makeInstance(SPELL_ID, {
            id: "spell-view",
            controllerId: casterId,
            ownerId: casterId,
            zone: "hand",
        });
        const cost = normalizeManaCost(def.manaCost ?? {});
        applyCostModifiers(
            cost,
            getCostModifiers(state, spell, "spell", undefined, casterId)
        );
        return cost;
    });
}

/** Craw Wurm (LEA): any catalogue card will do as the instance's backing
 *  definition — the census and the controls gate read the instance's own
 *  `types` / `subtypes`, which each test sets. */
const BACKING_CARD_ID = "bfed1a95-bd67-4e16-a781-81866028af2f";

/** A card of the given types. */
function card(
    id: string,
    types: CardInstanceState["types"],
    overrides: Partial<CardInstanceState> = {}
): CardInstanceState {
    return makeInstance(BACKING_CARD_ID, {
        id,
        types,
        subtypes: [],
        controllerId: "p1",
        ownerId: "p1",
        ...overrides,
    });
}

describe("self cost reduction gated on control (CR 601.2f)", () => {
    function boardWith(otterController: "p1" | "p2" | null): GameState {
        const otter = card("otter", ["Creature"], {
            subtypes: ["Otter"],
            controllerId: otterController ?? "p1",
            ownerId: otterController ?? "p1",
            zone: "battlefield",
        });
        return makeState({
            players: [
                makePlayer("p1", {
                    battlefield: otterController === "p1" ? [otter] : [],
                }),
                makePlayer("p2", {
                    battlefield: otterController === "p2" ? [otter] : [],
                }),
            ],
        });
    }

    it("takes {1} off while the caster controls an Otter", () => {
        expect(castCost(PEARL, boardWith("p1"))).toEqual({ X: 1, U: 1 });
    });

    it("takes nothing off without an Otter", () => {
        expect(castCost(PEARL, boardWith(null))).toEqual({ X: 2, U: 1 });
    });

    it("an opponent's Otter is not the caster's", () => {
        expect(castCost(PEARL, boardWith("p2"))).toEqual({ X: 2, U: 1 });
    });

    it("an Otter the caster controls on the opponent's array counts (CR 110.2)", () => {
        const stolen = card("stolen-otter", ["Creature"], {
            subtypes: ["Otter"],
            controllerId: "p1",
            ownerId: "p2",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [] }),
                makePlayer("p2", { battlefield: [stolen] }),
            ],
        });
        expect(castCost(PEARL, state)).toEqual({ X: 1, U: 1 });
    });
});

describe("owned-cards census (CR 601.2f, CR 404.1, CR 406.3a)", () => {
    it("counts each instant and each sorcery card in the caster's graveyard", () => {
        const graveyard = [
            card("bolt", ["Instant"]),
            card("ritual", ["Sorcery"]),
            card("wurm", ["Creature"]),
        ];
        const state = makeState({
            players: [makePlayer("p1", { graveyard }), makePlayer("p2")],
        });
        expect(castCost(TERROR, state)).toEqual({ X: 4, U: 1 });
    });

    it("never reads the opponent's graveyard", () => {
        const graveyard = [
            card("their-bolt", ["Instant"], {
                controllerId: "p2",
                ownerId: "p2",
            }),
        ];
        const state = makeState({
            players: [makePlayer("p1"), makePlayer("p2", { graveyard })],
        });
        expect(castCost(TERROR, state)).toEqual({ X: 6, U: 1 });
    });

    it("an Adventure card counts whatever its types, once (CR 716.2a)", () => {
        const graveyard = [
            makeInstance(ADVENTURE_CARD_ID, {
                id: "borrower",
                controllerId: "p1",
                ownerId: "p1",
            }),
            card("bolt", ["Instant"]),
            card("wurm", ["Creature"]),
        ];
        const state = makeState({
            players: [makePlayer("p1", { graveyard }), makePlayer("p2")],
        });
        expect(castCost(HEARTH, state)).toEqual({ X: 4, U: 1 });
        // The same graveyard under a census that does not ask for it.
        expect(castCost(TERROR, state)).toEqual({ X: 5, U: 1 });
    });

    it("still counts the Adventure card on the client's projection", () => {
        const graveyard = [
            makeInstance(ADVENTURE_CARD_ID, {
                id: "borrower",
                controllerId: "p1",
                ownerId: "p1",
                zone: "graveyard",
            }),
        ];
        const state = makeState({
            players: [makePlayer("p1", { graveyard }), makePlayer("p2")],
        });
        const view = projectPublicState(state, 1, "p1");
        expect(castCost(HEARTH, view as unknown as GameState)).toEqual({
            X: 5,
            U: 1,
        });
    });

    it("graveyard-only: a creature card in exile does not count for Terror", () => {
        const exile = [card("exiled-bolt", ["Instant"])];
        const state = makeState({
            players: [makePlayer("p1", { exile }), makePlayer("p2")],
        });
        expect(castCost(TERROR, state)).toEqual({ X: 6, U: 1 });
    });

    it("counts creature cards the caster owns in exile AND in the graveyard", () => {
        const { graveyard, exile } = {
            graveyard: [
                card("dead-wurm", ["Creature"]),
                card("dead-bolt", ["Instant"]),
            ],
            exile: [
                card("exiled-wurm", ["Creature"]),
                card("exiled-golem", ["Artifact", "Creature"]),
            ],
        };
        const state = makeState({
            players: [makePlayer("p1", { graveyard, exile }), makePlayer("p2")],
        });
        expect(castCost(SWARM, state)).toEqual({ X: 4, B: 1 });
    });

    it("a card exiled face down has no characteristics and never counts", () => {
        const exile = [
            card("hidden-wurm", ["Creature"], {
                faceDownBy: "face-down-exile",
            }),
            card("known-wurm", ["Creature"], { knownTo: ["p1"] }),
        ];
        const state = makeState({
            players: [makePlayer("p1", { exile }), makePlayer("p2")],
        });
        expect(castCost(SWARM, state)).toEqual({ X: 7, B: 1 });
    });

    it("a card another player owns in the caster's exile is not the caster's", () => {
        const exile = [
            card("borrowed-wurm", ["Creature"], {
                controllerId: "p2",
                ownerId: "p2",
            }),
        ];
        const state = makeState({
            players: [makePlayer("p1", { exile }), makePlayer("p2")],
        });
        expect(castCost(SWARM, state)).toEqual({ X: 7, B: 1 });
    });
});

describe("self cost reduction measured over the caster's permanents (CR 601.2f)", () => {
    const probe = (
        countFilter: CountDrivenCostReduction["countFilter"],
        measure: CostReductionMeasure
    ): CardDefinition => ({
        id: SPELL_ID,
        name: "Aggregate Probe",
        rarity: "common",
        types: ["Creature"],
        manaCost: { X: 9, U: 2 },
        power: 5,
        toughness: 5,
        selfCostReduction: {
            costReduction: { perCount: { X: 1 }, countFilter, measure },
        },
    });

    /** A creature with the given base P/T. */
    const creature = (
        id: string,
        power: number,
        toughness: number,
        overrides: Partial<CardInstanceState> = {}
    ): CardInstanceState =>
        card(id, ["Creature"], { power, toughness, ...overrides });

    const board = (
        mine: CardInstanceState[],
        theirs: CardInstanceState[] = []
    ): GameState =>
        makeState({
            players: [
                makePlayer("p1", { battlefield: mine }),
                makePlayer("p2", { battlefield: theirs }),
            ],
        });

    const CREATURES = { types: ["Creature" as const] };

    it("greatest mana value: the largest one, among matching permanents only", () => {
        // The backing card, Craw Wurm, has mana value 6 (CR 202.3); a token
        // that is not a copy has none (CR 202.3a).
        const def = probe(
            { subtypes: ["Elemental"] },
            { aggregate: "greatest", characteristic: "manaValue" }
        );
        const elemental = { subtypes: ["Elemental"] };
        const two = [
            creature("a", 1, 1, elemental),
            creature("b", 1, 1, elemental),
        ];
        expect(castCost(def, board(two))).toMatchObject({ X: 3, U: 2 });
        expect(castCost(def, board([creature("c", 1, 1)])).X).toBe(9);
        expect(
            castCost(
                def,
                board([creature("t", 9, 9, { ...elemental, isToken: true })])
            ).X
        ).toBe(9);
    });

    it("total mana value: summed over the matching permanents", () => {
        const def = {
            ...probe(CREATURES, {
                aggregate: "total" as const,
                characteristic: "manaValue" as const,
            }),
            manaCost: { X: 14, U: 1 },
        };
        const two = [creature("a", 1, 1), creature("b", 1, 1)];
        expect(castCost(def, board(two))).toMatchObject({ X: 2, U: 1 });
    });

    it("power and toughness are the effective ones (CR 613.4)", () => {
        const grown = [
            creature("a", 2, 3, { counters: { "+1/+1": 2 } }),
            creature("b", 1, 1),
        ];
        const cost = (measure: CostReductionMeasure) =>
            castCost(probe(CREATURES, measure), board(grown)).X;
        expect(cost({ aggregate: "greatest", characteristic: "power" })).toBe(
            5
        );
        expect(cost({ aggregate: "total", characteristic: "power" })).toBe(4);
        expect(
            cost({ aggregate: "greatest", characteristic: "toughness" })
        ).toBe(4);
        expect(cost({ aggregate: "total", characteristic: "toughness" })).toBe(
            3
        );
    });

    it("a negative power counts in a total, and never raises the cost (CR 107.1b)", () => {
        const def = probe(CREATURES, {
            aggregate: "total",
            characteristic: "power",
        });
        const weak = creature("w", -2, 4);
        expect(castCost(def, board([creature("a", 5, 5), weak])).X).toBe(6);
        expect(castCost(def, board([weak])).X).toBe(9);
    });

    it("reads permanents by controller, and floors the generic part at zero", () => {
        const def = probe(CREATURES, {
            aggregate: "greatest",
            characteristic: "power",
        });
        const big = creature("big", 20, 20);
        // CR 110.2 — "you control": theirs does not count, a stolen one does.
        expect(
            castCost(def, board([], [{ ...big, controllerId: "p2" }])).X
        ).toBe(9);
        expect(castCost(def, board([], [big]))).toMatchObject({ U: 2 });
        expect(castCost(def, board([], [big])).X ?? 0).toBe(0);
    });
});
