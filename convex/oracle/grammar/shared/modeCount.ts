/**
 * Shared sub-grammar: A CONDITION ON HOW MANY MODES (CR 700.2) — "Choose one.
 * If <condition>, [you may ]choose <count> instead.", read once behind the
 * modal spell and the modal triggered ability.
 *
 * The modes of a spell are chosen as it is cast (CR 700.2a) and those of a
 * triggered ability as it is put on the stack (CR 700.2b), so the condition is
 * asked at that moment, never on resolution. It is read by the condition
 * sub-grammars every other site shares; this module only says which of them an
 * announcement can answer:
 *
 *   - a spell: a cost the cast pays, what its controller controls, permanent
 *     cards in their graveyard. A hand size or a tally of card types is
 *     refused: the card being cast is on the stack by then (CR 601.2a), and
 *     the engine announces modes with it still in the zone it is cast from. An
 *     instant or sorcery is no permanent card (CR 110.4), so that count is
 *     exact all the same. A spell face of a permanent card cast from the
 *     graveyard would count itself: no card prints this condition there;
 *   - a triggered ability: every one of them but the cost, which is a fact
 *     about a cast.
 */

import {
    fail,
    ok,
    oneOf,
    rule,
    type Rule,
    type RuleContext,
    type RuleResult,
} from "../../rule";
import type { PermanentFilter } from "../../../cards/filters";
import {
    controlsRule,
    graveyardCardTypesRule,
    graveyardPermanentCardsRule,
    kickedConditionRule,
    type KickedRefIR,
} from "./condition";
import { handSizeRule } from "./resolutionCondition";

export const MODE_COUNT_UPGRADE = "mode count upgrade";

/** A condition an announcement of modes can answer. */
export type ModeCountConditionIR =
    /** CR 607.2i — "this spell's additional cost was paid". */
    | { readonly kind: "cost-paid"; readonly cost: KickedRefIR }
    /** CR 109.5 — "you control an artifact [and an enchantment]": one
     *  permanent matching each filter, the same one or not. */
    | {
          readonly kind: "controls";
          readonly filters: readonly PermanentFilter[];
      }
    /** CR 903.3d — "you control a commander". */
    | { readonly kind: "controls-commander" }
    /** CR 402.1 — "you have no cards in hand". */
    | {
          readonly kind: "hand-size";
          readonly is: "at-most" | "at-least";
          readonly count: number;
      }
    /** CR 205.2a — card types among the cards in your graveyard. */
    | { readonly kind: "graveyard-card-types"; readonly atLeast: number }
    /** CR 110.4a — permanent cards in your graveyard. */
    | { readonly kind: "graveyard-permanent-cards"; readonly atLeast: number };

/** The count the condition puts in place of "choose one". */
export interface ModeCountUpgradeIR {
    readonly condition: ModeCountConditionIR;
    readonly min: number;
    readonly max: number;
}

/** Where the mode list is printed, which decides what can be asked. */
export type ModeListPosition = "spell" | "trigger";

const costPaidRule: Rule<ModeCountConditionIR> = rule(
    "mode count: cost paid",
    (span, ctx) => {
        const cost = kickedConditionRule.run(`if ${span}`, ctx);
        return cost.ok
            ? ok({ kind: "cost-paid" as const, cost: cost.value })
            : cost;
    }
);

const CONTROLS_COMMANDER = "you control a commander";
const CONTROLS_BOTH = /^you control (an? .+) and (an? .+)$/;

const controlsConditionRule: Rule<ModeCountConditionIR> = rule(
    "mode count: controls",
    (span, ctx): RuleResult<ModeCountConditionIR> => {
        if (span === CONTROLS_COMMANDER)
            return ok({ kind: "controls-commander" as const });
        const both = span.match(CONTROLS_BOTH);
        const clauses =
            both === null
                ? [span]
                : [`you control ${both[1]}`, `you control ${both[2]}`];
        const filters: PermanentFilter[] = [];
        for (const clause of clauses) {
            const controls = controlsRule.run(clause, ctx);
            if (!controls.ok) return controls;
            filters.push(controls.value.filter);
        }
        return ok({ kind: "controls" as const, filters });
    }
);

const handConditionRule: Rule<ModeCountConditionIR> = rule(
    "mode count: hand size",
    (span, ctx) => {
        const hand = handSizeRule.run(span, ctx);
        if (!hand.ok) return hand;
        return ok({
            kind: "hand-size" as const,
            is: hand.value.is,
            count: hand.value.count,
        });
    }
);

const cardTypesConditionRule: Rule<ModeCountConditionIR> = rule(
    "mode count: graveyard card types",
    (span, ctx) => {
        const tally = graveyardCardTypesRule.run(span, ctx);
        return tally.ok
            ? ok({
                  kind: "graveyard-card-types" as const,
                  atLeast: tally.value,
              })
            : tally;
    }
);

const permanentCardsConditionRule: Rule<ModeCountConditionIR> = rule(
    "mode count: graveyard permanent cards",
    (span, ctx) => {
        const count = graveyardPermanentCardsRule.run(span, ctx);
        return count.ok
            ? ok({
                  kind: "graveyard-permanent-cards" as const,
                  atLeast: count.value,
              })
            : count;
    }
);

const CONDITION_AT: Record<ModeListPosition, Rule<ModeCountConditionIR>> = {
    spell: oneOf("mode count condition of a spell", [
        costPaidRule,
        controlsConditionRule,
        permanentCardsConditionRule,
    ]),
    trigger: oneOf("mode count condition of a triggered ability", [
        controlsConditionRule,
        handConditionRule,
        cardTypesConditionRule,
        permanentCardsConditionRule,
    ]),
};

const UPGRADE =
    /^[Cc]hoose one\. If (.+), (you may )?choose (both|two|one or more) instead\.$/;

/** "… as you cast this spell": when a spell's modes are chosen anyway. */
const AS_YOU_CAST = / as you cast this spell$/;

/**
 * The printed counts, each with or without "you may" as the corpus prints it.
 * A "may" leaves "choose one" open, so the count is a range from one; without
 * it the count is owed. "Choose any number" is refused: it admits no mode at
 * all, and an announcement must name one.
 */
function readBounds(
    count: string,
    may: boolean,
    modeCount: number
): { readonly min: number; readonly max: number } | null {
    if (count === "both" && modeCount === 2)
        return { min: may ? 1 : 2, max: 2 };
    if (count === "two" && may && modeCount > 2) return { min: 1, max: 2 };
    if (count === "one or more" && !may) return { min: 1, max: modeCount };
    return null;
}

/** The rule for a list of `modeCount` modes printed at `position`. */
export function modeCountUpgradeRule(
    position: ModeListPosition,
    modeCount: number
): Rule<ModeCountUpgradeIR> {
    return rule(MODE_COUNT_UPGRADE, (span, ctx: RuleContext) => {
        const match = span.match(UPGRADE);
        if (match === null)
            return fail("not a condition on the number of modes", span);
        const bounds = readBounds(match[3]!, match[2] !== undefined, modeCount);
        if (bounds === null)
            return fail(
                `"${match[2] ?? ""}choose ${match[3]}" is no count of ${modeCount} modes this grammar reads`,
                span
            );
        const condition = CONDITION_AT[position].run(
            position === "spell"
                ? match[1]!.replace(AS_YOU_CAST, "")
                : match[1]!,
            ctx
        );
        if (!condition.ok) return condition;
        return ok({ condition: condition.value, ...bounds });
    });
}
