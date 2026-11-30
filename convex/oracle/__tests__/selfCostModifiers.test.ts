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

/** A real corpus row with only its first line kept, so the refusal is the
 *  cost-modifier clause's own and no other line can mask it. */
function firstLine(card: OracleCard): OracleCard {
    return { ...card, oracleText: card.oracleText.split("\n")[0]! };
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

    it("a target condition (Dire Downdraft) is another form", () => {
        const direDowndraft = oracleCard({
            oracleId: "a45065e9-951a-4c6d-80b6-bd86a49f7439",
            name: "Dire Downdraft",
            manaCost: "{3}{U}",
            typeLine: "Instant",
            oracleText:
                "This spell costs {1} less to cast if it targets an attacking or tapped creature.\nTarget creature's owner puts it on their choice of the top or bottom of their library.",
            power: undefined,
            toughness: undefined,
        });
        expect(refusedSpans(firstLine(direDowndraft))).toEqual([
            "This spell costs {1} less to cast if it targets an attacking or tapped creature",
        ]);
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

    it("a reduction per permanent sacrificed as a cost (Rottenmouth Viper) stays refused", () => {
        const rottenmouthViper = oracleCard({
            oracleId: "2c75623c-59f4-4449-ab43-9d1225185ad9",
            name: "Rottenmouth Viper",
            manaCost: "{5}{B}",
            typeLine: "Creature — Elemental Snake",
            oracleText:
                "As an additional cost to cast this spell, you may sacrifice any number of nonland permanents. This spell costs {1} less to cast for each permanent sacrificed this way.",
            power: "6",
            toughness: "6",
        });
        expect(refusedSpans(rottenmouthViper)).toHaveLength(1);
    });

    it("a reduction for the first spell each turn (Eluge) stays refused", () => {
        const eluge = oracleCard({
            oracleId: "027989e7-20c4-4773-b6b4-20337cc5fe8c",
            name: "Eluge, the Shoreless Sea",
            manaCost: "{1}{U}{U}{U}",
            typeLine: "Legendary Creature — Elemental Fish",
            oracleText:
                "The first instant or sorcery spell you cast each turn costs {U} (or {1}) less to cast for each land you control with a flood counter on it.",
            power: "4",
            toughness: "4",
        });
        expect(refusedSpans(eluge)).toHaveLength(1);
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

    it("Baylen's four-token line stops at the later sentence's \"It\" (no referent binding)", () => {
        const baylen = oracleCard({
            oracleId: "73dc28a7-37ac-4b16-aa00-967c9c44d979",
            name: "Baylen, the Haymaker",
            manaCost: "{R}{G}{W}",
            typeLine: "Legendary Creature — Rabbit Warrior",
            oracleText:
                "Tap four untapped tokens you control: Put three +1/+1 counters on Baylen. It gains trample until end of turn.",
            power: "4",
            toughness: "3",
        });
        expect(refusedSpans(baylen)).toEqual(["It"]);
    });
});
