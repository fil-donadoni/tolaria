// Activation lock (issue #5309, #10601) — "Activated abilities of creatures
// [artifacts] can't be activated.", CR 602.5 / 605.1a. The golden compiles the real Oracle line
// (Cursed Totem); refusals pin the neighbours; the behaviour block runs the
// rebuilt effect through the engine's own scan (`activationRestrictionViolation`).

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import type { OracleCard } from "../types";

const LINE = "Activated abilities of creatures can't be activated.";

const TOTEM: OracleCard = {
    oracleId: "cc99ee76-45b6-4f1d-b0b0-7da8775ca90c",
    name: "Cursed Totem",
    manaCost: "{2}",
    typeLine: "Artifact",
    oracleText: LINE,
};

const ARTIFACT_LINE = "Activated abilities of artifacts can't be activated.";

const NULL_ROD: OracleCard = {
    oracleId: "2f83ca86-e23d-40f7-8085-6928d8cfef9b",
    name: "Null Rod",
    manaCost: "{2}",
    typeLine: "Artifact",
    oracleText: ARTIFACT_LINE,
};

const OUPHE: OracleCard = {
    oracleId: "0c4bc9ea-a5fd-4f44-96a1-5448eee228c4",
    name: "Collector Ouphe",
    manaCost: "{1}{G}",
    typeLine: "Creature — Ouphe",
    power: "2",
    toughness: "2",
    oracleText: ARTIFACT_LINE,
};

const line = (oracleText: string): OracleCard => ({
    ...TOTEM,
    oracleId: "neighbour",
    name: "Neighbour",
    oracleText,
});

describe("activation lock — golden", () => {
    it("creatures' activated abilities can't be activated (CR 602.5)", () => {
        const outcome = compileCard(TOTEM);
        expect(outcome.state, JSON.stringify(outcome)).not.toBe("unparsed");
        if (outcome.state === "unparsed") return;
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Cursed Totem",
                types: ["Artifact"],
                manaCost: { X: 2 },
                oracleText: LINE,
                compiledStaticEffects: [
                    {
                        kind: "activation-restriction",
                        id: "cursed-totem-creature-activation-lock",
                        filter: { types: "Creature" },
                        oracleText: LINE,
                    },
                ],
            })
        );
    });

    it("artifacts' activated abilities can't be activated (Null Rod)", () => {
        const outcome = compileCard(NULL_ROD);
        expect(outcome.state, JSON.stringify(outcome)).not.toBe("unparsed");
        if (outcome.state === "unparsed") return;
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Null Rod",
                types: ["Artifact"],
                manaCost: { X: 2 },
                oracleText: ARTIFACT_LINE,
                compiledStaticEffects: [
                    {
                        kind: "activation-restriction",
                        id: "null-rod-artifact-activation-lock",
                        filter: { types: "Artifact" },
                        oracleText: ARTIFACT_LINE,
                    },
                ],
            })
        );
    });

    it("the lock rides a creature body (Collector Ouphe)", () => {
        const outcome = compileCard(OUPHE);
        expect(outcome.state, JSON.stringify(outcome)).not.toBe("unparsed");
        if (outcome.state === "unparsed") return;
        expect(outcome.definition.compiledStaticEffects).toEqual([
            {
                kind: "activation-restriction",
                id: "collector-ouphe-artifact-activation-lock",
                filter: { types: "Artifact" },
                oracleText: ARTIFACT_LINE,
            },
        ]);
    });
});

describe("activation lock — refused neighbours", () => {
    it.each([
        "Activated abilities of artifacts can't be activated unless they're mana abilities.",
        "Activated abilities of artifacts your opponents control can't be activated.",
        "Activated abilities of artifacts and creatures can't be activated.",
        "Activated abilities of creatures can't be activated unless they're mana abilities.",
        "Activated abilities of creatures your opponents control can't be activated.",
        "Activated abilities of creatures can't be activated during combat.",
        "Activated abilities can't be activated.",
    ])("REFUSES %s", (text) => {
        expect(compileCard(line(text)).state).toBe("unparsed");
    });
});
