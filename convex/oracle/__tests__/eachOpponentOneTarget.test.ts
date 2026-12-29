// "For each opponent, <verb> up to one target <object> that player controls"
// (CR 102.2, CR 601.2c): with one opponent it is one optional target of
// theirs, whatever the verb and wherever the sentence is printed.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { oracleCard } from "./oracle.fixture";

function compiled(oracleText: string, typeLine = "Creature — Bear") {
    const outcome = compileCard(
        oracleCard({ name: "Test Card", typeLine, oracleText })
    );
    if (outcome.state === "unparsed")
        throw new Error(JSON.stringify(outcome.gaps));
    return outcome.definition;
}

const ONE_OF_THEIRS = {
    type: "Creature",
    count: { min: 0, max: 1 },
    controller: "opponent",
};
const DESTROY =
    "or each opponent, destroy up to one target creature that player controls.";

describe('"For each opponent, … up to one target …" (CR 601.2c)', () => {
    it("is read the same in a triggered, a spell, a chapter and a reflexive body", () => {
        const [trigger] = compiled(
            `When this creature enters, f${DESTROY}`
        ).triggerDescriptors!;
        const spell = compiled(`F${DESTROY}`, "Sorcery");
        const [chapter] = compiled(
            `I — F${DESTROY}`,
            "Enchantment — Saga"
        ).chapterAbilities!;
        for (const site of [trigger!, spell, chapter!]) {
            expect(site.targetRequirement).toEqual(ONE_OF_THEIRS);
            expect(site.effects).toEqual([
                { op: "destroy", target: { target: 0 } },
            ]);
        }
        const [behind] = compiled(
            `When this creature enters, you may pay {2}. When you do, f${DESTROY}`
        ).triggerDescriptors!;
        expect(behind!.targetRequirement).toBeUndefined();
        expect(behind!.effects[1]).toMatchObject({
            then: [
                {
                    op: "reflexiveTrigger",
                    targetRequirement: ONE_OF_THEIRS,
                    effects: [{ op: "destroy", target: { target: 0 } }],
                },
            ],
        });
    });

    it("Mass Mutiny — the control change, and the sentences on those creatures", () => {
        const spell = compiled(
            "For each opponent, gain control of up to one target creature that player controls until end of turn. Untap those creatures. They gain haste until end of turn.",
            "Sorcery"
        );
        expect(spell.targetRequirement).toEqual(ONE_OF_THEIRS);
        expect(spell.effects).toEqual([
            {
                op: "gainControl",
                target: { target: 0 },
                controller: "controller",
                duration: "until-end-of-turn",
            },
            { op: "tapUntap", action: "untap", target: { target: 0 } },
            {
                op: "grantAbility",
                target: { target: 0 },
                ability: "haste",
                duration: { phase: "end-of-turn" },
            },
        ]);
    });

    it.each([
        [
            "a target in that player's graveyard",
            "For each opponent, exile up to one target creature card from that player's graveyard.",
        ],
        [
            "an instruction repeated with no target",
            "For each opponent, draw a card.",
        ],
        [
            "a mandatory target",
            "For each opponent, destroy target creature that player controls.",
        ],
        [
            "a plural naming one target of no opponent",
            "Tap up to one target creature. Those creatures gain haste until end of turn.",
        ],
    ])("refuses %s", (_name, text) => {
        expect(
            compileCard(
                oracleCard({
                    name: "Test Card",
                    typeLine: "Sorcery",
                    oracleText: text,
                })
            ).state
        ).toBe("unparsed");
    });
});
