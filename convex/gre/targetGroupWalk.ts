// The multi-group target walk (CR 601.2c — Fumarole) shared by every site that
// answers a `PendingTarget`: `game.ts`'s `advanceTargetGroupOrFinalize` (the
// human/mutation path) and `applyRaisedTargetFinalization` (also the Bot's
// in-tree `submit-target`), so a raised selection with queued groups (a copy
// retarget of a multi-group spell, CR 707.10c) is walked identically by both.

import type { GameState, PendingTarget } from "./state";
import { PENDING_TARGET_FILTER_KEYS } from "./state";
import type { TargetRequirement, TargetSelection } from "../cards/types";
import {
    forcedTriggerGroupAnswer,
    pendingTargetFiltersFromRequirement,
    triggerTargetLegality,
} from "./rules";
import { resolveTargetCount } from "./activation";
import {
    priorTargetsOfSameModeInstance,
    recordModeTargetGroup,
} from "./modeSelection";
import { refreshRequiredTargetChoiceIds } from "./targetChoiceRequirements";
import { pendingTargetCountMaxReached } from "./pendingTargetOrigin";
import { findPermanent } from "./lookup";
import { targetsAnnounceableTogether } from "./targetFilters";

/** Loads the next INDEPENDENT target group of a multi-group spell (CR 601.2c —
 *  Fumarole) into `pt` in place: clears every group-specific filter field and
 *  re-derives them from `req`, resetting `selected` for the fresh group. The
 *  primary group's build in `announceCast` is the single-group analogue; both
 *  derive their filters from `pendingTargetFiltersFromRequirement`. */
export function applyRequirementToPendingTarget(
    state: GameState,
    pt: PendingTarget,
    req: TargetRequirement,
    chosenX: number | undefined,
    priorTargets: readonly TargetSelection[],
    /** CR 603.3d — a trigger's source power, for a `"sourcePower"` bound. */
    sourcePower?: number
): void {
    pt.targetType = req.type;
    // CR 601.2c — a text-defined bound is read HERE, once, against the picks
    // the earlier groups made (the slots its `{ target: N }` names); the
    // stored number is what the rest of the cast reads, never the board again.
    pt.count = resolveTargetCount(req.count, chosenX, {
        state,
        controllerId: pt.playerId,
        sourceInstanceId: pt.cardInstanceId,
        priorTargets,
    });
    pt.selected = [];
    // Clear every optional filter so a prior group's constraint never leaks,
    // then re-apply from the shared builder. The key set is COMPILE-FORCED —
    // `PENDING_TARGET_FILTER_KEYS` (`gre/state.ts`, ADR 0068 / issue #1956)
    // fails `tsc` the moment a registry filter that lands on `PendingTarget`
    // is missing from it. This used to be a hand-written run of assignments,
    // which is a fail-OPEN shape — a filter added to the registry but
    // forgotten here silently leaks the previous group's constraint into the
    // next one (Fumarole's creature-then-land walk), and ten permanent-kind
    // filters had already drifted out of it.
    const keyList = Object.keys(PENDING_TARGET_FILTER_KEYS);
    for (let i = 0; i < keyList.length; i++) {
        const key = keyList[i];
        (pt as Record<string, unknown>)[key] = undefined;
    }
    pt.zone = undefined;
    // CR 601.2d — the budget belongs to the group that declared it: park the
    // finished group's split (and its target count) before the active-group
    // fields clear, for `finalizeDivideAmounts` to slice on.
    if (pt.divideTotal !== undefined && !pt.dividedGroup) {
        pt.dividedGroup = {
            total: pt.divideTotal,
            ...(pt.divideAmounts ? { amounts: pt.divideAmounts } : {}),
            count: pt.priorSelected?.length ?? 0,
        };
    }
    pt.divideTotal = undefined;
    pt.divideAmounts = undefined;
    // CR 601.2c (issue #4193) — the per-Target roles belong to the group that
    // derived them; an additional group carries none (see
    // `announcedTargetRoleFields`), so leaking the primary group's would
    // caption the wrong picks.
    pt.announcedTargetRoles = undefined;
    Object.assign(
        pt,
        pendingTargetFiltersFromRequirement(req, chosenX, sourcePower)
    );
}

