// "{T}: Choose a color. Add one mana of that color unless any player pays {1}.
// Activate only as an instant." (Rhystic Cave). CR 605.1a — a mana ability, so
// it never uses the stack (CR 605.3b), yet it asks as it resolves: the color
// first (CR 608.2d), then the payment, offered to each player from the active
// one on (CR 101.4) until one of them pays (CR 118.12a).
//
// Driven through the registered mutations on the compiled definition.

import { beforeAll, describe, expect, it } from "vitest";
import type { Id } from "../_generated/dataModel";
import { getCardByName } from "../cards";
import { preloadDefinitions } from "../cards/registry";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../cards/__tests__/setup.helper";
import {
    activateManaAbility,
    submitMayPay,
    submitResolutionChoice,
    tapUntap,
} from "../game";
import { projectPublicState } from "../gameProjections";
import type { GameState, PlayerState } from "../gre/state";
import { compiledRhysticCave } from "../oracle/__tests__/compiledDefinition.fixture";
import {
    gameStateSeed,
    makeMutationCtx,
    runMutation,
    type Handler,
} from "./gameMutationHarness.fixture";

const GAME_ID = "game-1" as Id<"games">;
const CAVE = compiledRhysticCave();
const PLAINS = getCardByName("Plains");
const BEARS = getCardByName("Grizzly Bears");
const GROWTH = getCardByName("Wild Growth");
const LANTERN = getCardByName("Chromatic Lantern");

beforeAll(() => {
    preloadDefinitions([CAVE, PLAINS, BEARS, GROWTH, LANTERN]);
});

const land = (defId: string, id: string, playerId: string, extra = {}) =>
    makeInstance(defId, {
        id,
        controllerId: playerId,
        ownerId: playerId,
        ...extra,
    });

/** p1 holds the Cave and priority; each player has one Plains to pay with. */
function board(options: { active?: "p1" | "p2" } = {}): GameState {
    const payer = (id: "p1" | "p2") => [land(PLAINS.id, `plains-${id}`, id)];
    const state = makeState({
        players: [
            makePlayer("p1", {
                battlefield: [land(CAVE.id, "cave", "p1"), ...payer("p1")],
            }),
            makePlayer("p2", { battlefield: payer("p2") }),
        ],
    });
    state.phase = "PRECOMBAT_MAIN";
    state.activePlayerId = options.active ?? "p1";
    state.priorityPlayerId = "p1";
    return state;
}

async function mutate(
    handler: unknown,
    state: GameState,
    playerId: string,
    args: Record<string, unknown>
): Promise<GameState> {
    const stub = makeMutationCtx(playerId, [gameStateSeed(state)]);
    await runMutation(
        handler as Handler<Record<string, unknown>, void>,
        stub.ctx,
        { gameId: GAME_ID, playerId, ...args }
    );
    return stub.state();
}

const activate = (state: GameState) =>
    mutate(activateManaAbility, state, "p1", {
        cardInstanceId: "cave",
        abilityId: CAVE.activatedAbilities![0]!.id,
    });

const pick = (state: GameState, color: string) => {
    const choice = state.pendingChoices![0]!;
    return mutate(submitResolutionChoice, state, choice.playerId, {
        stackItemId: choice.stackItemId,
        step: choice.step,
        choiceId: choice.choiceId,
        cardInstanceIds: [color],
    });
};
const answer = (state: GameState, accept: boolean) =>
    mutate(submitMayPay, state, state.pendingChoices![0]!.playerId, {
        accept,
    });

const seat = (state: GameState, id: string): PlayerState =>
    state.players.find((p) => p.id === id)!;
const asked = (state: GameState) =>
    state.pendingChoices?.map((c) => [c.kind, c.playerId]);
const floating = (state: GameState, id: string) =>
    Object.entries(seat(state, id).manaPool).filter(([, n]) => n);

