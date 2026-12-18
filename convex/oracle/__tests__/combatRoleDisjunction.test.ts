// "attacking or blocking creature": a combat-role disjunction (CR 508.1,
// CR 509.1) read as ONE adjective of a target descriptor.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { oracleCard } from "./oracle.fixture";

const archer = oracleCard({
    name: "Aven Archer",
    manaCost: "{3}{W}",
    typeLine: "Creature — Bird Archer",
    power: "1",
    toughness: "2",
    oracleText:
        "Flying\n{2}{W}, {T}: Aven Archer deals 2 damage to target attacking or blocking creature.",
});

describe("attacking or blocking target (CR 508.1, CR 509.1)", () => {
    it("compiles the activated ability with an OR combat-role filter", () => {
        const out = compileCard(archer);
        expect(out.state).not.toBe("unparsed");
        expect(JSON.stringify(out)).toContain(
            '"combatRoleFilter":["attacking","blocking"]'
        );
    });
});

describe("Channel — attacking or blocking with a self reduction (CR 602.2b, CR 601.2f)", () => {
    const eiganjo = oracleCard({
        name: "Eiganjo, Seat of the Empire",
        manaCost: "",
        typeLine: "Legendary Land",
        power: undefined,
        toughness: undefined,
        oracleText:
            "{T}: Add {W}.\nChannel — {2}{W}, Discard this card: It deals 4 damage to target attacking or blocking creature. This ability costs {1} less to activate for each legendary creature you control.",
    });
    it("lowers the reduction onto cost.selfReduction and the OR role filter", () => {
        const out = compileCard(eiganjo);
        expect(out.state).toBe("ready");
        if (out.state !== "ready") return;
        expect(
            sortKeys(out.definition.activatedAbilities!.find((a) => a.useStack))
        ).toEqual(
            sortKeys({
                id: "eiganjo-seat-of-the-empire-ability-2",
                oracleText:
                    "Channel — {2}{W}, Discard this card: It deals 4 damage to target attacking or blocking creature. This ability costs {1} less to activate for each legendary creature you control.",
                cost: {
                    mana: { X: 2, W: 1 },
                    discardThis: true,
                    selfReduction: {
                        perCount: { X: 1 },
                        countFilter: {
                            types: ["Creature"],
                            supertypes: ["Legendary"],
                        },
                    },
                },
                useStack: true,
                effects: [{ op: "dealDamage", amount: 4, to: { target: 0 } }],
                activateFromHand: true,
                targetRequirement: {
                    type: "Creature",
                    count: 1,
                    combatRoleFilter: ["attacking", "blocking"],
                },
            })
        );
    });

    it("refuses a census naming permanents you do not control", () => {
        const out = compileCard({
            ...eiganjo,
            oracleText: eiganjo.oracleText.replace(
                "legendary creature you control",
                "legendary creature"
            ),
        });
        expect(out.state).toBe("unparsed");
    });
});

describe("attacking or blocking beside a static filter (fail-closed)", () => {
    it("does not read the disjunction as an AND of two roles", () => {
        const out = compileCard(
            oracleCard({
                name: "Test Anthem",
                manaCost: "{W}",
                typeLine: "Enchantment",
                power: undefined,
                toughness: undefined,
                oracleText:
                    "Attacking or blocking creatures you control get +1/+1.",
            })
        );
        expect(out.state).toBe("unparsed");
    });
});
