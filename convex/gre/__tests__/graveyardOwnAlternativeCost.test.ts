// A graveyard cast that pays "its mana cost" (retrace, the broad graveyard
// permission, a per-card grant without a waiver, jump-start) still offers the
// card's OWN alternative costs (issue #12195). Mine Collapse retraced under
// the Wrenn and Six emblem is castable by sacrificing a Mountain, with the
// retrace land discard on top.
//
// CR 702.81a — retrace is a cast permission plus an ADDITIONAL cost, never an
// alternative cost; CR 118.9a — only a SECOND alternative cost is forbidden, so
// flashback / escape (themselves alternative costs) must not combine with it.
import { describe, it, expect } from "vitest";
import { getPlayer, resolveTopOfStack, type GameState } from "../state";
import {
    announceCast,
    finalizeTargetSelection,
    tryAutoCommitPendingCast,
    selectSacrificeOnState,
} from "../../game";
import {
    makeMutationCtx,
    runMutation,
    gameStateSeed,
    type Handler,
} from "../../__tests__/gameMutationHarness.fixture";
import type { Id } from "../../_generated/dataModel";
import { getLegalActions } from "../rules";
import { castOptionAlternativeCosts } from "../castPermissions";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { WRENN_AND_SIX_EMBLEM_ID } from "../../cards/emblems";
import { getDefinition } from "../../cards/index";

const MINE_COLLAPSE = "56e2e8b5-660d-4469-a4fe-2367dfadb709";
const mountain = () => getDefinition("eace2c85-976c-425e-9800-5a6ccbd91b56");
const plains = () => getDefinition("b1623d57-4729-4796-b3f7-f1837a05c6ed");
const grizzlyBears = () =>
    getDefinition("ce2d603a-3231-4a8c-bf39-1617586ea870");

const wrennEmblem = (ownerId: string) => ({
    id: `emblem-${ownerId}`,
    ownerId,
    emblemId: WRENN_AND_SIX_EMBLEM_ID,
    name: "Wrenn and Six emblem",
    text: "Instant and sorcery cards in your graveyard have retrace.",
});

/** p1 owns the emblem, Mine Collapse sits in their graveyard, ONE untapped
 *  Mountain, three tapped lands, an opposing creature to target. */
function board(opts: {
    hand?: "land" | "nonland" | "empty";
    activeId?: string;
}): { state: GameState; cardId: string } {
    const collapse = makeInstance(MINE_COLLAPSE, {
        id: "collapse",
        zone: "graveyard",
        controllerId: "p1",
        ownerId: "p1",
    });
    const lands = [
        makeInstance(mountain().id, {
            id: "mtn-open",
            zone: "battlefield",
            controllerId: "p1",
            ownerId: "p1",
            isTapped: false,
        }),
        ...[1, 2, 3].map((i) =>
            makeInstance(mountain().id, {
                id: `mtn-tapped-${i}`,
                zone: "battlefield",
                controllerId: "p1",
                ownerId: "p1",
                isTapped: true,
            })
        ),
    ];
    const hand =
        opts.hand === "land"
            ? [
                  makeInstance(plains().id, {
                      id: "hand-land",
                      zone: "hand",
                      controllerId: "p1",
                      ownerId: "p1",
                  }),
              ]
            : opts.hand === "nonland"
              ? [
                    makeInstance(grizzlyBears().id, {
                        id: "hand-bear",
                        zone: "hand",
                        controllerId: "p1",
                        ownerId: "p1",
                    }),
                ]
              : [];
    const victim = makeInstance(grizzlyBears().id, {
        id: "victim",
        zone: "battlefield",
        controllerId: "p2",
        ownerId: "p2",
    });
    const active = opts.activeId ?? "p1";
    const state = makeState({
        players: [
            makePlayer("p1", {
                graveyard: [collapse],
                hand,
                battlefield: lands,
            }),
            makePlayer("p2", { battlefield: [victim] }),
        ],
        emblems: [wrennEmblem("p1")],
        activePlayerId: active,
        priorityPlayerId: "p1",
    });
    return { state, cardId: "collapse" };
}

