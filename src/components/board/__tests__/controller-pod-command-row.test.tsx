// The desktop pod's action row (issues #9835, #11645): one line of one fixed
// height whatever the state. `controller-pod-view.test.ts` pins what each
// state shows; the pixels are the browser's (`check:ui`).
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import type { ControllerAction } from "~/hooks/useControllerActions";
import { HOTKEYS } from "~/lib/hotkeys";
import {
    controllerPodView,
    type PodViewInput,
} from "~/lib/controller-pod-view";
import ControllerPodCommandRow from "../controller-pod-command-row";

afterEach(cleanup);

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

function renderRow(over: Partial<PodViewInput>) {
    return render(
        <ControllerPodCommandRow
            view={controllerPodView({
                cue: "mine",
                request: undefined,
                actions: [],
                stackCount: 0,
                destination: undefined,
                botThinking: false,
                ...over,
            })}
        />
    );
}

const PASS = action("pass", "Pass", { shortcut: HOTKEYS.passPriority });
const STATES: [string, Partial<PodViewInput>, number][] = [
    ["waiting", { cue: "opponent" }, 1],
    ["go", { actions: [PASS], destination: "To combat" }, 3],
    [
        "request",
        {
            request: "attackers",
            actions: [
                action("confirm-attackers", "Confirm Attackers (12)"),
                action("attack-with-all", "Attack with all (12)"),
            ],
        },
        2,
    ],
    ["collapsed", { collapsedChoice: { label: "Scry", restore: () => {} } }, 1],
];

describe("ControllerPodCommandRow", () => {
    it.each(STATES)(
        "%s: the same fixed-height row, primary first",
        (_, over, buttons) => {
            const { container } = renderRow(over);
            const row = container.querySelector<HTMLElement>(
                "[data-controller-pod-row]"
            )!;
            expect(row.className.split(/\s+/)).toContain("h-16");
            expect(row.querySelectorAll(":scope > button")).toHaveLength(
                buttons
            );
            expect(
                row.firstElementChild?.hasAttribute("data-controller-primary")
            ).toBe(true);
        }
    );

    it("the primary reads its label, its destination, and never its keycap", () => {
        const { getByRole } = renderRow(STATES[1]![1]);
        const pill = getByRole("button", { name: "Pass To combat" });
        expect(pill.getAttribute("aria-keyshortcuts")).toBe("Space");
        expect(pill.querySelector('[data-slot="keycap"]')).not.toBeNull();
    });
});
