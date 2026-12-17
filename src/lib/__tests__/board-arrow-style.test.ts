// Issue #11688 (PRD #11670, stories 58-61) — an arrow's look is one pure
// function of (who decided it, who is viewing, kind). Assertions are on the
// colour ROLE and on what separates the kinds, never on a token's value.
import { describe, expect, it } from "vitest";
import { arrowPaint, type ArrowKind } from "../board-arrow-style";

const KINDS: ArrowKind[] = ["attack", "block", "target"];

describe("arrowPaint — colour by decider, relative to the viewer", () => {
    it.each(["attack", "block"] as const)(
        "%s: mine reads self, theirs reads opponent, from both seats",
        (kind) => {
            expect(arrowPaint(kind, "p1", "p1").hue).toBe("self");
            expect(arrowPaint(kind, "p1", "p2").hue).toBe("opponent");
            expect(arrowPaint(kind, "p2", "p1").hue).toBe("opponent");
            expect(arrowPaint(kind, "p2", "p2").hue).toBe("self");
        }
    );

    it("a target arrow reads target whoever chose it, from both seats", () => {
        for (const decider of ["p1", "p2", undefined])
            for (const viewer of ["p1", "p2"])
                expect(arrowPaint("target", decider, viewer).hue).toBe(
                    "target"
                );
    });

    it("an unknown decider never reads as the viewer's own", () => {
        expect(arrowPaint("attack", undefined, "p1").hue).toBe("opponent");
        expect(arrowPaint("block", undefined, undefined).hue).toBe("opponent");
    });
});

describe("arrowPaint — kinds differ without hue (colour-vision deficiency)", () => {
    it("every kind has its own line style, the same from either seat", () => {
        for (const [decider, viewer] of [
            ["p1", "p1"],
            ["p1", "p2"],
        ]) {
            const styles = KINDS.map(
                (k) => arrowPaint(k, decider, viewer).dash ?? "solid"
            );
            expect(new Set(styles).size).toBe(KINDS.length);
        }
        for (const kind of KINDS)
            expect(arrowPaint(kind, "p1", "p1").dash).toBe(
                arrowPaint(kind, "p1", "p2").dash
            );
    });

    it("an attack is the unbroken line", () => {
        expect(arrowPaint("attack", "p1", "p1").dash).toBeUndefined();
    });
});
