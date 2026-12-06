// CR 616.1 (ADR 0190 Amendment V, issue #11835) — the damage classes that
// used to apply at a fixed downstream rank join the affected player's
// replacement-order choice: the transient damage entries
// (`damageRedirections`), the CR 615 shields keyed to the recipient, and
// protection's damage leg (CR 702.16e). Each is offered when it applies to
// the event as it stands, and applied in the loop when picked; nobody asked,
// the conservative order (every CR 614 replacement first) stands.
import { beforeAll, describe, expect, it } from "vitest";
import { registerTokenDefinition } from "../../cards";
import { damageAsCounters } from "../../cards/abilities/damageAsCounters";
import type { CardDefinition } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { buildAutoDamageAssignments, dealCombatDamageStep } from "../phases";
import { applyReplacementOrderSubmit } from "../pendingChoiceSubmit";
import {
    dealDamageFromPermanentToPlayer,
    resolveTopOfStack,
    type GameState,
} from "../state";

/** Lightning Bolt — 3 damage to any target. */
const BOLT = "d573ef03-4730-45aa-93dd-e45ac1dbaf4a";
/** Grizzly Bears — a green 2/2. */
const BEARS = "ce2d603a-3231-4a8c-bf39-1617586ea870";

const DOUBLER_ID = "test-11835-doubler";
const COUNTERS_ID = "test-11835-damage-as-counters";
const DOUBLER_FIRST = "doubler|doubler-effect";
const COUNTERS_FIRST = "counters|counters-effect";

/** A CR 614 replacement doubling every damage event — an effect whose order
 *  beside a prevention changes how much is prevented. */
const doublerDef: CardDefinition = {
    id: DOUBLER_ID,
    name: "Test Doubler",
    rarity: "common",
    types: ["Enchantment"],
    replacementEffects: [
        {
            id: "doubler-effect",
            oracleText:
                "If a source would deal damage, it deals double instead.",
            eventKind: "damage",
            damageEffectKind: "other",
            appliesTo: (event) => event.kind === "damage" && event.amount > 0,
            replace: (event) =>
                event.kind === "damage"
                    ? {
                          kind: "modified",
                          event: { ...event, amount: event.amount * 2 },
                      }
                    : { kind: "modified", event },
        },
    ],
};

/** Soul-Scar Mage's clause, combat damage included. */
const countersDef: CardDefinition = {
    id: COUNTERS_ID,
    name: "Test Scar",
    rarity: "common",
    types: ["Enchantment"],
    replacementEffects: [
        damageAsCounters({
            id: "counters-effect",
            oracleText:
                "If a source you control would deal damage to a creature an opponent controls, put that many -1/-1 counters on that creature instead.",
            counterType: "-1/-1",
        }),
    ],
};

beforeAll(() => {
    registerTokenDefinition(doublerDef);
    registerTokenDefinition(countersDef);
});

function answer(state: GameState, optionId: string) {
    applyReplacementOrderSubmit(state, {
        playerId: state.pendingChoices![0].playerId,
        optionId,
    });
}

/** p2 (active) controls the doubler and casts Lightning Bolt at p1. */
function boltAtP1(): { state: GameState; boltId: string } {
    const state = makeState({
        players: [
            makePlayer("p1"),
            makePlayer("p2", {
                battlefield: [
                    makeInstance(DOUBLER_ID, {
                        id: "doubler",
                        controllerId: "p2",
                        ownerId: "p2",
                    }),
                ],
            }),
        ],
        activePlayerId: "p2",
        priorityPlayerId: "p2",
    });
    const bolt = pushSpell(state, BOLT, "p2", [{ type: "player", id: "p1" }]);
    return { state, boltId: bolt.id };
}

const lifeOf = (state: GameState, id: string) =>
    state.players.find((p) => p.id === id)!.life;

describe("CR 616.1 — a transient damage entry joins the choice (Eye for an Eye)", () => {
    function eyeForAnEye(remaining: number) {
        const board = boltAtP1();
        board.state.damageRedirections = [
            {
                kind: "reflect-to-source-controller",
                sourceInstanceId: board.boltId,
                playerId: "p1",
                remaining,
                duration: { phase: "end-of-turn" },
            },
        ];
        return board;
    }

    it("offers the reflection beside the doubler, naming the damage it deals", () => {
        const { state } = eyeForAnEye(1);
        resolveTopOfStack(state);
        const head = state.pendingChoices?.[0];
        expect(head?.kind).toBe("replacement-order");
        expect(head?.playerId).toBe("p1");
        expect(head?.options?.map((o) => o.id)).toEqual([
            DOUBLER_FIRST,
            "damageRedirections|0",
        ]);
        expect(head?.options?.[1].label).toMatch(/is also dealt 3 damage$/);
    });

    it("the reflection first: the Bolt's controller is dealt the undoubled 3", () => {
        const { state } = eyeForAnEye(1);
        resolveTopOfStack(state);
        answer(state, "damageRedirections|0");
        expect(lifeOf(state, "p2")).toBe(17);
        expect(lifeOf(state, "p1")).toBe(14);
        expect(state.damageRedirections).toBeUndefined();
        expect(state.pendingChoices).toBeUndefined();
    });

    it("the doubler first: the conservative order — the reflection deals the doubled 6", () => {
        const { state } = eyeForAnEye(1);
        resolveTopOfStack(state);
        answer(state, DOUBLER_FIRST);
        expect(lifeOf(state, "p2")).toBe(14);
        expect(lifeOf(state, "p1")).toBe(14);
    });

    it("CR 614.5 — a reflection picked in the loop with a charge left does not reflect the same event again downstream", () => {
        const { state } = eyeForAnEye(2);
        resolveTopOfStack(state);
        answer(state, "damageRedirections|0");
        expect(lifeOf(state, "p2")).toBe(17);
        expect(lifeOf(state, "p1")).toBe(14);
        expect(state.damageRedirections).toEqual([
            expect.objectContaining({ remaining: 1 }),
        ]);
    });
});

