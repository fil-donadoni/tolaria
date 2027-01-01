// "Escape—[mana], Exile N other cards from your graveyard." — the
// graveyard-cast permission of CR 702.138a, lowered onto
// `CardDefinition.escape`.
//
//  1. GOLDEN — a real Oracle card compiled whole must produce exactly this
//     Compiled Definition (Sleep of the Dead, Glimpse of Freedom).
//  2. REFUSALS — the neighbours stay unparsed: a variable exile condition, a
//     second cost leg, a bare count with no "other", an {X} escape mana.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { oracleCard } from "./oracle.fixture";

const SLEEP_OF_THE_DEAD = oracleCard({
    oracleId: "5e1b400f-ec5c-4703-bf30-65bb16bd3ca6",
    name: "Sleep of the Dead",
    manaCost: "{U}",
    typeLine: "Sorcery",
    oracleText:
        "Tap target creature. It doesn't untap during its controller's next untap step.\nEscape—{2}{U}, Exile three other cards from your graveyard. (You may cast this card from your graveyard for its escape cost.)",
});

const GLIMPSE_OF_FREEDOM = oracleCard({
    oracleId: "02d78e76-8151-4851-bb4e-e0a1fa98756f",
    name: "Glimpse of Freedom",
    manaCost: "{1}{U}",
    typeLine: "Instant",
    oracleText:
        "Draw a card.\nEscape—{2}{U}, Exile five other cards from your graveyard. (You may cast this card from your graveyard for its escape cost.)",
});

describe("Escape with a mana cost and N other cards exiled (CR 702.138a)", () => {
    it("Sleep of the Dead — a sorcery", () => {
        const result = compileCard(SLEEP_OF_THE_DEAD);
        expect(result.state).toBe("ready");
        if (result.state !== "ready") return;
        expect(sortKeys(result.definition)).toEqual(
            sortKeys({
                name: "Sleep of the Dead",
                types: ["Sorcery"],
                manaCost: { U: 1 },
                oracleText: SLEEP_OF_THE_DEAD.oracleText,
                targetRequirement: { type: "Creature", count: 1 },
                effects: [
                    { op: "tapUntap", action: "tap", target: { target: 0 } },
                    { op: "skipNextUntap", target: { target: 0 } },
                ],
                escape: { mana: { X: 2, U: 1 }, exile: { count: 3 } },
            })
        );
    });

    it("Glimpse of Freedom — an instant", () => {
        const result = compileCard(GLIMPSE_OF_FREEDOM);
        expect(result.state).toBe("ready");
        if (result.state !== "ready") return;
        expect(sortKeys(result.definition)).toEqual(
            sortKeys({
                name: "Glimpse of Freedom",
                types: ["Instant"],
                manaCost: { X: 1, U: 1 },
                oracleText: GLIMPSE_OF_FREEDOM.oracleText,
                effects: [{ op: "draw", count: 1, player: "controller" }],
                escape: { mana: { X: 2, U: 1 }, exile: { count: 5 } },
            })
        );
    });
});

describe("Escape — refusals (fail-closed)", () => {
    const withEscape = (line: string) =>
        compileCard(
            oracleCard({
                typeLine: "Instant",
                oracleText: `Draw a card.\n${line}`,
            })
        ).state;

    it("a variable exile with a card-type condition", () => {
        expect(
            withEscape(
                "Escape—{2}{B}, Exile any number of other cards from your graveyard with four or more card types among them."
            )
        ).toBe("unparsed");
    });

    it("a second cost leg before the graveyard exile", () => {
        expect(
            withEscape(
                "Escape—{4}{G}{U}, Exile a land you control, Exile five other cards from your graveyard."
            )
        ).toBe("unparsed");
    });

    it('an exile with no "other"', () => {
        expect(
            withEscape("Escape—{2}{U}, Exile three cards from your graveyard.")
        ).toBe("unparsed");
    });

    it("a variable {X} escape mana", () => {
        expect(
            withEscape(
                "Escape—{X}{U}, Exile three other cards from your graveyard."
            )
        ).toBe("unparsed");
    });

    it("a bare Escape with no exile leg", () => {
        expect(withEscape("Escape—{2}{U}")).toBe("unparsed");
    });
});
