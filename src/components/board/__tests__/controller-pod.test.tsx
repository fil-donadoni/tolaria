// Controller pod (#331): the collapsed surface that replaced the phase rail +
// bottom-right action bar. Two contracts are tested here:
//   1. Space/Enter/P/U hotkey routing (ported verbatim from the old
//      action-bar.test.tsx — the logic moved into `useControllerActions`).
//   2. Render-level beats: the plain-language phase label, the priority cue,
//      and that each rendered action button dispatches the SAME mutation as the
//      old action bar, with the SAME args.
import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import {
    makeTestPlayer,
    noopPendingChoiceBuffer,
    renderWithBoardContext,
    type GameContextValue,
} from "~/lib/testing/board-context";
import type { PendingChoiceBuffer } from "~/hooks/usePendingChoiceBuffer";
import { CONTROLLER_POD_WIDTH, RIGHT_GUTTER } from "~/lib/board-layout";

const calls: { ref: unknown; args: unknown }[] = [];

// Tag every mutation the controller can hit by a plain string so assertions
// never touch Convex's FunctionReference proxies.
vi.mock("@convex/_generated/api", () => ({
    api: {
        game: {
            cancelCast: "cancelCast",
            cancelActivation: "cancelActivation",
            confirmAttackers: "confirmAttackers",
            confirmBlockers: "confirmBlockers",
            confirmDamage: "confirmDamage",
            passPriority: "passPriority",
            autoTapForPayment: "autoTapForPayment",
            autoTapForAttackTax: "autoTapForAttackTax",
            cancelAttackTax: "cancelAttackTax",
            endTurn: "endTurn",
            passUntilAction: "passUntilAction",
            cancelAutoPass: "cancelAutoPass",
            submitMayPay: "submitMayPay",
        },
    },
}));

vi.mock("convex/react", () => ({
    useMutation: (ref: unknown) => (args: unknown) => {
        calls.push({ ref, args });
        return Promise.resolve(null);
    },
}));

// Chrome that opens portals / popovers is irrelevant to these contracts.
vi.mock("../hotkeys-legend", () => ({ default: () => <div /> }));
vi.mock("../pause-menu-button", () => ({ default: () => <button /> }));
vi.mock("../controller-phase-panel", () => ({
    default: () => <div data-testid="phase-panel" />,
}));

const { default: ControllerPod } = await import("../controller-pod");

type CtxOverrides = Partial<GameContextValue>;

function renderPod(
    ctx: CtxOverrides = {},
    extra: {
        buffer?: PendingChoiceBuffer;
        pendingChoices?: GameContextValue["pendingChoices"];
    } = {}
) {
    return renderWithBoardContext(<ControllerPod onOpenMenu={() => {}} />, {
        ctx: { pendingChoices: extra.pendingChoices, ...ctx },
        buffer: extra.buffer,
        skipPhaseToggle: () => {},
        minimizedChoice: false,
    });
}

function pressSpace() {
    fireEvent.keyDown(window, { code: "Space" });
}

beforeEach(() => {
    calls.length = 0;
});

