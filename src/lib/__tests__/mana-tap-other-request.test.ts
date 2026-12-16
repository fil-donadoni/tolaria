// The pod's words for the client-local tap-other mana pick (issue #11647,
// CR 602.1 / 605.3c).
import { describe, it, expect, vi } from "vitest";
import type { ManaTapOtherPick } from "~/hooks/useBattlefieldVisualState";
import { manaTapOtherRequestFor } from "../mana-tap-other-request";

const pick = (spec: object, picked: { power: number }[]) =>
    ({
        sourceId: "s",
        abilityId: "a",
        spec: { filter: { types: "Artifact" }, ...spec },
        candidates: [],
        picked,
    }) as unknown as ManaTapOtherPick;

describe("manaTapOtherRequestFor", () => {
    it("counts permanents as 'n of m' and cancels through the pick", () => {
        const cancel = vi.fn();
        const r = manaTapOtherRequestFor(
            pick({ count: 3 }, [{ power: 1 }]),
            "Urza",
            cancel
        );
        expect(r.progress).toBe("1 of 3");
        expect(r.detail).toBe("Urza: tap 2 more artifacts");
        r.cancel();
        expect(cancel).toHaveBeenCalledOnce();
    });

    it("has no count for a total-power cost", () => {
        const r = manaTapOtherRequestFor(
            pick({ totalPower: 4 }, []),
            "Vehicle",
            () => {}
        );
        expect(r.progress).toBeUndefined();
    });
});
