// tla (Avatar: The Last Airbender) — per-card behavior tests for white cards
// in `convex/cards/sets/tla/white.cards.ts` (set split by colour, ADR 0043).

import { describe, it, expect } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
    resolveActivated,
    submitChoice,
} from "../../../__tests__/setup.helper";
import {
    removePermanentTo,
    processPendingActionTriggers,
    resolveTopOfStack,
} from "../../../../gre/state";
import { raiseTriggerTargetSelection } from "../../../../gre/rules";
import { finalizeTargetSelection } from "../../../../game";
import { finalizeCleanup } from "../../../../gre/phases";
import { checkStateBasedActions } from "../../../../gre/sba";
import { projectPublicState } from "../../../../gameProjections";
import type { GameState, StackItem } from "../../../../gre/state";
import { getDefinition, preloadDefinitions } from "../../../index";
import {
    applyCostModifiers,
    getCostModifiers,
    normalizeManaCost,
} from "../../../../gre/state";
import {
    enterTheAvatarState as enterTheAvatarStateCard,
    momoFriendlyFlier,
} from "../white.cards";

const aangsIceberg = getDefinition("720fbd87-b1c1-4b3b-97a1-46b943b115e3");
const balduvianBears = getDefinition("ef5297cb-e763-4871-9cd3-0e2dbcc52095");
const snowCoveredForest = getDefinition("4c0ad95c-d62c-4138-ada0-fa39a63a449e");

function etbEvent(instanceId: string): StackItem["triggerEvent"] {
    return {
        type: "PERMANENT_ENTERED",
        instanceId,
        controllerId: "p1",
        types: ["Enchantment"],
    } as StackItem["triggerEvent"];
}

/** Puts Aang's Iceberg's ETB trigger on the stack WITHOUT resolving it. The
 *  trigger now carries a `targetRequirement`, so the CR 603.3d target choice
 *  is driven through `chooseIcebergTarget` before `resolveTopOfStack`. */
function pushEtbTrigger(
    state: GameState,
    iceberg: ReturnType<typeof makeInstance>
): StackItem {
    const trig: StackItem = {
        ...iceberg,
        zone: "stack",
        castById: "p1",
        triggeredAbilityId: "aangs-iceberg-exile",
        triggerSourceId: iceberg.id,
        triggerEvent: etbEvent(iceberg.id),
        targets: undefined,
    };
    state.stack.push(trig);
    return trig;
}

/** Drives the CR 603.3d target choice through the real machinery:
 *  `raiseTriggerTargetSelection` raises the `kind:"trigger"` PendingTarget
 *  (count 0..1), then `finalizeTargetSelection` writes the chosen target
 *  (or the empty "decline" set) onto the on-stack trigger. */
function chooseIcebergTarget(state: GameState, targetId: string | null) {
    const raised = raiseTriggerTargetSelection(state);
    expect(raised).toBe(true);
    state.pendingTarget!.selected = targetId
        ? [{ type: "permanent", id: targetId }]
        : [];
    finalizeTargetSelection(
        state,
        state.pendingTarget!,
        state.pendingTarget!.playerId
    );
}

