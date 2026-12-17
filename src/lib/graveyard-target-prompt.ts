import type { PendingTarget } from "~/types/game";
import { describeTargetRequest } from "~/lib/target-request";
import type { TargetSource } from "~/lib/target-source";

/** What the graveyard target picker says and offers (CR 601.2c / 602.2b /
 *  603.3d). Pure: the dialog only wires the two answers to their mutations. */
export type GraveyardTargetPrompt = {
    title: string;
    subtitle: string;
    /** "1 of 2"; absent when a single pick answers. */
    counter?: string;
    /** Answered by `cancelTarget`; absent when the choice is forced. */
    cancelLabel?: string;
    /** Answered by `confirmTargets`; absent when the last pick commits. */
    confirm?: { label: string; enabled: boolean };
};

const NO_TARGET = "Choose no target";

export function graveyardTargetPrompt(
    pending: PendingTarget,
    source: TargetSource,
    /** Whether any legal card is still unpicked. */
    canPick: boolean
): GraveyardTargetPrompt {
    const { count } = pending;
    const picked = pending.selected.length;
    const { min, max } =
        typeof count === "number" ? { min: count, max: count } : count;
    const isTrigger = pending.kind === "trigger";
    const request = describeTargetRequest(pending);

    let ask = request.hint;
    // The stock line of a ranged count already satisfied at zero picks says
    // "add more targets".
    if (min === 0 && picked === 0)
        ask =
            max === 1
                ? `${describeTargetRequest({ ...pending, count: 1 }).hint}, or none`
                : `select ${max === undefined ? "any number of" : `up to ${max}`} targets`;
    const title = source.abilityText ?? source.cardName;
    const subtitle = source.abilityText
        ? `${source.cardName}: ${ask}`
        : ask[0].toUpperCase() + ask.slice(1);

    // Cancelling a TRIGGER's selection declines its target (CR 603.3d), so it
    // is offered only as that, and only where the rules allow it. Short of the
    // minimum with no card left to pick, it is the one way out.
    const cancelLabel = !isTrigger
        ? request.cancelLabel
        : min === 0 || (!canPick && picked < min)
          ? NO_TARGET
          : undefined;

    const isRanged = min !== max;
    const confirm = !isRanged
        ? undefined
        : isTrigger
          ? // Zero picks are "Choose no target"; a lone pick commits itself.
            max === 1
              ? undefined
              : { label: "Done", enabled: picked > 0 && request.done.enabled }
          : {
                label: picked === 0 && min === 0 ? NO_TARGET : "Done",
                enabled: request.done.enabled,
            };

    return {
        title,
        subtitle,
        counter: max === 1 ? undefined : request.progress,
        cancelLabel,
        confirm,
    };
}
