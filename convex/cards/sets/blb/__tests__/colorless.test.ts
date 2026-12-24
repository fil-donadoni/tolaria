// BLB — colorless cards (ADR 0043 colour split).
//
// Heirloom Epic: "{4}, {T}: Draw a card. For each mana in this ability's
// activation cost, you may tap an untapped creature you control rather than
// pay that mana. Activate only as a sorcery." Driven through the real
// activation entry points (CR 701.67a's substitution picker, creatures only).
import { describe, it, expect } from "vitest";
import type { GameState } from "../../../../gre/state";
import {
    activateAbilityOnState,
    selectActivationCostOnState,
} from "../../../../game";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../../__tests__/setup.helper";
import { getDefinition, preloadDefinitions } from "../../../registry";
import { heirloomEpic } from "../colorless.cards";

// A new hand-written card is not in the clean-tree catalogue (ADR 0157).
preloadDefinitions([heirloomEpic()]);
const epic = getDefinition("7839ce48-0175-494a-ab89-9bdfb7a50cb1");
const bears = getDefinition("ce2d603a-3231-4a8c-bf39-1617586ea870");

const on = (defId: string, id: string) =>
    makeInstance(defId, {
        id,
        controllerId: "p1",
        ownerId: "p1",
        zone: "battlefield",
    });

function board(creatures: number, phase?: GameState["phase"]): GameState {
    const state = makeState({
        players: [
            makePlayer("p1", {
                battlefield: [
                    on(epic.id, "epic"),
                    ...Array.from({ length: creatures }, (_, i) =>
                        on(bears.id, `b${i}`)
                    ),
                ],
            }),
            makePlayer("p2"),
        ],
        activePlayerId: "p1",
        priorityPlayerId: "p1",
    });
    if (phase) state.phase = phase;
    return state;
}

const announce = (state: GameState) =>
    activateAbilityOnState(state, {
        playerId: "p1",
        cardInstanceId: "epic",
        abilityId: "heirloom-epic-draw",
    });

describe("Heirloom Epic (CR 701.67a-style substitution, creatures only)", () => {
    it("four creatures pay the whole {4}; the Epic taps itself as {T}", () => {
        const state = board(4);
        announce(state);
        for (let i = 0; i < 4; i++) {
            selectActivationCostOnState(state, {
                playerId: "p1",
                cardInstanceId: `b${i}`,
            });
        }
        expect(state.pendingActivation).toBeUndefined();
        expect(state.stack).toHaveLength(1);
        const tapped = state.players[0].battlefield
            .filter((c) => c.isTapped)
            .map((c) => c.id)
            .sort();
        expect(tapped).toEqual(["b0", "b1", "b2", "b3", "epic"]);
    });

    it("refuses the Epic itself as a substitute (it is not a creature)", () => {
        const state = board(1);
        announce(state);
        expect(() =>
            selectActivationCostOnState(state, {
                playerId: "p1",
                cardInstanceId: "epic",
            })
        ).toThrow();
    });
});
