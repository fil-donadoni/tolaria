// The "attacks alone" Trigger Head through the expanded ability's answer to a
// real attack declaration (CR 506.5, ADR 0182 §3).
//
// "Attacks alone" is the attack head narrowed by a count of the declaration —
// `{ kind: "attacks", alone: true }` with the shared scope and filter — never
// a head of its own. Each case registers a definition carrying ONE trigger
// descriptor, the form both the Oracle Compiler and a hand-written card
// author, so the registry's expansion seam builds the ability; it is driven
// through the real declaration emitter (`emitAttackersDeclaredEvents`), the
// real trigger scan and the real stack.
//
// The board is fixed: p1 controls a1 (Bear), a2 (Samurai) and a3 (Bear); p2
// controls b1 (Bear). A case picks which of p1's creatures attack.
//
// The Oracle half (do the forms lower to these heads?) is
// `oracle/__tests__/attacksAloneHead.test.ts`.

import { describe, expect, it } from "vitest";
import { getDefinition, registerTokenDefinition } from "../../cards";
import type { TriggerHead } from "../../cards/compiledTriggers";
import type { CardDefinition, EffectOp } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    resolveTriggerOrder,
} from "../../cards/__tests__/setup.helper";
import { getEffectivePower } from "../layers";
import { emitAttackersDeclaredEvents } from "../phases";
import { resolveTopOfStack, type GameState } from "../state";

/** +1/+0 until end of turn on the creature the firing names. */
const PUMP_NAMED: EffectOp[] = [
    {
        op: "pump",
        target: { ref: "$event.soleAttacker" },
        power: 1,
        toughness: 0,
        duration: { phase: "end-of-turn" },
    },
];

function vanilla(id: string, subtype: string): CardDefinition {
    const definition = {
        id,
        name: `Test ${subtype}`,
        types: ["Creature"],
        subtypes: [subtype],
        manaCost: { X: 2 },
        power: 2,
        toughness: 2,
        rarity: "common",
        oracleText: "",
    } as unknown as CardDefinition;
    registerTokenDefinition(definition);
    return definition;
}

const BEAR = vanilla("test-9779-bear", "Bear");
const SAMURAI = vanilla("test-9779-samurai", "Samurai");

let serial = 0;

/** A definition whose one trigger is `head` — a Bear creature, or an
 *  Equipment for the host case. */
function withHead(
    head: TriggerHead,
    shape: "creature" | "equipment" = "creature",
    effects: EffectOp[] = PUMP_NAMED
): CardDefinition {
    serial += 1;
    const id = `test-9779-watcher-${serial}`;
    const definition = {
        id,
        name: `Test Watcher ${serial}`,
        ...(shape === "creature"
            ? {
                  types: ["Creature"],
                  subtypes: ["Bear"],
                  power: 2,
                  toughness: 2,
              }
            : { types: ["Artifact"], subtypes: ["Equipment"] }),
        manaCost: { X: 2 },
        rarity: "common",
        oracleText: "test trigger",
        triggerDescriptors: [
            { id: `${id}-trigger`, oracleText: "test trigger", head, effects },
        ],
    } as unknown as CardDefinition;
    registerTokenDefinition(definition);
    return definition;
}

type Seat = "a1" | "a2" | "a3" | "b1";

const SEAT_DEFINITION: Record<Seat, CardDefinition> = {
    a1: BEAR,
    a2: SAMURAI,
    a3: BEAR,
    b1: BEAR,
};

/**
 * The fixed board with p1 attacking with `attackers`. The watcher is the
 * creature in `seat`, or (`"p1"` / `"p2"`) a separate permanent of that
 * player — an Equipment attached to `attachedTo` when given.
 */
