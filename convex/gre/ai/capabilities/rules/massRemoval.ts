// `mass-removal` (a family of ADR 0192 Amendment I, point 4, with no
// variants; the owner's ruling of 2026-12-19, issue #13547): a sweep, every
// creature or every permanent of a kind an opponent controls taken at once.
// One role only, as `removal`: the sweep meets the goal, on the enabler side,
// and no card of its own deck needs it. Its hate is `hate.ts`'s.
//
// ENABLER — at any site the card works at (`effectSitesOf`, as `removal`
// reads them), a sweep not only of its controller's permanents:
//
// - a `forEach` over the permanents that destroys, exiles, bounces, shrinks
//   (CR 704.5f) or deals damage to each (Wrath of God, Toxic Deluge,
//   Armageddon), or damage dealt to each creature (CR 120.3, Tectonic
//   Hazard) — `sweepReachOf`, part of the wider reading `go-wide` hate
//   makes (`sweepReachesOf`: piles, keeps, static shrinks, grants too);
// - an overloaded spell, whose "target" becomes "each" (CR 702.96a,
//   Cyclonic Rift) — `overloadReachesOf`.
//
// A removal of one target, or of a few chosen ones, is `removal`'s alone.

import type { ExpandedCardDefinition } from "../../../../cards/types";
import type { CapabilityRule, FamilyMeetsReading } from "../types";
import { overloadReachesOf, sweepReachOf } from "./removal";
import { effectSitesOf } from "./sites";

const FAMILY = "mass-removal";

/** Whether `def` sweeps: a sweep at any of its sites, or an overload. */
export function sweeps(def: ExpandedCardDefinition): boolean {
    return (
        effectSitesOf(def).some((site) =>
            site.ops.some((op) => sweepReachOf(op) !== null)
        ) || overloadReachesOf(def).length > 0
    );
}

function readMeets(def: ExpandedCardDefinition): FamilyMeetsReading {
    return { variants: sweeps(def) ? [null] : [], unread: [] };
}

/** One role only: the sweep meets the goal; no card needs it. */
export const MASS_REMOVAL_RULES: readonly CapabilityRule[] = [
    { family: FAMILY, role: "meets", read: readMeets },
];
