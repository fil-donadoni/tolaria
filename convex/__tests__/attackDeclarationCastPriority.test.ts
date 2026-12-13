// CR 508.1 / 117.3c — a spell cast while the active player's attack
// declaration is still open, walked through the REGISTERED `game.ts`
// mutations (issue #12566).
//
// A cast hands the response window to the opponent and parks a single-shot
// pass for the caster (`placePriorityAfterStackPush`). Inside an open
// declaration that hand-off parked the game: the opponent's pass is refused
// until attackers are declared, and only the active player holding priority
// may declare them. A vs-AI game froze there and the Bot conceded. The caster
// keeps priority instead, declares, and the round proceeds.
import { describe, expect, it } from "vitest";
import { announceCast, confirmAttackers, passPriority } from "../game";
import { preloadDefinitions } from "../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../cards/__tests__/setup.helper";
import type { CardDefinition } from "../cards/types";
import { computeExpectedInput } from "../gre/expectedInput";
import { getPlayer, type GameState } from "../gre/state";
import { placePriorityAfterStackPush } from "../gre/stackPushPriority";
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
const INSTANT = "synthetic-declaration-window-instant";

preloadDefinitions([
    {
        id: INSTANT,
        name: "Synthetic declaration-window instant",
        rarity: "common",
        manaCost: { B: 1 },
        types: ["Instant"],
        effects: [{ op: "gainLife", player: "controller", amount: 3 }],
    } as CardDefinition,
]);

function openDeclaration(): GameState {
    return makeState({
        players: [
            makePlayer(ME, {
                hand: [
                    makeInstance(INSTANT, {
                        id: "spell",
                        controllerId: ME,
                        ownerId: ME,
                        zone: "hand",
                    }),
                ],
                manaPool: { W: 0, U: 0, B: 1, R: 0, G: 0, C: 0 },
            }),
            makePlayer(OPP),
        ],
        activePlayerId: ME,
        priorityPlayerId: ME,
        phase: "DECLARE_ATTACKERS",
        combat: {
            attackerIds: [],
            confirmed: false,
            blockerAssignments: {},
            blockersConfirmed: false,
        },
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

describe("a cast inside an open attack declaration (CR 508.1, CR 117.3c)", () => {
    it("leaves priority with the declarer, who declares and then passes", async () => {
        const harness = makeMutationCtx("u", [
            gameStateSeed(openDeclaration()),
        ]);
        await call(harness, announceCast, {
            playerId: ME,
            cardInstanceId: "spell",
        });

        const afterCast = harness.state();
        expect(afterCast.stack.map((s) => s.id)).toEqual(["spell"]);
        expect(afterCast.priorityPlayerId).toBe(ME);
        expect(afterCast.singleShotAutoPass).toBeUndefined();
        expect(computeExpectedInput(afterCast)).toEqual({
            kind: "priority",
            playerId: ME,
        });

        await call(harness, confirmAttackers, { playerId: ME });
        expect(harness.state().combat?.confirmed).toBe(true);
        expect(harness.state().priorityPlayerId).toBe(ME);

        await call(harness, passPriority, { playerId: ME });
        expect(harness.state().priorityPlayerId).toBe(OPP);
        await call(harness, passPriority, { playerId: OPP });

        const resolved = harness.state();
        expect(resolved.stack).toHaveLength(0);
        expect(getPlayer(resolved, ME).life).toBe(23);
    });

    // The mutations refuse the non-active seat here (the Expected Input is the
    // declarer's), but a loaded position can put an object on the stack for
    // it (the Blade's `activateAbilityOnState`). Keeping priority with THAT
    // seat would park the game the same way with the seats swapped: the
    // hand-off already lands on the declarer.
    it("a non-active player's object hands priority to the declarer", () => {
        const state = openDeclaration();
        state.priorityPlayerId = OPP;
        placePriorityAfterStackPush(state, OPP, false);
        expect(state.priorityPlayerId).toBe(ME);
        expect(state.singleShotAutoPass).toBe(OPP);
        expect(state.passCount).toBe(0);
    });
});
