// Dredge N (CR 702.52a): a keyword line emitting the one `staticAbilities`
// string "dredge N" the draw seam reads off a graveyard card
// (convex/cards/abilities/dredge.ts). One form, N an argument: goldens on
// the three Vintage Dredge creatures that print nothing else unread, and
// refusals for the neighbours no card prints.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { oracleCard } from "./oracle.fixture";

function reminder(word: string): string {
    return `(If you would draw a card, you may mill ${word} cards instead. If you do, return this card from your graveyard to your hand.)`;
}

const THUG_DIES =
    "When this creature dies, put target creature card from your graveyard on top of your library.";
const THUG_TEXT = `${THUG_DIES}\nDredge 4 ${reminder("four")}`;

const IMP_DAMAGE =
    "Whenever this creature deals combat damage to a creature, destroy that creature.";
const IMP_TEXT = `Flying\n${IMP_DAMAGE}\nDredge 5 ${reminder("five")}`;

const SHELL_SAC =
    "Sacrifice this creature: Put a +1/+1 counter on target creature.";
const SHELL_TEXT = `${SHELL_SAC}\nDredge 3 ${reminder("three")}`;

function thug(oracleText: string) {
    return compileCard(
        oracleCard({
            oracleId: "a426a258-fd8b-489c-8642-9868ee47de85",
            name: "Golgari Thug",
            manaCost: "{1}{B}",
            typeLine: "Creature — Human Warrior",
            oracleText,
            power: "1",
            toughness: "1",
        })
    );
}

function ready(outcome: ReturnType<typeof compileCard>) {
    if (outcome.state === "unparsed")
        throw new Error(JSON.stringify(outcome.gaps));
    expect(outcome.state).toBe("ready");
    return outcome.definition;
}

describe("dredge keyword line (CR 702.52a)", () => {
    it("golden: Golgari Thug — dredge 4 beside its dies trigger", () => {
        expect(sortKeys(ready(thug(THUG_TEXT)))).toEqual(
            sortKeys({
                name: "Golgari Thug",
                types: ["Creature"],
                subtypes: ["Human", "Warrior"],
                manaCost: { X: 1, B: 1 },
                power: 1,
                toughness: 1,
                oracleText: THUG_TEXT,
                staticAbilities: ["dredge 4"],
                triggerDescriptors: [
                    {
                        id: "golgari-thug-trigger",
                        oracleText: THUG_DIES,
                        head: { kind: "died", scope: "self" },
                        targetRequirement: {
                            type: "Creature",
                            count: 1,
                            zone: "graveyard",
                            controller: "you",
                        },
                        effects: [
                            {
                                op: "moveZone",
                                target: { target: 0 },
                                to: "library-top",
                            },
                        ],
                    },
                ],
            })
        );
    });

    it("golden: Stinkweed Imp — dredge 5 after a keyword run", () => {
        const outcome = compileCard(
            oracleCard({
                oracleId: "e005bc76-4985-4ec6-b9f6-cf6d0d9f5df4",
                name: "Stinkweed Imp",
                manaCost: "{2}{B}",
                typeLine: "Creature — Imp",
                oracleText: IMP_TEXT,
                power: "1",
                toughness: "2",
            })
        );
        expect(sortKeys(ready(outcome))).toEqual(
            sortKeys({
                name: "Stinkweed Imp",
                types: ["Creature"],
                subtypes: ["Imp"],
                manaCost: { X: 2, B: 1 },
                power: 1,
                toughness: 2,
                oracleText: IMP_TEXT,
                staticAbilities: ["flying", "dredge 5"],
                triggerDescriptors: [
                    {
                        id: "stinkweed-imp-trigger",
                        oracleText: IMP_DAMAGE,
                        head: {
                            kind: "damage-dealt",
                            source: "self",
                            recipient: "creature",
                            combat: true,
                        },
                        effects: [
                            {
                                op: "destroy",
                                target: { ref: "$event.damagedPermanent" },
                            },
                        ],
                    },
                ],
            })
        );
    });

    it("golden: Shambling Shell — dredge 3 beside a sacrifice ability", () => {
        const outcome = compileCard(
            oracleCard({
                oracleId: "9c50f6b1-8850-4b08-a994-3ccc17f25b83",
                name: "Shambling Shell",
                manaCost: "{1}{B}{G}",
                typeLine: "Creature — Plant Zombie",
                oracleText: SHELL_TEXT,
                power: "3",
                toughness: "1",
            })
        );
        expect(sortKeys(ready(outcome))).toEqual(
            sortKeys({
                name: "Shambling Shell",
                types: ["Creature"],
                subtypes: ["Plant", "Zombie"],
                manaCost: { X: 1, B: 1, G: 1 },
                power: 3,
                toughness: 1,
                oracleText: SHELL_TEXT,
                staticAbilities: ["dredge 3"],
                activatedAbilities: [
                    {
                        id: "shambling-shell-ability",
                        oracleText: SHELL_SAC,
                        cost: { sacrifice: true },
                        useStack: true,
                        effects: [
                            {
                                op: "counters",
                                action: "add",
                                counter: "+1/+1",
                                target: { target: 0 },
                                count: 1,
                            },
                        ],
                        targetRequirement: { type: "Creature", count: 1 },
                    },
                ],
            })
        );
    });

    it("refuses Dredge 0", () => {
        expect(thug(`${THUG_DIES}\nDredge 0`).state).toBe("unparsed");
    });

    it("refuses a variable dredge count", () => {
        expect(thug(`${THUG_DIES}\nDredge X`).state).toBe("unparsed");
    });

    it("refuses two dredge instances on one line", () => {
        expect(thug(`${THUG_DIES}\nDredge 2, dredge 3`).state).toBe("unparsed");
    });
});
