// CR 709.5e — the Bot reaches and wants the unlock special action
// (`.claude/rules/gre-development.md` § Bot reachability). `enumerateMoves`
// offers it (unlockHalfMoves.bot.test.ts); this pins that the search TAKES it when
// the mana would otherwise empty, and that its sandbox applies it.

import { describe, expect, it } from "vitest";
import { getCardByName } from "../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import {
    registerTestRoom,
    TEST_ROOM,
} from "../../cards/__tests__/permanentSplitCard.fixture";
import { lockStateDefinitionId } from "../../cards/splitCard";
import { search } from "../search";
import type { GameState } from "../state";

registerTestRoom();
const P = TEST_ROOM.id;
const ISLAND = getCardByName("Island").id;

/** The last main phase of p1's turn: the Room with its left door unlocked,
 *  exactly the four Islands its right door costs, nothing else to spend
 *  them on. */
function position(): GameState {
    const library = (owner: string) =>
        Array.from({ length: 10 }, (_, i) =>
            makeInstance(ISLAND, {
                id: `lib-${owner}-${i}`,
                controllerId: owner,
                ownerId: owner,
                zone: "library",
            })
        );
    return makeState({
        phase: "POSTCOMBAT_MAIN",
        turn: 3,
        players: [
            makePlayer("p1", {
                battlefield: [
                    makeInstance(lockStateDefinitionId(P, ["left"]), {
                        id: "room",
                    }),
                    ...Array.from({ length: 4 }, (_, i) =>
                        makeInstance(ISLAND, { id: `island${i}` })
                    ),
                ],
                library: library("p1"),
            }),
            makePlayer("p2", { library: library("p2") }),
        ],
    });
}

describe("CR 709.5e — the Bot unlocks a door", () => {
    it.each([0xb1ade, 1, 2])(
        "seed %i: takes the unlock with mana that would otherwise empty",
        (seed) => {
            const move = search(position(), "p1", { iterations: 200 }, seed);
            expect(move).toEqual({
                kind: "unlock-half",
                cardInstanceId: "room",
                side: "right",
            });
        }
    );
});
