// Integration: the Bot plays a BEHOLD land across the GRE → game.ts → driver
// boundary (CR 701.4a, issue #10531) — Theorist's Sanctum, "As this land
// enters, you may behold a Jace. If you don't, this land enters tapped."
// Drives the SAME pure GRE primitives the real `playCard` /
// `submitLandEntryChoice` mutations call, in the order the executor fires
// them, against a state that crossed the real wire projection: the suspend,
// the Bot's OwedChoice (`affordable`, priced through `gre/behold.ts`), its
// minimal-legal policy, the action→Move translator and the executor. A Bot
// that judged an impossible behold affordable would submit an accept the
// server refuses and re-answer forever.

import { describe, expect, it } from "vitest";
import { getCardByName } from "@convex/cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "@convex/cards/__tests__/setup.helper";
import { type CardInstanceState, type GameState } from "@convex/gre/state";
import { applyPlayLand } from "@convex/gre/playLand";
import { applyLandEntrySubmit } from "@convex/gre/pendingChoiceSubmit";
import { projectPublicState } from "@convex/gameProjections";
import { chooseOwedChoiceAction } from "../brain";
import { buildBotView, botActionToMove } from "../bot-view";
import { executeMove, type MoveMutations } from "../executor";

const HUMAN = "u1-p1";
const BOT = "u1-p2";
const id = (name: string) => getCardByName(name).id;

function engineMutations(state: GameState): MoveMutations {
    const reject = () => {
        throw new Error("unexpected mutation in behold-land flow");
    };
    return new Proxy({} as MoveMutations, {
        get(_target, key) {
            if (key === "playCard")
                return async ({
                    playerId,
                    cardInstanceId,
                }: {
                    playerId: string;
                    cardInstanceId: string;
                }) => {
                    const p = state.players.find((x) => x.id === playerId)!;
                    applyPlayLand(state, p, cardInstanceId);
                };
            if (key === "submitLandEntryChoice")
                return async (args: {
                    playerId: string;
                    accept: boolean;
                    beholdIds?: string[];
                }) => {
                    applyLandEntrySubmit(state, args);
                };
            return reject;
        },
    });
}

function botHolding(extra: CardInstanceState[]): GameState {
    const land = makeInstance(id("Theorist's Sanctum"), {
        id: "sanctum",
        controllerId: BOT,
        ownerId: BOT,
        zone: "hand",
    });
    return makeState({
        players: [
            makePlayer(HUMAN),
            makePlayer(BOT, { hand: [land, ...extra] }),
        ],
        activePlayerId: BOT,
        priorityPlayerId: BOT,
    });
}

/** Plays the land as the Bot and answers the owed choice; returns the
 *  `affordable` the Bot's OwedChoice priced the behold at. */
async function runBotPlay(state: GameState): Promise<boolean | undefined> {
    const ctx = {
        gameId: "g" as never,
        botId: BOT,
        mutations: engineMutations(state),
    };
    await executeMove({ kind: "play-land", cardInstanceId: "sanctum" }, ctx);
    expect(state.pendingChoices?.[0]?.kind).toBe("land-entry-tapped");
    const view = buildBotView(projectPublicState(state, 1, BOT), BOT);
    const affordable = view.owedChoice!.affordable;
    const action = chooseOwedChoiceAction(view.owedChoice!);
    const move = botActionToMove(
        action,
        projectPublicState(state, 1, BOT),
        BOT
    );
    expect(move).not.toBeNull();
    await executeMove(move!, ctx);
    expect(state.pendingChoices ?? []).toHaveLength(0);
    return affordable;
}

const sanctumTapped = (state: GameState) =>
    state.players
        .find((p) => p.id === BOT)!
        .battlefield.find((c) => c.id === "sanctum")!.isTapped;

describe("bot behold-land full path (CR 701.4a)", () => {
    it("beholds the Jace in its hand and enters untapped", async () => {
        const state = botHolding([
            makeInstance(id("Jace, the Mind Sculptor"), {
                id: "jace",
                controllerId: BOT,
                ownerId: BOT,
                zone: "hand",
            }),
        ]);
        expect(await runBotPlay(state)).toBe(true);
        expect(sanctumTapped(state)).toBe(false);
    });

    it("with no Jace, declines (unaffordable) and enters tapped — never a refused accept", async () => {
        const state = botHolding([
            makeInstance(id("Island"), {
                id: "island",
                controllerId: BOT,
                ownerId: BOT,
                zone: "hand",
            }),
        ]);
        expect(await runBotPlay(state)).toBe(false);
        expect(sanctumTapped(state)).toBe(true);
    });
});
