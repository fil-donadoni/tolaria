import { describe, expect, it } from "vitest";
import { costKeyword, kickerEffect } from "../cast-cost-line";

describe("costKeyword", () => {
    it.each([
        ["Kicker {2}{U}", "kicker"],
        ["Kicker—{2}{B}, Discard a creature card", "kicker"],
        ["Kicker — Sacrifice two lands", "kicker"],
        ["Collect evidence 4", "collect evidence"],
        ["Kicker {X} (X can't be 0)", "kicker"],
    ])("%s", (description, keyword) => {
        expect(costKeyword(description)).toBe(keyword);
    });
});

describe("kickerEffect — what each of several Kickers gives (issue #15260)", () => {
    const volver =
        "Kicker {1}{R} and/or {G} (You may pay an additional {1}{R} and/or {G} as you cast this spell.)\n" +
        "If this creature was kicked with its {1}{R} kicker, it enters with two +1/+1 counters on it and with first strike.\n" +
        "If this creature was kicked with its {G} kicker, it enters with a +1/+1 counter on it and with trample.";

    it("reads it off the card's own text", () => {
        expect(kickerEffect(volver, "Kicker {1}{R}")).toBe(
            "It enters with two +1/+1 counters on it and with first strike."
        );
        expect(kickerEffect(volver, "Kicker {G}")).toBe(
            "It enters with a +1/+1 counter on it and with trample."
        );
    });

    it("says nothing where the text does not tell the Kickers apart", () => {
        expect(kickerEffect(volver, "Kicker {W}")).toBeUndefined();
        expect(kickerEffect(undefined, "Kicker {G}")).toBeUndefined();
    });
});
