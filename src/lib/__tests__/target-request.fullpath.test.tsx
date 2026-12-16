// Full path for a target request (issue #11647, CR 601.2c): the real
// `activateAbility` handler parks Teferi's "up to one target" on
// `pendingTarget`; `projectPublicState` puts it on the wire; the pod's
// controller hook states the request from the projected board; its Done
// button dispatches the mutation whose real handler then finalizes it.
import { describe, it, expect, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { activateAbility, confirmTargets } from "@convex/game";
import { teferiTimeRaveler } from "@convex/cards/sets/war/multicolor.cards";
import { projectPublicState } from "@convex/gameProjections";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "@convex/cards/__tests__/setup.helper";
import type { Id } from "@convex/_generated/dataModel";
import {
    gameStateSeed,
    makeMutationCtx,
    runMutation,
    type Handler,
} from "@convex/__tests__/gameMutationHarness.fixture";
import { GameContext } from "~/hooks/useGameContext";
import { controllerPodView } from "../controller-pod-view";

const calls: string[] = [];
vi.mock("convex/react", () => ({
    useMutation: (ref: string) => () => {
        calls.push(ref);
        return Promise.resolve(null);
    },
}));
vi.mock("@convex/_generated/api", () => {
    const names = [
        "cancelCast",
        "cancelActivation",
        "confirmAttackers",
        "declareAttackers",
        "confirmBlockers",
        "confirmDamage",
        "passPriority",
        "autoTapForPayment",
        "autoTapForAttackTax",
        "cancelAttackTax",
        "endTurn",
        "passUntilAction",
        "cancelAutoPass",
        "confirmTargets",
        "cancelTarget",
        "finishAssistCasterMana",
        "declineGenericSubstitution",
    ];
    const game: Record<string, string> = {};
    for (const n of names) game[n] = n;
    return { api: { game } };
});
vi.mock("~/hooks/usePendingChoiceBuffer", () => ({
    usePendingChoiceBuffer: () => ({
        buffer: [],
        toggle: vi.fn(),
        clear: vi.fn(),
        submit: vi.fn(),
        isPending: false,
        lastError: null,
        reportError: vi.fn(),
        dismissError: vi.fn(),
    }),
}));

import { useControllerActions } from "~/hooks/useControllerActions";

const GAME_ID = "game-1" as Id<"games">;
type Args = Record<string, unknown>;

describe("target request — GRE, projection, pod and mutation agree", () => {
    it("states the request and Done finalizes it", async () => {
        const teferi = makeInstance(teferiTimeRaveler().id, {
            id: "teferi1",
            controllerId: "p1",
            ownerId: "p1",
            counters: { loyalty: 4 },
        });
        const top = makeInstance(teferiTimeRaveler().id, {
            id: "top1",
            controllerId: "p1",
            ownerId: "p1",
            zone: "library",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [teferi], library: [top] }),
                makePlayer("p2"),
            ],
            activePlayerId: "p1",
            priorityPlayerId: "p1",
        });
        const harness = makeMutationCtx("p1", [gameStateSeed(state)]);
        await runMutation<Args, void>(
            activateAbility as unknown as Handler<Args, void>,
            harness.ctx,
            {
                gameId: GAME_ID,
                playerId: "p1",
                cardInstanceId: "teferi1",
                abilityId: "teferi-time-raveler-minus3",
            }
        );

        const projected = projectPublicState(harness.state(), 1, "p1");
        const ctx = {
            ...projected,
            gameId: GAME_ID,
            playerId: "p1",
            allPlayers: projected.players,
            stackCount: 0,
            stackItems: [],
        } as unknown as NonNullable<React.ContextType<typeof GameContext>>;
        const wrapper = ({ children }: { children: ReactNode }) => (
            <GameContext value={ctx}>{children}</GameContext>
        );
        const { result } = renderHook(() => useControllerActions(), {
            wrapper,
        });
        const { request, requestProgress, requestDetail, actions, cue } =
            result.current;
        expect(request).toBe("targets");
        expect(requestProgress).toBe("0 of 1");
        expect(requestDetail).toContain("Teferi");

        const view = controllerPodView({
            cue,
            request,
            progress: requestProgress,
            detail: requestDetail,
            actions,
            stackCount: 0,
            destination: undefined,
            botThinking: false,
        });
        expect(view.mode).toBe("request");
        expect(view.primary.label).toBe("Done");
        expect(view.primary.action?.disabled).toBe(false);
        expect(view.secondary.map((s) => s.label)).toEqual(["Cancel"]);

        calls.length = 0;
        view.primary.action!.onClick();
        await Promise.resolve();
        expect(calls).toEqual(["confirmTargets"]);

        await runMutation<Args, void>(
            confirmTargets as unknown as Handler<Args, void>,
            harness.ctx,
            { gameId: GAME_ID, playerId: "p1" }
        );
        expect(harness.state().pendingTarget).toBeUndefined();
    });
});
