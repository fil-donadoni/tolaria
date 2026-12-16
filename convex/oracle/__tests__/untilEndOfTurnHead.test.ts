// "Until end of turn, whenever a creature you control attacks and isn't
// blocked" — a spell-created trigger with a stated duration (issue #12803,
// ADR 0182 §3).
//
// CR 603.7a / 603.7b — the spell's resolution creates a delayed triggered
// ability that lasts the turn: the compiled descriptor carries
// `untilEndOfTurn` and the graveyard zone the spell functions from, over the
// `attacks-unblocked` head of "a creature you control" (CR 509.1h).
//
//  1. GOLDEN — the whole line compiled and compared with `sortKeys` equality.
//     Gaze of Pain is the one printer of the form and stops on its body
//     ("you may choose to have it deal damage equal to its power …", an
//     effect clause no rule reads), so the head and duration are paired with
//     a body the grammar reads.
//  2. REFUSALS — the neighbours this form must NOT read.
//
// The engine half is `cards/__tests__/untilEndOfTurnTrigger.test.ts`.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import type { OracleCard } from "../types";

const LINE =
    "Until end of turn, whenever a creature you control attacks and isn't blocked, draw a card.";

function card(oracleText: string, typeLine = "Sorcery"): OracleCard {
    return {
        oracleId: "00000000-0000-4000-8000-000000012803",
        name: "Gaze of Pain",
        manaCost: "{X}{B}",
        typeLine,
        oracleText,
        layout: "normal",
    };
}

describe("Until end of turn, whenever … — golden (CR 603.7a, 603.7b)", () => {
    it.each(["Sorcery", "Instant"])(
        "a %s's line compiles to a graveyard-zone, turn-scoped attacks-unblocked trigger",
        (typeLine) => {
            const outcome = compileCard(card(LINE, typeLine));
            expect(outcome.state).toBe("ready");
            const definition =
                outcome.state !== "unparsed" ? outcome.definition : undefined;
            expect(sortKeys(definition?.triggerDescriptors)).toEqual(
                sortKeys([
                    {
                        id: "gaze-of-pain-trigger",
                        oracleText: LINE,
                        head: { kind: "attacks-unblocked", scope: "yours" },
                        zone: "graveyard",
                        untilEndOfTurn: true,
                        effects: [
                            { op: "draw", player: "controller", count: 1 },
                        ],
                    },
                ])
            );
        }
    );
});

describe("Until end of turn, whenever … — refusals", () => {
    it("a permanent's line is refused: only a spell's resolution creates the delayed trigger (CR 603.7a)", () => {
        expect(compileCard(card(LINE, "Enchantment")).state).toBe("unparsed");
    });

    it.each([
        // Another head: no fixture stands behind a turn-scoped version of it.
        "Until end of turn, whenever a creature you control dies, draw a card.",
        // The source's own attack names a permanent the spell is not.
        "Until end of turn, whenever this creature attacks and isn't blocked, draw a card.",
        // An opponent's creature is a different scope.
        "Until end of turn, whenever a creature an opponent controls attacks and isn't blocked, draw a card.",
    ])("%s", (line) => {
        expect(compileCard(card(line)).state).toBe("unparsed");
    });

    it("the head without the duration, on a spell, is not the delayed trigger", () => {
        const bare =
            "Whenever a creature you control attacks and isn't blocked, draw a card.";
        const outcome = compileCard(card(bare));
        const triggers =
            outcome.state !== "unparsed"
                ? (outcome.definition.triggerDescriptors ?? [])
                : [];
        expect(triggers.some((t) => t.untilEndOfTurn === true)).toBe(false);
    });
});
