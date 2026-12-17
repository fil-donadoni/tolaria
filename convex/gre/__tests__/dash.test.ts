// Dash capability tests (CR 702.109, issue #1314). Built once here, reused by
// every future dash card — mirrors `evoke.test.ts`'s structure and scope,
// including its "no shipped card yet" precedent: the sole catalogue candidate
// (Death-Greeter's Champion, issue #917) is ALSO blocked on Backup (CR
// 702.165, a separate ticket) and stays a commented-out stub, so a SYNTHETIC
// probe card exercises the capability end-to-end instead — the exact pattern
// `evoke.test.ts`'s `spentManaProbe` already established for "no shipped card
// consumes this yet". Covers the whole GRE → game.ts → UI path the capability
// crosses:
//   - `def.dash` resolves through the SAME `getAlternativeCost` /
//     `affordableAlternativeCosts` authority as `evoke` / the generic
//     `alternativeCosts[]` array (convex/gre/alternativeCost.ts)
//   - CR 702.109a's mana-for-mana swap: `convex/gre/rules.ts`'s "cast"
//     legality gate offers "cast" via the DASH mana leg even when the printed
//     cost is unaffordable (the whole point of the keyword)
//   - the real cast-commit seam tags the resulting stack item `dashed: true`
//     AND actually pays the dash mana (not a zeroed cost — the bug class the
//     generic `AlternativeCost.mana` leg exists to close) —
//     `tryAutoCommitPendingCast`, convex/game.ts (this project has no
//     convex-test harness for game.ts mutations, ADR 0000, so the REAL
//     exported commit function is driven directly over a manually-parked
//     `pendingCast`, mirroring evoke.test.ts / Force-of-Will's
//     pitch-cost.test.ts pattern)
//   - the `dashed` marker riding onto the resulting permanent for free (a
//     stack item IS its CardInstanceState, the `escaped`/`evoked` precedent)
//     via `resolveTopOfStack`
//   - CR 702.109a's own second half — the haste static and the return
//     grants haste and schedules a next-end-step return on a DASHED
//     permanent, and leaves a HARD-CAST permanent alone — through the real
//     ETB trigger path (`collectTriggers` + `resolveTopOfStack`) and the real
//     delayed-trigger fire path (`fireDelayedTriggers`)
//   - serialization round-trip of `dashed`
//   - the frontend wiring SURFACE: `projectPublicState` carries the field
import { describe, it, expect } from "vitest";
import {
    removePermanentTo,
    resolveTopOfStack,
    type GameState,
    type StackItem,
} from "../state";
import {
    getAlternativeCost,
    affordableAlternativeCosts,
} from "../alternativeCost";
import { getLegalActions } from "../rules";
import { fireDelayedTriggers } from "../phases";
import { tryAutoCommitPendingCast, finalizeTargetSelection } from "../../game";
import { isSpellStackItem } from "../constants";
import { collectTriggers } from "../triggers";
import { compactState, expandState } from "../serialize";
import { projectPublicState } from "../../gameProjections";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { registerTokenDefinition } from "../../cards";
import type { ExpandedCardDefinition } from "../../cards/types";
import {
    compiledStaticOf,
    expandCompiledStatics,
} from "../../cards/compiledStatics";
import { dashStaticEffects } from "../../cards/abilities/dash";
import { deathGreetersChampion } from "../../cards/sets/moc/red.cards";
import { ragavanNimblePilferer } from "../../cards/sets/mh2/red.cards";

// A dash creature: printed cost is a steep {X:5}{R} (6 mana value), its dash
// cost is a cheap {R} (1 mana value) — the contrast the "cast legal via dash
// even when the printed cost is unaffordable" test relies on.
const DASH_PROBE_ID = "test:dash-probe";
const dashProbe: ExpandedCardDefinition = {
    id: DASH_PROBE_ID,
    rarity: "common",
    name: "Dash Probe",
    manaCost: { X: 5, R: 1 },
    dash: { id: "dash", description: "Dash {R}", mana: { R: 1 } },
    types: ["Creature"],
    subtypes: ["Warrior"],
    power: 2,
    toughness: 2,
    staticEffects: dashStaticEffects(),
};
registerTokenDefinition(dashProbe);