describe("CR 616.1 — a target-keyed CR 615 shield joins the choice", () => {
    function shieldedP1() {
        const board = boltAtP1();
        board.state.targetPreventionShields = [
            {
                targetType: "player",
                targetId: "p1",
                remaining: 3,
                duration: { phase: "end-of-turn" },
            },
        ];
        return board;
    }

    it("offers the 3-point shield beside the doubler", () => {
        const { state } = shieldedP1();
        resolveTopOfStack(state);
        expect(state.pendingChoices?.[0].options?.map((o) => o.id)).toEqual([
            DOUBLER_FIRST,
            "targetPreventionShields|0",
        ]);
        expect(state.pendingChoices?.[0].options?.[1].label).toBe(
            "Prevention shield: prevent the next 3 damage to you"
        );
    });

    it("the shield first: it absorbs the 3 whole and nothing is left to double", () => {
        const { state } = shieldedP1();
        resolveTopOfStack(state);
        answer(state, "targetPreventionShields|0");
        expect(lifeOf(state, "p1")).toBe(20);
        expect(state.targetPreventionShields).toBeUndefined();
        expect(state.pendingChoices).toBeUndefined();
    });

    it("the doubler first: the shield absorbs 3 of the doubled 6", () => {
        const { state } = shieldedP1();
        resolveTopOfStack(state);
        answer(state, DOUBLER_FIRST);
        expect(lifeOf(state, "p1")).toBe(17);
        expect(state.targetPreventionShields).toBeUndefined();
    });

    it("nobody asked (a mana ability's damage, outside a unit of work): the conservative order", () => {
        const { state } = shieldedP1();
        state.stack = [];
        const source = state.players[1].battlefield[0];
        dealDamageFromPermanentToPlayer(state, source, "p2", "p1", 3);
        expect(state.pendingChoices).toBeUndefined();
        expect(lifeOf(state, "p1")).toBe(17);
    });

    it("CR 614.5 — a half-down shield picked in the loop with a use left is not applied again at the sink", () => {
        const { state } = boltAtP1();
        state.playerDamagePrevention = [
            {
                playerId: "p1",
                match: {},
                mode: "half-down",
                remaining: 2,
                duration: { phase: "end-of-turn" },
            },
        ];
        resolveTopOfStack(state);
        answer(state, "playerDamagePrevention|0");
        // 3 → 2 (half, rounded down, prevented) → doubled to 4.
        expect(lifeOf(state, "p1")).toBe(16);
        expect(state.playerDamagePrevention).toEqual([
            expect.objectContaining({ remaining: 1 }),
        ]);
    });
});

describe("CR 616.1 / 702.16e — protection joins the choice (Soul-Scar Mage's counters)", () => {
    /** p2's Grizzly Bears attacks and is blocked by p1's protection-from-green
     *  2/2; p2 controls the damage-to-counters replacement. */
    function blockedByProtection(): GameState {
        return makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [
                        makeInstance(BEARS, {
                            id: "knight",
                            controllerId: "p1",
                            ownerId: "p1",
                            staticAbilities: ["protection from green"],
                        }),
                    ],
                }),
                makePlayer("p2", {
                    battlefield: [
                        makeInstance(BEARS, {
                            id: "attacker",
                            controllerId: "p2",
                            ownerId: "p2",
                            isAttacking: true,
                        }),
                        makeInstance(COUNTERS_ID, {
                            id: "counters",
                            controllerId: "p2",
                            ownerId: "p2",
                        }),
                    ],
                }),
            ],
            activePlayerId: "p2",
            priorityPlayerId: "p2",
            phase: "COMBAT_DAMAGE",
            combat: {
                attackerIds: ["attacker"],
                confirmed: true,
                blockerAssignments: { knight: ["attacker"] },
                blockedAttackerIds: ["attacker"],
                blockersConfirmed: true,
            },
        });
    }

    const knight = (state: GameState) =>
        state.players[0].battlefield.find((c) => c.id === "knight") ??
        state.players[0].graveyard.find((c) => c.id === "knight");

    function step(state: GameState) {
        dealCombatDamageStep(
            state,
            buildAutoDamageAssignments(state, "regular"),
            "regular"
        );
    }

    it("asks the blocker's controller before any combat damage is dealt", () => {
        const state = blockedByProtection();
        step(state);
        const head = state.pendingChoices?.[0];
        expect(head?.playerId).toBe("p1");
        expect(head?.options?.map((o) => o.id)).toEqual([
            COUNTERS_FIRST,
            "protection|0",
        ]);
        expect(head?.options?.[1].label).toBe(
            "Protection: prevent this damage"
        );
    });

    it("protection first: no counters land", () => {
        const state = blockedByProtection();
        step(state);
        answer(state, "protection|0");
        expect(state.players[0].battlefield.map((c) => c.id)).toEqual([
            "knight",
        ]);
        expect(knight(state)?.counters?.["-1/-1"] ?? 0).toBe(0);
        expect(knight(state)?.damageMarked ?? 0).toBe(0);
        expect(state.pendingChoices).toBeUndefined();
    });

    it("the replacement first: the conservative order — two -1/-1 counters kill the 2/2", () => {
        const state = blockedByProtection();
        step(state);
        answer(state, COUNTERS_FIRST);
        expect(state.players[0].battlefield.map((c) => c.id)).toEqual([]);
        expect(state.players[0].graveyard.map((c) => c.id)).toEqual(["knight"]);
    });
});
