import { useContext } from "react";
import { useBotThinking } from "./useBotThinking";
import { useGameContext } from "./useGameContext";
import { MinimizedChoiceContext } from "./useMinimizedChoice";
import type { ControllerState } from "./useControllerActions";
import { controllerPodView, type PodView } from "~/lib/controller-pod-view";
import { isGraveyardTargetForViewer } from "~/lib/graveyard-targets";
import { passDestination } from "~/lib/pass-destination";
import { pendingChoiceSourceLabel } from "~/lib/pending-choice-labels";
import { describeTargetSource } from "~/lib/target-source";
import { turnControlText } from "~/lib/turn-control";

/** Reads the board state the desktop pod speaks for and hands it to the pure
 *  `controllerPodView` (issue #11645). */
export function useControllerPodView(controller: ControllerState): PodView {
    const {
        playerId,
        activePlayerId,
        phase,
        stackCount,
        combat,
        pendingChoices,
        pendingTarget,
        stackItems,
        extraCombatOwed,
        turnControl,
        allPlayers,
    } = useGameContext();
    const minimized = useContext(MinimizedChoiceContext);
    const localCollapse = minimized?.localCollapse;
    const botThinking = useBotThinking();

    const choice = pendingChoices?.[0];
    // `mulligan-bottom` is asked inside the opening-hand scene, which never
    // collapses.
    const isChoiceMine =
        choice?.playerId === playerId && choice.kind !== "mulligan-bottom";
    const collapsedLabel = !minimized?.isMinimized
        ? undefined
        : isChoiceMine
          ? pendingChoiceSourceLabel(choice)
          : pendingTarget && isGraveyardTargetForViewer(pendingTarget, playerId)
            ? describeTargetSource(pendingTarget, allPlayers, stackItems)
                  .cardName
            : undefined;

    return controllerPodView({
        cue: controller.cue,
        request: controller.request,
        progress: controller.requestProgress,
        detail: controller.requestDetail,
        actions: controller.actions,
        armedPass: controller.isAutoPass
            ? "turn"
            : controller.isPassUntilAction
              ? "until-action"
              : undefined,
        stackCount,
        destination: passDestination({
            phase,
            isActivePlayer: activePlayerId === playerId,
            hasAttackers: (combat?.attackerIds.length ?? 0) > 0,
            extraCombatOwed: extraCombatOwed ?? false,
        }),
        collapsedChoice:
            minimized && collapsedLabel !== undefined
                ? { label: collapsedLabel, restore: minimized.restore }
                : (localCollapse ?? undefined),
        botThinking,
        turnControl: turnControl
            ? {
                  kind: turnControl.kind,
                  text: turnControlText(turnControl, allPlayers),
              }
            : undefined,
    });
}