/** "Creatures entering don't cause abilities to trigger." (Torpor Orb) */
const ORB_ID = "test:dash-torpor-orb";
registerTokenDefinition({
    id: ORB_ID,
    name: "Dash Test Orb",
    rarity: "rare",
    manaCost: { X: 2 },
    types: ["Artifact"],
    staticEffects: [
        {
            kind: "trigger-suppression",
            id: "test-dash-orb-suppression",
            events: ["PERMANENT_ENTERED"],
            filter: { types: "Creature" },
            oracleText: "Creatures entering don't cause abilities to trigger.",
        },
    ],
} satisfies ExpandedCardDefinition);

/** "All permanents lose all abilities." (CR 613.1f) */
const HUMILITY_PROBE_ID = "test:dash-humility";
registerTokenDefinition({
    id: HUMILITY_PROBE_ID,
    name: "Dash Test Humility",
    rarity: "rare",
    manaCost: { X: 2, W: 2 },
    types: ["Enchantment"],
    staticEffects: [{ kind: "ability-loss", applies: () => true }],
} satisfies ExpandedCardDefinition);

function handCard(cardId: string, id: string, controllerId = "p1") {
    return makeInstance(cardId, {
        id,
        controllerId,
        ownerId: controllerId,
        zone: "hand",
    });
}

describe("Dash — cost lookup (CR 702.109a, convex/gre/alternativeCost.ts)", () => {
    it("getAlternativeCost resolves def.dash by its own id (reference equality)", () => {
        expect(getAlternativeCost(dashProbe, "dash")).toBe(dashProbe.dash);
    });

    it("affordableAlternativeCosts offers the dash variant unconditionally (no permanent/life/hand leg)", () => {
        const probeInst = handCard(DASH_PROBE_ID, "probe");
        const state = makeState({
            players: [
                makePlayer("p1", { hand: [probeInst] }),
                makePlayer("p2"),
            ],
        });
        const alts = affordableAlternativeCosts(
            state,
            state.players[0],
            probeInst
        );
        expect(alts.some((a) => a.id === "dash")).toBe(true);
    });
});

describe("Dash — cast legality (CR 118.9 / 702.109a, convex/gre/rules.ts)", () => {
    it("'cast' is legal via the dash mana leg when the printed cost is unaffordable", () => {
        const probeInst = handCard(DASH_PROBE_ID, "probe");
        // Give p1 exactly {R} floating — nowhere NEAR the printed {X:5}{R}
        // (6 mana value), but exactly the dash cost. `getLegalActions`'s
        // mana-solver reads `player.manaPool` directly for pool-based
        // affordability, no battlefield mana source needed for this check.
        const state = makeState({
            players: [
                makePlayer("p1", { hand: [probeInst] }),
                makePlayer("p2"),
            ],
            activePlayerId: "p1",
            priorityPlayerId: "p1",
        });
        state.players[0].manaPool.R = 1;
        const actions = getLegalActions(state, state.players[0], probeInst);
        expect(actions).toContain("cast");
    });

    it("'cast' is illegal when NEITHER the printed cost NOR the dash cost is affordable", () => {
        const probeInst = handCard(DASH_PROBE_ID, "probe");
        const state = makeState({
            players: [
                makePlayer("p1", { hand: [probeInst] }),
                makePlayer("p2"),
            ],
            activePlayerId: "p1",
            priorityPlayerId: "p1",
        });
        // Zero mana anywhere — neither the 6-mana printed cost nor the
        // 1-mana dash cost is payable.
        const actions = getLegalActions(state, state.players[0], probeInst);
        expect(actions).not.toContain("cast");
    });
});

