// "Exile all graveyards" and "<target player> exiles a card from their
// graveyard" (CR 404.1, CR 701.13a, issue #10605).
//
// Golden: a real corpus card for each form, compiled whole. Refusals: the
// neighbours the rules must NOT read (fail-closed, ADR 0105 § 2).

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { oracleCard } from "./oracle.fixture";

function artifact(name: string, oracleText: string) {
    return oracleCard({
        name,
        manaCost: "{1}",
        typeLine: "Artifact",
        oracleText,
    });
}

function abilityEffects(name: string, oracleText: string) {
    const outcome = compileCard(artifact(name, oracleText));
    if (outcome.state === "unparsed")
        throw new Error(`${name} unparsed: ${JSON.stringify(outcome.gaps)}`);
    return outcome.definition.activatedAbilities?.[0]?.effects;
}

describe("Exile all graveyards (CR 404.1, CR 701.13a)", () => {
    it("Crook of Condemnation: one sweep per player's pile, nothing announced", () => {
        const text = "{1}, Exile this artifact: Exile all graveyards.";
        const outcome = compileCard(artifact("Crook of Condemnation", text));
        expect(outcome.state).toBe("ready");
        if (outcome.state === "unparsed") throw new Error("unparsed");
        const ability = outcome.definition.activatedAbilities?.[0];
        if (ability === undefined) throw new Error("no activated ability");
        expect(sortKeys(ability.effects)).toEqual(
            sortKeys([
                {
                    op: "moveZone",
                    player: "controller",
                    fromZones: ["graveyard"],
                    filter: {},
                    to: "exile",
                },
                {
                    op: "moveZone",
                    player: "opponent",
                    fromZones: ["graveyard"],
                    filter: {},
                    to: "exile",
                },
            ])
        );
        expect(ability.targetRequirement).toBeUndefined();
    });

    it("refuses a graveyard sweep the rule has no form for", () => {
        for (const text of [
            "{1}, Exile this artifact: Exile all opponents' graveyards.",
            "{1}, Exile this artifact: Exile all graveyard.",
            "{1}, Exile this artifact: Exile each graveyards.",
        ])
            expect(compileCard(artifact("Probe", text)).state).toBe("unparsed");
    });
});

describe("<target player> exiles a card from their graveyard (CR 701.13a)", () => {
    it("Scrabbling Claws: the target player picks from their OWN pile", () => {
        expect(
            sortKeys(
                abilityEffects(
                    "Scrabbling Claws",
                    "{T}: Target player exiles a card from their graveyard."
                )
            )
        ).toEqual(
            sortKeys([
                {
                    op: "choice",
                    kind: "choose-graveyard-card",
                    player: { target: 0 },
                    zone: "graveyard",
                    count: 1,
                    prompt: "Target player exiles a card from their graveyard.",
                    bind: "$picked1",
                },
                {
                    op: "moveZone",
                    cards: { ref: "$picked1" },
                    player: { target: 0 },
                    from: "graveyard",
                    to: "exile",
                },
            ])
        );
    });

    it("refuses a non-target player, a hand, or several cards", () => {
        for (const text of [
            "{T}: Each opponent exiles a card from their graveyard.",
            "{T}: You exile a card from your graveyard.",
            "{T}: Target player exiles a card from their hand.",
            "{T}: Target player exiles two cards from their graveyard.",
        ])
            expect(compileCard(artifact("Probe", text)).state).toBe("unparsed");
    });
});
