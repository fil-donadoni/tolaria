// Every family of goals has ONE derivation rule per role (ADR 0192 Amendment
// I, point 4), and every Capability Registry row names the family and variant
// it is read as — or is retired, with its reason: a BOUNDED row
// (`reanimatable-mv-2` and its kin) stays the draft Bot's. Whether a card
// tagged on the meeting side carries its family's magnitude is
// `rules.bot.test.ts`'s.

import { describe, expect, it } from "vitest";
import {
    CAPABILITY_FAMILIES,
    CAPABILITY_REGISTRY,
    goalOfRow,
    storedRowOfGoal,
} from "../../../../cards/capabilityRegistry";
import { CAPABILITY_RULES, HATE_RULES } from "../derive";

describe("Capability rule coverage (ADR 0192 Amendment I)", () => {
    it("every family has exactly one rule per role, and every rule reads a family", () => {
        const roles = CAPABILITY_FAMILIES.map((family) => ({
            family: family.id,
            meets: CAPABILITY_RULES.filter(
                (r) => r.family === family.id && r.role === "meets"
            ).length,
            needs: CAPABILITY_RULES.filter(
                (r) => r.family === family.id && r.role === "needs"
            ).length,
        }));
        // A family of one role (removal) has no card that needs it.
        const wrong = roles.filter((r) => {
            const oneRole =
                CAPABILITY_FAMILIES.find((f) => f.id === r.family)?.oneRole ===
                true;
            return r.meets !== 1 || r.needs !== (oneRole ? 0 : 1);
        });
        expect(wrong).toEqual([]);
        const ids = new Set(CAPABILITY_FAMILIES.map((family) => family.id));
        expect(
            CAPABILITY_RULES.filter((r) => !ids.has(r.family)).map(
                (r) => r.family
            )
        ).toEqual([]);
    });

    it("every family that declares the hate role has exactly one hate rule, and no other family has one (Amendment I, point 5)", () => {
        const declared = CAPABILITY_FAMILIES.filter((f) => f.hate === true)
            .map((f) => f.id)
            .sort();
        expect(declared).toEqual([
            "aggro",
            "go-wide",
            "in-graveyard",
            "mass-removal",
            "ramp",
        ]);
        expect(HATE_RULES.map((rule) => rule.family).sort()).toEqual(declared);
    });

    it("a hate question is asked of exactly the families that declare the hate role (ADR 0192, Decision 6)", () => {
        // Every hate rule is sampled before it is admitted: its family owes
        // the words the owner judges a hate sample on.
        expect(
            CAPABILITY_FAMILIES.filter((f) => f.hateQuestion !== undefined)
                .map((f) => f.id)
                .sort()
        ).toEqual(
            CAPABILITY_FAMILIES.filter((f) => f.hate === true)
                .map((f) => f.id)
                .sort()
        );
    });

    it("every unbounded row is read as a goal; a bounded row is retired with its reason", () => {
        const unmapped = CAPABILITY_REGISTRY.filter(
            (row) => row.bound === null && goalOfRow(row.id) === null
        ).map((row) => row.id);
        expect(unmapped).toEqual([]);
        const bounded = CAPABILITY_REGISTRY.filter((row) => row.bound !== null);
        expect(bounded.length).toBeGreaterThan(0);
        const unretired = bounded.filter(
            (row) => !("retired" in row.goal) || row.goal.retired.length === 0
        );
        expect(unretired.map((row) => row.id)).toEqual([]);
    });

    it("a row agrees with its family on who states the goal and on its magnitude", () => {
        const disagreeing = CAPABILITY_REGISTRY.flatMap((row) => {
            if ("retired" in row.goal) return [];
            const { family: id } = row.goal;
            const family = CAPABILITY_FAMILIES.find((f) => f.id === id);
            if (family === undefined) return [`${row.id}: no family ${id}`];
            return family.statedBy === row.statedBy &&
                family.magnitude === row.magnitude
                ? []
                : [`${row.id}: ${family.id}`];
        });
        expect(disagreeing).toEqual([]);
    });

    it("a goal is stored as one row at most, and read back as it", () => {
        const goals = CAPABILITY_REGISTRY.map((row) =>
            goalOfRow(row.id)
        ).filter((goal) => goal !== null);
        expect(goals.length).toBe(new Set(goals).size);
        expect(storedRowOfGoal("in-graveyard.land")).toBe("lands-in-graveyard");
        expect(storedRowOfGoal("in-graveyard.any")).toBe("self-mills");
        // New with its family: no row of the draft Bot's carries it.
        expect(storedRowOfGoal("in-graveyard.creature")).toBeNull();
    });
});
