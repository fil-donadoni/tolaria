// What the pile pick's fixed footer says and when it answers (PRD issue
// #11621 § B, issue #11650).
import { describe, expect, it } from "vitest";
import { pilePickConfirm, pilePickCounter } from "../pile-pick-footer";

const pick = (min: number, max: number) => ({
    mode: "pick" as const,
    min,
    max,
});

describe("pilePickConfirm", () => {
    it.each<[number, number, number, string, boolean]>([
        // min, max, selected → label, disabled
        [1, 1, 0, "Done", true],
        [1, 1, 1, "Done", false],
        [1, 2, 3, "Done", true],
        // An optional pick with nothing chosen is a Skip, and Skip is enabled.
        [0, 1, 0, "Skip", false],
        [0, 1, 1, "Done", false],
        // CR 701.23b / 701.24a: the search found nothing, so the only move left
        // is to shuffle.
        [0, 0, 0, "Shuffle", false],
    ])(
        "min %i max %i with %i picked → %s (disabled %s)",
        (min, max, n, label, disabled) => {
            const confirm = pilePickConfirm(pick(min, max), n);
            expect(confirm.label).toBe(label);
            expect(confirm.disabled).toBe(disabled);
            expect(confirm.isSkip).toBe(label === "Skip");
        }
    );
});

describe("pilePickCounter", () => {
    it("counts a pick against its cap", () => {
        expect(pilePickCounter(pick(0, 3), 2)).toBe("2 of 3");
    });

    it("counts a may-pay return against the cards it requires", () => {
        expect(
            pilePickCounter({ mode: "may-pay-return", required: 2 }, 1)
        ).toBe("1 of 2");
    });

    it("counts nothing for a look or a search that found nothing", () => {
        expect(pilePickCounter({ mode: "acknowledge" }, 0)).toBeUndefined();
        expect(pilePickCounter(pick(0, 0), 0)).toBeUndefined();
    });
});
