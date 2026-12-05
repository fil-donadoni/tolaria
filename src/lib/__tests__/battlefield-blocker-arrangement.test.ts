import { describe, expect, it } from "vitest";
import type { CardInstance } from "~/types/game";
import { arrangeBlockersFacingAttackers } from "~/lib/battlefield-stacks";

// CR 509.1 / 510 — view-only arrangement of blockers facing their attackers.
const c = (id: string) => ({ id }) as unknown as CardInstance;
const ids = (r: CardInstance[]) => r.map((x) => x.id);
const atk = [c("a1"), c("a2"), c("a3")];

describe("arrangeBlockersFacingAttackers", () => {
    it("no blocks: row untouched", () => {
        const row = [c("b1"), c("b2")];
        expect(arrangeBlockersFacingAttackers(row, atk, {})).toBe(row);
        expect(arrangeBlockersFacingAttackers(row, atk, undefined)).toBe(row);
    });
    it("single block: blocker faces its attacker", () => {
        const row = [c("x"), c("y"), c("b1")];
        expect(
            ids(arrangeBlockersFacingAttackers(row, atk, { b1: ["a1"] }))
        ).toEqual(["b1", "x", "y"]);
    });
    it("double block: side by side in front of the attacker", () => {
        const row = [c("x"), c("b1"), c("y"), c("b2")];
        expect(
            ids(
                arrangeBlockersFacingAttackers(row, atk, {
                    b1: ["a2"],
                    b2: ["a2"],
                })
            )
        ).toEqual(["x", "b1", "b2", "y"]);
    });
    it("one creature blocking two attackers sits at the first", () => {
        const row = [c("x"), c("y"), c("b1")];
        expect(
            ids(arrangeBlockersFacingAttackers(row, atk, { b1: ["a2", "a3"] }))
        ).toEqual(["x", "b1", "y"]);
    });
    it("blocker whose attacker was removed mid-combat keeps its place", () => {
        const row = [c("b1"), c("x")];
        expect(arrangeBlockersFacingAttackers(row, atk, { b1: ["gone"] })).toBe(
            row
        );
    });
    it("a removed blocker (not in the row) is ignored; no mutation", () => {
        const row = [c("x"), c("b2")];
        const copy = [...row];
        expect(
            ids(
                arrangeBlockersFacingAttackers(row, atk, {
                    ghost: ["a1"],
                    b2: ["a1"],
                })
            )
        ).toEqual(["b2", "x"]);
        expect(row).toEqual(copy);
    });
    it("attacking seat's own row never moves", () => {
        expect(
            arrangeBlockersFacingAttackers(atk, [c("b1")], { b1: ["a1"] })
        ).toBe(atk);
    });
});