describe("Dash — cast commit pays the dash mana AND tags the stack item (CR 601.2h / 118.9 / 702.109a)", () => {
    function dashProbeParkedCast(): GameState {
        const probeInst = handCard(DASH_PROBE_ID, "probe");
        const state = makeState({
            players: [
                makePlayer("p1", { hand: [probeInst] }),
                makePlayer("p2"),
            ],
            activePlayerId: "p1",
            priorityPlayerId: "p1",
        });
        // Floating {R} in the pool covers the dash cost — mirrors the
        // announceCast/finalizeTargetSelection "park with the alt cost's
        // mana" shape once `tapForPayment` (or an already-covered pool) makes
        // it payable.
        state.players[0].manaPool.R = 1;
        state.pendingCast = {
            playerId: "p1",
            cardInstanceId: "probe",
            manaCost: { R: 1 },
            tappedLandIds: [],
            dashed: true,
        };
        return state;
    }

    it("commits: pays the {R} dash mana from the pool, stacks Dash Probe tagged dashed", () => {
        const state = dashProbeParkedCast();
        const committed = tryAutoCommitPendingCast(state, "p1");
        expect(committed).not.toBeNull();
        const p1 = state.players[0];
        // The dash mana was ACTUALLY paid — not silently zeroed (the bug
        // class `AlternativeCost.mana` closes).
        expect(p1.manaPool.R).toBe(0);
        expect(p1.hand.map((c) => c.id)).not.toContain("probe");
        const stackItem = state.stack.find((s) => s.id === "probe");
        expect(stackItem).toBeDefined();
        expect((stackItem as StackItem).dashed).toBe(true);
    });

    it("does NOT commit while the dash mana is still uncovered", () => {
        const state = dashProbeParkedCast();
        state.players[0].manaPool.R = 0; // mana not yet paid
        const committed = tryAutoCommitPendingCast(state, "p1");
        expect(committed).toBeNull();
        expect(state.pendingCast).toBeDefined();
    });
});

// CR 702.109a is three STATIC abilities, none a trigger. The haste is a
// conditional static present from the instant of entry; the return is a delayed
// triggered ability created as the permanent is put onto the battlefield
// (CR 608.3g) and put on the stack only at the beginning of the next end step.
function dashedOnBattlefield(opts?: { dashed?: boolean; id?: string }): {
    state: GameState;
    id: string;
} {
    const id = opts?.id ?? "probe";
    const state = makeState({
        players: [makePlayer("p1"), makePlayer("p2")],
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        phase: "PRECOMBAT_MAIN",
    });
    state.stack.push({
        ...handCard(DASH_PROBE_ID, id),
        zone: "stack",
        castById: "p1",
        ...(opts?.dashed === false ? {} : { dashed: true }),
    } as StackItem);
    resolveTopOfStack(state);
    return { state, id };
}

function onBoard(state: GameState, id: string) {
    return state.players[0].battlefield.find((c) => c.id === id);
}

