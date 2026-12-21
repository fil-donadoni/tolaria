// Battle cry (CR 702.91), printed or granted.
//
// CR 702.91a — "Whenever this creature attacks, each other attacking creature gets
// +1/+0 until end of turn."
// CR 702.91b — "If a creature has multiple instances of battle cry, each triggers
// separately."
//
// The trigger is derived from the live keyword multiset, so a one-shot grant
// ("gains battle cry until end of turn") and a static one both reach it. Every
// board goes through the production path: `emitAttackersDeclaredEvents` → the
// trigger scan → the stack → `resolveTopOfStack`.

import { describe, expect, it } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
    resolveTriggerOrder,
} from "../../cards/__tests__/setup.helper";
import { withTemporaryDefinition } from "../../cards/registry";
import type { CardDefinition, PermanentView } from "../../cards/types";
import { projectPublicState } from "../../gameProjections";
import { compileCard } from "../../oracle/compile";
import { oracleCard } from "../../oracle/__tests__/oracle.fixture";
import { getEffectivePower, getEffectiveToughness } from "../layers";
import { emitAttackersDeclaredEvents } from "../phases";
import { applyPlayLand } from "../playLand";
import {
    beginApplyingStaticEffects,
    resolveTopOfStack,
    type CardInstanceState,
    type GameState,
} from "../state";

const BATTLE_CRY_ID = "battle-cry";
const MOUNTAIN_ID = "eace2c85-976c-425e-9800-5a6ccbd91b56";

const PYROSURFER_ORACLE = oracleCard({
    name: "Reckless Pyrosurfer",
    manaCost: "{1}{R}",
    typeLine: "Creature — Human Scout",
    power: "2",
    toughness: "2",
    oracleText:
        "Haste\nLandfall — Whenever a land you control enters, this creature gains battle cry until end of turn. (Whenever this creature attacks, each other attacking creature gets +1/+0 until end of turn. Each instance of battle cry triggers separately.)",
});

const VANILLA: CardDefinition = {
    id: "test-only-battle-cry-vanilla",
    rarity: "common",
    name: "Test Vanilla",
    manaCost: { X: 1, G: 1 },
    types: ["Creature"],
    subtypes: ["Bear"],
    power: 2,
    toughness: 2,
};

const PRINTED: CardDefinition = {
    ...VANILLA,
    id: "test-only-printed-battle-cry",
    name: "Test Printed Battle Cry",
    subtypes: ["Goblin"],
    staticAbilities: ["battle cry"],
};

const GAIN_SPELL: CardDefinition = {
    id: "test-only-gain-battle-cry",
    rarity: "common",
    name: "Test Gain Battle Cry",
    manaCost: { R: 1 },
    types: ["Instant"],
    targetRequirement: { type: "Creature", count: 1 },
    effects: [
        {
            op: "grantAbility",
            target: { target: 0 },
            ability: "battle cry",
            duration: { phase: "end-of-turn" },
        },
    ],
};

const ANTHEM: CardDefinition = {
    id: "test-only-battle-cry-anthem",
    rarity: "common",
    name: "Test Battle Cry Anthem",
    manaCost: { X: 3 },
    types: ["Artifact"],
    staticEffects: [
        {
            kind: "keyword-grant",
            applies: (target: PermanentView) =>
                target.subtypes.includes("Bear"),
            keyword: "battle cry",
        },
    ],
};

function pyrosurfer(): CardDefinition {
    const outcome = compileCard(PYROSURFER_ORACLE);
    if (outcome.state !== "ready")
        throw new Error(`Reckless Pyrosurfer: ${JSON.stringify(outcome)}`);
    return {
        ...outcome.definition,
        id: "test-only-pyrosurfer",
        rarity: "uncommon",
    } as CardDefinition;
}

function withDefs(run: () => void, defs: CardDefinition[]): void {
    const [head, ...rest] = defs;
    if (!head) return run();
    withTemporaryDefinition(head, () => withDefs(run, rest));
}

function mine(
    def: CardDefinition,
    id: string,
    attacking = true
): CardInstanceState {
    return makeInstance(def.id, {
        id,
        controllerId: "p1",
        ownerId: "p1",
        isSummoningSick: false,
        isAttacking: attacking,
    });
}

function board(cards: CardInstanceState[]): GameState {
    const state = makeState({
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        players: [makePlayer("p1", { battlefield: cards }), makePlayer("p2")],
    });
    for (const card of cards) beginApplyingStaticEffects(state, card);
    return state;
}

