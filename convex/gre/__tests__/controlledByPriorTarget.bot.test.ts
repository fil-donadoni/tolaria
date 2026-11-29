// CR 601.2c (issue #11230) — the Bot's group tuple enumerator
// (`enumerateTargetGroupTuples`, `gre/moves.ts`) honours the cross-slot
// controller directive: "target player or planeswalker and target creature
// that player or that planeswalker's controller controls" never yields a
// tuple whose creature another player controls — the tuple the target walk
// (`controlledByPriorTargetPlayer`) would refuse half-way through.

import { describe, it, expect } from "vitest";
import { enumerateMoves, type Move } from "../moves";
import { withTemporaryDefinition } from "../../cards/registry";
import {
    CROSS_SLOT_BLAZE,
    crossSlotBlazeBoard,
} from "../../__tests__/controlledByPriorTarget.fixture";

type CastMove = Extract<Move, { kind: "cast-spell" }>;

function blazeTuples(): string[] {
    return withTemporaryDefinition(CROSS_SLOT_BLAZE, () =>
        enumerateMoves(crossSlotBlazeBoard(), "p1")
            .filter(
                (m): m is CastMove =>
                    m.kind === "cast-spell" && m.cardInstanceId === "blaze"
            )
            .map((m) => (m.targets ?? []).map((t) => t.id).join(" → "))
            .sort()
    );
}

describe("Bot enumerator — controlledByPriorTarget (CR 601.2c, issue #11230)", () => {
    it("pairs each player or planeswalker only with a creature its player controls", () => {
        expect(blazeTuples()).toEqual(
            [
                "p1 → my-bear",
                "p2 → their-bear",
                // Sorin's controller is p2.
                "sorin → their-bear",
            ].sort()
        );
    });
});
