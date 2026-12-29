import type { Reason } from "@convex/formats";

/** The cards a deck's legality refuses by name (issue #15196). A reason about
 *  the whole deck, such as its size, names none. */
export const illegalCardNames = (
    reasons: readonly Reason[]
): ReadonlySet<string> => new Set(reasons.flatMap((r) => r.cardName ?? []));
