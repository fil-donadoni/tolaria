// An alternative cost whose HAND leg names the spell's announced X (CR 118.9 /
// 107.3a): "You may exile a black card with mana value X from your hand rather
// than pay this spell's mana cost" (the Shoal cycle). X is announced first
// (CR 601.2b), then the pitched card must have exactly that mana value; the
// same X is what the spell's "-X/-X" reads on resolution.
//
// Driven through the REGISTERED mutation handlers (`gameMutationHarness`): the
// announcement's affordability check, the targeted commit in
// `finalizeTargetSelection` and the hand picker it builds.

import { describe, expect, it } from "vitest";
import {
    announceCast,
    recordCastAlternativeHandCostPick,
    selectTarget,
} from "../game";
import { getCardByName } from "../cards";
import { makePlayer, makeState } from "../cards/__tests__/setup.helper";
import {
    announceableXForHandLeg,
    canPayAlternativeCost,
    withAnnouncedX,
} from "../gre/alternativeCost";
import { resolveTopOfStack, type GameState } from "../gre/state";
import { getEffectiveToughness } from "../gre/layers";
import type { Id } from "../_generated/dataModel";
import {
    gameStateSeed,
    makeMutationCtx,
    runMutation,
    type Handler,
} from "./gameMutationHarness.fixture";
import {
    ANNOUNCED_X_PITCH_ID,
    PITCH_BLACK_MANA_VALUE_X,
} from "../gre/__tests__/fixtures/announcedXPitchProbe.fixture";
import { ownedCard } from "../gre/__tests__/fixtures/altCostGraveyardExileProbe.fixture";

const GAME_ID = "game-1" as Id<"games">;
const RITUAL = getCardByName("Dark Ritual").id; // {B}, mana value 1
const TERROR = getCardByName("Terror").id; // {1}{B}, mana value 2
const BOLT = getCardByName("Lightning Bolt").id; // {R}, red
const SPECTER = getCardByName("Hypnotic Specter").id; // 2/2 target

type AnnounceArgs = {
    gameId: Id<"games">;
    playerId: string;
    cardInstanceId: string;
    alternativeCostId?: string;
    chosenX?: number;
};
type SelectTargetArgs = {
    gameId: Id<"games">;
    playerId: string;
    targetType: "permanent";
    targetId: string;
};

/** p1 holds the probe, two Dark Rituals, a Terror and a Lightning Bolt, and
 *  no lands; p2 controls a 2/2. */
function board(): GameState {
    return makeState({
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        players: [
            makePlayer("p1", {
                hand: [
                    ownedCard(ANNOUNCED_X_PITCH_ID, "probe", "p1", "hand"),
                    ownedCard(RITUAL, "ritual-a", "p1", "hand"),
                    ownedCard(RITUAL, "ritual-b", "p1", "hand"),
                    ownedCard(TERROR, "terror", "p1", "hand"),
                    ownedCard(BOLT, "bolt", "p1", "hand"),
                ],
            }),
            makePlayer("p2", {
                battlefield: [
                    ownedCard(SPECTER, "specter", "p2", "battlefield"),
                ],
            }),
        ],
    });
}

async function announce(
    harness: ReturnType<typeof makeMutationCtx>,
    chosenX: number
) {
    await runMutation<AnnounceArgs, void>(
        announceCast as unknown as Handler<AnnounceArgs, void>,
        harness.ctx,
        {
            gameId: GAME_ID,
            playerId: "p1",
            cardInstanceId: "probe",
            alternativeCostId: PITCH_BLACK_MANA_VALUE_X.id,
            chosenX,
        }
    );
}

async function target(harness: ReturnType<typeof makeMutationCtx>) {
    await runMutation<SelectTargetArgs, void>(
        selectTarget as unknown as Handler<SelectTargetArgs, void>,
        harness.ctx,
        {
            gameId: GAME_ID,
            playerId: "p1",
            targetType: "permanent",
            targetId: "specter",
        }
    );
}

describe("withAnnouncedX — the hand leg at the announced X (CR 107.3a)", () => {
    it("compares the announced number, and drops the clause when no X is announced yet", () => {
        expect(
            withAnnouncedX(PITCH_BLACK_MANA_VALUE_X, 2).hand?.requirements[0]
                ?.filter
        ).toEqual({ color: "B", manaValueEquals: 2 });
        expect(
            withAnnouncedX(PITCH_BLACK_MANA_VALUE_X, undefined).hand
                ?.requirements[0]?.filter
        ).toEqual({ color: "B" });
    });

    it("announceable X values are the mana values of the black cards in hand", () => {
        const p1 = board().players[0]!;
        expect(
            announceableXForHandLeg(p1, PITCH_BLACK_MANA_VALUE_X, "probe")
        ).toEqual([1, 2]);
    });

    it("canPayAlternativeCost holds only at an X some black card in hand matches", () => {
        const state = board();
        const pay = (x: number | undefined) =>
            canPayAlternativeCost(
                state,
                "p1",
                PITCH_BLACK_MANA_VALUE_X,
                "probe",
                x
            );
        expect(pay(2)).toBe(true);
        expect(pay(3)).toBe(false);
        expect(pay(0)).toBe(false);
        expect(pay(undefined)).toBe(true);
    });
});

describe("announced-X pitch — game.ts (CR 118.9 / 601.2b / 107.3a)", () => {
    it("X = 2: exiles the one black card of mana value 2, and the -X/-X reads 2", async () => {
        const harness = makeMutationCtx("p1", [gameStateSeed(board())]);
        await announce(harness, 2);
        await target(harness);
        const state = harness.state();
        const p1 = state.players[0]!;
        expect(p1.exile.map((c) => c.id)).toEqual(["terror"]);
        expect(p1.hand.map((c) => c.id)).toEqual([
            "ritual-a",
            "ritual-b",
            "bolt",
        ]);
        expect(state.stack.map((s) => s.id)).toEqual(["probe"]);
        expect(state.stack[0]!.chosenX).toBe(2);
        resolveTopOfStack(state);
        const specter = state.players[1]!.battlefield.find(
            (c) => c.id === "specter"
        );
        expect(specter && getEffectiveToughness(state, specter)).toBe(0);
    });

    it("X = 1: parks on a picker that admits only the mana-value-1 black cards", async () => {
        const harness = makeMutationCtx("p1", [gameStateSeed(board())]);
        await announce(harness, 1);
        await target(harness);
        const state = harness.state();
        expect(state.stack).toEqual([]);
        expect(
            state.pendingCast?.alternativeCostHandChoice?.requirements
        ).toEqual([{ filter: { color: "B", manaValueEquals: 1 }, count: 1 }]);
        expect(() =>
            recordCastAlternativeHandCostPick(state, "p1", ["terror"])
        ).toThrow(/do not match/);
        recordCastAlternativeHandCostPick(state, "p1", ["ritual-b"]);
    });

    it("X = 3 is refused: no black card in hand has mana value 3", async () => {
        const harness = makeMutationCtx("p1", [gameStateSeed(board())]);
        await expect(announce(harness, 3)).rejects.toThrow(
            /Can't pay the alternative cost/
        );
        expect(harness.state().players[0]!.exile).toEqual([]);
    });
});
