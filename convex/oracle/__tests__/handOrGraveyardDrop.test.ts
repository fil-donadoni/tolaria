// "You may put a <descriptor> card from your hand or graveyard onto the
// battlefield [with a <kind> counter on it]" — one pick over two of the
// controller's zones (CR 400.1), read at a modal trigger's mode line — and the
// counter put on the controller's unqualified sweep, "Put a +1/+1 counter on
// each <permanent> you control" (CR 122.1).
//
//  1. GOLDEN — Kastral, the Windcrested, a `GOLDEN_FIXTURES` row: both forms
//     in one modal trigger, compiled whole and `ready`.
//  2. EACH FORM ALONE — the drop without a rider, at a modal spell's mode
//     line; the counter sweep at an activated ability.
//  3. REFUSALS — neighbours the two-zone pick must not read.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { GOLDEN_FIXTURES } from "../grammar/fixtures";
import { sortKeys } from "../gates";
import { oracleCard } from "./oracle.fixture";

const KASTRAL = GOLDEN_FIXTURES.find(
    (f) => f.card.name === "Kastral, the Windcrested"
)!;

describe("a pick from your hand or graveyard — golden (CR 400.1, CR 122.6)", () => {
    it("Kastral, the Windcrested compiles whole and ready", () => {
        const out = compileCard(KASTRAL.card);
        expect(out.state).toBe("ready");
        if (out.state !== "ready") return;
        expect(sortKeys(out.definition)).toEqual(sortKeys(KASTRAL.expected));
        const modes = out.definition.triggerDescriptors![0]!.modes!;
        expect(modes[0]!.effects).toEqual([
            {
                op: "choice",
                kind: "choose-graveyard-card",
                player: "controller",
                zone: "hand-or-graveyard",
                filter: { type: "Creature", subtype: "Bird" },
                count: { min: 0, max: 1 },
                prompt: "You may put a Bird creature card from your hand or graveyard onto the battlefield with a finality counter on it.",
                bind: "$picked",
            },
            {
                op: "moveZone",
                cards: { ref: "$picked" },
                player: "controller",
                from: "hand-or-graveyard",
                to: "battlefield",
                entersWithCounters: { finality: 1 },
            },
        ]);
        expect(modes[1]!.effects).toEqual([
            {
                op: "forEach",
                select: {
                    set: "permanents",
                    zone: "battlefield",
                    controller: "controller",
                    filter: { subtype: "Bird" },
                },
                effects: [
                    {
                        op: "counters",
                        action: "add",
                        counter: "+1/+1",
                        target: { ref: "$each" },
                        count: 1,
                    },
                ],
            },
        ]);
    });
});

function definitionOf(oracleText: string, typeLine = "Sorcery") {
    const out = compileCard(
        oracleCard({
            name: "Probe",
            manaCost: "{2}{G}",
            typeLine,
            oracleText,
            ...(typeLine.startsWith("Creature")
                ? { power: "2", toughness: "2" }
                : {}),
        })
    );
    if (out.state === "unparsed")
        throw new Error(`did not compile: ${JSON.stringify(out.gaps)}`);
    return out.definition;
}

describe("each form alone", () => {
    it("reads the two-zone drop with no rider at a modal spell's mode line (CR 608.2d)", () => {
        const definition = definitionOf(
            "Choose one —\n• You may put a creature card from your hand or graveyard onto the battlefield.\n• Draw a card."
        );
        expect(definition.modes![0]!.effects).toEqual([
            {
                op: "choice",
                kind: "choose-graveyard-card",
                player: "controller",
                zone: "hand-or-graveyard",
                filter: { type: "Creature" },
                count: { min: 0, max: 1 },
                prompt: "You may put a creature card from your hand or graveyard onto the battlefield.",
                bind: "$picked",
            },
            {
                op: "moveZone",
                cards: { ref: "$picked" },
                player: "controller",
                from: "hand-or-graveyard",
                to: "battlefield",
            },
        ]);
    });

    it("reads the counter put on the controller's unqualified sweep (CR 122.1)", () => {
        const definition = definitionOf(
            "{2}: Put a +1/+1 counter on each creature you control.",
            "Creature — Bear"
        );
        expect(definition.activatedAbilities![0]!.effects).toEqual([
            {
                op: "forEach",
                select: {
                    set: "permanents",
                    zone: "battlefield",
                    controller: "controller",
                    filter: { type: "Creature" },
                },
                effects: [
                    {
                        op: "counters",
                        action: "add",
                        counter: "+1/+1",
                        target: { ref: "$each" },
                        count: 1,
                    },
                ],
            },
        ]);
    });
});

describe("a pick from your hand or graveyard — refusals (ADR 0105 § 2)", () => {
    it.each([
        [
            "an unconditional put: every printed drop says you may",
            "Put a creature card from your hand or graveyard onto the battlefield.",
        ],
        [
            "a destination other than the battlefield",
            "Exile a creature card from your hand or graveyard.",
        ],
        [
            "a nonpermanent card onto the battlefield (CR 110.4)",
            "You may put an instant card from your hand or graveyard onto the battlefield.",
        ],
    ])("refuses %s", (_label, text) => {
        const out = compileCard(
            oracleCard({
                name: "Refusal Probe",
                manaCost: "{2}{G}",
                typeLine: "Sorcery",
                oracleText: text,
            })
        );
        // Refused by the grammar itself, never left to a later gate.
        expect(out.state).toBe("unparsed");
    });
});
