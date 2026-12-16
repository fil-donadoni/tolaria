// "… unless it came under your control this turn" — the tail of Erg Raiders'
// modern Oracle line (issue #12781, ADR 0182 §3), plus the "if this creature
// didn't attack this turn" intervening-if it follows (CR 603.4).
//
// CR 608.2c — the exemption is part of the EFFECT, so the ability triggers and
// the check is made as it resolves; the body is read behind an `if` on the
// source's control continuity, as the source last existed (CR 608.2h).
//
// GOLDEN — the corpus line compiled and compared with `sortKeys` equality.
// The engine half is `cards/sets/arn/__tests__/black.test.ts` (Erg Raiders).

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import type { OracleCard } from "../types";

const LEAD =
    "At the beginning of your end step, if this creature didn't attack this turn, ";
const EFFECT = "it deals 2 damage to you";
const TAIL = " unless it came under your control this turn";

function card(oracleText: string): OracleCard {
    return {
        oracleId: "00000000-0000-4000-8000-000000012781",
        name: "Erg Raiders",
        manaCost: "{1}{B}",
        typeLine: "Creature — Human Warrior",
        power: "2",
        toughness: "3",
        oracleText,
        layout: "normal",
    };
}

function descriptors(text: string) {
    const outcome = compileCard(card(text));
    return outcome.state !== "unparsed"
        ? sortKeys(outcome.definition?.triggerDescriptors)
        : null;
}

describe("unless it came under your control this turn — golden (CR 608.2c)", () => {
    it("Erg Raiders: an intervening-if, then the damage behind the continuity test", () => {
        const text = `${LEAD}${EFFECT}${TAIL}.`;
        expect(descriptors(text)).toEqual(
            sortKeys([
                {
                    id: "erg-raiders-trigger",
                    oracleText: text,
                    head: {
                        kind: "phase",
                        phase: "END_STEP",
                        scope: "your",
                    },
                    condition: { kind: "self-did-not-attack-this-turn" },
                    effects: [
                        {
                            op: "if",
                            predicate: {
                                objectMatchesFilter: { ref: "$source" },
                                filter: { controlledSinceTurnStart: true },
                                lastKnown: true,
                            },
                            then: [
                                {
                                    op: "dealDamage",
                                    amount: 2,
                                    to: { player: "controller" },
                                },
                            ],
                        },
                    ],
                },
            ])
        );
    });

    it("without the tail the damage is unconditional", () => {
        const found = descriptors(`${LEAD}${EFFECT}.`) as
            | { effects: { op: string }[] }[]
            | null;
        expect(found?.[0]?.effects.map((e) => e.op)).toEqual(["dealDamage"]);
    });
});

describe("unless it came under your control this turn — refusals", () => {
    it.each([
        // Another object's control history is not the source's.
        `${LEAD}${EFFECT} unless Grizzly Bears came under your control this turn.`,
        // Another window: the turn, not since your last turn.
        `${LEAD}${EFFECT} unless it came under your control since your last turn.`,
        // Another controller.
        `${LEAD}${EFFECT} unless it came under an opponent's control this turn.`,
        // Entering is not changing controller: a different question.
        `${LEAD}${EFFECT} unless it entered this turn.`,
    ])("refuses '%s'", (text) => {
        expect(descriptors(text)).toBeNull();
    });
});

describe("if <this creature> didn't attack this turn — refusals (CR 603.4)", () => {
    it.each([
        // Another object's attack record is not the source's marker.
        "At the beginning of your end step, if Grizzly Bears didn't attack this turn, this creature deals 2 damage to you.",
        // A different question: blocking too.
        "At the beginning of your end step, if this creature didn't attack or block this turn, it deals 2 damage to you.",
    ])("refuses '%s'", (text) => {
        expect(descriptors(text)).toBeNull();
    });
});
