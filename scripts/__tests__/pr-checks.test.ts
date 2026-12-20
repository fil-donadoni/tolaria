import { describe, expect, it } from "vitest";
import { runPrCheck, type PrCheckContext } from "../pr-checks";

function ctx(over: Partial<PrCheckContext>): PrCheckContext {
    return { cwd: process.cwd(), prBody: "", ...over };
}

describe("robustness-baseline", () => {
    const baseline = [{ label: "Some entry", issue: 4917 }] as never;
    it("refuses a PR closing a row's owner, passes one that does not", () => {
        expect(
            runPrCheck(
                "robustness-baseline",
                ctx({ prBody: "Closes #4917", baseline })
            ).refusal
        ).toContain("Some entry");
        expect(
            runPrCheck(
                "robustness-baseline",
                ctx({ prBody: "Closes #1", baseline })
            ).refusal
        ).toBeNull();
    });
});
