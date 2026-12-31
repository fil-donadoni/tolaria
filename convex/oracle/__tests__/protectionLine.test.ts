// Keyword line: "Protection from [quality]" (CR 702.16a/g, issue #4312).
//
//  1. GOLDEN — a real Oracle line compiled whole produces exactly the
//     engine's own `staticAbilities[]` strings, one per quality family the
//     engine parser names (colour, artifacts, everything, two-quality
//     shorthand, comma list, keyword run, colour count).
//  2. AGREEMENT — every accepted quality is one `parseProtectionQuality`
//     names; the grammar has no vocabulary of its own.
//  3. REFUSALS — qualities the engine cannot name stay `unparsed`.

import { describe, expect, it } from "vitest";
import { parseProtectionQuality } from "../../gre/protection";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { oracleCard } from "./oracle.fixture";

function creature(name: string, manaCost: string, oracleText: string) {
    return oracleCard({ name, manaCost, oracleText, typeLine: "Creature" });
}

function staticAbilitiesOf(oracleText: string): readonly string[] {
    const outcome = compileCard(creature("Fixture", "{1}{W}", oracleText));
    if (outcome.state === "unparsed")
        throw new Error(
            `${oracleText} unparsed: ${JSON.stringify(outcome.gaps)}`
        );
    return outcome.definition.staticAbilities ?? [];
}

describe("Protection line — golden fixtures (CR 702.16a)", () => {
    it.each([
        // Spectral Lynx / Vodalian Zombie
        ["Protection from green", ["protection from green"]],
        // Nacatl Savage — a card type
        ["Protection from artifacts", ["protection from artifacts"]],
        // Progenitus (CR 702.16j)
        ["Protection from everything", ["protection from everything"]],
        // Auriok Champion (CR 702.16g)
        [
            "Protection from black and from red",
            ["protection from black", "protection from red"],
        ],
        // Oversoul of Dusk (CR 702.16g, comma list)
        [
            "Protection from blue, from black, and from red",
            [
                "protection from blue",
                "protection from black",
                "protection from red",
            ],
        ],
        // Knights of Thorn — a run with another keyword
        ["Protection from red; banding", ["protection from red", "banding"]],
        ["Protection from instants", ["protection from instants"]],
        // Shoreline Raider — a creature SUBTYPE (CR 702.16a, issue #2765)
        ["Protection from Kavu", ["protection from kavu"]],
        // Plural subtype
        ["Protection from Goblins", ["protection from goblins"]],
        // Subtype comma list (CR 702.16g)
        [
            "Protection from Vampires, from Werewolves, and from Zombies",
            [
                "protection from vampires",
                "protection from werewolves",
                "protection from zombies",
            ],
        ],
        // Guardian of the Guildpact — a colour count (CR 105.2a)
        ["Protection from monocolored", ["protection from monocolored"]],
        // Stonecoil Serpent — a colour count in a keyword run (CR 105.2b)
        [
            "Reach, trample, protection from multicolored",
            ["reach", "trample", "protection from multicolored"],
        ],
        // CR 702.16g — a colour count beside a colour
        [
            "Protection from multicolored and from black",
            ["protection from multicolored", "protection from black"],
        ],
    ])("%s", (line, expected) => {
        expect(staticAbilitiesOf(line)).toEqual(expected);
    });

    it("Stonecoil Serpent compiles whole (CR 105.2b, CR 122.6)", () => {
        const oracleText =
            "Reach, trample, protection from multicolored\nThis creature enters with X +1/+1 counters on it.";
        const outcome = compileCard(
            oracleCard({
                name: "Stonecoil Serpent",
                manaCost: "{X}",
                typeLine: "Artifact Creature — Snake",
                oracleText,
                power: "0",
                toughness: "0",
            })
        );
        expect(outcome.state).not.toBe("unparsed");
        if (outcome.state === "unparsed") return;
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Stonecoil Serpent",
                types: ["Artifact", "Creature"],
                subtypes: ["Snake"],
                manaCost: { X: "X" },
                power: 0,
                toughness: 0,
                oracleText,
                staticAbilities: [
                    "reach",
                    "trample",
                    "protection from multicolored",
                ],
                entersWith: { counters: [{ type: "+1/+1", count: "X" }] },
            })
        );
    });
});

describe("Protection line — agrees with the engine parser", () => {
    it.each(["white", "blue", "black", "red", "green", "colorless"])(
        "colour %s",
        (colour) => {
            const [ability] = staticAbilitiesOf(`Protection from ${colour}`);
            expect(parseProtectionQuality(ability!)).not.toBeNull();
        }
    );
});

describe("Protection line — refusals (fail-closed)", () => {
    it.each([
        "Protection from Gobblins", // not a CR 205.3m creature type
        "Protection from multicolour", // not the CR 105.2b word
        "Protection from non-Spirit creatures",
        "Protection from Vampires, from Werewolves, and from Zombyes",
        "Protection from",
        "Protection from red and from",
        "Protection from red, from blue", // bare comma list is not printed
        "Protection from red and from blue, from green", // mixed separators
        "Protection from red and from blue and from green",
        "Protection from red, from blue, and from red", // duplicate
        "Protection from red and from red",
    ])("%s", (line) => {
        const outcome = compileCard(creature("Fixture", "{1}{W}", line));
        expect(outcome.state).toBe("unparsed");
    });
});
