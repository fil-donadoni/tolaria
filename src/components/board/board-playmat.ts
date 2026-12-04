/** Playmat ground constants (ADR 0103 amendment, issue #11659). */

/** Intensity chosen in the prototype (verdict 2026-12-02): scales the art
 *  opacity over its 0.6 base. */
export const BOARD_PLAYMAT_INTENSITY = 1.5;

/** Lobby illustration used at the table's edges. */
export const BOARD_PLAYMAT_ART = "/img/lobby-bg/01.webp";

const BASE_ART_OPACITY = 0.6;

export function boardPlaymatArtOpacity(
    intensity: number = BOARD_PLAYMAT_INTENSITY
): number {
    return Math.min(1, BASE_ART_OPACITY * intensity);
}
