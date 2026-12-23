// CR 607.2a — a printed "exiled with it" reader (a characteristic-defining
// P/T) links the card's own exile instructions: each plain exile `moveZone`
// is stamped `linkToSource` so the reader finds what they exiled.

import { describe, expect, it } from "vitest";
import type { EffectOp } from "../../cards/types";
import { linkPileReader } from "../linkExile";

const exile = (): EffectOp =>
    ({ op: "moveZone", target: { target: 0 }, to: "exile" }) as EffectOp;

describe("linkPileReader (CR 607.2a)", () => {
    it("stamps each exile moveZone when the card text reads the pile", () => {
        const script = [exile(), exile()];
        linkPileReader(
            [script],
            "Its power is equal to the number of cards exiled with it."
        );
        expect(
            script.map((op) => (op as { linkToSource?: boolean }).linkToSource)
        ).toEqual([true, true]);
    });

    it("leaves the ops alone when no line reads the pile", () => {
        const script = [exile()];
        linkPileReader([script], "{T}: Exile target card from a graveyard.");
        expect(
            (script[0] as { linkToSource?: boolean }).linkToSource
        ).toBeUndefined();
    });
});
