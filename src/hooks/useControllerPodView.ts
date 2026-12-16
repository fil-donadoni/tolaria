import { useContext } from "react";
import { useBotThinking } from "./useBotThinking";
import { useGameContext } from "./useGameContext";
import { MinimizedChoiceContext } from "./useMinimizedChoice";
import type { ControllerState } from "./useControllerActions";
import { controllerPodView, type PodView } from "~/lib/controller-pod-view";
import { passDestination } from "~/lib/pass-destination";
import { pendingChoiceSourceLabel } from "~/lib/pending-choice-labels";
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
        extraCombatOwed,
        turnControl,
        allPlayers,
    } = useGameContext();
    const minimized = useContext(MinimizedChoiceContext);
    const botThinking = useBotThinking();

    const choice = pendingChoices?.[0];
    // `mulligan-bottom` is asked inside the opening-hand scene, which never
    // collapses.
    const isCollapsed =
        !!minimized?.isMinimized &&
        choice?.playerId === playerId &&
        choice.kind !== "mulligan-bottom";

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
            isCollapsed && choice && minimized
                ? {
                      label: pendingChoiceSourceLabel(choice),
                      restore: minimized.restore,
                  }
                : undefined,
        botThinking,
        turnControl: turnControl
            ? {
                  kind: turnControl.kind,
                  text: turnControlText(turnControl, allPlayers),
              }
            : undefined,
    });
}
