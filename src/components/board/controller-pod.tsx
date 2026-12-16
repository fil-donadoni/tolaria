import { useState } from "react";
import { useGameContext } from "~/hooks/useGameContext";
import { useControllerActionsSource } from "~/hooks/controllerActionsContext";
import { useControllerPodHeight } from "~/hooks/useControllerPodHeight";
import { useControllerPodView } from "~/hooks/useControllerPodView";
import { buttonVariants } from "~/components/ui/button";
import { V4_PLATE } from "~/lib/board-chrome-v4";
import { CONTROLLER_POD_WIDTH } from "~/lib/board-layout";
import { selectCommandSlots } from "~/lib/controller-action-slots";
import ControllerPodActionList from "./controller-pod-action-list";
import ControllerPodBand from "./controller-pod-band";
import ControllerPodPhaseLine from "./controller-pod-phase-line";
import ControllerPodCommandRow from "./controller-pod-command-row";
import { useSkipPhasePreferences } from "~/hooks/useSkipPhasePreferences";
import { countActiveStops } from "~/lib/phase-stop-count";
import ControllerPhasePanel from "./controller-phase-panel";
import HotkeysLegend from "./hotkeys-legend";
import PauseMenuButton from "./pause-menu-button";
import AttackAllConfirmDialog from "./attack-all-confirm-dialog";
import ManaLossConfirmDialog from "./mana-loss-confirm-dialog";
import BugReportButton from "../bug-report/bug-report-button";

/** The desktop controller pod (#331, layout of PRD #11621 § D): one surface
 *  docked to the board's right edge, above the viewer's piles. Three lines of
 *  fixed height — a status band saying what the game waits for, the phase
 *  line, the action row — so the box is the same size in all four states of
 *  `controllerPodView` and nothing anchored to it ever jumps. Pressing the
 *  phase opens the stop panel. It dispatches the SAME mutations as every
 *  controller layout (`useControllerActions`) — view-layer only; the keyboard
 *  shortcuts are wired in that hook. */
export default function ControllerPod({
    onOpenMenu,
}: {
    onOpenMenu: () => void;
}) {
    const { phase, turn, activePlayerId, playerId } = useGameContext();
    const { prefs } = useSkipPhasePreferences();
    // Injected descriptor source (#2167): defaults to `useControllerActions`
    // absent a provider. One call, at a stable position — the pod is the ONE
    // controller layout `controller.tsx` mounted this render.
    const useControllerState = useControllerActionsSource();
    const controller = useControllerState();
    const { cue, actions, attackAllConfirm, manaLossConfirm, hotkeyScope } =
        controller;
    const view = useControllerPodView(controller);
    // The Manual Board has no priority: there is nothing for a status band to
    // say, and its eight unchanging verbs need the plain list.
    const isManual = hotkeyScope === "manual";
    const [expanded, setExpanded] = useState(false);
    // Publishes the pod's height so the desktop stack panel anchors above it
    // (issue #6970).
    const podRef = useControllerPodHeight<HTMLDivElement>();

    return (
        // Right edge, above the viewer's bottom-right piles (variant H). It sits
        // below the center-right stack slot and never overlaps it. `bottom-32`
        // clears the pile row height in the corner.
        <div
            data-controller-pod
            data-cue={cue}
            data-mode={view.mode}
            data-tone={view.tone}
            ref={podRef}
            // v4 (ADR 0103 §5, issue #2727): a HAIRLINE plate, not a heavy
            // rounded box with a seat-coloured frame: the colour lives in the
            // status band. The pod is a panel, not a control, so it genuinely
            // takes the decorative `--hairline` pair; the BUTTONS inside it do
            // not (round-2 review).
            // Width from the ONE constant the board's right gutter reserves
            // (issue #9835), so no permanent hides under the pod (#334).
            style={{ width: CONTROLLER_POD_WIDTH }}
            className={`fixed bottom-32 right-4 z-hud flex flex-col ${V4_PLATE} shadow-2xl`}
        >
            {!isManual && <ControllerPodBand view={view} />}
            <ControllerPodPhaseLine
                phase={phase}
                turn={turn}
                isMyTurn={activePlayerId === playerId}
                expanded={expanded}
                onToggle={() => setExpanded((v) => !v)}
                stopCount={countActiveStops(prefs)}
                services={
                    <>
                        <BugReportButton
                            className={buttonVariants({
                                variant: "ghost",
                                size: "icon-large",
                            })}
                            iconClassName="size-5"
                        />
                        <HotkeysLegend scope={hotkeyScope} />
                        <PauseMenuButton onOpen={onOpenMenu} />
                    </>
                }
            />
            {isManual ? (
                <div className="px-3 pb-3">
                    <ControllerPodActionList
                        actions={actions}
                        slots={selectCommandSlots(actions)}
                    />
                </div>
            ) : (
                <ControllerPodCommandRow view={view} />
            )}

            {expanded && (
                <ControllerPhasePanel
                    insidePod
                    onClose={() => setExpanded(false)}
                />
            )}

            <AttackAllConfirmDialog confirm={attackAllConfirm} />
            <ManaLossConfirmDialog confirm={manaLossConfirm} />
        </div>
    );
}
