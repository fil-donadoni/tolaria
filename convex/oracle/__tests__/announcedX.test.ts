// The announced X read on two surfaces (CR 107.3a — "any X in [a spell's]
// mana cost or in any alternative cost … equals the announced value"):
//
//  1. an ALTERNATIVE cost whose hand pitch names it — "You may exile a black
//     card with mana value X from your hand rather than pay this spell's mana
//     cost" (the Shoal cycle) — and the Force cycle's pitch behind "If it's
//     not your turn" (CR 118.9);
//  2. a pump whose X no tail defines — "Target creature gets -X/-X until end
//     of turn" — reading the X its source announced.
//
// GOLDEN fixtures (one real corpus card per accepted form, whole definition),
// then the REFUSED neighbours.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { oracleCard } from "./oracle.fixture";

function card(
    name: string,
    manaCost: string,
    typeLine: string,
    oracleText: string
) {
    return oracleCard({
        name,
        manaCost,
        oracleText,
        typeLine,
        power: undefined,
        toughness: undefined,
    });
}

function expectDefinition(
    c: ReturnType<typeof oracleCard>,
    expected: Record<string, unknown>
) {
    const outcome = compileCard(c);
    if (outcome.state === "unparsed")
        throw new Error(`${c.name} unparsed: ${JSON.stringify(outcome.gaps)}`);
    expect(sortKeys(outcome.definition)).toEqual(sortKeys(expected));
}

