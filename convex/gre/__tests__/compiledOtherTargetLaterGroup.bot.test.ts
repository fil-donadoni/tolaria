// The Bot's enumerator honours a compiled later group's "up to one other
// target" (CR 115.3): no cast move names one creature for both groups, and the
// optional second group may stay empty.

import { describe, expect, it } from "vitest";
import { withTemporaryDefinition } from "../../cards/registry";
import { enumerateMoves, type Move } from "../moves";
import {
    compiledLaterOtherGroupSpell,
    laterOtherGroupState,
} from "./compiledOtherTargetLaterGroup.fixture";

describe("Bot enumerates a compiled later 'other target' group (CR 115.3)", () => {
    it("never names the same creature for both groups", () => {
        const def = compiledLaterOtherGroupSpell();
        withTemporaryDefinition(def, () => {
            const casts = enumerateMoves(
                laterOtherGroupState(def, 2),
                "p1"
            ).filter(
                (m): m is Extract<Move, { kind: "cast-spell" }> =>
                    m.kind === "cast-spell" && m.cardInstanceId === "spell"
            );
            const picks = casts.map((m) => m.targets.map((t) => t.id));
            expect(picks.some((ids) => ids.length === 2)).toBe(true);
            expect(picks.some((ids) => ids.length === 1)).toBe(true);
            for (const ids of picks) expect(new Set(ids).size).toBe(ids.length);
        });
    });
});
