/** Stack level of a battlefield slot attached to a host (issue #10466): its
 *  peek-stack / ×N badge must stay above everything on the row. */
export const ATTACHED_HOST_SLOT_Z = 30;

/** Stack level of a slot whose creature is in combat (issue #13210).
 *
 *  Combat lifts a creature toward the midline, so its power/toughness badge —
 *  which hangs just below the card's edge — lands on the opposing row. Zones
 *  are painted in DOM order, so the later (viewer's) row would cover the
 *  opponent's lifted attackers exactly when blockers are chosen. Raising the
 *  combat slot paints it over the neighbouring row; the overlap is only the
 *  badge's few pixels. */
export const COMBAT_SLOT_Z = 20;

/** The `zIndex` of a permanent's slot: attachments win over a combat lift,
 *  a creature in combat is lifted over the opposing row, anything else keeps
 *  its resting level (`undefined`). */
export function combatSlotZIndex(
    card: { isAttacking?: boolean; isBlocking?: boolean },
    hasAttachments: boolean
): number | undefined {
    if (hasAttachments) return ATTACHED_HOST_SLOT_Z;
    if (card.isAttacking === true || card.isBlocking === true) {
        return COMBAT_SLOT_Z;
    }
    return undefined;
}
