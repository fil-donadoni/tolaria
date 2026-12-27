// The Bot and the OMEN inset spell (CR 721): the Omen half is an enumerated
// cast, and once it resolves nothing is left in exile for the Bot to value as
// a later cast (CR 721.3d shuffles it into the library, unlike CR 716.3d).
// Lives in `*.bot.test.ts` because it imports the enumerator.

import { describe, expect, it } from "vitest";
import { adventureCastAltCostId } from "../adventure";
import { applyMoveForSearch } from "../applyMove";
import { enumerateMoves, type Move } from "../moves";
import { getDefinition } from "../../cards";
import { OMEN_ID, omenPosition, withOmen } from "./fixtures/omenProbe.fixture";

describe("Bot — the Omen half (CR 721.3, 721.3d)", () => {
    it("enumerates the Omen cast, which resolves into the library", () => {
        withOmen(() => {
            const state = omenPosition();
            const omenId = adventureCastAltCostId(getDefinition(OMEN_ID));
            const omenCast = enumerateMoves(state, "p1").find(
                (m): m is Extract<Move, { kind: "cast-spell" }> =>
                    m.kind === "cast-spell" &&
                    m.cardInstanceId === "omen" &&
                    m.alternativeCostId === omenId
            );
            expect(omenCast).toBeDefined();

            // The search's move applier plays the stack out to resolution.
            const next = applyMoveForSearch(state, "p1", omenCast!);
            expect(next.stack).toHaveLength(0);
            expect(next.players[1].hand.map((c) => c.id)).toEqual(["giant"]);
            const p1 = next.players[0];
            // Nothing the held-card worth reads (`playableExileCards`) is left.
            expect(p1.exile).toHaveLength(0);
            expect(p1.library.map((c) => c.id)).toContain("omen");
        });
    });
});
