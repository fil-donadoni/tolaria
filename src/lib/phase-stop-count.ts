import type { PhaseSkipPrefs } from "~/lib/skip-phase-prefs";
import { SKIPPABLE_PHASES, isPhaseSkipped } from "~/lib/skip-phase-prefs";

/** The one switch for the "are stops set?" signal (issue #11654): `true` shows
 *  the count of active stops beside the pod's phase name, `false` hides it.
 *  Shipped on so the owner can judge it; flip it here and nowhere else. */
export const SHOW_PHASE_STOP_COUNT = true;

/** How many (step, side) stops the player has set: a stop is a step where the
 *  player is NOT auto-passed on that side's turn. */
export function countActiveStops(prefs: PhaseSkipPrefs): number {
    let count = 0;
    for (const phase of SKIPPABLE_PHASES) {
        if (!isPhaseSkipped(prefs, phase, "self")) count += 1;
        if (!isPhaseSkipped(prefs, phase, "opponent")) count += 1;
    }
    return count;
}
