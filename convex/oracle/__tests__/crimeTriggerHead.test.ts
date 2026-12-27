// "Whenever you commit a crime" — the crime trigger head (CR 700.13).
//
//  1. GOLDEN fixtures — real corpus cards compiled whole: Rattleback
//     Apothecary (the bare head, a targeted trigger) and Raven of Fell Omens
//     (the head under "This ability triggers only once each turn.").
//  2. REFUSALS — the neighbours no fixture reads: another player's crime and
//     the "during your turn" narrowing stay gaps under their own keys.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { oracleCard } from "./oracle.fixture";

const REMINDER =
    "(Targeting opponents, anything they control, and/or cards in their graveyards is a crime.)";

describe("crime trigger head — golden fixtures (CR 700.13)", () => {
    it("Rattleback Apothecary: the bare head over a targeted trigger", () => {
        const oracleText = `Deathtouch\nWhenever you commit a crime, target creature you control gains your choice of menace or lifelink until end of turn. ${REMINDER}`;
        const outcome = compileCard(
            oracleCard({
                name: "Rattleback Apothecary",
                manaCost: "{2}{B}",
                typeLine: "Creature — Gorgon Warlock",
                oracleText,
                power: "3",
                toughness: "2",
            })
        );
        expect(outcome.state).toBe("ready");
        if (outcome.state === "unparsed") return;
        const grant = (ability: string) => ({
            id: ability,
            label: ability === "menace" ? "Menace" : "Lifelink",
            effects: [
                {
                    op: "grantAbility",
                    target: { target: 0 },
                    ability,
                    duration: { phase: "end-of-turn" },
                },
            ],
        });
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Rattleback Apothecary",
                types: ["Creature"],
                subtypes: ["Gorgon", "Warlock"],
                manaCost: { X: 2, B: 1 },
                power: 3,
                toughness: 2,
                oracleText,
                staticAbilities: ["deathtouch"],
                triggerDescriptors: [
                    {
                        id: "rattleback-apothecary-trigger",
                        oracleText:
                            "Whenever you commit a crime, target creature you control gains your choice of menace or lifelink until end of turn.",
                        head: { kind: "crime-committed", scope: "you" },
                        targetRequirement: {
                            type: "Creature",
                            count: 1,
                            controller: "you",
                        },
                        effects: [
                            {
                                op: "optionChoice",
                                prompt: "Choose an ability (Rattleback Apothecary).",
                                modes: [grant("menace"), grant("lifelink")],
                            },
                        ],
                    },
                ],
            })
        );
    });

    it("Raven of Fell Omens: the head under a once-each-turn cap (CR 603.2)", () => {
        const oracleText = `Flying\nWhenever you commit a crime, each opponent loses 1 life and you gain 1 life. This ability triggers only once each turn. ${REMINDER}`;
        const outcome = compileCard(
            oracleCard({
                name: "Raven of Fell Omens",
                manaCost: "{1}{B}",
                typeLine: "Creature — Bird",
                oracleText,
                power: "1",
                toughness: "2",
            })
        );
        expect(outcome.state).toBe("ready");
        if (outcome.state === "unparsed") return;
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Raven of Fell Omens",
                types: ["Creature"],
                subtypes: ["Bird"],
                manaCost: { X: 1, B: 1 },
                power: 1,
                toughness: 2,
                oracleText,
                staticAbilities: ["flying"],
                triggerDescriptors: [
                    {
                        id: "raven-of-fell-omens-trigger",
                        oracleText:
                            "Whenever you commit a crime, each opponent loses 1 life and you gain 1 life. This ability triggers only once each turn.",
                        head: { kind: "crime-committed", scope: "you" },
                        maxTriggersPerTurn: 1,
                        effects: [
                            { op: "loseLife", player: "opponent", amount: 1 },
                            { op: "gainLife", player: "controller", amount: 1 },
                        ],
                    },
                ],
            })
        );
    });
});

describe("crime trigger head — refused neighbours (CR 700.13)", () => {
    it.each([
        "Whenever an opponent commits a crime, you gain 1 life.",
        "Whenever you commit a crime during your turn, you gain 1 life.",
    ])("%s stays unparsed", (oracleText) => {
        const outcome = compileCard(
            oracleCard({
                name: "Crime Neighbour",
                manaCost: "{1}{B}",
                typeLine: "Creature — Bird",
                oracleText,
                power: "1",
                toughness: "1",
            })
        );
        expect(outcome.state).toBe("unparsed");
    });
});
