// Where a pass leads (issue #11645): the sub-line of the pod's Pass button.
import { describe, expect, it } from "vitest";
import type { Phase } from "@convex/gre/types";
import { passDestination } from "../pass-destination";

const at = (
    phase: Phase,
    over: Partial<Parameters<typeof passDestination>[0]> = {}
) =>
    passDestination({
        phase,
        isActivePlayer: true,
        hasAttackers: false,
        extraCombatOwed: false,
        ...over,
    });

describe("passDestination", () => {
    it("names the next step, and whose it is on the opponent's turn", () => {
        expect(at("PRECOMBAT_MAIN")).toBe("To combat");
        expect(at("PRECOMBAT_MAIN", { isActivePlayer: false })).toBe(
            "To the opponent's combat"
        );
    });

    it("CR 508.8 — with no attackers the rest of combat is skipped", () => {
        expect(at("DECLARE_ATTACKERS", { hasAttackers: true })).toBe(
            "To blockers"
        );
        expect(at("DECLARE_ATTACKERS")).toBe("To main phase 2");
    });

    it("CR 500.8 — an owed extra combat comes before the second main phase", () => {
        expect(at("END_OF_COMBAT")).toBe("To main phase 2");
        expect(at("END_OF_COMBAT", { extraCombatOwed: true })).toBe(
            "To combat"
        );
        expect(at("DECLARE_ATTACKERS", { extraCombatOwed: true })).toBe(
            "To combat"
        );
    });

    it("has nothing to name outside the turn", () => {
        expect(at("MULLIGAN")).toBeUndefined();
    });
});
