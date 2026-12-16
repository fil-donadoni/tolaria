import type { PendingTarget, Player, StackItem } from "~/types/game";
import { getDefinition, tryGetDefinition } from "@convex/cards";
import { findTriggeredAbility } from "@convex/gre/copy";
import type { CardInstanceState } from "@convex/gre/state";
import { tryGetEmblemDefinition } from "@convex/cards/emblems";
import { displayCardId } from "~/lib/card-utils";
import {
    modeTargetProvenance,
    type ModeTargetProvenance,
} from "~/lib/mode-target-provenance";

/** The name of what the viewer is aiming, and the mode instance a repeated
 *  mode's group belongs to (ADR 0094). Shared by the mobile target banner and
 *  the desktop pod's band (issue #11647). */
export function describeTargetSource(
    pendingTarget: PendingTarget,
    me: Player | undefined,
    stack: StackItem[]
): { cardName: string; provenance: ModeTargetProvenance | undefined } {
    // CR 707.10c — a copy-retarget selection points at a spell copy on the
    // stack (not a card in hand); declining keeps the copy's inherited
    // targets, so the source line reads "Copy" and Cancel reads "Keep
    // targets" to convey the optionality.
    const isCopyRetarget = pendingTarget.kind === "copy-retarget";
    const cardInHand = me?.hand.find(
        (c) => c !== null && c.id === pendingTarget.cardInstanceId
    );
    // A spell cast from a graveyard or exile permission (Flashback, a Cast
    // button) is still in that zone while its targets are chosen.
    const castSource =
        pendingTarget.kind === "ability" || pendingTarget.kind === "trigger"
            ? undefined
            : (cardInHand ??
              [...(me?.graveyard ?? []), ...(me?.exile ?? [])].find(
                  (c) => c.id === pendingTarget.cardInstanceId
              ));
    // For an activated ability the source is a permanent on the battlefield,
    // not a card in hand (CR 602.1) — `cardInstanceId` is the permanent's id.
    // Resolve its name from the battlefield so the banner shows the ability's
    // source rather than the generic "spell" fallback.
    const sourcePermanent =
        pendingTarget.kind === "ability"
            ? me?.battlefield.find((c) => c.id === pendingTarget.cardInstanceId)
            : undefined;
    // A triggered ability chooses its target as it goes on the stack (CR
    // 603.3d): `cardInstanceId` is the trigger's STACK-ITEM id. Resolve its
    // source name from the stack — card registry first, then the emblem
    // registry (an emblem-sourced trigger's `card.id` is an emblem KEY absent
    // from the card registry; without this the banner read the generic
    // "spell", the confusing label that led players to Cancel Chandra's emblem
    // trigger into a 0-damage resolve).
    const triggerSource =
        pendingTarget.kind === "trigger"
            ? stack.find((s) => s.id === pendingTarget.cardInstanceId)
            : undefined;
    const triggerSourceName = triggerSource
        ? (tryGetDefinition(displayCardId(triggerSource))?.name ??
          tryGetEmblemDefinition(triggerSource.card.id)?.name)
        : undefined;
    const cardName = cardInHand
        ? getDefinition(cardInHand.card.id).name
        : sourcePermanent
          ? getDefinition(displayCardId(sourcePermanent)).name
          : (triggerSourceName ?? (isCopyRetarget ? "Copy" : "spell"));
    // ADR 0094 (issue #2264) — with several mode instances announced, name
    // the instance this target group belongs to, so a repeated mode's groups
    // are not picked blind.
    const provenance = modeTargetProvenance(
        pendingTarget,
        sourcePermanent
            ? getDefinition(
                  displayCardId(sourcePermanent)
              ).activatedAbilities?.find(
                  (a) => a.id === pendingTarget.abilityId
              )?.modes
            : castSource
              ? getDefinition(castSource.card.id).modes
              : triggerSource?.triggeredAbilityId
                ? findTriggeredAbility(
                      triggerSource as unknown as CardInstanceState,
                      triggerSource.triggeredAbilityId
                  )?.modes
                : undefined
    );
    return { cardName, provenance };
}
