// Cost modifiers a card prints about ITSELF (issue #10362): the self cost
// reductions of CR 601.2f, a tap cost paid with tokens (CR 118.3, CR 111.1),
// and the Vehicle self-animation those tokens buy (CR 301.7b).
//
//  1. GOLDEN fixtures — a real corpus row compiled whole must produce exactly
//     this Compiled Definition, one per accepted form:
//       - "costs {N} less to cast if you control a <descriptor>" (Pearl of Wisdom)
//       - "for each instant and sorcery card in your graveyard" (Tolarian Terror)
//       - "for each creature card you own in exile and in your graveyard"
//         (Huskburster Swarm)
//       - "where X is the number of cards in your graveyard that are instant
//         cards, sorcery cards, and/or have an Adventure" (Hearth Elemental)
//       - "Tap two untapped tokens you control" + "This Vehicle becomes an
//         artifact creature until end of turn" (Tangle Tumbler)
//  2. REFUSALS — the printed neighbours the rules must NOT read, so fail-closed
//     is pinned rather than assumed.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { activationCostRule } from "../grammar/shared/cost";
import type { OracleCard } from "../types";
import { oracleCard, parseContext } from "./oracle.fixture";

/** Pearl of Wisdom's corpus row, verbatim (`data/oracle-corpus.json.gz`). */
const PEARL_OF_WISDOM: OracleCard = {
    oracleId: "91ddd2bd-2dec-4670-8edb-e89c009b2187",
    name: "Pearl of Wisdom",
    manaCost: "{2}{U}",
    typeLine: "Sorcery",
    oracleText:
        "This spell costs {1} less to cast if you control an Otter.\nDraw two cards.",
    layout: "normal",
};

/** Tolarian Terror's corpus row, verbatim (`data/oracle-corpus.json.gz`). */
const TOLARIAN_TERROR: OracleCard = {
    oracleId: "b9d0f2e1-62c2-44fd-ad38-471daf17bb0a",
    name: "Tolarian Terror",
    manaCost: "{6}{U}",
    typeLine: "Creature — Serpent",
    oracleText:
        "This spell costs {1} less to cast for each instant and sorcery card in your graveyard.\nWard {2} (Whenever this creature becomes the target of a spell or ability an opponent controls, counter it unless that player pays {2}.)",
    power: "5",
    toughness: "5",
    layout: "normal",
};

/** Huskburster Swarm's corpus row, verbatim (`data/oracle-corpus.json.gz`). */
const HUSKBURSTER_SWARM: OracleCard = {
    oracleId: "faefb352-575c-49f7-9f7a-96f2279a077b",
    name: "Huskburster Swarm",
    manaCost: "{7}{B}",
    typeLine: "Creature — Elemental Insect",
    oracleText:
        "This spell costs {1} less to cast for each creature card you own in exile and in your graveyard.\nMenace, deathtouch",
    power: "6",
    toughness: "6",
    layout: "normal",
};

/** Hearth Elemental's corpus row, verbatim (`data/oracle-corpus.json.gz`). */
const HEARTH_ELEMENTAL: OracleCard = {
    oracleId: "f01cf0c5-0ac6-4ad3-8642-dd21c8e8563e",
    name: "Hearth Elemental // Stoke Genius",
    manaCost: "{5}{R} // {1}{R}",
    typeLine: "Creature — Elemental // Sorcery — Adventure",
    oracleText: "",
    power: "4",
    toughness: "5",
    layout: "adventure",
    faces: [
        {
            name: "Hearth Elemental",
            manaCost: "{5}{R}",
            typeLine: "Creature — Elemental",
            oracleText:
                "This spell costs {X} less to cast, where X is the number of cards in your graveyard that are instant cards, sorcery cards, and/or have an Adventure.",
            power: "4",
            toughness: "5",
        },
        {
            name: "Stoke Genius",
            manaCost: "{1}{R}",
            typeLine: "Sorcery — Adventure",
            oracleText:
                "Discard your hand, then draw two cards. (Then exile this card. You may cast the creature later from exile.)",
        },
    ],
};

/** Tangle Tumbler's corpus row, verbatim (`data/oracle-corpus.json.gz`). */
const TANGLE_TUMBLER: OracleCard = {
    oracleId: "0d81ea20-5e7d-4eea-b0ba-fe688f27df94",
    name: "Tangle Tumbler",
    manaCost: "{3}",
    typeLine: "Artifact — Vehicle",
    oracleText:
        "Vigilance\n{3}, {T}: Put a +1/+1 counter on target creature.\nTap two untapped tokens you control: This Vehicle becomes an artifact creature until end of turn.",
    power: "6",
    toughness: "6",
    layout: "normal",
};

