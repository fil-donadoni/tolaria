// CR 603.7b — "Whenever <event> this turn, …": a delayed triggered ability with
// a stated duration, whose event is any Trigger Head. And CR 603.7a / 700.4 —
// "When that creature dies this turn, …", whose body reads the death.
import { describe, it, expect } from "vitest";
import { registerTokenDefinition } from "../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { projectPublicState } from "../../gameProjections";
import { validateEffectScript } from "../effects/validate";
import { finalizeCleanup } from "../phases";
import { collectTriggers } from "../triggers";
import {
    emitSpellCastEvent,
    getPlayer,
    processPendingActionTriggers,
    removePermanentTo,
    resolveTopOfStack,
} from "../state";
import type { GameState } from "../state";
import type { CardDefinition, EffectOp, GameEvent } from "../../cards/types";
import { persisted } from "./reservedFieldNames.helper";

const card = (
    id: string,
    types: CardDefinition["types"],
    effects: EffectOp[],
    extra: Partial<CardDefinition> = {}
): CardDefinition => {
    const def: CardDefinition = {
        id,
        name: id,
        rarity: "common",
        manaCost: { R: 1 },
        types,
        effects,
        ...extra,
    };
    registerTokenDefinition(def);
    return def;
};

const BEAR = card("test-turn-bear", ["Creature"], [], {
    power: 2,
    toughness: 2,
});
const ENTERS = card(
    "test-turn-enters",
    ["Instant"],
    [
        {
            op: "delayedTrigger",
            timing: "this-turn-whenever",
            head: {
                kind: "entered",
                scope: "yours",
                filter: { types: ["Creature"] },
            },
            oracleText:
                "Whenever a creature you control enters this turn, put a +1/+1 counter on it.",
            effects: [
                {
                    op: "counters",
                    action: "add",
                    target: { ref: "$event.instanceId" },
                    counter: "+1/+1",
                    count: 1,
                },
            ],
        },
    ]
);
const CAST = card(
    "test-turn-cast",
    ["Sorcery"],
    [
        {
            op: "delayedTrigger",
            timing: "this-turn-whenever",
            head: { kind: "spell-cast", scope: "you" },
            oracleText:
                "Whenever you cast a spell this turn, target creature gets a +1/+1 counter.",
            targetRequirement: { type: "Creature", count: 1 },
            effects: [
                {
                    op: "counters",
                    action: "add",
                    target: { target: 0 },
                    counter: "+1/+1",
                    count: 1,
                },
            ],
        },
    ]
);
const BATCH = card(
    "test-turn-batch",
    ["Sorcery"],
    [
        {
            op: "delayedTrigger",
            timing: "this-turn-whenever",
            head: {
                kind: "entered",
                scope: "yours",
                filter: { types: ["Creature"] },
                oncePerEventBatch: true,
            },
            oracleText:
                "Whenever one or more creatures you control enter this turn, you gain 1 life.",
            effects: [{ op: "gainLife", player: "controller", amount: 1 }],
        },
    ]
);
// CR 603.7a — the token enters while the same spell resolves, first.
const TOKEN_FIRST = card(
    "test-turn-token-first",
    ["Sorcery"],
    [
        {
            op: "createToken",
            token: {
                name: "Goblin",
                types: ["Creature"],
                subtypes: ["Goblin"],
                power: 1,
                toughness: 1,
                colors: ["R"],
            },
            controller: "controller",
            count: 1,
        },
        {
            op: "delayedTrigger",
            timing: "this-turn-whenever",
            head: {
                kind: "entered",
                scope: "yours",
                filter: { types: ["Creature"] },
            },
            oracleText:
                "Whenever a creature you control enters this turn, you gain 1 life.",
            effects: [{ op: "gainLife", player: "controller", amount: 1 }],
        },
    ]
);
const TOKEN_LAST = card(
    "test-turn-token-last",
    ["Sorcery"],
    [...TOKEN_FIRST.effects!].reverse()
);
const COPY = card(
    "test-turn-copy",
    ["Instant"],
    [
        {
            op: "delayedTrigger",
            timing: "this-turn-whenever",
            head: {
                kind: "entered",
                scope: "opponents",
                filter: { types: ["Creature"] },
            },
            oracleText:
                "Whenever a creature an opponent controls enters this turn, create a token that's a copy of that creature.",
            effects: [
                {
                    op: "createTokenCopy",
                    source: { ref: "$event.instanceId" },
                    controller: "controller",
                },
            ],
        },
    ]
);
const DIES = card(
    "test-turn-dies",
    ["Instant"],
    [
        {
            op: "delayedTrigger",
            timing: "dies",
            watch: { target: 0 },
            oracleText:
                "When that creature dies this turn, its controller loses 2 life.",
            effects: [
                {
                    op: "loseLife",
                    player: { ref: "$event.controllerId" },
                    amount: 2,
                },
            ],
        },
    ],
    { targetRequirement: { type: "Creature", count: 1 } }
);

function armed(id: string): GameState {
    const state = makeState({ players: [makePlayer("p1"), makePlayer("p2")] });
    pushSpell(state, id, "p1");
    resolveTopOfStack(state);
    return state;
}

function enter(state: GameState, id: string, owner: string): GameEvent {
    const bear = makeInstance(BEAR.id, { id, ownerId: owner });
    getPlayer(state, owner).battlefield.push(bear);
    return {
        type: "PERMANENT_ENTERED",
        instanceId: id,
        controllerId: owner,
        types: ["Creature"],
        subtypes: [],
    } as unknown as GameEvent;
}

const counters = (state: GameState, id: string) =>
    state.players.flatMap((p) => p.battlefield).find((c) => c.id === id)
        ?.counters?.["+1/+1"] ?? 0;

