// The block Trigger Head kinds through the expanded ability's answer to real
// block events (CR 509.3, ADR 0182 §3).
//
// Each case registers a definition carrying ONE trigger descriptor — the form
// both the Oracle Compiler and a hand-written card author — so the registry's
// expansion seam builds the ability, and drives it through the real block
// emitter (`emitBlockersConfirmedEvents`), the real trigger scan and the real
// stack. The block graph is fixed: p1 attacks with a1, a2 and a3; p2's Wall b1
// blocks a1 AND a2, p2's Bear b2 blocks a1, and a3 is unblocked. So every
// reading has a distinct count: per blocker (2), per blocked attacker (2), per
// pair (3), and the once-per-combat rules collapse a multi-block to one.
//
// The Oracle half (do the forms lower to these heads?) is
// `oracle/__tests__/blockTriggerHeads.test.ts`.

import { describe, expect, it } from "vitest";
import { registerTokenDefinition } from "../../cards";
import type { TriggerHead } from "../../cards/compiledTriggers";
import type { CardDefinition, EffectOp, GameEvent } from "../../cards/types";
import { batteringRam } from "../../cards/sets/atq/colorless.cards";
import { infiniteAuthority } from "../../cards/sets/leg/white.cards";
import { amphibiousKavu } from "../../cards/sets/pls/green.cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { getEffectivePT } from "../layers";
import { emitBlockersConfirmedEvents } from "../phases";
import { resolveTopOfStack, type GameState } from "../state";

