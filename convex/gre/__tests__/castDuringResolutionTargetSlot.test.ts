// `castDuringResolution` over an announced graveyard card — the `{ target: n }`
// card selector (CR 115.1). "When this creature enters, you may cast target
// instant card from your graveyard without paying its mana cost. If that spell
// would be put into your graveyard, exile it instead.": the target is chosen as
// the ability is put on the stack, and the cast happens during its resolution
// or never (CR 608.2g), its mana cost waived (CR 118.9), the spell exiled as it
// leaves the stack (CR 614.1a).
import { describe, expect, it } from "vitest";
import { registerTokenDefinition } from "../../cards";
import type { EffectOp } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { resolveTopOfStack, type GameState } from "../state";
import { applyPendingChoiceSubmit } from "../pendingChoiceSubmit";
import { validateEffectScript } from "../effects/validate";
import { projectPublicState } from "../../gameProjections";

/** The graveyard card the ability offers: a sorcery that gains 3 life. */
const RECAST_ID = "test-cdr-slot-recast";
registerTokenDefinition({
    id: RECAST_ID,
    name: RECAST_ID,
    rarity: "common",
    manaCost: { R: 1 },
    types: ["Sorcery"],
    effects: [{ op: "gainLife", player: "controller", amount: 3 }],
});

const OFFER: EffectOp = {
    op: "castDuringResolution",
    card: { target: 0 },
    player: "controller",
    source: "graveyard",
    free: true,
    exilesOnResolve: true,
};

const RESOLVER_ID = "test-cdr-slot-resolver";
registerTokenDefinition({
    id: RESOLVER_ID,
    name: RESOLVER_ID,
    rarity: "common",
    manaCost: { U: 1 },
    types: ["Sorcery"],
    targetRequirement: {
        type: "Sorcery",
        count: 1,
        zone: "graveyard",
        controller: "you",
    },
    effects: [OFFER],
});

function position(): GameState {
    return makeState({
        players: [
            makePlayer("p1", {
                life: 10,
                graveyard: [
                    makeInstance(RECAST_ID, {
                        id: "recast",
                        controllerId: "p1",
                        ownerId: "p1",
                        zone: "graveyard",
                    }),
                ],
            }),
            makePlayer("p2"),
        ],
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        phase: "PRECOMBAT_MAIN",
    });
}

function announce(state: GameState): void {
    pushSpell(state, RESOLVER_ID, "p1", [
        { type: "graveyard-card", id: "recast", playerId: "p1" },
    ]);
}

describe("castDuringResolution — an announced graveyard card (CR 608.2g, CR 115.1)", () => {
    it("offers the targeted card and casts it from the graveyard for free, exiled as it resolves (CR 118.9, CR 614.1a)", () => {
        const state = position();
        announce(state);
        expect(resolveTopOfStack(state)).toBeNull();

        const offer = state.pendingChoices![0];
        expect(offer.kind).toBe("option-pick");
        expect(offer.playerId).toBe("p1");
        expect(offer.options?.map((o) => o.id)).toEqual(["cast", "decline"]);
        // The Cast/Decline survives the projection the caster's client reads.
        const projected = projectPublicState(state, 1, "p1");
        expect(
            projected.pendingChoices?.[0]?.options?.map((o) => o.id)
        ).toEqual(["cast", "decline"]);

        applyPendingChoiceSubmit(state, {
            playerId: "p1",
            stackItemId: offer.stackItemId,
            step: offer.step,
            choiceId: offer.choiceId,
            cardInstanceIds: ["cast"],
        });
        const onStack = state.stack.find((s) => s.id === "recast");
        expect(onStack).toBeDefined();
        expect(onStack!.castFromZone).toBe("graveyard");
        expect(onStack!.exileOnResolve).toBe(true);
        expect(state.players[0].graveyard.some((c) => c.id === "recast")).toBe(
            false
        );

        resolveTopOfStack(state);
        expect(state.players[0].life).toBe(13);
        expect(state.players[0].exile.some((c) => c.id === "recast")).toBe(
            true
        );
        expect(state.players[0].graveyard.some((c) => c.id === "recast")).toBe(
            false
        );
    });

    it("a declined offer leaves the card in the graveyard", () => {
        const state = position();
        announce(state);
        resolveTopOfStack(state);
        const offer = state.pendingChoices![0];
        applyPendingChoiceSubmit(state, {
            playerId: "p1",
            stackItemId: offer.stackItemId,
            step: offer.step,
            choiceId: offer.choiceId,
            cardInstanceIds: ["decline"],
        });
        expect(state.stack.some((s) => s.id === "recast")).toBe(false);
        expect(state.players[0].graveyard.some((c) => c.id === "recast")).toBe(
            true
        );
    });

    it("a target that left the graveyard is offered nothing (CR 608.2b)", () => {
        const state = position();
        announce(state);
        const [card] = state.players[0].graveyard.splice(0, 1);
        state.players[0].hand.push({ ...card!, zone: "hand" });
        resolveTopOfStack(state);
        expect(state.pendingChoices ?? []).toEqual([]);
        expect(state.stack.some((s) => s.id === "recast")).toBe(false);
        expect(state.players[0].hand.some((c) => c.id === "recast")).toBe(true);
    });
});

describe("castDuringResolution — the target selector's validator (CR 115.1)", () => {
    const errorsOf = (op: EffectOp) =>
        validateEffectScript({
            id: "probe",
            name: "probe",
            effects: [op],
        } as never);

    it("accepts a target slot cast from the graveyard", () => {
        expect(errorsOf(OFFER)).toEqual([]);
    });
    it("refuses a target slot cast from another zone, or with anyNumber / asCopy", () => {
        expect(errorsOf({ ...OFFER, source: "exile" }).join()).toContain(
            'a target "card" requires source "graveyard"'
        );
        expect(
            errorsOf({ ...OFFER, anyNumber: true } as EffectOp).join()
        ).toContain('a target "card" requires source "graveyard"');
        expect(
            errorsOf({ ...OFFER, asCopy: true } as EffectOp).join()
        ).toContain('a target "card" requires source "graveyard"');
    });
});
