// "<subject> gets +X/+0 until end of turn, where X is <amount>" (CR 107.3,
// CR 613.4c, CR 608.2h).
//
// The head prints X as the pump's power and the tail defines it; the amount is
// read once, as the pump is applied. Goldens pin the two accepted amounts —
// the source's power and a counted graveyard set — and the refusals pin the
// neighbours no corpus card evidences.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { oracleCard } from "./oracle.fixture";

const BRAMBLEGUARD_LINE =
    "At the beginning of combat on your turn, target creature you control gets +X/+0 until end of turn, where X is this creature's power.";
// Sarevok the Usurper's trigger line; its other line ("Specialize {3}") is
// another gap, so the line is compiled on its own.
const SAREVOK_LINE =
    "At the beginning of combat on your turn, target creature you control gets +X/+0 until end of turn, where X is the number of creature cards in your graveyard.";
const SOLDIERS_LINE =
    "At the beginning of combat on your turn, target creature you control gets +X/+0 until end of turn, where X is the number of Soldiers you control.";

const BRAMBLEGUARD_CAPTAIN = oracleCard({
    oracleId: "104baa4e-a3f3-45dc-979d-4c58b659ba1a",
    name: "Brambleguard Captain",
    manaCost: "{3}{R}",
    typeLine: "Creature — Mouse Soldier",
    oracleText: BRAMBLEGUARD_LINE,
    power: "2",
    toughness: "3",
});

const SAREVOK_THE_USURPER_LINE = oracleCard({
    oracleId: "e1a06ac0-cb7f-41e6-b035-361b7a7ef560",
    name: "Sarevok the Usurper",
    manaCost: "{3}{B}",
    typeLine: "Legendary Creature — Human Knight",
    oracleText: SAREVOK_LINE,
    power: "3",
    toughness: "3",
});

function probe(oracleText: string) {
    return oracleCard({
        name: "Probe",
        manaCost: "{3}{R}",
        typeLine: "Creature — Mouse Soldier",
        oracleText,
        power: "2",
        toughness: "3",
    });
}

const COMBAT_HEAD = {
    kind: "phase",
    phase: "BEGINNING_OF_COMBAT",
    scope: "your",
} as const;
const OWN_CREATURE = { type: "Creature", count: 1, controller: "you" } as const;

describe("where-X pump — goldens (CR 107.3 + CR 613.4c)", () => {
    it("Brambleguard Captain: X is the source's power as the pump applies (CR 608.2h)", () => {
        const outcome = compileCard(BRAMBLEGUARD_CAPTAIN);
        expect(outcome.state).toBe("ready");
        if (outcome.state !== "ready") return;
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Brambleguard Captain",
                types: ["Creature"],
                subtypes: ["Mouse", "Soldier"],
                manaCost: { X: 3, R: 1 },
                power: 2,
                toughness: 3,
                oracleText: BRAMBLEGUARD_LINE,
                triggerDescriptors: [
                    {
                        id: "brambleguard-captain-trigger",
                        oracleText: BRAMBLEGUARD_LINE,
                        head: COMBAT_HEAD,
                        targetRequirement: OWN_CREATURE,
                        effects: [
                            // CR 107.1b — a negative power pumps by 0.
                            {
                                op: "if",
                                predicate: {
                                    left: { ref: "$source.power" },
                                    op: "ge",
                                    right: 1,
                                },
                                then: [
                                    {
                                        op: "pump",
                                        target: { target: 0 },
                                        power: { ref: "$source.power" },
                                        toughness: 0,
                                        duration: { phase: "end-of-turn" },
                                    },
                                ],
                            },
                        ],
                    },
                ],
            })
        );
    });

    it("Sarevok the Usurper: X counts the creature cards in your graveyard", () => {
        const outcome = compileCard(SAREVOK_THE_USURPER_LINE);
        expect(outcome.state).toBe("ready");
        if (outcome.state !== "ready") return;
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Sarevok the Usurper",
                supertypes: ["Legendary"],
                types: ["Creature"],
                subtypes: ["Human", "Knight"],
                manaCost: { X: 3, B: 1 },
                power: 3,
                toughness: 3,
                oracleText: SAREVOK_LINE,
                triggerDescriptors: [
                    {
                        id: "sarevok-the-usurper-trigger",
                        oracleText: SAREVOK_LINE,
                        head: COMBAT_HEAD,
                        targetRequirement: OWN_CREATURE,
                        effects: [
                            {
                                op: "pump",
                                target: { target: 0 },
                                power: {
                                    count: {
                                        zone: "graveyard",
                                        controller: "controller",
                                        filter: { type: ["Creature"] },
                                    },
                                },
                                toughness: 0,
                                duration: { phase: "end-of-turn" },
                            },
                        ],
                    },
                ],
            })
        );
    });

    it("Heidegger's line: X counts the Soldiers you control", () => {
        const outcome = compileCard(probe(SOLDIERS_LINE));
        expect(outcome.state).toBe("ready");
        if (outcome.state !== "ready") return;
        expect(outcome.definition.triggerDescriptors?.[0]?.effects).toEqual([
            {
                op: "pump",
                target: { target: 0 },
                power: {
                    count: {
                        zone: "battlefield",
                        controller: "controller",
                        filter: { subtype: "Soldier" },
                    },
                },
                toughness: 0,
                duration: { phase: "end-of-turn" },
            },
        ]);
    });
});

