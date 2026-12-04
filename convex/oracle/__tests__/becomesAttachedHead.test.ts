// "Whenever this Equipment becomes attached to a creature, …" (CR 701.3a) — the
// self head on the attachment itself, lowered to `became-attached` with
// `hostType: "Creature"`; "that creature" in the body is the host the event
// names (`$event.hostPermanent`, CR 608.2h). The engine side — every attach
// path queuing `PERMANENT_ATTACHED` once, none for an attach to the same host
// (CR 701.3b) — is `gre/__tests__/permanentAttached.test.ts`.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { triggeredSlot } from "../grammar/slots/triggered";
import { oracleCard, parseContext } from "./oracle.fixture";

const ctx = parseContext();

const ENORMOUS_ENERGY_BLADE_TEXT =
    "Equipped creature gets +4/+0.\nWhenever this Equipment becomes attached to a creature, tap that creature.\nEquip {2} ({2}: Attach to target creature you control. Equip only as a sorcery.)";

describe("becomes-attached self head (CR 701.3a)", () => {
    it("golden — Enormous Energy Blade compiles whole: the head and 'tap that creature' on the host", () => {
        const outcome = compileCard(
            oracleCard({
                name: "Enormous Energy Blade",
                manaCost: "{2}{B}",
                typeLine: "Artifact — Equipment",
                oracleText: ENORMOUS_ENERGY_BLADE_TEXT,
                power: undefined,
                toughness: undefined,
            })
        );
        if (outcome.state === "unparsed")
            throw new Error(JSON.stringify(outcome.gaps));
        expect(outcome.state).toBe("ready");
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Enormous Energy Blade",
                types: ["Artifact"],
                subtypes: ["Equipment"],
                manaCost: { X: 2, B: 1 },
                oracleText: ENORMOUS_ENERGY_BLADE_TEXT,
                activatedAbilities: [
                    {
                        id: "enormous-energy-blade-equip",
                        oracleText: "Equip {2}",
                        cost: { mana: { generic: 2 } },
                        sorcerySpeedOnly: true,
                        targetRequirement: {
                            type: "Creature",
                            count: 1,
                            controller: "you",
                        },
                        useStack: true,
                        effects: [{ op: "attach", target: { target: 0 } }],
                    },
                ],
                triggerDescriptors: [
                    {
                        id: "enormous-energy-blade-trigger",
                        oracleText:
                            "Whenever this Equipment becomes attached to a creature, tap that creature.",
                        head: { kind: "became-attached", hostType: "Creature" },
                        effects: [
                            {
                                op: "tapUntap",
                                action: "tap",
                                target: { ref: "$event.hostPermanent" },
                            },
                        ],
                    },
                ],
                compiledStaticEffects: [
                    {
                        kind: "pt-buff",
                        appliesTo: "host",
                        power: 4,
                        toughness: 0,
                    },
                ],
            })
        );
    });

    it.each([
        [
            "a host that is not a creature",
            "Whenever this Equipment becomes attached to a land, tap that land.",
        ],
        [
            "another Aura becoming attached to the source (a different head)",
            "Whenever an Aura becomes attached to this creature, tap that creature.",
        ],
        [
            "the as-it-becomes-attached opener (CR 603.1: not When/Whenever/At, so not a trigger)",
            "As this Equipment becomes attached to a creature, tap that creature.",
        ],
        [
            "a one-shot opener",
            "When this Equipment becomes attached to a creature, tap that creature.",
        ],
        [
            "the unattached direction",
            "Whenever this Equipment becomes unattached from a creature, tap that creature.",
        ],
    ])("REFUSES %s", (_label, line) => {
        expect(triggeredSlot.run(line, ctx).ok).toBe(false);
    });

    it("REFUSES 'it' — the head names two objects, so the pronoun is a guess (CR 608.2h)", () => {
        const outcome = compileCard(
            oracleCard({
                name: "Enormous Energy Blade",
                manaCost: "{2}{B}",
                typeLine: "Artifact — Equipment",
                oracleText:
                    "Whenever this Equipment becomes attached to a creature, tap it.",
                power: undefined,
                toughness: undefined,
            })
        );
        expect(outcome.state).toBe("unparsed");
    });
});
