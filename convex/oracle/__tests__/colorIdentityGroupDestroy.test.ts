// A two-target destroy gated on colour IDENTITY, with the plural
// regeneration rider over the announced group (issue #4068):
//
//  - "Destroy two target nonblack creatures unless either one is a color the
//    other isn't" — the pair is announced regardless (CR 601.2c) and the
//    destruction happens only if the two are exactly the same colours, read
//    at resolution: an `if` over the `sameColors` predicate (CR 105.2). Two
//    colourless creatures pass that gate (CR 105.2c), which is the engine
//    predicate's business, not the grammar's;
//  - "They can't be regenerated." — the plural pronoun folds onto EVERY
//    destroy the exact pair fans out to (CR 701.19c), as it already does
//    behind a sweep.
//
// The exact pair ("two target <plural>") opens ONLY under the identity gate,
// as it opens only inside a promised gift elsewhere: a bare pair stays refused
// under its own gap key.
//
// GOLDEN fixtures (a real corpus card compiled whole) + REFUSALS (fail-closed,
// ADR 0105 § 2).

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { oracleCard } from "./oracle.fixture";

function compiledDefinition(card: ReturnType<typeof oracleCard>) {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed")
        throw new Error(
            `${card.name} unparsed: ${JSON.stringify(outcome.gaps)}`
        );
    return outcome.definition;
}

function probe(oracleText: string) {
    return oracleCard({
        name: "Probe",
        manaCost: "{4}{B}",
        typeLine: "Sorcery",
        oracleText,
        power: undefined,
        toughness: undefined,
    });
}

function expectUnparsed(oracleText: string) {
    expect(compileCard(probe(oracleText)).state).toBe("unparsed");
}

describe("colour-identity group destroy — golden fixtures", () => {
    it("CR 105.2 + CR 601.2c + CR 701.19c — Dead Ringers", () => {
        const text =
            "Destroy two target nonblack creatures unless either one is a color the other isn't. They can't be regenerated.";
        const card = oracleCard({
            name: "Dead Ringers",
            manaCost: "{4}{B}",
            typeLine: "Sorcery",
            oracleText: text,
            oracleId: "fb34e487-f7a9-48ad-8f42-00295a80a160",
            layout: "normal",
        });
        expect(sortKeys(compiledDefinition(card))).toEqual(
            sortKeys({
                name: "Dead Ringers",
                types: ["Sorcery"],
                manaCost: { X: 4, B: 1 },
                oracleText: text,
                targetRequirement: {
                    type: "Creature",
                    count: 2,
                    excludeColors: ["B"],
                },
                effects: [
                    {
                        op: "if",
                        predicate: {
                            sameColors: { target: 0 },
                            with: { target: 1 },
                        },
                        then: [
                            {
                                op: "destroy",
                                target: { target: 0 },
                                cantBeRegenerated: true,
                            },
                            {
                                op: "destroy",
                                target: { target: 1 },
                                cantBeRegenerated: true,
                            },
                        ],
                    },
                ],
            })
        );
    });
});

describe("colour-identity group destroy — refusals", () => {
    it("CR 105.2 — the identity gate compares a PAIR: one target has no other", () => {
        expectUnparsed(
            "Destroy target nonblack creature unless either one is a color the other isn't."
        );
    });

    it("CR 105.2 — three targets have no single 'the other'", () => {
        expectUnparsed(
            "Destroy three target creatures unless either one is a color the other isn't."
        );
    });

    it("CR 601.2c — an up-to pair may announce one target, leaving no pair", () => {
        expectUnparsed(
            "Destroy up to two target creatures unless either one is a color the other isn't."
        );
    });

    it("CR 105.2 — a sweep announces no pair", () => {
        expectUnparsed(
            "Destroy all creatures unless either one is a color the other isn't."
        );
    });

    it("CR 701.19c — the singular pronoun has no referent behind the pair", () => {
        expectUnparsed(
            "Destroy two target nonblack creatures unless either one is a color the other isn't. It can't be regenerated."
        );
    });

    it("CR 601.2c — the exact pair opens only under the identity gate", () => {
        expectUnparsed(
            "Destroy two target nonblack creatures. They can't be regenerated."
        );
    });

    it("CR 701.19c — the plural rider follows no destroy", () => {
        expectUnparsed("Draw two cards. They can't be regenerated.");
    });
});
