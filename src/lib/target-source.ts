import type {
    CardInstance,
    PendingTarget,
    Player,
    StackItem,
} from "~/types/game";
import { getDefinition, tryGetDefinition } from "@convex/cards";
import { findTriggeredAbility } from "@convex/gre/copy";
import type { CardInstanceState } from "@convex/gre/state";
import { tryGetEmblemDefinition } from "@convex/cards/emblems";
import { displayCardId, getStackAbilityOracleText } from "~/lib/card-utils";
import {
    modeTargetProvenance,
    type ModeTargetProvenance,
} from "~/lib/mode-target-provenance";

/** The card `id` names, in whatever zone of whichever player the viewer can
 *  see it: a spell keeps its zone while its targets are chosen (a hand, a
 *  graveyard, an exile, the top of a library), and an activated ability's
 *  source may be a permanent or a card in hand or graveyard (CR 602.1). */
function findVisibleCard(
    players: readonly Player[],
    id: string
): CardInstance | undefined {
    for (const p of players) {
        const library = Array.isArray(p.library)
            ? p.library
            : (p.library.known ?? []).map((k) => k.card);
        const found = [
            ...p.battlefield,
            ...p.hand,
            ...p.graveyard,
            ...p.exile,
            ...library,
        ].find((c) => c?.id === id);
        if (found) return found;
    }
    return undefined;
}

export type TargetSource = {
    cardName: string;
    /** The Oracle text of the ability being aimed; `null` for a spell. */
    abilityText: string | null;
    /** The mode instance a repeated mode's group belongs to (ADR 0094). */
    provenance: ModeTargetProvenance | undefined;
};

/** What the viewer is aiming. Shared by the mobile target banner, the
 *  desktop pod's band (issue #11647) and the graveyard target picker. */
export function describeTargetSource(
    pendingTarget: PendingTarget,
    players: readonly Player[],
    stack: readonly StackItem[]
): TargetSource {
    const { kind, cardInstanceId, abilityId } = pendingTarget;
    // A trigger chooses its target as it goes on the stack (CR 603.3d) and a
    // retarget re-points a spell already there (CR 115.7): both name a STACK
    // item. Everything else names a card.
    const stackSource =
        kind === "trigger" || kind === "retarget"
            ? stack.find((s) => s.id === cardInstanceId)
            : undefined;
    const cardSource =
        kind === "trigger" || kind === "retarget" || kind === "copy-retarget"
            ? undefined
            : findVisibleCard(players, cardInstanceId);

    // An emblem-sourced trigger's `card.id` is an emblem KEY, absent from the
    // card registry.
    const stackSourceName = stackSource
        ? (tryGetDefinition(displayCardId(stackSource))?.name ??
          tryGetEmblemDefinition(stackSource.card.id)?.name)
        : undefined;
    // CR 707.10c — a copy-retarget points at a spell copy: the line reads
    // "Copy", and its Cancel "Keep targets".
    const cardName = cardSource
        ? getDefinition(displayCardId(cardSource)).name
        : (stackSourceName ?? (kind === "copy-retarget" ? "Copy" : "spell"));

    const abilityText =
        kind === "trigger" && stackSource
            ? getStackAbilityOracleText(stackSource)
            : kind === "ability" && cardSource
              ? getStackAbilityOracleText({
                    ...cardSource,
                    card: { id: displayCardId(cardSource) },
                    abilityId,
                    grantedSourceCardId: pendingTarget.grantedSourceCardId,
                    grantedAbilityOrigin: pendingTarget.grantedAbilityOrigin,
                })
              : null;

    // ADR 0094 (issue #2264) — with several mode instances announced, name
    // the instance this target group belongs to, so a repeated mode's groups
    // are not picked blind.
    const sourceDefinition = cardSource
        ? getDefinition(displayCardId(cardSource))
        : undefined;
    const provenance = modeTargetProvenance(
        pendingTarget,
        kind === "ability"
            ? sourceDefinition?.activatedAbilities?.find(
                  (a) => a.id === abilityId
              )?.modes
            : kind === "trigger"
              ? stackSource?.triggeredAbilityId
                  ? findTriggeredAbility(
                        stackSource as unknown as CardInstanceState,
                        stackSource.triggeredAbilityId
                    )?.modes
                  : undefined
              : sourceDefinition?.modes
    );
    return { cardName, abilityText, provenance };
}