describe("Aang's Iceberg (CR 603.6a exile-until-leaves + CR 701.22-style scry)", () => {
    it("ETB exiles up to one chosen nonland permanent (CR 603.6a, target locked at stack placement per CR 603.3d)", () => {
        const iceberg = makeInstance(aangsIceberg.id, {
            id: "iceberg",
            controllerId: "p1",
            ownerId: "p1",
        });
        const target = makeInstance(balduvianBears.id, {
            id: "target",
            controllerId: "p2",
            ownerId: "p2",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [iceberg] }),
                makePlayer("p2", { battlefield: [target] }),
            ],
        });
        pushEtbTrigger(state, iceberg);
        chooseIcebergTarget(state, "target");
        resolveTopOfStack(state);
        expect(
            state.players[1].battlefield.find((c) => c.id === "target")
        ).toBeUndefined();
        expect(state.players[1].exile.map((c) => c.id)).toContain("target");
        const bundle = state.exileHeld?.find((b) => b.sourceId === "iceberg");
        expect(bundle?.hostId).toBe("target");
    });

    it("declines the 'up to one' target — no exile, no bundle (CR 603.3d)", () => {
        const iceberg = makeInstance(aangsIceberg.id, {
            id: "iceberg",
            controllerId: "p1",
            ownerId: "p1",
        });
        const target = makeInstance(balduvianBears.id, {
            id: "target",
            controllerId: "p2",
            ownerId: "p2",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [iceberg] }),
                makePlayer("p2", { battlefield: [target] }),
            ],
        });
        pushEtbTrigger(state, iceberg);
        chooseIcebergTarget(state, null);
        resolveTopOfStack(state);
        expect(
            state.players[1].battlefield.find((c) => c.id === "target")
        ).toBeDefined();
        expect(state.exileHeld ?? []).toHaveLength(0);
    });

    it("excludes lands and Aang's Iceberg itself — no legal target, resolves as a no-op (CR 603.3c)", () => {
        const iceberg = makeInstance(aangsIceberg.id, {
            id: "iceberg",
            controllerId: "p1",
            ownerId: "p1",
        });
        const land = makeInstance(snowCoveredForest.id, {
            id: "land",
            controllerId: "p2",
            ownerId: "p2",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [iceberg] }),
                makePlayer("p2", { battlefield: [land] }),
            ],
        });
        const trig = pushEtbTrigger(state, iceberg);
        // Only Aang's Iceberg itself (excluded by `excludeSource`) and a land
        // (excluded by `excludeTypes`) exist — no legal nonland permanent. CR
        // 603.3d "up to one" with none legal: the engine locks an empty target
        // set, no PendingTarget is raised, and the trigger resolves as a no-op.
        expect(raiseTriggerTargetSelection(state)).toBe(false);
        expect(trig.targets).toEqual([]);
        expect(resolveTopOfStack(state)).not.toBeNull();
        expect(state.pendingTarget).toBeUndefined();
        expect(state.exileHeld ?? []).toHaveLength(0);
    });

    it("returns the exiled permanent when Aang's Iceberg leaves (CR 603.7a)", () => {
        const iceberg = makeInstance(aangsIceberg.id, {
            id: "iceberg",
            controllerId: "p1",
            ownerId: "p1",
        });
        const target = makeInstance(balduvianBears.id, {
            id: "target",
            controllerId: "p2",
            ownerId: "p2",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [iceberg] }),
                makePlayer("p2", { battlefield: [target] }),
            ],
        });
        pushEtbTrigger(state, iceberg);
        chooseIcebergTarget(state, "target");
        resolveTopOfStack(state);

        removePermanentTo(state, "iceberg", "graveyard");
        processPendingActionTriggers(state);
        const trig = state.stack.find(
            (s) => s.triggeredAbilityId === "aangs-iceberg-return"
        );
        expect(trig).toBeDefined();
        resolveTopOfStack(state);

        expect(
            state.players[1].battlefield.find((c) => c.id === "target")
        ).toBeDefined();
        expect(state.exileHeld ?? []).toHaveLength(0);
        checkStateBasedActions(state);
    });

    it("Waterbend {3}: sacrifices itself, then scries 2", () => {
        const iceberg = makeInstance(aangsIceberg.id, {
            id: "iceberg",
            controllerId: "p1",
            ownerId: "p1",
        });
        const top = makeInstance(balduvianBears.id, {
            id: "top",
            controllerId: "p1",
            ownerId: "p1",
            zone: "library",
        });
        const under = makeInstance(balduvianBears.id, {
            id: "under",
            controllerId: "p1",
            ownerId: "p1",
            zone: "library",
        });
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [iceberg],
                    library: [top, under],
                }),
                makePlayer("p2"),
            ],
        });
        resolveActivated(state, iceberg, "aangs-iceberg-waterbend");
        // Sacrificed already; suspended on the scry-2 partition choice.
        expect(
            state.players[0].battlefield.find((c) => c.id === "iceberg")
        ).toBeUndefined();
        expect(state.players[0].graveyard.map((c) => c.id)).toContain(
            "iceberg"
        );
        submitChoice(state, ["top"]);
        // "top" went to the bottom; "under" stays on top.
        const libIds = state.players[0].library.map((c) => c.id);
        expect(libIds[0]).toBe("under");
        expect(libIds[libIds.length - 1]).toBe("top");
    });

    it("wire format: the exiled permanent is pinned to Aang's Iceberg for both viewers", () => {
        const iceberg = makeInstance(aangsIceberg.id, {
            id: "iceberg",
            controllerId: "p1",
            ownerId: "p1",
        });
        const target = makeInstance(balduvianBears.id, {
            id: "target",
            controllerId: "p2",
            ownerId: "p2",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [iceberg] }),
                makePlayer("p2", { battlefield: [target] }),
            ],
        });
        pushEtbTrigger(state, iceberg);
        chooseIcebergTarget(state, "target");
        resolveTopOfStack(state);
        for (const viewer of ["p1", "p2"] as const) {
            const projected = projectPublicState(state, 1, viewer);
            const exiledCard = projected.players[1].exile.find(
                (c) => c.id === "target"
            )!;
            expect(exiledCard.exiledByPermanentId).toBe("iceberg");
        }
    });
});

