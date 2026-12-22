// The earthbend Verb Frame (CR 701.66a, issue #14010): "Earthbend N" and
// "Earthbend X, where X is <quantity>" lower to the shared `earthbendOps`
// composition on the one land the keyword action's rule text targets; every
// neighbouring form stays refused.
import { describe, expect, it } from "vitest";
import { earthbendOps } from "../../cards/abilities/earthbend";
import type { EffectValue } from "../../cards/types";
import { compileCard } from "../compile";
import type { OracleCard } from "../types";
import { oracleCard } from "./oracle.fixture";

const LAND = { type: "Land", count: 1, controller: "you" };

function compiled(card: Partial<OracleCard>) {
    const outcome = compileCard(oracleCard(card));
    if (outcome.state === "unparsed")
        throw new Error(`unparsed: ${JSON.stringify(outcome.gaps)}`);
    return outcome;
}

function sorcery(oracleText: string): Partial<OracleCard> {
    return {
        name: "Probe",
        manaCost: "{2}{G}",
        typeLine: "Sorcery",
        oracleText,
        power: undefined,
        toughness: undefined,
    };
}

describe("earthbend Verb Frame (CR 701.66a)", () => {
    it("a printed count, under its reminder text (Earthbending Lesson)", () => {
        const oracleText =
            "Earthbend 4. (Target land you control becomes a 0/0 creature with haste that's still a land. Put four +1/+1 counters on it. When it dies or is exiled, return it to the battlefield tapped.)";
        const outcome = compiled({
            ...sorcery(oracleText),
            name: "Earthbending Lesson",
            manaCost: "{3}{G}",
            typeLine: "Sorcery — Lesson",
        });
        expect(outcome.state).toBe("ready");
        // Written out, not through the factory: this is what the factory owes.
        expect(outcome.definition).toEqual({
            name: "Earthbending Lesson",
            types: ["Sorcery"],
            subtypes: ["Lesson"],
            manaCost: { X: 3, G: 1 },
            oracleText,
            targetRequirement: LAND,
            effects: [
                {
                    op: "animate",
                    target: { target: 0 },
                    power: 0,
                    toughness: 0,
                    grantedAbilities: ["haste"],
                },
                {
                    op: "counters",
                    action: "add",
                    counter: "+1/+1",
                    count: 4,
                    target: { target: 0 },
                },
                {
                    op: "delayedTrigger",
                    timing: "leaves-battlefield-indefinite",
                    oracleText:
                        "When it dies or is exiled, return it to the battlefield tapped.",
                    watch: { target: 0 },
                    capture: { $land: { target: 0 } },
                    effects: ["graveyard", "exile"].map((from) => ({
                        op: "moveZone",
                        target: { ref: "$land" },
                        from,
                        to: "battlefield",
                        tapped: true,
                        controller: "controller",
                    })),
                },
            ],
        });
    });

    it.each<[string, string, EffectValue]>([
        [
            "a counted set (Rockalanche)",
            "Earthbend X, where X is the number of Forests you control.",
            {
                count: {
                    zone: "battlefield",
                    controller: "controller",
                    filter: { subtype: "Forest" },
                },
            },
        ],
    ])("X defined by %s", (_name, text, count) => {
        const { definition } = compiled(sorcery(text));
        expect(definition.targetRequirement).toEqual(LAND);
        expect(definition.effects).toEqual(earthbendOps(count, { target: 0 }));
    });

    it("X defined by the mana spent to cast the source, on its own enters trigger (Toph, Greatest Earthbender)", () => {
        const { definition } = compiled({
            name: "Toph, Greatest Earthbender",
            typeLine: "Legendary Creature — Human Warrior Ally",
            oracleText:
                "When Toph enters, earthbend X, where X is the amount of mana spent to cast her.",
        });
        // CR 400.7d — the cast payment records nothing unless the card asks.
        expect(definition.noteManaSpent).toBe(true);
        expect(definition.triggerDescriptors).toEqual([
            {
                id: "toph-greatest-earthbender-trigger",
                oracleText:
                    "When Toph enters, earthbend X, where X is the amount of mana spent to cast her.",
                head: { kind: "entered", scope: "self" },
                targetRequirement: LAND,
                effects: earthbendOps(
                    { ref: "$source.manaSpentOnCast" },
                    { target: 0 }
                ),
            },
        ]);
    });

    it("a card that reads no mana spent does not ask for the record", () => {
        const { definition } = compiled({
            oracleText: "When this creature enters, earthbend 2.",
        });
        expect(definition.noteManaSpent).toBeUndefined();
    });

    it.each([
        ["an X nothing defines", "Earthbend X."],
        [
            "a tail defining an X the head does not print",
            "Earthbend 2, where X is the number of Forests you control.",
        ],
        [
            "the mana spent to cast a spell, not the source of an enters trigger",
            "Earthbend X, where X is the amount of mana spent to cast her.",
        ],
    ])("refuses %s", (_name, text) => {
        expect(compileCard(oracleCard(sorcery(text))).state).toBe("unparsed");
    });

    // Under an {X} cost the lowering could read X as the announced one, so only
    // the frame keeps this unprinted form out.
    it("refuses a bare X even where the cost announces one", () => {
        const card = { ...sorcery("Earthbend X."), manaCost: "{X}{G}" };
        expect(compileCard(oracleCard(card)).state).toBe("unparsed");
    });

    it("refuses the mana spent to cast the source on a trigger that is not its own entry", () => {
        expect(
            compileCard(
                oracleCard({
                    oracleText:
                        "Whenever this creature attacks, earthbend X, where X is the amount of mana spent to cast her.",
                })
            ).state
        ).toBe("unparsed");
    });
});