/** The compiled card's definition, or the failure that stopped it. */
function compiled(card: OracleCard) {
    const outcome = compileCard(card);
    expect(outcome.state).toBe("ready");
    return outcome.state === "ready" ? outcome.definition : undefined;
}

describe("self cost reductions and token tap costs — golden fixtures (CR 601.2f, CR 118.3)", () => {
    it("Pearl of Wisdom: a flat reduction gated on controlling an Otter", () => {
        expect(compiled(PEARL_OF_WISDOM)).toEqual({
            name: "Pearl of Wisdom",
            types: ["Sorcery"],
            manaCost: {
                X: 2,
                U: 1,
            },
            oracleText:
                "This spell costs {1} less to cast if you control an Otter.\nDraw two cards.",
            selfCostReduction: {
                costReduction: {
                    X: 1,
                },
                ifControls: {
                    subtypes: ["Otter"],
                },
            },
            effects: [
                {
                    op: "draw",
                    player: "controller",
                    count: 2,
                },
            ],
        });
    });

    it("Tolarian Terror: one less per instant and sorcery card in the graveyard", () => {
        expect(compiled(TOLARIAN_TERROR)).toEqual({
            name: "Tolarian Terror",
            types: ["Creature"],
            subtypes: ["Serpent"],
            manaCost: {
                X: 6,
                U: 1,
            },
            power: 5,
            toughness: 5,
            oracleText:
                "This spell costs {1} less to cast for each instant and sorcery card in your graveyard.\nWard {2} (Whenever this creature becomes the target of a spell or ability an opponent controls, counter it unless that player pays {2}.)",
            staticAbilities: ["ward {2}"],
            selfCostReduction: {
                costReduction: {
                    perCount: {
                        X: 1,
                    },
                    countMode: "owned-cards",
                    cardTypes: ["Instant", "Sorcery"],
                    zones: ["graveyard"],
                },
            },
        });
    });

    it("Huskburster Swarm: one less per creature card owned in exile and in the graveyard", () => {
        expect(compiled(HUSKBURSTER_SWARM)).toEqual({
            name: "Huskburster Swarm",
            types: ["Creature"],
            subtypes: ["Elemental", "Insect"],
            manaCost: {
                X: 7,
                B: 1,
            },
            power: 6,
            toughness: 6,
            oracleText:
                "This spell costs {1} less to cast for each creature card you own in exile and in your graveyard.\nMenace, deathtouch",
            staticAbilities: ["menace", "deathtouch"],
            selfCostReduction: {
                costReduction: {
                    perCount: {
                        X: 1,
                    },
                    countMode: "owned-cards",
                    cardTypes: ["Creature"],
                    zones: ["exile", "graveyard"],
                },
            },
        });
    });

    it("Hearth Elemental: one less per instant, sorcery or Adventure card in the graveyard", () => {
        expect(compiled(HEARTH_ELEMENTAL)).toMatchObject({
            name: "Hearth Elemental",
            selfCostReduction: {
                costReduction: {
                    perCount: { X: 1 },
                    countMode: "owned-cards",
                    cardTypes: ["Instant", "Sorcery"],
                    orHasAdventure: true,
                    zones: ["graveyard"],
                },
            },
            insetSpell: { name: "Stoke Genius", kind: "adventure" },
        });
    });

    it("Tangle Tumbler: two untapped tokens animate the Vehicle at its printed P/T", () => {
        expect(compiled(TANGLE_TUMBLER)).toEqual({
            name: "Tangle Tumbler",
            types: ["Artifact"],
            subtypes: ["Vehicle"],
            manaCost: {
                X: 3,
            },
            oracleText:
                "Vigilance\n{3}, {T}: Put a +1/+1 counter on target creature.\nTap two untapped tokens you control: This Vehicle becomes an artifact creature until end of turn.",
            staticAbilities: ["vigilance"],
            activatedAbilities: [
                {
                    id: "tangle-tumbler-ability",
                    oracleText:
                        "{3}, {T}: Put a +1/+1 counter on target creature.",
                    cost: {
                        mana: {
                            X: 3,
                        },
                        tap: true,
                    },
                    useStack: true,
                    effects: [
                        {
                            op: "counters",
                            action: "add",
                            counter: "+1/+1",
                            target: {
                                target: 0,
                            },
                            count: 1,
                        },
                    ],
                    targetRequirement: {
                        type: "Creature",
                        count: 1,
                    },
                },
                {
                    id: "tangle-tumbler-ability-2",
                    oracleText:
                        "Tap two untapped tokens you control: This Vehicle becomes an artifact creature until end of turn.",
                    cost: {
                        tapOtherFilter: {
                            filter: {
                                isToken: true,
                                controllerRelation: "you",
                            },
                            count: 2,
                        },
                    },
                    useStack: true,
                    effects: [
                        {
                            op: "animate",
                            target: {
                                ref: "$source",
                            },
                            power: 6,
                            toughness: 6,
                            duration: {
                                phase: "end-of-turn",
                            },
                        },
                    ],
                    animatesSelf: true,
                },
            ],
        });
    });
});

