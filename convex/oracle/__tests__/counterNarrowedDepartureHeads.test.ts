// "Whenever a creature you control with a +1/+1 counter on it leaves the
// battlefield" — the trigger subject narrowed by a counter, read on the three
// departure verbs and lowered to the `has-counters` condition over the departed
// object (CR 603.10a), and "a … token for each +1/+1 counter on it" counting
// that object's last-known counters (CR 122.1 + CR 608.2h). Issue #14343.

import { describe, expect, it } from "vitest";
import { validateAbilityEffectScript } from "../../gre/effects/validate";
import { compileCard } from "../compile";
import { oracleCard } from "./oracle.fixture";

const OOZE_LINE =
    "Whenever a creature you control with a +1/+1 counter on it leaves the battlefield, create a Mutagen token for each +1/+1 counter on it.";

const artifact = (name: string, oracleText: string) =>
    oracleCard({
        name,
        manaCost: "{2}",
        typeLine: "Legendary Artifact",
        oracleText,
    });

function compiled(oracleText: string) {
    const outcome = compileCard(artifact("The Ooze", oracleText));
    if (outcome.state === "unparsed")
        throw new Error(JSON.stringify(outcome.gaps));
    return outcome;
}

const unparsed = (oracleText: string) =>
    compileCard(artifact("Test", oracleText)).state === "unparsed";

describe("counter-narrowed departure heads (issue #14343)", () => {
    it("The Ooze: the departed creature's +1/+1 counters size the Mutagens", () => {
        const outcome = compiled(OOZE_LINE);
        expect(outcome.state).toBe("ready");
        const [trigger] = outcome.definition.triggerDescriptors ?? [];
        expect(trigger?.head).toEqual({
            kind: "left",
            scope: "yours",
            filter: { types: ["Creature"] },
        });
        expect(trigger?.condition).toEqual({
            kind: "has-counters",
            object: "departed",
            counterType: "+1/+1",
        });
        expect(trigger?.effects).toHaveLength(1);
        expect(trigger?.effects?.[0]).toMatchObject({
            op: "createToken",
            controller: "controller",
            count: {
                counters: { of: { departed: true }, type: "+1/+1" },
            },
        });
    });

    it("reads the narrowing on the dies verb, any counter kind", () => {
        const outcome = compiled(
            "Whenever a creature you control with a counter on it dies, draw a card."
        );
        const [trigger] = outcome.definition.triggerDescriptors ?? [];
        expect(trigger?.condition).toEqual({
            kind: "has-counters",
            object: "departed",
        });
    });

    it("refuses the narrowing behind a head that is not a departure", () => {
        expect(
            unparsed(
                "Whenever a creature you control with a +1/+1 counter on it enters, draw a card."
            )
        ).toBe(true);
    });

    it.each([
        "Whenever a creature you control with a +1/+1 counter on it dies, if you control an artifact, draw a card.",
        "Whenever this creature or another creature you control with a +1/+1 counter on it dies, draw a card.",
    ])("refuses the narrowing beside a second gate or subject: %s", (line) => {
        expect(unparsed(line)).toBe(true);
    });

    it("the validator refuses a departed counter read with no departure in scope", () => {
        const effects = [
            {
                op: "gainLife" as const,
                player: "controller" as const,
                amount: {
                    counters: {
                        of: { departed: true as const },
                        type: "+1/+1",
                    },
                },
            },
        ];
        const errors = validateAbilityEffectScript(
            { id: "t", effects },
            "test-card",
            "PERMANENT_ENTERED"
        );
        expect(errors.join("\n")).toContain("{ departed: true }");
    });

    it("refuses the token count with no departed object in scope", () => {
        expect(
            unparsed(
                "Whenever a creature you control enters, create a Mutagen token for each +1/+1 counter on it."
            )
        ).toBe(true);
    });
});
