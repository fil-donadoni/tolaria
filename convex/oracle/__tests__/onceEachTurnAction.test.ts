// "Do this only once each turn." (CR 603.2h) behind a triggered ability's
// "you may" body — read off the end of the line and lowered to
// `oncePerTurnAction`, the bind of the body's ONE top-level `mayPay` (whose
// "yes" is the indicated action).
//
//  1. GOLDEN — Irreverent Gremlin, a real corpus card, compiled whole.
//  2. REFUSALS — a body with no "you may" decision, the instruction beside a
//     second per-turn limit, and a graveyard-zone ability.

import { describe, expect, it } from "vitest";
import { resolveCompiledTrigger } from "../../cards/compiledTriggers";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { triggeredSlot } from "../grammar/slots/triggered";
import { lowerTriggeredAbility } from "../lowerTriggered";
import { oracleCard, parseContext } from "./oracle.fixture";

const GREMLIN_TRIGGER =
    "Whenever another creature you control with power 2 or less enters, you may discard a card. If you do, draw a card. Do this only once each turn.";
const GREMLIN = `Menace (This creature can't be blocked except by two or more creatures.)\n${GREMLIN_TRIGGER}`;

function probe(oracleText: string) {
    return compileCard(
        oracleCard({
            name: "Probe",
            manaCost: "{1}{R}",
            typeLine: "Creature — Gremlin",
            power: "2",
            toughness: "2",
            oracleText,
        })
    );
}

describe("Do this only once each turn (CR 603.2h) — golden fixture", () => {
    it("an optional discard-then-draw: Irreverent Gremlin", () => {
        const outcome = compileCard(
            oracleCard({
                name: "Irreverent Gremlin",
                manaCost: "{1}{R}",
                typeLine: "Creature — Gremlin",
                power: "2",
                toughness: "2",
                oracleText: GREMLIN,
            })
        );
        if (outcome.state === "unparsed") throw new Error("unparsed");
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Irreverent Gremlin",
                types: ["Creature"],
                subtypes: ["Gremlin"],
                manaCost: { X: 1, R: 1 },
                power: 2,
                toughness: 2,
                oracleText: GREMLIN,
                staticAbilities: ["menace"],
                compiledTriggeredAbilities: [
                    {
                        id: "irreverent-gremlin-trigger",
                        oracleText: GREMLIN_TRIGGER,
                        head: {
                            kind: "entered",
                            scope: "another-yours",
                            filter: { types: ["Creature"], powerAtMost: 2 },
                        },
                        oncePerTurnAction: "$paid1",
                        effects: [
                            {
                                op: "mayPay",
                                player: "controller",
                                cost: {
                                    hand: {
                                        action: "discard",
                                        requirements: [
                                            { filter: {}, count: 1 },
                                        ],
                                    },
                                },
                                prompt: "Discard a card?",
                                bind: "$paid1",
                            },
                            {
                                op: "if",
                                predicate: { binding: "$paid1" },
                                then: [
                                    {
                                        op: "draw",
                                        player: "controller",
                                        count: 1,
                                    },
                                ],
                            },
                        ],
                    },
                ],
            })
        );
    });
});

describe("Do this only once each turn (CR 603.2h) — the engine ability", () => {
    it("the compiled descriptor resolves to a TriggeredAbility carrying the instruction", () => {
        const outcome = probe(GREMLIN_TRIGGER);
        if (outcome.state === "unparsed") throw new Error("unparsed");
        const descriptor = outcome.definition.compiledTriggeredAbilities?.[0];
        if (descriptor === undefined) throw new Error("no trigger");
        expect(resolveCompiledTrigger(descriptor).oncePerTurnAction).toBe(
            "$paid1"
        );
    });
});

describe("Do this only once each turn (CR 603.2h) — refusals", () => {
    it("refuses the instruction behind a body with no optional decision", () => {
        expect(
            probe(
                "Whenever another creature you control enters, draw a card. Do this only once each turn."
            ).state
        ).toBe("unparsed");
    });

    it("refuses the instruction beside a printed trigger count", () => {
        expect(
            probe(
                "Whenever this creature becomes the target of a spell or ability, you may draw a card. This ability triggers only twice each turn. Do this only once each turn."
            ).state
        ).toBe("unparsed");
    });

    it("refuses the instruction on a graveyard-zone ability, whose scan never reads the action record", () => {
        const parsed = triggeredSlot.run(
            "At the beginning of your upkeep, you may draw a card. Do this only once each turn.",
            parseContext()
        );
        if (!parsed.ok || parsed.value.kind !== "triggered")
            throw new Error("the body should parse");
        const lowered = lowerTriggeredAbility({
            id: "probe",
            oracleText: "probe",
            cardName: "Probe",
            head: parsed.value.head,
            condition: { kind: "self-in-graveyard" },
            oncePerTurnAction: true,
            effects: parsed.value.effects,
        });
        expect(lowered.ok).toBe(false);
        if (!lowered.ok) expect(lowered.reason).toMatch(/graveyard zone/);
    });

    it("keeps the line unread without the instruction's exact words", () => {
        expect(
            probe(
                "Whenever another creature you control enters, you may draw a card. Do this only once per turn."
            ).state
        ).toBe("unparsed");
    });
});
