// ODY (Odyssey) — white behavior tests (ADR 0043 colour split).

import { describe, it, expect } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../../__tests__/setup.helper";
import {
    destroyWithReplacements,
    processPendingActionTriggers,
    removePermanentTo,
    resolveTopOfStack,
} from "../../../../gre/state";
import {
    getLegalTargets,
    raiseTriggerTargetSelection,
    NO_TARGETING_SOURCE,
} from "../../../../gre/rules";
import { finalizeTargetSelection } from "../../../../game";
import { applyMayPaySubmit } from "../../../../gre/pendingChoiceSubmit";
import { PERMANENT_TYPES } from "../../../types";
import { projectPublicState } from "../../../../gameProjections";
import { getDefinition } from "../../../index";

const karmicJustice = getDefinition("c2ffb8e7-7ae3-4846-b3da-ca6b4598eb7c");
const onulet = getDefinition("d77fe8e2-8438-473e-ace5-01baddd2c4ed");

// Karmic Justice (CR 603.10 leave-the-battlefield trigger, issue #1054):
// "Whenever a spell or ability an opponent controls destroys a noncreature
//  permanent you control, you may destroy target permanent that opponent
//  controls."
//
// CR 603.3d (issue #1193): "target permanent that opponent controls" is a REAL
// target chosen when the trigger is put on the stack (a `targetRequirement`
// driven by `raiseTriggerTargetSelection` + `finalizeTargetSelection`). The
// "you may" is the resolution's own choice (CR 603.5): the target is announced
// either way.
describe("Karmic Justice (destroyed-by-opponent LTB trigger, CR 603.10 / 603.3d, issue #1054 / #1193)", () => {
    it("is a {2}{W} Enchantment whose trigger carries the CR 603.3d target requirement", () => {
        expect(karmicJustice.manaCost).toEqual({ X: 2, W: 1 });
        expect(karmicJustice.types).toEqual(["Enchantment"]);
        expect(karmicJustice.rarity).toBe("rare");
        const ability = karmicJustice.triggeredAbilities!.find(
            (t) => t.id === "karmic-justice-destroy"
        )!;
        expect(ability).toBeDefined();
        expect(ability.targetRequirement).toEqual({
            type: [...PERMANENT_TYPES],
            count: 1,
            controller: "opponent",
        });
    });

    function setup() {
        const kj = makeInstance(karmicJustice.id, {
            id: "kj",
            controllerId: "p1",
            ownerId: "p1",
        });
        // A noncreature permanent p1 controls (Artifact, no Creature type).
        const victim = makeInstance(onulet.id, {
            id: "victim",
            controllerId: "p1",
            ownerId: "p1",
            types: ["Artifact"],
        });
        // A permanent p2 controls, destroy-able as Karmic Justice's payoff.
        const p2Permanent = makeInstance(onulet.id, {
            id: "p2perm",
            controllerId: "p2",
            ownerId: "p2",
            types: ["Artifact"],
        });
        // A second one, so the announcement is a real choice.
        const p2Other = makeInstance(onulet.id, {
            id: "p2other",
            controllerId: "p2",
            ownerId: "p2",
            types: ["Artifact"],
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [kj, victim] }),
                makePlayer("p2", { battlefield: [p2Permanent, p2Other] }),
            ],
        });
        return { state };
    }

    /** Drives the CR 603.3d target choice through the real machinery:
     *  `raiseTriggerTargetSelection` raises the `kind:"trigger"` PendingTarget
     *  then `finalizeTargetSelection` writes the chosen target onto the
     *  on-stack trigger. */
    function chooseTarget(
        state: ReturnType<typeof setup>["state"],
        targetId: string
    ) {
        const raised = raiseTriggerTargetSelection(state);
        expect(raised).toBe(true);
        state.pendingTarget!.selected = [{ type: "permanent", id: targetId }];
        finalizeTargetSelection(
            state,
            state.pendingTarget!,
            state.pendingTarget!.playerId
        );
    }

    /** Resolves the trigger and answers its "you may" (CR 603.5). */
    function resolveAnswering(
        state: ReturnType<typeof setup>["state"],
        accept: boolean
    ) {
        resolveTopOfStack(state);
        applyMayPaySubmit(state, { playerId: "p1", accept });
    }

    it("fires when an opponent's spell/ability destroys a noncreature permanent you control, and destroying the chosen target resolves", () => {
        const { state } = setup();
        // "A spell or ability an opponent (p2) controls destroys" the victim.
        destroyWithReplacements(state, "victim", { causerControllerId: "p2" });
        processPendingActionTriggers(state);
        const trig = state.stack.find(
            (s) => s.triggeredAbilityId === "karmic-justice-destroy"
        );
        expect(trig).toBeDefined();
        // CR 603.3d — pick the opponent's permanent as the trigger's target.
        chooseTarget(state, "p2perm");
        resolveAnswering(state, true);
        expect(
            state.players[1].battlefield.some((c) => c.id === "p2perm")
        ).toBe(false);
        expect(state.players[1].graveyard.some((c) => c.id === "p2perm")).toBe(
            true
        );
    });

    it("declining the may at resolution leaves the announced target untouched (CR 603.5)", () => {
        const { state } = setup();
        destroyWithReplacements(state, "victim", { causerControllerId: "p2" });
        processPendingActionTriggers(state);
        chooseTarget(state, "p2perm");
        resolveAnswering(state, false);
        expect(state.stack).toEqual([]);
        expect(
            state.players[1].battlefield.some((c) => c.id === "p2perm")
        ).toBe(true);
    });

    it("only the opponent's permanents are legal targets (controller: opponent)", () => {
        const { state } = setup();
        // Give p1 (the chooser) an extra permanent — it must NOT be targetable.
        const p1Extra = makeInstance(onulet.id, {
            id: "p1extra",
            controllerId: "p1",
            ownerId: "p1",
            types: ["Artifact"],
        });
        state.players[0].battlefield.push(p1Extra);
        // p1 (Karmic Justice's controller) is the chooser; controller:"opponent"
        // must yield only p2's permanents (CR 603.3d target legality).
        const req = karmicJustice.triggeredAbilities![0].targetRequirement!;
        const legalIds = getLegalTargets(
            state,
            req,
            NO_TARGETING_SOURCE,
            "p1"
        ).map((t) => t.id);
        expect(legalIds).toContain("p2perm");
        expect(legalIds).not.toContain("p1extra");
        expect(legalIds).not.toContain("kj");
    });

    it("does NOT fire on the controller's own destroy of their own permanent", () => {
        const { state } = setup();
        destroyWithReplacements(state, "victim", { causerControllerId: "p1" });
        processPendingActionTriggers(state);
        const trig = state.stack.find(
            (s) => s.triggeredAbilityId === "karmic-justice-destroy"
        );
        expect(trig).toBeUndefined();
    });

    it("does NOT fire on a destroy with no resolving causer (an SBA sweep)", () => {
        const { state } = setup();
        destroyWithReplacements(state, "victim"); // no causerControllerId
        processPendingActionTriggers(state);
        const trig = state.stack.find(
            (s) => s.triggeredAbilityId === "karmic-justice-destroy"
        );
        expect(trig).toBeUndefined();
    });

    it("does NOT fire on a CREATURE permanent (filter excludes creatures)", () => {
        const { state } = setup();
        const creature = makeInstance(onulet.id, {
            id: "creatureVictim",
            controllerId: "p1",
            ownerId: "p1",
        });
        state.players[0].battlefield.push(creature);
        destroyWithReplacements(state, "creatureVictim", {
            causerControllerId: "p2",
        });
        processPendingActionTriggers(state);
        const trig = state.stack.find(
            (s) => s.triggeredAbilityId === "karmic-justice-destroy"
        );
        expect(trig).toBeUndefined();
    });

    it("does NOT fire on a SACRIFICE, even by an opponent's effect — Karmic Justice needs 'destroys'", () => {
        const { state } = setup();
        removePermanentTo(state, "victim", "graveyard", "sacrifice", "p2");
        processPendingActionTriggers(state);
        const trig = state.stack.find(
            (s) => s.triggeredAbilityId === "karmic-justice-destroy"
        );
        expect(trig).toBeUndefined();
    });

    it("sees its own destruction by an opponent: a noncreature permanent you control (CR 603.10a)", () => {
        const { state } = setup();
        destroyWithReplacements(state, "kj", { causerControllerId: "p2" });
        processPendingActionTriggers(state);
        expect(
            state.stack.filter(
                (s) => s.triggeredAbilityId === "karmic-justice-destroy"
            )
        ).toHaveLength(1);
    });

    it("is removed from the stack when the opponent controls no permanents (CR 603.3d)", () => {
        const { state } = setup();
        state.players[1].battlefield = [];
        destroyWithReplacements(state, "victim", { causerControllerId: "p2" });
        processPendingActionTriggers(state);
        expect(raiseTriggerTargetSelection(state)).toBe(false);
        expect(state.stack).toEqual([]);
        expect(state.pendingTarget).toBeUndefined();
    });

    // Wire format (gre-development.md § Frontend wiring analysis) — the
    // PERMANENT_LEFT fields (`cause`, `causerControllerId`) ride on the
    // trigger's `triggerEvent`, which crosses the wire unchanged via
    // `slimCard`'s `{ ...instance }` spread. Confirm they actually survive
    // `projectPublicState` rather than assuming it.
    it("cause + causerControllerId survive projectPublicState on the pushed trigger's triggerEvent", () => {
        const { state } = setup();
        destroyWithReplacements(state, "victim", { causerControllerId: "p2" });
        processPendingActionTriggers(state);
        const trig = state.stack.find(
            (s) => s.triggeredAbilityId === "karmic-justice-destroy"
        )!;
        expect(trig.triggerEvent).toMatchObject({
            cause: "destroy",
            causerControllerId: "p2",
        });
        const projected = projectPublicState(state, 1, "p1");
        const projectedTrig = projected.stack.find(
            (s) => s.triggeredAbilityId === "karmic-justice-destroy"
        )!;
        expect(
            (
                projectedTrig as unknown as {
                    triggerEvent?: {
                        cause?: string;
                        causerControllerId?: string;
                    };
                }
            ).triggerEvent
        ).toMatchObject({
            cause: "destroy",
            causerControllerId: "p2",
        });
    });
});
