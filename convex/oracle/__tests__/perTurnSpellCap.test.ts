// Per-turn spell cap — "Each player can't cast more than one spell each turn"
// and its controller-only twin "You can't cast more than one spell each turn"
// (CR 601.3, CR 101.2, CR 109.5), emitted by the static clause as a compiled
// `cast-restriction` carrying `maxSpellsEachTurn: 1` (+ `controllerOnly`), and
// the same cap on the spells outside one card type (+ `spells`).
//
//  1. GOLDEN fixture — a real corpus card compiled whole.
//  2. REFUSALS — the neighbours this rule does not read (state "unparsed").
//  3. The cap's predicate, through the one cast gate
//     (`castProhibitionReason`) on a registered expanded definition.

import { describe, expect, it } from "vitest";
import { castProhibitionReason } from "../../cards/castRestrictions";
import {
    expandDefinition,
    withTemporaryDefinition,
} from "../../cards/registry";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import type { CardDefinition, CardType } from "../../cards/types";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { oracleCard } from "./oracle.fixture";
import { getCardByName, getDefinition } from "../../cards/index";

// Registry seam (ADR 0114): the hand-written module is retired.
const grizzlyBears = () =>
    getDefinition("ce2d603a-3231-4a8c-bf39-1617586ea870");

const CAP_TEXT = "Each player can't cast more than one spell each turn.";

const RULE_OF_LAW = {
    name: "Rule of Law",
    manaCost: "{2}{W}",
    typeLine: "Enchantment",
    oracleText: CAP_TEXT,
};

function compiled(card: Parameters<typeof oracleCard>[0]) {
    const outcome = compileCard(oracleCard(card));
    if (outcome.state === "unparsed")
        throw new Error(JSON.stringify(outcome.gaps));
    return outcome.definition;
}

function refused(oracleText: string) {
    return compileCard(
        oracleCard({
            name: "Probe Relic",
            manaCost: "{3}",
            typeLine: "Artifact",
            oracleText,
        })
    ).state;
}

describe("per-turn spell cap — golden fixture (CR 601.3)", () => {
    it("Rule of Law", () => {
        expect(sortKeys(compiled(RULE_OF_LAW))).toEqual(
            sortKeys({
                name: "Rule of Law",
                types: ["Enchantment"],
                manaCost: { X: 2, W: 1 },
                oracleText: CAP_TEXT,
                compiledStaticEffects: [
                    {
                        kind: "cast-restriction",
                        id: "rule-of-law-spell-cap",
                        oracleText: CAP_TEXT,
                        maxSpellsEachTurn: 1,
                    },
                ],
            })
        );
    });
});

const YOU_CAP_TEXT = "You can't cast more than one spell each turn.";
const MODERATION_TEXT = `${YOU_CAP_TEXT}\nWhenever you cast a spell, draw a card.`;

const MODERATION = {
    oracleId: "57f94fcb-a224-410b-a38e-3ed8cca7d0c7",
    name: "Moderation",
    manaCost: "{1}{W}{U}",
    typeLine: "Enchantment",
    oracleText: MODERATION_TEXT,
    power: undefined,
    toughness: undefined,
};

describe("per-turn spell cap — controller-only golden fixture (CR 601.3, 109.5)", () => {
    it("Moderation", () => {
        expect(sortKeys(compiled(MODERATION))).toEqual(
            sortKeys({
                name: "Moderation",
                types: ["Enchantment"],
                manaCost: { X: 1, W: 1, U: 1 },
                oracleText: MODERATION_TEXT,
                triggerDescriptors: [
                    {
                        id: "moderation-trigger",
                        oracleText: "Whenever you cast a spell, draw a card.",
                        head: { kind: "spell-cast", scope: "you" },
                        effects: [
                            { op: "draw", player: "controller", count: 1 },
                        ],
                    },
                ],
                compiledStaticEffects: [
                    {
                        kind: "cast-restriction",
                        id: "moderation-spell-cap",
                        oracleText: YOU_CAP_TEXT,
                        maxSpellsEachTurn: 1,
                        controllerOnly: true,
                    },
                ],
            })
        );
    });
});

const SILENCE_TEXT =
    "Each player can't cast more than one noncreature spell each turn.";
const DEAFENING_SILENCE = {
    name: "Deafening Silence",
    manaCost: "{W}",
    typeLine: "Enchantment",
    oracleText: SILENCE_TEXT,
};

const CANONIST_TEXT =
    "Each player who has cast a nonartifact spell this turn can't cast additional nonartifact spells.";
const ETHERSWORN_CANONIST = {
    name: "Ethersworn Canonist",
    manaCost: "{1}{W}",
    typeLine: "Artifact Creature — Human Cleric",
    oracleText: CANONIST_TEXT,
    power: "2",
    toughness: "2",
};

describe("per-turn spell cap — one excluded card type, golden fixtures (CR 601.3, 205.2b)", () => {
    it("Deafening Silence", () => {
        expect(sortKeys(compiled(DEAFENING_SILENCE))).toEqual(
            sortKeys({
                name: "Deafening Silence",
                types: ["Enchantment"],
                manaCost: { W: 1 },
                oracleText: SILENCE_TEXT,
                compiledStaticEffects: [
                    {
                        kind: "cast-restriction",
                        id: "deafening-silence-spell-cap",
                        oracleText: SILENCE_TEXT,
                        maxSpellsEachTurn: 1,
                        spells: { excludeTypes: "Creature" },
                    },
                ],
            })
        );
    });
    it("Ethersworn Canonist", () => {
        expect(sortKeys(compiled(ETHERSWORN_CANONIST))).toEqual(
            sortKeys({
                name: "Ethersworn Canonist",
                types: ["Artifact", "Creature"],
                subtypes: ["Human", "Cleric"],
                manaCost: { X: 1, W: 1 },
                power: 2,
                toughness: 2,
                oracleText: CANONIST_TEXT,
                compiledStaticEffects: [
                    {
                        kind: "cast-restriction",
                        id: "ethersworn-canonist-spell-cap",
                        oracleText: CANONIST_TEXT,
                        maxSpellsEachTurn: 1,
                        spells: { excludeTypes: "Artifact" },
                    },
                ],
            })
        );
    });
});

