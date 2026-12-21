// The runtime walk of a Convex validator (issue #13879): the shapes a
// Scenario Spec is written in, plus the guard that no registry spec is
// refused by it.

import { v } from "convex/values";
import { describe, expect, it } from "vitest";
import { scenarioSpecValidator } from "../debugScenarioSpec";
import { BLADE_SCENARIOS } from "../gre/ai/blade/registry";
import { validatorMismatchOf } from "../lib/validatorMismatch";

const validator = v.object({
    name: v.string(),
    count: v.optional(v.number()),
    tags: v.optional(v.record(v.string(), v.number())),
    items: v.optional(
        v.array(
            v.union(
                v.object({ kind: v.literal("a"), size: v.number() }),
                v.object({ kind: v.literal("b"), label: v.string() })
            )
        )
    ),
});
const of = (value: unknown) => validatorMismatchOf(validator, value, "x");

describe("validatorMismatchOf", () => {
    it("accepts what the validator accepts, an absent optional included", () => {
        expect(of({ name: "n" })).toBeUndefined();
        expect(
            of({
                name: "n",
                count: undefined,
                tags: { k: 1 },
                items: [{ kind: "b", label: "l" }],
            })
        ).toBeUndefined();
    });

    it("names the first offending path", () => {
        expect(of({})).toBe("x.name: missing field");
        expect(of({ name: 1 })).toBe("x.name: expected string");
        expect(of({ name: "n", tags: { k: "v" } })).toBe(
            "x.tags.k: expected number"
        );
        expect(
            of({ name: "n", items: [{ kind: "b", label: "l", size: 1 }] })
        ).toBe("x.items[0].size: extra field");
        expect(of({ name: "n", items: [{ kind: "c" }] })).toBe(
            "x.items[0]: matches no member of the union"
        );
    });

    it("refuses no spec of the blade registry", () => {
        const refused = BLADE_SCENARIOS.flatMap((s) => {
            const found = validatorMismatchOf(
                scenarioSpecValidator,
                s.spec,
                "spec"
            );
            return found ? [`${s.label}: ${found}`] : [];
        });
        expect(refused).toEqual([]);
    });
});
