// The Bot's half of a condition on how many modes (CR 601.4): the cast moves
// it enumerates are the announcements the server accepts, one mode with the
// additional cost unpaid and both with it paid.

import { describe, expect, it } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { getCardByName } from "../../cards";
import { withTemporaryDefinition } from "../../cards/registry";
import {
    compiledProbe,
    PYRRHIC_STRIKE,
} from "../../oracle/__tests__/modeCountUpgradeCards.fixture";
import { enumerateMoves } from "../moves";

const HILL_GIANT = getCardByName("Hill Giant").id;
const SOL_RING = getCardByName("Sol Ring").id;

describe("Bot — choose both if the additional cost was paid", () => {
    it("pairs the paid cost with both modes and the unpaid one with either", () => {
        const strike = compiledProbe(PYRRHIC_STRIKE, { manaCost: {} });
        withTemporaryDefinition(strike, () => {
            const on = (id: string, cardId: string, controllerId: string) =>
                makeInstance(cardId, {
                    id,
                    zone: "battlefield",
                    controllerId,
                    ownerId: controllerId,
                });
            const state = makeState({
                players: [
                    makePlayer("p1", {
                        hand: [
                            makeInstance(strike.id, {
                                id: "strike",
                                zone: "hand",
                                controllerId: "p1",
                                ownerId: "p1",
                            }),
                        ],
                        battlefield: [on("mine", HILL_GIANT, "p1")],
                    }),
                    makePlayer("p2", {
                        battlefield: [
                            on("ring", SOL_RING, "p2"),
                            on("giant", HILL_GIANT, "p2"),
                        ],
                    }),
                ],
                phase: "PRECOMBAT_MAIN",
                activePlayerId: "p1",
                priorityPlayerId: "p1",
            });
            const shapes = new Set(
                enumerateMoves(state, "p1").flatMap((move) =>
                    move.kind === "cast-spell" &&
                    move.cardInstanceId === "strike"
                        ? [
                              `${move.kickerPayments?.blight ?? 0}:${move.chosenModeIds?.length}`,
                          ]
                        : []
                )
            );
            expect([...shapes].sort()).toEqual(["0:1", "1:2"]);
        });
    });
});
