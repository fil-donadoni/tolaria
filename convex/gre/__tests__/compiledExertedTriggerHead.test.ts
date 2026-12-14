// The `exerted` Trigger Head kind through the expanded ability's answer to
// real exert events (CR 701.43, ADR 0182 §3).
//
// Each case registers a definition carrying ONE trigger descriptor — the form
// both the Oracle Compiler and a hand-written card author — so the registry's
// expansion seam builds the ability, and drives it through the two real exert
// payment sites (`gre/exert.ts`): the optional attack cost paid at the
// declare-attackers choke point (`emitAttackersDeclaredEvents`, CR 701.43d /
// 508.1g) and the activation-cost leg (`payExertActivationCost`, CR 602.1a),
// then the real trigger scan and the real stack.
//
// The Oracle half (does the form lower to this head?) is
// `oracle/__tests__/exertedTriggerHead.test.ts`.

import { describe, expect, it } from "vitest";
import { registerTokenDefinition } from "../../cards";
import {
    resolveCompiledTrigger,
    type TriggerHead,
} from "../../cards/compiledTriggers";
import type { CardDefinition, EffectOp } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { payExertActivationCost } from "../exert";
import { emitAttackersDeclaredEvents } from "../phases";
import { processPendingActionTriggers, type GameState } from "../state";

const GAIN_ONE: EffectOp[] = [
    { op: "gainLife", player: "controller", amount: 1 },
];

function register(definition: CardDefinition): CardDefinition {
    registerTokenDefinition(definition);
    return definition;
}

const BEAR = register({
    id: "test-12683-bear",
    name: "Test Bear",
    types: ["Creature"],
    subtypes: ["Bear"],
    manaCost: { X: 2 },
    power: 2,
    toughness: 2,
    rarity: "common",
    oracleText: "",
} as unknown as CardDefinition);

const LAND = register({
    id: "test-12683-land",
    name: "Test Land",
    types: ["Land"],
    subtypes: [],
    rarity: "common",
    oracleText: "",
} as unknown as CardDefinition);

let serial = 0;

/** A definition whose one trigger is `head` — a creature (Bear) that can
 *  itself attack, or, for a watcher that is no attacker, an enchantment. */
function withHead(
    head: TriggerHead,
    shape: "creature" | "enchantment"
): CardDefinition {
    serial += 1;
    const id = `test-12683-watcher-${serial}`;
    return register({
        id,
        name: `Test Watcher ${serial}`,
        ...(shape === "creature"
            ? {
                  types: ["Creature"],
                  subtypes: ["Bear"],
                  power: 2,
                  toughness: 2,
              }
            : { types: ["Enchantment"], subtypes: [] }),
        manaCost: { X: 2 },
        rarity: "common",
        oracleText: "test trigger",
        triggerDescriptors: [
            {
                id: `${id}-trigger`,
                oracleText: "test trigger",
                head,
                effects: GAIN_ONE,
            },
        ],
    } as unknown as CardDefinition);
}

/**
 * p1 attacks with a1 and a2 and controls the land l1; p2 controls b1. The
 * watcher is the creature in seat a1, or (seat "p1" / "p2") an enchantment
 * of that player.
 */
function exertState(
    watcher: CardDefinition,
    seat: "a1" | "p1" | "p2",
    exertedIds: string[]
): GameState {
    const extra = (player: "p1" | "p2") =>
        seat === player
            ? [makeInstance(watcher.id, { id: "w", controllerId: player })]
            : [];
    return makeState({
        players: [
            makePlayer("p1", {
                battlefield: [
                    makeInstance(seat === "a1" ? watcher.id : BEAR.id, {
                        id: "a1",
                        controllerId: "p1",
                    }),
                    makeInstance(BEAR.id, { id: "a2", controllerId: "p1" }),
                    makeInstance(LAND.id, { id: "l1", controllerId: "p1" }),
                    ...extra("p1"),
                ],
            }),
            makePlayer("p2", {
                battlefield: [
                    makeInstance(BEAR.id, { id: "b1", controllerId: "p2" }),
                    ...extra("p2"),
                ],
            }),
        ],
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        phase: "DECLARE_ATTACKERS",
        combat: {
            attackerIds: ["a1", "a2"],
            confirmed: false,
            blockerAssignments: {},
            blockersConfirmed: false,
            ...(exertedIds.length > 0 ? { exertedIds } : {}),
        },
    });
}

