// A pick capped by TOTAL mana value (CR 202.3): "Return up to two creature
// cards with total mana value 4 or less from your graveyard to the
// battlefield." GOLDEN — Lively Dirge compiled whole: the cap rides the
// `choice` Op as `maxTotalManaValue`. REFUSALS — the neighbours the rule must
// not read.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { oracleCard } from "./oracle.fixture";

function sorcery(oracleText: string) {
    return compileCard(
        oracleCard({
            name: "Lively Dirge",
            manaCost: "{1}{B}",
            typeLine: "Sorcery",
            oracleText,
            power: undefined,
            toughness: undefined,
        })
    );
}

const REMINDER = "Spree (Choose one or more additional costs.)";
const SEARCH =
    "+ {1} — Search your library for a card, put it into your graveyard, then shuffle.";
const RETURN =
    "+ {2} — Return up to two creature cards with total mana value 4 or less from your graveyard to the battlefield.";

function spreeOf(returnLine: string) {
    return sorcery([REMINDER, SEARCH, returnLine].join("\n"));
}

describe("a pick capped by total mana value (CR 202.3)", () => {
    it("GOLDEN — Lively Dirge: the return's pick carries the cap", () => {
        const text = [REMINDER, SEARCH, RETURN].join("\n");
        const result = sorcery(text);
        expect(result.state).toBe("ready");
        const mode = (n: number) => `lively-dirge-mode-${n}`;
        expect((result as { definition?: unknown }).definition).toEqual({
            name: "Lively Dirge",
            types: ["Sorcery"],
            manaCost: { X: 1, B: 1 },
            oracleText: text,
            kickers: [
                {
                    id: "spree-1",
                    keyword: "spree",
                    description: "+ {1}",
                    mana: { X: 1 },
                    forMode: mode(1),
                },
                {
                    id: "spree-2",
                    keyword: "spree",
                    description: "+ {2}",
                    mana: { X: 2 },
                    forMode: mode(2),
                },
            ],
            modes: [
                {
                    id: mode(1),
                    label: "{1} — Search your library for a card, put it into your graveyard, then shuffle",
                    oracleText:
                        "{1} — Search your library for a card, put it into your graveyard, then shuffle.",
                    effects: [
                        {
                            op: "choice",
                            kind: "search-library",
                            player: "controller",
                            zone: "library",
                            count: 1,
                            prompt: "Search your library for a card.",
                            bind: "$found1",
                        },
                        {
                            op: "moveZone",
                            cards: { ref: "$found1" },
                            player: "controller",
                            from: "library",
                            to: "graveyard",
                        },
                        {
                            op: "libraryLook",
                            action: "shuffle",
                            player: "controller",
                        },
                    ],
                },
                {
                    id: mode(2),
                    label: "{2} — Return up to two creature cards with total mana value 4 or less from your graveyard to the battlefield",
                    oracleText:
                        "{2} — Return up to two creature cards with total mana value 4 or less from your graveyard to the battlefield.",
                    effects: [
                        {
                            op: "choice",
                            kind: "choose-graveyard-card",
                            player: "controller",
                            zone: "graveyard",
                            filter: { type: "Creature" },
                            maxTotalManaValue: 4,
                            count: { min: 0, max: 2 },
                            prompt: "Return up to two creature cards with total mana value 4 or less from your graveyard to the battlefield.",
                            bind: "$picked1",
                        },
                        {
                            op: "moveZone",
                            cards: { ref: "$picked1" },
                            player: "controller",
                            from: "graveyard",
                            to: "battlefield",
                        },
                    ],
                },
            ],
            modeSelection: { min: 1, max: 2 },
        });
    });

    it("REFUSES the cap on a return to the hand — no printed form", () => {
        const result = spreeOf(
            "+ {2} — Return up to two creature cards with total mana value 4 or less from your graveyard to your hand."
        );
        expect(result.state).toBe("unparsed");
    });

    it('REFUSES "or greater" — a floor on the total is not a cap', () => {
        const result = spreeOf(
            "+ {2} — Return up to two creature cards with total mana value 4 or greater from your graveyard to the battlefield."
        );
        expect(result.state).toBe("unparsed");
    });

    it("REFUSES the cap on a single card — a total needs a set", () => {
        const result = spreeOf(
            "+ {2} — Return a creature card with total mana value 4 or less from your graveyard to the battlefield."
        );
        expect(result.state).toBe("unparsed");
    });
});
