// Characteristics compared to a value (issue #14033): two forms of the
// Bloomburrow cluster.
//
//  1. "with power or toughness N or greater" — a target filter that bounds
//     EITHER value (CR 208.1), the lower-bound twin of Warping Wail's
//     "1 or less", lowered onto `TargetRequirement.powerOrToughnessFilter`.
//  2. "draw cards equal to the number of <kind> counters on this <permanent>"
//     — the source's own counter tally (CR 122.1), read from last known
//     information once the cost sacrificed it (CR 608.2h), lowered onto the
//     `counters` value. Its card also prints "When this enchantment enters
//     and whenever you expend 4, put a stash counter on it": behind a union
//     head where only one half names an object, and that object is the
//     source, "it" is the source.
//
// GOLDENS compile real corpus rows whole; REFUSALS pin the neighbours each
// rule must not read.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import type { OracleCard } from "../types";
import { oracleCard } from "./oracle.fixture";

/** Repel Calamity's corpus row, verbatim (`data/oracle-corpus.json.gz`). */
const REPEL_CALAMITY: OracleCard = {
    oracleId: "ba58f508-8036-496c-8a2f-c1e410165e93",
    name: "Repel Calamity",
    manaCost: "{1}{W}",
    typeLine: "Instant",
    oracleText: "Destroy target creature with power or toughness 4 or greater.",
    layout: "normal",
};

/** Hoarder's Overflow's corpus row, verbatim. */
const HOARDERS_OVERFLOW: OracleCard = {
    oracleId: "75f7d9c7-5d52-4bfe-a730-62fef187b8b8",
    name: "Hoarder's Overflow",
    manaCost: "{1}{R}",
    typeLine: "Enchantment",
    oracleText:
        "When this enchantment enters and whenever you expend 4, put a stash counter on it. (You expend 4 as you spend your fourth total mana to cast spells during a turn.)\n{1}{R}, Sacrifice this enchantment: Discard your hand, then draw cards equal to the number of stash counters on this enchantment.",
    layout: "normal",
};

function card(typeLine: string, oracleText: string): OracleCard {
    return oracleCard({
        name: "Comparison Probe",
        manaCost: "{1}{R}",
        typeLine,
        oracleText,
        ...(typeLine.startsWith("Creature")
            ? {}
            : { power: undefined, toughness: undefined }),
    });
}

/** Compile a card and return its definition, failing the test if refused. */
function compiled(oracle: OracleCard) {
    const outcome = compileCard(oracle);
    if (outcome.state === "unparsed")
        throw new Error(
            `${oracle.name} unparsed: ${JSON.stringify(outcome.gaps)}`
        );
    return outcome.definition;
}

describe("characteristics compared to a value — goldens (CR 208.1, CR 122.1)", () => {
    it("Repel Calamity: power OR toughness at least 4 is one disjunctive bound", () => {
        expect(compileCard(REPEL_CALAMITY).state).toBe("ready");
        expect(sortKeys(compiled(REPEL_CALAMITY))).toEqual(
            sortKeys({
                name: "Repel Calamity",
                types: ["Instant"],
                manaCost: { X: 1, W: 1 },
                oracleText: REPEL_CALAMITY.oracleText,
                effects: [{ op: "destroy", target: { target: 0 } }],
                targetRequirement: {
                    type: "Creature",
                    count: 1,
                    powerOrToughnessFilter: { min: 4 },
                },
            })
        );
    });

    it("Hoarder's Overflow: the draw reads the source's stash counters; the union head's \"it\" is the source", () => {
        expect(compileCard(HOARDERS_OVERFLOW).state).toBe("ready");
        expect(sortKeys(compiled(HOARDERS_OVERFLOW))).toEqual(
            sortKeys({
                name: "Hoarder's Overflow",
                types: ["Enchantment"],
                manaCost: { X: 1, R: 1 },
                oracleText: HOARDERS_OVERFLOW.oracleText,
                activatedAbilities: [
                    {
                        id: "hoarder-s-overflow-ability",
                        oracleText:
                            "{1}{R}, Sacrifice this enchantment: Discard your hand, then draw cards equal to the number of stash counters on this enchantment.",
                        cost: { mana: { X: 1, R: 1 }, sacrifice: true },
                        useStack: true,
                        effects: [
                            { op: "discard", player: "controller" },
                            {
                                op: "draw",
                                player: "controller",
                                count: {
                                    counters: {
                                        of: { ref: "$source" },
                                        type: "stash",
                                    },
                                },
                            },
                        ],
                    },
                ],
                triggerDescriptors: [
                    {
                        id: "hoarder-s-overflow-trigger",
                        oracleText:
                            "When this enchantment enters and whenever you expend 4, put a stash counter on it.",
                        head: {
                            kind: "union",
                            heads: [
                                { kind: "entered", scope: "self" },
                                { kind: "expend", scope: "you", amount: 4 },
                            ],
                        },
                        effects: [
                            {
                                op: "counters",
                                action: "add",
                                counter: "stash",
                                target: { ref: "$source" },
                                count: 1,
                            },
                        ],
                    },
                ],
            })
        );
    });
});

/** The first gap of a refused card; throws if it compiled. */
function firstGap(oracle: OracleCard) {
    const outcome = compileCard(oracle);
    if (outcome.state !== "unparsed")
        throw new Error(`${oracle.name} compiled; a refusal was expected`);
    return outcome.gaps[0]!;
}

describe("characteristics compared to a value — refusals (fail-closed)", () => {
    it("a sweep does not read the power-or-toughness bound (only the target reader lowers it)", () => {
        expect(
            firstGap(
                card(
                    "Sorcery",
                    "Destroy each creature with power or toughness 4 or greater."
                )
            ).attribution?.span
        ).toBe("powerOrToughnessFilter");
    });

    it("two power-or-toughness clauses on one noun are refused", () => {
        expect(
            compileCard(
                card(
                    "Instant",
                    "Destroy target creature with power or toughness 1 or less with power or toughness 4 or greater."
                )
            ).state
        ).toBe("unparsed");
    });

    it("counters on an object other than the source are not the source's tally", () => {
        expect(
            compileCard(
                card(
                    "Enchantment",
                    "{1}{R}, Sacrifice this enchantment: Draw cards equal to the number of stash counters on target artifact."
                )
            ).state
        ).toBe("unparsed");
    });

    it('a union whose halves both name no object leaves "it" unbound', () => {
        expect(
            firstGap(
                card(
                    "Enchantment",
                    "Whenever you expend 4 and whenever you gain life, put a stash counter on it."
                )
            ).reason
        ).toBe('"it" names no object at this site');
    });
});
