// The Bot's tap plan for a surcharged cast from a NON-hand zone (CR 601.3c)
// covers the total `announceCast` charges: a shorter plan parks the cast, a
// longer one hides a cast the Bot could make.
import { describe, expect, it } from "vitest";
import { withTemporaryDefinition } from "../../cards/registry";
import { enumerateCastMoves } from "../moves";
import {
    MECHANISMS,
    nonHandBoard,
    riderIn,
    variantOf,
} from "./flashSurchargeNonHand.helper";

describe.each(MECHANISMS)("Bot cast via $name (CR 601.3c)", (m) => {
    it("plans exactly the owed total", () => {
        withTemporaryDefinition(variantOf(m), () => {
            const total = m.base + m.surcharge;
            const state = nonHandBoard(m, total);
            const casts = enumerateCastMoves(
                state,
                state.players[0],
                riderIn(state, m),
                { castFromZone: m.zone }
            ).filter((move) => move.kind === "cast-spell");
            expect(casts.map((move) => move.tapPlan.length)).toEqual([total]);
        });
    });
});
