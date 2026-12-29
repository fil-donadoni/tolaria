// Issue #15124 — one lift for a card and for what rides on it: the desktop
// class, or in landscape-compact a translate proportional to the card.
import { describe, it, expect } from "vitest";
import { combatLift } from "../combat-lift";
import { landscapeAttackerLiftPx } from "../landscape-board-bands";

describe("combatLift", () => {
    it("is the visual state's own class on a full-size board", () => {
        expect(combatLift("-translate-y-8", undefined)).toEqual({
            className: "-translate-y-8",
            translate: undefined,
        });
    });

    it("is a share of the card's height, same direction, on a compact one", () => {
        const px = landscapeAttackerLiftPx(80);
        expect(px).toBeGreaterThan(0);
        expect(combatLift("-translate-y-8", 80)).toEqual({
            className: "",
            translate: `0 ${-px}px`,
        });
        expect(combatLift("translate-y-8", 80).translate).toBe(`0 ${px}px`);
        expect(combatLift("", 80).translate).toBeUndefined();
    });
});