describe("ControllerPod Space hotkey", () => {
    it("passes priority when no choice is pending", () => {
        renderPod();
        pressSpace();
        expect(calls.map((c) => c.ref)).toContain("passPriority");
    });

    it("does NOT pass priority when Space is typed into an <input>", () => {
        renderPod();
        const input = document.createElement("input");
        document.body.appendChild(input);
        input.focus();
        fireEvent.keyDown(input, { code: "Space" });
        expect(calls.map((c) => c.ref)).not.toContain("passPriority");
        input.remove();
    });

    it("confirms a may-pay choice (Pay) instead of passing priority", () => {
        renderPod(
            {
                allPlayers: [
                    makeTestPlayer({
                        manaPool: { W: 0, U: 0, B: 0, R: 1, G: 0, C: 0 },
                    }),
                ],
            },
            {
                pendingChoices: [
                    {
                        stackItemId: "stk",
                        step: 0,
                        choiceId: "me",
                        playerId: "me",
                        kind: "may-pay",
                        count: 1,
                        prompt: "Pay {R}?",
                        cost: { R: 1 },
                    },
                ],
            }
        );
        pressSpace();
        const refs = calls.map((c) => c.ref);
        expect(refs).toContain("submitMayPay");
        expect(refs).not.toContain("passPriority");
        const mayPay = calls.find((c) => c.ref === "submitMayPay");
        expect(mayPay?.args).toMatchObject({ accept: true });
    });

    it("does NOT pass priority when a may-pay cost is unaffordable", () => {
        renderPod(
            {},
            {
                pendingChoices: [
                    {
                        stackItemId: "stk",
                        step: 0,
                        choiceId: "me",
                        playerId: "me",
                        kind: "may-pay",
                        count: 1,
                        prompt: "Pay {R}?",
                        cost: { R: 1 },
                    },
                ],
            }
        );
        pressSpace();
        const refs = calls.map((c) => c.ref);
        expect(refs).not.toContain("submitMayPay");
        expect(refs).not.toContain("passPriority");
    });

    it("submits a zone-pick choice via the buffer when within [min, max]", () => {
        const submit = vi.fn(async () => {});
        renderPod(
            {},
            {
                pendingChoices: [
                    {
                        stackItemId: "stk",
                        step: 0,
                        choiceId: "me",
                        playerId: "me",
                        kind: "choose-permanents",
                        zone: "battlefield",
                        count: { min: 1, max: 1 },
                        prompt: "Choose a permanent.",
                    },
                ],
                buffer: { ...noopPendingChoiceBuffer, buffer: ["c1"], submit },
            }
        );
        pressSpace();
        expect(submit).toHaveBeenCalledTimes(1);
        expect(calls.map((c) => c.ref)).not.toContain("passPriority");
    });

    it("does NOT submit a zone-pick choice below min", () => {
        const submit = vi.fn(async () => {});
        renderPod(
            {},
            {
                pendingChoices: [
                    {
                        stackItemId: "stk",
                        step: 0,
                        choiceId: "me",
                        playerId: "me",
                        kind: "choose-permanents",
                        zone: "battlefield",
                        count: { min: 1, max: 1 },
                        prompt: "Choose a permanent.",
                    },
                ],
                buffer: { ...noopPendingChoiceBuffer, buffer: [], submit },
            }
        );
        pressSpace();
        expect(submit).not.toHaveBeenCalled();
        expect(calls.map((c) => c.ref)).not.toContain("passPriority");
    });

    it("passes priority when the pending choice belongs to the opponent", () => {
        renderPod(
            {},
            {
                pendingChoices: [
                    {
                        stackItemId: "stk",
                        step: 0,
                        choiceId: "opp",
                        playerId: "opp",
                        kind: "may-pay",
                        count: 1,
                        prompt: "Pay {R}?",
                        cost: { R: 1 },
                    },
                ],
            }
        );
        pressSpace();
        expect(calls.map((c) => c.ref)).toContain("passPriority");
    });
});

describe("ControllerPod Enter / P / U hotkeys", () => {
    // Issue #7423 swapped the two pass keys: Enter arms Pass Until Action,
    // P passes the turn. Each test pins one key AND rules out the other's
    // mutation, so a half-swap (both keys on one action) reds.
    it("Enter arms Pass Until Action and never ends the turn", () => {
        renderPod();
        fireEvent.keyDown(window, { code: "Enter" });
        const refs = calls.map((c) => c.ref);
        expect(refs).toEqual(["passUntilAction"]);
        expect(calls[0]?.args).toMatchObject({
            gameId: "game-id",
            playerId: "me",
        });
        expect(refs).not.toContain("endTurn");
    });

    it("P ends the turn and never arms Pass Until Action", () => {
        renderPod();
        fireEvent.keyDown(window, { key: "p" });
        const refs = calls.map((c) => c.ref);
        const endTurn = calls.find((c) => c.ref === "endTurn");
        expect(endTurn?.args).toMatchObject({
            gameId: "game-id",
            playerId: "me",
        });
        expect(refs).not.toContain("passUntilAction");
    });

    it("P with a modifier held does nothing", () => {
        renderPod();
        fireEvent.keyDown(window, { key: "p", metaKey: true });
        expect(calls.map((c) => c.ref)).not.toContain("endTurn");
    });

    it("P never ends the turn while a cast is being paid", () => {
        renderPod({
            pendingCast: {
                playerId: "me",
                cardInstanceId: "c1",
            } as never,
        });
        fireEvent.keyDown(window, { key: "p" });
        expect(calls.map((c) => c.ref)).not.toContain("endTurn");
    });

    it("Enter switches an active auto-pass to Pass Until Action in one call (issue #10457)", () => {
        renderPod({ autoPassPlayers: ["me"] });
        fireEvent.keyDown(window, { code: "Enter" });
        expect(calls.map((c) => c.ref)).toEqual(["passUntilAction"]);
    });

    it("P cancels an active auto-pass instead of ending the turn", () => {
        renderPod({ autoPassPlayers: ["me"] });
        fireEvent.keyDown(window, { key: "p" });
        const refs = calls.map((c) => c.ref);
        expect(refs).toContain("cancelAutoPass");
        expect(refs).not.toContain("endTurn");
    });

    it("U cancels an in-flight cast", () => {
        renderPod({
            pendingCast: {
                playerId: "me",
                cardInstanceId: "c1",
            } as never,
        });
        fireEvent.keyDown(window, { key: "u" });
        expect(calls.map((c) => c.ref)).toContain("cancelCast");
    });
});

