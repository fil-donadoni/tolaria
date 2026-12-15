// "if at least one other Wall creature is blocking that creature and no
// non-Wall creatures are blocking that creature" — the intervening "if" of a
// "blocks a creature" head that reads the other creatures blocking the same
// attacker (CR 603.4, CR 509.3b; ADR 0182 §3).
//
//  1. GRAMMAR — `conditionRule` reads the clause; its neighbours are refused.
//  2. GOLDEN — Wall of Caltrops, the one card printing it, compiled whole.
//  3. REFUSALS — "that creature" needs a head whose source blocks ONE creature.
//
// The engine half (firing, and the resolution re-check) is
// `cards/__tests__/attackerBlockedOnlyByCondition.test.ts`.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { conditionRule } from "../grammar/shared/condition";
import type { OracleCard } from "../types";
import { oracleCard, parseContext } from "./oracle.fixture";

const read = (span: string) => conditionRule.run(span, parseContext());

const CONDITION_SPAN =
    "if at least one other Wall creature is blocking that creature and no non-Wall creatures are blocking that creature";
const BODY = "this creature gains banding until end of turn.";
const TRIGGER_LINE = `Whenever this creature blocks a creature, ${CONDITION_SPAN}, ${BODY}`;

const WALL_OF_CALTROPS: OracleCard = oracleCard({
    oracleId: "20fa17d4-9c3e-470b-9993-a4a2799e33d1",
    name: "Wall of Caltrops",
    manaCost: "{1}{W}",
    typeLine: "Creature — Wall",
    oracleText: `Defender (This creature can't attack.)\n${TRIGGER_LINE} (If any creatures with banding you control are blocking a creature, you divide that creature's combat damage, not its controller, among any of the creatures it's being blocked by.)`,
    power: "2",
    toughness: "1",
});

describe("attacker-blocked-only-by condition (CR 603.4)", () => {
    it("reads the co-blocking clause", () => {
        const parsed = read(CONDITION_SPAN);
        expect(parsed.ok && parsed.value).toEqual({
            kind: "attacker-blocked-only-by",
            filter: { types: ["Creature"], subtypes: ["Wall"] },
            othersAtLeast: 1,
        });
    });

    it.each([
        // One half alone is a wider condition.
        "if at least one other Wall creature is blocking that creature",
        "if no non-Wall creatures are blocking that creature",
        // The two halves must name the same creatures.
        "if at least one other Wall creature is blocking that creature and no non-Goblin creatures are blocking that creature",
        "if at least one other Wall creature is blocking that creature and no Wall creatures are blocking that creature",
        // "other" is what leaves the source out of the count.
        "if at least one Wall creature is blocking that creature and no non-Wall creatures are blocking that creature",
        // A count nobody prints.
        "if at least two other Wall creatures are blocking that creature and no non-Wall creatures are blocking that creature",
        // Not a creature type.
        "if at least one other artifact creature is blocking that creature and no non-artifact creatures are blocking that creature",
        "if at least one other white creature is blocking that creature and no non-white creatures are blocking that creature",
        "if at least one other attacking creature is blocking that creature and no non-attacking creatures are blocking that creature",
        "if at least one other legendary Wall creature is blocking that creature and no non-legendary Wall creatures are blocking that creature",
    ])("refuses the neighbour %j", (span) => {
        expect(read(span).ok).toBe(false);
    });
});

describe("golden fixture (CR 603.4, CR 509.3b)", () => {
    it("Wall of Caltrops compiles whole", () => {
        const outcome = compileCard(WALL_OF_CALTROPS);
        expect(outcome.state).toBe("ready");
        const definition =
            outcome.state !== "unparsed" ? outcome.definition : undefined;
        expect(sortKeys(definition)).toEqual(
            sortKeys({
                name: "Wall of Caltrops",
                types: ["Creature"],
                subtypes: ["Wall"],
                manaCost: { X: 1, W: 1 },
                power: 2,
                toughness: 1,
                oracleText: WALL_OF_CALTROPS.oracleText,
                staticAbilities: ["defender"],
                triggerDescriptors: [
                    {
                        id: "wall-of-caltrops-trigger",
                        oracleText: TRIGGER_LINE,
                        head: { kind: "blocks", perPair: true },
                        condition: {
                            kind: "attacker-blocked-only-by",
                            filter: {
                                types: ["Creature"],
                                subtypes: ["Wall"],
                            },
                            othersAtLeast: 1,
                        },
                        effects: [
                            {
                                op: "grantAbility",
                                target: { ref: "$source" },
                                ability: "banding",
                                duration: { phase: "end-of-turn" },
                            },
                        ],
                    },
                ],
            })
        );
    });
});

describe("refusals — 'that creature' needs a head whose source blocks one creature", () => {
    it.each([
        // CR 509.3a — once per blocker, naming no attacker.
        `Whenever this creature blocks, ${CONDITION_SPAN}, ${BODY}`,
        // CR 509.3d — "that creature" is a blocker.
        `Whenever this creature becomes blocked by a creature, ${CONDITION_SPAN}, ${BODY}`,
        `Whenever this creature blocks or becomes blocked by a creature, ${CONDITION_SPAN}, ${BODY}`,
        // "other" would be other than the blocker, not than the source.
        `Whenever a creature you control blocks a creature, ${CONDITION_SPAN}, ${BODY}`,
        `At the beginning of your upkeep, ${CONDITION_SPAN}, ${BODY}`,
    ])("%s", (oracleText) => {
        const outcome = compileCard({ ...WALL_OF_CALTROPS, oracleText });
        expect(outcome.state).toBe("unparsed");
    });
});