describe("Dash — haste + return as static abilities (CR 702.109a, CR 608.3g)", () => {
    it("a DASHED creature has haste the instant it enters, with nothing on the stack", () => {
        const { state, id } = dashedOnBattlefield();
        expect(onBoard(state, id)?.staticAbilities).toContain("haste");
        expect(state.stack).toHaveLength(0);
        expect(
            collectTriggers(state, [
                {
                    type: "PERMANENT_ENTERED",
                    instanceId: id,
                    controllerId: "p1",
                    cardId: DASH_PROBE_ID,
                    types: ["Creature"],
                },
            ])
        ).toHaveLength(0);
    });

    it("schedules the return at entry (no stack), fires at the next end step, returns the card to its owner's hand", () => {
        const { state, id } = dashedOnBattlefield();
        expect(state.delayedTriggers).toHaveLength(1);
        expect(state.delayedTriggers![0].timing).toBe("next-end-step");
        // CR 603.7d — controlled by the player who controlled the spell as it resolved.
        expect(state.delayedTriggers![0].controller).toBe("p1");
        expect(state.stack).toHaveLength(0);

        fireDelayedTriggers(state, "next-end-step");
        expect(state.stack).toHaveLength(1);
        resolveTopOfStack(state);

        expect(onBoard(state, id)).toBeUndefined();
        expect(state.players[0].hand.some((c) => c.id === id)).toBe(true);
    });

    it("the return on the stack is an ability, not a spell: Stifle can target it, Counterspell cannot (CR 113.1)", () => {
        const { state } = dashedOnBattlefield();
        fireDelayedTriggers(state, "next-end-step");
        const item = state.stack[0];
        expect(isSpellStackItem(item)).toBe(false);
        expect(item.delayedTriggerId).toBe("dash-return");
    });

    it("a creature cast for its mana cost gets neither haste nor the return", () => {
        const { state, id } = dashedOnBattlefield({ dashed: false });
        expect(onBoard(state, id)?.staticAbilities ?? []).not.toContain(
            "haste"
        );
        expect(state.delayedTriggers?.length ?? 0).toBe(0);
    });

    it("Torpor Orb: haste and the return both stand (no entering trigger exists to suppress)", () => {
        const state = makeState({
            players: [makePlayer("p1"), makePlayer("p2")],
            activePlayerId: "p1",
            priorityPlayerId: "p1",
            phase: "PRECOMBAT_MAIN",
        });
        state.players[1].battlefield.push(
            makeInstance(ORB_ID, {
                id: "orb",
                controllerId: "p2",
                ownerId: "p2",
            })
        );
        state.stack.push({
            ...handCard(DASH_PROBE_ID, "probe"),
            zone: "stack",
            castById: "p1",
            dashed: true,
        } as StackItem);
        resolveTopOfStack(state);
        expect(onBoard(state, "probe")?.staticAbilities).toContain("haste");
        fireDelayedTriggers(state, "next-end-step");
        resolveTopOfStack(state);
        expect(onBoard(state, "probe")).toBeUndefined();
        expect(state.players[0].hand.some((c) => c.id === "probe")).toBe(true);
    });

    it("Stifle: a countered return leaves the creature on the battlefield, still hasty on later turns", () => {
        const { state, id } = dashedOnBattlefield();
        fireDelayedTriggers(state, "next-end-step");
        expect(state.stack).toHaveLength(1);
        state.stack.pop(); // the return is countered
        state.turn += 1;
        expect(onBoard(state, id)).toBeDefined();
        expect(onBoard(state, id)?.staticAbilities).toContain("haste");
        expect(onBoard(state, id)?.dashed).toBe(true);
    });

    it("a dashed creature that left and re-entered is a new object: not returned, no haste (CR 400.7)", () => {
        const { state, id } = dashedOnBattlefield();
        // Leaves (dies) and comes back as a new, hard-cast object under the same id.
        removePermanentTo(state, id, "graveyard");
        state.players[0].graveyard = [];
        state.stack.push({
            ...handCard(DASH_PROBE_ID, id),
            zone: "stack",
            castById: "p1",
        } as StackItem);
        resolveTopOfStack(state);
        expect(onBoard(state, id)).toBeDefined();
        expect(onBoard(state, id)?.staticAbilities ?? []).not.toContain(
            "haste"
        );

        fireDelayedTriggers(state, "next-end-step");
        resolveTopOfStack(state);
        expect(onBoard(state, id)).toBeDefined();
        expect(state.players[0].hand.some((c) => c.id === id)).toBe(false);
    });

    it("losing all abilities removes the haste but not the already created return (CR 613.1f)", () => {
        const { state, id } = dashedOnBattlefield();
        const lossSource = makeInstance(HUMILITY_PROBE_ID, {
            id: "humility",
            controllerId: "p2",
            ownerId: "p2",
        });
        state.stack.push({
            ...lossSource,
            zone: "stack",
            castById: "p2",
        } as StackItem);
        resolveTopOfStack(state);
        expect(onBoard(state, id)?.staticAbilities ?? []).not.toContain(
            "haste"
        );

        fireDelayedTriggers(state, "next-end-step");
        expect(state.stack).toHaveLength(1);
        resolveTopOfStack(state);
        expect(onBoard(state, id)).toBeUndefined();
        expect(state.players[0].hand.some((c) => c.id === id)).toBe(true);
    });

    it("state survives a save/load between entry and the end step", () => {
        const { state, id } = dashedOnBattlefield();
        const restored = expandState(compactState(state));
        fireDelayedTriggers(restored, "next-end-step");
        resolveTopOfStack(restored);
        expect(onBoard(restored, id)).toBeUndefined();
        expect(restored.players[0].hand.some((c) => c.id === id)).toBe(true);
    });

    it("the haste is in the client projection (wire format)", () => {
        const { state, id } = dashedOnBattlefield();
        const projected = projectPublicState(state, 1, "p1");
        const slim = projected.players[0].battlefield.find((c) => c.id === id);
        expect(slim?.staticAbilities).toContain("haste");
    });
});

