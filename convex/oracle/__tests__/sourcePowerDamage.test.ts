// CR 608.2h + CR 208.1 — "this creature deals damage equal to its power" where
// no cost sacrificed the source: `$source.power`, live or last known.
import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { oracleCard } from "./oracle.fixture";

const SOURCE_POWER = { ref: "$source.power" } as const;

function creature(oracleText: string, name = "Test Creature") {
    return oracleCard({
        name,
        manaCost: "{2}{R}",
        typeLine: "Creature — Elemental",
        oracleText,
        power: "2",
        toughness: "2",
    });
}

function effectsOf(
    oracleText: string,
    slot: "activatedAbilities" | "triggerDescriptors"
) {
    const outcome = compileCard(creature(oracleText));
    if (outcome.state === "unparsed")
        throw new Error(`unparsed: ${JSON.stringify(outcome.gaps)}`);
    const def = outcome.definition as unknown as Record<
        string,
        Array<{ effects?: unknown }>
    >;
    return sortKeys(def[slot]?.[0]?.effects);
}

describe("source power damage (CR 608.2h)", () => {
    it("activated, tap cost (Spikeshot Goblin form)", () => {
        expect(
            effectsOf(
                "{R}, {T}: This creature deals damage equal to its power to any target.",
                "activatedAbilities"
            )
        ).toEqual(
            sortKeys([
                { op: "dealDamage", amount: SOURCE_POWER, to: { target: 0 } },
            ])
        );
    });

    it("activated, mana only (Spikeshot Elder form)", () => {
        expect(
            effectsOf(
                "{1}{R}{R}: This creature deals damage equal to its power to any target.",
                "activatedAbilities"
            )
        ).toEqual(
            sortKeys([
                { op: "dealDamage", amount: SOURCE_POWER, to: { target: 0 } },
            ])
        );
    });

    it("a cost that sacrifices ANOTHER permanent leaves the source in play", () => {
        const outcome = compileCard(
            creature(
                "{R}, Sacrifice a Goblin: This creature deals damage equal to its power to target creature."
            )
        );
        expect(outcome.state).not.toBe("unparsed");
        expect(JSON.stringify(outcome)).toContain("$source.power");
    });

    it("triggered, to each opponent (Gau form)", () => {
        const outcome = compileCard(
            creature(
                "At the beginning of each end step, if a card left your graveyard this turn, this creature deals damage equal to its power to each opponent."
            )
        );
        expect(outcome.state).not.toBe("unparsed");
        expect(JSON.stringify(outcome)).toContain("$source.power");
    });

    it("sacrificed-source reading is unchanged", () => {
        const outcome = compileCard(
            creature(
                "{R}, Sacrifice this creature: It deals damage equal to its power to target creature."
            )
        );
        expect(outcome.state).not.toBe("unparsed");
        expect(JSON.stringify(outcome)).toContain('"sacrificed"');
        expect(JSON.stringify(outcome)).not.toContain("$source.power");
    });

    it("refuses a spell's own name as the dealer: no permanent source", () => {
        const outcome = compileCard(
            oracleCard({
                name: "Characteristic Probe",
                manaCost: "{R}",
                typeLine: "Sorcery",
                oracleText:
                    "Characteristic Probe deals damage equal to its power to any target.",
            })
        );
        expect(outcome.state).toBe("unparsed");
    });
});

describe("source power damage after the source changed (CR 608.2h)", () => {
    it("refuses a read that follows a counter on the source", () => {
        const outcome = compileCard(
            creature(
                "Whenever you cast an instant or sorcery spell, put a +1/+1 counter on this creature. Then this creature deals damage equal to its power to target opponent."
            )
        );
        expect(outcome.state).toBe("unparsed");
    });
});
