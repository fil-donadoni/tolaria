// Shield counters (CR 122.1c) and hone counters (CR 122.1j): the two counter
// kinds with a rule of their own, driven through the real destroy chokepoint,
// the damage sinks (an Effect Script, combat) and the layer-7c read, server-side
// and on the board projection.

import { describe, expect, it } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { getCardByName } from "../../cards";
import { registerTokenDefinition } from "../../cards/registry";
import type { CardDefinition, EffectOp } from "../../cards/types";
import { projectPublicState } from "../../gameProjections";
import { getEffectivePower, getEffectiveToughness } from "../layers";
import { applyReplacementOrderSubmit } from "../pendingChoiceSubmit";
import { applyAllCombatDamage, buildAutoDamageAssignments } from "../phases";
import { checkStateBasedActions } from "../sba";
import {
    destroyWithReplacements,
    resolveTopOfStack,
    type CardInstanceState,
    type GameState,
} from "../state";

function script(id: string, effects: EffectOp[]): string {
    registerTokenDefinition({
        id,
        name: id,
        rarity: "common",
        manaCost: { R: 1 },
        types: ["Sorcery"],
        effects,
    });
    return id;
}

const EQUIPMENT: CardDefinition = {
    id: "test-hone-equipment",
    name: "Test Hone Equipment",
    rarity: "common",
    manaCost: { generic: 1 },
    types: ["Artifact"],
    subtypes: ["Equipment"],
};
registerTokenDefinition(EQUIPMENT);

const BEARS_ID = getCardByName("Grizzly Bears").id;

const bears = (
    id: string,
    controllerId: string,
    over: Partial<CardInstanceState> = {}
) =>
    makeInstance(BEARS_ID, {
        id,
        controllerId,
        ownerId: controllerId,
        ...over,
    });

const shielded = (n: number, over: Partial<CardInstanceState> = {}) =>
    bears("host", "p1", { counters: { shield: n }, ...over });

function board(
    p1: CardInstanceState[],
    p2: CardInstanceState[] = []
): GameState {
    return makeState({
        players: [
            makePlayer("p1", { battlefield: p1 }),
            makePlayer("p2", { battlefield: p2 }),
        ],
    });
}

const ids = (cards: CardInstanceState[]) => cards.map((c) => c.id);
const host = (state: GameState) =>
    state.players[0].battlefield.find((c) => c.id === "host");

describe("a shield counter replaces a destruction by an effect (CR 122.1c)", () => {
    it("a destroy Effect Script keeps the permanent and removes one shield counter", () => {
        const state = board([shielded(2)]);
        const id = script("test-shield-destroy", [
            { op: "destroy", target: { target: 0 } },
        ]);
        pushSpell(state, id, "p2", [{ type: "permanent", id: "host" }]);
        resolveTopOfStack(state);
        expect(ids(state.players[0].battlefield)).toEqual(["host"]);
        expect(host(state)?.counters?.shield).toBe(1);
    });

    it("the last counter goes, and the next destruction destroys", () => {
        const state = board([shielded(1)]);
        expect(destroyWithReplacements(state, "host")).toBe(false);
        expect(host(state)?.counters?.shield).toBeUndefined();
        expect(destroyWithReplacements(state, "host")).toBe(true);
        expect(ids(state.players[0].graveyard)).toEqual(["host"]);
    });

    it("a state-based destruction is not replaced: lethal damage destroys it (CR 704.5g)", () => {
        const state = board([shielded(1, { damageMarked: 2 })]);
        checkStateBasedActions(state);
        expect(state.players[0].battlefield).toEqual([]);
        expect(ids(state.players[0].graveyard)).toEqual(["host"]);
    });

    it("beside a regeneration shield, the controller chooses which one applies (CR 616.1)", () => {
        const state = board([shielded(1, { regenerationShields: 1 })]);
        const id = script("test-shield-destroy-choice", [
            { op: "destroy", target: { target: 0 } },
        ]);
        pushSpell(state, id, "p2", [{ type: "permanent", id: "host" }]);
        resolveTopOfStack(state);
        const head = state.pendingChoices?.[0];
        expect(head?.kind).toBe("replacement-order");
        applyReplacementOrderSubmit(state, {
            playerId: head!.playerId,
            optionId: "shield-counter|host",
        });
        expect(host(state)?.counters?.shield).toBeUndefined();
        expect(host(state)?.regenerationShields).toBe(1);
    });
});