describe("one mana of a chosen color unless any player pays (CR 118.12a)", () => {
    it("asks the color, then each player from the active one, and adds the mana when nobody pays", async () => {
        const choosing = await activate(board());
        expect(asked(choosing)).toEqual([["option-pick", "p1"]]);
        expect(choosing.priorityPlayerId).toBe("p1");

        const first = await pick(choosing, "G");
        expect(asked(first)).toEqual([["may-pay", "p1"]]);
        const second = await answer(first, false);
        expect(asked(second)).toEqual([["may-pay", "p2"]]);
        expect(second.priorityPlayerId).toBe("p2");

        const done = await answer(second, false);
        expect(floating(done, "p1")).toEqual([["G", 1]]);
        expect(done.pendingChoices ?? []).toEqual([]);
        expect(done.stack).toHaveLength(0);
        expect(done.priorityPlayerId).toBe("p1");
        expect(
            seat(done, "p1").battlefield.find((c) => c.id === "cave")?.isTapped
        ).toBe(true);
    });

    it("adds nothing once its own controller pays, and asks nobody else", async () => {
        const first = await pick(await activate(board()), "U");
        const done = await answer(first, true);
        expect(done.pendingChoices ?? []).toEqual([]);
        expect(floating(done, "p1")).toEqual([]);
        expect(seat(done, "p1").battlefield.every((c) => c.isTapped)).toBe(
            true
        );
        expect(seat(done, "p2").battlefield[0]!.isTapped).toBe(false);
        expect(done.priorityPlayerId).toBe("p1");
    });

    it("adds nothing once the opponent pays", async () => {
        const first = await pick(await activate(board()), "R");
        const done = await answer(await answer(first, false), true);
        expect(floating(done, "p1")).toEqual([]);
        expect(floating(done, "p2")).toEqual([]);
        expect(seat(done, "p2").battlefield[0]!.isTapped).toBe(true);
        expect(done.stack).toHaveLength(0);
        expect(done.priorityPlayerId).toBe("p1");
    });

    it("starts from the active player and gives priority back to the activator (CR 101.4, 117.3c)", async () => {
        const first = await pick(await activate(board({ active: "p2" })), "W");
        expect(asked(first)).toEqual([["may-pay", "p2"]]);
        const second = await answer(first, false);
        expect(asked(second)).toEqual([["may-pay", "p1"]]);
        const done = await answer(second, false);
        expect(floating(done, "p1")).toEqual([["W", 1]]);
        expect(done.activePlayerId).toBe("p2");
        expect(done.priorityPlayerId).toBe("p1");
    });

    it("resolves over a spell on the stack without touching it or the passes made", async () => {
        const state = board();
        pushSpell(state, BEARS.id, "p1");
        state.passCount = 1;
        const first = await pick(await activate(state), "G");
        const done = await answer(await answer(first, false), false);
        expect(floating(done, "p1")).toEqual([["G", 1]]);
        expect(done.stack).toHaveLength(1);
        expect(done.passCount).toBe(1);
        expect(done.priorityPlayerId).toBe("p1");
    });

    it("the tap is final from the moment the color is asked (CR 106.4)", async () => {
        // A second mana ability is what gives the land a tap toggle at all.
        const state = board();
        seat(state, "p1").battlefield.push(land(LANTERN.id, "lantern", "p1"));
        const untap = (at: GameState) =>
            mutate(tapUntap, at, "p1", {
                cardInstanceId: "cave",
                manaChoiceIndex: 0,
            });
        const choosing = await activate(state);
        await expect(untap(choosing)).rejects.toThrow();
        const first = await pick(choosing, "G");
        await expect(untap(first)).rejects.toThrow("Cannot untap");
        const done = await answer(await answer(first, false), false);
        await expect(untap(done)).rejects.toThrow("Cannot untap");
    });

    it("the land is tapped for mana only when it adds some (CR 106.12a)", async () => {
        const enchanted = () => {
            const state = board();
            seat(state, "p1").battlefield.push(
                land(GROWTH.id, "growth", "p1", { attachedTo: "cave" })
            );
            return state;
        };
        const run = async (paid: boolean) => {
            const first = await pick(await activate(enchanted()), "W");
            return answer(await answer(first, false), paid);
        };
        expect(floating(await run(false), "p1")).toEqual([
            ["W", 1],
            ["G", 1],
        ]);
        expect(floating(await run(true), "p1")).toEqual([]);
    });

    it("both prompts reach their player over the wire", async () => {
        const choosing = await activate(board());
        const colors = projectPublicState(choosing, 1, "p1")
            .pendingChoices![0]!;
        expect(colors.options?.map((o) => o.color)).toEqual([
            "W",
            "U",
            "B",
            "R",
            "G",
        ]);
        const second = await answer(await pick(choosing, "G"), false);
        const offer = projectPublicState(second, 2, "p2").pendingChoices![0]!;
        expect(offer).toMatchObject({
            kind: "may-pay",
            playerId: "p2",
            cost: { mana: { X: 1 } },
        });
    });

    it("is refused while a cost is being paid (CR 602.5e)", async () => {
        const casting = board();
        casting.pendingCast = {
            playerId: "p1",
            cardInstanceId: "spell",
            manaCost: { X: 1 },
            tappedLandIds: [],
        };
        await expect(activate(casting)).rejects.toThrow(
            "Activate only as an instant"
        );
        // Nor does a second one answer the payment the first is asking for.
        const two = board();
        seat(two, "p1").battlefield.push(land(CAVE.id, "cave-2", "p1"));
        const first = await pick(await activate(two), "G");
        await expect(
            mutate(activateManaAbility, first, "p1", {
                cardInstanceId: "cave-2",
                abilityId: CAVE.activatedAbilities![0]!.id,
            })
        ).rejects.toThrow("Activate only as an instant");
    });
});