function attackState(
    watcher: CardDefinition | undefined,
    seat: Seat | "p1" | "p2",
    attackers: Seat[],
    attachedTo?: Seat
): GameState {
    const creature = (s: Seat, controllerId: string) =>
        makeInstance(
            watcher !== undefined && seat === s
                ? watcher.id
                : SEAT_DEFINITION[s].id,
            { id: s, controllerId, ownerId: controllerId }
        );
    const extra = (player: "p1" | "p2") =>
        watcher !== undefined && seat === player
            ? [
                  makeInstance(watcher.id, {
                      id: "w",
                      controllerId: player,
                      ownerId: player,
                      ...(attachedTo !== undefined ? { attachedTo } : {}),
                  }),
              ]
            : [];
    return makeState({
        players: [
            makePlayer("p1", {
                battlefield: [
                    creature("a1", "p1"),
                    creature("a2", "p1"),
                    creature("a3", "p1"),
                    ...extra("p1"),
                ],
            }),
            makePlayer("p2", {
                battlefield: [creature("b1", "p2"), ...extra("p2")],
            }),
        ],
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        phase: "DECLARE_ATTACKERS",
        combat: {
            attackerIds: attackers,
            confirmed: true,
            blockerAssignments: {},
            blockersConfirmed: false,
        },
        rngSeed: 1,
    });
}

/** How many times the head fired on p1's declaration of `attackers`. */
function firings(
    head: TriggerHead,
    seat: Seat | "p1" | "p2",
    attackers: Seat[],
    attachedTo?: Seat
): number {
    const shape = seat === "p1" || seat === "p2" ? "equipment" : "creature";
    const state = attackState(
        withHead(head, shape),
        seat,
        attackers,
        attachedTo
    );
    emitAttackersDeclaredEvents(state);
    return state.stack.length;
}

function resolveAll(state: GameState): void {
    resolveTriggerOrder(state);
    let guard = 0;
    while (state.stack.length > 0 && guard++ < 10) resolveTopOfStack(state);
}

function power(state: GameState, id: string): number {
    const permanent = state.players
        .flatMap((p) => p.battlefield)
        .find((c) => c.id === id)!;
    return getEffectivePower(state, permanent);
}

const YOURS_ALONE: TriggerHead = {
    kind: "attacks",
    scope: "yours",
    alone: true,
};

describe("attacks alone — a creature you control (CR 506.5)", () => {
    it("CR 506.5 — fires once on a one-creature declaration and names that creature, not the source", () => {
        const state = attackState(withHead(YOURS_ALONE), "a3", ["a1"]);
        emitAttackersDeclaredEvents(state);
        expect(state.stack).toHaveLength(1);
        const event = state.stack[0]!.triggerEvent;
        expect(
            event?.type === "ATTACKERS_DECLARED" && event.attackerIds
        ).toEqual(["a1"]);
        resolveAll(state);
        expect(power(state, "a1")).toBe(3);
        expect(power(state, "a3")).toBe(2);
    });

    it("CR 506.5 — does not fire when two creatures are declared, not even once per attacker", () => {
        expect(firings(YOURS_ALONE, "a3", ["a1", "a2"])).toBe(0);
    });

    it("CR 508.3a — the head without `alone` fires once per declared attacker of the same declaration", () => {
        expect(
            firings({ kind: "attacks", scope: "yours" }, "a3", ["a1", "a2"])
        ).toBe(2);
    });

    it("CR 109.2 — the scope is the source's: another player's lone attacker is not 'a creature you control'", () => {
        expect(firings(YOURS_ALONE, "b1", ["a1"])).toBe(0);
    });

    it("CR 109.2 — 'a creature an opponent controls attacks alone' fires for the opponent's lone attacker", () => {
        expect(
            firings(
                { kind: "attacks", scope: "opponents", alone: true },
                "b1",
                ["a1"]
            )
        ).toBe(1);
    });

    it("CR 109.2 — 'another creature you control' never fires for the source attacking alone", () => {
        const head: TriggerHead = {
            kind: "attacks",
            scope: "another-yours",
            alone: true,
        };
        expect(firings(head, "a1", ["a1"])).toBe(0);
        expect(firings(head, "a1", ["a3"])).toBe(1);
    });
});

