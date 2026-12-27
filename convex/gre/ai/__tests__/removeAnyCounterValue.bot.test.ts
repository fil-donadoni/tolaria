// CR 122.1 (issue #14340) — `removeAnyCounter` names no counter kind, so its
// static worth is read off WHOSE choice the permanent is: a counter off the
// ability's own source is a resource paid; off an announced target it is a
// counter gone from where the caster wants one gone.

import { describe, expect, it } from "vitest";
import type { EffectOp } from "../../../cards/types";
import { contextFreeGrounding } from "../grounding";
import { valueOp } from "../opValuers";

const points = (op: EffectOp) => valueOp(op, contextFreeGrounding()).points;

describe("removeAnyCounter valuation (CR 122.1)", () => {
    it("off the source it is a cost, off an announced target a gain", () => {
        expect(
            points({ op: "removeAnyCounter", target: { ref: "$source" } })
        ).toBeLessThan(0);
        expect(
            points({ op: "removeAnyCounter", target: { target: 0 } })
        ).toBeGreaterThan(0);
    });
});
