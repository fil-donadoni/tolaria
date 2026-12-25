// CR 601.2c (issue #14048) — the Bot's enumerator offers a pair "controlled by
// different players" only as one creature of each player's: `getLegalTargets`
// judges candidates one at a time, so the relation is the combination's.
import { describe, expect, it } from "vitest";
import { getCardByName } from "../../cards";
import { withTemporaryDefinition } from "../../cards/registry";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import type { CardDefinition } from "../../cards/types";
import { enumerateMoves } from "../moves";

const PAIR: CardDefinition = {
    id: "different-controllers-moves",
    rarity: "common",
    name: "Different Controllers Moves",
    manaCost: { U: 1 },
    types: ["Instant"],
    targetRequirement: {
        type: "Creature",
        count: 2,
        differentControllers: true,
    },
    effects: [
        { op: "moveZone", target: { target: 0 }, to: "hand" },
        { op: "moveZone", target: { target: 1 }, to: "hand" },
    ],
};

function announcedPairs(): string[] {
    const bear = (id: string, controllerId: string) =>
        makeInstance(getCardByName("Grizzly Bears").id, {
            id,
            controllerId,
            ownerId: controllerId,
        });
    const state = makeState({
        players: [
            makePlayer("p1", {
                hand: [
                    makeInstance(PAIR.id, {
                        id: "spell",
                        controllerId: "p1",
                        ownerId: "p1",
                        zone: "hand",
                    }),
                ],
                battlefield: [bear("mine-a", "p1"), bear("mine-b", "p1")],
                manaPool: { W: 0, U: 1, B: 0, R: 0, G: 0, C: 0 },
            }),
            makePlayer("p2", {
                battlefield: [bear("theirs-a", "p2"), bear("theirs-b", "p2")],
            }),
        ],
        phase: "PRECOMBAT_MAIN",
        activePlayerId: "p1",
        priorityPlayerId: "p1",
    });
    return enumerateMoves(state, "p1")
        .flatMap((move) =>
            move.kind === "cast-spell"
                ? [
                      (move.targets ?? [])
                          .map((t) => t.id)
                          .sort()
                          .join("+"),
                  ]
                : []
        )
        .sort();
}

describe("enumerateMoves — two targets controlled by different players", () => {
    it("announces every cross-player pair and no same-player one", () => {
        withTemporaryDefinition(PAIR, () => {
            expect([...new Set(announcedPairs())]).toEqual([
                "mine-a+theirs-a",
                "mine-a+theirs-b",
                "mine-b+theirs-a",
                "mine-b+theirs-b",
            ]);
        });
    });
});
