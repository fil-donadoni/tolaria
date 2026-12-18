// Full path for the shortcut (CR 732.2a–c): the REGISTERED `game.ts`
// mutations propose a Splinter Twin + Deceiver Exarch loop and answer it, on
// the stub `MutationCtx`, and the other player's client sees the proposal
// through `projectPublicState`. N is the server's, whatever the client sends.
import { describe, expect, it } from "vitest";
import { proposeShortcut, respondToShortcut } from "../game";
import { projectPublicState } from "../gameProjections";
import { DEFAULT_LOOP_REPEAT_CAP } from "../gre/loopCertificate";
import type { Id } from "../_generated/dataModel";
import {
    onBattlefield,
    tokenCount,
    twinBoard,
    twinSteps,
} from "../gre/__tests__/shortcutBoard.fixture";
import {
    gameStateSeed,
    makeMutationCtx,
    runMutation,
    type MutationStub,
} from "./gameMutationHarness.fixture";

const GAME = "game-1" as Id<"games">;
const ME = "u-p1";
const OPP = "u-p2";

async function call(
    harness: MutationStub,
    fn: unknown,
    args: Record<string, unknown>
): Promise<void> {
    await runMutation<Record<string, unknown>, unknown>(fn, harness.ctx, {
        gameId: GAME,
        ...args,
    });
}

function seeded(): { harness: MutationStub; hostId: string } {
    const state = twinBoard("Deceiver Exarch", [ME, OPP]);
    const hostId = onBattlefield(state, "Deceiver Exarch").id;
    return {
        harness: makeMutationCtx("u", [gameStateSeed(state)]),
        hostId,
    };
}

/** How many saved states owed the other player a prompt. */
function promptsOwedTo(seat: string, states: { expectedInput?: unknown }[]) {
    return states.filter(
        (s) =>
            (s.expectedInput as { kind?: string; playerId?: string })?.kind ===
                "choice" &&
            (s.expectedInput as { playerId?: string }).playerId === seat
    ).length;
}

describe("the shortcut through the game mutations (CR 732.2)", () => {
    it("propose → one prompt to the other player, intact on their client → accept takes N repetitions through the stack", async () => {
        const { harness, hostId } = seeded();
        const saved: { expectedInput?: unknown }[] = [];

        // A client-supplied count is not an argument: the handler ignores it
        // and the server derives N from the certificate.
        await call(harness, proposeShortcut, {
            playerId: ME,
            steps: twinSteps(hostId),
            repetitions: 999,
        });
        saved.push(harness.state());

        const proposal = harness.state().pendingChoices?.[0]?.shortcut;
        expect(proposal?.repetitions).toBe(DEFAULT_LOOP_REPEAT_CAP);

        const view = projectPublicState(harness.state(), 2, OPP);
        expect(view.pendingChoices).toHaveLength(1);
        expect(view.pendingChoices![0]).toMatchObject({
            kind: "shortcut-response",
            playerId: OPP,
            shortcut: {
                proposerId: ME,
                steps: twinSteps(hostId),
                repetitions: DEFAULT_LOOP_REPEAT_CAP,
                loopKind: "advantage",
            },
        });

        await call(harness, respondToShortcut, { playerId: OPP });
        saved.push(harness.state());

        const state = harness.state();
        expect(tokenCount(state, ME)).toBe(DEFAULT_LOOP_REPEAT_CAP);
        expect(state.stack).toHaveLength(0);
        expect(state.expectedInput).toEqual({ kind: "priority", playerId: ME });
        // One prompt for N repetitions — never one per repetition.
        expect(promptsOwedTo(OPP, saved)).toBe(1);
    });

    it("the proposal mutation declares no count argument", () => {
        const exported = JSON.parse(
            (
                proposeShortcut as unknown as { exportArgs(): string }
            ).exportArgs()
        ) as { value: Record<string, unknown> };
        expect(Object.keys(exported.value).sort()).toEqual([
            "gameId",
            "playerId",
            "steps",
        ]);
    });

    it("a deviation at k through the mutation hands the other player priority after k − 1 repetitions", async () => {
        const { harness, hostId } = seeded();
        await call(harness, proposeShortcut, {
            playerId: ME,
            steps: twinSteps(hostId),
        });
        await call(harness, respondToShortcut, {
            playerId: OPP,
            deviateAt: 2,
        });
        const state = harness.state();
        expect(tokenCount(state, ME)).toBe(1);
        expect(state.stack).toHaveLength(1);
        expect(state.expectedInput).toEqual({
            kind: "priority",
            playerId: OPP,
        });
    });
});