describe("ControllerPod render beats", () => {
    it("shows the plain-language phase label and a 'mine' cue in a main phase", () => {
        renderPod();
        expect(screen.getByText("Main Phase 1")).toBeTruthy();
        const cue = screen.getByRole("status");
        expect(cue.getAttribute("data-cue")).toBe("mine");
        // Pass dispatches passPriority with the viewer's seat.
        fireEvent.click(screen.getByText(/^Pass$/));
        const pass = calls.find((c) => c.ref === "passPriority");
        expect(pass?.args).toMatchObject({ gameId: "game-id", playerId: "me" });
    });

    it("the shortcut hint never joins a button's accessible name (Pass Turn stays exactly 'Pass Turn')", () => {
        // check:ui's game-board surface looks Pass Turn up by its EXACT name;
        // a visible "[P]" hint inside the name made it unreachable on every
        // pod-layout viewport once P became its shortcut (issue #7423).
        renderPod();
        // A string `name` is a full-string match in Testing Library.
        expect(screen.getByRole("button", { name: "Pass Turn" })).toBeTruthy();
    });

    it("declaring attackers: Confirm Attackers dispatches confirmAttackers", () => {
        renderPod({
            phase: "DECLARE_ATTACKERS",
            combat: { attackerIds: ["a1"], confirmed: false } as never,
        });
        expect(screen.getByText("Declare Attackers")).toBeTruthy();
        expect(screen.getByRole("status").getAttribute("data-cue")).toBe(
            "mine"
        );
        fireEvent.click(screen.getByText(/Confirm Attackers/));
        const confirm = calls.find((c) => c.ref === "confirmAttackers");
        expect(confirm?.args).toMatchObject({
            gameId: "game-id",
            playerId: "me",
        });
    });

    // CR 508.1c/1g — a declared attack parked on its mana tax (Propaganda /
    // Ghostly Prison). The engine waits on attack-mana-tax input, NOT priority,
    // so Space/pod must dispatch the tax mutations, never confirmAttackers
    // (which the server rejects — ADR 0047). Regression for the reported bug.
    it("parked attack tax: Space dispatches autoTapForAttackTax, not confirmAttackers", () => {
        renderPod({
            phase: "DECLARE_ATTACKERS",
            combat: {
                attackerIds: ["a1"],
                confirmed: false,
                pendingAttackManaTax: {
                    playerId: "me",
                    cost: { generic: 2 },
                },
            } as never,
        });
        pressSpace();
        expect(
            calls.find((c) => c.ref === "autoTapForAttackTax")?.args
        ).toMatchObject({ gameId: "game-id", playerId: "me" });
        expect(calls.find((c) => c.ref === "confirmAttackers")).toBeUndefined();
    });

    it("parked attack tax: pod shows Cancel Attack (never Confirm Attackers)", () => {
        renderPod({
            phase: "DECLARE_ATTACKERS",
            combat: {
                attackerIds: ["a1"],
                confirmed: false,
                pendingAttackManaTax: {
                    playerId: "me",
                    cost: { generic: 2 },
                },
            } as never,
        });
        expect(screen.queryByText(/Confirm Attackers/)).toBeNull();
        fireEvent.click(screen.getByText("Cancel Attack"));
        expect(
            calls.find((c) => c.ref === "cancelAttackTax")?.args
        ).toMatchObject({ gameId: "game-id", playerId: "me" });
    });

    it("assigning damage: Confirm Damage dispatches confirmDamage once fully assigned", () => {
        renderPod({
            phase: "COMBAT_DAMAGE",
            allPlayers: [
                makeTestPlayer({
                    battlefield: [
                        { id: "a1", power: 2, toughness: 2 } as never,
                    ],
                }),
                makeTestPlayer({
                    id: "opp",
                    battlefield: [
                        { id: "b1", power: 1, toughness: 1 } as never,
                        { id: "b2", power: 1, toughness: 1 } as never,
                    ],
                }),
            ],
            combat: {
                // CR 510.1c: a1 is double-blocked, its damage goes to b1 and b2.
                attackerIds: ["a1"],
                blockerAssignments: { b1: ["a1"], b2: ["a1"] },
                damageConfirmed: false,
                damageAssignerIds: { a1: "me" },
                damageAssignments: { a1: { b1: 1, b2: 1 } },
                damageAssignmentConfirmedBy: [],
            } as never,
        });
        expect(screen.getByText("Combat Damage")).toBeTruthy();
        fireEvent.click(screen.getByText("Confirm Damage"));
        const confirm = calls.find((c) => c.ref === "confirmDamage");
        expect(confirm?.args).toMatchObject({
            gameId: "game-id",
            playerId: "me",
        });
    });

    it("the pod wears its cue on the root, so the breath (CSS) follows the state (issue #11674)", () => {
        const { container, unmount } = renderPod();
        const pod = container.querySelector("[data-controller-pod]");
        expect(pod?.getAttribute("data-cue")).toBe("mine");
        unmount();
        const waiting = renderPod({
            phase: "DECLARE_BLOCKERS",
            activePlayerId: "me",
            priorityPlayerId: "opp",
            combat: { blockersConfirmed: false } as never,
        });
        expect(
            waiting.container
                .querySelector("[data-controller-pod]")
                ?.getAttribute("data-cue")
        ).toBe("waiting");
    });

    it("the pod's tone: green on a plain go, amber when an input is owed, grey while waiting (issue #11686)", () => {
        const tone = (c: HTMLElement) =>
            c.querySelector("[data-controller-pod]")?.getAttribute("data-tone");
        const go = renderPod();
        expect(tone(go.container)).toBe("go");
        expect(screen.getByRole("status").getAttribute("data-tone")).toBe("go");
        go.unmount();
        const blocked = renderPod({
            phase: "DECLARE_ATTACKERS",
            combat: { attackerIds: ["a1"], confirmed: false } as never,
        });
        expect(tone(blocked.container)).toBe("blocked");
        blocked.unmount();
        const waiting = renderPod({
            phase: "DECLARE_BLOCKERS",
            activePlayerId: "me",
            priorityPlayerId: "opp",
            combat: { blockersConfirmed: false } as never,
        });
        expect(tone(waiting.container)).toBe("waiting");
    });

    it("waiting on opponent declaring blockers: cue is 'waiting', shows status pill", () => {
        renderPod({
            phase: "DECLARE_BLOCKERS",
            activePlayerId: "me",
            priorityPlayerId: "opp",
            combat: { blockersConfirmed: false } as never,
        });
        expect(screen.getByRole("status").getAttribute("data-cue")).toBe(
            "waiting"
        );
        expect(screen.getByText(/Opponent declaring blockers/)).toBeTruthy();
    });

    it("auto-passing: cue is 'auto-passing' and the cancel pill dispatches cancelAutoPass", () => {
        renderPod({ autoPassPlayers: ["me"], priorityPlayerId: "opp" });
        expect(screen.getByRole("status").getAttribute("data-cue")).toBe(
            "auto-passing"
        );
        fireEvent.click(screen.getByText(/Auto-passing\.\.\. \(cancel\)/));
        expect(calls.map((c) => c.ref)).toContain("cancelAutoPass");
    });
});

