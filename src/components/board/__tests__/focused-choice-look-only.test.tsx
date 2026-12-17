// While a Focused Choice is open or collapsed the board is LOOK-ONLY (PRD
// issue #11621 § B, issue #11648): no click acts on a permanent, no key passes
// or answers, and the card preview keeps working. Rendered through the real
// battlefield and the real controller, so the gates under test are the ones a
// player meets.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { getCardByName } from "@convex/cards";
import type { CardInstance, PendingChoice, PendingTarget } from "~/types/game";
import {
    makeTestPlayer,
    noopPendingChoiceBuffer,
    renderWithBoardContext,
} from "~/lib/testing/board-context";

const calls: string[] = [];
vi.mock("@convex/_generated/api", () => ({
    api: {
        game: new Proxy({}, { get: (_t, name) => String(name) }),
    },
}));
vi.mock("convex/react", () => ({
    useMutation: (ref: unknown) => () => {
        calls.push(String(ref));
        return Promise.resolve(null);
    },
    useQuery: () => undefined,
}));
vi.mock("../hotkeys-legend", () => ({ default: () => <div /> }));

import { MinimizedChoiceContext } from "~/hooks/useMinimizedChoice";
import BoardArrowLayers from "../board-arrow-layers";
import BoardBattlefield from "../board-battlefield";
import ControllerPod from "../controller-pod";
import PlayerGraveyard from "../player-graveyard";
import { resetPreviewSingleton } from "../../cards/card-preview-singleton";

const forest: CardInstance = {
    id: "forest1",
    card: { id: getCardByName("Forest").id },
    controllerId: "me",
    ownerId: "me",
    zone: "battlefield",
    isTapped: false,
    types: ["Land"],
    subtypes: ["Forest"],
};

const SCRY: PendingChoice = {
    stackItemId: "s1",
    step: 0,
    choiceId: "c1",
    playerId: "me",
    kind: "order-top",
    zone: "library",
    destination: "library-bottom",
    candidateIds: ["a", "b"],
    count: { min: 0, max: 2 },
    prompt: "Scry",
};

/** CR 603.3d — a trigger's "up to one target card from a graveyard". */
const GRAVEYARD_TARGET: PendingTarget = {
    playerId: "me",
    kind: "trigger",
    cardInstanceId: "trig1",
    targetType: "card",
    zone: "graveyard",
    controller: "any",
    count: { min: 0, max: 1 },
    selected: [],
};

const submit = vi.fn(() => Promise.resolve());
const toggle = vi.fn();

function renderBoard(
    choice: PendingChoice | undefined,
    collapsed: boolean,
    pendingTarget?: PendingTarget
) {
    const me = makeTestPlayer({ battlefield: [forest] });
    return renderWithBoardContext(
        <MinimizedChoiceContext
            value={{
                isMinimized: collapsed,
                minimize: () => {},
                restore: () => {},
            }}
        >
            <BoardBattlefield player={me} />
            <ControllerPod onOpenMenu={() => {}} />
            <BoardArrowLayers stack={[]} />
        </MinimizedChoiceContext>,
        {
            ctx: {
                allPlayers: [me, makeTestPlayer({ id: "opp" })],
                pendingChoices: choice ? [choice] : undefined,
                pendingTarget,
            },
            buffer: { ...noopPendingChoiceBuffer, submit, toggle },
            skipPhaseToggle: () => {},
            minimizedChoice: false,
        }
    );
}

const permanent = () =>
    document.querySelector<HTMLElement>(
        '[data-arrow-anchor-permanent="forest1"]'
    )!;

function pressEveryPassKey() {
    for (const init of [
        { code: "Space", key: " " },
        { code: "Enter", key: "Enter" },
        { code: "KeyP", key: "p" },
        { code: "KeyU", key: "u" },
    ])
        fireEvent.keyDown(window, init);
}

beforeEach(() => {
    calls.length = 0;
    submit.mockClear();
    toggle.mockClear();
});
afterEach(() => {
    cleanup();
    resetPreviewSingleton();
});

