// Static designation grants — the shared machinery behind every keyword that
// reads "Any time you control N or more <permanents> and you don't have
// <designation>, you have <designation> for the rest of the game": Ascend's
// permanent form (CR 702.131b, the city's blessing — `gre/cityBlessing.ts`)
// and Storied (CR 702.195a, an enduring story — `gre/enduringStory.ts`).
//
// Each keyword is one `StaticDesignationGrant` row: the keyword string, the
// threshold, which permanents count, and how the designation is read and
// given. What the rows share is WHEN the check runs:
//
//   * A static ability is true at all times (CR 604.1), never a state-based
//     action, which by CR 704.3 runs only when a player would receive priority.
//     So `checkStaticDesignationGrants` runs EAGERLY at every site where a
//     player's count can rise — a permanent entering (spell resolution, token,
//     put onto the battlefield, land played, phase-in), a control change, a
//     static-ability source starting to apply (a type or supertype grant) —
//     and in the SBA sweep as the stable-point backstop. Without the eager
//     calls a resolving effect that makes the threshold and then reads the
//     designation in the same resolution reads a stale `false` (the Ocelot
//     Pride ruling, `gre/cityBlessing.ts`).
//   * CR 702.131d / 702.195c — after a player gets the designation, continuous
//     effects are reapplied before the game checks trigger conditions. Every
//     eager site runs before its trigger scan; a NEW grant here re-derives
//     layers 2-5 and 6 at once, so an "as long as you have …" static is
//     already applying when the scan reads the board.
//
// The count is of permanents the player CONTROLS, so it scans every
// battlefield by `controllerId`; the granting permanent's own controller is
// the "you".

import type { CardInstanceState, GameState } from "./state/declarations";
import { syncLayers2to5 } from "./layers2to5";
import { syncLayer6 } from "./layer6";
import { ASCEND_DESIGNATION_GRANT } from "./cityBlessing";
import { STORIED_DESIGNATION_GRANT } from "./enduringStory";

/** One keyword granting a monotonic player designation at a permanent-count
 *  threshold. */
export interface StaticDesignationGrant {
    /** The `staticAbilities[]` keyword string whose controller is checked. */
    keyword: string;
    /** The count of qualifying controlled permanents that grants it. */
    threshold: number;
    /** Which controlled permanents count toward the threshold. */
    counts: (card: CardInstanceState) => boolean;
    /** True iff `playerId` already holds the designation. */
    has: (state: GameState, playerId: string) => boolean;
    /** Gives `playerId` the designation; true iff newly given. Never revoked. */
    grant: (state: GameState, playerId: string) => boolean;
}

/** Every static designation grant the engine checks. */
export const STATIC_DESIGNATION_GRANTS: readonly StaticDesignationGrant[] = [
    ASCEND_DESIGNATION_GRANT,
    STORIED_DESIGNATION_GRANT,
];

/** One O(battlefield) pass for one row: tallies each controller's qualifying
 *  permanents and the controllers holding the keyword, then grants every
 *  keyword controller at or over the threshold who lacks the designation.
 *  Returns true iff it newly granted anything. */
function grantForRow(state: GameState, row: StaticDesignationGrant): boolean {
    let holders: string[] | undefined;
    let counts: Map<string, number> | undefined;
    const players = state.players;
    for (let i = 0; i < players.length; i++) {
        const cards = players[i].battlefield;
        for (let j = 0; j < cards.length; j++) {
            const card = cards[j];
            if (card.staticAbilities.includes(row.keyword)) {
                if (!holders) holders = [];
                if (!holders.includes(card.controllerId))
                    holders.push(card.controllerId);
            }
            if (row.counts(card)) {
                if (!counts) counts = new Map();
                counts.set(
                    card.controllerId,
                    (counts.get(card.controllerId) ?? 0) + 1
                );
            }
        }
    }
    if (!holders || !counts) return false;
    let granted = false;
    for (let i = 0; i < holders.length; i++) {
        const playerId = holders[i];
        if (row.has(state, playerId)) continue;
        if ((counts.get(playerId) ?? 0) < row.threshold) continue;
        if (row.grant(state, playerId)) granted = true;
    }
    return granted;
}

/** CR 702.131b / 702.195a — runs every static designation grant ("any time
 *  you control …"), then, if any designation was newly given, reapplies the
 *  continuous effects (CR 702.131d / 702.195c). Idempotent: with nothing new
 *  to grant it writes nothing, so the reapplication cannot recurse. Returns
 *  true iff it granted anything. */
export function checkStaticDesignationGrants(state: GameState): boolean {
    let granted = false;
    for (let i = 0; i < STATIC_DESIGNATION_GRANTS.length; i++) {
        if (grantForRow(state, STATIC_DESIGNATION_GRANTS[i])) granted = true;
    }
    if (granted) {
        syncLayers2to5(state);
        syncLayer6(state);
    }
    return granted;
}
