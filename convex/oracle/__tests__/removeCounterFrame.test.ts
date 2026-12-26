// The remove-counter Verb Frame (CR 122.1, CR 118.12): "remove a <kind>
// counter from this creature" is the `counters` Op's remove action on the
// source, and an "If you do" behind it (optional or not) is gated on the count
// the Op actually removed.
//
//  1. GOLDEN — a bare removal (Karstoderm) compiled whole; the gated forms
//     (Guiding Hydra, Noosegraf Mob) are `GOLDEN_FIXTURES` rows, asserted here
//     to reach `ready` and to gate on the removed count.
//  2. REFUSALS — neighbours the frame does not read stay `unparsed`.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { oracleCard } from "./oracle.fixture";

const KARSTODERM_TEXT =
    "This creature enters with five +1/+1 counters on it.\nWhenever an artifact enters, remove a +1/+1 counter from this creature.";

const HYDRA_TEXT =
    "This creature enters with X +1/+1 counters on it.\nAt the beginning of combat on your turn, you may remove a +1/+1 counter from this creature. If you do, put a +1/+1 counter on each other creature you control.";

const MOB_TEXT =
    "This creature enters with five +1/+1 counters on it.\nWhenever a player casts a spell, remove a +1/+1 counter from this creature. If you do, create a 2/2 black Zombie creature token.";

function triggerEffects(outcome: ReturnType<typeof compileCard>) {
    if (outcome.state === "unparsed") throw new Error("unparsed");
    return (
        outcome.definition as unknown as {
            triggerDescriptors: { effects: unknown[] }[];
        }
    ).triggerDescriptors[0]!.effects;
}

describe("remove-counter frame — golden (CR 122.1)", () => {
    it("Karstoderm: a bare removal from the source", () => {
        const outcome = compileCard(
            oracleCard({
                name: "Karstoderm",
                manaCost: "{2}{G}{G}",
                typeLine: "Creature — Beast",
                oracleText: KARSTODERM_TEXT,
                power: "0",
                toughness: "0",
            })
        );
        expect(outcome.state).toBe("ready");
        if (outcome.state === "unparsed") return;
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Karstoderm",
                types: ["Creature"],
                subtypes: ["Beast"],
                manaCost: { X: 2, G: 2 },
                power: 0,
                toughness: 0,
                oracleText: KARSTODERM_TEXT,
                entersWith: { counters: [{ type: "+1/+1", count: 5 }] },
                triggerDescriptors: [
                    {
                        id: "karstoderm-trigger",
                        oracleText:
                            "Whenever an artifact enters, remove a +1/+1 counter from this creature.",
                        head: {
                            kind: "entered",
                            scope: "any",
                            filter: { types: ["Artifact"] },
                        },
                        effects: [
                            {
                                op: "counters",
                                action: "remove",
                                counter: "+1/+1",
                                target: { ref: "$source" },
                                count: 1,
                            },
                        ],
                    },
                ],
            })
        );
    });
});

describe("remove-counter frame — 'If you do' reads the count removed (CR 118.12)", () => {
    it("Guiding Hydra: an optional removal gates the put on the removed count", () => {
        const outcome = compileCard(
            oracleCard({
                name: "Guiding Hydra",
                manaCost: "{X}{W}",
                typeLine: "Creature — Hydra Horror",
                oracleText: HYDRA_TEXT,
                power: "1",
                toughness: "0",
            })
        );
        expect(outcome.state).toBe("ready");
        const text = JSON.stringify(triggerEffects(outcome));
        expect(text).toContain('"action":"remove"');
        expect(text).toMatch(/"bindCount":"\$removed\d+"/);
        expect(text).toContain('"op":"ge","right":1');
    });

    it("Noosegraf Mob: a non-optional removal gates the token on the removed count", () => {
        const outcome = compileCard(
            oracleCard({
                name: "Noosegraf Mob",
                manaCost: "{4}{B}{B}",
                typeLine: "Creature — Zombie",
                oracleText: MOB_TEXT,
                power: "0",
                toughness: "0",
            })
        );
        expect(outcome.state).toBe("ready");
        const ops = triggerEffects(outcome) as { op: string }[];
        expect(ops.map((o) => o.op)).toEqual(["counters", "if"]);
    });
});

describe("remove-counter frame — refusals", () => {
    function creatureLine(oracleText: string) {
        return compileCard(
            oracleCard({ oracleText, typeLine: "Creature — Hydra" })
        );
    }

    it("refuses a count — only one counter is read", () => {
        expect(
            creatureLine(
                "Whenever an artifact enters, remove two +1/+1 counters from this creature."
            ).state
        ).toBe("unparsed");
    });

    it("refuses an announced target — only the source is read", () => {
        expect(
            creatureLine(
                "Whenever an artifact enters, remove a +1/+1 counter from target creature."
            ).state
        ).toBe("unparsed");
    });

    it('refuses "If you don\'t" behind an optional removal (Magmasaur)', () => {
        expect(
            creatureLine(
                "At the beginning of your upkeep, you may remove a +1/+1 counter from this creature. If you don't, sacrifice this creature and it deals damage equal to the number of +1/+1 counters on it to each creature without flying and each player."
            ).state
        ).toBe("unparsed");
    });
});
