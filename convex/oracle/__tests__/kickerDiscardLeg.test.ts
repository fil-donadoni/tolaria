// Kicker with a HAND leg ("Kicker—{2}{B}, Discard a creature card.") and the
// kicked entry rider that reads the discarded card back ("… with X +1/+1
// counters on it, where X is the discarded card's mana value."), issue #7552.
//
// GOLDENS pin the whole Compiled Definition (Dralnu's Pet); REFUSALS pin the
// neighbours fail-closed: a discard leg the kicker path cannot pay, and an X
// rider whose "discarded card" names no single card the kicker gives up.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { routeLine } from "../grammar/router";
import { kickerRule, keywordLineSlot } from "../grammar/slots/keywordLine";
import { lowerCard } from "../lower";
import { lowerKickers } from "../lowerSpell";
import { readTypeLine } from "../typeLine";
import { oracleCard, parseContext } from "./oracle.fixture";

const KICKER_LINE = "Kicker—{2}{B}, Discard a creature card.";
const RIDER =
    "If this creature was kicked, it enters with flying and with X +1/+1 counters on it, where X is the discarded card's mana value.";

function kickersOf(line: string) {
    const parsed = keywordLineSlot.run(line, parseContext());
    if (!parsed.ok) throw new Error(`${line}: ${parsed.reason}`);
    if (parsed.value.kind !== "kicker") throw new Error(`${line}: not kicker`);
    const lowered = lowerKickers(parsed.value.kickers);
    if (!lowered.ok) throw new Error(`${line}: ${lowered.reason}`);
    return lowered.value;
}

describe("Kicker—<mana>, Discard <cards>. (CR 702.33a / 701.9a)", () => {
    it("the discard leg lowers to the kicker's hand leg (Dralnu's Pet)", () => {
        expect(kickersOf(KICKER_LINE)).toEqual([
            {
                id: "kicker",
                description: "Kicker—{2}{B}, Discard a creature card",
                mana: { X: 2, B: 1 },
                hand: {
                    action: "discard",
                    requirements: [{ filter: { type: "Creature" }, count: 1 }],
                },
            },
        ]);
    });

    it.each([
        ["Kicker—{1}, Discard a card at random.", "a random discard"],
        ["Kicker—{1}, Discard X cards.", "a variable discard count"],
        ["Kicker—{1}, Discard this card.", "the spell discarding itself"],
    ])("refuses %s (%s)", (line) => {
        const ctx = parseContext();
        expect(kickerRule.run(line, ctx).ok).toBe(false);
        expect(keywordLineSlot.run(line, ctx).ok).toBe(false);
    });
});

describe("kicked entry rider counting the discarded card's mana value (CR 614.1c / 702.33d)", () => {
    it("Dralnu's Pet compiles whole", () => {
        const text = `${KICKER_LINE} (You may pay {2}{B} and discard a creature card in addition to any other costs as you cast this spell.)\n${RIDER}`;
        const outcome = compileCard(
            oracleCard({
                name: "Dralnu's Pet",
                manaCost: "{1}{U}{U}",
                typeLine: "Creature — Shapeshifter",
                oracleText: text,
            })
        );
        if (outcome.state === "unparsed")
            throw new Error(JSON.stringify(outcome.gaps));
        expect(outcome.definition).toEqual({
            name: "Dralnu's Pet",
            types: ["Creature"],
            subtypes: ["Shapeshifter"],
            manaCost: { X: 1, U: 2 },
            power: 2,
            toughness: 2,
            oracleText: text,
            kickers: [
                {
                    id: "kicker",
                    description: "Kicker—{2}{B}, Discard a creature card",
                    mana: { X: 2, B: 1 },
                    hand: {
                        action: "discard",
                        requirements: [
                            { filter: { type: "Creature" }, count: 1 },
                        ],
                    },
                },
            ],
            entersWith: {
                counters: [{ type: "+1/+1", count: "additionalCostMv" }],
            },
            compiledStaticEffects: [
                {
                    kind: "keyword-grant",
                    keyword: "flying",
                    appliesTo: "self-if-kicked",
                },
            ],
        });
    });

    function lowered(lines: readonly string[]) {
        const card = oracleCard({
            typeLine: "Creature — Bear",
            oracleText: lines.join("\n"),
        });
        const parsedType = readTypeLine(card.typeLine);
        if (!parsedType.ok) throw new Error("type line");
        const parses = lines.map((line) => {
            const r = routeLine(line, parseContext(card));
            if (!r.ok) throw new Error(`fixture line unparsed: ${line}`);
            return r.value;
        });
        return lowerCard(card, parsedType.parsed, parses);
    }

    function refusal(lines: readonly string[]): string {
        const r = lowered(lines);
        if (r.ok) throw new Error(`accepted: ${lines.join(" / ")}`);
        return r.reason;
    }

    it("refuses the rider on a kicker that discards nothing — no card to read (CR 608.2h)", () => {
        expect(refusal(["Kicker {2}{B}", RIDER])).toMatch(/discarded card/);
    });

    it("refuses the rider on a kicker discarding two cards — 'the discarded card' names none", () => {
        expect(
            refusal(["Kicker—{2}{B}, Discard two creature cards.", RIDER])
        ).toMatch(/discarded card/);
    });

    it("refuses the rider beside an alternative cost that also gives a card up (CR 608.2h)", () => {
        expect(
            refusal([
                "You may exile a blue card from your hand rather than pay this spell's mana cost.",
                KICKER_LINE,
                RIDER,
            ])
        ).toMatch(/another additional or alternative cost/);
    });

    it.each([
        "If this creature was kicked, it enters with flying and with X +1/+1 counters on it, where X is the sacrificed creature's mana value.",
        "If this creature was kicked, it enters with flying and with X +1/+1 counters on it, where X is the discarded card's power.",
        "If this creature was kicked, it enters with X +1/+1 counters on it, where X is the discarded card's mana value and with flying.",
    ])("leaves a neighbour unparsed: %s", (line) => {
        const outcome = compileCard(
            oracleCard({
                typeLine: "Creature — Bear",
                oracleText: `${KICKER_LINE}\n${line}`,
            })
        );
        expect(outcome.state).toBe("unparsed");
    });
});
