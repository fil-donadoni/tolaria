// "<subject> has base power and toughness N/N until end of turn" (issue
// #14402) — CR 613.4b (layer 7b), CR 611.2a (the printed duration), with the
// keywords and the added creature type the same sentence may give for as long.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import type { OracleCard } from "../types";
import { withTemporaryDefinition } from "../../cards/registry";
import type { CardDefinition } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    resolveActivated,
} from "../../cards/__tests__/setup.helper";
import { projectPublicState } from "../../gameProjections";
import { getEffectivePower, getEffectiveToughness } from "../../gre/layers";
import { oracleCard } from "./oracle.fixture";

const EOT = { phase: "end-of-turn" };

function compiled(card: OracleCard) {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed")
        throw new Error(
            `${card.name} unparsed: ${JSON.stringify(outcome.gaps)}`
        );
    return outcome.definition;
}

const spell = (oracleText: string) =>
    oracleCard({
        name: "Probe",
        manaCost: "{1}{U}",
        typeLine: "Instant",
        oracleText,
        power: undefined,
        toughness: undefined,
    });

const SHEPHERD = oracleCard({
    name: "Allosaurus Shepherd",
    manaCost: "{G}",
    typeLine: "Creature — Elf Shaman",
    oracleText:
        "This spell can't be countered.\nGreen spells you control can't be countered.\n{4}{G}{G}: Until end of turn, each Elf creature you control has base power and toughness 5/5 and becomes a Dinosaur in addition to its other creature types.",
    power: "1",
    toughness: "1",
});

describe("set base P/T frame — golden fixtures (CR 613.4b)", () => {
    it("Allosaurus Shepherd: a sweep, and the added creature type", () => {
        const definition = compiled(SHEPHERD);
        expect(definition.cantBeCountered).toBe(true);
        expect(definition.activatedAbilities).toMatchObject([
            {
                cost: { mana: { X: 4, G: 2 } },
                useStack: true,
                effects: [
                    {
                        op: "forEach",
                        select: {
                            set: "permanents",
                            zone: "battlefield",
                            controller: "controller",
                            filter: { type: "Creature", subtype: "Elf" },
                        },
                        effects: [
                            {
                                op: "setBasePT",
                                target: { ref: "$each" },
                                power: 5,
                                toughness: 5,
                                duration: EOT,
                            },
                            {
                                op: "addSubtype",
                                target: { ref: "$each" },
                                subtype: "Dinosaur",
                                duration: EOT,
                            },
                        ],
                    },
                ],
            },
        ]);
    });

    it("a target, the duration last: Square Up", () => {
        const { effects, targetRequirement } = compiled(
            spell(
                "Target creature has base power and toughness 4/4 until end of turn."
            )
        );
        expect(targetRequirement).toEqual({ type: "Creature", count: 1 });
        expect(effects).toEqual([
            {
                op: "setBasePT",
                target: { target: 0 },
                power: 4,
                toughness: 4,
                duration: EOT,
            },
        ]);
    });

    it("the source: Marsh Flitter", () => {
        expect(
            compiled(
                oracleCard({
                    name: "Marsh Flitter",
                    oracleText:
                        "Sacrifice a Goblin: This creature has base power and toughness 3/3 until end of turn.",
                })
            ).activatedAbilities?.[0]?.effects
        ).toEqual([
            {
                op: "setBasePT",
                target: { ref: "$source" },
                power: 3,
                toughness: 3,
                duration: EOT,
            },
        ]);
    });

    it("a group behind the plural verb: Greensleeves", () => {
        expect(
            compiled(
                spell(
                    "Until end of turn, creatures you control have base power and toughness 8/8 and gain trample."
                )
            ).effects
        ).toMatchObject([
            {
                op: "forEach",
                select: { set: "permanents", controller: "controller" },
                effects: [
                    { op: "setBasePT", power: 8, toughness: 8 },
                    { op: "grantAbility", ability: "trample" },
                ],
            },
        ]);
    });

    it("the duration first, and the keywords gained: Water Wings", () => {
        expect(
            compiled(
                spell(
                    "Until end of turn, target creature you control has base power and toughness 4/4 and gains flying and hexproof."
                )
            ).effects
        ).toEqual([
            {
                op: "setBasePT",
                target: { target: 0 },
                power: 4,
                toughness: 4,
                duration: EOT,
            },
            {
                op: "grantAbility",
                target: { target: 0 },
                ability: "flying",
                duration: EOT,
            },
            {
                op: "grantAbility",
                target: { target: 0 },
                ability: "hexproof",
                duration: EOT,
            },
        ]);
    });
});

