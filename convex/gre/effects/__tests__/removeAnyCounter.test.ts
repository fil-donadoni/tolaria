// `removeAnyCounter` (issue #14340) — "remove a counter from <permanent>",
// no kind printed: the Op's permanent test.
//
//  1. THE PICK (CR 122.1 / 608.2d) — one kind is no choice, several raise an
//     option pick over exactly the kinds present, for the resolving
//     controller even when the permanent is the opponent's; one counter goes.
//  2. NOTHING TO REMOVE (CR 609.3) — no counter: no prompt, and `bindCount`
//     reads 0. (The source gone before resolution is asserted in 4: a spell
//     whose only target is gone never reaches the Op.)
//  3. CONSTRUCTS — `bindCount` gates an `if`; a `forEach` body asks once per
//     member and reads each answer back on its own.
//  4. FULL PATH — Leatherhead, Swamp Stalker compiled from her Oracle text:
//     combat damage → "you may" → the kind → the reflexive ability.

import { describe, expect, it } from "vitest";
import { getCardByName } from "../../../cards";
import { withTemporaryDefinition } from "../../../cards/registry";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
    submitChoice,
} from "../../../cards/__tests__/setup.helper";
import type { CardDefinition, EffectOp } from "../../../cards/types";
import { projectPublicState } from "../../../gameProjections";
import { compileCard } from "../../../oracle/compile";
import { applyMayPaySubmit } from "../../pendingChoiceSubmit";
import {
    processPendingActionTriggers,
    removePermanentTo,
    resolveTopOfStack,
    type CardInstanceState,
    type GameState,
} from "../../state";
import { validateEffectScript } from "../validate";

const BEARS = getCardByName("Grizzly Bears").id;
const SOL_RING = getCardByName("Sol Ring").id;

