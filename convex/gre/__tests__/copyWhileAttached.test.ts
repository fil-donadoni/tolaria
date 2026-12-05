// CR 611.2b / 701.3d / 607.2a — a copy effect that lasts "for as long as this
// Equipment remains attached to it", copying "a creature card exiled with this
// Equipment" (Assimilation Aegis, issue #11797).
//
// The real Oracle row is compiled, registered and played:
//   - its enters trigger exiles a creature and stamps it as exiled with the
//     Equipment (CR 607.2a), so the attach trigger's copy can find it;
//   - Equip fires the attach trigger, and the equipped creature becomes a copy
//     of that card (CR 707.2);
//   - CR 701.3d — becoming unattached ends the copy: the Equipment moving to
//     another creature (which then becomes the copy) or leaving the battlefield;
//   - CR 611.2b — an Equipment no longer attached as the trigger resolves
//     means the duration never starts: the creature never becomes a copy.

import { describe, expect, it } from "vitest";
import { makeInstance, submitChoice } from "../../cards/__tests__/setup.helper";
import { projectPublicState } from "../../gameProjections";
import { presentedDefId } from "../copy";
import { eligibleZonePickCards } from "../zonePickEligibility";
import { validateEffectScript } from "../effects/validate";
import { finalizeCleanup } from "../phases";
import { checkStateBasedActions } from "../sba";
import { compactState, expandState } from "../serialize";
import { removePermanentTo, resolveTopOfStack } from "../state";
import {
    BEARS,
    LIONS,
    SERRA,
    board,
    equip,
    exileAngel,
    onBattlefield,
    twoOwnerLinkedExilePick,
} from "./fixtures/linkedExileCopy.fixture";

