// PIP — white card behavior tests (ADR 0043 colour split).

import { describe, it, expect } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../../__tests__/setup.helper";
import { resolveTopOfStack } from "../../../../gre/state";
import { validateAttackerEligibility } from "../../../../gre/combat";
import { advancePhase } from "../../../../gre/phases";
import { collectTriggers } from "../../../../gre/triggers";
import { checkAuraAttachmentSBA } from "../../../../gre/sba";
import { applyMayPaySubmit } from "../../../../gre/pendingChoiceSubmit";
import { projectPublicState } from "../../../../gameProjections";
import type { GameState } from "../../../../gre/state";
import { getDefinition } from "../../../index";
import { preloadDefinitions } from "../../../registry";
import { overencumbered as factory } from "../white.cards";

const overencumbered = factory();
// A new hand-written card is absent from the clean-tree registry.
preloadDefinitions([overencumbered]);
const ornithopter = getDefinition("1ba61ccd-4429-4f7c-b9f3-30867878d88e");
const grizzlyBears = getDefinition("ce2d603a-3231-4a8c-bf39-1617586ea870");

function battlefieldAura(state: GameState) {
    return state.players
        .flatMap((p) => p.battlefield)
        .find((c) => c.card.id === overencumbered.id);
}

function combatBegins(state: GameState, activePlayerId: string): void {
    state.activePlayerId = activePlayerId;
    state.phase = "BEGINNING_OF_COMBAT";
    state.stack.push(
        ...collectTriggers(state, [
            {
                type: "PHASE_BEGIN",
                phase: "BEGINNING_OF_COMBAT",
                activePlayerId,
            },
        ])
    );
}

/** p1's Overencumbered on the battlefield, attached to p2. */
function enchanting(p2Artifacts: number, p2Pool = 0) {
    const aura = makeInstance(overencumbered.id, {
        id: "aura",
        controllerId: "p1",
        ownerId: "p1",
        attachedTo: "p2",
    });
    const artifacts = Array.from({ length: p2Artifacts }, (_, i) =>
        makeInstance(ornithopter.id, {
            id: `art-${i}`,
            controllerId: "p2",
            ownerId: "p2",
        })
    );
    const state = makeState({
        players: [
            makePlayer("p1", { battlefield: [aura] }),
            makePlayer("p2", {
                battlefield: artifacts,
                manaPool: { W: 0, U: 0, B: 0, R: 0, G: 0, C: p2Pool },
            }),
        ],
    });
    return state;
}

/** The tax declined on p2's turn, with a creature p2 could attack with. */
function declined() {
    const state = enchanting(2);
    const bear = makeInstance(grizzlyBears.id, {
        id: "bear",
        controllerId: "p2",
        ownerId: "p2",
    });
    state.players[1].battlefield.push(bear);
    combatBegins(state, "p2");
    resolveTopOfStack(state);
    applyMayPaySubmit(state, { playerId: "p2", accept: false });
    return { state, bear };
}

// Overencumbered — {1}{W} Aura. "Enchant opponent" (CR 702.5d), an ETB that
// gives the enchanted opponent three predefined tokens, and a beginning-of-
// combat tax on that player's turn (CR 603.2b, CR 118.3a, CR 508.1c).
describe("Overencumbered (CR 702.5d enchant opponent; enchanted-player combat tax)", () => {
    it("cast at an opponent: attaches to that player, who creates a Clue, a Food and a Junk", () => {
        const state = makeState({
            players: [makePlayer("p1"), makePlayer("p2")],
        });
        pushSpell(state, overencumbered.id, "p1", [
            { type: "player", id: "p2" },
        ]);
        resolveTopOfStack(state);
        expect(battlefieldAura(state)?.attachedTo).toBe("p2");
        while (state.stack.length > 0) resolveTopOfStack(state);
        const tokens = state.players[1].battlefield.flatMap((c) => c.subtypes);
        expect(tokens.sort()).toEqual(["Clue", "Food", "Junk"]);
        expect(state.players[0].battlefield.map((c) => c.card.id)).toEqual([
            overencumbered.id,
        ]);
        // The tokens are the opponent's on the wire too.
        const projected = projectPublicState(state, 1, "p1");
        expect(projected.players[1].battlefield).toHaveLength(3);
    });

    it("an Aura attached to its own controller is put into the graveyard (CR 704.5m)", () => {
        const state = enchanting(0);
        battlefieldAura(state)!.attachedTo = "p1";
        checkAuraAttachmentSBA(state);
        expect(battlefieldAura(state)).toBeUndefined();
        expect(state.players[0].graveyard.map((c) => c.card.id)).toContain(
            overencumbered.id
        );
    });

    it("an Aura attached to an opponent stays attached through state-based actions", () => {
        const state = enchanting(0);
        checkAuraAttachmentSBA(state);
        expect(battlefieldAura(state)?.attachedTo).toBe("p2");
    });

    it("does not trigger at the beginning of combat on its controller's turn", () => {
        const state = enchanting(2);
        combatBegins(state, "p1");
        expect(state.stack).toHaveLength(0);
    });

    it("asks the enchanted player for {1} per artifact they control", () => {
        const state = enchanting(2);
        combatBegins(state, "p2");
        expect(state.stack).toHaveLength(1);
        expect(resolveTopOfStack(state)).toBeNull();
        const head = state.pendingChoices![0];
        expect(head.kind).toBe("may-pay");
        expect(head.playerId).toBe("p2");
        expect(head.cost).toEqual({ mana: { generic: 2 } });
    });

    it("declined, creatures can't attack this combat", () => {
        const { state, bear } = declined();
        expect(validateAttackerEligibility(bear, [], state)).toEqual({
            eligible: false,
            reason: "Creatures can't attack this combat",
        });
        expect(projectPublicState(state, 1, "p1").cantAttackThisCombat).toBe(
            true
        );
    });

    it("declined, creatures may attack in a later combat this turn (CR 511.3, CR 500.8)", () => {
        const { state, bear } = declined();
        state.phase = "END_OF_COMBAT";
        advancePhase(state);
        expect(validateAttackerEligibility(bear, [], state)).toEqual({
            eligible: true,
        });
    });

    it("paid, creatures may attack and the tally was spent", () => {
        const state = enchanting(2, 3);
        combatBegins(state, "p2");
        resolveTopOfStack(state);
        applyMayPaySubmit(state, { playerId: "p2", accept: true });
        expect(state.cantAttackThisCombat).toBeUndefined();
        expect(state.players[1].manaPool.C).toBe(1);
    });

    it("with no artifacts the tax is {0}, which the player can always pay (CR 118.3a)", () => {
        const state = enchanting(0);
        combatBegins(state, "p2");
        resolveTopOfStack(state);
        expect(state.pendingChoices![0].cost).toEqual({ mana: {} });
        applyMayPaySubmit(state, { playerId: "p2", accept: true });
        expect(state.cantAttackThisCombat).toBeUndefined();
    });
});
