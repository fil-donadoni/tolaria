// The batched unblocked head — "Whenever one or more creatures an opponent
// controls attack you and aren't blocked" (issue #12777, ADR 0182 §3).
//
// CR 509.1h + CR 508.3f — the head is the `attacks-unblocked` one, over an
// opponent's creatures attacking the controller (never a planeswalker of
// theirs, CR 508.3a), fired once for the block declaration however many stay
// unblocked (CR 603.2c).
//
//  1. GOLDEN — the whole line compiled and compared with `sortKeys` equality.
//     Coveted Jewel is the one printer of the form and stops on its body
//     ("… and gains control of this artifact", an effect clause no rule
//     reads), so the head is paired with the half of that body the grammar
//     reads.
//  2. REFUSALS — the neighbours this head must NOT read.
//
// The engine half is `gre/__tests__/compiledUnblockedBatchHead.test.ts`.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { triggerHeadRule } from "../grammar/shared/triggerHead";
import type { OracleCard } from "../types";
import { parseContext } from "./oracle.fixture";

const HEAD =
    "Whenever one or more creatures an opponent controls attack you and aren't blocked";

function card(oracleText: string): OracleCard {
    return {
        oracleId: "00000000-0000-4000-8000-000000012777",
        name: "Coveted Jewel",
        manaCost: "{6}",
        typeLine: "Artifact",
        oracleText,
        layout: "normal",
    };
}

/** The head a span compiles to, or `null` when the head rule refuses it. */
function head(span: string) {
    const parsed = triggerHeadRule.run(span, parseContext());
    return parsed.ok ? parsed.value : null;
}

describe("one or more … attack you and aren't blocked — golden (CR 509.1h)", () => {
    it("Coveted Jewel's head: one firing, 'that player' the attacking opponent (CR 102.2)", () => {
        const text = `${HEAD}, that player draws three cards.`;
        const outcome = compileCard(card(text));
        expect(outcome.state).not.toBe("unparsed");
        const definition =
            outcome.state !== "unparsed" ? outcome.definition : undefined;
        expect(sortKeys(definition?.triggerDescriptors)).toEqual(
            sortKeys([
                {
                    id: "coveted-jewel-trigger",
                    oracleText: text,
                    head: {
                        kind: "attacks-unblocked",
                        scope: "opponents",
                        attacking: "player",
                        oncePerEventBatch: true,
                    },
                    effects: [{ op: "draw", player: "opponent", count: 3 }],
                },
            ])
        );
    });
});

describe("one or more … attack you and aren't blocked — refusals", () => {
    it.each([
        // CR 508.3a — "attack" without "you" also reads a planeswalker's attacker.
        "Whenever one or more creatures an opponent controls attack and aren't blocked",
        "Whenever one or more creatures an opponent controls attack you or a planeswalker you control and aren't blocked",
        // Your own creatures attack an opponent, never you (CR 506.2).
        "Whenever one or more creatures you control attack you and aren't blocked",
        // The singular names one creature: a per-attacker head of its own.
        "Whenever a creature an opponent controls attacks you and isn't blocked",
        // A narrowed subject is another member.
        "Whenever one or more Goblins an opponent controls attack you and aren't blocked",
    ])("refuses '%s'", (span) => {
        expect(head(span)).toBeNull();
    });

    it.each([
        // CR 603.2c + CR 608.2h — a batch names no one creature.
        "destroy that creature",
        "it gets +1/+0 until end of turn",
        // CR 508.5 — the defending player is the controller, not the opponent
        // the source's own attack names.
        "defending player loses 1 life",
    ])("leaves the body '%s' unread behind it", (body) => {
        expect(compileCard(card(`${HEAD}, ${body}.`)).state).toBe("unparsed");
    });
});
