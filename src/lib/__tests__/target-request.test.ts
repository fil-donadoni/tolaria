// The pod band's words for a target request (issue #11647, CR 601.2c).
import { describe, it, expect } from "vitest";
import type { PendingTarget } from "~/types/game";
import { describeTargetRequest } from "../target-request";

function target(over: Partial<PendingTarget>): PendingTarget {
    return {
        playerId: "me",
        kind: "spell",
        cardInstanceId: "c1",
        targetType: "Creature",
        count: 1,
        selected: [],
        ...over,
    } as unknown as PendingTarget;
}

describe("describeTargetRequest", () => {
    it("counts a fixed number of targets as 'n of m'", () => {
        const r = describeTargetRequest(
            target({ count: 2, selected: [{}] as never })
        );
        expect(r.progress).toBe("1 of 2");
        expect(r.done).toEqual({ shown: false, enabled: false });
    });

    it("offers Done on a ranged count, disabled below the minimum", () => {
        const base = { count: { min: 1, max: 3 } };
        expect(describeTargetRequest(target(base)).done).toEqual({
            shown: true,
            enabled: false,
        });
        const picked = describeTargetRequest(
            target({ ...base, selected: [{}] as never })
        );
        expect(picked.progress).toBe("1 of 3");
        expect(picked.done).toEqual({ shown: true, enabled: true });
    });

    it("says 'n of min+' for an open-ended count", () => {
        expect(
            describeTargetRequest(target({ count: { min: 2 } })).progress
        ).toBe("0 of 2+");
    });

    it("cancels as 'Keep targets' when retargeting", () => {
        expect(describeTargetRequest(target({})).cancelLabel).toBe("Cancel");
        expect(
            describeTargetRequest(target({ kind: "retarget" })).cancelLabel
        ).toBe("Keep targets");
    });
});
