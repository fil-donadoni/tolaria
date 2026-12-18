// "attacking or blocking creature": a combat-role disjunction (CR 508.1,
// CR 509.1) read as ONE adjective of a target descriptor.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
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
