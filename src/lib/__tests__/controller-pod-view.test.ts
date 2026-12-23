// The desktop pod's pure state → view function (issue #11645): four modes,
// what each says, and which buttons it shows.
import { describe, expect, it } from "vitest";
import type { ControllerAction } from "~/hooks/useControllerActions";
import { controllerPodView, type PodViewInput } from "../controller-pod-view";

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
const PASS = action("pass", "Pass");
const TURN = action("pass-turn", "Pass Turn");
const UNTIL = action("pass-until-action", "Pass Until Action");
const WAITING = action("waiting-opponent", "Opponent declaring blockers...", {
    pill: true,
    disabled: true,
});
const QUEUED = action("queued-end-turn", "Pass Turn queued (cancel)", {
    pill: true,
});

const view = (over: Partial<PodViewInput> = {}) =>
    controllerPodView({
        cue: "mine",
        request: undefined,
        actions: [PASS, TURN, UNTIL],
        stackCount: 0,
        destination: "To combat",
        botThinking: false,
        ...over,
    });

describe("go — the viewer's priority", () => {
    it("Pass names where it leads, with both standing passes", () => {
        const v = view();
        expect(v).toMatchObject({
            mode: "go",
            tone: "go",
            message: "Your priority",
            primary: { mark: "action", label: "Pass", sub: "To combat" },
            secondary: [],
        });
        expect(v.primary.tooltip?.label).toBe("Pass priority");
        expect(v.passes).toEqual({ turn: TURN, untilAction: UNTIL });
    });

    it("over a stack the same pass reads Resolve", () => {
        expect(view({ stackCount: 1 }).primary).toMatchObject({
            action: PASS,
            label: "Resolve",
            sub: "Top of the stack",
            tooltip: { label: "Pass priority" },
        });
    });
});

describe("request — the game is blocked on the viewer", () => {
    const CONFIRM = action("confirm-attackers", "Confirm Attackers (2)");
    const ALL = action("attack-with-all", "Attack with all (5)");

    it("names the request, shows its answers and neither standing pass", () => {
        const v = view({
            request: "attackers",
            actions: [CONFIRM, ALL, TURN, UNTIL],
        });
        expect(v).toMatchObject({
            mode: "request",
            tone: "blocked",
            message: "Declare attackers",
            primary: { mark: "action", label: "Confirm Attackers (2)" },
            secondary: [{ action: ALL, label: "Attack all" }],
        });
        expect(v.passes).toBeUndefined();
    });

    it("carries its progress; no other mode does", () => {
        const progress = "1 of 3";
        expect(view({ request: "attack-target", progress }).progress).toBe(
            progress
        );
        expect(view({ progress }).progress).toBeUndefined();
    });

    it("never offers the refused pass while a choice is open (ADR 0047)", () => {
        const v = view({
            request: "choice",
            actions: [{ ...PASS, disabled: true }, TURN, UNTIL],
        });
        expect(v.primary.action).toBeUndefined();
        expect(v.primary.mark).toBe("status");
        expect(v.passes).toBeUndefined();
    });
});

