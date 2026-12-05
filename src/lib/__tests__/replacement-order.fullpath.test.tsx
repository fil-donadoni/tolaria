// CR 616.1 (ADR 0190) — the replacement-order choice, FULL PATH: a GRE board
// whose resolving spell is covered by both a source-scoped prevention shield
// (CR 615) and a Reverse Damage shield → the probe raises the choice → the
// wire (`projectPublicState`) → the real `<PendingChoicePrompt>` the chooser
// clicks, and the Space-key primary action → the payload its mutation sends,
// fed to `applyReplacementOrderSubmit` (the primitive `submitReplacementOrder`
// in `convex/game.ts` drives) → the resumed resolution. Both branches of the
// choice, each asserted on the outcome a player observes.
//
// The single-layer suite is `convex/gre/__tests__/replacementOrderChoice.test.ts`.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, fireEvent, waitFor, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import type { PendingChoice } from "~/types/game";
import { GameContext } from "~/hooks/useGameContext";
import {
    PendingChoiceBufferContext,
    type PendingChoiceBuffer,
} from "~/hooks/usePendingChoiceBuffer";
import { MinimizedChoiceContext } from "~/hooks/useMinimizedChoice";
import { usePendingChoicePrimaryAction } from "~/hooks/usePendingChoicePrimaryAction";
import PendingChoicePrompt from "~/components/board/pending-choice-prompt";
import { projectPublicState } from "@convex/gameProjections";
import {
    makePlayer,
    makeState,
    pushSpell,
} from "@convex/cards/__tests__/setup.helper";
import { resolveTopOfStack, type GameState } from "@convex/gre/state";
import { applyReplacementOrderSubmit } from "@convex/gre/pendingChoiceSubmit";

const { mutationSpy } = vi.hoisted(() => ({ mutationSpy: vi.fn() }));
vi.mock("convex/react", () => ({
    useMutation: () => mutationSpy,
}));
vi.mock("~/hooks/useIsPortrait", () => ({
    useIsPortrait: () => false,
}));

/** Lightning Bolt — 3 damage to any target. */
const BOLT = "d573ef03-4730-45aa-93dd-e45ac1dbaf4a";

beforeEach(() => {
    mutationSpy.mockReset();
});

/** p2 casts Lightning Bolt at p1; p1 holds a source-scoped shield on it and a
 *  Reverse Damage shield on it. Resolving raises p1's choice. */
function raisedChoice(): GameState {
    const state = makeState({
        players: [makePlayer("p1"), makePlayer("p2")],
        activePlayerId: "p2",
        priorityPlayerId: "p2",
    });
    const bolt = pushSpell(state, BOLT, "p2", [{ type: "player", id: "p1" }]);
    state.sourcePreventionShields = [{ sourceIds: [bolt.id] }];
    state.damageRedirections = [
        {
            kind: "prevent-from-source-gain-life",
            sourceInstanceId: bolt.id,
            playerId: "p1",
            duration: { phase: "end-of-turn" },
            origin: "Reverse Damage",
        },
    ];
    resolveTopOfStack(state);
    return state;
}

/** The head choice as the wire hands it to `viewerId`. */
function wireChoice(state: GameState, viewerId: string): PendingChoice {
    return projectPublicState(state, 1, viewerId)
        .pendingChoices![0] as PendingChoice;
}

const noopBuffer: PendingChoiceBuffer = {
    buffer: [],
    toggle: () => {},
    clear: () => {},
    submit: async () => {},
    isPending: false,
    lastError: null,
    reportError: () => {},
    dismissError: () => {},
};

function Providers({
    choice,
    playerId,
    children,
}: {
    choice: PendingChoice;
    playerId: string;
    children: ReactNode;
}) {
    const value = {
        gameId: "game-id" as never,
        playerId,
        activePlayerId: "p2",
        priorityPlayerId: choice.playerId,
        phase: "PRECOMBAT_MAIN",
        turn: 1,
        engineTurn: 1,
        stackCount: 1,
        stackItems: [],
        allPlayers: [
            { id: "p1", name: "P1" },
            { id: "p2", name: "P2" },
        ],
        showAllCards: false,
        debugAllActions: false,
        onSwitchGame: () => {},
        pendingChoices: [choice],
    } as unknown as React.ContextType<typeof GameContext>;
    return (
        <GameContext value={value}>
            <PendingChoiceBufferContext value={noopBuffer}>
                <MinimizedChoiceContext
                    value={{
                        isMinimized: false,
                        minimize: () => {},
                        restore: () => {},
                    }}
                >
                    {children}
                </MinimizedChoiceContext>
            </PendingChoiceBufferContext>
        </GameContext>
    );
}

