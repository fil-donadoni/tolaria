/**
 * Lowering of a mode list's cardinality (CR 700.2): the printed head onto
 * `ModeSelection`, its condition onto the engine's `ModeCountCondition`.
 */

import {
    PERMANENT_TYPES,
    type KickerCost,
    type ModeCountCondition,
    type ModeSelection,
} from "../cards/types";
import type { ModeCountConditionIR } from "./grammar/shared/modeCount";
import type { ModeSelectionIR } from "./grammar/ir";
import { kickedValue, lowered, type Lowered } from "./lowerEffects";

function lowerCondition(
    condition: ModeCountConditionIR,
    kickers: readonly KickerCost[]
): Lowered<ModeCountCondition> {
    switch (condition.kind) {
        case "cost-paid": {
            const value = kickedValue(condition.cost, kickers);
            if (!value.ok) return value;
            // CR 607.2i — one linked cost by its entry; "kicked" is any of
            // the spell's kicker costs (CR 702.33d).
            const paid = value.value as { additionalCostPaid?: string };
            return lowered(
                paid.additionalCostPaid === undefined
                    ? { kicked: true }
                    : { additionalCostPaid: paid.additionalCostPaid }
            );
        }
        case "controls": {
            const parts = condition.filters.map((filter) => ({
                controls: filter,
            }));
            return lowered(parts.length === 1 ? parts[0]! : { allOf: parts });
        }
        case "controls-commander":
            return lowered({ controlsCommander: true });
        case "hand-size":
            return lowered({
                comparison: {
                    left: { count: { zone: "hand", controller: "controller" } },
                    op: condition.is === "at-most" ? "le" : "ge",
                    right: condition.count,
                },
            });
        case "graveyard-card-types":
            return lowered({
                comparison: {
                    left: {
                        count: {
                            zone: "graveyard",
                            controller: "controller",
                            countTypes: true,
                        },
                    },
                    op: "ge",
                    right: condition.atLeast,
                },
            });
        case "graveyard-permanent-cards":
            return lowered({
                comparison: {
                    left: {
                        count: {
                            zone: "graveyard",
                            controller: "controller",
                            filter: { type: [...PERMANENT_TYPES] },
                        },
                    },
                    op: "ge",
                    right: condition.atLeast,
                },
            });
    }
}

/** `kickers` are the card's own cost entries, the ones "this spell's additional
 *  cost" can name; none for an ability. */
export function lowerModeSelection(
    selection: ModeSelectionIR,
    kickers: readonly KickerCost[]
): Lowered<ModeSelection> {
    const { when, ...bounds } = selection;
    if (when === undefined) return lowered(bounds);
    const condition = lowerCondition(when.condition, kickers);
    if (!condition.ok) return condition;
    return lowered({
        ...bounds,
        when: { condition: condition.value, min: when.min, max: when.max },
    });
}