/** Declares every attacking permanent on the board as the attack. */
function declareAttack(state: GameState): void {
    const attackerIds = state.players[0].battlefield
        .filter((c) => c.isAttacking)
        .map((c) => c.id);
    state.phase = "DECLARE_ATTACKERS";
    state.combat = {
        attackerIds,
        confirmed: true,
        blockerAssignments: {},
        blockersConfirmed: false,
    } as GameState["combat"];
    emitAttackersDeclaredEvents(state);
}

const battleCriesOnStack = (state: GameState) =>
    state.stack
        .filter((s) => s.triggeredAbilityId === BATTLE_CRY_ID)
        .map((s) => s.triggerSourceId)
        .sort();

function resolveStack(state: GameState): void {
    resolveTriggerOrder(state);
    while (state.stack.length > 0) resolveTopOfStack(state);
}

const power = (state: GameState, id: string) =>
    getEffectivePower(
        state,
        state.players[0].battlefield.find((c) => c.id === id)!
    );

describe("battle cry from a one-shot grant (CR 702.91a)", () => {
    it("Reckless Pyrosurfer compiles ready: its grant is no longer inert", () => {
        expect(compileCard(PYROSURFER_ORACLE).state).toBe("ready");
    });

    it("the landfall grant makes the next attack pump each other attacker", () => {
        const surfer = pyrosurfer();
        withDefs(() => {
            const state = board([mine(surfer, "surf"), mine(VANILLA, "ally")]);
            state.phase = "PRECOMBAT_MAIN";
            state.players[0].hand.push(
                makeInstance(MOUNTAIN_ID, {
                    id: "land",
                    controllerId: "p1",
                    ownerId: "p1",
                    zone: "hand",
                })
            );
            applyPlayLand(state, state.players[0], "land");
            resolveStack(state);
            expect(
                state.players[0].battlefield.find((c) => c.id === "surf")!
                    .staticAbilities
            ).toContain("battle cry");

            declareAttack(state);
            expect(battleCriesOnStack(state)).toEqual(["surf"]);
            resolveStack(state);
            expect(power(state, "ally")).toBe(3);
            // "each OTHER attacking creature" — never itself.
            expect(power(state, "surf")).toBe(2);

            // The pump is board-visible, so it must survive the projection.
            const wire = projectPublicState(state, 1, "p1");
            const slim = wire.players[0].battlefield.find(
                (c) => c.id === "ally"
            )!;
            expect(getEffectivePower(wire, slim)).toBe(3);
            expect(getEffectiveToughness(wire, slim)).toBe(2);
        }, [surfer, VANILLA]);
    });

    it("a creature that never gained it does not trigger", () => {
        withDefs(() => {
            const state = board([mine(VANILLA, "a"), mine(VANILLA, "b")]);
            declareAttack(state);
            expect(battleCriesOnStack(state)).toEqual([]);
        }, [VANILLA]);
    });
});

describe("battle cry instances (CR 702.91b)", () => {
    it("a printed battle cry triggers exactly once", () => {
        withDefs(() => {
            const state = board([
                mine(PRINTED, "crier"),
                mine(VANILLA, "ally"),
            ]);
            declareAttack(state);
            expect(battleCriesOnStack(state)).toEqual(["crier"]);
            resolveStack(state);
            expect(power(state, "ally")).toBe(3);
        }, [PRINTED, VANILLA]);
    });

    it("a printed and a granted instance each trigger", () => {
        withDefs(() => {
            const state = board([
                mine(PRINTED, "crier"),
                mine(VANILLA, "ally"),
            ]);
            pushSpell(state, GAIN_SPELL.id, "p1", [
                { type: "permanent", id: "crier" },
            ]);
            resolveTopOfStack(state);
            declareAttack(state);
            expect(battleCriesOnStack(state)).toEqual(["crier", "crier"]);
            resolveStack(state);
            expect(power(state, "ally")).toBe(4);
        }, [PRINTED, VANILLA, GAIN_SPELL]);
    });
});

describe("battle cry from a static grant (CR 702.91a)", () => {
    it("two granted attackers each pump the other, neither itself", () => {
        withDefs(() => {
            const state = board([
                mine(ANTHEM, "anthem", false),
                mine(VANILLA, "a"),
                mine(VANILLA, "b"),
            ]);
            declareAttack(state);
            expect(battleCriesOnStack(state)).toEqual(["a", "b"]);
            resolveStack(state);
            expect(power(state, "a")).toBe(3);
            expect(power(state, "b")).toBe(3);
        }, [ANTHEM, VANILLA]);
    });
});
