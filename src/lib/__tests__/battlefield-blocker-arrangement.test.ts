import { describe, expect, it } from "vitest";
import type { CardInstance } from "~/types/game";
import {
    arrangeBlockersFacingAttackers,
    type PermanentGroup,
} from "~/lib/battlefield-stacks";

// CR 509.1 / 510 — view-only arrangement of blockers facing their attackers.
const c = (id: string) => ({ id }) as unknown as CardInstance;
const single = (id: string): PermanentGroup => ({
    key: id,
    isStack: false,
    members: [c(id)],
});
const fan = (...ids: string[]): PermanentGroup => ({
    key: ids[0],
    isStack: true,
    members: ids.map(c),
});
const keys = (r: PermanentGroup[]) => r.map((x) => x.key);
const atk = [single("a1"), single("a2"), single("a3")];

describe("arrangeBlockersFacingAttackers", () => {
    it("no blocks: row untouched", () => {
        const row = [single("b1"), single("b2"), single("b3")];
        expect(arrangeBlockersFacingAttackers(row, atk, {})).toBe(row);
        expect(arrangeBlockersFacingAttackers(row, atk, undefined)).toBe(row);
    });
    it("single block: blocker faces its attacker", () => {
        const row = [single("x"), single("y"), single("b1")];
        expect(
            keys(arrangeBlockersFacingAttackers(row, atk, { b1: ["a1"] }))
        ).toEqual(["b1", "x", "y"]);
    });
    it("double block: side by side in front of the attacker", () => {
        const row = [single("x"), single("b1"), single("y"), single("b2")];
        expect(
            keys(
                arrangeBlockersFacingAttackers(row, atk, {
                    b1: ["a2"],
                    b2: ["a2"],
                })
            )
        ).toEqual(["x", "b1", "b2", "y"]);
    });
    it("one creature blocking two attackers sits at the first", () => {
        const row = [single("x"), single("y"), single("b1")];
        expect(
            keys(arrangeBlockersFacingAttackers(row, atk, { b1: ["a2", "a3"] }))
        ).toEqual(["x", "b1", "y"]);
    });
    it("rows of different length are centred against each other", () => {
        // 2 attackers over a 5-slot row: a2 (right of centre) faces slot 3
        const two = [single("a1"), single("a2")];
        const row = ["p", "q", "r", "s", "b1"].map(single);
        expect(
            keys(arrangeBlockersFacingAttackers(row, two, { b1: ["a2"] }))
        ).toEqual(["p", "q", "r", "b1", "s"]);
    });
    it("a fan on the attacker side counts as one slot", () => {
        const opp = [fan("n1", "n2", "n3"), single("a1")];
        const row = [single("x"), single("b1")];
        expect(
            keys(arrangeBlockersFacingAttackers(row, opp, { b1: ["a1"] }))
        ).toEqual(["x", "b1"]);
    });
    it("blocker whose attacker was removed mid-combat keeps its place", () => {
        const row = [single("b1"), single("x")];
        expect(arrangeBlockersFacingAttackers(row, atk, { b1: ["gone"] })).toBe(
            row
        );
    });
    it("a removed blocker is ignored; no mutation", () => {
        const row = [single("x"), single("y"), single("b2")];
        const copy = [...row];
        expect(
            keys(
                arrangeBlockersFacingAttackers(row, atk, {
                    ghost: ["a1"],
                    b2: ["a1"],
                })
            )
        ).toEqual(["b2", "x", "y"]);
        expect(row).toEqual(copy);
    });
    it("attacking seat's own row never moves", () => {
        expect(
            arrangeBlockersFacingAttackers(atk, [single("b1")], {
                b1: ["a1"],
            })
        ).toBe(atk);
    });
});
