// An "at the beginning of" head whose body returns its own card from the
// graveyard to the battlefield, behind an intervening "if" (Silversmote Ghoul).
//
// CR 113.6m — the ability functions from the graveyard, so the descriptor
// carries `zone: "graveyard"`. CR 303.4f — an Aura put onto the battlefield by
// an effect naming no host owes a choice this lowering does not raise, so only
// a non-Aura source reads the hostless return. CR 603.4 — the condition is the
// shared condition sub-grammar's, checked again as the ability resolves.
//
// The engine half is `cards/__tests__/phaseHeadReturnFromGraveyard.test.ts`.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import type { OracleCard } from "../types";
import { oracleCard } from "./oracle.fixture";

const SILVERSMOTE_GHOUL: OracleCard = {
    oracleId: "67d55b4f-944e-4376-93ed-1a240bca1eae",
    name: "Silversmote Ghoul",
    manaCost: "{2}{B}",
    typeLine: "Creature — Zombie Vampire",
    oracleText:
        "At the beginning of your end step, if you gained 3 or more life this turn, return this card from your graveyard to the battlefield tapped.\n{1}{B}, Sacrifice this creature: Draw a card.",
    power: "3",
    toughness: "1",
    layout: "normal",
};

const TRIGGER_LINE = SILVERSMOTE_GHOUL.oracleText.split("\n")[0]!;

describe("golden — a phase head returns its own card from the graveyard", () => {
    it("Silversmote Ghoul: end step, life-gained if, tapped return (CR 113.6m + CR 603.4)", () => {
        expect(sortKeys(compileCard(SILVERSMOTE_GHOUL))).toEqual(
            sortKeys({
                state: "ready",
                definition: {
                    name: "Silversmote Ghoul",
                    types: ["Creature"],
                    subtypes: ["Zombie", "Vampire"],
                    manaCost: { X: 2, B: 1 },
                    power: 3,
                    toughness: 1,
                    oracleText: SILVERSMOTE_GHOUL.oracleText,
                    activatedAbilities: [
                        {
                            id: "silversmote-ghoul-ability",
                            oracleText:
                                "{1}{B}, Sacrifice this creature: Draw a card.",
                            cost: { mana: { X: 1, B: 1 }, sacrifice: true },
                            useStack: true,
                            effects: [
                                { op: "draw", player: "controller", count: 1 },
                            ],
                        },
                    ],
                    triggerDescriptors: [
                        {
                            id: "silversmote-ghoul-trigger",
                            oracleText: TRIGGER_LINE,
                            head: {
                                kind: "phase",
                                phase: "END_STEP",
                                scope: "your",
                            },
                            condition: {
                                kind: "life-changed-this-turn",
                                player: "you",
                                directions: ["gained"],
                                combine: "any",
                                atLeast: 3,
                            },
                            zone: "graveyard",
                            effects: [
                                {
                                    op: "moveZone",
                                    target: { ref: "$source" },
                                    to: "battlefield",
                                    tapped: true,
                                },
                            ],
                        },
                    ],
                },
                opsUsed: ["draw", "moveZone"],
                slots: ["activated", "triggered"],
            })
        );
    });
});

describe("refusals — the neighbours the phase head does not read", () => {
    it("an Aura owes the host the effect leaves open (CR 303.4f)", () => {
        const outcome = compileCard(
            oracleCard({
                typeLine: "Enchantment — Aura",
                oracleText: `Enchant creature\n${TRIGGER_LINE}`,
                power: undefined,
                toughness: undefined,
            })
        );
        expect(outcome.state).toBe("unparsed");
        expect(JSON.stringify(outcome)).toContain("names no host for an Aura");
    });
});
