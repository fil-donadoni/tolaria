// "… that was dealt damage this turn" on a target descriptor — a look-back at
// the permanent's own damage history (CR 120.3), lowered to
// `TargetRequirement.dealtDamageThisTurn` (issue #13458).
//
//  1. GOLDENS — one real corpus card per accepted form, compiled whole: the
//     destroy trigger (Fathom Fleet Cutthroat), the damage trigger (Unsparing
//     Boltcaster) and the modal trigger whose second mode carries the clause
//     (Downwind Ambusher).
//  2. REFUSALS — the neighbours that stay unread: a sweep ("each creature …
//     that was dealt damage this turn"; no sweep selector reads a history), a
//     graveyard card and a player, neither of which is a permanent with a
//     damage history this filter reads.

import { describe, expect, it } from "vitest";
import type { CardDefinition } from "../../cards/types";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import type { OracleCard } from "../types";
import { oracleCard } from "./oracle.fixture";

function compiled(card: OracleCard): CardDefinition {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed")
        throw new Error(
            `${card.name} unparsed: ${JSON.stringify(outcome.gaps)}`
        );
    return outcome.definition as CardDefinition;
}

const FATHOM_FLEET_CUTTHROAT: OracleCard = {
    oracleId: "e90e3f58-1197-41c1-81c5-008e946eb539",
    name: "Fathom Fleet Cutthroat",
    manaCost: "{3}{B}",
    typeLine: "Creature — Human Pirate",
    oracleText:
        "When this creature enters, destroy target creature an opponent controls that was dealt damage this turn.",
    power: "3",
    toughness: "3",
    layout: "normal",
};

const UNSPARING_BOLTCASTER: OracleCard = {
    oracleId: "0a56a33b-033f-4398-8dc1-e531be059710",
    name: "Unsparing Boltcaster",
    manaCost: "{2}{R}",
    typeLine: "Creature — Ogre Wizard",
    oracleText:
        "When this creature enters, it deals 5 damage to target creature an opponent controls that was dealt damage this turn.",
    power: "3",
    toughness: "3",
    layout: "normal",
};

const DOWNWIND_AMBUSHER: OracleCard = {
    oracleId: "1e0a2709-2cd2-4954-81ca-60654ab03d7c",
    name: "Downwind Ambusher",
    manaCost: "{3}{B}",
    typeLine: "Creature — Skunk Assassin",
    oracleText:
        "Flash\nWhen this creature enters, choose one —\n• Target creature an opponent controls gets -1/-1 until end of turn.\n• Destroy target creature an opponent controls that was dealt damage this turn.",
    power: "4",
    toughness: "2",
    layout: "normal",
};

const DAMAGED_OPPONENT_CREATURE = {
    type: "Creature",
    count: 1,
    dealtDamageThisTurn: true,
    controller: "opponent",
} as const;

describe("goldens — one corpus card per accepted form (CR 120.3)", () => {
    it("Fathom Fleet Cutthroat — destroy target creature … dealt damage this turn", () => {
        expect(sortKeys(compiled(FATHOM_FLEET_CUTTHROAT))).toEqual(
            sortKeys({
                name: "Fathom Fleet Cutthroat",
                types: ["Creature"],
                subtypes: ["Human", "Pirate"],
                manaCost: { X: 3, B: 1 },
                power: 3,
                toughness: 3,
                oracleText: FATHOM_FLEET_CUTTHROAT.oracleText,
                triggerDescriptors: [
                    {
                        id: "fathom-fleet-cutthroat-trigger",
                        oracleText: FATHOM_FLEET_CUTTHROAT.oracleText,
                        head: { kind: "entered", scope: "self" },
                        targetRequirement: DAMAGED_OPPONENT_CREATURE,
                        effects: [{ op: "destroy", target: { target: 0 } }],
                    },
                ],
            })
        );
    });

    it("Unsparing Boltcaster — damage to target creature … dealt damage this turn", () => {
        expect(sortKeys(compiled(UNSPARING_BOLTCASTER))).toEqual(
            sortKeys({
                name: "Unsparing Boltcaster",
                types: ["Creature"],
                subtypes: ["Ogre", "Wizard"],
                manaCost: { X: 2, R: 1 },
                power: 3,
                toughness: 3,
                oracleText: UNSPARING_BOLTCASTER.oracleText,
                triggerDescriptors: [
                    {
                        id: "unsparing-boltcaster-trigger",
                        oracleText: UNSPARING_BOLTCASTER.oracleText,
                        head: { kind: "entered", scope: "self" },
                        targetRequirement: DAMAGED_OPPONENT_CREATURE,
                        effects: [
                            {
                                op: "dealDamage",
                                amount: 5,
                                to: { target: 0 },
                            },
                        ],
                    },
                ],
            })
        );
    });

    it("Downwind Ambusher — the clause on one mode only", () => {
        const mode1 =
            "Target creature an opponent controls gets -1/-1 until end of turn.";
        const mode2 =
            "Destroy target creature an opponent controls that was dealt damage this turn.";
        const trigger = `When this creature enters, choose one —\n• ${mode1}\n• ${mode2}`;
        expect(sortKeys(compiled(DOWNWIND_AMBUSHER))).toEqual(
            sortKeys({
                name: "Downwind Ambusher",
                types: ["Creature"],
                subtypes: ["Skunk", "Assassin"],
                manaCost: { X: 3, B: 1 },
                power: 4,
                toughness: 2,
                oracleText: DOWNWIND_AMBUSHER.oracleText,
                staticAbilities: ["flash"],
                triggerDescriptors: [
                    {
                        id: "downwind-ambusher-trigger",
                        oracleText: trigger,
                        head: { kind: "entered", scope: "self" },
                        effects: [],
                        modes: [
                            {
                                id: "downwind-ambusher-trigger-mode-1",
                                label: mode1.slice(0, -1),
                                oracleText: mode1,
                                targetRequirement: {
                                    type: "Creature",
                                    count: 1,
                                    controller: "opponent",
                                },
                                effects: [
                                    {
                                        op: "pump",
                                        target: { target: 0 },
                                        power: -1,
                                        toughness: -1,
                                        duration: { phase: "end-of-turn" },
                                    },
                                ],
                            },
                            {
                                id: "downwind-ambusher-trigger-mode-2",
                                label: mode2.slice(0, -1),
                                oracleText: mode2,
                                targetRequirement: DAMAGED_OPPONENT_CREATURE,
                                effects: [
                                    { op: "destroy", target: { target: 0 } },
                                ],
                            },
                        ],
                    },
                ],
            })
        );
    });
});

describe("refused neighbours — fail-closed (ADR 0105 § 2)", () => {
    it.each([
        [
            "a sweep: no sweep selector reads a damage history",
            "When this creature enters, destroy each creature an opponent controls that was dealt damage this turn.",
        ],
        [
            "a graveyard card has no damage history this filter reads",
            "When this creature enters, return target creature card in your graveyard that was dealt damage this turn to your hand.",
        ],
        [
            "a player is not a permanent",
            "When this creature enters, target opponent that was dealt damage this turn loses 2 life.",
        ],
    ])("%s", (_why, oracleText) => {
        expect(compileCard(oracleCard({ oracleText })).state).toBe("unparsed");
    });
});
