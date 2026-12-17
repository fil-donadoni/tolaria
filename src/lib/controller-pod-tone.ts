import type { ControllerCue } from "~/hooks/useControllerActions";

/** The controller pod's colour state (issue #11686, PRD #11670): one meaning
 *  per colour.
 *
 *  - `waiting` — grey: the player waits (opponent to act, a queued pass is
 *    running).
 *  - `go`      — green: the player's go — they hold priority and may act.
 *  - `blocked` — amber: the game is blocked on the player — an input is owed
 *    (a prompt, a target, a payment, a declaration, a Keep / Mulligan choice)
 *    and nothing moves until it is given. Amber means nothing else on the
 *    board.
 */
export type ControllerPodTone = "waiting" | "go" | "blocked";

/** Every tone, in display order — the catalogue's and the tests' list. */
export const CONTROLLER_POD_TONES: readonly ControllerPodTone[] = [
    "waiting",
    "go",
    "blocked",
];

/** Pure map from the pod state to its tone. `owesInput` is true when the
 *  viewer's `mine` cue comes from an owed input rather than a plain priority
 *  window; it is meaningless (ignored) under any other cue. */
export function controllerPodTone(
    cue: ControllerCue,
    owesInput: boolean
): ControllerPodTone {
    if (cue !== "mine") return "waiting";
    return owesInput ? "blocked" : "go";
}

/** Background of the band's status dot and the cue badge dot, per tone. Whole
 *  class names so Tailwind sees them. */
export const CONTROLLER_POD_TONE_DOT: Record<ControllerPodTone, string> = {
    waiting: "bg-text-disabled",
    go: "bg-signal-self",
    blocked: "bg-signal-pending",
};

/** The pod's band — the cue row's left bar — per tone. */
export const CONTROLLER_POD_TONE_BAND: Record<ControllerPodTone, string> = {
    waiting: "border-text-disabled bg-text-disabled/10 text-text-muted",
    go: "border-signal-self bg-signal-self/10 text-signal-self-strong",
    blocked:
        "border-signal-pending bg-signal-pending/10 text-signal-pending-strong",
};

/** The band floating over cards (phone overlay, issue #13211): the same tone
 *  tint, laid as a flat gradient layer over an opaque `bg-surface` base, so the
 *  message stays legible over any card behind it. Whole class names. */
export const CONTROLLER_POD_TONE_BAND_OVERLAY: Record<
    ControllerPodTone,
    string
> = {
    waiting:
        "border-text-disabled bg-surface bg-linear-to-b from-text-disabled/10 to-text-disabled/10 text-text-muted",
    go: "border-signal-self bg-surface bg-linear-to-b from-signal-self/10 to-signal-self/10 text-signal-self-strong",
    blocked:
        "border-signal-pending bg-surface bg-linear-to-b from-signal-pending/10 to-signal-pending/10 text-signal-pending-strong",
};