describe("the board under a Focused Choice", () => {
    it("control: with nothing pending the same gestures DO act", () => {
        renderBoard(undefined, false);
        pressEveryPassKey();
        expect(calls).toContain("passPriority");
        cleanup();
        renderBoard(undefined, false);
        fireEvent.click(permanent());
        expect(calls).toContain("tapUntap");
    });

    it.each([
        ["a choice, open", SCRY, undefined, false],
        ["a choice, collapsed", SCRY, undefined, true],
        ["a graveyard target, open", undefined, GRAVEYARD_TARGET, false],
        ["a graveyard target, collapsed", undefined, GRAVEYARD_TARGET, true],
    ])(
        "%s: no click, pass or key reaches the game, and the preview still opens",
        (_name, choice, pendingTarget, collapsed) => {
            renderBoard(choice, collapsed, pendingTarget);
            fireEvent.click(permanent());
            pressEveryPassKey();
            expect(calls).toEqual([]);
            expect(submit).not.toHaveBeenCalled();

            const card = permanent().querySelector<HTMLElement>(
                "[data-card-tilt-root]"
            )!;
            fireEvent.pointerDown(card, { button: 2 });
            fireEvent(window, new Event("pointerup"));
            expect(
                document.querySelector("[data-card-preview-anchored]")
            ).toBeTruthy();
        }
    );

    it("the graveyard offers no play or activation behind it", () => {
        const me = makeTestPlayer({
            graveyard: [
                {
                    ...forest,
                    id: "gy1",
                    zone: "graveyard",
                    legalActions: ["play"],
                },
            ],
        });
        const open = (
            pendingChoices?: PendingChoice[],
            pendingTarget?: PendingTarget
        ) =>
            renderWithBoardContext(
                <PlayerGraveyard player={me} open onOpenChange={() => {}} />,
                { ctx: { allPlayers: [me], pendingChoices, pendingTarget } }
            );
        open();
        expect(screen.getByRole("button", { name: "Play" })).toBeTruthy();
        cleanup();
        open([SCRY]);
        expect(screen.queryByRole("button", { name: "Play" })).toBeNull();
        cleanup();
        // A graveyard target is picked in its own container: the pile behind
        // it offers neither its actions nor the pick.
        open(undefined, GRAVEYARD_TARGET);
        expect(screen.queryByRole("button", { name: "Play" })).toBeNull();
        calls.length = 0;
        for (const el of screen.getByRole("dialog").querySelectorAll("button"))
            if (el.querySelector("img")) fireEvent.click(el);
        expect(calls).toEqual([]);
    });

    it("collapsed graveyard target: no permanent of the wanted type reads as a target", () => {
        const wanted = { targetType: "Land", controller: "you", count: 1 };
        renderBoard(undefined, true, {
            ...GRAVEYARD_TARGET,
            ...wanted,
            zone: "battlefield",
        } as PendingTarget);
        expect(document.querySelector(".card-ring-candidate")).toBeTruthy();
        cleanup();
        renderBoard(undefined, true, {
            ...GRAVEYARD_TARGET,
            ...wanted,
        } as PendingTarget);
        expect(permanent()).toBeTruthy();
        expect(document.querySelector(".card-ring-candidate")).toBeNull();
    });

    it("collapsed graveyard target: Escape and right-click never cancel it", () => {
        renderBoard(undefined, true, GRAVEYARD_TARGET);
        fireEvent.keyDown(window, { key: "Escape", code: "Escape" });
        fireEvent.contextMenu(permanent());
        expect(calls).toEqual([]);
        expect(document.querySelector("[data-targeting-mode]")).toBeNull();
        expect(screen.getByText("Back to the choice")).toBeTruthy();
        expect(screen.queryByRole("button", { name: /cancel/i })).toBeNull();
    });

    it("collapsed: the controller offers the way back and no pass", () => {
        renderBoard(SCRY, true);
        expect(screen.getByText("Back to the choice")).toBeTruthy();
        expect(screen.queryByRole("button", { name: /pass/i })).toBeNull();
    });

    it("a choice answered ON the board keeps its clicks and its confirm key", () => {
        renderBoard(
            {
                ...SCRY,
                kind: "choose-permanents",
                zone: "battlefield",
                destination: undefined,
                candidateIds: ["forest1"],
            },
            false
        );
        fireEvent.click(permanent());
        expect(toggle).toHaveBeenCalledWith("forest1");
        pressEveryPassKey();
        expect(submit).toHaveBeenCalled();
    });
});
