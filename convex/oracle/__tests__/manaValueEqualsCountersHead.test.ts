// The cast head's mana-value clause — "Whenever a player casts a spell with
// mana value equal to the number of charge counters on this artifact"
// (issue #12798, ADR 0182 §3).
//
// CR 202.3e + 603.2 — the spell's mana value on the stack against the source's
// own counters is a fact of the cast, so the head reads it as the compiled
// `spell-cast` head's `manaValueEqualsSourceCounters` (the counter kind), which
// the engine tests once against `SpellCastEvent.spellManaValue` as the spell is
// cast.
//
//  1. GOLDEN — Chalice of the Void's own line, whole, compared with `sortKeys`
//     equality, and one fixture per accepted caster scope.
//  2. COMPOSITION — the clause narrows whichever cast head the rest reads.
//  3. REFUSALS — the neighbours this head must NOT read.
//
// The engine half is `cards/__tests__/triggerDescriptorVocabulary.test.ts`.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { triggerHeadRule } from "../grammar/shared/triggerHead";
import type { OracleCard } from "../types";
import { parseContext } from "./oracle.fixture";

const CHALICE_LINE =
    "Whenever a player casts a spell with mana value equal to the number of charge counters on this artifact, counter that spell.";

function card(oracleText: string): OracleCard {
    return {
        oracleId: "00000000-0000-4000-8000-000000012798",
        name: "Counter Watcher",
        manaCost: "{2}",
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

describe("cast head, mana value equal to source counters — golden (CR 603.2 + CR 202.3e)", () => {
    it("Chalice of the Void's line reads whole", () => {
        const outcome = compileCard(card(CHALICE_LINE));
        expect(outcome.state).not.toBe("unparsed");
        const trigger =
            outcome.state !== "unparsed"
                ? outcome.definition.triggerDescriptors?.[0]
                : undefined;
        expect(sortKeys(trigger?.head)).toEqual(
            sortKeys({
                kind: "spell-cast",
                scope: "any",
                manaValueEqualsSourceCounters: "charge",
            })
        );
        expect(trigger?.effects?.[0]).toMatchObject({ op: "counter" });
    });

    it.each([
        [
            "Whenever you cast a spell with mana value equal to the number of charge counters on this artifact",
            {
                kind: "spell-cast",
                scope: "you",
                manaValueEqualsSourceCounters: "charge",
            },
        ],
        [
            "Whenever an opponent casts a spell with mana value equal to the number of time counters on this creature",
            {
                kind: "spell-cast",
                scope: "opponent",
                manaValueEqualsSourceCounters: "time",
            },
        ],
    ] as const)("'%s' reads whole", (span, expected) => {
        expect(head(span)).toEqual(expected);
    });
});

describe("cast head, mana value equal to source counters — composition (CR 202.3e)", () => {
    it("narrows a type-filtered cast head", () => {
        expect(
            head(
                "Whenever a player casts a creature spell with mana value equal to the number of charge counters on this artifact"
            )
        ).toEqual({
            kind: "spell-cast",
            scope: "any",
            filter: { types: ["Creature"] },
            manaValueEqualsSourceCounters: "charge",
        });
    });
});

describe("cast head, mana value equal to source counters — refusals", () => {
    it.each([
        // The spell cast IS the source: it has no counters to compare.
        "When you cast this spell with mana value equal to the number of charge counters on this artifact",
        // The counted permanent must be the source, not another one.
        "Whenever a player casts a spell with mana value equal to the number of charge counters on target artifact",
        "Whenever a player casts a spell with mana value equal to the number of charge counters on an artifact you control",
        // A different comparison is another member.
        "Whenever a player casts a spell with mana value greater than the number of charge counters on this artifact",
        // One mana-value clause only.
        "Whenever a player casts a spell with mana value equal to the number of charge counters on this artifact with mana value equal to the number of charge counters on this artifact",
        // An ordinal over a count has no per-count tally.
        "Whenever you cast your second spell each turn with mana value equal to the number of charge counters on this artifact",
    ])("refuses '%s'", (span) => {
        expect(head(span)).toBeNull();
    });
});