describe("copy for as long as this Equipment remains attached (CR 611.2b)", () => {
    it("the exiled creature is linked to the Equipment (CR 607.2a)", () => {
        const state = board();
        exileAngel(state);
        const angel = state.players[1].exile.find((c) => c.id === "angel");
        expect(angel?.exiledBySourceId).toBe("aegis");
    });

    it("the equipped creature becomes a copy of the exiled creature card (CR 707.2)", () => {
        const state = board();
        exileAngel(state);
        equip(state, "bears");
        resolveTopOfStack(state);
        expect(presentedDefId(onBattlefield(state, "bears"))).toBe(SERRA);
        // The copy reaches the client: the projection presents the copied card.
        const projected = projectPublicState(state, 1, "p1");
        const wireBears = projected.players[0]!.battlefield.find(
            (c) => c.id === "bears"
        )!;
        expect(wireBears.card.id).toBe(SERRA);
        // The "for as long as" entry survives a save (CR 611.2b).
        const saved = expandState(compactState(state));
        expect(onBattlefield(saved, "bears").timedCopyEffects?.effects).toEqual(
            [
                expect.objectContaining({
                    condition: { kind: "source-attached", sourceId: "aegis" },
                }),
            ]
        );
    });

    it("moving the Equipment ends the copy, and the new host becomes the copy (CR 701.3d)", () => {
        const state = board();
        exileAngel(state);
        equip(state, "bears");
        resolveTopOfStack(state);
        equip(state, "lions");
        expect(presentedDefId(onBattlefield(state, "bears"))).toBe(BEARS);
        expect(onBattlefield(state, "bears").timedCopyEffects).toBeUndefined();
        resolveTopOfStack(state);
        expect(presentedDefId(onBattlefield(state, "lions"))).toBe(SERRA);
    });

    it("a turn boundary does not end it — the duration is the attachment, not a phase (CR 611.2b)", () => {
        const state = board();
        exileAngel(state);
        equip(state, "bears");
        resolveTopOfStack(state);
        state.phase = "CLEANUP";
        finalizeCleanup(state);
        expect(presentedDefId(onBattlefield(state, "bears"))).toBe(SERRA);
    });

    it("the Equipment leaving the battlefield ends the copy (CR 701.3d)", () => {
        const state = board();
        exileAngel(state);
        equip(state, "bears");
        resolveTopOfStack(state);
        removePermanentTo(state, "aegis", "graveyard");
        checkStateBasedActions(state);
        expect(presentedDefId(onBattlefield(state, "bears"))).toBe(BEARS);
    });

    it("an Equipment moved away before the trigger resolves copies nothing (CR 611.2b)", () => {
        const state = board();
        exileAngel(state);
        equip(state, "bears");
        // The attach trigger for the Bears waits; the Equipment moves on.
        onBattlefield(state, "aegis").attachedTo = "lions";
        expect(state.stack).toHaveLength(1);
        resolveTopOfStack(state);
        expect(presentedDefId(onBattlefield(state, "bears"))).toBe(BEARS);
        expect(onBattlefield(state, "bears").timedCopyEffects).toBeUndefined();
    });

    it("with two creature cards exiled with it, its controller chooses which is copied (CR 607.2a)", () => {
        const state = board();
        exileAngel(state);
        state.players[1].exile.push(
            makeInstance(LIONS, {
                id: "exiled-lions",
                ownerId: "p2",
                controllerId: "p2",
                zone: "exile",
                exiledBySourceId: "aegis",
            })
        );
        equip(state, "bears");
        resolveTopOfStack(state);
        const head = state.pendingChoices![0]!;
        expect(head.playerId).toBe("p1");
        expect(head.candidateIds).toEqual(["angel", "exiled-lions"]);
        submitChoice(state, ["exiled-lions"]);
        expect(presentedDefId(onBattlefield(state, "bears"))).toBe(LIONS);
    });

    it("with linked creature cards in two owners' exile zones, the pick offers both and copies the one picked (CR 607.2a)", () => {
        const state = twoOwnerLinkedExilePick();
        const head = state.pendingChoices![0]!;
        expect(head.playerId).toBe("p1");
        expect(head.allControllers).toBe(true);
        expect([...head.candidateIds!].sort()).toEqual([
            "angel",
            "exiled-lions",
        ]);
        expect(
            eligibleZonePickCards(state, head)
                .map((c) => c.id)
                .sort()
        ).toEqual(["angel", "exiled-lions"]);
        submitChoice(state, ["angel"]);
        expect(presentedDefId(onBattlefield(state, "bears"))).toBe(SERRA);
    });

    it("the two-owner pick takes the chooser's own exiled card too (CR 607.2a)", () => {
        const state = twoOwnerLinkedExilePick();
        submitChoice(state, ["exiled-lions"]);
        expect(presentedDefId(onBattlefield(state, "bears"))).toBe(LIONS);
    });

    it("with no creature card exiled with it, the host stays itself (CR 609.3)", () => {
        const state = board();
        equip(state, "bears");
        resolveTopOfStack(state);
        expect(presentedDefId(onBattlefield(state, "bears"))).toBe(BEARS);
    });
});

describe("becomeCopy validation — the attachment duration and the linked pile", () => {
    const errorsOf = (fields: Record<string, unknown>) =>
        validateEffectScript({
            id: "test-copy-while-attached-validate",
            name: "Test Validate",
            effects: [{ op: "becomeCopy", target: { target: 0 }, ...fields }],
        } as never);

    it("accepts the typed linked exile pile for as long as it remains attached", () => {
        expect(
            errorsOf({
                source: { exiledWithSource: true, types: ["Creature"] },
                forAsLongAs: "source-remains-attached",
            })
        ).toEqual([]);
    });

    it.each([
        [
            "a phase duration beside it (CR 611.2)",
            {
                source: { target: 1 },
                duration: { phase: "end-of-turn" },
                forAsLongAs: "source-remains-attached",
            },
        ],
        [
            "a linked pile narrowed to no card type (CR 607.2a)",
            { source: { exiledWithSource: true, types: [] } },
        ],
        [
            "an unknown condition",
            { source: { target: 1 }, forAsLongAs: "source-untapped" },
        ],
    ])("refuses %s", (_label, fields) => {
        expect(errorsOf(fields)).not.toEqual([]);
    });
});
