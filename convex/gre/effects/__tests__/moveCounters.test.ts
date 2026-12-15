// `moveCounters` (issue #11428) — every counter, of EVERY kind, from one
// object onto another: the Op's permanent test.
//
//  1. MOVE (CR 122.5) off a live object: each kind leaves the source and
//     lands on the destination; not possible — nothing moves — onto itself
//     or with either object gone (CR 608.2b); crosses the wire.
//  2. PUT (CR 122.8) from the object whose departure fired the trigger, read
//     as last-known information (CR 603.10a / 608.2h): the trigger's own
//     source ("when this creature dies, put its counters on …") and ANOTHER
//     object ("whenever a creature you control leaves the battlefield, … put
//     those counters on ~"), through both departure events.
//  3. The validator admits `{ departed: true }` only at a departure-trigger
//     site.

import { describe, expect, it } from "vitest";
import { getCardByName } from "../../../cards";
import { withTemporaryDefinition } from "../../../cards/registry";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../../cards/__tests__/setup.helper";
import { diedTrigger } from "../../../cards/abilities/triggers/diedTrigger";
import { leftTrigger } from "../../../cards/abilities/triggers/leftTrigger";
import type {
    CardDefinition,
    ExpandedCardDefinition,
    EffectOp,
} from "../../../cards/types";
import { projectPublicState } from "../../../gameProjections";
import {
    processPendingActionTriggers,
    removePermanentTo,
    resolveTopOfStack,
    type CardInstanceState,
    type GameState,
} from "../../state";
import { validateEffectScript } from "../validate";

const BEARS = getCardByName("Grizzly Bears").id;

const MOVE: EffectOp[] = [
    { op: "moveCounters", source: { target: 0 }, onto: { target: 1 } },
];

function withMoveSpell<T>(fn: (id: string) => T): T {
    const def: CardDefinition = {
        id: "t11428-move-counters",
        name: "t11428-move-counters",
        rarity: "common",
        manaCost: { G: 1 },
        types: ["Sorcery"],
        targetRequirement: { type: "Creature", count: 2 },
        effects: MOVE,
    };
    return withTemporaryDefinition(def, () => fn(def.id));
}

function creature(
    cardId: string,
    id: string,
    owner: string,
    counters?: Record<string, number>
): CardInstanceState {
    return makeInstance(cardId, {
        id,
        controllerId: owner,
        ownerId: owner,
        zone: "battlefield",
        ...(counters ? { counters } : {}),
    });
}

function board(
    mine: CardInstanceState[],
    theirs: CardInstanceState[] = []
): GameState {
    return makeState({
        players: [
            makePlayer("p1", { battlefield: mine }),
            makePlayer("p2", { battlefield: theirs }),
        ],
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        phase: "PRECOMBAT_MAIN",
    });
}

const onBattlefield = (state: GameState, id: string) =>
    state.players.flatMap((p) => p.battlefield).find((c) => c.id === id);

const countersOn = (state: GameState, id: string) => {
    const live = Object.entries(onBattlefield(state, id)?.counters ?? {});
    return Object.fromEntries(live.filter(([, n]) => n > 0));
};

function drainStack(state: GameState): void {
    let guard = 0;
    while (state.stack.length > 0 && guard++ < 10) resolveTopOfStack(state);
}

describe("Effect Script Op: moveCounters — MOVE (CR 122.5, issue #11428)", () => {
    it("CR 122.5 — every kind leaves the source and lands on the destination, adding to what it had; crosses the wire", () => {
        withMoveSpell((id) => {
            const state = board([
                creature(BEARS, "from", "p1", { "+1/+1": 2, charge: 1 }),
                creature(BEARS, "onto", "p1", { "+1/+1": 1 }),
            ]);
            pushSpell(state, id, "p1", [
                { type: "permanent", id: "from" },
                { type: "permanent", id: "onto" },
            ]);
            resolveTopOfStack(state);
            expect(countersOn(state, "from")).toEqual({});
            expect(countersOn(state, "onto")).toEqual({
                "+1/+1": 3,
                charge: 1,
            });

            const wire = projectPublicState(state, 1, "p1");
            const slim = wire.players[0].battlefield.find(
                (c) => c.id === "onto"
            )!;
            expect(slim.counters).toEqual({ "+1/+1": 3, charge: 1 });
        });
    });

    it("CR 122.5 — onto the same object is not possible: nothing is removed", () => {
        withMoveSpell((id) => {
            const state = board([
                creature(BEARS, "from", "p1", { "+1/+1": 2 }),
            ]);
            pushSpell(state, id, "p1", [
                { type: "permanent", id: "from" },
                { type: "permanent", id: "from" },
            ]);
            resolveTopOfStack(state);
            expect(countersOn(state, "from")).toEqual({ "+1/+1": 2 });
        });
    });

    it("CR 122.5 / 608.2b — the destination gone: nothing is removed from the source", () => {
        withMoveSpell((id) => {
            const state = board([
                creature(BEARS, "from", "p1", { "+1/+1": 2 }),
                creature(BEARS, "onto", "p1"),
            ]);
            pushSpell(state, id, "p1", [
                { type: "permanent", id: "from" },
                { type: "permanent", id: "onto" },
            ]);
            removePermanentTo(state, "onto", "graveyard");
            state.pendingEvents = [];
            resolveTopOfStack(state);
            expect(countersOn(state, "from")).toEqual({ "+1/+1": 2 });
        });
    });
});

