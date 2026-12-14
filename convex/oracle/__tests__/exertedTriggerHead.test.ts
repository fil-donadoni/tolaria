// The "exerts" trigger head (issue #12683): "whenever you exert a creature"
// (CR 701.43a), over the engine's `PERMANENT_EXERTED` event.
//
//  1. GOLDENS — the head line under a probe creature, compiled whole and
//     compared with `sortKeys` equality. The corpus cards printing it
//     (Trueheart Twins, Vizier of the True, Resolute Survivors, Battlefield
//     Scavenger, Rohirrim Chargers) all also print "You may exert this
//     creature as it attacks.", a static line no rule reads yet, so none of
//     them compiles whole and no golden fixture can clear a form for them.
//  2. REFUSALS — the neighbours the head must NOT read: another player's
//     exert and the linked "When you do" paragraph (CR 701.43d / 607.2h).
//
// The engine half (does the rebuilt ability FIRE on an exert?) is
// `convex/gre/__tests__/compiledExertedTriggerHead.test.ts`.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import type { OracleCard } from "../types";
import { oracleCard } from "./oracle.fixture";

function compiled(card: OracleCard) {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed")
        throw new Error(
            `${card.name} unparsed: ${JSON.stringify(outcome.gaps)}`
        );
    return outcome.definition;
}

const refused = (card: OracleCard) => compileCard(card).state === "unparsed";

const probe = (line: string) =>
    oracleCard({
        name: "Probe Exerter",
        manaCost: "{2}{W}",
        typeLine: "Creature — Human Warrior",
        oracleText: line,
        power: "2",
        toughness: "2",
    });

describe("'exerts' trigger head — goldens (issue #12683)", () => {
    it("CR 701.43a — 'whenever you exert a creature': a creature you control exerted, either payment site", () => {
        const line =
            "Whenever you exert a creature, creatures you control get +1/+0 until end of turn.";
        const definition = compiled(probe(line));
        expect(sortKeys(definition.triggerDescriptors)).toEqual(
            sortKeys([
                {
                    id: "probe-exerter-trigger",
                    oracleText: line,
                    head: {
                        kind: "exerted",
                        scope: "yours",
                        filter: { types: ["Creature"] },
                    },
                    effects: [
                        {
                            op: "forEach",
                            select: {
                                set: "permanents",
                                zone: "battlefield",
                                controller: "controller",
                                filter: { type: "Creature" },
                            },
                            effects: [
                                {
                                    op: "pump",
                                    target: { ref: "$each" },
                                    power: 1,
                                    toughness: 0,
                                    duration: { phase: "end-of-turn" },
                                },
                            ],
                        },
                    ],
                },
            ])
        );
    });

    it("CR 701.43a — a targeted body announces its target as the trigger goes on the stack (CR 603.3d)", () => {
        const line =
            "Whenever you exert a creature, tap target creature an opponent controls.";
        const [descriptor] = compiled(probe(line)).triggerDescriptors ?? [];
        expect(descriptor?.head).toEqual({
            kind: "exerted",
            scope: "yours",
            filter: { types: ["Creature"] },
        });
        expect(descriptor?.targetRequirement).toMatchObject({
            type: "Creature",
            controller: "opponent",
        });
    });
});

describe("'exerts' trigger head — refusals (issue #12683)", () => {
    it("CR 701.43a — an opponent's exert is a head no rule reads", () => {
        expect(
            refused(
                probe(
                    "Whenever an opponent exerts a creature, you gain 1 life."
                )
            )
        ).toBe(true);
    });

    it("CR 701.43d / 607.2h — the linked 'When you do' paragraph is not this head line", () => {
        expect(
            refused(
                probe(
                    "You may exert this creature as it attacks. When you do, draw a card."
                )
            )
        ).toBe(true);
    });
});