describe("Dash — shipped cards use the static model (issue #13131)", () => {
    it.each([ragavanNimblePilferer, deathGreetersChampion])(
        "%o carries the haste static and no enters trigger for Dash",
        (factory) => {
            const def = expandCompiledStatics(factory());
            expect(
                (def.staticEffects ?? []).some((e) => {
                    const d = compiledStaticOf(e);
                    return (
                        d?.kind === "keyword-grant" &&
                        d.keyword === "haste" &&
                        d.condition?.kind === "dash-cost-paid"
                    );
                })
            ).toBe(true);
            expect(
                (def.triggerDescriptors ?? []).some(
                    (t) => t.id === "dash-haste-and-return"
                )
            ).toBe(false);
        }
    );
});

// Issue #2412 fixup round 3 — the leak shape under the static model: a dashed
// Ragavan returned at the end step reaches hand with no memory of being dashed,
// so a HARD recast gains no haste and schedules no second return.
describe("Dash — battlefield-side leak: end-step return then HARD recast does not leak (CR 400.7)", () => {
    it("a HARD recast of Ragavan after a dashed return does not gain haste or schedule a return", () => {
        const RAGAVAN_ID = ragavanNimblePilferer().id;
        const state = makeState({
            players: [makePlayer("p1"), makePlayer("p2")],
            activePlayerId: "p1",
            priorityPlayerId: "p1",
            phase: "PRECOMBAT_MAIN",
        });
        state.stack.push({
            ...handCard(RAGAVAN_ID, "rag"),
            zone: "stack",
            castById: "p1",
            dashed: true,
        } as StackItem);
        resolveTopOfStack(state);
        expect(onBoard(state, "rag")?.staticAbilities).toContain("haste");
        expect(state.delayedTriggers?.length).toBe(1);

        fireDelayedTriggers(state, "next-end-step");
        resolveTopOfStack(state);
        const inHand = state.players[0].hand.find((c) => c.id === "rag");
        expect(inHand).toBeDefined();
        expect((inHand as { dashed?: boolean }).dashed).toBe(undefined);

        state.players[0].manaPool.R = 1;
        finalizeTargetSelection(
            state,
            {
                playerId: "p1",
                cardInstanceId: "rag",
                targetType: "any",
                count: 0,
                selected: [],
            },
            "p1"
        );
        expect(state.stack.find((s) => s.id === "rag")?.dashed).toBe(undefined);
        resolveTopOfStack(state);
        const hardCast = onBoard(state, "rag");
        expect(hardCast).toBeDefined();
        expect(hardCast?.staticAbilities ?? []).not.toContain("haste");
        expect(state.delayedTriggers?.length ?? 0).toBe(0);
    });
});

describe("Dash — serialization (CR 702.109a)", () => {
    it("round-trips the dashed flag on a battlefield permanent", () => {
        const probePermanent = makeInstance(DASH_PROBE_ID, {
            id: "probe",
            controllerId: "p1",
            ownerId: "p1",
            dashed: true,
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [probePermanent] }),
                makePlayer("p2"),
            ],
        });
        const restored = expandState(compactState(state));
        const back = restored.players[0].battlefield.find(
            (c) => c.id === "probe"
        );
        expect(back?.dashed).toBe(true);
    });
});

describe("Dash — frontend wiring SURFACE (projectPublicState)", () => {
    it("dashed survives the wire projection", () => {
        const probePermanent = makeInstance(DASH_PROBE_ID, {
            id: "probe",
            controllerId: "p1",
            ownerId: "p1",
            dashed: true,
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [probePermanent] }),
                makePlayer("p2"),
            ],
        });
        const projected = projectPublicState(state, 1, "p1");
        const slim = projected.players[0].battlefield.find(
            (c) => c.id === "probe"
        );
        expect(slim?.dashed).toBe(true);
    });
});