const actions = (state: GameState, id: string) => {
    const p1 = getPlayer(state, "p1");
    const card = p1.graveyard.find((c) => c.id === id)!;
    return getLegalActions(state, p1, card);
};

describe("graveyard cast offers the card's own alternative cost (issue #12195)", () => {
    it("CR 702.81a + 118.9: retrace Mine Collapse by sacrificing a Mountain with no mana", () => {
        const { state, cardId } = board({ hand: "land" });
        expect(actions(state, cardId)).toEqual(["cast"]);
    });

    it("the cast-option list for the graveyard card names the Mountain sacrifice", () => {
        const { state, cardId } = board({ hand: "land" });
        const p1 = getPlayer(state, "p1");
        const card = p1.graveyard.find((c) => c.id === cardId)!;
        expect(
            castOptionAlternativeCosts(state, p1, card, "graveyard").map(
                (a) => a.id
            )
        ).toContain("pitch-sacrifice-mountain");
    });

    it("the opponent's turn: the your-turn condition fails and 4 mana is unavailable", () => {
        const { state, cardId } = board({ hand: "land", activeId: "p2" });
        expect(actions(state, cardId)).toEqual([]);
    });

    it("no land card in hand: the retrace discard is unpayable", () => {
        const { state, cardId } = board({ hand: "nonland" });
        expect(actions(state, cardId)).toEqual([]);
    });
});

type AnnounceArgs = {
    gameId: Id<"games">;
    playerId: string;
    cardInstanceId: string;
    alternativeCostId?: string;
};

const announce = (
    harness: ReturnType<typeof makeMutationCtx>,
    alternativeCostId?: string
) =>
    runMutation<AnnounceArgs, void>(
        announceCast as unknown as Handler<AnnounceArgs, void>,
        harness.ctx,
        {
            gameId: "game-1" as Id<"games">,
            playerId: "p1",
            cardInstanceId: "collapse",
            ...(alternativeCostId ? { alternativeCostId } : {}),
        }
    );

describe("announceCast commits the retrace cast under the card's own alternative cost (issue #12195)", () => {
    it("sacrifices the Mountain, discards the land, charges no mana, deals 5", async () => {
        const harness = makeMutationCtx("p1", [
            gameStateSeed(board({ hand: "land" }).state),
        ]);
        await announce(harness, "pitch-sacrifice-mountain");
        const state = harness.state();
        expect(state.pendingTarget).toBeDefined();
        finalizeTargetSelection(
            state,
            {
                ...state.pendingTarget!,
                selected: [{ type: "permanent", id: "victim" }],
            },
            "p1"
        );
        // Four Mountains make the sacrifice a real choice: the caster picks.
        selectSacrificeOnState(state, {
            playerId: "p1",
            cardInstanceId: "mtn-tapped-1",
        });
        if (state.pendingCast) tryAutoCommitPendingCast(state, "p1");
        expect(state.stack.map((c) => c.id)).toEqual(["collapse"]);
        const p1 = getPlayer(state, "p1");
        // CR 118.9d — the retrace discard on top of the alternative cost.
        expect(p1.hand).toHaveLength(0);
        expect(p1.graveyard.map((c) => c.id)).toContain("hand-land");
        // The sacrificed Mountain is gone from the battlefield; no mana spent.
        expect(p1.battlefield.map((c) => c.id)).not.toContain("mtn-tapped-1");
        expect(p1.graveyard.map((c) => c.id)).toContain("mtn-tapped-1");
        // The untapped Mountain was never tapped for mana.
        expect(p1.battlefield.find((c) => c.id === "mtn-open")?.isTapped).toBe(
            false
        );
        expect(p1.manaPool).toEqual({ W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 });
        resolveTopOfStack(state);
        // CR 120.3 — 5 damage marked (state-based actions run in the driver).
        expect(
            getPlayer(state, "p2").battlefield.find((c) => c.id === "victim")
                ?.damageMarked ?? 0
        ).toBe(5);
    });

    it("a bogus alternative cost id is refused", async () => {
        const harness = makeMutationCtx("p1", [
            gameStateSeed(board({ hand: "land" }).state),
        ]);
        await expect(announce(harness, "no-such-cost")).rejects.toThrow();
        expect(harness.state().stack).toHaveLength(0);
    });
});
