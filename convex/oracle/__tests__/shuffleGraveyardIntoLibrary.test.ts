// "Shuffle your graveyard into your library." (CR 701.24a, CR 404.1).
import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { oracleCard } from "./oracle.fixture";

const CLAUSE =
    "When this card is put into your graveyard from your library, shuffle your graveyard into your library.";

function sorcery(oracleText: string) {
    return oracleCard({
        name: "Gaea's Blessing",
        manaCost: "{1}{G}",
        oracleText,
        typeLine: "Sorcery",
        power: undefined,
        toughness: undefined,
    });
}

describe("Shuffle graveyard into library — (CR 701.24a, CR 404.1)", () => {
    it("lowers to a whole-zone moveZone then a shuffle at a milled-self head", () => {
        const outcome = compileCard(sorcery(`Draw a card.\n${CLAUSE}`));
        if (outcome.state === "unparsed")
            throw new Error(JSON.stringify(outcome.gaps));
        const { triggerDescriptors } = outcome.definition as {
            triggerDescriptors: { effects: readonly object[] }[];
        };
        const trig = triggerDescriptors[0]!;
        expect(sortKeys(trig.effects)).toEqual(
            sortKeys([
                {
                    op: "moveZone",
                    player: { ref: "$event.ownerId" },
                    from: "graveyard",
                    to: "library",
                },
                {
                    op: "libraryLook",
                    action: "shuffle",
                    player: { ref: "$event.ownerId" },
                },
            ])
        );
    });

    // CR 109.5 — "your" is the owner only on an object with no controller: a
    // spell, or a permanent's trigger, still names its controller.
    it.each([
        ["a spell", "Shuffle your graveyard into your library."],
        [
            "a battlefield head",
            "When this creature enters, shuffle your graveyard into your library.",
        ],
    ])("keeps the controller on %s", (site, oracleText) => {
        const outcome = compileCard(
            site === "a spell"
                ? sorcery(oracleText)
                : oracleCard({ name: "Shuffle Probe", oracleText })
        );
        if (outcome.state === "unparsed")
            throw new Error(JSON.stringify(outcome.gaps));
        const text = JSON.stringify(outcome.definition);
        expect(text).toContain('"op":"moveZone"');
        expect(text).not.toContain("$event.ownerId");
    });

    it("refuses the targeted-player neighbour", () => {
        const outcome = compileCard(
            sorcery(
                "When this card is put into your graveyard from your library, target player shuffles their graveyard into their library."
            )
        );
        expect(outcome.state).toBe("unparsed");
    });
});
