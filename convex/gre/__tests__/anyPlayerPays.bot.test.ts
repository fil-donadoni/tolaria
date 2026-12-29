// "unless any player pays {1}" (CR 118.12a, Rhystic Cave) — the Bot's seams on
// an offer that goes round the table: whoever is asked has an answer the search
// can play, accept included, and the round goes on from that answer.
import { beforeAll, describe, expect, it } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { getCardByName, preloadDefinitions } from "../../cards";
import { compiledRhysticCave } from "../../oracle/__tests__/compiledDefinition.fixture";
import { buildActivatedAbilityStackItem } from "../activationCommit";
import { choiceCandidates } from "../ai/choiceCandidates";
import type { Move } from "../moves";
import { applyPendingChoiceSubmit } from "../pendingChoiceSubmit";
import { applyMoveInSearch, search } from "../search";
import { resolveTopOfStack, type GameState } from "../state";

const CAVE = compiledRhysticCave();
const PLAINS = getCardByName("Plains");

beforeAll(() => {
    preloadDefinitions([CAVE, PLAINS]);
});

/** p1 has activated the Cave and picked green; the first player is asked. */
function atTheOffer(): GameState {
    const land = (defId: string, id: string, playerId: string) =>
        makeInstance(defId, {
            id,
            controllerId: playerId,
            ownerId: playerId,
        });
    const cave = land(CAVE.id, "cave", "p1");
    cave.isTapped = true;
    const state = makeState({
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        players: [
            makePlayer("p1", {
                battlefield: [cave, land(PLAINS.id, "plains-p1", "p1")],
            }),
            makePlayer("p2", {
                battlefield: [land(PLAINS.id, "plains-p2", "p2")],
            }),
        ],
    });
    state.phase = "PRECOMBAT_MAIN";
    state.stack.push(
        buildActivatedAbilityStackItem(cave, {
            castById: "p1",
            abilityId: CAVE.activatedAbilities![0]!.id,
        })
    );
    resolveTopOfStack(state);
    const pick = state.pendingChoices![0]!;
    applyPendingChoiceSubmit(state, {
        playerId: "p1",
        stackItemId: pick.stackItemId,
        step: pick.step,
        choiceId: pick.choiceId,
        cardInstanceIds: ["G"],
    });
    return state;
}

function play(state: GameState, accept: boolean): void {
    const choice = state.pendingChoices![0]!;
    const answer = choiceCandidates(state, choice).find(
        (c) => c.key === `may-pay:${accept ? "yes" : "no"}`
    )!;
    applyMoveInSearch(state, choice.playerId, answer.move as Move);
}

describe("an offer to any player, Bot choice surface (CR 118.12a)", () => {
    it("gives each asked player an accept that taps their own land", () => {
        const state = atTheOffer();
        for (const seat of ["p1", "p2"]) {
            const choice = state.pendingChoices![0]!;
            expect(choice.playerId).toBe(seat);
            expect(
                choiceCandidates(state, choice).find(
                    (c) => c.key === "may-pay:yes"
                )?.move
            ).toMatchObject({
                accept: true,
                tapPlan: [{ cardInstanceId: `plains-${seat}` }],
            });
            play(state, false);
        }
        expect(state.pendingChoices ?? []).toEqual([]);
        expect(state.players[0]!.manaPool.G).toBe(1);
    });

    it("the opponent's accept stops the mana in the search's world too", () => {
        const state = atTheOffer();
        play(state, false);
        play(state, true);
        expect(state.players[0]!.manaPool.G).toBe(0);
        expect(state.players[1]!.battlefield[0]!.isTapped).toBe(true);
        expect(state.stack).toHaveLength(0);
    });

    it("the search answers its own offer", () => {
        const state = atTheOffer();
        play(state, false);
        const move = search(state, "p2", { iterations: 50 }, 1);
        expect(move?.kind).toBe("may-pay");
    });
});
