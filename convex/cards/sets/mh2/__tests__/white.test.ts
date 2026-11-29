// MH2 white — per-colour card behavior tests (ADR 0043 parallel test file).
import { describe, it, expect } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../../__tests__/setup.helper";
import type { GameState } from "../../../../gre/state";
import { buildSpellContext, resolveTopOfStack } from "../../../../gre/state";
import { collectTriggers } from "../../../../gre/triggers";
import { raiseTriggerTargetSelection } from "../../../../gre/rules";
import { finalizeTargetSelection } from "../../../../game";
import { projectPublicState } from "../../../../gameProjections";
import { getDefinition } from "../../../index";
import { preloadDefinitions } from "../../../registry";
import { sanctifierEnVec } from "../white.cards";
import { checkZeroToughnessSBA } from "../../../../gre/sba";

const solitude = getDefinition("47a6234f-309f-4e03-9263-66da48b57153");
const serraAngel = getDefinition("f8ac5006-91bd-4803-93da-f87cf196dd2f");

// Solitude — {3}{W}{W} Creature Elemental Incarnation, 3/2 (Vintage Cube,
// issue #900). "Flash. Lifelink. When this creature enters, exile up to one
// other target creature. That creature's controller gains life equal to its
// power. Evoke—Exile a white card from your hand."
//
// The ETB "exile up to one OTHER target creature" is a REAL target chosen when
// the trigger is put on the stack (CR 603.3d, issue #1193 machinery:
// `targetRequirement` + `raiseTriggerTargetSelection` in gre/rules.ts), NOT a
// resolution-time `requestChoice`. `excludeSource` self-excludes Solitude
// ("other"); `count 0..1` = "up to one"; life gain reads the target's power
// BEFORE exile (CR 613 last-known information). The evoke alt-cost / ETB
// sacrifice half is covered in convex/gre/__tests__/evoke.test.ts.

/** Puts a resolved Solitude on p1's battlefield alongside p2's Serra Angel
 *  (power 4), fires Solitude's ETB through the REAL trigger path
 *  (`collectTriggers`), and pushes it onto the stack. `buildTriggerItem` sets
 *  the trigger's `triggerSourceId`, so `excludeSource` can drop Solitude. */
function setupSolitudeEtb(): GameState {
    const solitudePermanent = makeInstance(solitude.id, {
        id: "solitude",
        controllerId: "p1",
        ownerId: "p1",
        zone: "battlefield",
    });
    const serra = makeInstance(serraAngel.id, {
        id: "serra",
        controllerId: "p2",
        ownerId: "p2",
        zone: "battlefield",
    });
    const state = makeState({
        players: [
            makePlayer("p1", { battlefield: [solitudePermanent] }),
            makePlayer("p2", { battlefield: [serra] }),
        ],
    });
    const triggers = collectTriggers(state, [
        {
            type: "PERMANENT_ENTERED",
            instanceId: "solitude",
            controllerId: "p1",
            cardId: solitude.id,
            types: ["Creature"],
        },
    ]).filter((t) => t.triggeredAbilityId === "solitude-etb");
    state.stack.push(...triggers);
    return state;
}

/** Drives the CR 603.3d target choice through the real machinery:
 *  `raiseTriggerTargetSelection` raises the `kind:"trigger"` PendingTarget
 *  (count 0..1), then `finalizeTargetSelection` writes the chosen target
 *  (or the empty "decline" set) onto the on-stack trigger. */
