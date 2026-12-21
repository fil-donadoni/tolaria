// "the battlefield under its owner's control" (CR 110.2a): the zone
// reference that names whose control a returned card enters under.
//
//  1. GOLDENS — two real corpus rows, one per accepted form:
//     - Abduction: "When enchanted creature dies, return that card to the
//       battlefield under its owner's control" — the card the head put into a
//       graveyard, returned by `moveZone` with no `controller` (the owner).
//     - Gossip's Talent (the `GOLDEN_FIXTURES` row): "you may exile it, then
//       return it to the battlefield under its owner's control" — the flicker
//       of the permanent the head named (CR 400.7: the return reads the
//       exile's binding).
//  2. REFUSALS — neighbours the rule must not read.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { GOLDEN_FIXTURES } from "../grammar/fixtures";
import { sortKeys } from "../gates";
import type { CompiledDefinition } from "../types";
import { oracleCard } from "./oracle.fixture";

const ABDUCTION_TEXT =
    "Enchant creature\nWhen this Aura enters, untap enchanted creature.\nYou control enchanted creature.\nWhen enchanted creature dies, return that card to the battlefield under its owner's control.";

const ABDUCTION: CompiledDefinition = {
    name: "Abduction",
    types: ["Enchantment"],
    subtypes: ["Aura"],
    manaCost: { X: 2, U: 2 },
    oracleText: ABDUCTION_TEXT,
    triggerDescriptors: [
        {
            id: "abduction-trigger",
            oracleText: "When this Aura enters, untap enchanted creature.",
            head: { kind: "entered", scope: "self" },
            effects: [
                { op: "tapUntap", action: "untap", target: { ref: "$host" } },
            ],
        },
        {
            id: "abduction-trigger-2",
            oracleText:
                "When enchanted creature dies, return that card to the battlefield under its owner's control.",
            head: { kind: "died", scope: "host" },
            effects: [
                {
                    op: "moveZone",
                    target: { ref: "$event.card" },
                    to: "battlefield",
                },
            ],
        },
    ],
    compiledStaticEffects: [{ kind: "control-change", appliesTo: "host" }],
    targetRequirement: { type: "Creature", count: 1 },
};

const GOSSIPS_TALENT = GOLDEN_FIXTURES.find(
    (fixture) => fixture.card.name === "Gossip's Talent"
)!;

const probe = (typeLine: string, oracleText: string) =>
    compileCard(
        oracleCard({
            name: "Owner Control Probe",
            manaCost: "{1}{U}",
            typeLine,
            oracleText,
            ...(typeLine.startsWith("Creature")
                ? { power: "1", toughness: "1" }
                : { power: undefined, toughness: undefined }),
        })
    );

describe("the battlefield under its owner's control (CR 110.2a)", () => {
    it("Abduction: the dying host's card returns under its owner's control", () => {
        const outcome = compileCard(
            oracleCard({
                oracleId: "d0e1904e-1a37-41f6-8582-b9ea794bb886",
                name: "Abduction",
                manaCost: "{2}{U}{U}",
                typeLine: "Enchantment — Aura",
                oracleText: ABDUCTION_TEXT,
                power: undefined,
                toughness: undefined,
            })
        );
        expect(outcome.state).toBe("ready");
        if (outcome.state === "unparsed") return;
        expect(sortKeys(outcome.definition)).toEqual(sortKeys(ABDUCTION));
    });

    it("Gossip's Talent: the flicker of the creature that dealt the damage (CR 400.7)", () => {
        const outcome = compileCard(GOSSIPS_TALENT.card);
        expect(outcome.state).toBe("ready");
        if (outcome.state === "unparsed") return;
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys(GOSSIPS_TALENT.expected)
        );
    });

    it.each([
        // CR 110.2a — "under your control" is a different player; behind a
        // dies head no Op says it for "that card".
        [
            "Enchantment — Aura",
            "Enchant creature\nWhen enchanted creature dies, return that card to the battlefield under your control.",
        ],
        // CR 110.2a — the unstated default is the ability's controller, who
        // need not own the card the host became.
        [
            "Enchantment — Aura",
            "Enchant creature\nWhen enchanted creature dies, return that card to the battlefield.",
        ],
        // CR 400.7 — "it" behind a dies head is a card in a graveyard, not a
        // permanent the exile Op can flicker.
        [
            "Creature — Bird",
            "When this creature dies, exile it, then return it to the battlefield under its owner's control.",
        ],
        // CR 110.2a — the flicker returns under its owner's control only.
        [
            "Enchantment",
            "Whenever a creature you control deals combat damage to a player, you may exile it, then return it to the battlefield under your control.",
        ],
        // CR 701.13a — a bare exile of the head's permanent is not a flicker.
        [
            "Enchantment",
            "Whenever a creature you control deals combat damage to a player, you may exile it.",
        ],
    ])("refuses %s: %s", (typeLine, text) => {
        expect(probe(typeLine, text).state).toBe("unparsed");
    });
});