/** The gap a refused row stops at: the span its attribution names. */
function refusedSpans(card: OracleCard): string[] {
    const outcome = compileCard(card);
    expect(outcome.state).toBe("unparsed");
    return outcome.state === "unparsed"
        ? outcome.gaps.map((gap) => gap.attribution?.span ?? gap.fragment)
        : [];
}

describe("self cost reductions and token tap costs — refused neighbours", () => {
    it("a count in the controls clause (Arwen's Gift) is another form", () => {
        const arwensGift = oracleCard({
            oracleId: "13ac12db-d04b-4211-90df-886e1c597e8f",
            name: "Arwen's Gift",
            manaCost: "{3}{U}",
            typeLine: "Sorcery",
            oracleText:
                "This spell costs {1} less to cast if you control two or more legendary creatures.\nScry 2, then draw two cards.",
            power: undefined,
            toughness: undefined,
        });
        expect(refusedSpans(arwensGift)).toContain(
            "This spell costs {1} less to cast if you control two or more legendary creatures"
        );
    });

    it("a census with no fixture (Hollow Marauder's creature cards) stays refused", () => {
        const hollowMarauder = oracleCard({
            oracleId: "1a4075f3-6c18-4cbe-99e0-f403dd78a7b0",
            name: "Hollow Marauder",
            manaCost: "{6}{B}",
            typeLine: "Creature — Specter Rogue",
            oracleText:
                "This spell costs {1} less to cast for each creature card in your graveyard.",
            power: "4",
            toughness: "2",
        });
        expect(refusedSpans(hollowMarauder)).toEqual([
            "This spell costs {1} less to cast for each creature card in your graveyard",
        ]);
    });

    it("a numbered census the grammar has no fixture for stays refused", () => {
        const span =
            "This spell costs {X} less to cast, where X is the number of cards in your graveyard that are instant cards and/or have an Adventure";
        const probe = oracleCard({
            manaCost: "{5}{R}",
            typeLine: "Creature — Elemental",
            oracleText: `${span}.`,
            power: "4",
            toughness: "5",
        });
        expect(refusedSpans(probe)).toEqual([span]);
    });

    it("tapping untapped CREATURES on a Vehicle (Honeymoon Hearse) still refuses: the source could pay itself", () => {
        const honeymoonHearse = oracleCard({
            oracleId: "87925405-072b-49d6-97c0-fc3a13c10d07",
            name: "Honeymoon Hearse",
            manaCost: "{2}{R}",
            typeLine: "Artifact — Vehicle",
            oracleText:
                "Tap two untapped creatures you control: This Vehicle becomes an artifact creature until end of turn.",
            power: "5",
            toughness: "5",
        });
        expect(refusedSpans(honeymoonHearse)).toEqual([
            "Tap two untapped creatures you control",
        ]);
    });

    it("the token tap cost reads on a printed creature, never on a granted ability's host", () => {
        const span = "Tap two untapped tokens you control";
        const printed = activationCostRule.run(
            span,
            parseContext(
                oracleCard({
                    typeLine: "Legendary Creature — Rabbit Warrior",
                    oracleText: "",
                })
            )
        );
        expect(printed.ok).toBe(true);
        const context = parseContext(oracleCard({ oracleText: "" }));
        const granted = activationCostRule.run(span, {
            ...context,
            typeLine: { ...context.typeLine, hostTypeOnly: true },
        });
        expect(granted.ok).toBe(false);
    });

    it("the Vehicle animation reads only on a noncreature artifact Vehicle", () => {
        const notAVehicle = oracleCard({
            name: "Not A Vehicle",
            manaCost: "{3}",
            typeLine: "Artifact",
            oracleText:
                "Tap two untapped tokens you control: This Vehicle becomes an artifact creature until end of turn.",
            // A numeric P/T, so the Vehicle check is the ONLY guard refusing it.
            power: "6",
            toughness: "6",
        });
        expect(refusedSpans(notAVehicle)).toEqual([
            "This Vehicle becomes an artifact creature until end of turn",
        ]);
        const starPowered = oracleCard({
            ...TANGLE_TUMBLER,
            oracleText:
                "Tap two untapped tokens you control: This Vehicle becomes an artifact creature until end of turn.",
            power: "*",
            toughness: "6",
        });
        expect(refusedSpans(starPowered)).toEqual([
            "This Vehicle becomes an artifact creature until end of turn",
        ]);
    });
});
