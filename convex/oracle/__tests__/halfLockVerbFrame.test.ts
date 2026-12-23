// The unlock / lock-or-unlock Verb Frames (CR 709.5f/5g, issue #3366):
// "Unlock a locked door of <announced Room>" lowers to one `unlockHalf` Op,
// and "Lock or unlock a door of <announced Room>" to an `optionChoice` between
// a `lockHalf` and an `unlockHalf` on the same slot.
import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { oracleCard } from "./oracle.fixture";

function compiled(oracleText: string, typeLine = "Instant") {
    const outcome = compileCard(
        oracleCard({
            name: "Probe",
            manaCost: "{1}{U}",
            oracleText,
            typeLine,
            power: undefined,
            toughness: undefined,
        })
    );
    if (outcome.state === "unparsed")
        throw new Error(`unparsed: ${JSON.stringify(outcome.gaps)}`);
    return outcome.definition;
}

describe("unlock Verb Frame (CR 709.5f)", () => {
    it('"unlock a locked door of up to one target Room you control" reads one slot', () => {
        const def = compiled(
            "Unlock a locked door of up to one target Room you control."
        );
        expect(def.effects).toEqual([
            { op: "unlockHalf", target: { target: 0 } },
        ]);
        expect(def.targetRequirement).toMatchObject({
            count: { min: 0, max: 1 },
            controller: "you",
        });
    });

    it("an unannounced door stays refused", () => {
        expect(() => compiled("Unlock a locked door of a Room.")).toThrow(
            /unparsed/
        );
    });
});

describe("lock-or-unlock Verb Frame (CR 709.5f/5g)", () => {
    it("an activated ability offers the lock and the unlock of the same door", () => {
        const def = compiled(
            "{3}, {T}, Sacrifice this artifact: Lock or unlock a door of target Room you control. Activate only as a sorcery.",
            "Artifact"
        );
        const ability = def.activatedAbilities![0];
        expect(ability.effects).toEqual([
            {
                op: "optionChoice",
                prompt: "Lock or unlock a door.",
                modes: [
                    {
                        id: "lock",
                        label: "Lock a door",
                        effects: [{ op: "lockHalf", target: { target: 0 } }],
                    },
                    {
                        id: "unlock",
                        label: "Unlock a door",
                        effects: [{ op: "unlockHalf", target: { target: 0 } }],
                    },
                ],
            },
        ]);
    });
});
