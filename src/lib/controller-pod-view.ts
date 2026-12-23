import type {
    ControllerAction,
    ControllerCue,
} from "~/hooks/useControllerActions";
import { HOTKEYS } from "./hotkeys";
import { selectCommandSlots } from "./controller-action-slots";
import { CONTROLLER_CUE_COPY } from "./controller-cue-copy";
import {
    controllerPodTone,
    type ControllerPodTone,
} from "./controller-pod-tone";
import {
    CONTROLLER_REQUEST_COPY,
    type ControllerRequest,
} from "./controller-request-copy";

/** The desktop pod's four states (PRD #11621 § D, issue #11645).
 *
 *  - `waiting`   — not the viewer's move;
 *  - `go`        — the viewer holds priority;
 *  - `request`   — the game is blocked on an input the viewer owes;
 *  - `collapsed` — a choice of the viewer's is minimised, the game still
 *    blocked on it. */
export type PodMode = "waiting" | "go" | "request" | "collapsed";

export type PodViewInput = {
    cue: ControllerCue;
    request: ControllerRequest | undefined;
    /** How far along the request is, "1 of 3". */
    progress?: string;
    /** The request's own instruction, replacing its stock line. */
    detail?: string;
    actions: ControllerAction[];
    /** The standing pass armed for the viewer, which an owed input halts
     *  without clearing. */
    armedPass?: "turn" | "until-action";
    stackCount: number;
    /** Where a pass on an empty stack leads (`passDestination`). */
    destination: string | undefined;
    /** The viewer's minimised choice, if any. */
    collapsedChoice?: { label: string; restore: () => void };
    botThinking: boolean;
    /** Turn Control (CR 724): who is making whose decisions this turn. */
    turnControl?: { kind: "controlled" | "controlling"; text: string };
};

export type PodPrimary = {
    /** What a click dispatches; absent on the quiet placeholder. */
    action: ControllerAction | undefined;
    /** Its `data-controller-primary` value (issue #3651): `"action"` only
     *  when the step offers a real call to action. */
    mark: "action" | "status";
    label: string;
    /** The second line: where the press leads. */
    sub?: string;
    /** Drawn before the label: the way back to a collapsed choice. */
    icon?: "back";
    /** Omitted when the label and the status band already say it all. */
    tooltip?: { label: string; description?: string };
};

export type PodView = {
    mode: PodMode;
    tone: ControllerPodTone;
    eyebrow: string;
    message: string;
    progress?: string;
    primary: PodPrimary;
    secondary: { action: ControllerAction; label: string }[];
    /** The two standing passes, on the viewer's own priority only. */
    passes?: {
        turn: ControllerAction | undefined;
        untilAction: ControllerAction | undefined;
    };
};

const EYEBROW: Record<PodMode, string> = {
    waiting: "Waiting",
    go: "Your go",
    request: "The game waits for you",
    collapsed: "The game waits for you",
};

/** Labels short enough to sit beside the primary button. */
const SECONDARY_LABEL: Record<string, string> = {
    "attack-with-all": "Attack all",
    "queued-end-turn": "Cancel pass",
    "queued-pass-until-action": "Cancel pass",
};

function podMode(input: PodViewInput): PodMode {
    if (input.collapsedChoice) return "collapsed";
    const tone = controllerPodTone(input.cue, input.request !== undefined);
    return tone === "blocked" ? "request" : tone;
}

/** The pass button: what it does and where it leads. */
function passPrimary(
    action: ControllerAction,
    { stackCount, destination }: PodViewInput
): PodPrimary {
    const resolves = stackCount > 0;
    return {
        action,
        mark: "action",
        label: resolves ? "Resolve" : action.label,
        sub: resolves ? "Top of the stack" : destination,
        tooltip: { label: "Pass priority", description: action.description },
    };
}

function waitingMessage(
    input: PodViewInput,
    status: ControllerAction | undefined
): string {
    if (input.turnControl?.kind === "controlled") return input.turnControl.text;
    if (input.botThinking) return "Opponent is thinking…";
    return status?.label ?? CONTROLLER_CUE_COPY[input.cue].label;
}

/** Everything the pod draws, from the controller's state. Pure, so each of
 *  the four modes is pinned away from React; the pod's box has the same size
 *  whatever comes back. */
export function controllerPodView(input: PodViewInput): PodView {
    const mode = podMode(input);
    const base = {
        mode,
        tone:
            mode === "collapsed" || mode === "request"
                ? ("blocked" as const)
                : mode,
        eyebrow:
            input.turnControl?.kind === "controlling"
                ? input.turnControl.text
                : EYEBROW[mode],
    };

    if (input.collapsedChoice) {
        const { label, restore } = input.collapsedChoice;
        return {
            ...base,
            message: `${label}: your choice is waiting`,
            primary: {
                action: {
                    key: "restore-choice",
                    label: "Back to the choice",
                    tone: "pending",
                    disabled: false,
                    shortcut: HOTKEYS.collapsePrompt,
                    onClick: restore,
                },
                mark: "action",
                label: "Back to the choice",
                icon: "back",
            },
            secondary: [],
        };
    }

    const slots = selectCommandSlots(input.actions);
    // This one only informs: it is the band's message, not a button.
    const status = slots.contextual.find((a) => a.key === "waiting-opponent");
    const buttons = slots.contextual.filter((a) => a !== status);
    const pill = buttons.find((a) => a.pill);
    // While a request is open every pass is refused (ADR 0047).
    const pass = mode === "request" ? undefined : slots.pass;
    const centre =
        (mode === "waiting" ? pill : undefined) ??
        buttons.find((a) => !a.pill) ??
        pass ??
        pill;

    let primary: PodPrimary;
    if (!centre) {
        const label = mode === "request" ? "Waiting for you" : "Not your move";
        primary = {
            action: undefined,
            mark: "status",
            label,
            tooltip: { label, description: status?.description },
        };
    } else if (centre === pass) {
        primary = passPrimary(centre, input);
    } else {
        primary = {
            action: centre,
            mark: centre.pill ? "status" : "action",
            label: centre.label,
            tooltip: { label: centre.label, description: centre.description },
        };
    }

    const secondary = buttons
        .filter((a) => a !== centre)
        .map((action) => ({
            action,
            label: SECONDARY_LABEL[action.key] ?? action.label,
        }));
    // A request hides the standing passes, whose buttons cancel the armed one.
    const armed =
        input.armedPass === "turn"
            ? slots.passTurn
            : input.armedPass && slots.passUntilAction;
    if (mode === "request" && armed && !armed.disabled)
        secondary.push({ action: armed, label: "Cancel pass" });

    return {
        ...base,
        message:
            mode === "waiting"
                ? waitingMessage(input, status)
                : input.request
                  ? (input.detail ?? CONTROLLER_REQUEST_COPY[input.request])
                  : "Your priority",
        progress: mode === "request" ? input.progress : undefined,
        primary,
        secondary,
        passes:
            mode === "go"
                ? { turn: slots.passTurn, untilAction: slots.passUntilAction }
                : undefined,
    };
}
