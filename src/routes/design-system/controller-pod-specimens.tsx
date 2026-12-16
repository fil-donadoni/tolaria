// The desktop controller pod in each of its states (issue #11645), from fixed
// descriptors — the longest real labels included, since they are what would
// move the box. `check:ui`'s census walk measures that the boxes are equal.
import { Bug, Keyboard, Menu } from "lucide-react";
import ControllerPodBand from "~/components/board/controller-pod-band";
import ControllerPodCommandRow from "~/components/board/controller-pod-command-row";
import ControllerPodPhaseLine from "~/components/board/controller-pod-phase-line";
import { Button } from "~/components/ui/button";
import type { ControllerAction } from "~/hooks/useControllerActions";
import { V4_PLATE } from "~/lib/board-chrome-v4";
import { CONTROLLER_POD_WIDTH } from "~/lib/board-layout";
import {
    controllerPodView,
    type PodViewInput,
} from "~/lib/controller-pod-view";
import { HOTKEYS } from "~/lib/hotkeys";
import { Specimen, Where } from "./lib";

function action(
    key: string,
    label: string,
    extra: Partial<ControllerAction> = {}
): ControllerAction {
    return {
        key,
        label,
        tone: "primary",
        disabled: false,
        onClick: () => {},
        ...extra,
    };
}

const PASSES = [
    action("pass", "Pass", { shortcut: HOTKEYS.passPriority }),
    action("pass-turn", "Pass Turn", { shortcut: HOTKEYS.passTurn }),
    action("pass-until-action", "Pass Until Action", {
        shortcut: HOTKEYS.passUntilAction,
    }),
];
const GO: PodViewInput = {
    cue: "mine",
    request: undefined,
    actions: PASSES,
    stackCount: 0,
    destination: "To the opponent's end",
    botThinking: false,
};

const STATES: { label: string; input: PodViewInput; isMyTurn: boolean }[] = [
    {
        label: "waiting",
        input: { ...GO, cue: "opponent", actions: [], botThinking: true },
        isMyTurn: false,
    },
    { label: "go — empty stack", input: GO, isMyTurn: false },
    {
        label: "go — over a stack",
        input: { ...GO, stackCount: 2 },
        isMyTurn: true,
    },
    {
        label: "request",
        input: {
            ...GO,
            request: "attackers",
            actions: [
                action("confirm-attackers", "Confirm Attackers (12)", {
                    shortcut: HOTKEYS.passPriority,
                }),
                action("attack-with-all", "Attack with all (14)"),
            ],
        },
        isMyTurn: true,
    },
    {
        label: "request — with progress",
        input: {
            ...GO,
            request: "attack-target",
            progress: "1 of 3",
            actions: [
                action("assign-attack-target-next", "Choose a target (1/3)", {
                    disabled: true,
                }),
                action("cancel-attack-sequence", "Cancel", {
                    tone: "destructive",
                }),
            ],
        },
        isMyTurn: true,
    },
    {
        label: "collapsed choice",
        input: {
            ...GO,
            request: "choice",
            collapsedChoice: { label: "Order graveyard", restore: () => {} },
            turnControl: {
                kind: "controlling",
                text: "You control a player with a long name this turn",
            },
        },
        isMyTurn: false,
    },
];

export default function ControllerPodSpecimens() {
    return (
        <Specimen
            label="controller pod — one box, four states"
            tone="now"
            note="grey waiting, green your go, amber only when the game is blocked on you"
        >
            <div className="flex flex-wrap gap-4">
                {STATES.map(({ label, input, isMyTurn }) => {
                    const view = controllerPodView(input);
                    return (
                        <figure key={label} className="max-w-full">
                            <figcaption className="mb-1 type-secondary text-text-muted">
                                {label}
                            </figcaption>
                            <div
                                data-controller-pod-specimen={view.mode}
                                style={{ width: CONTROLLER_POD_WIDTH }}
                                className={`flex flex-col ${V4_PLATE}`}
                            >
                                <ControllerPodBand view={view} />
                                <ControllerPodPhaseLine
                                    phase="BEGINNING_OF_COMBAT"
                                    turn={12}
                                    isMyTurn={isMyTurn}
                                    expanded={false}
                                    onToggle={() => {}}
                                    stopCount={6}
                                    services={[Bug, Keyboard, Menu].map(
                                        (Icon, i) => (
                                            <Button
                                                key={i}
                                                variant="ghost"
                                                size="icon-large"
                                                aria-label={`Service ${i + 1}`}
                                            >
                                                <Icon
                                                    className="size-5"
                                                    aria-hidden
                                                />
                                            </Button>
                                        )
                                    )}
                                />
                                <ControllerPodCommandRow view={view} />
                            </div>
                        </figure>
                    );
                })}
            </div>
            <Where>controller-pod-view.ts · controller-pod.tsx</Where>
        </Specimen>
    );
}
