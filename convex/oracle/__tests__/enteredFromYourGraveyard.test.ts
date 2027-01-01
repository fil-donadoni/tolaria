// "If it entered from your graveyard or you cast it from your graveyard" behind
// an "enters" head, and the delayed return of the source from the graveyard
// (Prized Amalgam).
//
// CR 603.4 — the intervening "if" names the one permanent the head introduced
// and whose graveyard it came out of. CR 603.7a — "at the beginning of the
// next end step" creates a delayed triggered ability. CR 113.6m — an ability
// whose delayed trigger moves its source out of the graveyard functions only
// there, so the descriptor carries `zone: "graveyard"`.
//
// The engine half is `cards/__tests__/enteredFromYourGraveyard.test.ts`.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import type { OracleCard } from "../types";
import { oracleCard } from "./oracle.fixture";

const PRIZED_AMALGAM: OracleCard = {
    oracleId: "634cedb6-8b00-4f4b-8790-541188955295",
    name: "Prized Amalgam",
    manaCost: "{1}{U}{B}",
    typeLine: "Creature — Zombie",
    oracleText:
        "Whenever a creature enters, if it entered from your graveyard or you cast it from your graveyard, return this card from your graveyard to the battlefield tapped at the beginning of the next end step.",
    power: "3",
    toughness: "3",
    layout: "normal",
};

const RETURN =
    "return this card from your graveyard to the battlefield tapped at the beginning of the next end step.";

describe("golden — entered or cast from your graveyard, delayed return from it", () => {
    it("Prized Amalgam: the your-graveyard if, a delayed tapped return (CR 603.4 + CR 603.7a + CR 113.6m)", () => {
        expect(sortKeys(compileCard(PRIZED_AMALGAM))).toEqual(
            sortKeys({
                state: "ready",
                definition: {
                    name: "Prized Amalgam",
                    types: ["Creature"],
                    subtypes: ["Zombie"],
                    manaCost: { X: 1, U: 1, B: 1 },
                    power: 3,
                    toughness: 3,
                    oracleText: PRIZED_AMALGAM.oracleText,
                    triggerDescriptors: [
                        {
                            id: "prized-amalgam-trigger",
                            oracleText: PRIZED_AMALGAM.oracleText,
                            head: {
                                kind: "entered",
                                scope: "any",
                                filter: { types: ["Creature"] },
                            },
                            condition: {
                                kind: "entered-or-cast-from-graveyard",
                                graveyard: "yours",
                            },
                            zone: "graveyard",
                            effects: [
                                {
                                    op: "delayedTrigger",
                                    timing: "next-end-step",
                                    oracleText:
                                        "Return this card from your graveyard to the battlefield tapped at the beginning of the next end step.",
                                    capture: { $self: { ref: "$source" } },
                                    effects: [
                                        {
                                            op: "moveZone",
                                            target: { ref: "$self" },
                                            from: "graveyard",
                                            to: "battlefield",
                                            tapped: true,
                                        },
                                    ],
                                },
                            ],
                        },
                    ],
                },
                opsUsed: ["delayedTrigger", "moveZone"],
                slots: ["triggered"],
            })
        );
    });
});

describe("refusals — the neighbours the rules do not read", () => {
    const compileLine = (line: string) =>
        compileCard(oracleCard({ oracleText: line }));

    it('"from a graveyard" in the singular is not the your-graveyard condition', () => {
        const outcome = compileLine(
            `Whenever a creature enters, if it entered from a graveyard or was cast from a graveyard, ${RETURN}`
        );
        expect(outcome.state).toBe("unparsed");
    });

    it('"you cast it from your hand" is not a graveyard provenance', () => {
        const outcome = compileLine(
            `Whenever a creature enters, if it entered from your graveyard or you cast it from your hand, ${RETURN}`
        );
        expect(outcome.state).toBe("unparsed");
    });

    it('"one or more creatures enter" names no single "it" (CR 603.4)', () => {
        const outcome = compileLine(
            `Whenever one or more creatures enter, if it entered from your graveyard or you cast it from your graveyard, ${RETURN}`
        );
        expect(outcome.state).toBe("unparsed");
    });

    it("a delayed return with an entry counter is a different rider", () => {
        const outcome = compileLine(
            "Whenever a creature enters, if it entered from your graveyard or you cast it from your graveyard, return this card from your graveyard to the battlefield with a +1/+1 counter on it at the beginning of the next end step."
        );
        expect(outcome.state).toBe("unparsed");
    });

    it("an activated ability does not schedule the return of its source", () => {
        const outcome = compileLine(
            "{2}{B}: Return this card from your graveyard to the battlefield tapped at the beginning of the next end step."
        );
        expect(outcome.state).toBe("unparsed");
    });
});
