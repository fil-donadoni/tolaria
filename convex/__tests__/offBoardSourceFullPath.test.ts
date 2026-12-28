// CR 609.7a — "a source of your choice" may be an object an ability on the
// stack refers to "even if that object is no longer in the zone it used to
// be in". Driven through the REGISTERED `game.ts` mutations with the compact
// save form in between: the opponent sacrifices Mogg Fanatic aiming at me, I
// respond with Circle of Protection: Red, the client sees the departed
// Fanatic offered and says where it is, and picking it prevents the damage.
import { describe, expect, it } from "vitest";
import {
    activateAbility,
    passPriority,
    selectTargets,
    submitResolutionChoice,
} from "../game";
import { projectPublicState } from "../gameProjections";
import { getDefinition } from "../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../cards/__tests__/setup.helper";
import { getPlayer, type GameState } from "../gre/state";
import type { Id } from "../_generated/dataModel";
import {
    gameStateSeed,
    makeMutationCtx,
    runMutation,
    type MutationStub,
} from "./gameMutationHarness.fixture";

const GAME = "game-1" as Id<"games">;
const ME = "u-p1";
const OPP = "u-p2";
const FANATIC = getDefinition("ca2ecfd4-c874-4468-8601-87aa110d5a00");
const CIRCLE = getDefinition("b3dd94c5-42f6-4148-be6e-2a3a4226cc0e");

function board(): GameState {
    return makeState({
        players: [
            makePlayer(ME, {
                life: 20,
                battlefield: [
                    makeInstance(CIRCLE.id, {
                        id: "circle",
                        controllerId: ME,
                        ownerId: ME,
                    }),
                ],
                manaPool: { W: 0, U: 0, B: 0, R: 0, G: 0, C: 1 },
            }),
            makePlayer(OPP, {
                battlefield: [
                    makeInstance(FANATIC.id, {
                        id: "fanatic",
                        controllerId: OPP,
                        ownerId: OPP,
                    }),
                ],
            }),
        ],
        activePlayerId: OPP,
        priorityPlayerId: OPP,
        phase: "PRECOMBAT_MAIN",
    });
}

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

/** Passes priority until `done` holds (a guard bounds the loop). */
async function passUntil(
    harness: MutationStub,
    done: (s: GameState) => boolean
): Promise<void> {
    for (let guard = 0; guard < 8; guard++) {
        const live = harness.state();
        if (done(live)) return;
        await call(harness, passPriority, { playerId: live.priorityPlayerId });
    }
    throw new Error("passUntil: condition never held");
}

describe("a sacrificed source chosen through the game mutations (CR 609.7a)", () => {
    it("Circle of Protection: Red offers the sacrificed Mogg Fanatic, and picking it prevents its damage", async () => {
        const harness = makeMutationCtx("u", [gameStateSeed(board())]);
        await call(harness, activateAbility, {
            playerId: OPP,
            cardInstanceId: "fanatic",
            abilityId: FANATIC.activatedAbilities![0]!.id,
        });
        await call(harness, selectTargets, {
            playerId: OPP,
            targets: [{ targetType: "player", targetId: ME }],
        });
        expect(
            getPlayer(harness.state(), OPP).graveyard.map((c) => c.id)
        ).toEqual(["fanatic"]);
        await passUntil(harness, (s) => s.priorityPlayerId === ME);
        await call(harness, activateAbility, {
            playerId: ME,
            cardInstanceId: "circle",
            abilityId: CIRCLE.activatedAbilities![0]!.id,
        });
        await passUntil(harness, (s) => (s.pendingChoices?.length ?? 0) > 0);

        const choice = projectPublicState(harness.state(), 1, ME)
            .pendingChoices![0]!;
        expect(choice.kind).toBe("pick-source");
        expect(choice.offBoardCandidates).toEqual([
            {
                id: choice.candidateIds![0],
                cardId: FANATIC.id,
                location: "graveyard",
            },
        ]);
        expect(choice.candidateIds).toHaveLength(1);
        await call(harness, submitResolutionChoice, {
            playerId: ME,
            stackItemId: choice.stackItemId,
            step: choice.step,
            choiceId: choice.choiceId,
            cardInstanceIds: choice.candidateIds,
        });
        await passUntil(harness, (s) => s.stack.length === 0);
        expect(getPlayer(harness.state(), ME).life).toBe(20);
        expect(harness.state().preventionEffects).toBeUndefined();
    });
});
