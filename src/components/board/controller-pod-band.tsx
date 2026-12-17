import type { PodView } from "~/lib/controller-pod-view";
import {
    CONTROLLER_POD_TONE_BAND,
    CONTROLLER_POD_TONE_BAND_OVERLAY,
    CONTROLLER_POD_TONE_DOT,
} from "~/lib/controller-pod-tone";

/** The pod's status band (issue #11645): what the game is waiting for, in one
 *  place — an eyebrow, the message, and a request's progress. Its height is
 *  fixed for a two-line message, so no state resizes the pod. The colour is
 *  the pod tone's (issue #11686). */
export default function ControllerPodBand({
    view,
    overlay = false,
}: {
    view: PodView;
    /** Phone layouts (issue #11646): floats free of the layout, so it rounds
     *  on every corner, carries its own shadow and an opaque base under the
     *  tint (issue #13211). */
    overlay?: boolean;
}) {
    const { mode, tone, eyebrow, message, progress } = view;
    return (
        <div
            role="status"
            aria-live="polite"
            data-controller-pod-band
            data-mode={mode}
            data-tone={tone}
            className={`flex h-18 shrink-0 flex-col justify-center gap-0.5 border-l-4 px-3 ${
                overlay ? "rounded-panel shadow-lg" : "rounded-t-panel"
            } ${
                overlay
                    ? CONTROLLER_POD_TONE_BAND_OVERLAY[tone]
                    : CONTROLLER_POD_TONE_BAND[tone]
            }`}
        >
            <div className="flex min-w-0 items-center gap-1.5 type-label font-semibold">
                <span
                    className={`size-2 shrink-0 rounded-full ${CONTROLLER_POD_TONE_DOT[tone]}`}
                    aria-hidden
                />
                <span className="truncate">{eyebrow}</span>
                {progress && (
                    <span
                        data-controller-pod-progress
                        className="ml-auto shrink-0 normal-case tabular-nums"
                    >
                        {progress}
                    </span>
                )}
            </div>
            <div className="line-clamp-2 type-panel-title leading-tight">
                {message}
            </div>
        </div>
    );
}
