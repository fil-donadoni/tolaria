// Blight as an optional additional cost on the client (CR 701.68a, issue
// #14307): the cast-cost dialog prices the toggle from the PROJECTED view and
// the picker banner names the blight from it.
import { describe, it, expect } from "vitest";
import { getCardByName } from "@convex/cards";
import { withTemporaryDefinition } from "@convex/cards/registry";
import { lightningBolt } from "@convex/cards/sets/lea/index.cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "@convex/cards/__tests__/setup.helper";
import { projectPublicState } from "@convex/gameProjections";
import { finalizeTargetSelection } from "@convex/game";
import type { CardDefinition } from "@convex/cards/types";
import type { GameState } from "@convex/gre/state";
import { affordableKickersForCard } from "../card-utils";
import { describeSacrificeChoice } from "../sacrifice-selection";
import type { CardInstance, Player } from "~/types/game";

const SPELL: CardDefinition = {
    ...lightningBolt(),
    id: "blight-spell",
    name: "Blight Spell",
    manaCost: { R: 1 },
    kickers: [
        {
            id: "blight",
            description: "Blight 2",
            keyword: "blight",
            permanent: {
                action: "blight",
                filter: { types: ["Creature"] },
                count: 1,
                counters: 2,
            },
        },
    ],
};
const HILL_GIANT = getCardByName("Hill Giant").id;

function board(cardIds: string[]): GameState {
    return makeState({
        players: [
            makePlayer("p1", {
                hand: [
                    makeInstance(SPELL.id, {
                        id: "spell",
                        zone: "hand",
                        controllerId: "p1",
                        ownerId: "p1",
                    }),
                ],
                battlefield: cardIds.map((cardId, i) =>
                    makeInstance(cardId, {
                        id: `c${i}`,
                        zone: "battlefield",
                        controllerId: "p1",
                        ownerId: "p1",
                    })
                ),
                manaPool: { W: 0, U: 0, B: 0, R: 1, G: 0, C: 0 },
            }),
            makePlayer("p2"),
        ],
    });
}

function offered(state: GameState): string[] {
    const view = projectPublicState(state, 1, "p1");
    const players = view.players as unknown as Player[];
    const card = players[0].hand.find(
        (c) => c?.id === "spell"
    ) as unknown as CardInstance;
    return affordableKickersForCard(card, "p1", players, "p1").map((k) => k.id);
}

describe("Blight — the cast-cost dialog's toggle (CR 701.68b)", () => {
    it("is offered with a creature to blight, hidden with none", () =>
        withTemporaryDefinition(SPELL, () => {
            expect(offered(board([HILL_GIANT]))).toEqual(["blight"]);
            expect(offered(board([]))).toEqual([]);
        }));
});

describe("Blight — the picker banner (CR 701.68a)", () => {
    it("names the blight and its N through the projected selection", () =>
        withTemporaryDefinition(SPELL, () => {
            const state = board([HILL_GIANT]);
            finalizeTargetSelection(
                state,
                {
                    playerId: "p1",
                    cardInstanceId: "spell",
                    targetType: "any",
                    count: 1,
                    selected: [{ type: "player", id: "p2" }],
                    kickerPayments: { blight: 1 },
                },
                "p1"
            );
            const view = projectPublicState(state, 1, "p1");
            const sel = view.pendingCast?.sacrificeSelection;
            if (!sel) throw new Error("the selection did not cross the wire");
            expect(describeSacrificeChoice(sel)).toBe(
                "blight 2: choose a creature"
            );
        }));
});
