import type { ControllerCue } from "~/hooks/useControllerActions";
import { CONTROLLER_CUE_COPY } from "~/lib/controller-cue-copy";
import {
    CONTROLLER_POD_TONE_BAND,
    CONTROLLER_POD_TONE_DOT,
    type ControllerPodTone,
} from "~/lib/controller-pod-tone";

/** The pod's at-a-glance priority cue (#331): the band — a coloured dot +
 *  plain-language label — for one of the four mutually exclusive controller
 *  states. Its colour is the pod tone (issue #11686): grey while waiting,
 *  green on the player's go, amber only when the game is blocked on them.
 *  Only the player's own go pulses, and only the dot: a pulsing label dips
 *  below the text contrast floor mid-cycle (axe `color-contrast`). */
export default function ControllerCueBadge({
    cue,
    tone,
}: {
    cue: ControllerCue;
    tone: ControllerPodTone;
}) {
    return (
        <div
            role="status"
            aria-live="polite"
            data-cue={cue}
            data-tone={tone}
            className={`flex items-center gap-1.5 rounded-sm border-l-2 px-2 py-1 text-[10px] font-semibold uppercase tracking-wide ${CONTROLLER_POD_TONE_BAND[tone]}`}
        >
            <span
                className={`h-2 w-2 shrink-0 rounded-full ${CONTROLLER_POD_TONE_DOT[tone]} ${
                    cue === "mine" ? "animate-pulse" : ""
                }`}
                aria-hidden
            />
            {CONTROLLER_CUE_COPY[cue].label}
        </div>
    );
}
