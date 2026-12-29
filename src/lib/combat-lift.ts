import {
    landscapeAttackerLiftPx,
    landscapeCombatLiftDirection,
} from "~/lib/landscape-board-bands";

/** Combat lift (#1770 follow-up from #1802) of a battlefield card and of
 *  whatever rides on it (its peek-stacks): landscape-compact re-derives the
 *  desktop `translate-y-8` class as a proportional inline `translate` instead
 *  of applying it, so a declared attacker's lift stays a constant fraction of
 *  the card it is lifting rather than overshooting a small card's midline.
 *  `combatOffset` itself still comes from the SHARED
 *  `useBattlefieldVisualState` (desktop/portrait/landscape all compute combat
 *  involvement identically) — only its rendering forks here. */
export function combatLift(
    combatOffset: string,
    compactCardHeight: number | undefined
): { className: string; translate: string | undefined } {
    if (!compactCardHeight) {
        return { className: combatOffset, translate: undefined };
    }
    const direction = landscapeCombatLiftDirection(combatOffset);
    return {
        className: "",
        translate:
            direction === 0
                ? undefined
                : `0 ${direction * landscapeAttackerLiftPx(compactCardHeight)}px`,
    };
}