describe("per-turn spell cap — refusals (fail-closed)", () => {
    it.each([
        // a class that is not one excluded card type (Phyrexian Censor's is a
        // subtype, which the per-type tally cannot count)
        "Each player can't cast more than one non-Phyrexian spell each turn.",
        "Each player can't cast more than one creature spell each turn.",
        "Each player can't cast more than one noncreature, nonartifact spell each turn.",
        "Each player can't cast more than one blue spell each turn.",
        // the class on another caster
        "You can't cast more than one noncreature spell each turn.",
        "Enchanted player can't cast more than one spell each turn.",
        // two different classes: the spell counted is not the spell forbidden
        "Each player who has cast a nonartifact spell this turn can't cast additional noncreature spells.",
        "Each player who has cast a spell this turn can't cast additional spells.",
        // another caster
        "Your opponents can't cast more than one spell each turn.",
        // another count or window
        "Each player can't cast more than two spells each turn.",
        "Each player can't cast more than one spell each combat.",
    ])("refuses %s", (text) => {
        expect(refused(text)).toBe("unparsed");
    });
});

describe("per-turn spell cap — the cast gate (CR 601.3, 101.2)", () => {
    const CAP_ID = "8582aaaa-1111-4111-8111-111111111111";
    // Built per call, not at collection: a refused line then reds the test
    // that reads it rather than the whole file.
    const cap = (card: Parameters<typeof oracleCard>[0]): CardDefinition =>
        expandDefinition({
            ...compiled(card),
            id: CAP_ID,
            rarity: "uncommon",
        });

    function gate(
        casterId: string,
        castSoFar: number,
        card: Parameters<typeof oracleCard>[0] = RULE_OF_LAW,
        {
            probe = grizzlyBears().id,
            byType = {},
        }: {
            probe?: string;
            byType?: Partial<Record<CardType, number>>;
        } = {}
    ) {
        return withTemporaryDefinition(cap(card), () => {
            const state = makeState({
                players: [
                    makePlayer("p1", {
                        battlefield: [
                            makeInstance(CAP_ID, {
                                id: "cap-perm",
                                controllerId: "p1",
                                ownerId: "p1",
                            }),
                        ],
                        spellsCastThisTurn: casterId === "p1" ? castSoFar : 0,
                        spellTypesCastThisTurn: casterId === "p1" ? byType : {},
                    }),
                    makePlayer("p2", {
                        spellsCastThisTurn: casterId === "p2" ? castSoFar : 0,
                        spellTypesCastThisTurn: casterId === "p2" ? byType : {},
                    }),
                ],
                activePlayerId: "p1",
                priorityPlayerId: casterId,
            });
            const spell = makeInstance(probe, {
                id: "probe-spell",
                controllerId: casterId,
                ownerId: casterId,
                zone: "hand",
            });
            return castProhibitionReason(casterId, spell, state);
        });
    }

    it("leaves a player's first spell of the turn free", () => {
        expect(gate("p2", 0)).toBeUndefined();
        expect(gate("p1", 0)).toBeUndefined();
    });
    it("forbids an opponent's second spell", () => {
        expect(gate("p2", 1)).toBe(CAP_TEXT);
    });
    it("forbids the controller's second spell too", () => {
        expect(gate("p1", 1)).toBe(CAP_TEXT);
    });
    it("the controller-only cap forbids its controller's second spell", () => {
        expect(gate("p1", 0, MODERATION)).toBeUndefined();
        expect(gate("p1", 1, MODERATION)).toBe(YOU_CAP_TEXT);
    });
    it("…and leaves an opponent's second spell free", () => {
        expect(gate("p2", 1, MODERATION)).toBeUndefined();
    });

    const bolt = () => getCardByName("Lightning Bolt")!.id;
    it("the noncreature cap forbids either player's second noncreature spell", () => {
        const opts = () => ({ probe: bolt(), byType: { Instant: 1 } });
        expect(gate("p1", 1, DEAFENING_SILENCE, opts())).toBe(SILENCE_TEXT);
        expect(gate("p2", 1, DEAFENING_SILENCE, opts())).toBe(SILENCE_TEXT);
    });
    it("…never a creature spell, and creature spells do not count", () => {
        expect(
            gate("p2", 1, DEAFENING_SILENCE, { byType: { Instant: 1 } })
        ).toBeUndefined();
        expect(
            gate("p2", 2, DEAFENING_SILENCE, {
                probe: bolt(),
                byType: { Creature: 2 },
            })
        ).toBeUndefined();
    });
    it("the nonartifact cap counts creature spells and leaves artifacts out", () => {
        expect(
            gate("p2", 1, ETHERSWORN_CANONIST, { byType: { Creature: 1 } })
        ).toBe(CANONIST_TEXT);
        expect(
            gate("p2", 1, ETHERSWORN_CANONIST, {
                byType: { Artifact: 1, Creature: 1 },
            })
        ).toBeUndefined();
    });
});
