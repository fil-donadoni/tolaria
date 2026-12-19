import type { ActivatedAbility } from "../cards/types";

/** The two spellings of a per-turn activation cap on an activated ability. */
export type ActivationCapFields = Pick<
    ActivatedAbility,
    "oncePerTurn" | "maxActivationsPerTurn"
>;

/** CR 602.5 / 602.5b — the per-turn activation cap of one ability on one
 *  source: "Activate only once each turn" (`oncePerTurn`, a cap of 1) or
 *  "Activate no more than N times each turn" (`maxActivationsPerTurn`).
 *  `undefined` = uncapped.
 *
 *  The ONE reader of both fields: no consumer reads either directly, so the
 *  two spellings can never be weighed differently by two gates. Declaring both
 *  on one ability is refused catalogue-wide (`activationCapShapeViolation`). */
export function activationCap(
    ability: ActivationCapFields
): number | undefined {
    if (ability.oncePerTurn === true) return 1;
    return ability.maxActivationsPerTurn;
}

/** CR 602.5 — the refusal for an activation that would exceed the ability's
 *  per-turn cap, read off the source's own tally of THIS ability
 *  (`CardInstanceState.activationsThisTurn`, recorded at commit and reset at
 *  the turn boundary), BEFORE the activation records itself. `null` = within
 *  the cap. An absent tally is zero activations: the engine writes it on the
 *  first one. */
export function activationCapViolation(
    ability: ActivationCapFields & Pick<ActivatedAbility, "id">,
    activationsThisTurn: Readonly<Record<string, number>> | undefined
): string | null {
    const cap = activationCap(ability);
    if (cap === undefined) return null;
    if ((activationsThisTurn?.[ability.id] ?? 0) < cap) return null;
    return cap === 1
        ? "Activate only once each turn"
        : `Activate no more than ${cap} times each turn`;
}

/** A malformed cap declaration, or `null`: both spellings on one ability, or a
 *  numeric cap that is not an integer of at least 2 (a cap of 1 is spelled
 *  `oncePerTurn`, so each cap has exactly one spelling). Enforced over the
 *  whole catalogue by `activationCap.catalogue.test.ts`. */
export function activationCapShapeViolation(
    ability: ActivationCapFields
): string | null {
    const max = ability.maxActivationsPerTurn;
    if (max === undefined) return null;
    if (ability.oncePerTurn !== undefined) {
        return "declares both oncePerTurn and maxActivationsPerTurn";
    }
    if (!Number.isInteger(max) || max < 2) {
        return `maxActivationsPerTurn ${max} is not an integer of at least 2 (a cap of 1 is oncePerTurn)`;
    }
    return null;
}
