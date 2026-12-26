// "<creature> deals damage equal to (twice) its power to <creature>" — the
// one-sided bite (issue #10361): a creature OTHER than the source deals damage
// equal to its own power, lowered to `dealDamage` sourced from that creature
// with its live power (`$target<N>.power`). CR 120.1 (the dealer is the
// source), CR 208.1 (power), CR 608.2h (read as the damage is dealt).
//
//  1. GOLDENS — real corpus cards compiled whole: Rabid Bite and Polliwallop
//     are `GOLDEN_FIXTURES` rows (their runtime amount is a card-dependent
//     smoke skip the rows clear); Rabid Gnaw's "Then it" here.
//  2. REFUSALS — the neighbours the rule must not read.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { GOLDEN_FIXTURES } from "../grammar/fixtures";
import { oracleCard } from "./oracle.fixture";

function fixture(name: string) {
    const row = GOLDEN_FIXTURES.find((f) => f.card.name === name);
    if (row === undefined) throw new Error(`no golden fixture for ${name}`);
    return row;
}

function unparsedReason(name: string, typeLine: string, oracleText: string) {
    const outcome = compileCard(
        oracleCard({
            name,
            manaCost: "{1}{G}",
            typeLine,
            oracleText,
            ...(typeLine.startsWith("Creature")
                ? {}
                : { power: undefined, toughness: undefined }),
        })
    );
    expect(outcome.state).toBe("unparsed");
    return outcome.state === "unparsed"
        ? outcome.gaps.map((g) => g.reason).join("\n")
        : "";
}

describe("one-sided bite damage (CR 120.1, CR 208.1)", () => {
    for (const name of ["Rabid Bite", "Polliwallop"]) {
        it(`golden — ${name} (GOLDEN_FIXTURES row)`, () => {
            const row = fixture(name);
            const outcome = compileCard(row.card);
            expect(outcome.state).toBe("ready");
            if (outcome.state === "unparsed") return;
            expect(sortKeys(outcome.definition)).toEqual(
                sortKeys(row.expected)
            );
        });
    }

    it('golden — Rabid Gnaw: "Then it" names the pumped target as the dealer', () => {
        const oracleText =
            "Target creature you control gets +1/+0 until end of turn. Then it deals damage equal to its power to target creature you don't control.";
        const outcome = compileCard(
            oracleCard({
                oracleId: "077ae62d-ed94-4365-a8b7-97fd99cff028",
                name: "Rabid Gnaw",
                manaCost: "{1}{R}",
                typeLine: "Instant",
                oracleText,
                power: undefined,
                toughness: undefined,
            })
        );
        expect(outcome.state).toBe("ready");
        if (outcome.state === "unparsed") return;
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Rabid Gnaw",
                types: ["Instant"],
                manaCost: { X: 1, R: 1 },
                oracleText,
                effects: [
                    {
                        op: "pump",
                        target: { target: 0 },
                        power: 1,
                        toughness: 0,
                        duration: { phase: "end-of-turn" },
                    },
                    {
                        op: "dealDamage",
                        amount: { ref: "$target0.power" },
                        to: { target: 1 },
                        source: { target: 0 },
                    },
                ],
                targetRequirement: {
                    type: "Creature",
                    count: 1,
                    controller: "you",
                },
                additionalTargetRequirements: [
                    { type: "Creature", count: 1, controller: "opponent" },
                ],
            })
        );
    });

    // CR 120.3c — the recipient may be a planeswalker (issue #14371): the two
    // controller spellings the corpus prints, and the "twice" multiplier.
    for (const [name, oracleText, amount] of [
        [
            "Hard-Hitting Question",
            "Target creature you control deals damage equal to its power to target creature or planeswalker you don't control.",
            { ref: "$target0.power" },
        ],
        [
            "Test Rebuke",
            "Target creature you control deals damage equal to its power to target creature or planeswalker an opponent controls.",
            { ref: "$target0.power" },
        ],
        [
            "Test Might",
            "Target creature you control deals damage equal to twice its power to target creature or planeswalker you don't control.",
            { scaled: { value: { ref: "$target0.power" }, times: 2 } },
        ],
    ] as const) {
        it(`golden — ${name}: bites a creature or planeswalker`, () => {
            const outcome = compileCard(
                oracleCard({
                    name,
                    manaCost: "{G}",
                    typeLine: "Sorcery",
                    oracleText,
                    power: undefined,
                    toughness: undefined,
                })
            );
            expect(outcome.state).toBe("ready");
            if (outcome.state === "unparsed") return;
            expect(sortKeys(outcome.definition)).toEqual(
                sortKeys({
                    name,
                    types: ["Sorcery"],
                    manaCost: { G: 1 },
                    oracleText,
                    effects: [
                        {
                            op: "dealDamage",
                            amount,
                            to: { target: 1 },
                            source: { target: 0 },
                        },
                    ],
                    targetRequirement: {
                        type: "Creature",
                        count: 1,
                        controller: "you",
                    },
                    additionalTargetRequirements: [
                        {
                            type: ["Creature", "Planeswalker"],
                            count: 1,
                            controller: "opponent",
                        },
                    ],
                })
            );
        });
    }

    it("refuses a union reaching past creatures and planeswalkers", () => {
        expect(
            unparsedReason(
                "Test Bite",
                "Sorcery",
                "Target creature you control deals damage equal to its power to target creature or enchantment you don't control."
            )
        ).toMatch(/single creature target/);
    });

    // A dies trigger announces one target group (`TARGET_GROUP_HEADS`), and the
    // bite needs two.
    it("refuses the bite on a dies trigger — two target groups at a one-group site", () => {
        expect(
            unparsedReason(
                "Test Talent",
                "Creature — Bear",
                "When this creature dies, target creature you control deals damage equal to its power to target creature you don't control."
            )
        ).toMatch(/2 target groups/);
    });

    it('refuses an anaphoric dealer ("That creature …")', () => {
        expect(
            unparsedReason(
                "Test Bite",
                "Sorcery",
                "That creature deals damage equal to its power to target creature you don't control."
            )
        ).toBeTruthy();
    });

    it("refuses a player recipient — the bite is read creature to creature", () => {
        expect(
            unparsedReason(
                "Test Bite",
                "Sorcery",
                "Target creature you control deals damage equal to its power to target player."
            )
        ).toMatch(/single creature target to a single creature target/);
    });

    it('refuses "twice its power" off the source itself — no corpus card prints it', () => {
        expect(
            unparsedReason(
                "Test Brute",
                "Creature — Bear",
                "{T}, Sacrifice this creature: It deals damage equal to twice its power to target creature."
            )
        ).toBeTruthy();
    });

    // Venom Blast: "other" must exclude the dealer's slot; the recipient
    // phrase reads it as the SOURCE exclusion, which on a spell excludes
    // nothing — so the line stays refused.
    it('refuses "other target creature" — it would not exclude the dealer', () => {
        expect(
            unparsedReason(
                "Venom Blast",
                "Instant",
                "Put two +1/+1 counters on target creature you control. It deals damage equal to its power to up to one other target creature."
            )
        ).toMatch(/exclude the source, not the dealer/);
    });

    it('refuses "Then it" whose announced antecedent is not a creature', () => {
        expect(
            unparsedReason(
                "Test Bite",
                "Sorcery",
                "Tap target artifact. Then it deals damage equal to its power to target creature you don't control."
            )
        ).toMatch(/single creature target/);
    });
});
