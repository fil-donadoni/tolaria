// "whenever [a player] gains life" on every player the head can name (CR 119.9,
// ADR 0182 §3): the life-gained head with the shared player relation — "you"
// (`your`), "an opponent" (`opponents`), "a player" (`each`).
//
//  1. HEADS — each accepted form behind a body that compiles, lowered to its
//     scope. No corpus card graduates through the new forms: Kavu Predator's
//     "put that many +1/+1 counters" and Punishing Fire's graveyard return are
//     body gaps of their own.
//  2. REFUSALS — the neighbours the rule must NOT read, each behind a body the
//     accepted head compiles, so the refusal is the head's own.
//
// The engine half (does the expanded ability fire on the right gains?) is
// `gre/__tests__/compiledLifeGainedHead.test.ts`.

import { describe, expect, it } from "vitest";
import type { TriggerDescriptor } from "../../cards/types";
import { compileCard } from "../compile";
import type { OracleCard } from "../types";

function probe(oracleText: string): OracleCard {
    return {
        oracleId: "00000000-0000-0000-0000-000000009780",
        name: "Test Card",
        manaCost: "{1}{G}",
        typeLine: "Creature — Bear",
        oracleText,
        power: "2",
        toughness: "2",
        layout: "normal",
    };
}

/** The one compiled trigger descriptor, whatever the smoke state. */
function descriptorOf(oracleText: string): TriggerDescriptor {
    const outcome = compileCard(probe(oracleText));
    expect(outcome.state, JSON.stringify(outcome)).not.toBe("unparsed");
    if (outcome.state === "unparsed") throw new Error("unparsed");
    const descriptors = outcome.definition.triggerDescriptors ?? [];
    expect(descriptors).toHaveLength(1);
    return descriptors[0];
}

/** The refusal reason, or null when the line compiled. */
function refusal(oracleText: string): string | null {
    const outcome = compileCard(probe(oracleText));
    return outcome.state === "unparsed"
        ? (outcome.gaps[0]?.reason ?? "unparsed")
        : null;
}

describe("life-gained heads — the player relation (CR 119.9, CR 102.2)", () => {
    it.each([
        ["Whenever you gain life, draw a card.", "your"],
        ["Whenever an opponent gains life, draw a card.", "opponents"],
        ["Whenever a player gains life, draw a card.", "each"],
    ] as const)("CR 119.9 — %s → scope %s", (text, scope) => {
        const descriptor = descriptorOf(text);
        expect(descriptor.head).toEqual({ kind: "life-gained", scope });
        expect(descriptor.effects).toEqual([
            { op: "draw", player: "controller", count: 1 },
        ]);
    });

    it("CR 119.9 — 'that much' behind an opponent's gain is the life that opponent gained", () => {
        const descriptor = descriptorOf(
            "Whenever an opponent gains life, you gain that much life."
        );
        expect(descriptor.head).toEqual({
            kind: "life-gained",
            scope: "opponents",
        });
        expect(descriptor.effects).toEqual([
            {
                op: "gainLife",
                player: "controller",
                amount: { ref: "$event.amount" },
            },
        ]);
    });
});

describe("refused neighbours stay unparsed (ADR 0105 § 2)", () => {
    it.each([
        // CR 102.2 — "another player" is no head this rule reads: two-player,
        // it is "an opponent", and the rule reads only the printed words.
        "Whenever another player gains life, draw a card.",
        // CR 603.2c — a batch head over several players is another head.
        "Whenever one or more opponents gain life, draw a card.",
        // Narrowings the head does not carry.
        "Whenever an opponent gains life for the first time each turn, draw a card.",
        "Whenever an opponent gains life during their turn, draw a card.",
        "Whenever a white instant or sorcery spell causes you to gain life, draw a card.",
    ])("refuses %s", (text) => {
        expect(refusal(text)).toBe("no slot consumed the line");
    });

    it("'that player' behind a gain head names no player — the body refuses, never guesses", () => {
        expect(
            refusal(
                "Whenever an opponent gains life, that player loses 2 life."
            )
        ).toBe('"that player" names no player at this site');
    });
});