describe("set base P/T frame — refused neighbours", () => {
    it.each([
        [
            "a value of X: Biomass Mutation",
            "Creatures you control have base power and toughness X/X until end of turn.",
        ],
        [
            "a group the mass subject does not name: Flatline",
            "Creatures your opponents control have base power and toughness 0/1 until end of turn.",
        ],
        [
            "another duration: Mass Diminish",
            "Until your next turn, creatures target player controls have base power and toughness 1/1.",
        ],
        [
            "no duration at all",
            "Target creature has base power and toughness 1/1.",
        ],
        [
            "a grant that is no keyword",
            "Until end of turn, target creature has base power and toughness 4/4 and gains all creature types.",
        ],
        [
            "a serial list of verbs: Wings of Velis Vel",
            "Until end of turn, target creature has base power and toughness 4/4, gains all creature types, and gains flying.",
        ],
        [
            "a type that is no creature type",
            "Until end of turn, target creature has base power and toughness 4/4 and becomes an Equipment in addition to its other creature types.",
        ],
        [
            "the plural verb behind one object",
            "Target creature have base power and toughness 4/4 until end of turn.",
        ],
        [
            "a second verb of the other number",
            "Until end of turn, target creature has base power and toughness 4/4 and gain flying.",
        ],
    ])("%s", (_label, oracleText) => {
        expect(compileCard(spell(oracleText)).state).toBe("unparsed");
    });
});

describe("set base P/T frame — behaviour", () => {
    const creature = (id: string, subtypes: string[]): CardDefinition => ({
        id,
        name: id,
        rarity: "common",
        types: ["Creature"],
        subtypes,
        manaCost: { G: 1 },
        power: 1,
        toughness: 1,
    });

    it("makes your Elves 5/5 Dinosaurs, through the wire (CR 611.2c, 205.1b)", () => {
        const shepherd: CardDefinition = {
            ...compiled(SHEPHERD),
            id: "base-pt-shepherd",
            rarity: "mythic",
        };
        const elf = creature("base-pt-elf", ["Elf", "Druid"]);
        const bear = creature("base-pt-bear", ["Bear"]);
        withTemporaryDefinition(shepherd, () =>
            withTemporaryDefinition(elf, () =>
                withTemporaryDefinition(bear, () => {
                    const source = makeInstance(shepherd.id, { id: "source" });
                    const state = makeState({
                        players: [
                            makePlayer("p1", {
                                battlefield: [
                                    source,
                                    makeInstance(elf.id, { id: "elf" }),
                                    makeInstance(bear.id, { id: "bear" }),
                                ],
                            }),
                            makePlayer("p2", {
                                battlefield: [
                                    makeInstance(elf.id, {
                                        id: "theirs",
                                        controllerId: "p2",
                                        ownerId: "p2",
                                    }),
                                ],
                            }),
                        ],
                    });
                    const ability = shepherd.activatedAbilities![0]!;
                    resolveActivated(state, source, ability.id);
                    const projected = projectPublicState(state, 1, "p1");
                    for (const view of [state, projected]) {
                        const read = (id: string) => {
                            const card = view.players
                                .flatMap((p) => p.battlefield)
                                .find((c) => c.id === id)!;
                            return [
                                getEffectivePower(view as never, card as never),
                                getEffectiveToughness(
                                    view as never,
                                    card as never
                                ),
                                card.subtypes,
                            ];
                        };
                        expect(read("elf")).toEqual([
                            5,
                            5,
                            ["Elf", "Druid", "Dinosaur"],
                        ]);
                        expect(read("source").slice(0, 2)).toEqual([5, 5]);
                        expect(read("bear")).toEqual([1, 1, ["Bear"]]);
                        expect(read("theirs")).toEqual([
                            1,
                            1,
                            ["Elf", "Druid"],
                        ]);
                    }
                })
            )
        );
    });
});