const PUT_ON_SOURCE: EffectOp[] = [
    {
        op: "moveCounters",
        source: { departed: true },
        onto: { ref: "$source" },
    },
];

describe("Effect Script Op: moveCounters — PUT from the departed object (CR 122.8, issue #11428)", () => {
    it("CR 122.8 / 603.10a — its own source dies: the counters it died with are put on another creature", () => {
        const def: ExpandedCardDefinition = {
            id: "t11428-dies-put",
            name: "t11428-dies-put",
            rarity: "common",
            manaCost: { G: 1 },
            types: ["Creature"],
            power: 1,
            toughness: 1,
            triggeredAbilities: [
                diedTrigger({
                    id: "dies-put",
                    oracleText:
                        "When this creature dies, put its counters on target creature you control.",
                    scope: "self",
                    targetRequirement: {
                        type: "Creature",
                        count: 1,
                        controller: "you",
                    },
                    effects: [
                        {
                            op: "moveCounters",
                            source: { departed: true },
                            onto: { target: 0 },
                        },
                    ],
                }),
            ],
        };
        withTemporaryDefinition(def, () => {
            const state = board([
                creature(def.id, "dier", "p1", { "+1/+1": 2, charge: 1 }),
                creature(BEARS, "heir", "p1"),
            ]);
            removePermanentTo(state, "dier", "graveyard");
            processPendingActionTriggers(state);
            expect(state.stack).toHaveLength(1);
            expect(state.stack[0]!.targets).toEqual([
                { type: "permanent", id: "heir" },
            ]);
            drainStack(state);
            expect(countersOn(state, "heir")).toEqual({
                "+1/+1": 2,
                charge: 1,
            });
        });
    });

    it("CR 122.8 — ANOTHER creature you control leaves the battlefield: the counters IT left with are put on the source", () => {
        const def: ExpandedCardDefinition = {
            id: "t11428-left-put",
            name: "t11428-left-put",
            rarity: "common",
            manaCost: { G: 1 },
            types: ["Artifact"],
            triggeredAbilities: [
                leftTrigger({
                    id: "left-put",
                    oracleText:
                        "Whenever a creature you control leaves the battlefield, put those counters on this artifact.",
                    scope: "another-yours",
                    filter: { types: "Creature" },
                    effects: PUT_ON_SOURCE,
                }),
            ],
        };
        withTemporaryDefinition(def, () => {
            const state = board([
                creature(def.id, "relic", "p1"),
                creature(BEARS, "leaver", "p1", { "+1/+1": 3 }),
            ]);
            removePermanentTo(state, "leaver", "exile");
            processPendingActionTriggers(state);
            drainStack(state);
            expect(countersOn(state, "relic")).toEqual({ "+1/+1": 3 });
        });
    });

    it("CR 122.8 — ANOTHER creature you control DIES (a CREATURE_DIED trigger): the counters it died with are put on the source", () => {
        const def: ExpandedCardDefinition = {
            id: "t11428-died-put",
            name: "t11428-died-put",
            rarity: "common",
            manaCost: { G: 1 },
            types: ["Creature"],
            power: 1,
            toughness: 1,
            triggeredAbilities: [
                diedTrigger({
                    id: "died-put",
                    oracleText:
                        "Whenever another creature you control dies, put its counters on this creature.",
                    scope: "another-yours",
                    effects: PUT_ON_SOURCE,
                }),
            ],
        };
        withTemporaryDefinition(def, () => {
            const state = board([
                creature(def.id, "heir", "p1", { "+1/+1": 1 }),
                creature(BEARS, "dier", "p1", { "+1/+1": 2, "-1/-1": 1 }),
            ]);
            removePermanentTo(state, "dier", "graveyard");
            processPendingActionTriggers(state);
            drainStack(state);
            expect(countersOn(state, "heir")).toEqual({
                "+1/+1": 3,
                "-1/-1": 1,
            });
        });
    });

    it("a departed object with no counters puts nothing", () => {
        const def: ExpandedCardDefinition = {
            id: "t11428-left-none",
            name: "t11428-left-none",
            rarity: "common",
            manaCost: { G: 1 },
            types: ["Artifact"],
            triggeredAbilities: [
                leftTrigger({
                    id: "left-none",
                    oracleText:
                        "Whenever a creature you control leaves the battlefield, put those counters on this artifact.",
                    scope: "another-yours",
                    effects: PUT_ON_SOURCE,
                }),
            ],
        };
        withTemporaryDefinition(def, () => {
            const state = board([
                creature(def.id, "relic", "p1"),
                creature(BEARS, "leaver", "p1"),
            ]);
            removePermanentTo(state, "leaver", "graveyard");
            processPendingActionTriggers(state);
            drainStack(state);
            expect(countersOn(state, "relic")).toEqual({});
        });
    });
});

describe("validator: { departed: true } (issue #11428)", () => {
    it("is refused at a spell site, which has no departure event", () => {
        const errors = validateEffectScript({
            id: "t11428-bad",
            effects: PUT_ON_SOURCE,
        } as never);
        expect(errors.join("\n")).toMatch(/departed: true/);
    });

    it("is refused as a selector for any other Op", () => {
        const errors = validateEffectScript({
            id: "t11428-bad-destroy",
            effects: [{ op: "destroy", target: { departed: true } }],
        } as never);
        expect(errors.length).toBeGreaterThan(0);
    });
});
