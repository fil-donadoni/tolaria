// Bot reachability for issue #12195 — the Bot must PLAY a retraced Mine
// Collapse under its own alternative cost (sacrifice a Mountain) when it cannot
// pay the four mana, and the search sandboxes must charge both the sacrifice
// and the CR 702.81a land discard.
//
// Seam: `enumerateMoves` → `enumerateCastMoves(castFromZone: "graveyard")` →
// `searchPayableOwnAlternativeCosts`, which used to answer `[]` for any zone
// but the hand. A flashback / escape cast is itself an alternative cost
// (CR 118.9a) and keeps stacking nothing.
import { describe, it, expect } from "vitest";
import { enumerateMoves } from "../moves";
import { applyMoveForSearch } from "../applyMove";
import { getPlayer, type GameState } from "../state";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { WRENN_AND_SIX_EMBLEM_ID } from "../../cards/emblems";
import { getDefinition } from "../../cards/index";

const MINE_COLLAPSE = "56e2e8b5-660d-4469-a4fe-2367dfadb709";
const PITCH = "pitch-sacrifice-mountain";
const mountain = () => getDefinition("eace2c85-976c-425e-9800-5a6ccbd91b56");
const plains = () => getDefinition("b1623d57-4729-4796-b3f7-f1837a05c6ed");
const bears = () => getDefinition("ce2d603a-3231-4a8c-bf39-1617586ea870");

function board(handLand: boolean): GameState {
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
                hand: handLand ? [own("hand-land", plains().id, "hand")] : [],
                battlefield: [
                    own("mtn-open", mountain().id, "battlefield", {
                        isTapped: false,
                    }),
                    ...[1, 2, 3].map((i) =>
                        own(`mtn-tapped-${i}`, mountain().id, "battlefield", {
                            isTapped: true,
                        })
                    ),
                ],
            }),
            makePlayer("p2", {
                battlefield: [
                    makeInstance(bears().id, {
                        id: "victim",
                        zone: "battlefield",
                        controllerId: "p2",
                        ownerId: "p2",
                    }),
                ],
            }),
        ],
        emblems: [
            {
                id: "emblem-p1",
                ownerId: "p1",
                emblemId: WRENN_AND_SIX_EMBLEM_ID,
                name: "Wrenn and Six emblem",
                text: "Instant and sorcery cards in your graveyard have retrace.",
            },
        ],
        activePlayerId: "p1",
        priorityPlayerId: "p1",
    });
}

const collapseCasts = (state: GameState) =>
    enumerateMoves(state, "p1").filter(
        (m) => m.kind === "cast-spell" && m.cardInstanceId === "collapse"
    );

describe("the Bot retraces Mine Collapse under its own alternative cost (issue #12195)", () => {
    it("enumerates the Mountain-sacrifice cast out of the graveyard on the repro board", () => {
        const casts = collapseCasts(board(true));
        const pitch = casts.find(
            (m) => m.kind === "cast-spell" && m.alternativeCostId === PITCH
        );
        expect(pitch).toBeDefined();
        expect(pitch).toMatchObject({ castFromZone: "graveyard" });
    });

    it("enumerates nothing without a land card to discard", () => {
        expect(collapseCasts(board(false))).toEqual([]);
    });

    it("the greedy sandbox sacrifices the Mountain, discards the land and kills the target", () => {
        const state = board(true);
        const move = collapseCasts(state).find(
            (m) =>
                m.kind === "cast-spell" &&
                m.alternativeCostId === PITCH &&
                m.targets.some((t) => t.id === "victim")
        )!;
        expect(move).toBeDefined();
        const after = applyMoveForSearch(state, "p1", move);
        const p1 = getPlayer(after, "p1");
        expect(
            p1.battlefield.filter((c) => c.card.id === mountain().id)
        ).toHaveLength(3);
        expect(p1.graveyard.map((c) => c.id)).toContain("hand-land");
        expect(p1.hand).toEqual([]);
        expect(
            getPlayer(after, "p2").battlefield.some((c) => c.id === "victim")
        ).toBe(false);
    });
});
