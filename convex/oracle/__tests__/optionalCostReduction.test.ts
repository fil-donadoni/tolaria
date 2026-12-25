// "As an additional cost to cast this spell, you may <give up any number of …>.
// This spell costs {N} less to cast for each … this way." (CR 601.2b, CR 601.2f,
// CR 118.8b — Rottenmouth Viper, Torgaar, the March cycle; issue #14046).

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { oracleCard } from "./oracle.fixture";

const compile = (line: string) =>
    compileCard(
        oracleCard({
            name: "Test Creature",
            manaCost: "{5}{B}",
            typeLine: "Creature — Snake",
            oracleText: line,
            power: "6",
            toughness: "6",
        })
    );

function definition(line: string) {
    const outcome = compile(line);
    if (outcome.state !== "ready")
        throw new Error(`${line}: ${JSON.stringify(outcome)}`);
    return outcome.definition;
}

const line = (given: string, each: string, amount = 1) =>
    `As an additional cost to cast this spell, you may ${given}. This spell costs {${amount}} less to cast for each ${each} this way.`;

describe("a reduction for permanents sacrificed (CR 601.2f, CR 701.21a)", () => {
    it.each([
        [
            line(
                "sacrifice any number of nonland permanents",
                "permanent sacrificed"
            ),
            { filter: { excludeTypes: ["Land"] }, perPermanent: 1 },
        ],
        [
            line("sacrifice any number of creatures", "creature sacrificed", 2),
            { filter: { types: ["Creature"] }, perPermanent: 2 },
        ],
    ])("%s", (text, reduction) => {
        expect(definition(text)).toMatchObject({
            sacrificeCostReduction: reduction,
        });
    });
});

describe("a reduction for cards exiled from hand (CR 601.2f)", () => {
    it("reads one colour of card", () => {
        expect(
            definition(
                line(
                    "exile any number of black cards from your hand",
                    "card exiled",
                    2
                )
            )
        ).toMatchObject({ handExileCostReduction: { color: "B", perCard: 2 } });
    });
});

describe("refusals", () => {
    it.each([
        [
            "a zone the picker does not reach",
            line(
                "exile any number of creature cards from your graveyard",
                "card exiled",
                2
            ),
        ],
        [
            "a count of something the cost did not take",
            line("sacrifice any number of creatures", "artifact sacrificed"),
        ],
        [
            "a type narrower than what was sacrificed",
            line(
                "sacrifice any number of nonland permanents",
                "creature sacrificed"
            ),
        ],
        [
            "an action that is not the one paid",
            line("sacrifice any number of creatures", "creature exiled"),
        ],
        [
            "a permanent counted for cards exiled",
            line(
                "exile any number of white cards from your hand",
                "permanent exiled",
                2
            ),
        ],
        [
            "a class with a controller",
            line(
                "sacrifice any number of creatures you control",
                "creature sacrificed"
            ),
        ],
    ])("%s", (_name, text) => {
        expect(compile(text).state).toBe("unparsed");
    });

    it("two optional reductions on one card (one picker)", () => {
        const twice = [
            line("sacrifice any number of creatures", "creature sacrificed"),
            line("exile any number of red cards from your hand", "card exiled"),
        ].join("\n");
        expect(compile(twice).state).not.toBe("ready");
    });
});
