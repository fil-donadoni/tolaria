import type { Phase } from "@convex/gre/types";

/** Where the game goes when a step ends, as the noun after "To" — the active
 *  player's view and the other player's. CR 500.1 / 506.1 order. */
const NEXT_STEP: Partial<Record<Phase, { mine: string; theirs: string }>> = {
    UPKEEP: { mine: "draw step", theirs: "the opponent's draw" },
    DRAW: { mine: "main phase 1", theirs: "the opponent's main 1" },
    PRECOMBAT_MAIN: { mine: "combat", theirs: "the opponent's combat" },
    BEGINNING_OF_COMBAT: { mine: "attackers", theirs: "the opponent's attack" },
    DECLARE_ATTACKERS: { mine: "blockers", theirs: "your blocks" },
    DECLARE_BLOCKERS: { mine: "combat damage", theirs: "combat damage" },
    FIRST_STRIKE_DAMAGE: { mine: "regular damage", theirs: "regular damage" },
    COMBAT_DAMAGE: { mine: "end of combat", theirs: "end of combat" },
    END_OF_COMBAT: { mine: "main phase 2", theirs: "the opponent's main 2" },
    POSTCOMBAT_MAIN: { mine: "end step", theirs: "the opponent's end step" },
    // Never "your turn": an extra turn (CR 500.7) may come first.
    END_STEP: { mine: "the next turn", theirs: "the next turn" },
    // Priority in cleanup means one more cleanup step follows (CR 514.3a).
    CLEANUP: { mine: "another cleanup", theirs: "another cleanup" },
};

/** "To combat", "To the opponent's combat": the step a pass leads to once
 *  both players passed on an empty stack (CR 500.2), the sub-line of the
 *  pod's Pass button (issue #11645). `undefined` in a step with no next of
 *  its own (the mulligan). */
export function passDestination({
    phase,
    isActivePlayer,
    hasAttackers,
    extraCombatOwed,
}: {
    phase: Phase;
    isActivePlayer: boolean;
    /** Attackers are declared: without any, CR 508.8 skips blocks and damage
     *  and the engine moves on to the second main phase. */
    hasAttackers: boolean;
    /** An additional combat phase follows this one (CR 500.8). */
    extraCombatOwed: boolean;
}): string | undefined {
    const from =
        phase === "DECLARE_ATTACKERS" && !hasAttackers
            ? extraCombatOwed
                ? "PRECOMBAT_MAIN"
                : "END_OF_COMBAT"
            : phase === "END_OF_COMBAT" && extraCombatOwed
              ? "PRECOMBAT_MAIN"
              : phase;
    const next = NEXT_STEP[from];
    return next && `To ${isActivePlayer ? next.mine : next.theirs}`;
}
