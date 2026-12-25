// Named Equipment tokens (CR 111.3 + CR 301.5 + CR 702.6a, issue #14598):
// both printed spellings, and the neighbours that stay unread.

import { describe, it, expect } from "vitest";
import { compileCard } from "../compile";
import { oracleCard } from "./oracle.fixture";

const enters = (body: string) =>
    compileCard(
        oracleCard({
            name: "Probe",
            typeLine: "Creature — Dwarf",
            oracleText: `When this creature enters, ${body}.`,
        })
    );

function spec(body: string) {
    const outcome = enters(body);
    if (outcome.state !== "ready") throw new Error(outcome.state);
    const effects = outcome.definition!.triggerDescriptors![0]!.effects!;
    expect(effects).toHaveLength(1);
    const [op] = effects;
    if (op!.op !== "createToken") throw new Error(op!.op);
    return op!.token;
}

describe("named Equipment tokens", () => {
    it("reads the legendary form, its keywords and its equip cost", () => {
        const token = spec(
            'create Cragflame, a legendary colorless Equipment artifact token with "Equipped creature gets +1/+1 and has vigilance, trample, and haste" and equip {2}'
        );
        expect(token.name).toBe("Cragflame");
        expect(token.supertypes).toEqual(["Legendary"]);
        expect(token.staticEffectKeys).toEqual([
            "equipped-creature-gets=1/1",
            "equipped-creature-has=vigilance",
            "equipped-creature-has=trample",
            "equipped-creature-has=haste",
        ]);
        expect(token.activatedAbilities![0]!.cost).toEqual({
            mana: { X: 2 },
        });
    });

    it('reads the "named <Name>" form with any printed size', () => {
        const token = spec(
            'create a colorless Equipment artifact token named Sturdy Shield with "Equipped creature gets +1/+2" and equip {2}'
        );
        expect(token.name).toBe("Sturdy Shield");
        expect(token.supertypes).toBeUndefined();
        expect(token.staticEffectKeys).toEqual(["equipped-creature-gets=1/2"]);
    });

    it("refuses a static it cannot write whole", () => {
        expect(
            enters(
                'create a colorless Equipment artifact token named Rock with "Equipped creature can\'t be blocked" and equip {2}'
            ).state
        ).not.toBe("ready");
    });
});