// Issue #3419: the bug-report trigger stopped floating over the board and is
// the pod's third trailing control, beside the hotkeys legend and the
// game-menu button, in their register (34px box: `p-2` around a 16px icon).
describe("ControllerPod bug-report trigger (issue #3419)", () => {
    it("hosts the trigger on the trailing row, beside the game-menu button", () => {
        const { container } = renderPod();
        const row = container.querySelector(
            "[data-controller-pod-controls]"
        ) as HTMLElement;
        const trigger = row.querySelector(
            'button[aria-label="Report a bug"]'
        ) as HTMLElement;
        expect(trigger).not.toBeNull();
        expect(trigger.parentElement).toBe(row);
        // Legend and menu button are mocked; the row still holds all three.
        expect(row.children.length).toBe(3);
        expect(trigger.className.split(/\s+/)).toEqual(
            expect.arrayContaining(["p-2", "border", "rounded-sm"])
        );
        expect(trigger.className).not.toMatch(/\bfixed\b/);
        expect(trigger.querySelector("svg")?.getAttribute("class")).toContain(
            "h-4 w-4"
        );
    });
});

// Pass Turn and Pass Until Action are always-mounted icon buttons; without
// priority they queue the pass intent the server already accepts and fires
// when priority returns — the same intent the P and Enter hotkeys reach.
describe("ControllerPod queued passes (issue #9835)", () => {
    const NO_PRIORITY = { activePlayerId: "opp", priorityPlayerId: "opp" };

    it("Pass Turn without priority dispatches endTurn (the queued intent)", () => {
        renderPod(NO_PRIORITY);
        const button = screen.getByRole("button", { name: "Pass Turn" });
        expect((button as HTMLButtonElement).disabled).toBe(false);
        fireEvent.click(button);
        expect(calls.find((c) => c.ref === "endTurn")?.args).toMatchObject({
            gameId: "game-id",
            playerId: "me",
        });
    });

    it("Pass Until Action without priority dispatches passUntilAction", () => {
        renderPod(NO_PRIORITY);
        fireEvent.click(
            screen.getByRole("button", { name: "Pass Until Action" })
        );
        expect(
            calls.find((c) => c.ref === "passUntilAction")?.args
        ).toMatchObject({ gameId: "game-id", playerId: "me" });
    });

    it.each<[string, Partial<GameContextValue>]>([
        ["auto-passing", { autoPassPlayers: ["me"] }],
        ["a queued Pass Turn", { queuedEndTurn: ["me"] }],
    ])("while %s runs, Pass Turn cancels it (issue #10457)", (_, intent) => {
        renderPod({ ...NO_PRIORITY, ...intent });
        fireEvent.click(screen.getByRole("button", { name: "Pass Turn" }));
        expect(calls.map((c) => c.ref)).toEqual(["cancelAutoPass"]);
    });

    it.each<[string, Partial<GameContextValue>]>([
        ["auto-passing", { autoPassPlayers: ["me"] }],
        ["a queued Pass Turn", { queuedEndTurn: ["me"] }],
    ])(
        "while %s runs, Pass Until Action replaces it in one call (issue #10457)",
        (_, intent) => {
            renderPod({ ...NO_PRIORITY, ...intent });
            fireEvent.click(
                screen.getByRole("button", { name: "Pass Until Action" })
            );
            expect(calls.map((c) => c.ref)).toEqual(["passUntilAction"]);
        }
    );

    it("without priority the pill is the bare cue, never a call to action", () => {
        const { container } = renderPod(NO_PRIORITY);
        const pill = container.querySelector<HTMLButtonElement>(
            "[data-controller-primary]"
        );
        expect(pill?.dataset.controllerPrimary).toBe("status");
        expect(pill?.textContent).toBe("Opponent to act");
        expect(pill?.disabled).toBe(true);
    });
});

// Issue #9835 widened the pod; the board's right gutter (#334) must reserve
// its whole footprint or the viewer's back row slides under it.
describe("ControllerPod footprint vs the board's right gutter", () => {
    it("the pod's width is the constant the gutter reserves, plus its right-4 offset", () => {
        const { container } = renderPod();
        const pod = container.querySelector<HTMLElement>(
            "[data-controller-pod]"
        );
        expect(pod?.style.width).toBe(`${CONTROLLER_POD_WIDTH}px`);
        expect(pod?.className.split(/\s+/)).toContain("right-4");
        expect(RIGHT_GUTTER).toBe(CONTROLLER_POD_WIDTH + 16);
    });
});
