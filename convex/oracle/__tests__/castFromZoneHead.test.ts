// The cast head's zone clause — "Whenever you cast a spell from exile"
// (issue #12741, ADR 0182 §3).
//
// CR 601.2a — the zone a spell is moved to the stack from is a fact of the
// cast, so the head reads it as the compiled `spell-cast` head's
// `castFromZone`, which the engine tests once against
// `SpellCastEvent.spellCastFromZone` as the spell is cast.
//
//  1. GOLDEN — one whole line per accepted form ("from exile", "from your
//     hand", "from their hand"), compiled and compared with `sortKeys`
//     equality. Appa's own line reads whole; the other printers stop on
//     their bodies, so their forms pair the head with a body the grammar
//     reads.
//  2. COMPOSITION — the zone narrows whichever cast head the rest reads.
//  3. REFUSALS — the neighbours this head must NOT read.
//
// The engine half (exile / hand / no zone through the expanded ability) is
// `cards/__tests__/triggerDescriptorVocabulary.test.ts`.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { triggerHeadRule } from "../grammar/shared/triggerHead";
import type { OracleCard } from "../types";
import { parseContext } from "./oracle.fixture";

const APPA_LINE =
    "Whenever you cast a spell from exile, create a 1/1 white Ally creature token.";

function card(oracleText: string): OracleCard {
    return {
        oracleId: "00000000-0000-4000-8000-000000012741",
        name: "Exile Caster",
        manaCost: "{2}{W}",
        typeLine: "Creature — Bison Ally",
        oracleText,
        power: "2",
        toughness: "2",
        layout: "normal",
    };
}

const LIFE_EFFECT = { op: "gainLife", player: "controller", amount: 1 };

/** The head a span compiles to, or `null` when the head rule refuses it. */
function head(span: string) {
    const parsed = triggerHeadRule.run(span, parseContext());
    return parsed.ok ? parsed.value : null;
}

/** The one trigger descriptor a single-line card compiles to. */
function compiledTrigger(oracleText: string) {
    const outcome = compileCard(card(oracleText));
    expect(outcome.state, oracleText).not.toBe("unparsed");
    const definition =
        outcome.state !== "unparsed" ? outcome.definition : undefined;
    expect(definition?.triggerDescriptors).toHaveLength(1);
    return definition!.triggerDescriptors![0]!;
}

describe("cast head, cast from a zone — golden (CR 603.2 + CR 601.2a)", () => {
    it("Appa's line: a spell you cast from exile creates an Ally", () => {
        const trigger = compiledTrigger(APPA_LINE);
        expect(sortKeys(trigger.head)).toEqual(
            sortKeys({
                kind: "spell-cast",
                scope: "you",
                castFromZone: "exile",
            })
        );
        expect(trigger.effects?.[0]).toMatchObject({ op: "createToken" });
    });

    it.each([
        [
            "Whenever you cast a spell from your hand",
            { kind: "spell-cast", scope: "you", castFromZone: "hand" },
        ],
        [
            "Whenever an opponent casts a spell from their hand",
            { kind: "spell-cast", scope: "opponent", castFromZone: "hand" },
        ],
        [
            "Whenever a player casts a spell from their hand",
            { kind: "spell-cast", scope: "any", castFromZone: "hand" },
        ],
        [
            "Whenever an opponent casts a spell from exile",
            { kind: "spell-cast", scope: "opponent", castFromZone: "exile" },
        ],
    ] as const)("'%s, you gain 1 life.' compiles whole", (span, expected) => {
        const text = `${span}, you gain 1 life.`;
        expect(sortKeys(compiledTrigger(text))).toEqual(
            sortKeys({
                id: "exile-caster-trigger",
                oracleText: text,
                head: expected,
                effects: [LIFE_EFFECT],
            })
        );
    });
});

describe("cast head, cast from a zone — composition (CR 601.2a)", () => {
    it("narrows a type-filtered and a colour-filtered cast head", () => {
        expect(
            head("Whenever you cast an instant or sorcery spell from your hand")
        ).toEqual({
            kind: "spell-cast",
            scope: "you",
            filter: { types: ["Instant", "Sorcery"] },
            castFromZone: "hand",
        });
        expect(head("Whenever you cast a black spell from your hand")).toEqual({
            kind: "spell-cast",
            scope: "you",
            filter: { colors: ["B"] },
            castFromZone: "hand",
        });
    });
});

describe("cast head, cast from a zone — refusals", () => {
    it.each([
        // CR 400.3 — a hand is its owner's: the possessive must name the caster.
        "Whenever you cast a spell from their hand",
        "Whenever an opponent casts a spell from your hand",
        // The cast's zone does not say whose graveyard it was.
        "Whenever you cast a spell from your graveyard",
        "Whenever a player casts a spell from a graveyard",
        // The spell cast IS the source: it names no other zone.
        "When you cast this spell from exile",
        // An ordinal over a zone has no per-zone tally.
        "Whenever you cast your second spell each turn from exile",
        // One zone clause only.
        "Whenever you cast a spell from exile from exile",
        // A negated zone is another member.
        "Whenever you cast a spell from anywhere other than your hand",
    ])("refuses '%s'", (span) => {
        expect(head(span)).toBeNull();
    });
});
