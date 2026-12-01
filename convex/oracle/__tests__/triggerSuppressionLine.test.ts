// Trigger suppression (issue #11397) — "<objects> entering [or dying] don't
// cause abilities to trigger", CR 603.2. Goldens compile the real Oracle lines
// (Torpor Orb, Karn, Argent Defender, Hushbringer); refusals pin the
// neighbours the anchored sentence must not read.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import type { OracleCard } from "../types";

const ORB_LINE = "Creatures entering don't cause abilities to trigger.";

const TORPOR_ORB: OracleCard = {
    oracleId: "97326cad-b13c-4e52-82ce-850a39e5ff08",
    name: "Torpor Orb",
    manaCost: "{2}",
    typeLine: "Artifact",
    oracleText: ORB_LINE,
};

const line = (oracleText: string): OracleCard => ({
    ...TORPOR_ORB,
    oracleId: "neighbour",
    name: "Neighbour",
    oracleText,
});

function compiledStatics(card: OracleCard): unknown {
    const outcome = compileCard(card);
    expect(outcome.state, JSON.stringify(outcome)).not.toBe("unparsed");
    if (outcome.state === "unparsed") return undefined;
    return sortKeys(
        (outcome.definition as { compiledStaticEffects?: unknown })
            .compiledStaticEffects
    );
}

describe("trigger suppression — golden", () => {
    it("Torpor Orb: creatures entering (CR 603.2 / 603.6a)", () => {
        const outcome = compileCard(TORPOR_ORB);
        expect(outcome.state, JSON.stringify(outcome)).not.toBe("unparsed");
        if (outcome.state === "unparsed") return;
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Torpor Orb",
                types: ["Artifact"],
                manaCost: { X: 2 },
                oracleText: ORB_LINE,
                compiledStaticEffects: [
                    {
                        kind: "trigger-suppression",
                        id: "torpor-orb-trigger-suppression",
                        events: ["PERMANENT_ENTERED"],
                        filter: { types: "Creature" },
                        oracleText: ORB_LINE,
                    },
                ],
            })
        );
    });

    it("Karn, Argent Defender: artifacts and creatures entering the battlefield", () => {
        const text =
            "Artifacts and creatures entering the battlefield don't cause abilities to trigger.";
        expect(
            compiledStatics({
                oracleId: "aecc621f-67da-41a7-9d47-05ded302ae35",
                name: "Karn, Argent Defender",
                manaCost: "{2}",
                typeLine: "Legendary Artifact Creature — Golem",
                oracleText: text,
                power: "1",
                toughness: "3",
            })
        ).toEqual(
            sortKeys([
                {
                    kind: "trigger-suppression",
                    id: "karn-argent-defender-trigger-suppression",
                    events: ["PERMANENT_ENTERED"],
                    filter: { types: ["Artifact", "Creature"] },
                    oracleText: text,
                },
            ])
        );
    });

    it("Hushbringer: creatures entering or dying (CR 603.10a)", () => {
        const text =
            "Creatures entering or dying don't cause abilities to trigger.";
        expect(
            compiledStatics({
                oracleId: "3d21f710-6bbc-41ae-a8e5-02debe3e02bd",
                name: "Hushbringer",
                manaCost: "{1}{W}",
                typeLine: "Creature — Faerie",
                oracleText: `Flying, lifelink\n${text}`,
                power: "1",
                toughness: "2",
            })
        ).toEqual(
            sortKeys([
                {
                    kind: "trigger-suppression",
                    id: "hushbringer-trigger-suppression",
                    events: ["PERMANENT_ENTERED", "CREATURE_DIED"],
                    filter: { types: "Creature" },
                    oracleText: text,
                },
            ])
        );
    });
});

describe("trigger suppression — refused neighbours", () => {
    it.each([
        "Creatures entering don't cause abilities to trigger unless they're tokens.",
        "Creatures your opponents control entering don't cause abilities to trigger.",
        "Nontoken creatures entering don't cause abilities to trigger.",
        "Artifacts entering don't cause abilities to trigger.",
        "Creatures dying don't cause abilities to trigger.",
        "Creatures attacking don't cause abilities to trigger.",
        "Permanents entering don't cause abilities to trigger.",
    ])("REFUSES %s", (text) => {
        expect(compileCard(line(text)).state).toBe("unparsed");
    });
});
