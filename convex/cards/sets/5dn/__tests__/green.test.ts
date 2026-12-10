// Per-card test for 5dn/green.cards.ts. Eternal Witness's ETB targets a card
// in a graveyard and suspends on a `mayPay` — the catalogue-wide smoke test
// does not drive the trigger's target announcement or the may-pay answer, so
// the card earns a hand-written test through the real trigger scan.
import { describe, it, expect } from "vitest";
import {
    emitPermanentEntered,
    processPendingActionTriggers,
    resolveTopOfStack,
    type GameState,
} from "../../../../gre/state";
import { applyMayPaySubmit } from "../../../../gre/pendingChoiceSubmit";
import { projectPublicState } from "../../../../gameProjections";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../../__tests__/setup.helper";
import { getDefinition } from "../../../index";

const eternalWitness = getDefinition("c7e10ca7-1e5d-4224-82cf-798a4d436d72");
const swamp = getDefinition("6176936d-72e2-4205-8871-4c5a4f1cb2d8");

/** Eternal Witness on p1's battlefield, `ownCards` Swamps in p1's graveyard
 *  and one in p2's, then its own entry run through the real trigger scan. */
function witnessEnters(ownCards: number): GameState {
    const witness = makeInstance(eternalWitness.id, {
        id: "witness",
        controllerId: "p1",
        ownerId: "p1",
    });
    const graveyard = Array.from({ length: ownCards }, (_, i) =>
        makeInstance(swamp.id, {
            id: `gy${i}`,
            controllerId: "p1",
            ownerId: "p1",
            zone: "graveyard",
        })
    );
    const opponentCard = makeInstance(swamp.id, {
        id: "opp-gy",
        controllerId: "p2",
        ownerId: "p2",
        zone: "graveyard",
    });
    const state = makeState({
        players: [
            makePlayer("p1", { battlefield: [witness], graveyard }),
            makePlayer("p2", { graveyard: [opponentCard] }),
        ],
    });
    emitPermanentEntered(state, {
        id: "witness",
        controllerId: "p1",
        types: ["Creature"],
        card: { id: eternalWitness.id },
    });
    processPendingActionTriggers(state);
    return state;
}

describe("Eternal Witness (CR 603.6a ETB, CR 603.3d target, CR 603.5 'you may')", () => {
    it("targets a card in its controller's graveyard — never the opponent's — and returns it on 'yes'", () => {
        const state = witnessEnters(1);
        expect(state.stack).toHaveLength(1);
        expect(state.stack[0].targets).toEqual([
            { type: "graveyard-card", id: "gy0", playerId: "p1" },
        ]);
        expect(resolveTopOfStack(state)).toBeNull();
        expect(state.pendingChoices![0].kind).toBe("may-pay");
        applyMayPaySubmit(state, { playerId: "p1", accept: true });
        const p1 = state.players[0];
        expect(p1.hand.some((c) => c.id === "gy0")).toBe(true);
        expect(p1.graveyard.some((c) => c.id === "gy0")).toBe(false);
    });

    it("declining leaves the targeted card in the graveyard (CR 603.5)", () => {
        const state = witnessEnters(1);
        expect(resolveTopOfStack(state)).toBeNull();
        applyMayPaySubmit(state, { playerId: "p1", accept: false });
        const p1 = state.players[0];
        expect(p1.graveyard.some((c) => c.id === "gy0")).toBe(true);
        expect(p1.hand.some((c) => c.id === "gy0")).toBe(false);
    });

    // CR 400.3 (issue #1721) — the graveyard is a PUBLIC zone, so both
    // players watched exactly which card left it. Landing it in the hidden
    // hand does not un-reveal it (ADR 0026).
    it("stamps the returned card known to BOTH players, visible through the wire (#1721)", () => {
        const state = witnessEnters(1);
        resolveTopOfStack(state);
        applyMayPaySubmit(state, { playerId: "p1", accept: true });
        const moved = state.players[0].hand.find((c) => c.id === "gy0")!;
        expect([...(moved.knownTo ?? [])].sort()).toEqual(["p1", "p2"]);
        const asP2 = projectPublicState(state, 1, "p2");
        const p1HandAsP2 = asP2.players.find((p) => p.id === "p1")!.hand;
        const visible = p1HandAsP2.filter((c) => c !== null);
        expect(visible).toHaveLength(1);
        expect(visible[0]?.id).toBe("gy0");
        const asP1 = projectPublicState(state, 1, "p1");
        const own = asP1.players
            .find((p) => p.id === "p1")!
            .hand.find((c) => c?.id === "gy0");
        expect(own?.seenByOpponent).toBe(true);
    });

    it("is removed with no card in its controller's graveyard (CR 603.3d)", () => {
        const state = witnessEnters(0);
        expect(state.stack).toHaveLength(0);
        expect(state.pendingChoices ?? []).toHaveLength(0);
    });
});
