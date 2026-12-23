// Full path for the shortcut (CR 733.2a–c): the REGISTERED `game.ts`
// mutations propose a Splinter Twin + Deceiver Exarch loop and answer it, on
// the stub `MutationCtx`, and the other player's client sees the proposal
// through `projectPublicState`. N is the server's, whatever the client sends.
import { describe, expect, it } from "vitest";
import { getShortcutOffer, proposeShortcut, respondToShortcut } from "../game";
import { projectPublicState } from "../gameProjections";
import { DEFAULT_LOOP_REPEAT_CAP } from "../gre/loopCertificate";
import type { Id } from "../_generated/dataModel";
import type { ShortcutOffer } from "../gre/types";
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

describe("the shortcut through the game mutations (CR 733.2)", () => {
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

async function offer(
    harness: MutationStub,
    args: Record<string, unknown>
): Promise<ShortcutOffer | null> {
    return runMutation<Record<string, unknown>, ShortcutOffer | null>(
        getShortcutOffer,
        harness.ctx,
        { gameId: GAME, ...args }
    );
}

describe("the shortcut offer through the game query (CR 733.2a)", () => {
    it("certified steps → the offer carries steps, N and the seq it was certified at, and proposing it queues the same N", async () => {
        const { harness, hostId } = seeded();

        const offered = await offer(harness, {
            playerId: ME,
            steps: twinSteps(hostId),
        });
        // The value crosses the wire as JSON: what the board reads.
        expect(JSON.parse(JSON.stringify(offered))).toEqual({
            seq: 1,
            proposerId: ME,
            steps: twinSteps(hostId),
            repetitions: DEFAULT_LOOP_REPEAT_CAP,
            loopKind: "advantage",
        });
        // A read: nothing persisted.
        expect(harness.writes).toEqual([]);

        await call(harness, proposeShortcut, {
            playerId: ME,
            steps: offered!.steps,
        });
        expect(harness.state().pendingChoices?.[0]?.shortcut?.repetitions).toBe(
            offered!.repetitions
        );

        // The game moved on (a proposal awaits the other player): no offer.
        expect(
            await offer(harness, { playerId: ME, steps: twinSteps(hostId) })
        ).toBeNull();
    });

    it("an uncertified iteration yields no offer", async () => {
        const state = twinBoard("Grizzly Bears", [ME, OPP]);
        const hostId = onBattlefield(state, "Grizzly Bears").id;
        const harness = makeMutationCtx("u", [gameStateSeed(state)]);
        expect(
            await offer(harness, { playerId: ME, steps: twinSteps(hostId) })
        ).toBeNull();
    });

    it("the offer is the proposer's alone: another user cannot read it for their seat", async () => {
        const state = twinBoard("Deceiver Exarch", ["alice", "bob"]);
        const hostId = onBattlefield(state, "Deceiver Exarch").id;
        const asBob = makeMutationCtx("bob", [gameStateSeed(state)]);
        await expect(
            offer(asBob, { playerId: "alice", steps: twinSteps(hostId) })
        ).rejects.toThrow();
        // Bob asking as himself: he does not hold priority — no offer.
        expect(
            await offer(asBob, { playerId: "bob", steps: twinSteps(hostId) })
        ).toBeNull();
        const asAlice = makeMutationCtx("alice", [gameStateSeed(state)]);
        expect(
            (
                await offer(asAlice, {
                    playerId: "alice",
                    steps: twinSteps(hostId),
                })
            )?.repetitions
        ).toBe(DEFAULT_LOOP_REPEAT_CAP);
    });

    it("the offer query declares the steps, never a count", () => {
        const exported = JSON.parse(
            (
                getShortcutOffer as unknown as { exportArgs(): string }
            ).exportArgs()
        ) as { value: Record<string, unknown> };
        expect(Object.keys(exported.value).sort()).toEqual([
            "gameId",
            "playerId",
            "steps",
        ]);
    });
});
