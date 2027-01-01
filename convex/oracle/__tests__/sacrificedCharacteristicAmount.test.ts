// "The sacrificed <object>'s power, toughness or mana value" as an amount
// (CR 608.2h): the permanent a cost sacrificed, read off the last known
// characteristics the stack item keeps of it, behind every verb that takes an
// amount — "<verb> … equal to …" and "<head printing X>, where X is …".
//
//  1. GOLDEN fixtures — a real Oracle row compiled whole, one per accepted
//     form: a spell's additional cost (Reckoner's Bargain, Fling, Forge Armor,
//     Carrion) and an activation cost (Disciple of Griselbrand).
//  2. REFUSALS — a site whose costs sacrificed nothing (Adipose Offspring's
//     emerge trigger), a noun the cost did not sacrifice, and "half …, rounded
//     down", which the value grammar has no member for.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { oracleCard } from "./oracle.fixture";

function card(
    name: string,
    manaCost: string,
    typeLine: string,
    oracleText: string,
    pt?: readonly [string, string]
) {
    return oracleCard({
        name,
        manaCost,
        typeLine,
        oracleText,
        power: pt?.[0],
        toughness: pt?.[1],
    });
}

function definitionOf(c: ReturnType<typeof card>) {
    const outcome = compileCard(c);
    expect(outcome.state).not.toBe("unparsed");
    if (outcome.state === "unparsed") return undefined;
    return outcome.definition;
}

describe("the sacrificed object's characteristic as an amount (CR 608.2h)", () => {
    it("Reckoner's Bargain — life equal to the sacrificed permanent's mana value", () => {
        const def = definitionOf(
            card(
                "Reckoner's Bargain",
                "{1}{B}",
                "Instant",
                "As an additional cost to cast this spell, sacrifice an artifact or creature.\nYou gain life equal to the sacrificed permanent's mana value. Draw two cards."
            )
        );
        expect(JSON.stringify(def?.effects)).toContain(
            '{"sacrificed":{"read":"manaValue"}}'
        );
    });

    it("Fling — damage equal to the sacrificed creature's power, on a spell", () => {
        const def = definitionOf(
            card(
                "Fling",
                "{1}{R}",
                "Instant",
                "As an additional cost to cast this spell, sacrifice a creature.\nFling deals damage equal to the sacrificed creature's power to any target."
            )
        );
        expect(JSON.stringify(def?.effects)).toContain(
            '{"sacrificed":{"read":"power"}}'
        );
    });

    it("Forge Armor — where X is the sacrificed artifact's mana value", () => {
        const def = definitionOf(
            card(
                "Forge Armor",
                "{4}{R}",
                "Instant",
                "As an additional cost to cast this spell, sacrifice an artifact.\nPut X +1/+1 counters on target creature, where X is the sacrificed artifact's mana value."
            )
        );
        expect(JSON.stringify(def?.effects)).toContain(
            '{"sacrificed":{"read":"manaValue"}}'
        );
    });

    it("Carrion — create X tokens, where X is the sacrificed creature's power", () => {
        const def = definitionOf(
            card(
                "Carrion",
                "{1}{B}{B}",
                "Instant",
                "As an additional cost to cast this spell, sacrifice a creature.\nCreate X 0/1 black Insect creature tokens, where X is the sacrificed creature's power."
            )
        );
        expect(JSON.stringify(def?.effects)).toContain(
            '{"sacrificed":{"read":"power"}}'
        );
    });

    it("Disciple of Griselbrand — an activation cost's victim's toughness", () => {
        const def = definitionOf(
            card(
                "Disciple of Griselbrand",
                "{1}{B}",
                "Creature — Human Cleric",
                "{1}, Sacrifice a creature: You gain life equal to the sacrificed creature's toughness.",
                ["1", "1"]
            )
        );
        expect(JSON.stringify(def?.activatedAbilities?.[0]?.effects)).toContain(
            '{"sacrificed":{"read":"toughness"}}'
        );
    });
});

describe("the sacrificed object's characteristic — refusals", () => {
    it("a site whose costs sacrificed nothing refuses the amount", () => {
        const outcome = compileCard(
            card(
                "Adipose Offspring",
                "{4}{W}",
                "Creature — Eldrazi Drone",
                "When this creature enters, create X 2/2 white Alien creature tokens, where X is the sacrificed creature's toughness.",
                ["4", "2"]
            )
        );
        expect(outcome.state).toBe("unparsed");
    });

    it("a noun the cost did not sacrifice is refused", () => {
        const outcome = compileCard(
            card(
                "Probe Bargain",
                "{1}{B}",
                "Instant",
                "As an additional cost to cast this spell, sacrifice a creature.\nYou gain life equal to the sacrificed artifact's mana value."
            )
        );
        expect(outcome.state).toBe("unparsed");
    });

    it("half the sacrificed creature's power, rounded down, is refused", () => {
        const outcome = compileCard(
            card(
                "Probe Shaman",
                "{R}",
                "Creature — Human Shaman",
                "{T}, Sacrifice a red or white creature: This creature deals damage to any target equal to half the sacrificed creature's power, rounded down.",
                ["1", "1"]
            )
        );
        expect(outcome.state).toBe("unparsed");
    });
});
