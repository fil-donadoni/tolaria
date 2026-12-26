// The Aetherdrift Pilot token's rider, read into `createToken` (issue #14366):
// CR 702.122b (crewing) and CR 702.171c (saddling).

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { oracleCard } from "./oracle.fixture";

const RIDER =
    "This token saddles Mounts and crews Vehicles as though its power were 2 greater.";
const HEXPROOF =
    "Target permanent you control gains hexproof and indestructible until end of turn.";
const PILOT = `Create a 1/1 colorless Pilot creature token with "${RIDER}"`;
const ORACLE = `Choose one —\n• ${HEXPROOF}\n• ${PILOT}`;

function instant(oracleText: string) {
    return oracleCard({
        name: "Defend the Rider",
        manaCost: "{G}",
        oracleText,
        typeLine: "Instant",
        power: undefined,
        toughness: undefined,
    });
}

const PILOT_OP = {
    op: "createToken",
    token: {
        name: "Pilot",
        types: ["Creature"],
        subtypes: ["Pilot"],
        power: 1,
        toughness: 1,
        colors: [],
        crewPowerBonus: 2,
        saddlePowerBonus: 2,
    },
    controller: "controller",
};

describe("Pilot token rider (CR 702.122b, CR 702.171c)", () => {
    it("Defend the Rider compiles whole", () => {
        const outcome = compileCard(instant(ORACLE));
        expect(outcome.state).toBe("ready");
        if (outcome.state === "unparsed") return;
        const grant = (ability: string) => ({
            op: "grantAbility",
            target: { target: 0 },
            ability,
            duration: { phase: "end-of-turn" },
        });
        expect(outcome.definition).toEqual({
            name: "Defend the Rider",
            types: ["Instant"],
            manaCost: { G: 1 },
            oracleText: ORACLE,
            modes: [
                {
                    id: "defend-the-rider-mode-1",
                    label: HEXPROOF.slice(0, -1),
                    oracleText: HEXPROOF,
                    effects: [grant("hexproof"), grant("indestructible")],
                    targetRequirement: {
                        type: [
                            "Artifact",
                            "Battle",
                            "Creature",
                            "Enchantment",
                            "Land",
                            "Planeswalker",
                        ],
                        count: 1,
                        controller: "you",
                    },
                },
                {
                    id: "defend-the-rider-mode-2",
                    // The full stop belongs to the quoted ability: none is
                    // cut off the label, none added to the text.
                    label: PILOT,
                    oracleText: PILOT,
                    effects: [PILOT_OP],
                },
            ],
        });
    });

    it("reads the rider as a plain spell sentence too", () => {
        const outcome = compileCard(instant(PILOT));
        if (outcome.state === "unparsed") throw new Error("unparsed");
        expect(outcome.definition.effects).toEqual([PILOT_OP]);
    });

    it.each([
        [
            "the crew-only rider",
            'Create a 1/1 colorless Pilot creature token with "This token crews Vehicles as though its power were 2 greater."',
        ],
        [
            "a colorless creature token with no ability",
            "Create a 1/1 colorless Pilot creature token.",
        ],
        [
            "another quoted ability",
            'Create a 1/1 colorless Pilot creature token with "This token can\'t block."',
        ],
    ])("refuses %s", (_, line) => {
        expect(compileCard(instant(line)).state).toBe("unparsed");
    });
});
