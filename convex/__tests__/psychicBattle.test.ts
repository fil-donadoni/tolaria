// Psychic Battle (CR 601.2c, 115.7a, 202.3, 701.20a): a player chooses
// targets, each player reveals their top card, and the one revealing the
// greatest mana value may change the targets. A tie changes nothing, and the
// change itself raises no `TARGETS_CHOSEN`.

import { describe, expect, it } from "vitest";
import { applyOneTargetSelection, finalizeTargetSelection } from "../game";
import { enumerateRaisedTargetMoves } from "../gre/moves";
import { getCardByName } from "../cards";
import { psychicBattle } from "../cards/sets/inv/blue.cards";
import { withTemporaryDefinition } from "../cards/registry";
import { expandCompiledTriggers } from "../cards/compiledTriggers";
import type { TargetSelection } from "../cards/types";
import { resolveTopOfStack } from "../gre/state";
import type { GameState, PendingTarget, StackItem } from "../gre/state";
import { applyRaisedTargetFinalization } from "../gre/pendingTargetOrigin";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../cards/__tests__/setup.helper";

const TWIDDLE = getCardByName("Twiddle").id;
const ORNITHOPTER = getCardByName("Ornithopter").id; // mana value 0
const SORCERER = getCardByName("Prodigal Sorcerer").id; // mana value 3
const permanent = (id: string): TargetSelection => ({ type: "permanent", id });

function lib(owner: string, defId: string, id: string) {
    return makeInstance(defId, {
        id,
        controllerId: owner,
        ownerId: owner,
        zone: "library",
    });
}

/** p1 casts Twiddle on their own Ornithopter; Psychic Battle is p2's. */
function board(p1Top: string, p2Top: string): GameState {
    return makeState({
        players: [
            makePlayer("p1", {
                hand: [
                    makeInstance(TWIDDLE, {
                        id: "twiddle1",
                        controllerId: "p1",
                        ownerId: "p1",
                        zone: "hand",
                    }),
                ],
                battlefield: [
                    makeInstance(ORNITHOPTER, {
                        id: "mine",
                        controllerId: "p1",
                        ownerId: "p1",
                    }),
                ],
                library: [lib("p1", p1Top, "p1top")],
                manaPool: { W: 0, U: 1, B: 0, R: 0, G: 0, C: 0 },
            }),
            makePlayer("p2", {
                battlefield: [
                    makeInstance(psychicBattle().id, {
                        id: "battle",
                        controllerId: "p2",
                        ownerId: "p2",
                    }),
                    makeInstance(ORNITHOPTER, {
                        id: "theirs",
                        controllerId: "p2",
                        ownerId: "p2",
                    }),
                ],
                library: [lib("p2", p2Top, "p2top")],
            }),
        ],
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        phase: "PRECOMBAT_MAIN",
    });
}

function castTwiddle(state: GameState): void {
    const pt: PendingTarget = {
        playerId: "p1",
        cardInstanceId: "twiddle1",
        targetType: ["Artifact", "Creature", "Land"],
        count: 1,
        selected: [permanent("mine")],
    };
    state.pendingTarget = pt;
    finalizeTargetSelection(state, pt, "p1");
}

const battleTriggers = (state: GameState): StackItem[] =>
    state.stack.filter((s) => s.triggerSourceId === "battle");
const twiddle = (state: GameState): StackItem =>
    state.stack.find((s) => s.id === "twiddle1")!;

describe("Psychic Battle (CR 601.2c, 115.7a)", () => {
    const def = expandCompiledTriggers(psychicBattle());
    const battle = (fn: () => void) => () => withTemporaryDefinition(def, fn);
    it(
        "the player revealing the greater mana value changes the targets, and it triggers nothing",
        battle(() => {
            const state = board(ORNITHOPTER, SORCERER);
            castTwiddle(state);
            expect(battleTriggers(state)).toHaveLength(1);
            resolveTopOfStack(state);
            // CR 701.20a — both top cards are revealed.
            expect(state.pendingTarget).toMatchObject({
                kind: "retarget",
                playerId: "p2",
                cardInstanceId: "twiddle1",
            });
            const pt = state.pendingTarget!;
            pt.selected = [permanent("theirs")];
            applyRaisedTargetFinalization(state, pt);
            expect(twiddle(state).targets).toEqual([permanent("theirs")]);
            // CR 115.7: the change does not trigger Psychic Battle again.
            expect(battleTriggers(state)).toHaveLength(0);
        })
    );

    it(
        "the caster wins the comparison with the greater mana value",
        battle(() => {
            const state = board(SORCERER, ORNITHOPTER);
            castTwiddle(state);
            resolveTopOfStack(state);
            expect(state.pendingTarget).toMatchObject({
                kind: "retarget",
                playerId: "p1",
            });
        })
    );

    it(
        "a tie for greatest leaves the targets unchanged",
        battle(() => {
            const state = board(SORCERER, SORCERER);
            castTwiddle(state);
            resolveTopOfStack(state);
            expect(state.pendingTarget).toBeUndefined();
            expect(twiddle(state).targets).toEqual([permanent("mine")]);
        })
    );
});

describe("Psychic Battle: the new target is legal for the spell, not its chooser (CR 115.7a, 702.11b)", () => {
    const def = expandCompiledTriggers(psychicBattle());
    const SCOUT = getCardByName("Gladecover Scout").id; // hexproof

    /** p1 casts Twiddle; each side also has a hexproof creature. p2 wins. */
    function hexproofBoard(): GameState {
        const state = board(ORNITHOPTER, SORCERER);
        state.players[0].battlefield.push(
            makeInstance(SCOUT, {
                id: "scout1",
                controllerId: "p1",
                ownerId: "p1",
            })
        );
        state.players[1].battlefield.push(
            makeInstance(SCOUT, {
                id: "scout2",
                controllerId: "p2",
                ownerId: "p2",
            })
        );
        return state;
    }

    function raise(): GameState {
        const state = hexproofBoard();
        castTwiddle(state);
        resolveTopOfStack(state);
        expect(state.pendingTarget).toMatchObject({
            kind: "retarget",
            playerId: "p2",
        });
        return state;
    }

    const offered = (state: GameState): string[] =>
        enumerateRaisedTargetMoves(state, "p2").flatMap((m) =>
            m.kind === "submit-target" ? m.targets.map((t) => t.id) : []
        );

    it("the Bot offers the spell controller's hexproof creature, not the chooser's", () =>
        withTemporaryDefinition(def, () => {
            const ids = offered(raise());
            expect(ids).toContain("scout1");
            expect(ids).not.toContain("scout2");
        }));

    it("the server refuses the chooser's own hexproof creature and takes the controller's", () =>
        withTemporaryDefinition(def, () => {
            const state = raise();
            expect(() =>
                applyOneTargetSelection(state, "p2", {
                    targetType: "permanent",
                    targetId: "scout2",
                })
            ).toThrow();
            applyOneTargetSelection(state, "p2", {
                targetType: "permanent",
                targetId: "scout1",
            });
            expect(twiddle(state).targets).toEqual([permanent("scout1")]);
        }));
});
