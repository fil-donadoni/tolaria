// Issue #13210: the opponent's creature lifted toward the midline by combat must
// paint over the viewer's row, whose later DOM order would otherwise cover the
// lifted card's power/toughness badge.
import { describe, expect, it } from "vitest";
import {
    ATTACHED_HOST_SLOT_Z,
    combatSlotZIndex,
    OPPONENT_COMBAT_SLOT_Z,
} from "~/lib/combat-slot-z-index";

describe("combatSlotZIndex", () => {
    it("lifts an opponent attacker over the viewer's row", () => {
        expect(combatSlotZIndex({ isAttacking: true }, false, true)).toBe(
            OPPONENT_COMBAT_SLOT_Z
        );
    });

    it("lifts an opponent blocker over the viewer's row", () => {
        expect(combatSlotZIndex({ isBlocking: true }, false, true)).toBe(
            OPPONENT_COMBAT_SLOT_Z
        );
    });

    it("never raises the viewer's own combat creatures (confirmed blockers stay under the attacker's badge)", () => {
        expect(combatSlotZIndex({ isBlocking: true }, false, false)).toBe(
            undefined
        );
        expect(combatSlotZIndex({ isAttacking: true }, false, false)).toBe(
            undefined
        );
    });

    it("leaves an opponent creature outside combat at its resting level", () => {
        expect(combatSlotZIndex({}, false, true)).toBeUndefined();
    });

    it("keeps an attachment host's own lift on the viewer's row", () => {
        expect(combatSlotZIndex({}, true, false)).toBe(ATTACHED_HOST_SLOT_Z);
    });

    it("keeps an opponent combat creature above a viewer host with attachments", () => {
        expect(OPPONENT_COMBAT_SLOT_Z).toBeGreaterThan(
            combatSlotZIndex({}, true, false) ?? 0
        );
    });
});
