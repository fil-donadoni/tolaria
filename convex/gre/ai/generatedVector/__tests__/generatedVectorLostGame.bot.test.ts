// A seat that has lost the game on the board read (issue #13882): the
// `lostGame` family. `life.self` = −1 is one count among dozens, and a loss
// still on the stack does not even show there: after a second land under a
// "deals 1 damage to you" trigger, the candidate's board reads 1 life and one
// more trigger. The column says the loss itself, per side.
//
// The conditions are asked of the engine's own check (CR 704.5a, 704.5b,
// 704.5c), so an effect that says a player doesn't lose holds it at zero.

import { describe, expect, it } from "vitest";
import { getCardByName, withTemporaryDefinition } from "../../../../cards";
import type { CardDefinition, EffectOp } from "../../../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../../../cards/__tests__/setup.helper";
import type { GameState, PlayerState, StackItem } from "../../../state";
import { buildBladeState } from "../../blade/runner";
import { enumerateMoves } from "../../../moves";
import { candidateSettledState } from "../../verdicts/evalPairs";
import { countOf, generatedVector } from "..";
import { positionNamed } from "../../blade/__tests__/mechanismBoards.helper";

const id = (name: string): string => getCardByName(name).id;

/** Both seats' reading of one board, from p1's seat. */
function lost(state: GameState): { self: number; opp: number } {
    const vector = generatedVector(state, "p1");
    return {
        self: countOf(vector, "lostGame.self"),
        opp: countOf(vector, "lostGame.opp"),
    };
}

function board(
    mine: Partial<PlayerState>,
    theirs: Partial<PlayerState> = {},
    extra: Partial<GameState> = {}
): GameState {
    return makeState({
        players: [makePlayer("p1", mine), makePlayer("p2", theirs)],
        ...extra,
    });
}

/** `effects` as a sorcery of p1's on the stack, p1 at `life`. */
function spellOnStack(
    life: number,
    effects: EffectOp[]
): { self: number; opp: number } {
    const card = {
        ...getCardByName("Divination"),
        id: "lost-game-spell",
        effects,
    } as CardDefinition;
    return withTemporaryDefinition(card, () => {
        const item = makeInstance(card.id, {
            zone: "stack",
            controllerId: "p1",
            ownerId: "p1",
        }) as unknown as StackItem;
        return lost(board({ life }, {}, { stack: [item] }));
    });
}

const lostNone = { self: 0, opp: 0 };
const lostSelf = { self: 1, opp: 0 };

const LAND_DROP =
    "Self-damaging land drop: passes instead of a Fastbond land drop at 1 life";

/** The board after the bot's land drop and after its pass, as the Playbook
 *  reads them, with the bot at `life`. */
function landDropBoards(
    life: number,
    column: string
): { drop: number; pass: number } {
    const scenario = positionNamed(LAND_DROP);
    if (!scenario) throw new Error("blade entry not found");
    const state = buildBladeState({
        ...scenario,
        spec: { ...scenario.spec, life: { me: life, opp: 12 } },
    });
    const botId = state.players[0].id;
    const read = (kind: string): number => {
        const move = enumerateMoves(state, botId).find((m) => m.kind === kind);
        if (!move) throw new Error(`no ${kind} move`);
        const after = candidateSettledState(state, botId, move);
        return countOf(generatedVector(after, botId), column);
    };
    return { drop: read("play-land"), pass: read("pass") };
}

describe("generated vector — a seat that has lost the game (issue #13882)", () => {
    it("a seat at 0 or less life has lost, on its own side (CR 704.5a)", () => {
        expect(lost(board({ life: -1 }))).toEqual(lostSelf);
        expect(lost(board({}, { life: 0 }))).toEqual({ self: 0, opp: 1 });
        expect(lost(board({ life: 1 }))).toEqual(lostNone);
    });

    it("so has one that drew from an empty library, or with ten poison counters (CR 704.5b, 704.5c)", () => {
        expect(lost(board({ hasDrawnFromEmpty: true }))).toEqual(lostSelf);
        expect(lost(board({ poisonCounters: 10 }))).toEqual(lostSelf);
        expect(lost(board({ poisonCounters: 9 }))).toEqual(lostNone);
    });

    it("reads the loss the engine recorded, and a draw as nobody's (CR 104.4a)", () => {
        const over = { winnerId: "p1", loserId: "p2", reason: "life" } as const;
        expect(lost(board({}, {}, { gameOver: over }))).toEqual({
            self: 0,
            opp: 1,
        });
        expect(lost(board({ life: 0 }, { life: 0 }))).toEqual(lostNone);
    });

    it("a player who doesn't lose for having 0 or less life has not lost, and the read leaves the board as it was", () => {
        const lich = makeInstance(id("Lich"), {
            zone: "battlefield",
            controllerId: "p1",
            ownerId: "p1",
        });
        const state = board({ life: 0, battlefield: [lich] });
        const before = JSON.stringify(state);
        expect(lost(state)).toEqual(lostNone);
        lost(board({ life: 0 }));
        expect(JSON.stringify(state)).toBe(before);
    });

    it("the seat's own object on the stack that takes its last life is a loss; one that may not is none", () => {
        const loss: EffectOp = {
            op: "loseLife",
            player: "controller",
            amount: 2,
        };
        const hit: EffectOp = {
            op: "dealDamage",
            amount: 1,
            to: { player: "controller" },
        };
        expect(spellOnStack(3, [loss, hit])).toEqual(lostSelf);
        expect(spellOnStack(4, [loss, hit])).toEqual(lostNone);
        expect(
            spellOnStack(1, [{ ...loss, player: "opponent" } as EffectOp])
        ).toEqual(lostNone);
        // "That player" of a trigger may be the other seat: not read.
        expect(
            spellOnStack(1, [
                {
                    ...loss,
                    player: { ref: "$event.activePlayerId" },
                } as EffectOp,
            ])
        ).toEqual(lostNone);
        expect(
            spellOnStack(1, [
                {
                    op: "coinFlip",
                    win: { consequence: "Nothing happens", effects: [] },
                    loss: { consequence: "Lose the game", effects: [hit] },
                } as EffectOp,
            ])
        ).toEqual(lostNone);
    });

    it("the must position: the land drop that kills the bot reads as a loss, the pass does not", () => {
        expect(landDropBoards(1, "lostGame.self")).toEqual({
            drop: 1,
            pass: 0,
        });
        expect(landDropBoards(2, "lostGame.self")).toEqual({
            drop: 0,
            pass: 0,
        });
    });

    it("the life a seat has left counts what its own trigger on the stack takes", () => {
        // The store holds no loss still on the stack, so a fit learns none:
        // `selfHarm.lifeLeft` is where it has learned that nothing is left.
        const column = "selfHarm.lifeLeft.self";
        expect(landDropBoards(1, column)).toEqual({ drop: 0, pass: 1 });
        expect(landDropBoards(12, column)).toEqual({ drop: 11, pass: 12 });
    });
});
