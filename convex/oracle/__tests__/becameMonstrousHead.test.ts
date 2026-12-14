// The "becomes monstrous" trigger head: "when this creature becomes
// monstrous" (CR 701.37a), over the engine's `PERMANENT_BECAME_MONSTROUS`
// event, alone and as the second half of "enters or becomes monstrous"
// (CR 603.2 — one Oracle line, one ability over either event).
//
// The engine half (does the expanded ability FIRE on the transition?) is
// `convex/cards/__tests__/triggerHeadWidening.test.ts`.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import type { OracleCard } from "../types";
import { oracleCard } from "./oracle.fixture";

const probe = (line: string): OracleCard =>
    oracleCard({
        name: "Probe Monster",
        manaCost: "{2}{G}",
        typeLine: "Creature — Beast",
        oracleText: `{5}{G}: Monstrosity 3.\n${line}`,
    });

/** The trigger heads the card compiles to, or the gaps that refused it. */
function heads(card: OracleCard): unknown {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed") return outcome.gaps;
    return (outcome.definition.triggerDescriptors ?? []).map((d) => d.head);
}

describe("'becomes monstrous' trigger head (CR 701.37a)", () => {
    it("reads the source becoming monstrous", () => {
        expect(
            heads(probe("When this creature becomes monstrous, draw a card."))
        ).toEqual([{ kind: "became-monstrous", scope: "self" }]);
    });

    it("reads 'enters or becomes monstrous' as ONE union head (CR 603.2)", () => {
        expect(
            heads(
                probe(
                    "When this creature enters or becomes monstrous, destroy target permanent."
                )
            )
        ).toEqual([
            {
                kind: "union",
                heads: [
                    { kind: "entered", scope: "self" },
                    { kind: "became-monstrous", scope: "self" },
                ],
            },
        ]);
    });

    it("refuses a monstrous permanent other than the source: no subject is read", () => {
        const outcome = compileCard(
            probe(
                "Whenever a creature you control becomes monstrous, draw a card."
            )
        );
        expect(outcome.state).toBe("unparsed");
    });
});
