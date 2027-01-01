// "The sacrificed <object>'s power, toughness or mana value" as an amount
// (CR 608.2h): the permanent a cost sacrificed, read off the last known
// characteristics the stack item keeps of it, behind every verb that takes an
// amount — "<verb> … equal to …" and "<head printing X>, where X is …".
//
//  1. GOLDEN fixtures — a real Oracle row compiled whole, one per accepted
//     form: a spell's additional cost (Reckoner's Bargain, Fling, Forge Armor,
//     Carrion) and an activation cost (Disciple of Griselbrand). Each must be
//     `ready`: the Oracle gate seeds the cost victim's snapshot, as the
//     catalogue smoke sweep does, and resolves the script against it.
//  2. REFUSALS — a site whose costs sacrificed nothing (Adipose Offspring's
//     emerge trigger), a noun the cost did not sacrifice, and "half …, rounded
//     down", which the value grammar has no member for.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { oracleCard } from "./oracle.fixture";

function card(
    name: string,
    manaCost: string,
    typeLine: string,
    oracleText: string,
    pt?: readonly [string, string]
) {
    return oracleCard({
        name,
        manaCost,
        typeLine,
        oracleText,
        power: pt?.[0],
        toughness: pt?.[1],
    });
}

/** Compiles `c` whole: it reaches `ready` — the Oracle gate resolves its
 *  script with the cost victim's snapshot seeded — and its definition is
 *  `expected`, exactly. */
function expectGolden(c: ReturnType<typeof card>, expected: unknown): void {
    const outcome = compileCard(c);
    expect(outcome.state).toBe("ready");
    if (outcome.state === "unparsed") return;
    expect(outcome.definition).toEqual(expected);
}

const RECKONERS_BARGAIN =
    "As an additional cost to cast this spell, sacrifice an artifact or creature.\nYou gain life equal to the sacrificed permanent's mana value. Draw two cards.";
const FLING =
    "As an additional cost to cast this spell, sacrifice a creature.\nFling deals damage equal to the sacrificed creature's power to any target.";
const FORGE_ARMOR =
    "As an additional cost to cast this spell, sacrifice an artifact.\nPut X +1/+1 counters on target creature, where X is the sacrificed artifact's mana value.";
const CARRION =
    "As an additional cost to cast this spell, sacrifice a creature.\nCreate X 0/1 black Insect creature tokens, where X is the sacrificed creature's power.";
const DISCIPLE =
    "{1}, Sacrifice a creature: You gain life equal to the sacrificed creature's toughness.";

describe("the sacrificed object's characteristic as an amount (CR 608.2h)", () => {
    it("Reckoner's Bargain — life equal to the sacrificed permanent's mana value", () => {
        expectGolden(
            card("Reckoner's Bargain", "{1}{B}", "Instant", RECKONERS_BARGAIN),
            {
                name: "Reckoner's Bargain",
                types: ["Instant"],
                manaCost: { X: 1, B: 1 },
                oracleText: RECKONERS_BARGAIN,
                effects: [
                    {
                        op: "gainLife",
                        player: "controller",
                        amount: { sacrificed: { read: "manaValue" } },
                    },
                    { op: "draw", player: "controller", count: 2 },
                ],
                additionalCosts: {
                    sacrificeFilter: { types: ["Artifact", "Creature"] },
                },
            }
        );
    });

    it("Fling — damage equal to the sacrificed creature's power, on a spell", () => {
        expectGolden(card("Fling", "{1}{R}", "Instant", FLING), {
            name: "Fling",
            types: ["Instant"],
            manaCost: { X: 1, R: 1 },
            oracleText: FLING,
            effects: [
                {
                    op: "dealDamage",
                    amount: { sacrificed: { read: "power" } },
                    to: { target: 0 },
                },
            ],
            targetRequirement: { type: "any", count: 1 },
            additionalCosts: { sacrificeFilter: { types: ["Creature"] } },
        });
    });

    it("Forge Armor — where X is the sacrificed artifact's mana value", () => {
        expectGolden(card("Forge Armor", "{4}{R}", "Instant", FORGE_ARMOR), {
            name: "Forge Armor",
            types: ["Instant"],
            manaCost: { X: 4, R: 1 },
            oracleText: FORGE_ARMOR,
            effects: [
                {
                    op: "counters",
                    action: "add",
                    counter: "+1/+1",
                    target: { target: 0 },
                    count: { sacrificed: { read: "manaValue" } },
                },
            ],
            targetRequirement: { type: "Creature", count: 1 },
            additionalCosts: { sacrificeFilter: { types: ["Artifact"] } },
        });
    });

    it("Carrion — create X tokens, where X is the sacrificed creature's power", () => {
        expectGolden(card("Carrion", "{1}{B}{B}", "Instant", CARRION), {
            name: "Carrion",
            types: ["Instant"],
            manaCost: { X: 1, B: 2 },
            oracleText: CARRION,
            effects: [
                {
                    op: "createToken",
                    token: {
                        name: "Insect",
                        types: ["Creature"],
                        subtypes: ["Insect"],
                        power: 0,
                        toughness: 1,
                        colors: ["B"],
                    },
                    controller: "controller",
                    count: { sacrificed: { read: "power" } },
                },
            ],
            additionalCosts: { sacrificeFilter: { types: ["Creature"] } },
        });
    });

    it("Disciple of Griselbrand — an activation cost's victim's toughness", () => {
        expectGolden(
            card(
                "Disciple of Griselbrand",
                "{1}{B}",
                "Creature — Human Cleric",
                DISCIPLE,
                ["1", "1"]
            ),
            {
                name: "Disciple of Griselbrand",
                types: ["Creature"],
                subtypes: ["Human", "Cleric"],
                manaCost: { X: 1, B: 1 },
                power: 1,
                toughness: 1,
                oracleText: DISCIPLE,
                activatedAbilities: [
                    {
                        id: "disciple-of-griselbrand-ability",
                        oracleText: DISCIPLE,
                        cost: {
                            mana: { X: 1 },
                            sacrificeFilter: { types: ["Creature"] },
                        },
                        useStack: true,
                        effects: [
                            {
                                op: "gainLife",
                                player: "controller",
                                amount: { sacrificed: { read: "toughness" } },
                            },
                        ],
                    },
                ],
            }
        );
    });
});

describe("the sacrificed object's characteristic — refusals", () => {
    it("a site whose costs sacrificed nothing refuses the amount", () => {
        const outcome = compileCard(
            card(
                "Adipose Offspring",
                "{4}{W}",
                "Creature — Eldrazi Drone",
                "When this creature enters, create X 2/2 white Alien creature tokens, where X is the sacrificed creature's toughness.",
                ["4", "2"]
            )
        );
        expect(outcome.state).toBe("unparsed");
    });

    it("a noun the cost did not sacrifice is refused", () => {
        const outcome = compileCard(
            card(
                "Probe Bargain",
                "{1}{B}",
                "Instant",
                "As an additional cost to cast this spell, sacrifice a creature.\nYou gain life equal to the sacrificed artifact's mana value."
            )
        );
        expect(outcome.state).toBe("unparsed");
    });

    it("half the sacrificed creature's power, rounded down, is refused", () => {
        const outcome = compileCard(
            card(
                "Probe Shaman",
                "{R}",
                "Creature — Human Shaman",
                "{T}, Sacrifice a red or white creature: This creature deals damage to any target equal to half the sacrificed creature's power, rounded down.",
                ["1", "1"]
            )
        );
        expect(outcome.state).toBe("unparsed");
    });
});
