// The mana-value cast lock (CR 601.3, 202.3): "<class> spells with mana value N
// or greater can't be cast" and "Each opponent can't cast <class> spells with
// mana value greater than the number of lands that player controls", emitted by
// the static clause as a compiled `cast-restriction` carrying `manaValueLock`.
//
//  1. GOLDEN fixtures — Lavinia compiled whole; Gaddock Teeg's first line, whose
//     second ({X} in the mana cost) is a construct the grammar does not read.
//  2. REFUSALS — the neighbours this rule does not read (state "unparsed").
//  3. The rebuilt lock, through the one cast gate (`castProhibitionReason`).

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
import { getCardByName } from "../../cards";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { oracleCard } from "./oracle.fixture";

const LAVINIA_LOCK =
    "Each opponent can't cast noncreature spells with mana value greater than the number of lands that player controls.";
const LAVINIA_TRIGGER =
    "Whenever an opponent casts a spell, if no mana was spent to cast it, counter that spell.";
const LAVINIA = {
    oracleId: "81ba3a33-0e04-4f68-9a42-1dd717733b57",
    name: "Lavinia, Azorius Renegade",
    manaCost: "{W}{U}",
    typeLine: "Legendary Creature — Human Soldier",
    oracleText: `${LAVINIA_LOCK}\n${LAVINIA_TRIGGER}`,
    power: "2",
    toughness: "2",
};
const TEEG_MANA_VALUE_LINE =
    "Noncreature spells with mana value 4 or greater can't be cast.";
const TEEG_X_LINE =
    "Noncreature spells with {X} in their mana costs can't be cast.";

function compile(card: Parameters<typeof oracleCard>[0]) {
    return compileCard(oracleCard(card));
}
function compiled(card: Parameters<typeof oracleCard>[0]) {
    const outcome = compile(card);
    if (outcome.state === "unparsed")
        throw new Error(JSON.stringify(outcome.gaps));
    return outcome.definition;
}
const relic = (oracleText: string) => ({
    name: "Probe Relic",
    manaCost: "{3}",
    typeLine: "Artifact",
    oracleText,
});

describe("mana-value cast lock — golden fixtures (CR 601.3, 202.3)", () => {
    it("Lavinia, Azorius Renegade", () => {
        expect(sortKeys(compiled(LAVINIA))).toEqual(
            sortKeys({
                name: "Lavinia, Azorius Renegade",
                types: ["Creature"],
                supertypes: ["Legendary"],
                subtypes: ["Human", "Soldier"],
                manaCost: { W: 1, U: 1 },
                power: 2,
                toughness: 2,
                oracleText: LAVINIA.oracleText,
                triggerDescriptors: [
                    {
                        id: "lavinia-azorius-renegade-trigger",
                        oracleText: LAVINIA_TRIGGER,
                        head: { kind: "spell-cast", scope: "opponent" },
                        condition: { kind: "no-mana-spent-to-cast" },
                        effects: [
                            { op: "counter", target: { ref: "$event.spell" } },
                        ],
                    },
                ],
                compiledStaticEffects: [
                    {
                        kind: "cast-restriction",
                        id: "lavinia-azorius-renegade-mana-value-lock",
                        oracleText: LAVINIA_LOCK,
                        manaValueLock: {
                            casters: "opponent",
                            excludeType: "Creature",
                            bound: { greaterThan: "lands-caster-controls" },
                        },
                    },
                ],
            })
        );
    });
    it("Gaddock Teeg's mana-value line", () => {
        expect(
            compiled(relic(TEEG_MANA_VALUE_LINE)).compiledStaticEffects
        ).toEqual([
            {
                kind: "cast-restriction",
                id: "probe-relic-mana-value-lock",
                oracleText: TEEG_MANA_VALUE_LINE,
                manaValueLock: {
                    casters: "any",
                    excludeType: "Creature",
                    bound: { atLeast: 4 },
                },
            },
        ]);
    });
    it("Gaddock Teeg is left with its {X} line alone", () => {
        const outcome = compile({
            name: "Gaddock Teeg",
            manaCost: "{G}{W}",
            typeLine: "Legendary Creature — Kithkin Advisor",
            oracleText: `${TEEG_MANA_VALUE_LINE}\n${TEEG_X_LINE}`,
            power: "2",
            toughness: "2",
        });
        if (outcome.state !== "unparsed") throw new Error(outcome.state);
        expect(outcome.gaps.map((gap) => gap.line)).toEqual([TEEG_X_LINE]);
    });
});

describe("mana-value cast lock — refusals (fail-closed)", () => {
    it.each([
        // Brisela, Void Winnower, Sanctum Prelate, Angel of Eternal Dawn
        "Your opponents can't cast spells with mana value 3 or less.",
        "Your opponents can't cast spells with even mana values.",
        "Noncreature spells with mana value equal to the chosen number can't be cast.",
        "Your opponents can't cast spells with mana value greater than the number of turns they have begun.",
        // another caster, count, class or window
        "You can't cast noncreature spells with mana value greater than the number of lands that player controls.",
        "Each opponent can't cast noncreature spells with mana value greater than the number of creatures that player controls.",
        "Each opponent can't cast noncreature spells with mana value greater than the number of lands you control.",
        "Blue noncreature spells with mana value 4 or greater can't be cast.",
        "Goblin spells with mana value 4 or greater can't be cast.",
        "Artifact spells with mana value 4 or greater can't be cast.",
        "Noncreature, nonartifact spells with mana value 4 or greater can't be cast.",
        "Artifact and enchantment spells with mana value 4 or greater can't be cast.",
        "Spells with mana value 4 or greater can't be cast.",
        "Noncreature spells with mana value 4 or greater can't be cast this turn.",
    ])("refuses %s", (text) => {
        expect(compile(relic(text)).state).toBe("unparsed");
    });
});

describe("mana-value cast lock — the cast gate (CR 601.3)", () => {
    const LAVINIA_ID = "14398aaa-1111-4111-8111-111111111111";

    function gate(casterId: string, spellName: string, lands: number) {
        const definition = expandDefinition({
            ...compiled(LAVINIA),
            id: LAVINIA_ID,
            rarity: "rare",
        });
        return withTemporaryDefinition(definition, () => {
            const own = (name: string, id: string) =>
                makeInstance(getCardByName(name)!.id, {
                    id,
                    controllerId: casterId,
                    ownerId: casterId,
                });
            const board = Array.from({ length: lands }, (_, i) =>
                own("Island", `land-${i}`)
            );
            const lavinia = makeInstance(LAVINIA_ID, {
                id: "lavinia",
                controllerId: "p1",
                ownerId: "p1",
            });
            const state = makeState({
                players: [
                    makePlayer("p1", {
                        battlefield:
                            casterId === "p1" ? [lavinia, ...board] : [lavinia],
                    }),
                    makePlayer("p2", {
                        battlefield: casterId === "p2" ? board : [],
                    }),
                ],
                activePlayerId: casterId,
                priorityPlayerId: casterId,
            });
            return castProhibitionReason(
                casterId,
                { ...own(spellName, "probe"), zone: "hand" },
                state
            );
        });
    }

    it("holds an opponent to spells their lands could pay for", () => {
        expect(gate("p2", "Counterspell", 1)).toBe(LAVINIA_LOCK);
        expect(gate("p2", "Counterspell", 2)).toBeUndefined();
    });
    it("leaves creature spells and its controller free", () => {
        expect(gate("p2", "Air Elemental", 0)).toBeUndefined();
        expect(gate("p1", "Counterspell", 0)).toBeUndefined();
    });
});