function permanent(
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

const countersOn = (state: GameState, id: string) =>
    Object.fromEntries(
        Object.entries(onBattlefield(state, id)?.counters ?? {}).filter(
            ([, n]) => n > 0
        )
    );

const lifeOf = (state: GameState, id: string) =>
    state.players.find((p) => p.id === id)!.life;

/** "Remove a counter from target permanent. If you do, you gain 3 life." */
const REMOVE_THEN_GAIN: EffectOp[] = [
    {
        op: "removeAnyCounter",
        target: { target: 0 },
        bindCount: "$removed",
    },
    {
        op: "if",
        predicate: { left: { ref: "$removed" }, op: "ge", right: 1 },
        then: [{ op: "gainLife", player: "controller", amount: 3 }],
    },
];

function withSpell<T>(
    effects: EffectOp[],
    targeted: boolean,
    fn: (id: string) => T
): T {
    const def: CardDefinition = {
        id: "t14340-remove-any-counter",
        name: "t14340-remove-any-counter",
        rarity: "common",
        manaCost: { B: 1 },
        types: ["Sorcery"],
        ...(targeted
            ? {
                  targetRequirement: {
                      type: ["Artifact", "Creature"],
                      count: 1,
                  },
              }
            : {}),
        effects,
    };
    return withTemporaryDefinition(def, () => fn(def.id));
}

function castAt(state: GameState, spellId: string, targetId: string): void {
    pushSpell(state, spellId, "p1", [{ type: "permanent", id: targetId }]);
    resolveTopOfStack(state);
}

describe("Effect Script Op: removeAnyCounter — the pick (CR 122.1 / 608.2d)", () => {
    it("one kind present: one counter leaves, with no prompt; crosses the wire", () => {
        withSpell(REMOVE_THEN_GAIN, true, (id) => {
            const state = board([permanent(BEARS, "b", "p1", { "+1/+1": 2 })]);
            castAt(state, id, "b");
            expect(state.pendingChoices ?? []).toHaveLength(0);
            expect(countersOn(state, "b")).toEqual({ "+1/+1": 1 });
            expect(lifeOf(state, "p1")).toBe(23);

            const wire = projectPublicState(state, 1, "p1");
            const slim = wire.players[0].battlefield.find((c) => c.id === "b")!;
            expect(slim.counters).toEqual({ "+1/+1": 1 });
        });
    });

    it("several kinds: the controller picks among exactly the kinds present, on the opponent's permanent too", () => {
        withSpell(REMOVE_THEN_GAIN, true, (id) => {
            const state = board(
                [],
                [permanent(BEARS, "b", "p2", { "+1/+1": 2, charge: 1, oil: 0 })]
            );
            castAt(state, id, "b");
            const wire = projectPublicState(state, 1, "p1");
            const prompt = wire.pendingChoices?.[0];
            expect(prompt?.playerId).toBe("p1");
            expect(prompt?.options?.map((o) => o.id)).toEqual([
                "+1/+1",
                "charge",
            ]);
            // Nothing moves before the answer.
            expect(countersOn(state, "b")).toEqual({ "+1/+1": 2, charge: 1 });

            submitChoice(state, ["charge"]);
            expect(countersOn(state, "b")).toEqual({ "+1/+1": 2 });
            expect(lifeOf(state, "p1")).toBe(23);
        });
    });
});

describe("Effect Script Op: removeAnyCounter — nothing to remove (CR 609.3)", () => {
    it("a permanent with no counters: no prompt, and the gate reads 0", () => {
        withSpell(REMOVE_THEN_GAIN, true, (id) => {
            const state = board([permanent(SOL_RING, "ring", "p1")]);
            castAt(state, id, "ring");
            expect(state.pendingChoices ?? []).toHaveLength(0);
            expect(state.stack).toHaveLength(0);
            expect(lifeOf(state, "p1")).toBe(20);
        });
    });
});

describe("Effect Script Op: removeAnyCounter — inside forEach", () => {
    it("asks once per member that has several kinds, each answer its own", () => {
        const SWEEP: EffectOp[] = [
            {
                op: "forEach",
                select: {
                    set: "permanents",
                    zone: "battlefield",
                    controller: "controller",
                    filter: { type: "Creature" },
                },
                effects: [{ op: "removeAnyCounter", target: { ref: "$each" } }],
            },
        ];
        withSpell(SWEEP, false, (id) => {
            const state = board([
                permanent(BEARS, "a", "p1", { "+1/+1": 1, charge: 1 }),
                permanent(BEARS, "b", "p1", { "+1/+1": 1, charge: 1 }),
            ]);
            pushSpell(state, id, "p1", []);
            resolveTopOfStack(state);
            submitChoice(state, ["charge"]);
            submitChoice(state, ["+1/+1"]);
            expect(state.pendingChoices ?? []).toHaveLength(0);
            expect(countersOn(state, "a")).toEqual({ "+1/+1": 1 });
            expect(countersOn(state, "b")).toEqual({ charge: 1 });
        });
    });
});

describe("Effect Script Op: removeAnyCounter — validation", () => {
    const validate = (effects: unknown[]) =>
        validateEffectScript({
            id: "host",
            name: "Host",
            targetRequirement: { type: ["Artifact", "Creature"], count: 1 },
            effects: effects as EffectOp[],
        } as never);

    it("accepts `bindCount` as a number binding a later Op reads", () => {
        expect(
            validate([
                {
                    op: "removeAnyCounter",
                    target: { target: 0 },
                    bindCount: "$n",
                },
                { op: "draw", player: "controller", count: { ref: "$n" } },
            ])
        ).toEqual([]);
    });

    it("rejects a named kind and a missing target", () => {
        expect(
            validate([
                {
                    op: "removeAnyCounter",
                    target: { target: 0 },
                    counter: "charge",
                },
            ])
        ).not.toEqual([]);
        expect(validate([{ op: "removeAnyCounter" }])).not.toEqual([]);
    });
});

describe("Leatherhead, Swamp Stalker — full path (CR 118.12 / 603.12)", () => {
    function leatherhead(): CardDefinition {
        const outcome = compileCard({
            oracleId: "ee9b606a-a1fe-43c8-84d0-9bf7b012cc75",
            name: "Leatherhead, Swamp Stalker",
            manaCost: "{2}{G}{G}",
            typeLine: "Legendary Creature — Crocodile Mutant Rogue",
            oracleText:
                "Trample\nLeatherhead enters with a hexproof counter on her.\nWhenever Leatherhead deals combat damage to a player, you may remove a counter from her. When you do, destroy target artifact or enchantment that player controls.",
            power: "5",
            toughness: "4",
            layout: "normal",
        });
        if (outcome.state !== "ready")
            throw new Error(`compiled ${outcome.state}`);
        return {
            ...outcome.definition,
            id: "t14340-leatherhead",
            rarity: "mythic",
        } as CardDefinition;
    }

    /** Leatherhead (with `counters`) has just hit p2; both sides hold a Sol
     *  Ring, and only p2's is "that player"'s. `gone`: she leaves with the
     *  ability on the stack. */
    function afterTheHit(
        def: CardDefinition,
        counters: Record<string, number>,
        gone = false
    ): GameState {
        const state = board(
            [
                permanent(def.id, "lea", "p1", counters),
                permanent(SOL_RING, "mine", "p1"),
            ],
            [permanent(SOL_RING, "theirs", "p2")]
        );
        state.pendingEvents = [
            {
                type: "DAMAGE_DEALT",
                sourceInstanceId: "lea",
                sourceControllerId: "p1",
                target: { type: "player", id: "p2" },
                amount: 5,
                isCombat: true,
            },
        ];
        processPendingActionTriggers(state);
        expect(state.stack).toHaveLength(1);
        if (gone) {
            removePermanentTo(state, "lea", "graveyard");
            state.pendingEvents = [];
        }
        resolveTopOfStack(state);
        return state;
    }

    function settle(state: GameState): void {
        for (let i = 0; i < 5 && state.stack.length > 0; i++)
            resolveTopOfStack(state);
    }

    it("two kinds: accept, pick the kind, then that player's artifact is destroyed", () => {
        const def = leatherhead();
        withTemporaryDefinition(def, () => {
            const state = afterTheHit(def, { hexproof: 1, "+1/+1": 1 });
            applyMayPaySubmit(state, { playerId: "p1", accept: true });
            submitChoice(state, ["+1/+1"]);
            expect(countersOn(state, "lea")).toEqual({ hexproof: 1 });
            settle(state);
            expect(onBattlefield(state, "theirs")).toBeUndefined();
            expect(onBattlefield(state, "mine")).toBeDefined();
        });
    });

    it("declined: the counter stays and nothing is destroyed", () => {
        const def = leatherhead();
        withTemporaryDefinition(def, () => {
            const state = afterTheHit(def, { hexproof: 1 });
            applyMayPaySubmit(state, { playerId: "p1", accept: false });
            settle(state);
            expect(countersOn(state, "lea")).toEqual({ hexproof: 1 });
            expect(onBattlefield(state, "theirs")).toBeDefined();
        });
    });

    it("no counter left: accepting removes nothing, so the reflexive ability never triggers", () => {
        const def = leatherhead();
        withTemporaryDefinition(def, () => {
            const state = afterTheHit(def, {});
            applyMayPaySubmit(state, { playerId: "p1", accept: true });
            settle(state);
            expect(onBattlefield(state, "theirs")).toBeDefined();
        });
    });

    it("gone before resolution, with two kinds: accepting asks for no kind and nothing triggers", () => {
        const def = leatherhead();
        withTemporaryDefinition(def, () => {
            const state = afterTheHit(def, { hexproof: 1, "+1/+1": 1 }, true);
            applyMayPaySubmit(state, { playerId: "p1", accept: true });
            expect(state.pendingChoices ?? []).toHaveLength(0);
            settle(state);
            expect(onBattlefield(state, "theirs")).toBeDefined();
        });
    });
});
