// The text-changing frame: "Change the text of <object> by replacing all
// instances of one color word with another[ or one basic land type with
// another][ until end of turn]" (CR 612.1, layer 3 per CR 613.1c; issue
// #2763). It lowers to ONE `addTextChange` Op whose `kinds` are the word
// families the line names, in printed order, and whose `duration` is the
// printed one — absent, the change lasts indefinitely (CR 611.2a).

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { oracleCard } from "./oracle.fixture";

function compiled(card: ReturnType<typeof oracleCard>) {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed")
        throw new Error(
            `${card.name} unparsed: ${JSON.stringify(outcome.gaps)}`
        );
    return outcome.definition;
}

function instant(name: string, oracleId: string, oracleText: string) {
    return oracleCard({
        oracleId,
        name,
        manaCost: "{U}",
        typeLine: "Instant",
        oracleText,
        power: undefined,
        toughness: undefined,
    });
}

describe("change the text of … by replacing all instances of … (CR 612.1)", () => {
    it("compiles both word families with a duration — Crystal Spray, whole", () => {
        const oracleText =
            "Change the text of target spell or permanent by replacing all instances of one color word with another or one basic land type with another until end of turn.\nDraw a card.";
        expect(
            sortKeys(
                compiled(
                    instant(
                        "Crystal Spray",
                        "fe371e3a-976f-41d8-ad58-4b3b61415d71",
                        oracleText
                    )
                )
            )
        ).toEqual(
            sortKeys({
                name: "Crystal Spray",
                types: ["Instant"],
                manaCost: { U: 1 },
                oracleText,
                targetRequirement: { type: "spell-or-permanent", count: 1 },
                effects: [
                    {
                        op: "addTextChange",
                        target: { target: 0 },
                        kinds: ["color-word", "land-type"],
                        duration: { phase: "end-of-turn" },
                    },
                    { op: "draw", player: "controller", count: 1 },
                ],
            })
        );
    });

    it("compiles the colour-word form with no duration — Sleight of Mind", () => {
        const oracleText =
            'Change the text of target spell or permanent by replacing all instances of one color word with another. (For example, you may change "target black spell" to "target blue spell." This effect lasts indefinitely.)';
        const def = compiled(
            instant(
                "Sleight of Mind",
                "99dba614-40d3-41c1-a3b2-edc8777b010f",
                oracleText
            )
        );
        expect(def.effects).toEqual([
            {
                op: "addTextChange",
                target: { target: 0 },
                kinds: ["color-word"],
            },
        ]);
    });

    it("compiles the land-type form — Magical Hack", () => {
        const def = compiled(
            instant(
                "Magical Hack",
                "cba229fa-9035-405b-b091-3798898a37ee",
                'Change the text of target spell or permanent by replacing all instances of one basic land type with another. (For example, you may change "swampwalk" to "plainswalk." This effect lasts indefinitely.)'
            )
        );
        expect(def.effects).toEqual([
            {
                op: "addTextChange",
                target: { target: 0 },
                kinds: ["land-type"],
            },
        ]);
    });

    it("refuses a word family the Op does not read (creature types)", () => {
        const outcome = compileCard(
            instant(
                "Artificial Evolution",
                "c5ab6dc9-34af-434f-ae8e-b2389ee6c5ae",
                "Change the text of target spell or permanent by replacing all instances of one creature type with another. The new creature type can't be Wall. (This effect lasts indefinitely.)"
            )
        );
        expect(outcome.state).toBe("unparsed");
    });
});
