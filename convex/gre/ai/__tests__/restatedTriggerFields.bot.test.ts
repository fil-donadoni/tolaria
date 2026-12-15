// ADR 0182 / issue #9790 — three fields restated a slice of a trigger's firing
// test for readers that are not the engine: the ETB marker (`etbAbility`) and
// the phase trigger's scope and step (`phaseScope`, `phaseStep`). A Trigger
// Head carries all three, so no factory or card stamps them: the Bot reads
// them off the head (`isEtbAbility`, `phaseHeadOf`), and off the factory's
// own arguments (`factoryHead`) for an ability a card file built by hand.

import { describe, expect, it } from "vitest";
import {
    catalogueDefinitions,
    getCardByName,
    getDefinition,
} from "../../../cards";
import { enteredTrigger } from "../../../cards/abilities/triggers/enteredTrigger";
import { phaseTrigger } from "../../../cards/abilities/triggers/phaseTrigger";
import { isEtbAbility, phaseHeadOf } from "../triggerHead";

const RETIRED_KEYS = ["etbAbility", "phaseScope", "phaseStep"] as const;

describe("restated trigger fields are retired (issue #9790)", () => {
    it("no expanded ability in the catalogue carries one of the three keys", () => {
        const stamped: string[] = [];
        for (const def of catalogueDefinitions()) {
            for (const t of def.triggeredAbilities ?? []) {
                for (const key of RETIRED_KEYS) {
                    if (key in t) stamped.push(`${def.name}:${t.id}:${key}`);
                }
            }
        }
        expect(stamped).toEqual([]);
    });
});

describe("phaseHeadOf reads the scope and step off the head", () => {
    it("an each-player trigger: Howling Mine's draw step", () => {
        const def = getDefinition(getCardByName("Howling Mine").id);
        const read = def.triggeredAbilities
            ?.map((t) => phaseHeadOf(t))
            .find((h) => h !== undefined);
        expect(read).toEqual({ scope: "each", step: "DRAW" });
    });

    it("a hand-built phaseTrigger (no head) reads off its factory arguments", () => {
        const ability = phaseTrigger({
            id: "t",
            oracleText: "At the beginning of your upkeep, draw.",
            phase: "UPKEEP",
            scope: "your",
            effects: [{ op: "draw", count: 1, player: "controller" }],
        });
        expect(ability.head).toBeUndefined();
        expect(phaseHeadOf(ability)).toEqual({ scope: "your", step: "UPKEEP" });
    });

    it("a trigger on another event reads as no phase head", () => {
        const ability = enteredTrigger({
            id: "e",
            oracleText: "When this enters, draw.",
            scope: "self",
            effects: [{ op: "draw", count: 1, player: "controller" }],
        });
        expect(phaseHeadOf(ability)).toBeUndefined();
    });
});

describe("isEtbAbility without a head reads the factory arguments", () => {
    const draw = [{ op: "draw", count: 1, player: "controller" }] as const;

    it("a self-scoped enteredTrigger is an ETB Ability", () => {
        const ability = enteredTrigger({
            id: "e",
            oracleText: "When this enters, draw.",
            scope: "self",
            effects: [...draw],
        });
        expect(ability.head).toBeUndefined();
        expect(isEtbAbility(ability)).toBe(true);
    });

    it("another permanent's entry is not", () => {
        const ability = enteredTrigger({
            id: "e",
            oracleText: "Whenever another creature you control enters, draw.",
            scope: "another-yours",
            effects: [...draw],
        });
        expect(isEtbAbility(ability)).toBe(false);
    });
});