describe("waiting — not the viewer's move", () => {
    it.each<[string, Partial<PodViewInput>, string]>([
        ["plainly", { cue: "opponent" }, "Opponent to act"],
        [
            "the engine's own status line",
            { cue: "waiting", actions: [WAITING] },
            "Opponent declaring blockers...",
        ],
        [
            "the Bot searching",
            { cue: "waiting", actions: [WAITING], botThinking: true },
            "Opponent is thinking…",
        ],
        [
            "a turn controlled by the opponent, over everything else",
            {
                cue: "opponent",
                botThinking: true,
                turnControl: {
                    kind: "controlled",
                    text: "Bob controls you this turn",
                },
            },
            "Bob controls you this turn",
        ],
    ])("says %s", (_, over, message) => {
        const v = view({ actions: [], ...over });
        expect(v).toMatchObject({ mode: "waiting", tone: "waiting", message });
        expect(v.primary).toMatchObject({
            action: undefined,
            mark: "status",
            label: "Not your move",
        });
        expect(v.passes).toBeUndefined();
    });

    it("a cancel disabled while its mutation runs stays the button", () => {
        const busy = { ...QUEUED, disabled: true };
        const v = view({ cue: "auto-passing", actions: [busy] });
        expect(v.primary.action).toBe(busy);
        expect(v.message).toBe("Auto-passing");
    });

    it("a queued pass keeps its cancel as the button, the status as the message", () => {
        const v = view({ cue: "auto-passing", actions: [WAITING, QUEUED] });
        expect(v.message).toBe("Opponent declaring blockers...");
        expect(v.primary).toMatchObject({ action: QUEUED, mark: "status" });
        expect(v.secondary).toEqual([]);
    });
});

describe("collapsed — a minimised choice", () => {
    it("wins over everything and offers only the way back", () => {
        const restore = () => {};
        const v = view({
            request: "choice",
            collapsedChoice: { label: "Scry", restore },
        });
        expect(v).toMatchObject({
            mode: "collapsed",
            tone: "blocked",
            message: "Scry: your choice is waiting",
            // The state's own amber, never the ivory of a pass (issue #11648).
            primary: {
                mark: "action",
                label: "Back to the choice",
                icon: "back",
                action: { tone: "pending" },
            },
            secondary: [],
        });
        expect(v.primary.action?.onClick).toBe(restore);
        expect(v.passes).toBeUndefined();
    });
});

it("controlling another player is said in every mode, above the message", () => {
    const turnControl = {
        kind: "controlling" as const,
        text: "You control Bob this turn",
    };
    for (const over of [{}, { request: "targets" as const }]) {
        const v = view({ ...over, turnControl });
        expect(v.eyebrow).toBe("You control Bob this turn");
        expect(v.message).not.toContain("Bob");
    }
});

describe("request detail and answers (issue #11647)", () => {
    const DONE = action("confirm-targets", "Done");
    const CANCEL = action("cancel-targets", "Cancel", {
        tone: "destructive",
    });

    it("a request's own instruction replaces the stock line", () => {
        const v = view({
            request: "targets",
            detail: "select a creature",
            progress: "0 of 1",
            actions: [CANCEL],
        });
        expect(v.message).toBe("select a creature");
        expect(v.progress).toBe("0 of 1");
    });

    it("Done is the primary, Cancel sits beside it", () => {
        const v = view({
            request: "targets",
            progress: "1 of 3",
            actions: [DONE, CANCEL],
        });
        expect(v.primary.action).toBe(DONE);
        expect(v.secondary.map((s) => s.action)).toEqual([CANCEL]);
    });

    it("a disabled Done stays the primary", () => {
        const off = { ...DONE, disabled: true };
        const v = view({ request: "targets", actions: [off, CANCEL] });
        expect(v.primary.action).toBe(off);
    });

    it("an uncancellable request offers no Cancel", () => {
        const v = view({
            request: "sacrifice",
            detail: "sacrifice a land to attack",
            progress: "0 of 1",
            actions: [],
        });
        expect(v.message).toBe("sacrifice a land to attack");
        expect(v.secondary).toEqual([]);
        expect(v.primary.label).toBe("Waiting for you");
    });
});

describe("go — a certified shortcut (CR 733.2a)", () => {
    it("Repeat ×N is a side button; Pass stays the call to action", () => {
        const v = view({
            actions: [
                PASS,
                TURN,
                UNTIL,
                {
                    key: "repeat-shortcut",
                    label: "Repeat ×20",
                    tone: "primary",
                    pill: true,
                    disabled: false,
                    onClick: () => {},
                },
            ],
        });
        expect(v.primary.action?.key).toBe("pass");
        expect(v.secondary.map((s) => s.label)).toEqual(["Repeat ×20"]);
    });
});
