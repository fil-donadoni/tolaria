// ADR 0105 § 7.1 — the smoke gate reads a branching script through the
// branch planner. An `if` reading "if you control a <kind>" sizes its count by
// seeding the set in one world and leaving it empty in the other; when every
// world the planner builds runs and none raises a card-dependent skip, the
// script is proven and the gate withholds nothing. A script the branch
// planner cannot run keeps the single-scenario planner's skips.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { runGates } from "../gates";
import type { CompiledDefinition, OracleCard } from "../types";
import { oracleCard } from "./oracle.fixture";

const RUNTIME_LEFT =
    'Op "if" reads a runtime "left" amount — the canned generator does not size it';

function compiled(card: OracleCard): CompiledDefinition {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed")
        throw new Error(
            `fixture card does not parse: ${outcome.gaps.map((g) => g.reason).join("; ")}`
        );
    return outcome.definition;
}

function smokeReasons(definition: CompiledDefinition): string[] {
    return runGates({
        oracleId: "00000000-0000-0000-0000-000000000000",
        definition,
        plannedMechanics: [],
        ungrantableKeywords: [],
        fixtures: [],
    })
        .reasons.filter((r) => r.kind === "smoke-scenario")
        .map((r) => r.detail);
}

const PEPPERSMOKE = oracleCard({
    name: "Peppersmoke",
    manaCost: "{B}",
    typeLine: "Kindred Instant — Faerie",
    oracleText:
        "Target creature gets -1/-1 until end of turn. If you control a Faerie, draw a card.",
    power: undefined,
    toughness: undefined,
});
const ROOTGRAPPLE = oracleCard({
    name: "Rootgrapple",
    manaCost: "{4}{G}",
    typeLine: "Kindred Instant — Treefolk",
    oracleText:
        "Destroy target noncreature permanent. If you control a Treefolk, draw a card.",
    power: undefined,
    toughness: undefined,
});

describe("a battlefield-count if the branch planner runs (CR 608.2c)", () => {
    it("a pump, then 'if you control a Faerie': no smoke reason", () => {
        expect(smokeReasons(compiled(PEPPERSMOKE))).toEqual([]);
    });

    it("a destroy of a target the count does not read: no smoke reason", () => {
        expect(smokeReasons(compiled(ROOTGRAPPLE))).toEqual([]);
    });

    // The gated body raises only skips an Op's permanent test covers: no world
    // runs, and nothing in the `if` around it is left unproven.
    it("a gate on the target's power around op-covered bodies: no smoke reason", () => {
        expect(
            smokeReasons(
                compiled(
                    oracleCard({
                        name: "Test Power Gated Steal",
                        manaCost: "{3}{R}",
                        typeLine: "Sorcery",
                        oracleText:
                            "Choose target creature. If that creature's power is 2 or less or if you control another Lizard, gain control of that creature until end of turn, untap it, and it gains haste until end of turn.",
                        power: undefined,
                        toughness: undefined,
                    })
                )
            )
        ).toEqual([]);
    });

    it("a destroy of a target the count reads keeps the runtime-amount reason", () => {
        const definition: CompiledDefinition = {
            ...compiled(ROOTGRAPPLE),
            targetRequirement: { type: "Creature", count: 1 },
            effects: [
                { op: "destroy", target: { target: 0 } },
                {
                    op: "if",
                    predicate: {
                        left: {
                            count: {
                                zone: "battlefield",
                                controller: "opponent",
                                filter: { type: "Creature" },
                            },
                        },
                        op: "ge",
                        right: 1,
                    },
                    then: [{ op: "draw", player: "controller", count: 1 }],
                },
            ],
        };
        expect(smokeReasons(definition)).toContain(RUNTIME_LEFT);
    });
});
