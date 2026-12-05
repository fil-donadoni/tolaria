// Enduring Story designation (Storied, CR 702.195 — issue #11499).
//
// CR 702.195a — Storied is a static ability: "Any time you control three or
// more permanents that are artifacts, Sagas, and/or legendary and you don't
// have an enduring story, you have an enduring story for the rest of the
// game." CR 702.195b — the enduring story is a player designation with no
// rules meaning of its own, held by any number of players at once.
//
// The second keyword of its shape after Ascend (`gre/cityBlessing.ts`): a
// static ability that grants its controller a MONOTONIC player designation once
// a count of the permanents they control reaches a threshold. The shared
// "any time" machinery — one scan per keyword, the eager entry-site calls, the
// SBA backstop, the CR 702.195c reapplication — is `gre/designationGrants.ts`;
// this module holds only what is Storied's: which permanents count, the
// threshold, and the storage.
//
// Storage is per player (`PlayerState.enduringStory`), not a game-state set
// like `cityBlessingIds`: an "as long as you have an enduring story" static
// reads it through `StaticEffectStateView.players[]`, the view that already
// carries per-player state (`speed`) on both the server and the client
// (`toLayerState`), and the player array crosses the wire through the
// `...player` spread.
//
// A LEAF module: type imports plus the cycle-free supertype read, so a card set
// may value-import `hasEnduringStory` for its static `condition`.

import type { CardInstanceState, GameState } from "./state/declarations";
import type { StaticDesignationGrant } from "./designationGrants";
import { hasSupertypeLive } from "../cards/snowReads";

/** The `staticAbilities[]` keyword string that carries Storied (Mechanics
 *  Registry id `storied`, CR 702.195). */
export const STORIED_KEYWORD = "storied";

/** CR 702.195a — three qualifying permanents is the threshold. */
export const ENDURING_STORY_THRESHOLD = 3;

/** The player shape an enduring-story read needs: the server `GameState`, a
 *  `StaticEffectStateView` and the projected client state all satisfy it. */
export interface EnduringStoryPlayersView {
    readonly players: ReadonlyArray<{
        readonly id: string;
        readonly enduringStory?: boolean;
    }>;
}

/** CR 702.195b — true iff `playerId` has an enduring story. Once true, true
 *  for the rest of the game (CR 702.195a). The read behind "as long as you
 *  have an enduring story" (a static `condition`, CR 611.2c) and "if you have
 *  an enduring story" (the `hasEnduringStory` Effect Script predicate). */
export function hasEnduringStory(
    state: EnduringStoryPlayersView,
    playerId: string
): boolean {
    const players = state.players;
    for (let i = 0; i < players.length; i++) {
        if (players[i].id === playerId)
            return players[i].enduringStory === true;
    }
    return false;
}

/** CR 702.195a — gives `playerId` an enduring story. Idempotent, with no
 *  inverse: the designation lasts "for the rest of the game". Returns true iff
 *  this call newly gave it. */
export function grantEnduringStory(
    state: GameState,
    playerId: string
): boolean {
    const player = state.players.find((p) => p.id === playerId);
    if (!player || player.enduringStory) return false;
    player.enduringStory = true;
    return true;
}

/** CR 702.195a — a permanent counts toward Storied iff it is an artifact, a
 *  Saga, and/or legendary, read off its CURRENT characteristics: the
 *  instance's layer-synced `types` / `subtypes`, and the live Legendary
 *  supertype (printed or copied, plus any layer-4 grant or removal —
 *  `hasSupertypeLive`). Each permanent counts once whichever of the three it
 *  is. */
export function countsTowardStoried(card: CardInstanceState): boolean {
    return (
        card.types.includes("Artifact") ||
        card.subtypes.includes("Saga") ||
        hasSupertypeLive(card, "Legendary")
    );
}

/** Storied's row in the static designation grants (`gre/designationGrants.ts`). */
export const STORIED_DESIGNATION_GRANT: StaticDesignationGrant = {
    keyword: STORIED_KEYWORD,
    threshold: ENDURING_STORY_THRESHOLD,
    counts: countsTowardStoried,
    has: hasEnduringStory,
    grant: grantEnduringStory,
};
