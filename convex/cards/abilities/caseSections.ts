// Case cards (CR 720) and the "solved" keyword ability (CR 702.169), expanded
// at the `getDefinition` seam the way Class level bars (`classLevels.ts`) and
// station symbols (`station.ts`) are: the two sections of the text box are DATA
// on the definition (`CardDefinition.caseSections`), so a second Case is a card
// edit and no engine change.
//
// CR 720.3a: "To solve — [Condition]" means "At the beginning of your end step,
//   if [condition] and this Case is not solved, this Case becomes solved."
// CR 720.3b: solved is a designation. A solved permanent stays solved until it
//   leaves the battlefield; it is neither an ability nor a copiable value.
//   Hence `CardInstanceState.solved`, a plain flag that `applyCopy` never
//   writes and every departure clears.
// CR 702.169b/c/d: "Solved — [ability]" is a static ability that applies "as
//   long as this Case is solved", a triggered one that "triggers only if this
//   Case is solved", or an activated one: "activate only if this Case is
//   solved".
// CR 720.3c and the abilities printed above "To solve" need no code: they are
//   declared on the definition like any other card's.
//
// The first two kinds go through the gates every section layout shares
// (`sectionGates.ts`). An activated ability carries the declarative
// `functionsWhileSolved` instead of a `canActivate` closure, which the Bot's
// enumerator cannot read; `sectionAbilityGateOpen` reads it.

import type {
    ActivatedAbility,
    AuthoredTriggerDescriptor,
    CaseToSolveDefinition,
    ExpandedCardDefinition,
    PermanentView,
} from "../types";
import {
    gateSectionReplacement,
    gateSectionStatic,
    gateSectionTrigger,
} from "./sectionGates";

/** The id of the triggered ability "To solve" stands for, on every Case. */
export const TO_SOLVE_ABILITY_ID = "to-solve";

/** CR 720.3b — whether `permanent` has the solved designation. */
export function isSolved(permanent: Pick<PermanentView, "solved">): boolean {
    return permanent.solved === true;
}

/** CR 702.169d — whether `ability` may be activated as far as its "Solved"
 *  section goes. True for an ability printed anywhere else. */
export function solvedGateOpen(
    ability: Pick<ActivatedAbility, "functionsWhileSolved">,
    source: Pick<PermanentView, "solved">
): boolean {
    return ability.functionsWhileSolved !== true || isSolved(source);
}

/** CR 720.3a — the triggered ability "To solve — [Condition]" stands for. The
 *  condition is an intervening "if" (CR 603.4), so it is read again on
 *  resolution; "this Case is not solved" is the section gate
 *  `expandCaseSections` puts on it, and needs no second read because solving a
 *  solved Case changes nothing. */
export function toSolveTriggerDescriptor(
    toSolve: Pick<CaseToSolveDefinition, "oracleText" | "condition">
): AuthoredTriggerDescriptor {
    return {
        id: TO_SOLVE_ABILITY_ID,
        oracleText: toSolve.oracleText,
        head: { kind: "phase", phase: "END_STEP", scope: "your" },
        condition: toSolve.condition,
        effects: [{ op: "becomeSolved", target: { ref: "$source" } }],
    };
}

/** CR 720.3 — expand `caseSections` into the abilities it stands for: the "To
 *  solve" trigger, live while the Case is unsolved, and every ability of the
 *  "Solved" section, live while it is solved. A no-op for every other card.
 *  Pure; idempotent on the "To solve" ability's id, because token copies
 *  re-enter the same seam. */
export function expandCaseSections(
    def: ExpandedCardDefinition
): ExpandedCardDefinition {
    const sections = def.caseSections;
    if (!sections) return def;
    const triggered = def.triggeredAbilities ?? [];
    if (triggered.some((t) => t.id === TO_SOLVE_ABILITY_ID)) return def;
    const { toSolve, solved } = sections;
    if (toSolve.ability === undefined)
        throw new Error(
            `${def.name}: expandCaseSections ran before the "To solve" trigger was rebuilt`
        );
    const replacements = (solved.replacementEffects ?? []).map((effect) =>
        gateSectionReplacement(effect, isSolved)
    );
    return {
        ...def,
        triggeredAbilities: triggered.concat(
            gateSectionTrigger(toSolve.ability, (self) => !isSolved(self)),
            (solved.triggeredAbilities ?? []).map((ability) =>
                gateSectionTrigger(ability, isSolved)
            )
        ),
        activatedAbilities: (def.activatedAbilities ?? []).concat(
            (solved.activatedAbilities ?? []).map((ability) => ({
                ...ability,
                functionsWhileSolved: true as const,
            }))
        ),
        staticEffects: (def.staticEffects ?? []).concat(
            (solved.staticEffects ?? []).map((effect) =>
                gateSectionStatic(effect, isSolved)
            )
        ),
        ...(replacements.length > 0
            ? {
                  replacementEffects: (def.replacementEffects ?? []).concat(
                      replacements
                  ),
              }
            : {}),
    };
}
