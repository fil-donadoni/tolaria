// Self cost reductions gated on the caster's board, and counted over the cards
// the caster owns in a zone (CR 601.2f, CR 404.1, CR 406.3a).
//
// Two shapes on `CardDefinition.selfCostReduction`, both read by the ONE
// CR 601.2f collector (`getCostModifiers`) every cast path, castability probe
// and Bot enumeration routes through:
//
//  - `ifControls`: "This spell costs {1} less to cast if you control an Otter"
//    (Pearl of Wisdom) — a flat reduction owed only while the CASTER controls
//    a matching permanent;
//  - the `"owned-cards"` census: "for each instant and sorcery card in your
//    graveyard" (Tolarian Terror) and "for each creature card you own in exile
//    and in your graveyard" (Huskburster Swarm).

import { describe, expect, it } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { withTemporaryDefinition } from "../../cards/registry";
import type { CardDefinition } from "../../cards/types";
import {
    applyCostModifiers,
    getCostModifiers,
    normalizeManaCost,
    type CardInstanceState,
    type GameState,
} from "../state";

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
