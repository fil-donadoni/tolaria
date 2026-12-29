// CR 602.1b / 605.1a — a MANA ability's "Activate only if …" restriction
// carried as data (`activationCondition`), on the CLIENT: the tap affordance
// (`hasManaAbility`) and the mana menu entry (`getActivatedManaMenuEntry`)
// read the gate off the PROJECTED board through `buildTriggerStateView`, so a
// dropped `enteredOnTurn`, `turn` or supertype read would offer what the server
// refuses, or hide what it accepts.
import { describe, expect, it } from "vitest";
import { projectPublicState } from "@convex/gameProjections";
import { getDefinition } from "@convex/cards";
import { withTemporaryDefinition } from "@convex/cards/registry";
import type { CardDefinition } from "@convex/cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "@convex/cards/__tests__/setup.helper";
import type { CardInstance } from "~/types/game";
import {
    buildTriggerStateView,
    getActivatedManaMenuEntry,
    hasManaAbility,
} from "../card-utils";

const TURN = 5;
const PLAINS = getDefinition("b1623d57-4729-4796-b3f7-f1837a05c6ed").id;

/** A land whose ONLY mana ability is gated, so every client read of it
 *  answers for the gate alone. */
const GATED_LAND: CardDefinition = {
    id: "test-client-gated-mana-land",
    name: "Gated Test Land",
    rarity: "common",
    manaCost: {},
    types: ["Land"],
    oracleText:
        "{T}: Add {W} or {U}. Activate only if this land entered this turn or if you control a basic land.",
    activatedAbilities: [
        {
            id: "gated-mana",
            oracleText:
                "{T}: Add {W} or {U}. Activate only if this land entered this turn or if you control a basic land.",
            cost: { tap: true },
            useStack: false,
            manaChoices: [{ W: 1 }, { U: 1 }],
            activationCondition: {
                anyOf: [
                    {
                        left: { sourceEnteredThisTurn: true },
                        op: "ge",
                        right: 1,
                    },
                    {
                        left: {
                            count: {
                                zone: "battlefield",
                                controller: "controller",
                                filter: { type: ["Land"], supertype: "Basic" },
                            },
                        },
                        op: "ge",
                        right: 1,
                    },
                ],
            },
        },
    ],
};

function read(entered: number, withPlains: boolean) {
    return withTemporaryDefinition(GATED_LAND, () => {
        const land = makeInstance(GATED_LAND.id, {
            id: "gated",
            controllerId: "p1",
            ownerId: "p1",
            enteredOnTurn: entered,
        });
        const plains = makeInstance(PLAINS, {
            id: "plains",
            controllerId: "p1",
            ownerId: "p1",
        });
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: withPlains ? [land, plains] : [land],
                }),
                makePlayer("p2"),
            ],
        });
        state.turn = TURN;
        const wire = projectPublicState(state, 1, "p1");
        const players = wire.players.map((p) => ({
            ...p,
            battlefield: p.battlefield as unknown as CardInstance[],
            graveyard: [] as CardInstance[],
            hand: [] as CardInstance[],
        }));
        const view = buildTriggerStateView(
            players,
            wire.activePlayerId,
            undefined,
            undefined,
            { turn: wire.turn, controlChangedThisTurn: undefined }
        );
        const source = players[0].battlefield.find((c) => c.id === "gated")!;
        return {
            tappable: hasManaAbility(source, view),
            menu: getActivatedManaMenuEntry(source, view)?.id ?? null,
        };
    });
}

describe("client — a mana ability's activationCondition (CR 602.1b)", () => {
    it("is offered on the turn the land entered", () => {
        expect(read(TURN, false)).toEqual({
            tappable: true,
            menu: "gated-mana",
        });
    });

    it("is offered on a later turn beside a basic land (CR 205.4c)", () => {
        expect(read(TURN - 1, true)).toEqual({
            tappable: true,
            menu: "gated-mana",
        });
    });

    it("is withheld on a later turn with no basic land", () => {
        expect(read(TURN - 1, false)).toEqual({ tappable: false, menu: null });
    });
});