/** CR 115.3 "another target" (issue #3236) — lowers a group's
 *  `excludePriorTargets` directive into the registered `excludeInstanceIds`
 *  filter, naming every permanent or graveyard card an EARLIER group already
 *  chose. Returns the
 *  requirement untouched when the directive is absent. */
export function excludingPriorTargets(
    req: TargetRequirement,
    prior: readonly TargetSelection[]
): TargetRequirement {
    if (!req.excludePriorTargets) return req;
    const priorIds = prior
        .filter((t) => t.type === "permanent" || t.type === "graveyard-card")
        .map((t) => t.id);
    if (priorIds.length === 0) return req;
    return {
        ...req,
        excludeInstanceIds: (req.excludeInstanceIds ?? []).concat(priorIds),
    };
}

/** CR 601.2c + CR 404.1 (issue #2912) — lowers a group's
 *  `zoneOwnerOfPriorPlayerTarget` directive into the registered `zoneOwnerId`
 *  filter, naming the player an EARLIER group announced ("target artifact
 *  cards from target player's graveyard"). Returns the requirement untouched
 *  when the directive is absent. With no player among the earlier picks (the
 *  announcement dropped it) the filter is set to a handle no player has, so
 *  the group fails CLOSED rather than offering every graveyard. */
export function zoneOwnedByPriorPlayerTarget(
    req: TargetRequirement,
    prior: readonly TargetSelection[],
    state?: GameState
): TargetRequirement {
    if (req.zoneOwnerOfPriorPermanentController) {
        // CR 601.2c + CR 404.1 (issue #7206) — "target artifact card in THAT
        // player's graveyard": the player is the controller of the permanent an
        // earlier group announced. No such permanent (or no state to read its
        // controller from) fails closed.
        const perm = prior.find((t) => t.type === "permanent");
        const controller =
            perm && state ? findPermanent(state, perm.id)?.controllerId : "";
        return { ...req, zoneOwnerId: controller ?? "" };
    }
    if (!req.zoneOwnerOfPriorPlayerTarget) return req;
    const player = prior.find((t) => t.type === "player");
    return { ...req, zoneOwnerId: player?.id ?? "" };
}

/** CR 601.2c (issue #11230) — the player an earlier group's pick NAMES for
 *  "that player or that planeswalker's controller" (Searing Blaze): the
 *  first player pick, or the LIVE controller of the first permanent pick.
 *  `undefined` when no such pick exists or the permanent has left the
 *  battlefield. One reader for the walk's lowering, the Bot's tuple
 *  enumerator and the resolution re-check. */
export function playerNamedByPriorTarget(
    state: GameState,
    prior: readonly TargetSelection[]
): string | undefined {
    const pick = prior.find(
        (t) => t.type === "player" || t.type === "permanent"
    );
    if (!pick) return undefined;
    if (pick.type === "player") return pick.id;
    return findPermanent(state, pick.id)?.controllerId;
}

/** CR 601.2c + CR 110.2 (issue #11230) — lowers a group's
 *  `controlledByPriorTarget` directive into the registered
 *  `controlledByPlayerId` filter, naming the player an EARLIER group's pick
 *  names (`playerNamedByPriorTarget`). Returns the requirement untouched when
 *  the directive is absent. With no such player (the announcement dropped it,
 *  or the planeswalker already left) the filter is set to a handle no player
 *  has, so the group fails CLOSED rather than offering every permanent. */
export function controlledByPriorTargetPlayer(
    req: TargetRequirement,
    prior: readonly TargetSelection[],
    state: GameState
): TargetRequirement {
    if (!req.controlledByPriorTarget) return req;
    return {
        ...req,
        controlledByPlayerId: playerNamedByPriorTarget(state, prior) ?? "",
    };
}

/** CR 115.3 / 601.2c — every directive a later group reads off the earlier
 *  groups' picks, lowered into its registered filters in one pass: the single
 *  composition the walk's hand-off and the resolve-time cast slot both run. */
export function lowerPriorTargetDirectives(
    req: TargetRequirement,
    prior: readonly TargetSelection[],
    state: GameState
): TargetRequirement {
    return controlledByPriorTargetPlayer(
        zoneOwnedByPriorPlayerTarget(
            excludingPriorTargets(req, prior),
            prior,
            state
        ),
        prior,
        state
    );
}

