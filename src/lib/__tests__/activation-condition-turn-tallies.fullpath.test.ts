// Full path for the per-turn activation-condition tallies (CR 602.1b): "three
// or more cards left your graveyard this turn" (CR 400.7) or "you've
// sacrificed a Food this turn" (CR 701.21a). One board, read on both sides of
// the authority boundary: the server's `activationPreconditionViolation` on
// the live state, and the client's `getStackAbilities` on the same board
// projected by `projectPublicState` and reduced by `buildTriggerStateView`. A
// view that dropped `leftGraveyardThisTurn` or `sacrificedThisTurn` would hide
// an ability the server accepts. Barbarian Ring's threshold ability is the
// fixture, its condition replaced.

import { describe, expect, it } from "vitest";
import { getCardByName } from "@convex/cards";
import { withTemporaryDefinition } from "@convex/cards/registry";
import { projectPublicState } from "@convex/gameProjections";
import { activationPreconditionViolation } from "@convex/gre/activationPrecondition";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "@convex/cards/__tests__/setup.helper";
import { removePermanentTo, type GameState } from "@convex/gre/state";
import type { ActivationCondition, CardDefinition } from "@convex/cards/types";
import type { CardInstance, Player } from "~/types/game";
import { buildTriggerStateView, getStackAbilities } from "../card-utils";

const RING = getCardByName("Barbarian Ring");
const RING_SAC = "barbarian-ring-ability-2";
const BEARS = getCardByName("Grizzly Bears").id;

const CONDITION: ActivationCondition = {
    anyOf: [
        {
            left: { cardsLeftGraveyardThisTurn: { of: "controller" } },
            op: "ge",
            right: 3,
        },
        {
            left: {
                sacrificedThisTurn: {
                    of: "controller",
                    filter: { subtype: "Food" },
                },
            },
            op: "ge",
            right: 1,
        },
    ],
};

function ringWithCondition(): CardDefinition {
    return {
        ...RING,
        activatedAbilities: RING.activatedAbilities!.map((a) =>
            a.id === RING_SAC ? { ...a, activationCondition: CONDITION } : a
        ),
    };
}

/** p1 holds the Ring, a Food token and the {R} the ability costs; p2 a Bear
 *  (a legal "any target"). */
function board(): GameState {
    const ring = makeInstance(RING.id, {
        id: "ring",
        controllerId: "p1",
        ownerId: "p1",
        isSummoningSick: false,
    });
    const food = makeInstance(BEARS, {
        id: "food",
        types: ["Artifact"],
        subtypes: ["Food"],
        isToken: true,
        controllerId: "p1",
        ownerId: "p1",
    });
    const bear = makeInstance(BEARS, {
        id: "bear",
        controllerId: "p2",
        ownerId: "p2",
    });
    const me = makePlayer("p1", { battlefield: [ring, food] });
    me.manaPool = { ...me.manaPool, R: 1 };
    return makeState({
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        phase: "PRECOMBAT_MAIN",
        players: [me, makePlayer("p2", { battlefield: [bear] })],
    });
}

/** The server's verdict and the client's menu on the same board. */
function bothSides(state: GameState): { server: boolean; client: boolean } {
    return withTemporaryDefinition(ringWithCondition(), () => {
        const ring = state.players[0].battlefield.find((c) => c.id === "ring")!;
        const ability = ringWithCondition().activatedAbilities!.find(
            (a) => a.id === RING_SAC
        )!;
        const server =
            activationPreconditionViolation(state, ring, ability) === null;
        const projected = projectPublicState(state, 1, "p1");
        const players = projected.players as unknown as Player[];
        const view = buildTriggerStateView(players, projected.activePlayerId);
        const card = players
            .find((p) => p.id === "p1")!
            .battlefield.find((c) => c.id === "ring") as CardInstance;
        const client = getStackAbilities(
            card,
            projected.phase,
            true,
            view
        ).some((a) => a.id === RING_SAC);
        return { server, client };
    });
}

describe("per-turn activation-condition tallies — server and client agree (CR 602.1b)", () => {
    it("both refuse before either reading holds", () => {
        const state = board();
        state.players[0].leftGraveyardThisTurn = 2;
        expect(bothSides(state)).toEqual({ server: false, client: false });
    });

    it("both offer it once three cards left the graveyard (CR 400.7)", () => {
        const state = board();
        state.players[0].leftGraveyardThisTurn = 3;
        expect(bothSides(state)).toEqual({ server: true, client: true });
    });

    it("both offer it once a Food was sacrificed (CR 701.21a)", () => {
        const state = board();
        removePermanentTo(state, "food", "graveyard", "sacrifice");
        expect(bothSides(state)).toEqual({ server: true, client: true });
    });
});
