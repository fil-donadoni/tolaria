// The wire half of the reserved-field-name guard (`reservedFieldNames.test.ts`
// holds the persisted half): Convex refuses a query value holding an object
// field name that starts with `$`, so `projectPublicState` escapes an Op body's
// `capture` record and the Brain's single entry, `projectedToGameState`, reads
// the authored binding names back. A bot test because it reads through the
// Brain's state adapter.
import { describe, expect, it } from "vitest";
import { convexToJson, jsonToConvex, type Value } from "convex/values";
import { projectPublicState } from "../../gameProjections";
import { projectedToGameState } from "../ai/stateAdapter";
import type { GameState } from "../state";
import { catalogueBodies, offenders } from "./reservedFieldNames.helper";

/** The state through the projection, Convex's value check (a query value)
 *  and the Brain's read-back. */
function sentToBrain(state: GameState): GameState {
    const view = projectPublicState(state, 1, "p1");
    return projectedToGameState(
        jsonToConvex(
            convexToJson(view as unknown as Value)
        ) as unknown as typeof view
    );
}

describe("reserved field names across the wire, read back for the Brain", () => {
    const bodies = catalogueBodies();

    it("gives back Dalkovan Encampment's nested `$warriors` capture verbatim", () => {
        const dalkovan = bodies.filter(
            ({ card }) => card === "Dalkovan Encampment"
        );
        expect(
            dalkovan.some(({ body }) =>
                JSON.stringify(body).includes('"$warriors":')
            )
        ).toBe(true);
        expect(offenders(dalkovan, sentToBrain)).toEqual([]);
    });

    it("gives back every Effect Script body in the catalogue verbatim", () => {
        expect(offenders(bodies, sentToBrain)).toEqual([]);
    });
});