describe("attacks alone — the shared filter (CR 506.5 + CR 508.3a)", () => {
    const SAMURAI_OR_WARRIOR: TriggerHead = {
        kind: "attacks",
        scope: "yours",
        filter: { subtypes: ["Samurai", "Warrior"] },
        alone: true,
    };

    it("CR 508.3a — fires when the lone attacker has a subtype the filter names", () => {
        const state = attackState(withHead(SAMURAI_OR_WARRIOR), "a3", ["a2"]);
        emitAttackersDeclaredEvents(state);
        expect(state.stack).toHaveLength(1);
        resolveAll(state);
        expect(power(state, "a2")).toBe(3);
    });

    it("CR 508.3a — does not fire when the lone attacker has none", () => {
        expect(firings(SAMURAI_OR_WARRIOR, "a3", ["a1"])).toBe(0);
    });

    it("CR 506.5 — does not fire for a Samurai attacking beside another creature", () => {
        expect(firings(SAMURAI_OR_WARRIOR, "a3", ["a2", "a1"])).toBe(0);
    });
});

describe("attacks alone — the source's host (CR 506.5 + CR 301.5a)", () => {
    const HOST_ALONE: TriggerHead = {
        kind: "attacks",
        scope: "host",
        alone: true,
    };

    it("CR 301.5a — fires when the equipped creature attacks alone, naming it", () => {
        const state = attackState(
            withHead(HOST_ALONE, "equipment"),
            "p1",
            ["a1"],
            "a1"
        );
        emitAttackersDeclaredEvents(state);
        expect(state.stack).toHaveLength(1);
        resolveAll(state);
        expect(power(state, "a1")).toBe(3);
    });

    it("CR 301.5a — does not fire when another creature attacks alone", () => {
        expect(firings(HOST_ALONE, "p1", ["a3"], "a1")).toBe(0);
    });

    it("CR 506.5 — does not fire when the equipped creature attacks beside another", () => {
        expect(firings(HOST_ALONE, "p1", ["a1", "a3"], "a1")).toBe(0);
    });
});

describe("attacks alone — the source itself (CR 506.5)", () => {
    const SELF_ALONE: TriggerHead = { kind: "attacks", alone: true };

    it("CR 506.5 — fires when the source is the only declared attacker", () => {
        expect(firings(SELF_ALONE, "a1", ["a1"])).toBe(1);
    });

    it("CR 506.5 — does not fire when another creature attacks alone", () => {
        expect(firings(SELF_ALONE, "a1", ["a3"])).toBe(0);
    });
});

describe("Exalted is built through the head (CR 702.83a)", () => {
    const EXALTED_ID = "test-9779-exalted";
    registerTokenDefinition({
        id: EXALTED_ID,
        name: "Test Exalted",
        rarity: "common",
        manaCost: { W: 1 },
        types: ["Creature"],
        subtypes: ["Human"],
        power: 1,
        toughness: 1,
        staticAbilities: ["exalted"],
    } as CardDefinition);

    it("CR 702.83a — the expanded trigger carries the attacks-alone head", () => {
        const trigger = getDefinition(EXALTED_ID)!.triggeredAbilities!.find(
            (t) => t.id === "exalted"
        )!;
        expect(trigger.headless).not.toBe(true);
        expect(trigger.head).toEqual(YOURS_ALONE);
    });

    it("CR 702.83a — pumps the lone attacker, not the exalted source", () => {
        const exalted: CardDefinition = getDefinition(EXALTED_ID)!;
        const state = attackState(exalted, "a3", ["a1"]);
        emitAttackersDeclaredEvents(state);
        expect(state.stack).toHaveLength(1);
        resolveAll(state);
        expect(power(state, "a1")).toBe(3);
        expect(power(state, "a3")).toBe(1);
    });
});
