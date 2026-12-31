/**
 * CR 108.3 + CR 109.5 — whose permanents a battlefield sweep names, as the
 * Bot reads it: the selector's `controller`, else its `owner`. An owner scope
 * ("all artifacts target player owns") and a controller scope of the same
 * player differ only under a control change, so every Bot reader that asks
 * "one player's side, or every player's?" reads them alike; an owner-only
 * sweep is never the every-player sweep its missing `controller` would say.
 */

import type { EffectForEachSelector, EffectPlayerRef } from "../../cards/types";

type PermanentsSelector = Extract<EffectForEachSelector, { set: "permanents" }>;

/** The player a permanents sweep is scoped to; undefined = every player's. */
export function sweepScope(
    select: Pick<PermanentsSelector, "controller" | "owner">
): EffectPlayerRef | undefined {
    return select.controller ?? select.owner;
}