describe("where-X pump — the same clause at other sites (CR 107.3)", () => {
    it("Ghoul's Feast: a spell's announced target gets +X/+0", () => {
        const text =
            "Target creature gets +X/+0 until end of turn, where X is the number of creature cards in your graveyard.";
        const outcome = compileCard(
            oracleCard({
                oracleId: "042e0533-faf4-475e-be7b-438d23c6e605",
                name: "Ghoul's Feast",
                manaCost: "{1}{B}",
                typeLine: "Instant",
                oracleText: text,
            })
        );
        expect(outcome.state).toBe("ready");
        if (outcome.state !== "ready") return;
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Ghoul's Feast",
                types: ["Instant"],
                manaCost: { X: 1, B: 1 },
                oracleText: text,
                targetRequirement: { type: "Creature", count: 1 },
                effects: [
                    {
                        op: "pump",
                        target: { target: 0 },
                        power: {
                            count: {
                                zone: "graveyard",
                                controller: "controller",
                                filter: { type: ["Creature"] },
                            },
                        },
                        toughness: 0,
                        duration: { phase: "end-of-turn" },
                    },
                ],
            })
        );
    });

    it("Hellkite Igniter: the source pumps itself by a counted set", () => {
        const ability =
            "{1}{R}: This creature gets +X/+0 until end of turn, where X is the number of artifacts you control.";
        const outcome = compileCard(
            oracleCard({
                oracleId: "12aba1d4-477f-4d36-96bb-c3c7bbd51b75",
                name: "Hellkite Igniter",
                manaCost: "{5}{R}{R}",
                typeLine: "Creature — Dragon",
                oracleText: `Flying, haste\n${ability}`,
                power: "5",
                toughness: "5",
            })
        );
        expect(outcome.state).toBe("ready");
        if (outcome.state !== "ready") return;
        expect(outcome.definition.activatedAbilities?.[0]?.effects).toEqual([
            {
                op: "pump",
                target: { ref: "$source" },
                power: {
                    count: {
                        zone: "battlefield",
                        controller: "controller",
                        filter: { type: ["Artifact"] },
                    },
                },
                toughness: 0,
                duration: { phase: "end-of-turn" },
            },
        ]);
    });
});

describe("where-X pump — refused neighbours (fail-closed)", () => {
    it.each([
        [
            "an X the tail does not define",
            "At the beginning of combat on your turn, target creature you control gets +X/+0 until end of turn.",
        ],
        [
            "X on toughness alone",
            "At the beginning of combat on your turn, target creature you control gets +0/+X until end of turn, where X is this creature's power.",
        ],
        [
            "X beside a printed toughness",
            "At the beginning of combat on your turn, target creature you control gets +X/+1 until end of turn, where X is this creature's power.",
        ],
        [
            "an amount no fixture reads for a pump",
            "At the beginning of combat on your turn, target creature you control gets +X/+0 until end of turn, where X is the number of basic land types among lands you control.",
        ],
    ])("%s stays unparsed", (_form, text) => {
        expect(compileCard(probe(text)).state).toBe("unparsed");
    });
});