const GAIN_ONE: EffectOp[] = [
    { op: "gainLife", player: "controller", amount: 1 },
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

const BEAR = vanilla("test-9778-bear", "Bear");
const WALL = vanilla("test-9778-wall", "Wall");

let serial = 0;

/** A definition whose one trigger is `head` — a creature (Bear) or, for a
 *  watcher that is no combatant, an enchantment. */
function withHead(
    head: TriggerHead,
    shape: "creature" | "enchantment" = "creature",
    effects: EffectOp[] = GAIN_ONE
): CardDefinition {
    serial += 1;
    const id = `test-9778-watcher-${serial}`;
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
            : { types: ["Enchantment"], subtypes: [] }),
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

type Seat = "a1" | "a2" | "a3" | "b1" | "b2";

/**
 * The fixed block graph, with `watcher` as the definition of the creature in
 * `seat`, or (seat `"p1"` / `"p2"`) as a separate permanent of that player —
 * attached to `attachedTo` when given, the Aura / Equipment host case.
 */
function blockState(
    watcher: CardDefinition,
    seat: Seat | "p1" | "p2",
    attachedTo?: Seat,
    bear: CardDefinition = BEAR
): GameState {
    const def = (s: Seat, fallback: CardDefinition) =>
        seat === s ? watcher.id : fallback.id;
    const extra = (player: "p1" | "p2") =>
        seat === player
            ? [
                  makeInstance(watcher.id, {
                      id: "w",
                      controllerId: player,
                      ...(attachedTo !== undefined ? { attachedTo } : {}),
                  }),
              ]
            : [];
    return makeState({
        players: [
            makePlayer("p1", {
                battlefield: [
                    makeInstance(def("a1", BEAR), {
                        id: "a1",
                        controllerId: "p1",
                    }),
                    makeInstance(def("a2", BEAR), {
                        id: "a2",
                        controllerId: "p1",
                    }),
                    makeInstance(def("a3", BEAR), {
                        id: "a3",
                        controllerId: "p1",
                    }),
                    ...extra("p1"),
                ],
            }),
            makePlayer("p2", {
                battlefield: [
                    makeInstance(def("b1", WALL), {
                        id: "b1",
                        controllerId: "p2",
                    }),
                    makeInstance(def("b2", bear), {
                        id: "b2",
                        controllerId: "p2",
                    }),
                    ...extra("p2"),
                ],
            }),
        ],
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        phase: "DECLARE_BLOCKERS",
        combat: {
            attackerIds: ["a1", "a2", "a3"],
            confirmed: true,
            blockersConfirmed: true,
            blockerAssignments: { b1: ["a1", "a2"], b2: ["a1"] },
        },
    });
}

/** A compact name for each firing: the event and the creature(s) it is
 *  about, sorted, so a case reads as the set of firings it expects. */
function firingKey(event: GameEvent | undefined): string {
    if (event === undefined) return "none";
    switch (event.type) {
        case "BLOCKER_DECLARED":
            return `declared:${event.blockerId}`;
        case "ATTACKER_BLOCKED":
            return `blocked:${event.attackerId}`;
        case "BLOCKERS_CONFIRMED":
            return `pair:${event.blockerId}>${event.attackerId}`;
        default:
            return event.type;
    }
}

function firings(
    head: TriggerHead,
    seat: Seat | "p1" | "p2",
    attachedTo?: Seat,
    bear?: CardDefinition
): string[] {
    const shape = seat === "p1" || seat === "p2" ? "enchantment" : "creature";
    const state = blockState(withHead(head, shape), seat, attachedTo, bear);
    emitBlockersConfirmedEvents(state);
    return state.stack.map((item) => firingKey(item.triggerEvent)).sort();
}

describe("block heads — the source itself (CR 509.3)", () => {
    it("CR 509.3a — 'blocks' fires once for a creature blocking two attackers", () => {
        expect(firings({ kind: "blocks" }, "b1")).toEqual(["declared:b1"]);
    });

    it("CR 509.3b — 'blocks a creature' fires once for each attacker it blocks", () => {
        expect(firings({ kind: "blocks", perPair: true }, "b1")).toEqual([
            "pair:b1>a1",
            "pair:b1>a2",
        ]);
    });

    it("CR 509.3c — 'becomes blocked' fires once for an attacker blocked by two creatures", () => {
        expect(firings({ kind: "becomes-blocked" }, "a1")).toEqual([
            "blocked:a1",
        ]);
    });

    it("CR 509.3d — 'becomes blocked by a creature' fires once for each blocker", () => {
        expect(
            firings({ kind: "becomes-blocked", perPair: true }, "a1")
        ).toEqual(["pair:b1>a1", "pair:b2>a1"]);
    });

    it("CR 509.1h — an unblocked attacker never becomes blocked", () => {
        expect(firings({ kind: "becomes-blocked" }, "a3")).toEqual([]);
        expect(
            firings({ kind: "becomes-blocked", perPair: true }, "a3")
        ).toEqual([]);
    });

    it("CR 509.3a + CR 509.3c — 'blocks or becomes blocked' fires once on either side", () => {
        const head: TriggerHead = { kind: "blocks-or-becomes-blocked" };
        expect(firings(head, "b1")).toEqual(["declared:b1"]);
        expect(firings(head, "a1")).toEqual(["blocked:a1"]);
        expect(firings(head, "a3")).toEqual([]);
    });

    it("CR 509.3b + CR 509.3d — '… by a creature' fires once per pair on either side", () => {
        const head: TriggerHead = {
            kind: "blocks-or-becomes-blocked",
            perPair: true,
        };
        expect(firings(head, "b1")).toEqual(["pair:b1>a1", "pair:b1>a2"]);
        expect(firings(head, "a1")).toEqual(["pair:b1>a1", "pair:b2>a1"]);
    });
});

/** The head a real card's descriptor declares, by descriptor id. */
function cardHead(card: CardDefinition, descriptorId: string): TriggerHead {
    const descriptor = card.triggerDescriptors?.find(
        (d) => d.id === descriptorId
    );
    if (descriptor?.head === undefined)
        throw new Error(`no head on ${descriptorId}`);
    return descriptor.head;
}

/** p2's blocking Bear b2, recoloured or resized: the object of the pair. */
function bearVariant(
    id: string,
    fields: Partial<Pick<CardDefinition, "manaCost" | "toughness">>
): CardDefinition {
    const definition = { ...BEAR, id, ...fields } as CardDefinition;
    registerTokenDefinition(definition);
    return definition;
}

const BLUE_BEAR = bearVariant("test-12736-blue-bear", {
    manaCost: { U: 1, X: 1 },
});
const BLACK_BEAR = bearVariant("test-12736-black-bear", {
    manaCost: { B: 1, X: 1 },
});
const BIG_BEAR = bearVariant("test-12736-big-bear", { toughness: 4 });

describe("block heads — the object filter (CR 509.3b, CR 509.3d)", () => {
    it("CR 509.3d — 'becomes blocked by a Wall': only the Wall's pair fires (Battering Ram)", () => {
        const head = cardHead(batteringRam(), "battering-ram-wall-destroy");
        expect(firings(head, "a1")).toEqual(["pair:b1>a1"]);
        // a2 is blocked by the Wall alone; a3 is unblocked.
        expect(firings(head, "a2")).toEqual(["pair:b1>a2"]);
        expect(firings(head, "a3")).toEqual([]);
    });

    it("CR 509.3b / 509.3d + CR 603.2c — 'by one or more blue and/or black creatures': the blue blocker's pair, once (Amphibious Kavu)", () => {
        const head = cardHead(amphibiousKavu(), "amphibious-kavu-combat-pump");
        // a1 is blocked by the colourless Wall and the blue Bear: one firing.
        expect(firings(head, "a1", undefined, BLUE_BEAR)).toEqual([
            "pair:b2>a1",
        ]);
        // "and/or": a black blocker is one too.
        expect(firings(head, "a1", undefined, BLACK_BEAR)).toEqual([
            "pair:b2>a1",
        ]);
        // A colourless blocker is no blue or black creature.
        expect(firings(head, "a1")).toEqual([]);
        // The blue Bear blocking: its attacker is colourless.
        expect(firings(head, "b2", undefined, BLUE_BEAR)).toEqual([]);
    });

    it("CR 509.3b / 509.3d — 'by a creature with toughness 3 or less': the other side's toughness, on the host (Infinite Authority)", () => {
        const head = cardHead(
            infiniteAuthority(),
            "infinite-authority-combat-kill"
        );
        // The Aura's host a1 is blocked by the 2-toughness Wall and the
        // 4-toughness Bear: only the Wall's pair fires.
        expect(firings(head, "p1", "a1", BIG_BEAR)).toEqual(["pair:b1>a1"]);
        // The host b2 (toughness 4) blocks a1 (toughness 2): it fires.
        expect(firings(head, "p2", "b2", BIG_BEAR)).toEqual(["pair:b2>a1"]);
    });
});

describe("block heads — the shared subject (CR 509.3 + CR 109.2)", () => {
    it("scope 'yours': each of the controller's blockers, none of the opponent's", () => {
        const head: TriggerHead = { kind: "blocks", scope: "yours" };
        expect(firings(head, "p2")).toEqual(["declared:b1", "declared:b2"]);
        expect(firings(head, "p1")).toEqual([]);
    });

    it("scope 'opponents': each of the opponent's blocked attackers", () => {
        expect(
            firings({ kind: "becomes-blocked", scope: "opponents" }, "p2")
        ).toEqual(["blocked:a1", "blocked:a2"]);
    });

    it("scope 'yours' on both sides, per pair: one firing for each pair", () => {
        const head: TriggerHead = {
            kind: "blocks-or-becomes-blocked",
            scope: "yours",
            perPair: true,
        };
        expect(firings(head, "p1")).toEqual([
            "pair:b1>a1",
            "pair:b1>a2",
            "pair:b2>a1",
        ]);
    });

    it("CR 509.3f — the filter reads the subject's type line as the block is declared", () => {
        expect(
            firings(
                {
                    kind: "blocks",
                    scope: "any",
                    filter: { subtypes: ["Wall"] },
                },
                "p1"
            )
        ).toEqual(["declared:b1"]);
    });

    it("CR 303.4b — scope 'host': the creature the permanent is attached to", () => {
        expect(firings({ kind: "blocks", scope: "host" }, "p2", "b2")).toEqual([
            "declared:b2",
        ]);
        expect(
            firings(
                { kind: "becomes-blocked", scope: "host", perPair: true },
                "p1",
                "a1"
            )
        ).toEqual(["pair:b1>a1", "pair:b2>a1"]);
    });
});

describe("block heads — what the body reads (CR 608.2h)", () => {
    it("CR 509.3c — '$event.combatant' behind 'becomes blocked' is the blocked attacker", () => {
        const watcher = withHead(
            { kind: "becomes-blocked", scope: "yours" },
            "enchantment",
            [
                {
                    op: "pump",
                    target: { ref: "$event.combatant" },
                    power: 1,
                    toughness: 1,
                    duration: { phase: "end-of-turn" },
                },
            ]
        );
        const state = blockState(watcher, "p1");
        emitBlockersConfirmedEvents(state);
        while (state.stack.length > 0)
            if (resolveTopOfStack(state) === null) break;

        const power = (id: string) =>
            getEffectivePT(
                state,
                state.players[0]!.battlefield.find((c) => c.id === id)!
            ).power;
        expect([power("a1"), power("a2"), power("a3")]).toEqual([3, 3, 2]);
    });
});