preloadDefinitions([enterTheAvatarStateCard(), momoFriendlyFlier()]);
const enterTheAvatarState = getDefinition(
    "a8f3d2cb-d073-4df8-8769-49612628a377"
);

describe("Enter the Avatar State (timed subtype add + keyword grants)", () => {
    function board() {
        const bears = makeInstance(balduvianBears.id, { id: "bears" });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [bears] }),
                makePlayer("p2"),
            ],
        });
        pushSpell(state, enterTheAvatarState.id, "p1", [
            { type: "permanent", id: "bears" },
        ]);
        resolveTopOfStack(state);
        return { state, bears };
    }

    it("adds Avatar to the printed types and grants the four keywords", () => {
        const { state, bears } = board();
        expect(bears.subtypes).toContain("Avatar");
        expect(bears.subtypes).toContain("Bear");
        for (const k of ["flying", "first strike", "lifelink", "hexproof"]) {
            expect(bears.staticAbilities).toContain(k);
        }
        // wire format: the slim view still shows the grant
        const slim = projectPublicState(
            state,
            1,
            "p1"
        ).players[0].battlefield.find((c) => c.id === "bears")!;
        expect(slim.subtypes).toContain("Avatar");
    });

    it("all of it wears off at cleanup", () => {
        const { state, bears } = board();
        state.phase = "CLEANUP";
        finalizeCleanup(state);
        expect(bears.subtypes).not.toContain("Avatar");
        expect(bears.subtypes).toContain("Bear");
        expect(bears.staticAbilities ?? []).not.toContain("flying");
    });
});

// Momo, Friendly Flier — "The first non-Lemur creature spell with flying you
// cast during each of your turns costs {1} less to cast." (CR 601.2f / 601.2i)
describe("Momo, Friendly Flier — flier discount", () => {
    const MOMO_ID = "c472ef84-a632-4ad7-853c-60588a7a4b12";
    const FLIER = "0631c7c8-9aa5-4333-8e20-20247fc47033"; // {3}{U} flying Illusion
    const GROUND = "ef5297cb-e763-4871-9cd3-0e2dbcc52095"; // vanilla bear

    function price(state: GameState, spellId: string): Record<string, number> {
        const view = makeInstance(spellId, {
            id: "priced",
            controllerId: "p1",
            zone: "hand",
        });
        const cost = normalizeManaCost(getDefinition(spellId).manaCost ?? {});
        applyCostModifiers(
            cost,
            getCostModifiers(state, view, "spell", undefined, "p1")
        );
        return cost;
    }

    function board(
        opts: { prior?: string[]; active?: string } = {}
    ): GameState {
        const momo = makeInstance(MOMO_ID, {
            id: "momo",
            controllerId: "p1",
            zone: "battlefield",
        });
        return makeState({
            activePlayerId: opts.active ?? "p1",
            players: [
                makePlayer("p1", {
                    battlefield: [momo],
                    spellRecordsCastThisTurn: (opts.prior ?? []).map((id) => ({
                        cardId: id,
                        subtypes: [...(getDefinition(id).subtypes ?? [])],
                    })),
                }),
                makePlayer("p2"),
            ],
        });
    }

    it("the first non-Lemur flying creature spell costs {1} less", () => {
        expect(price(board(), FLIER)).toEqual({ X: 2, U: 1 });
    });

    it("a creature spell without flying is not discounted", () => {
        expect(price(board(), GROUND)).toEqual(
            normalizeManaCost(getDefinition(GROUND).manaCost ?? {})
        );
    });

    it("a Lemur flying creature spell is not discounted", () => {
        const lemur = price(board(), MOMO_ID);
        expect(lemur).toEqual({ W: 1 });
    });

    it("only the first such spell each turn: a prior one ends it", () => {
        expect(price(board({ prior: [FLIER] }), FLIER)).toEqual({ X: 3, U: 1 });
    });

    it("an unrelated earlier spell does not use the discount up", () => {
        expect(price(board({ prior: [GROUND] }), FLIER)).toEqual({
            X: 2,
            U: 1,
        });
    });

    it("applies only during your own turns", () => {
        expect(price(board({ active: "p2" }), FLIER)).toEqual({ X: 3, U: 1 });
    });
});
