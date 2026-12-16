// Full path for issue #12195 — a graveyard cast offers the card's OWN
// alternative cost only when its mechanism pays "its mana cost":
// GRE → wire projection → client picker gate → game.ts.
//
//  1. WIRE + CLIENT: Mine Collapse retraced under the Wrenn and Six emblem is
//     projected `castKind: "retrace"`, and `affordableAltCostsForCard` lists
//     "Sacrifice a Mountain" beside the printed cost (CR 702.81a / 118.9).
//  2. A FLASHBACK variant is itself an alternative cost (CR 702.34a): the
//     projection closes the own alternative costs (CR 118.9a), the picker drops
//     them, and `announceCast` refuses the combination.
import { describe, expect, it } from "vitest";
import { announceCast } from "@convex/game";
import { getDefinition } from "@convex/cards";
import { withTemporaryDefinitionAsync } from "@convex/cards/registry";
import { projectPublicState } from "@convex/gameProjections";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "@convex/cards/__tests__/setup.helper";
import { WRENN_AND_SIX_EMBLEM_ID } from "@convex/cards/emblems";
import type { GameState } from "@convex/gre/state";
import type { Id } from "@convex/_generated/dataModel";
import {
    gameStateSeed,
    makeMutationCtx,
    runMutation,
    type Handler,
} from "@convex/__tests__/gameMutationHarness.fixture";
import { affordableAltCostsForCard } from "../card-utils";
import type { CardInstance, Player } from "~/types/game";

const MINE_COLLAPSE = "56e2e8b5-660d-4469-a4fe-2367dfadb709";
const PITCH = "pitch-sacrifice-mountain";
const mountainId = () =>
    getDefinition("eace2c85-976c-425e-9800-5a6ccbd91b56").id;
const plainsId = () => getDefinition("b1623d57-4729-4796-b3f7-f1837a05c6ed").id;
const bearsId = () => getDefinition("ce2d603a-3231-4a8c-bf39-1617586ea870").id;

function board(withEmblem: boolean): GameState {
    const own = (id: string, def: string, zone: string, extra = {}) =>
        makeInstance(def, {
            id,
            zone: zone as never,
            controllerId: "p1",
            ownerId: "p1",
            ...extra,
        });
    return makeState({
        players: [
            makePlayer("p1", {
                graveyard: [own("collapse", MINE_COLLAPSE, "graveyard")],
                hand: [own("hand-land", plainsId(), "hand")],
                battlefield: [
                    own("mtn", mountainId(), "battlefield", {
                        isTapped: false,
                    }),
                ],
            }),
            makePlayer("p2", {
                battlefield: [
                    makeInstance(bearsId(), {
                        id: "victim",
                        zone: "battlefield",
                        controllerId: "p2",
                        ownerId: "p2",
                    }),
                ],
            }),
        ],
        emblems: withEmblem
            ? [
                  {
                      id: "emblem-p1",
                      ownerId: "p1",
                      emblemId: WRENN_AND_SIX_EMBLEM_ID,
                      name: "Wrenn and Six emblem",
                      text: "Instant and sorcery cards in your graveyard have retrace.",
                  },
              ]
            : [],
        activePlayerId: "p1",
        priorityPlayerId: "p1",
    });
}

function projectedCollapse(state: GameState) {
    const projected = projectPublicState(state, 1, "p1");
    const players = projected.players as unknown as Player[];
    const card = players[0]!.graveyard.find(
        (c) => (c as CardInstance | null)?.id === "collapse"
    ) as CardInstance;
    return { card, players };
}

const offered = (state: GameState) => {
    const { card, players } = projectedCollapse(state);
    return affordableAltCostsForCard(card, "p1", players, "p1").map(
        (a) => a.id
    );
};

type AnnounceArgs = {
    gameId: Id<"games">;
    playerId: string;
    cardInstanceId: string;
    alternativeCostId?: string;
};

describe("a graveyard cast and the card's own alternative cost (issue #12195)", () => {
    it("retrace: the projection tags castKind retrace and the picker lists the Mountain sacrifice", () => {
        const state = board(true);
        const { card } = projectedCollapse(state);
        expect(card.castKind).toBe("retrace");
        expect(card.ownAlternativeCostsClosed).toBeUndefined();
        expect(offered(state)).toContain(PITCH);
    });

    it("flashback is an alternative cost: the picker drops the card's own (CR 118.9a)", async () => {
        const base = getDefinition(MINE_COLLAPSE);
        const variant = { ...base, flashback: { R: 1 } };
        await withTemporaryDefinitionAsync(variant as never, async () => {
            const state = board(false);
            const { card } = projectedCollapse(state);
            expect(card.castKind).toBe("flashback");
            expect(card.ownAlternativeCostsClosed).toBe(true);
            expect(offered(state)).not.toContain(PITCH);

            // The mutation refuses what the picker no longer offers.
            const harness = makeMutationCtx("p1", [gameStateSeed(state)]);
            await expect(
                runMutation<AnnounceArgs, void>(
                    announceCast as unknown as Handler<AnnounceArgs, void>,
                    harness.ctx,
                    {
                        gameId: "game-1" as Id<"games">,
                        playerId: "p1",
                        cardInstanceId: "collapse",
                        alternativeCostId: PITCH,
                    }
                )
            ).rejects.toThrow(/118\.9a/);
            expect(harness.state().stack).toHaveLength(0);
        });
    });
});