describe("announced X — golden fixtures (CR 107.3a / 118.9)", () => {
    it("alternative cost: a pitch of mana value X, beside a -X/-X pump (Sickening Shoal)", () => {
        const expected = {
            name: "Sickening Shoal",
            types: ["Instant"],
            subtypes: ["Arcane"],
            manaCost: {
                X: "X",
                B: 2,
            },
            oracleText:
                "You may exile a black card with mana value X from your hand rather than pay this spell's mana cost.\nTarget creature gets -X/-X until end of turn.",
            effects: [
                {
                    op: "pump",
                    target: {
                        target: 0,
                    },
                    power: {
                        negate: {
                            X: true,
                        },
                    },
                    toughness: {
                        negate: {
                            X: true,
                        },
                    },
                    duration: {
                        phase: "end-of-turn",
                    },
                },
            ],
            targetRequirement: {
                type: "Creature",
                count: 1,
            },
            alternativeCosts: [
                {
                    id: "pitch-exile-black-mana-value-x",
                    description:
                        "Exile a black card with mana value X from your hand",
                    hand: {
                        action: "exile",
                        requirements: [
                            {
                                filter: {
                                    color: "B",
                                    manaValueEquals: {
                                        X: true,
                                    },
                                },
                                count: 1,
                            },
                        ],
                    },
                },
            ],
        };
        expectDefinition(
            card(
                "Sickening Shoal",
                "{X}{B}{B}",
                "Instant \u2014 Arcane",
                expected.oracleText
            ),
            expected
        );
    });

    it("alternative cost: a red pitch of mana value X, beside a +X/+0 pump (Blazing Shoal)", () => {
        const expected = {
            name: "Blazing Shoal",
            types: ["Instant"],
            subtypes: ["Arcane"],
            manaCost: {
                X: "X",
                R: 2,
            },
            oracleText:
                "You may exile a red card with mana value X from your hand rather than pay this spell's mana cost.\nTarget creature gets +X/+0 until end of turn.",
            effects: [
                {
                    op: "pump",
                    target: {
                        target: 0,
                    },
                    power: {
                        X: true,
                    },
                    toughness: 0,
                    duration: {
                        phase: "end-of-turn",
                    },
                },
            ],
            targetRequirement: {
                type: "Creature",
                count: 1,
            },
            alternativeCosts: [
                {
                    id: "pitch-exile-red-mana-value-x",
                    description:
                        "Exile a red card with mana value X from your hand",
                    hand: {
                        action: "exile",
                        requirements: [
                            {
                                filter: {
                                    color: "R",
                                    manaValueEquals: {
                                        X: true,
                                    },
                                },
                                count: 1,
                            },
                        ],
                    },
                },
            ],
        };
        expectDefinition(
            card(
                "Blazing Shoal",
                "{X}{R}{R}",
                "Instant \u2014 Arcane",
                expected.oracleText
            ),
            expected
        );
    });

    it('alternative cost: a pitch behind "If it\'s not your turn" (Force of Despair)', () => {
        const expected = {
            name: "Force of Despair",
            types: ["Instant"],
            manaCost: {
                X: 1,
                B: 2,
            },
            oracleText:
                "If it's not your turn, you may exile a black card from your hand rather than pay this spell's mana cost.\nDestroy all creatures that entered this turn.",
            effects: [
                {
                    op: "forEach",
                    select: {
                        set: "permanents",
                        zone: "battlefield",
                        filter: {
                            type: "Creature",
                            enteredThisTurn: true,
                        },
                    },
                    effects: [
                        {
                            op: "destroy",
                            target: {
                                ref: "$each",
                            },
                        },
                    ],
                },
            ],
            alternativeCosts: [
                {
                    id: "pitch-exile-black",
                    description: "Exile a black card from your hand",
                    hand: {
                        action: "exile",
                        requirements: [
                            {
                                filter: {
                                    color: "B",
                                },
                                count: 1,
                            },
                        ],
                    },
                    condition: {
                        kind: "not-your-turn",
                    },
                },
            ],
        };
        expectDefinition(
            card(
                "Force of Despair",
                "{1}{B}{B}",
                "Instant",
                expected.oracleText
            ),
            expected
        );
    });

    it("pump: -X/-X by the spell's announced X (Death Wind)", () => {
        const expected = {
            name: "Death Wind",
            types: ["Instant"],
            manaCost: {
                X: "X",
                B: 1,
            },
            oracleText: "Target creature gets -X/-X until end of turn.",
            effects: [
                {
                    op: "pump",
                    target: {
                        target: 0,
                    },
                    power: {
                        negate: {
                            X: true,
                        },
                    },
                    toughness: {
                        negate: {
                            X: true,
                        },
                    },
                    duration: {
                        phase: "end-of-turn",
                    },
                },
            ],
            targetRequirement: {
                type: "Creature",
                count: 1,
            },
        };
        expectDefinition(
            card("Death Wind", "{X}{B}", "Instant", expected.oracleText),
            expected
        );
    });

    it("pump: +X/+X by the spell's announced X (Untamed Might)", () => {
        const expected = {
            name: "Untamed Might",
            types: ["Instant"],
            manaCost: {
                X: "X",
                G: 1,
            },
            oracleText: "Target creature gets +X/+X until end of turn.",
            effects: [
                {
                    op: "pump",
                    target: {
                        target: 0,
                    },
                    power: {
                        X: true,
                    },
                    toughness: {
                        X: true,
                    },
                    duration: {
                        phase: "end-of-turn",
                    },
                },
            ],
            targetRequirement: {
                type: "Creature",
                count: 1,
            },
        };
        expectDefinition(
            card("Untamed Might", "{X}{G}", "Instant", expected.oracleText),
            expected
        );
    });

    it("pump: +X/+0 by an activation's announced X, with a keyword grant (Kessig Wolf Run)", () => {
        const expected = {
            name: "Kessig Wolf Run",
            types: ["Land"],
            oracleText:
                "{T}: Add {C}.\n{X}{R}{G}, {T}: Target creature gets +X/+0 and gains trample until end of turn.",
            activatedAbilities: [
                {
                    id: "kessig-wolf-run-mana",
                    oracleText: "{T}: Add {C}.",
                    cost: {
                        tap: true,
                    },
                    useStack: false,
                    manaProduced: {
                        C: 1,
                    },
                },
                {
                    id: "kessig-wolf-run-ability-2",
                    oracleText:
                        "{X}{R}{G}, {T}: Target creature gets +X/+0 and gains trample until end of turn.",
                    cost: {
                        mana: {
                            X: "X",
                            R: 1,
                            G: 1,
                        },
                        tap: true,
                    },
                    useStack: true,
                    effects: [
                        {
                            op: "pump",
                            target: {
                                target: 0,
                            },
                            power: {
                                X: true,
                            },
                            toughness: 0,
                            duration: {
                                phase: "end-of-turn",
                            },
                        },
                        {
                            op: "grantAbility",
                            target: {
                                target: 0,
                            },
                            ability: "trample",
                            duration: {
                                phase: "end-of-turn",
                            },
                        },
                    ],
                    targetRequirement: {
                        type: "Creature",
                        count: 1,
                    },
                },
            ],
        };
        expectDefinition(
            card("Kessig Wolf Run", "", "Land", expected.oracleText),
            expected
        );
    });
});

describe("announced X — refused neighbours (fail-closed)", () => {
    const REFUSED: [string, string, string][] = [
        [
            "a pitch whose mana value is bounded, not equal to X",
            "{X}{B}{B}",
            "You may exile a black card with mana value X or less from your hand rather than pay this spell's mana cost.",
        ],
        [
            "a pitch behind another turn condition",
            "{1}{B}{B}",
            "If it's your turn, you may exile a black card from your hand rather than pay this spell's mana cost.",
        ],
        [
            "a turn-gated pitch of mana value X (no corpus card prints it)",
            "{X}{B}{B}",
            "If it's not your turn, you may exile a black card with mana value X from your hand rather than pay this spell's mana cost.",
        ],
        [
            "a pump by X on a spell that announces no {X}",
            "{2}{B}",
            "Target creature gets -X/-X until end of turn.",
        ],
        [
            "a pump by X on its toughness alone",
            "{X}{B}",
            "Target creature gets +0/-X until end of turn.",
        ],
    ];
    for (const [label, manaCost, oracleText] of REFUSED)
        it(label, () => {
            expect(
                compileCard(card("Probe", manaCost, "Instant", oracleText))
                    .state
            ).toBe("unparsed");
        });
});
