// "When this land enters untapped, …" (CR 603.6a + CR 110.5b) — the self
// entry head narrowed to an entry no effect tapped, lowered to the entered
// head's `filter: { tapped: false }`, which the engine reads off the event's
// `enteredTapped` snapshot. Its printed partner on every corpus card is the
// lower-bound entry condition "This land enters tapped unless you control
// three or more other Mountains" (CR 614.1d), read in
// `entersTappedUnlessControls.test.ts`; the golden here is the whole card.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { triggeredSlot } from "../grammar/slots/triggered";
import { oracleCard, parseContext } from "./oracle.fixture";

const ctx = parseContext();

const DWARVEN_MINE_TEXT =
    "({T}: Add {R}.)\nThis land enters tapped unless you control three or more other Mountains.\nWhen this land enters untapped, create a 1/1 red Dwarf creature token.";

describe("enters-untapped self head (CR 603.6a + CR 110.5b)", () => {
    it("golden — Dwarven Mine compiles whole: the untapped head and the counted entry condition", () => {
        const outcome = compileCard(
            oracleCard({
                name: "Dwarven Mine",
                manaCost: "",
                typeLine: "Land — Mountain",
                oracleText: DWARVEN_MINE_TEXT,
                power: undefined,
                toughness: undefined,
            })
        );
        if (outcome.state === "unparsed")
            throw new Error(JSON.stringify(outcome.gaps));
        expect(outcome.state).toBe("ready");
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Dwarven Mine",
                types: ["Land"],
                subtypes: ["Mountain"],
                oracleText: DWARVEN_MINE_TEXT,
                entersTappedUnlessControls: {
                    kind: "controls",
                    filter: { subtypes: ["Mountain"], excludeSource: true },
                    atLeast: 3,
                },
                compiledTriggeredAbilities: [
                    {
                        id: "dwarven-mine-trigger",
                        oracleText:
                            "When this land enters untapped, create a 1/1 red Dwarf creature token.",
                        head: {
                            kind: "entered",
                            scope: "self",
                            filter: { tapped: false },
                        },
                        effects: [
                            {
                                op: "createToken",
                                token: {
                                    name: "Dwarf",
                                    types: ["Creature"],
                                    subtypes: ["Dwarf"],
                                    power: 1,
                                    toughness: 1,
                                    colors: ["R"],
                                },
                                controller: "controller",
                            },
                        ],
                    },
                ],
            })
        );
    });

    it.each([
        [
            "another permanent entering untapped",
            "Whenever a land enters untapped, you gain 1 life.",
        ],
        [
            "the tapped direction",
            "When this land enters tapped, you gain 1 life.",
        ],
        [
            "a trailing rider on the head",
            "When this land enters untapped under your control, you gain 1 life.",
        ],
        [
            "a recurring opener",
            "Whenever this land enters untapped, you gain 1 life.",
        ],
    ])("REFUSES %s", (_label, line) => {
        expect(triggeredSlot.run(line, ctx).ok).toBe(false);
    });
});