/** After a target group's selection completes (CR 601.2c): if the spell has
 *  further INDEPENDENT groups queued, lock the current group's picks into
 *  `priorSelected` and load the next requirement, returning `"advanced"`.
 *  Returns `"exhausted"` when nothing is queued (or every queued group resolved
 *  to no targets at all), leaving `pt` for the caller to finalize.
 *
 *  CR 603.3d (issue #8475) — a TRIGGER's walk has no player to rewind: a group
 *  with no real choice is answered here (`forcedTriggerGroupAnswer`, the rule
 *  its primary group follows too), and a required group nothing can fill takes
 *  the ability off the stack, returning `"exhausted"` so finalization finds no
 *  item to write onto and chains to the next trigger of the batch. */
export function advancePendingTargetGroup(
    state: GameState,
    pt: PendingTarget
): "advanced" | "exhausted" {
    const remaining = pt.remainingRequirements;
    if (!remaining || remaining.length === 0) return "exhausted";
    const [next, ...rest] = remaining;
    // ADR 0094 — credit the finished group to its mode instance first.
    recordModeTargetGroup(pt, pt.selected.length);
    pt.priorSelected = (pt.priorSelected ?? []).concat(pt.selected);
    pt.remainingRequirements = rest.length > 0 ? rest : undefined;
    // CR 115.7d — what the next group may leave unchanged.
    pt.keepableTargetGroups = pt.keepableTargetGroups?.slice(1);
    // ADR 0094 — with several mode instances, the earlier picks a group
    // sees are its own instance's: the slots its script reads at
    // resolution.
    const instancePrior = priorTargetsOfSameModeInstance(pt, pt.priorSelected);
    const lowered = lowerPriorTargetDirectives(next, instancePrior, state);
    const trigger =
        pt.kind === "trigger"
            ? state.stack.find((s) => s.id === pt.cardInstanceId)
            : undefined;
    const triggerLegality = trigger
        ? triggerTargetLegality(state, trigger, lowered)
        : undefined;
    applyRequirementToPendingTarget(
        state,
        pt,
        triggerLegality?.effectiveReq ?? lowered,
        pt.chosenX,
        instancePrior,
        triggerLegality?.sourcePower
    );
    // CR 115.7d / ADR 0094 — a retarget, or a walk over mode instances, holds
    // each group to the number of targets it has: the spans must still cover
    // the list at resolution.
    if (
        pt.keepableTargetGroups &&
        (pt.kind === "retarget" || pt.groupModeInstances)
    ) {
        pt.count = pt.keepableTargetGroups[0]?.length ?? 0;
    }
    // CR 601.2c — one announcement, one set of targets: a requirement the
    // earlier groups left unobeyed follows the walk into this one, and the
    // ids it narrows to are this group's, not the previous group's.
    refreshRequiredTargetChoiceIds(state, pt);
    // CR 601.2c — a group whose count resolved to no targets at all (an
    // "up to X" whose X came out 0) has nothing to announce: move on
    // rather than rest on a selection no pick can enter. The announcement
    // side of the same rule is `announcedTargetCount`'s `undefined`.
    if (pendingTargetCountMaxReached(pt.count, 0)) {
        return advancePendingTargetGroup(state, pt);
    }
    if (!trigger || !triggerLegality) return "advanced";
    const forced = forcedTriggerGroupAnswer(
        triggerLegality.effectiveLegal,
        typeof pt.count === "number" ? pt.count : pt.count.min,
        typeof pt.count === "number"
            ? pt.count
            : (pt.count.max ?? Number.MAX_SAFE_INTEGER),
        pt.divideTotal !== undefined,
        targetsAnnounceableTogether(state, pt, triggerLegality.effectiveLegal)
    );
    if (forced === undefined) return "advanced";
    if (forced === "unfillable") {
        state.stack.splice(state.stack.indexOf(trigger), 1);
        pt.remainingRequirements = undefined;
        return "exhausted";
    }
    pt.selected = forced;
    return advancePendingTargetGroup(state, pt);
}
