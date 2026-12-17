/** Stack level of a slot attached to a host (issue #10466): its peek-stack /
 *  ×N badge must stay above everything on its own row. */
export const ATTACHED_HOST_SLOT_Z = 30;

/** Stack level of an OPPONENT creature in combat (issue #13210).
 *
 *  Combat lifts a creature toward the midline. The opponent's row is mirrored,
 *  so its power/toughness badge (bottom-right inside the card) faces the
 *  viewer's row, which is painted later in DOM order and covers up to 50 px of
 *  it. Raising the opponent's combat slots paints them over the viewer's row.
 *  Above {@link ATTACHED_HOST_SLOT_Z} so a viewer creature carrying an Aura or
 *  Equipment cannot cover the badge either; below the HUD (40) and the
 *  lifted hand card (50). */
export const OPPONENT_COMBAT_SLOT_Z = 35;

/** The `zIndex` of a permanent's slot. Only the mirrored (opponent) row has
 *  its badges facing the midline, so only its combat creatures are raised;
 *  the viewer's combat slots keep their resting level and stay under it.
 *  Attachments keep their own lift; anything else is `undefined`. */
export function combatSlotZIndex(
    card: { isAttacking?: boolean; isBlocking?: boolean },
    hasAttachments: boolean,
    mirror: boolean
): number | undefined {
    if (mirror && (card.isAttacking === true || card.isBlocking === true)) {
        return OPPONENT_COMBAT_SLOT_Z;
    }
    return hasAttachments ? ATTACHED_HOST_SLOT_Z : undefined;
}