function chooseSolitudeTarget(state: GameState, targetId: string | null) {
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

describe("Solitude ETB (CR 603.3d target + CR 603.6a exile, LKI life gain)", () => {
    it("exiles the chosen creature; its controller gains life equal to its power read BEFORE exile (LKI)", () => {
        const state = setupSolitudeEtb();
        // p2's Serra Angel (power 4) is chosen at stack placement.
        chooseSolitudeTarget(state, "serra");
        const trig = state.stack[state.stack.length - 1];
        expect(trig.targets).toEqual([{ type: "permanent", id: "serra" }]);
        expect(resolveTopOfStack(state)).not.toBeNull();

        // (a) The target is exiled from the battlefield.
        expect(state.players[1].battlefield.some((c) => c.id === "serra")).toBe(
            false
        );
        expect(state.players[1].exile.some((c) => c.id === "serra")).toBe(true);
        // (b) Its controller (p2) gained life equal to its power (4), read
        // while it was still on the battlefield — a post-exile read would see
        // 0, so 24 proves the LKI ordering.
        expect(state.players[1].life).toBe(24);
        // (c) Solitude itself was NOT exiled (excludeSource held through the
        // real target selection — "up to one OTHER").
        expect(
            state.players[0].battlefield.some((c) => c.id === "solitude")
        ).toBe(true);

        // Wire format — the exile move and the life total are board-visible and
        // must survive the projection (re-run the assertion post-projection).
        const projected = projectPublicState(state, 1, "p1");
        expect(
            projected.players[1].battlefield.some((c) => c.id === "serra")
        ).toBe(false);
        expect(projected.players[1].life).toBe(24);
    });

    it("'up to one' — declining (empty target set) exiles nothing and gains no life", () => {
        const state = setupSolitudeEtb();
        chooseSolitudeTarget(state, null);
        const trig = state.stack[state.stack.length - 1];
        expect(trig.targets).toEqual([]);
        expect(resolveTopOfStack(state)).not.toBeNull();
        // Serra survives, nobody gains life.
        expect(state.players[1].battlefield.some((c) => c.id === "serra")).toBe(
            true
        );
        expect(state.players[1].life).toBe(20);
    });

    it("excludes Solitude herself — with no other creature, resolves as a no-op (CR 603.3d 'other')", () => {
        // Solitude alone on the battlefield: the only creature is herself,
        // dropped by `excludeSource`. "Up to one" with none legal locks an
        // empty target set, raises no PendingTarget, and resolves as a no-op.
        const solitudePermanent = makeInstance(solitude.id, {
            id: "solitude",
            controllerId: "p1",
            ownerId: "p1",
            zone: "battlefield",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [solitudePermanent] }),
                makePlayer("p2"),
            ],
        });
        const triggers = collectTriggers(state, [
            {
                type: "PERMANENT_ENTERED",
                instanceId: "solitude",
                controllerId: "p1",
                cardId: solitude.id,
                types: ["Creature"],
            },
        ]).filter((t) => t.triggeredAbilityId === "solitude-etb");
        const trig = triggers[0]!;
        state.stack.push(trig);

        expect(raiseTriggerTargetSelection(state)).toBe(false);
        expect(trig.targets).toEqual([]);
        expect(resolveTopOfStack(state)).not.toBeNull();
        expect(state.pendingTarget).toBeUndefined();
        // Solitude survives its own ETB.
        expect(
            state.players[0].battlefield.some((c) => c.id === "solitude")
        ).toBe(true);
    });
});

// Sanctifier en-Vec — {W}{W} 2/2. The ETB sweeps black and red cards out of
// every graveyard (CR 603.6a); the replacement (CR 614.1a) sends a black or
// red permanent, spell, or card elsewhere to exile instead of a graveyard,
// reading the colours the object has as it goes (CR 105.2).
preloadDefinitions([sanctifierEnVec()]);
const sanctifier = getDefinition("f8c3cca4-23c0-4c14-ab56-51ba011f5974");
const blackKnight = getDefinition("c1662949-0d69-49a3-8c69-daf10717ed4e");
const lightningBolt = getDefinition("d573ef03-4730-45aa-93dd-e45ac1dbaf4a");
const darkRitual = getDefinition("ebb6664d-23ca-456e-9916-afcd6f26aa7f");

function sanctifierOnBattlefield(): ReturnType<typeof makeInstance> {
    return makeInstance(sanctifier.id, {
        id: "sanctifier",
        controllerId: "p1",
        ownerId: "p1",
        zone: "battlefield",
    });
}

