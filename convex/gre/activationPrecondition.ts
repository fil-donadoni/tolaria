import { splitSecondSpellOnStack } from "../cards/abilities/splitSecond";
import type {
    ActivatedAbility,
    PermanentView,
    TriggerStateView,
} from "../cards/types";
import { activationConditionHolds } from "./activationCondition";
import { activationCapViolation } from "./activationCap";
import { activationRestrictionViolation } from "./activationRestrictions";
import { isManaAbilityForRules } from "./constants";
import { exhaustGateOpen } from "./exhaust";
import { sectionAbilityGateOpen } from "../cards/abilities/activatedSectionGate";
import { maxSpeedGateOpen } from "./speed";

/**
 * CR 602.1b / 602.5 — an activated ability's own printed restriction ("Activate only
 * if…", "Activate no more than twice each turn"), carried either as DATA
 * (`activationCondition`, an `ActivationCondition`, issue #3685) or as a
 * `canActivate` closure on the definition. Returns the rejection message, or
 * `null` when the ability carries neither or every one it carries currently
 * holds — both must hold when an ability carries both.
 *
 * The ONE authority the activation mutations (`gre/activation.ts`,
 * `game.ts`), the Bot (`enumerateAbilityMoves` in `gre/moves.ts`,
 * `hasFlexibleActivation` in `gre/evaluate.ts`) and the client affordance
 * (`getStackAbilities` and its siblings in `src/lib/card-utils.ts`) all read —
 * the `loyaltyActivationViolation` / `classLevelActivationViolation` shape, so
 * the enumerator can never offer an activation the server rejects, nor refuse
 * one the server would accept (issue #3441: before this, both Bot sites skipped
 * EVERY ability carrying a closure, and 21 shipped abilities were unreachable).
 *
 * It also answers CR 602.5's OTHER half — a prohibition imposed from outside
 * the ability, by an `activation-restriction` static on the battlefield
 * (Cursed Totem, `activationRestrictionViolation`) — checked first, so every
 * one of those consumers honours it with no second gate to forget. The same
 * goes for a prohibition imposed from the stack (CR 702.61a, split second), which
 * exempts mana abilities.
 *
 * `source` is the instance exactly as the mutation resolves it, from whichever
 * zone the ability functions in (a battlefield permanent, or the graveyard
 * card of an `activateFromGraveyard` ability); `state` is the live game state.
 */
export function activationPreconditionViolation(
    state: TriggerStateView,
    source: PermanentView,
    ability: Pick<
        ActivatedAbility,
        | "canActivate"
        | "activationCondition"
        | "activatableOnlyWhileAttached"
        | "requiresMaxSpeed"
        | "maxActivationsPerTurn"
        | "oncePerTurn"
        | "id"
        | "exhaust"
        | "functionsAtStationCharge"
        | "functionsWhileSolved"
        | "activateFromGraveyard"
        | "useStack"
        | "manaProduced"
        | "manaChoices"
        | "manaColorSource"
        | "getManaChoices"
        | "effects"
    > &
        Partial<Pick<ActivatedAbility, "cost">>
): string | null {
    const isManaAbility = isManaAbilityForRules(ability);
    if (!isManaAbility && splitSecondSpellOnStack(state)) {
        return "Players can't activate abilities that aren't mana abilities while a spell with split second is on the stack.";
    }
    const restricted = activationRestrictionViolation(
        state,
        source.id,
        isManaAbility,
        source
    );
    if (restricted !== null) return restricted;
    // CR 702.151a — "Activate only if this permanent is attached to a creature".
    if (
        ability.activatableOnlyWhileAttached === true &&
        source.attachedTo === undefined
    ) {
        return "Ability cannot be activated right now";
    }
    // CR 702.178a — "Max speed — <ability>": the ability exists only while
    // "your" speed is 4 (`maxSpeedGateOpen`).
    if (!maxSpeedGateOpen(ability, source, state.players)) {
        return "Ability cannot be activated right now";
    }
    // CR 602.5 / 602.5b — the per-turn cap ("Activate only once each turn",
    // "Activate no more than twice each turn"), read through the one cap
    // reader off the source's own tally of THIS ability, before the activation
    // records it.
    const capped = activationCapViolation(ability, source.activationsThisTurn);
    if (capped !== null) return capped;
    // CR 702.177a — an exhaust ability is activated only once.
    if (!exhaustGateOpen(ability, source)) {
        return "Activate only once";
    }
    // CR 722.2a (issue #10528) — an ability printed in a `{N+}` striation
    // exists only at N or more charge counters; CR 702.169d — one printed after
    // a Case's "Solved —" is activated only while the Case is solved.
    if (!sectionAbilityGateOpen(ability, source)) {
        return "Ability cannot be activated right now";
    }
    if (
        ability.activationCondition !== undefined &&
        !activationConditionHolds(state, source, ability.activationCondition)
    ) {
        return "Ability cannot be activated right now";
    }
    if (ability.canActivate === undefined) return null;
    return ability.canActivate(source, state)
        ? null
        : "Ability cannot be activated right now";
}

/** The activation-time grammar and its evaluator live in the leaf
 *  `./activationCondition` (read by the mana-tap sites in `constants.ts` too);
 *  re-exported so every existing import site is unaffected. */
export {
    activationConditionErrors,
    activationConditionHolds,
    playerConditionHolds,
    typeLineMatcher,
} from "./activationCondition";
