// The derived Capabilities of one card, read for the Card Preview's
// Capabilities section (issue #13164, ADR 0192). A pure read of
// `capabilitiesOf` — the same derivator the Generated Vector and the Card
// Profile editor use — computed in memory from the card definition (ADR 0074:
// a pure module import, no authority, no query). Goal names are the registry's
// goal keys; nothing here names a card.

import {
    ADMITTED_CAPABILITY_ROWS,
    capabilitiesOf,
} from "@convex/gre/ai/capabilities";
import { derivedSides } from "@convex/gre/ai/capabilities/derive";
import {
    capabilityGoal,
    goalMeetingSide,
} from "@convex/cards/capabilityRegistry";
import type { CapabilitySide } from "@convex/cards/capabilityRegistry";
import type { ExpandedCardDefinition } from "@convex/cards/types";

/** One goal the card is an enabler or a payoff of. */
export interface PreviewCapabilityRow {
    /** The registry goal key (`land-enters`, `in-graveyard.land`). */
    goal: string;
    /** Whether the Generated Vector counts this row
     *  (`ADMITTED_CAPABILITY_ROWS`) or it is only derived. */
    admitted: boolean;
    /** The magnitude the card carries for this goal, when it has one:
     *  `{ unit: "mana-value", value: 2 }`. */
    magnitude: { unit: string; value: number } | null;
}

/** A shape the derivator could not read, with its named cause. */
export interface PreviewCapabilityUnread {
    /** Where it sits (`staticEffects[1]`, `spell`). */
    site: string;
    /** Why it was not read. */
    reason: string;
    /** The family whose rule reported it; null for an opaque body, which no
     *  rule can read. */
    family: string | null;
}

export interface PreviewCapabilities {
    enabler: PreviewCapabilityRow[];
    payoff: PreviewCapabilityRow[];
    unread: PreviewCapabilityUnread[];
}

function isAdmitted(goal: string, side: CapabilitySide): boolean {
    return ADMITTED_CAPABILITY_ROWS.some(
        (row) => row.goal === goal && row.relation === side
    );
}

/** What `def` derives, or null when it derives nothing, reports no unread
 *  shape and has no opaque body — the section then renders nothing at all. */
export function buildPreviewCapabilities(
    def: ExpandedCardDefinition | null | undefined
): PreviewCapabilities | null {
    if (!def) return null;
    const derived = capabilitiesOf(def);
    const sides = derivedSides(derived);
    const rowsOf = (side: CapabilitySide): PreviewCapabilityRow[] =>
        sides[side].map((goal) => {
            const met = derived.meets.indexOf(goal);
            const value =
                met >= 0 && goalMeetingSide(goal) === side
                    ? derived.magnitudes[met]
                    : null;
            const unit = capabilityGoal(goal)?.family.magnitude ?? null;
            return {
                goal,
                admitted: isAdmitted(goal, side),
                magnitude:
                    value !== null && unit !== null ? { unit, value } : null,
            };
        });
    const out: PreviewCapabilities = {
        enabler: rowsOf("enabler"),
        payoff: rowsOf("payoff"),
        unread: [
            ...derived.unread.map((u) => ({
                site: u.site,
                reason: u.reason,
                family: u.family,
            })),
            ...derived.opaque.map((u) => ({
                site: u.site,
                reason: u.reason,
                family: null,
            })),
        ],
    };
    return out.enabler.length + out.payoff.length + out.unread.length === 0
        ? null
        : out;
}
