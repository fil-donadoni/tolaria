// Fixtures for the compiled "up to one other target" later group (CR 115.3):
// Mabel's Mettle compiled from its Oracle row, and a board to cast it on.

import { getCardByName } from "../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import type { CardDefinition } from "../../cards/types";
import { compileCard } from "../../oracle/compile";
import { oracleCard } from "../../oracle/__tests__/oracle.fixture";
import type { GameState } from "../state";

const BEARS = getCardByName("Grizzly Bears").id;

/** Mabel's Mettle, compiled from its Oracle row. */
export function compiledLaterOtherGroupSpell(): CardDefinition {
    const outcome = compileCard(
        oracleCard({
            name: "Mabel's Mettle",
            manaCost: "{1}{W}",
            typeLine: "Instant",
            oracleText:
                "Target creature gets +2/+2 until end of turn. Up to one other target creature gets +1/+1 until end of turn.",
            power: undefined,
            toughness: undefined,
        })
    );
    if (outcome.state === "unparsed")
        throw new Error(`unparsed: ${JSON.stringify(outcome.gaps)}`);
    return {
        ...outcome.definition,
        id: "test-15264-later-other-group",
        rarity: "common",
    } as CardDefinition;
}

/** p1 holds the spell with W W floating; p1 controls `creatures` bears. */
export function laterOtherGroupState(
    def: CardDefinition,
    creatures: number
): GameState {
    const spell = makeInstance(def.id, {
        id: "spell",
        controllerId: "p1",
        ownerId: "p1",
        zone: "hand",
    });
    const state = makeState({
        phase: "PRECOMBAT_MAIN",
        players: [
            makePlayer("p1", {
                hand: [spell],
                battlefield: Array.from({ length: creatures }, (_, i) =>
                    makeInstance(BEARS, { id: `bear-${i}`, controllerId: "p1" })
                ),
            }),
            makePlayer("p2"),
        ],
        activePlayerId: "p1",
        priorityPlayerId: "p1",
    });
    state.players[0].manaPool.W = 2;
    return state;
}