describe("whenever <event> this turn (CR 603.7b)", () => {
    it("validates, and refuses the timing without its head and the head elsewhere", () => {
        for (const def of [ENTERS, CAST, BATCH, DIES])
            expect(validateEffectScript(def)).toEqual([]);
        const op = ENTERS.effects![0] as Extract<
            EffectOp,
            { op: "delayedTrigger" }
        >;
        const { head, ...headless } = op;
        expect(
            validateEffectScript({ ...ENTERS, effects: [headless] })
        ).not.toEqual([]);
        expect(
            validateEffectScript({
                ...ENTERS,
                effects: [
                    {
                        op: "delayedTrigger",
                        timing: "next-end-step",
                        head,
                        oracleText: "x",
                        effects: [
                            { op: "draw", player: "controller", count: 1 },
                        ],
                    },
                ],
            })
        ).not.toEqual([]);
        // A field the head's event does not carry (ADR 0049).
        expect(
            validateEffectScript({
                ...ENTERS,
                effects: [
                    {
                        ...op,
                        effects: [
                            {
                                op: "gainLife",
                                player: "controller",
                                amount: { ref: "$event.amount" },
                            },
                        ],
                    },
                ],
            })
        ).not.toEqual([]);
    });

    it("fires on every matching event, naming each one's object", () => {
        const state = armed(ENTERS.id);
        for (const id of ["b1", "b2"]) {
            state.stack.push(
                ...collectTriggers(state, [enter(state, id, "p1")])
            );
            expect(state.stack).toHaveLength(1);
            resolveTopOfStack(state);
            expect(counters(state, id)).toBe(1);
        }
        expect(state.delayedTriggers).toHaveLength(1);
    });

    it("ignores the opponent's creature", () => {
        const state = armed(ENTERS.id);
        expect(collectTriggers(state, [enter(state, "theirs", "p2")])).toEqual(
            []
        );
    });

    it("sees only what happens after it is created (CR 603.7a)", () => {
        // The resolution drains its own events: the token's entry before the
        // ability existed is no trigger, the one after it is.
        const before = armed(TOKEN_FIRST.id);
        processPendingActionTriggers(before);
        expect(before.stack).toHaveLength(0);
        expect(
            collectTriggers(before, [enter(before, "later", "p1")])
        ).toHaveLength(1);

        const after = armed(TOKEN_LAST.id);
        processPendingActionTriggers(after);
        expect(after.stack).toHaveLength(1);
    });

    it("copies a creature that left before it resolved (CR 608.2h)", () => {
        const state = armed(COPY.id);
        state.stack.push(
            ...collectTriggers(state, [enter(state, "theirs", "p2")])
        );
        expect(state.stack).toHaveLength(1);
        removePermanentTo(state, "theirs", "graveyard");
        expect(getPlayer(state, "p2").battlefield).toHaveLength(0);
        resolveTopOfStack(state);
        const made = getPlayer(state, "p1").battlefield;
        expect(made).toHaveLength(1);
        expect(made[0].card.id).toBe(BEAR.id);
    });

    it("fires once for a batch behind a one-or-more head (CR 603.2c)", () => {
        const state = armed(BATCH.id);
        const fired = collectTriggers(state, [
            enter(state, "b1", "p1"),
            enter(state, "b2", "p1"),
        ]);
        expect(fired).toHaveLength(1);
        expect(collectTriggers(state, [enter(state, "b3", "p1")])).toHaveLength(
            1
        );
    });

    it("announces a target at each firing (CR 603.3d)", () => {
        const state = armed(CAST.id);
        enter(state, "b1", "p1");
        enter(state, "b2", "p1");
        const spell = pushSpell(state, BATCH.id, "p1");
        emitSpellCastEvent(state, spell);
        processPendingActionTriggers(state);
        expect(state.pendingTarget).toBeDefined();
    });

    it("ends at cleanup (CR 514.2)", () => {
        const state = armed(ENTERS.id);
        finalizeCleanup(state);
        expect(state.delayedTriggers).toBeUndefined();
        expect(collectTriggers(state, [enter(state, "b1", "p1")])).toEqual([]);
    });

    it("still fires after a save, and on the projected state the client's Brain plays", () => {
        const saved = persisted(armed(ENTERS.id));
        expect(collectTriggers(saved, [enter(saved, "b1", "p1")])).toHaveLength(
            1
        );
        const seen = projectPublicState(armed(ENTERS.id), 1, "p2");
        expect(seen.delayedTriggers?.[0]).toMatchObject({
            timing: "this-turn-whenever",
            head: { kind: "entered", scope: "yours" },
        });
    });
});

describe("when that creature dies this turn (CR 603.7a, CR 700.4)", () => {
    it("reads the death: its controller, once", () => {
        const state = makeState({
            players: [makePlayer("p1"), makePlayer("p2")],
        });
        enter(state, "b1", "p2");
        pushSpell(state, DIES.id, "p1", [{ type: "permanent", id: "b1" }]);
        resolveTopOfStack(state);
        const before = getPlayer(state, "p2").life;
        const death = {
            type: "CREATURE_DIED",
            creatureInstanceId: "b1",
            creatureControllerId: "p2",
            creatureOwnerId: "p2",
            creatureTypes: ["Creature"],
        } as unknown as GameEvent;
        state.stack.push(...collectTriggers(state, [death]));
        expect(state.stack).toHaveLength(1);
        resolveTopOfStack(state);
        expect(getPlayer(state, "p2").life).toBe(before - 2);
        expect(state.delayedTriggers).toBeUndefined();
    });
});
