// "Spend this mana only to cast an instant or sorcery spell." after a mana
// production (CR 106.6): the mana-ability rider lowered to
// `manaRestriction: "instant-or-sorcery-spell"`, and the engine eligibility
// check that restriction reads.
//
//  1. GOLDEN — a fixed production (Vodalian Arcanist) and "one mana of any
//     color" (Pelargir Survivor's first ability).
//  2. ELIGIBILITY — `restrictionAllowsSpell` / `restrictionAllowsAbility`.
//  3. REFUSAL — a neighbouring sentence ("…or a kicked spell") stays unparsed.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import {
    restrictionAllowsAbility,
    restrictionAllowsSpell,
} from "../../gre/state";
import { oracleCard } from "./oracle.fixture";

const RIDER = "Spend this mana only to cast an instant or sorcery spell.";

function creature(oracleText: string) {
    return compileCard(
        oracleCard({
            name: "Test Arcanist",
            manaCost: "{1}{U}",
            typeLine: "Creature — Merfolk Wizard",
            oracleText,
            power: "1",
            toughness: "3",
        })
    );
}

describe("instant-or-sorcery mana rider (CR 106.6)", () => {
    it("lowers a fixed production", () => {
        const outcome = creature(`{T}: Add {C}. ${RIDER}`);
        expect(outcome.state).toBe("ready");
        if (outcome.state !== "ready") return;
        expect(outcome.definition.activatedAbilities?.[0]).toMatchObject({
            cost: { tap: true },
            manaProduced: { C: 1 },
            manaRestriction: "instant-or-sorcery-spell",
        });
    });

    it("lowers one mana of any color", () => {
        const outcome = creature(`{T}: Add one mana of any color. ${RIDER}`);
        expect(outcome.state).toBe("ready");
        if (outcome.state !== "ready") return;
        const ability = outcome.definition.activatedAbilities?.[0];
        expect(ability?.manaRestriction).toBe("instant-or-sorcery-spell");
        expect(ability?.manaChoices).toHaveLength(5);
    });

    it("refuses the neighbouring kicked-spell rider", () => {
        const outcome = creature(
            "{T}: Add {C}. Spend this mana only to cast an instant or sorcery spell or a kicked spell."
        );
        expect(outcome.state).toBe("unparsed");
    });

    it("pays for instant and sorcery spells only, never an ability", () => {
        const r = "instant-or-sorcery-spell";
        expect(restrictionAllowsSpell(r, ["Instant"], [])).toBe(true);
        expect(restrictionAllowsSpell(r, ["Sorcery"], [])).toBe(true);
        expect(restrictionAllowsSpell(r, ["Creature"], [])).toBe(false);
        expect(restrictionAllowsSpell(r, ["Land"], [])).toBe(false);
        expect(restrictionAllowsAbility(r, ["Artifact"])).toBe(false);
    });
});