function renderPrompt(choice: PendingChoice, playerId: string) {
    return render(
        <Providers choice={choice} playerId={playerId}>
            <PendingChoicePrompt
                choice={choice}
                playerId={playerId}
                gameId={"game-id" as never}
            />
        </Providers>
    );
}

/** Clicks the option button whose label starts with `labelStart`, and hands
 *  the payload the prompt sent to the server primitive. */
async function pickThroughPrompt(state: GameState, labelStart: string) {
    const { getByRole } = renderPrompt(wireChoice(state, "p1"), "p1");
    fireEvent.click(
        getByRole("button", { name: new RegExp(`^${labelStart}`) })
    );
    await waitFor(() => expect(mutationSpy).toHaveBeenCalledTimes(1));
    const payload = mutationSpy.mock.calls[0][0] as {
        playerId: string;
        optionId: string;
    };
    applyReplacementOrderSubmit(state, {
        playerId: payload.playerId,
        optionId: payload.optionId,
    });
}

describe("CR 616.1 replacement-order choice — GRE → wire → prompt → game.ts", () => {
    it("the chooser's prompt names the event and each effect by card and clause", () => {
        const state = raisedChoice();
        const { getByText, getByRole } = renderPrompt(
            wireChoice(state, "p1"),
            "p1"
        );
        expect(getByText("Apply first")).toBeTruthy();
        expect(
            getByText(
                "Lightning Bolt would deal 3 damage to you. Choose which effect applies first."
            )
        ).toBeTruthy();
        expect(
            getByRole("button", {
                name: "Reverse Damage: prevent this damage and gain 3 life",
            })
        ).toBeTruthy();
        expect(
            getByRole("button", {
                name: "Prevention shield: prevent all damage Lightning Bolt would deal this turn",
            })
        ).toBeTruthy();
    });

    it("picking Reverse Damage first prevents the damage AND gains the life", async () => {
        const state = raisedChoice();
        await pickThroughPrompt(state, "Reverse Damage");
        expect(mutationSpy.mock.calls[0][0]).toEqual({
            gameId: "game-id",
            playerId: "p1",
            optionId: "damageRedirections|0",
        });
        expect(state.players[0].life).toBe(23);
        expect(state.damageRedirections).toBeUndefined();
        expect(state.stack).toEqual([]);
        expect(state.pendingChoices).toBeUndefined();
    });

    it("picking the shield first reproduces the conservative outcome", async () => {
        const state = raisedChoice();
        await pickThroughPrompt(state, "Prevention shield");
        expect(state.players[0].life).toBe(20);
        expect(state.damageRedirections).toHaveLength(1);
        expect(state.stack).toEqual([]);
    });

    it("the Space-key primary action answers with the first offered effect", async () => {
        const state = raisedChoice();
        const choice = wireChoice(state, "p1");
        const { result } = renderHook(() => usePendingChoicePrimaryAction(), {
            wrapper: ({ children }) => (
                <Providers choice={choice} playerId="p1">
                    {children}
                </Providers>
            ),
        });
        expect(result.current?.canConfirm).toBe(true);
        result.current?.confirm();
        await waitFor(() => expect(mutationSpy).toHaveBeenCalledTimes(1));
        expect(mutationSpy.mock.calls[0][0]).toEqual({
            gameId: "game-id",
            playerId: "p1",
            optionId: "source-prevention|0",
        });
    });

    it("the opponent's wire copy carries the pause and the event, not the options", () => {
        const state = raisedChoice();
        const mine = wireChoice(state, "p1");
        const theirs = wireChoice(state, "p2");
        expect(mine.options).toHaveLength(2);
        expect(mine.replacementOrder?.resume).toBe("stack");
        expect(theirs.kind).toBe("replacement-order");
        expect(theirs.playerId).toBe("p1");
        expect(theirs.prompt).toBe(mine.prompt);
        expect(theirs.options).toBeUndefined();
        expect(theirs.replacementOrder).toBeUndefined();
        // The opponent's board renders no option to click.
        const { queryByRole } = renderPrompt(theirs, "p2");
        expect(queryByRole("button", { name: /^Reverse Damage/ })).toBeNull();
    });
});