/** The exerted permanent each firing on the stack is about, sorted. */
function firedFor(state: GameState): string[] {
    return state.stack
        .filter((item) => item.triggerEvent?.type === "PERMANENT_EXERTED")
        .map((item) =>
            item.triggerEvent?.type === "PERMANENT_EXERTED"
                ? item.triggerEvent.permanentId
                : ""
        )
        .sort();
}

/** CR 701.43d / 508.1g — the attack-cost site: the chosen exerts are paid as
 *  the declaration is locked in. */
function attackFirings(
    head: TriggerHead,
    seat: "a1" | "p1" | "p2",
    exertedIds: string[]
): string[] {
    const shape = seat === "a1" ? "creature" : "enchantment";
    const state = exertState(withHead(head, shape), seat, exertedIds);
    emitAttackersDeclaredEvents(state);
    return firedFor(state);
}

/** CR 602.1a — the activation-cost site: `cost.exertThis` exerts `payer`
 *  and queues the event the next trigger scan reads. */
function costFirings(
    head: TriggerHead,
    seat: "p1" | "p2",
    payer: string
): string[] {
    const state = exertState(withHead(head, "enchantment"), seat, []);
    const card = state.players[0].battlefield.find((c) => c.id === payer)!;
    payExertActivationCost(state, card);
    processPendingActionTriggers(state);
    return firedFor(state);
}

const SELF: TriggerHead = { kind: "exerted", scope: "self" };
const YOU_EXERT_A_CREATURE: TriggerHead = {
    kind: "exerted",
    scope: "yours",
    filter: { types: ["Creature"] },
};

describe("exerted head — the linked 'when you do' (CR 701.43d / 607.2h)", () => {
    it("CR 607.2h — fires on the source's own exert as it attacks", () => {
        expect(attackFirings(SELF, "a1", ["a1"])).toEqual(["a1"]);
    });

    it("CR 607.2h — another creature's exert is no action of this static ability", () => {
        expect(attackFirings(SELF, "a1", ["a2"])).toEqual([]);
    });

    it("CR 508.1g — an attack with no exert paid fires nothing", () => {
        expect(attackFirings(SELF, "a1", [])).toEqual([]);
    });

    it("CR 603.3d — the expanded ability announces the descriptor's target", () => {
        const ability = resolveCompiledTrigger({
            id: "t",
            oracleText: "t",
            head: SELF,
            targetRequirement: {
                type: "Creature",
                count: 1,
                controller: "opponent",
                excludeSubtypes: "Dragon",
            },
            effects: [{ op: "dealDamage", amount: 4, to: { target: 0 } }],
        });
        expect(ability.event).toBe("PERMANENT_EXERTED");
        expect(ability.targetRequirement).toEqual({
            type: "Creature",
            count: 1,
            controller: "opponent",
            excludeSubtypes: "Dragon",
        });
    });
});

describe("exerted head — 'whenever you exert a creature' (CR 701.43a)", () => {
    it("CR 701.43a — fires once for each creature its controller exerts as it attacks", () => {
        expect(attackFirings(YOU_EXERT_A_CREATURE, "p1", ["a1", "a2"])).toEqual(
            ["a1", "a2"]
        );
    });

    it("CR 701.43a — an opponent's exert is not one 'you' made", () => {
        expect(attackFirings(YOU_EXERT_A_CREATURE, "p2", ["a1"])).toEqual([]);
    });

    it("CR 602.1a — an exert paid as an activation cost counts as well", () => {
        expect(costFirings(YOU_EXERT_A_CREATURE, "p1", "a2")).toEqual(["a2"]);
    });

    it("CR 701.43a — exerting a land is no exert of a creature", () => {
        expect(costFirings(YOU_EXERT_A_CREATURE, "p1", "l1")).toEqual([]);
    });

    it("CR 701.43a — without the creature filter, any permanent of yours counts", () => {
        expect(
            costFirings({ kind: "exerted", scope: "yours" }, "p1", "l1")
        ).toEqual(["l1"]);
    });
});
