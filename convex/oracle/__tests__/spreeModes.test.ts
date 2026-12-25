// Spree (CR 702.172a/b): the bare keyword heads a mode list whose modes each
// print a plus sign and a cost. GOLDEN — Three Steps Ahead compiled whole.
// REFUSALS — the neighbours the rule must not read.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { oracleCard } from "./oracle.fixture";

function instant(oracleText: string) {
    return compileCard(
        oracleCard({
            name: "Three Steps Ahead",
            manaCost: "{U}",
            typeLine: "Instant",
            oracleText,
            power: undefined,
            toughness: undefined,
        })
    );
}

const REMINDER = "Spree (Choose one or more additional costs.)";
const COUNTER = "+ {1}{U} — Counter target spell.";
const COPY =
    "+ {3} — Create a token that's a copy of target artifact or creature you control.";
const DRAW = "+ {2} — Draw two cards, then discard a card.";

describe("Spree mode lists (CR 702.172)", () => {
    it("GOLDEN — one or more modes, one cost entry per mode", () => {
        const text = [REMINDER, COUNTER, COPY, DRAW].join("\n");
        const result = instant(text);
        expect(result.state).toBe("ready");
        const mode = (n: number) => `three-steps-ahead-mode-${n}`;
        expect((result as { definition?: unknown }).definition).toEqual({
            name: "Three Steps Ahead",
            types: ["Instant"],
            manaCost: { U: 1 },
            oracleText: text,
            modeSelection: { min: 1, max: 3 },
            kickers: [
                {
                    id: "spree-1",
                    keyword: "spree",
                    description: "+ {1}{U}",
                    mana: { X: 1, U: 1 },
                    forMode: mode(1),
                },
                {
                    id: "spree-2",
                    keyword: "spree",
                    description: "+ {3}",
                    mana: { X: 3 },
                    forMode: mode(2),
                },
                {
                    id: "spree-3",
                    keyword: "spree",
                    description: "+ {2}",
                    mana: { X: 2 },
                    forMode: mode(3),
                },
            ],
            modes: [
                {
                    id: mode(1),
                    label: "{1}{U} — Counter target spell",
                    oracleText: "{1}{U} — Counter target spell.",
                    targetRequirement: { type: "spell", count: 1 },
                    effects: [{ op: "counter", target: { target: 0 } }],
                },
                {
                    id: mode(2),
                    label: "{3} — Create a token that's a copy of target artifact or creature you control",
                    oracleText:
                        "{3} — Create a token that's a copy of target artifact or creature you control.",
                    targetRequirement: {
                        type: ["Artifact", "Creature"],
                        count: 1,
                        controller: "you",
                    },
                    effects: [
                        {
                            op: "createTokenCopy",
                            source: { target: 0 },
                            controller: "controller",
                        },
                    ],
                },
                {
                    id: mode(3),
                    label: "{2} — Draw two cards, then discard a card",
                    oracleText: "{2} — Draw two cards, then discard a card.",
                    effects: [
                        { op: "draw", player: "controller", count: 2 },
                        {
                            op: "choice",
                            kind: "choose-hand-card",
                            player: "controller",
                            zone: "hand",
                            count: 1,
                            prompt: "Discard a card.",
                            bind: "$discard1",
                        },
                        {
                            op: "discard",
                            player: "controller",
                            cards: { ref: "$discard1" },
                        },
                    ],
                },
            ],
        });
    });

    it.each([
        ["a bullet under a spree head", [REMINDER, COUNTER, "• Draw a card."]],
        ["a spree line under a bulleted head", ["Choose one —", COUNTER, DRAW]],
        ["a single mode", [REMINDER, COUNTER]],
        ["a variable cost", [REMINDER, COUNTER, "+ {X} — Draw a card."]],
    ])("refuses %s", (_name, lines) => {
        expect(instant(lines.join("\n")).state).toBe("unparsed");
    });
});
