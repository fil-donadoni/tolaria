// CR 603.10a + CR 608.2h — "that creature's power / toughness" and "the
// creature's controller" behind "when enchanted creature dies" read what the
// death event recorded of the creature (issue #12789). The accepted forms and
// the refusals the rule keeps: the amount names a dead creature only behind a
// head that introduced one.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { oracleCard } from "./oracle.fixture";

function aura(line: string) {
    return compileCard(
        oracleCard({
            name: "Test Aura",
            manaCost: "{1}{U}",
            typeLine: "Enchantment — Aura",
            oracleText: `Enchant creature\n${line}`,
            power: undefined,
            toughness: undefined,
        })
    );
}

function effectsOf(outcome: ReturnType<typeof aura>): unknown {
    if (outcome.state === "unparsed") return undefined;
    return outcome.definition.triggerDescriptors?.[0]?.effects;
}

describe("a dead host's last-known power / toughness (CR 603.10a)", () => {
    it.each([
        ["toughness", "the creature's controller"],
        ["toughness", "that creature's controller"],
        ["power", "the creature's controller"],
    ])("reads %s and names %s", (word, who) => {
        const outcome = aura(
            `When enchanted creature dies, this Aura deals damage equal to that creature's ${word} to ${who}.`
        );
        expect(effectsOf(outcome)).toEqual([
            {
                op: "dealDamage",
                amount: { ref: `$event.${word}` },
                to: { player: { ref: "$event.controllerId" } },
            },
        ]);
    });

    it("refuses the amount behind a head that introduced no dead creature", () => {
        const outcome = aura(
            "Whenever enchanted creature becomes tapped, this Aura deals damage equal to that creature's toughness to the creature's controller."
        );
        expect(outcome.state).toBe("unparsed");
    });

    it("refuses a recipient other than the creature's controller", () => {
        const outcome = aura(
            "When enchanted creature dies, this Aura deals damage equal to that creature's toughness to any target."
        );
        expect(outcome.state).toBe("unparsed");
    });
});