describe("Sanctifier en-Vec — graveyard-bound exile of black or red objects (CR 614.1a, CR 105.2)", () => {
    it("exiles a dying black creature, leaves a dying white one in the graveyard", () => {
        const knight = makeInstance(blackKnight.id, {
            id: "knight",
            controllerId: "p2",
            ownerId: "p2",
            zone: "battlefield",
            toughness: 0,
        });
        const angel = makeInstance(serraAngel.id, {
            id: "angel",
            controllerId: "p2",
            ownerId: "p2",
            zone: "battlefield",
            toughness: 0,
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [sanctifierOnBattlefield()] }),
                makePlayer("p2", { battlefield: [knight, angel] }),
            ],
        });
        checkZeroToughnessSBA(state);
        const p2 = state.players[1];
        expect(p2.exile.map((c) => c.id)).toEqual(["knight"]);
        expect(p2.graveyard.map((c) => c.id)).toEqual(["angel"]);
    });

    it("reads the permanent's effective colours: a white creature turned black is exiled", () => {
        const angel = makeInstance(serraAngel.id, {
            id: "angel",
            controllerId: "p2",
            ownerId: "p2",
            zone: "battlefield",
            toughness: 0,
            colorOverride: ["B"],
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [sanctifierOnBattlefield()] }),
                makePlayer("p2", { battlefield: [angel] }),
            ],
        });
        checkZeroToughnessSBA(state);
        const p2 = state.players[1];
        expect(p2.exile.map((c) => c.id)).toEqual(["angel"]);
        expect(p2.graveyard).toHaveLength(0);
    });

    it("exiles a resolving black spell and a milled red card instead of the graveyard", () => {
        const bolt = makeInstance(lightningBolt.id, {
            id: "bolt",
            controllerId: "p2",
            ownerId: "p2",
            zone: "library",
        });
        const angel = makeInstance(serraAngel.id, {
            id: "angel-card",
            controllerId: "p2",
            ownerId: "p2",
            zone: "library",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [sanctifierOnBattlefield()] }),
                makePlayer("p2", { library: [bolt, angel] }),
            ],
        });
        const ritual = pushSpell(state, darkRitual.id, "p2");
        resolveTopOfStack(state);
        const ctx = buildSpellContext(state, ritual);
        ctx.millCards("p2", 2);
        const p2 = state.players[1];
        expect(p2.exile.map((c) => c.id).sort()).toEqual(
            [ritual.id, "bolt"].sort()
        );
        expect(p2.graveyard.map((c) => c.id)).toEqual(["angel-card"]);
    });
});

describe("Sanctifier en-Vec ETB — exile black or red cards from all graveyards (CR 603.6a)", () => {
    it("exiles every black or red card from both graveyards and keeps the rest", () => {
        const card = (defId: string, id: string, owner: string) =>
            makeInstance(defId, {
                id,
                controllerId: owner,
                ownerId: owner,
                zone: "graveyard",
            });
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [sanctifierOnBattlefield()],
                    graveyard: [
                        card(darkRitual.id, "p1-ritual", "p1"),
                        card(serraAngel.id, "p1-angel", "p1"),
                    ],
                }),
                makePlayer("p2", {
                    graveyard: [
                        card(lightningBolt.id, "p2-bolt", "p2"),
                        card(serraAngel.id, "p2-angel", "p2"),
                    ],
                }),
            ],
        });
        const triggers = collectTriggers(state, [
            {
                type: "PERMANENT_ENTERED",
                instanceId: "sanctifier",
                controllerId: "p1",
                cardId: sanctifier.id,
                types: ["Creature"],
            },
        ]).filter((t) => t.triggeredAbilityId === "sanctifier-en-vec-etb");
        expect(triggers).toHaveLength(1);
        state.stack.push(...triggers);
        resolveTopOfStack(state);
        const [p1, p2] = state.players;
        expect(p1.exile.map((c) => c.id)).toEqual(["p1-ritual"]);
        expect(p1.graveyard.map((c) => c.id)).toEqual(["p1-angel"]);
        expect(p2.exile.map((c) => c.id)).toEqual(["p2-bolt"]);
        expect(p2.graveyard.map((c) => c.id)).toEqual(["p2-angel"]);
    });
});
