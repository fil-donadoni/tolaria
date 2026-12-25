// Full path for the turn-event activation conditions (CR 602.1b): "an opponent
// lost life this turn" (CR 119.3), "a Bird entered the battlefield under your
// control this turn" (CR 603.6a) and "this creature's power is 3 or greater"
// (CR 208.1). One board, read on both sides of the authority boundary: the
// server's `activationPreconditionViolation` on the live state, and the
// client's `getStackAbilities` on the same board projected by
// `projectPublicState` and reduced by `buildTriggerStateView`. A view that
// dropped a tally would hide an ability the server accepts; one whose power
// was layered twice would offer an ability the server refuses.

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
import {
    emitPermanentEntered,
    loseLifeEmitting,
    type GameState,
} from "@convex/gre/state";
import type { ContinuousEffect } from "@convex/gre/continuousEffects";
import type { ActivationCondition, CardDefinition } from "@convex/cards/types";
import type { CardInstance, Player } from "~/types/game";
import { buildTriggerStateView, getStackAbilities } from "../card-utils";

const BEARS = getCardByName("Grizzly Bears");
const ABILITY_ID = "gated-draw";

/** Grizzly Bears with "{T}: Draw a card. Activate only if <condition>." */
function gatedBears(activationCondition: ActivationCondition): CardDefinition {
    return {
        ...BEARS,
        activatedAbilities: [
            {
                id: ABILITY_ID,
                oracleText: "{T}: Draw a card.",
                cost: { tap: true },
                useStack: true,
                effects: [{ op: "draw", count: 1, player: "controller" }],
                activationCondition,
            },
        ],
    };
}

/** p1 controls the 2/2 source; p2 nothing. */
function board(): GameState {
    return makeState({
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        phase: "PRECOMBAT_MAIN",
        players: [
            makePlayer("p1", {
                battlefield: [
                    makeInstance(BEARS.id, {
                        id: "source",
                        controllerId: "p1",
                        ownerId: "p1",
                        isSummoningSick: false,
                    }),
                ],
            }),
            makePlayer("p2"),
        ],
    });
}

/** The server's verdict and the client's menu on the board `prepare` leaves. */
function bothSides(
    condition: ActivationCondition,
    prepare: (state: GameState) => void
): { server: boolean; client: boolean } {
    const definition = gatedBears(condition);
    return withTemporaryDefinition(definition, () => {
        const state = board();
        prepare(state);
        const source = state.players[0].battlefield.find(
            (c) => c.id === "source"
        )!;
        const server =
            activationPreconditionViolation(
                state,
                source,
                definition.activatedAbilities![0]
            ) === null;
        const projected = projectPublicState(state, 1, "p1");
        const players = projected.players as unknown as Player[];
        const view = buildTriggerStateView(
            players,
            projected.activePlayerId,
            undefined,
            undefined,
            undefined,
            projected.continuousEffects,
            undefined,
            undefined,
            projected.lifeLostThisTurn
        );
        const card = players[0].battlefield.find(
            (c) => c.id === "source"
        ) as CardInstance;
        const client = getStackAbilities(
            card,
            projected.phase,
            true,
            view
        ).some((a) => a.id === ABILITY_ID);
        return { server, client };
    });
}

/** "Source gets +1/+1" (CR 613.4c), as the continuous-effect registry holds
 *  it. */
const PUMP_SOURCE_BY_ONE = {
    id: "pump",
    layer: 7,
    sublayer: "7c",
    timestamp: 10,
    expiry: { kind: "indefinite", controllerId: "p1" },
    affected: { kind: "instances", instanceIds: ["source"] },
    payload: { kind: "pt-modify", power: 1, toughness: 1 },
    characteristicDefining: false,
} as ContinuousEffect;

const OFFERED = { server: true, client: true };
const REFUSED = { server: false, client: false };

describe("turn-event activation conditions — server and client agree (CR 602.1b)", () => {
    it("an opponent lost life this turn (CR 119.3)", () => {
        const condition: ActivationCondition = {
            left: { lifeLostThisTurn: { of: "opponent" } },
            op: "ge",
            right: 1,
        };
        expect(bothSides(condition, () => {})).toEqual(REFUSED);
        expect(
            bothSides(condition, (s) => loseLifeEmitting(s, "p2", 1))
        ).toEqual(OFFERED);
    });

    it("a Bird entered under your control this turn (CR 603.6a)", () => {
        const condition: ActivationCondition = {
            left: {
                enteredThisTurn: {
                    of: "controller",
                    filter: { subtype: "Bird" },
                },
            },
            op: "ge",
            right: 1,
        };
        expect(bothSides(condition, () => {})).toEqual(REFUSED);
        expect(
            bothSides(condition, (s) => {
                const bird = makeInstance(BEARS.id, {
                    id: "bird",
                    subtypes: ["Bird"],
                    controllerId: "p1",
                    ownerId: "p1",
                });
                s.players[0].battlefield.push(bird);
                emitPermanentEntered(s, bird);
            })
        ).toEqual(OFFERED);
    });

    it("the source's power, a +1/+1 counter counted once (CR 208.1, CR 613.4c)", () => {
        const powerAtLeast = (right: number): ActivationCondition => ({
            left: { sourcePower: true },
            op: "ge",
            right,
        });
        const oneCounter = (s: GameState) => {
            s.players[0].battlefield[0].counters = { "+1/+1": 1 };
        };
        expect(bothSides(powerAtLeast(3), () => {})).toEqual(REFUSED);
        expect(bothSides(powerAtLeast(3), oneCounter)).toEqual(OFFERED);
        expect(bothSides(powerAtLeast(4), oneCounter)).toEqual(REFUSED);
        // A resolved pump lives in the registry, which the view
        // does not carry: the client reads its row's already layered power.
        const pump = (s: GameState) => {
            s.continuousEffects = [PUMP_SOURCE_BY_ONE];
        };
        expect(bothSides(powerAtLeast(3), pump)).toEqual(OFFERED);
        expect(bothSides(powerAtLeast(4), pump)).toEqual(REFUSED);
    });
});
