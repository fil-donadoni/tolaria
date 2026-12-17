// Issue #13210: a creature lifted toward the midline by combat must paint over
// the opposing row, whose later DOM order would otherwise cover the lifted
// card's power/toughness badge hanging below its edge.
import { describe, expect, it } from "vitest";
import { combatSlotZIndex } from "~/lib/combat-slot-z-index";

describe("combatSlotZIndex", () => {
    it("lifts a declared attacker over the opposing row", () => {
        expect(combatSlotZIndex({ isAttacking: true }, false)).toBeGreaterThan(
            0
        );
    });

    it("lifts a declared blocker over the opposing row", () => {
        expect(combatSlotZIndex({ isBlocking: true }, false)).toBeGreaterThan(
            0
        );
    });

    it("leaves a creature outside combat at its resting level", () => {
        expect(combatSlotZIndex({}, false)).toBeUndefined();
    });

    it("keeps a host with attachments above a combat lift", () => {
        const withAttachments = combatSlotZIndex({ isAttacking: true }, true);
        const combatOnly = combatSlotZIndex({ isAttacking: true }, false);
        expect(withAttachments).toBeGreaterThan(combatOnly ?? 0);
    });
});
