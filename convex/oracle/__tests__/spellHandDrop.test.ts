// Spell-site optional hand drop: "You may put a <card> from your hand onto the
// battlefield" read at the SPELL site as it already was at an activated one
// (CR 608.2d, CR 400.7; issue #4594).
//
//  1. GOLDEN — Growth Spiral: the drop is the pick's 0..1 range, then the
//     move of the pick onto the battlefield, after the spell's own draw.
//  2. REFUSALS — the marker licenses this one sentence form only: another
//     "You may" sentence at the spell site stays the inner rule's to refuse,
//     and the drop does not carry the card past a follow-up the grammar
//     cannot read (Cauldron Dance's "Its controller sacrifices it …").

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { oracleCard } from "./oracle.fixture";

function instant(name: string, manaCost: string, oracleText: string) {
    return oracleCard({
        name,
        manaCost,
        typeLine: "Instant",
        oracleText,
        power: undefined,
        toughness: undefined,
    });
}

const GROWTH_SPIRAL =
    "Draw a card. You may put a land card from your hand onto the battlefield.";

describe("spell hand drop — golden (CR 608.2d, CR 400.7)", () => {
    it("Growth Spiral: draw, then the optional drop of one land card", () => {
        const outcome = compileCard(
            instant("Growth Spiral", "{G}{U}", GROWTH_SPIRAL)
        );
        expect(outcome.state).toBe("ready");
        if (outcome.state === "unparsed") return;
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Growth Spiral",
                types: ["Instant"],
                manaCost: { G: 1, U: 1 },
                oracleText: GROWTH_SPIRAL,
                effects: [
                    { op: "draw", player: "controller", count: 1 },
                    {
                        op: "choice",
                        kind: "choose-hand-card",
                        player: "controller",
                        zone: "hand",
                        filter: { type: "Land" },
                        count: { min: 0, max: 1 },
                        prompt: "You may put a land card from your hand onto the battlefield.",
                        bind: "$picked",
                    },
                    {
                        op: "moveZone",
                        cards: { ref: "$picked" },
                        player: "controller",
                        from: "hand",
                        to: "battlefield",
                    },
                ],
            })
        );
    });
});

describe("spell hand drop — refused neighbours (fail-closed)", () => {
    it.each([
        ["another optional sentence", "You may draw a card."],
        [
            "Cauldron Dance's unread follow-up",
            "You may put a creature card from your hand onto the battlefield. That creature gains haste. Its controller sacrifices it at the beginning of the next end step.",
        ],
    ])("%s is not read", (_label, oracleText) => {
        expect(compileCard(instant("Probe", "{4}{R}", oracleText)).state).toBe(
            "unparsed"
        );
    });
});
