/**
 * CR 601.2f — the pricings the Bot's cast enumerator plans a tap payment
 * under, when the spell's own self reduction is conditional on its targets
 * ("This spell costs {2} less to cast if it targets a blue spell").
 *
 * At the real commit targets are announced (CR 601.2c) before the total cost
 * is determined, but the enumerator prices a cast BEFORE it picks targets,
 * so a target-conditional reduction has two possible totals. Priced
 * once, without targets, the reduction is granted whenever ANY such object can
 * be targeted — and then neither answer alone is right: the reduced plan
 * is short for a target that does not earn the reduction, and a plan priced
 * without the reduction (no such object anywhere) used to be filtered as if
 * it had been reduced, so the cast was never offered at all (issue #10514).
 *
 * Each pricing names the answer its plan was priced for; the enumerator keeps
 * only the target tuples that give the same answer, so every tuple is offered
 * at exactly the total the commit charges for it.
 */

import type { CardDefinition, TargetSelection } from "../cards/types";
import type { CostModifiers } from "./state/declarations";
import {
    anyTargetAmong,
    getCostModifiers,
    objectsMeetingTargetCondition,
    targetConditionMet,
    type CardInstanceState,
    type GameState,
} from "./state";

export interface CostPricing {
    /** The modifiers the tap plan folds in; `undefined` = none (the
     *  Phyrexian carve-out). */
    readonly modifiers: CostModifiers | undefined;
    /** Set when this pricing assumed an answer to the reduction's target
     *  condition: only a target tuple giving the same answer may ride it. */
    readonly earnsReduction?: {
        readonly earned: boolean;
        /** Does a target tuple meet the condition? The same objects the commit
         *  prices the cast against. */
        readonly earnedBy: (targets: ReadonlyArray<TargetSelection>) => boolean;
    };
}

export function targetConditionalCostPricings(
    state: GameState,
    card: CardInstanceState,
    announcerId: string,
    def: CardDefinition | null | undefined,
    costModifiers: CostModifiers | undefined
): readonly CostPricing[] {
    const condition = def?.selfCostReduction?.ifTargets;
    if (condition === undefined || costModifiers === undefined)
        return [{ modifiers: costModifiers }];
    const objects = objectsMeetingTargetCondition(
        state,
        condition,
        announcerId
    );
    const earnedBy = (targets: ReadonlyArray<TargetSelection>) =>
        anyTargetAmong(targets, objects);
    // Priced without targets, the reduction is granted iff the caster can
    // choose such an object for this spell. Not granted: every tuple pays the full
    // cost, and that is the plan the modifiers already price.
    if (
        !targetConditionMet(
            state,
            card,
            def!,
            condition,
            announcerId,
            undefined
        )
    )
        return [
            {
                modifiers: costModifiers,
                earnsReduction: { earned: false, earnedBy },
            },
        ];
    // Granted: the reduced plan for the tuples that earn it, and the full
    // plan — the modifiers recomputed against an announcement naming no
    // such object — for the ones that do not. Reduced first, so the
    // combination cap truncates the dearer line.
    return [
        {
            modifiers: costModifiers,
            earnsReduction: { earned: true, earnedBy },
        },
        {
            modifiers: getCostModifiers(
                state,
                card,
                "spell",
                undefined,
                announcerId,
                []
            ),
            earnsReduction: { earned: false, earnedBy },
        },
    ];
}
