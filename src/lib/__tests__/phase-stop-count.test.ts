// Issue #11654: the active-stop count shown beside the pod's phase name.
import { describe, expect, it } from "vitest";
import { countActiveStops } from "../phase-stop-count";
import {
    DEFAULT_SKIP_PREFS,
    SKIPPABLE_PHASES,
    togglePhaseStop,
} from "../skip-phase-prefs";

describe("countActiveStops", () => {
    it("counts every side of every skippable step that is not auto-passed", () => {
        const all = Object.fromEntries(
            [...SKIPPABLE_PHASES].map((p) => [
                p,
                { self: false, opponent: false },
            ])
        );
        expect(countActiveStops(all)).toBe(SKIPPABLE_PHASES.length * 2);
    });

    it("rises by one when a stop is added to the defaults", () => {
        const base = countActiveStops(DEFAULT_SKIP_PREFS);
        const phase = [...SKIPPABLE_PHASES].find(
            (p) => DEFAULT_SKIP_PREFS[p]?.self
        )!;
        expect(
            countActiveStops(togglePhaseStop(DEFAULT_SKIP_PREFS, phase, "self"))
        ).toBe(base + 1);
    });
});