describe("a shield counter prevents damage dealt to the permanent (CR 122.1c)", () => {
    it("an Effect Script's damage is prevented and one counter is removed", () => {
        const state = board([shielded(2)]);
        const id = script("test-shield-damage", [
            { op: "dealDamage", amount: 3, to: { target: 0 } },
        ]);
        pushSpell(state, id, "p2", [{ type: "permanent", id: "host" }]);
        resolveTopOfStack(state);
        expect(host(state)).toBeDefined();
        expect(host(state)?.damageMarked ?? 0).toBe(0);
        expect(host(state)?.counters?.shield).toBe(1);
    });

    it("beside a prevention shield, the controller chooses which one applies (CR 616.1)", () => {
        const state = board([shielded(1)]);
        state.targetPreventionShields = [
            {
                targetType: "permanent",
                targetId: "host",
                remaining: 3,
                duration: { phase: "end-of-turn" },
            },
        ];
        const id = script("test-shield-damage-choice", [
            { op: "dealDamage", amount: 2, to: { target: 0 } },
        ]);
        pushSpell(state, id, "p2", [{ type: "permanent", id: "host" }]);
        resolveTopOfStack(state);
        const head = state.pendingChoices?.[0];
        expect(head?.kind).toBe("replacement-order");
        applyReplacementOrderSubmit(state, {
            playerId: head!.playerId,
            optionId: "shield-counter|0",
        });
        expect(host(state)).toBeDefined();
        expect(host(state)?.damageMarked ?? 0).toBe(0);
        expect(host(state)?.counters?.shield).toBeUndefined();
        expect(state.targetPreventionShields?.[0]?.remaining).toBe(3);
    });

    it("deathtouch damage is prevented too, so nothing marks it for CR 704.5h", () => {
        const state = board(
            [shielded(1, { isAttacking: true })],
            [bears("dt", "p2", { staticAbilities: ["deathtouch"] })]
        );
        state.phase = "COMBAT_DAMAGE";
        state.combat = {
            attackerIds: ["host"],
            confirmed: true,
            blockerAssignments: { dt: ["host"] },
            blockersConfirmed: true,
            blockedAttackerIds: ["host"],
        };
        applyAllCombatDamage(
            state,
            buildAutoDamageAssignments(state, "regular"),
            "regular"
        );
        checkStateBasedActions(state);
        expect(host(state)).toBeDefined();
        expect(host(state)?.dealtDeathtouchDamage).toBeFalsy();
        expect(host(state)?.counters?.shield).toBeUndefined();
    });

    it("combat damage from two blockers at once is one instance: all prevented, one counter removed (CR 510.2)", () => {
        const state = board(
            [shielded(2, { isAttacking: true })],
            [bears("b1", "p2"), bears("b2", "p2")]
        );
        state.phase = "COMBAT_DAMAGE";
        state.combat = {
            attackerIds: ["host"],
            confirmed: true,
            blockerAssignments: { b1: ["host"], b2: ["host"] },
            blockersConfirmed: true,
            blockedAttackerIds: ["host"],
        };
        applyAllCombatDamage(
            state,
            buildAutoDamageAssignments(state, "regular"),
            "regular"
        );
        checkStateBasedActions(state);
        expect(host(state)).toBeDefined();
        expect(host(state)?.damageMarked ?? 0).toBe(0);
        expect(host(state)?.counters?.shield).toBe(1);
    });

    it("the instance's second hit is prevented after it took the last counter (CR 510.2)", () => {
        const state = board(
            [shielded(1, { isAttacking: true })],
            [bears("b1", "p2"), bears("b2", "p2")]
        );
        state.phase = "COMBAT_DAMAGE";
        state.combat = {
            attackerIds: ["host"],
            confirmed: true,
            blockerAssignments: { b1: ["host"], b2: ["host"] },
            blockersConfirmed: true,
            blockedAttackerIds: ["host"],
        };
        applyAllCombatDamage(
            state,
            buildAutoDamageAssignments(state, "regular"),
            "regular"
        );
        checkStateBasedActions(state);
        expect(host(state)).toBeDefined();
        expect(host(state)?.damageMarked ?? 0).toBe(0);
        expect(host(state)?.counters?.shield).toBeUndefined();
    });

    it("unpreventable damage is dealt, and a counter is still removed (CR 615.12)", () => {
        const state = board([shielded(2)]);
        const id = script("test-shield-unpreventable", [
            {
                op: "dealDamage",
                amount: 1,
                to: { target: 0 },
                unpreventable: true,
            },
        ]);
        pushSpell(state, id, "p2", [{ type: "permanent", id: "host" }]);
        resolveTopOfStack(state);
        expect(host(state)?.damageMarked).toBe(1);
        expect(host(state)?.counters?.shield).toBe(1);
    });

    it("protects a permanent that lost all its abilities: a counter is no ability", () => {
        const state = board([shielded(1, { staticAbilities: [] })]);
        expect(destroyWithReplacements(state, "host")).toBe(false);
    });
});

describe("a hone counter on an Equipment gives +1/+0 to the equipped creature (CR 122.1j)", () => {
    const equipment = (over: Partial<CardInstanceState> = {}) =>
        makeInstance(EQUIPMENT.id, {
            id: "eq",
            controllerId: "p1",
            ownerId: "p1",
            attachedTo: "host",
            counters: { hone: 2 },
            ...over,
        });

    it("+1/+0 per counter, server-side and on the board projection", () => {
        const state = board([bears("host", "p1"), equipment()]);
        const creature = host(state)!;
        expect(getEffectivePower(state, creature)).toBe(4);
        expect(getEffectiveToughness(state, creature)).toBe(2);
        const projected = projectPublicState(state, 1, "p1");
        const slim = projected.players[0].battlefield.find(
            (c) => c.id === "host"
        )!;
        expect(getEffectivePower(projected as never, slim as never)).toBe(4);
    });

    it("an unattached Equipment, or a hone counter on a non-Equipment, gives nothing", () => {
        const loose = board([
            bears("host", "p1"),
            equipment({ attachedTo: undefined }),
        ]);
        expect(getEffectivePower(loose, host(loose)!)).toBe(2);
        const aura = board([
            bears("host", "p1"),
            equipment({ subtypes: ["Aura"], types: ["Enchantment"] }),
        ]);
        expect(getEffectivePower(aura, host(aura)!)).toBe(2);
    });
});
