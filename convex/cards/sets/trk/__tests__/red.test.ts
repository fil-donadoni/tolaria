// Per-card behavior tests for red cards in
// `convex/cards/sets/trk/red.cards.ts` (split by colour per ADR 0043).
//
// Q, Stacking the Deck (issue #14022) is the tracer for an activated ability
// GRANTED to a card in exile ("That nonland card gains '…'") and activated
// from there (CR 113.6b / 602.2), paid by exiling a card from hand (CR 701.13)
// and ending in a cast of a COPY of the exiled card (CR 707.12). Driven
// through the real trigger scan, the real activation entry points and the real
// stack.

import { describe, expect, it } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../../__tests__/setup.helper";
import { getPlayer, moveCard, resolveTopOfStack } from "../../../../gre/state";
import type { CardInstanceState, GameState } from "../../../../gre/state";
import {
    collectTriggers,
    placeTriggersOnStack,
} from "../../../../gre/triggers";
import { activateAbilityOnState } from "../../../../gre/activation";
import { selectActivationDiscardCostOnState } from "../../../../game";
import { applyPendingChoiceSubmit } from "../../../../gre/pendingChoiceSubmit";
import { projectPublicState } from "../../../../gameProjections";
import { validateEffectScript } from "../../../../gre/effects/validate";
import type { GameEvent } from "../../../types";
import { preloadDefinitions } from "../../../registry";
import { qStackingTheDeck as qFactory } from "../red.cards";

const q = qFactory();
// A new hand-written card is absent from the clean-tree registry.
preloadDefinitions([q]);
const ABILITY = "q-stacking-the-deck-copy";

const BEARS = "ce2d603a-3231-4a8c-bf39-1617586ea870"; // creature {1}{G}
const FOREST = "6f1c8cb0-38eb-408b-94e8-16db83999b3b"; // land
const BOLT = "d573ef03-4730-45aa-93dd-e45ac1dbaf4a"; // instant

function card(cardId: string, id: string, extra = {}): CardInstanceState {
    return makeInstance(cardId, {
        id,
        controllerId: "p1",
        ownerId: "p1",
        ...extra,
    });
}

const ENTERED: GameEvent = {
    type: "PERMANENT_ENTERED",
    instanceId: "q",
    controllerId: "p1",
    cardId: q.id,
    types: ["Creature"],
};

function fireAndResolve(state: GameState): void {
    const triggers = collectTriggers(state, [ENTERED]);
    expect(triggers).toHaveLength(1);
    placeTriggersOnStack(state, triggers);
    resolveTopOfStack(state);
}

/** p1's turn, main phase, priority; `exile` already holds the granted card. */
function activationBoard(opts: {
    activePlayerId?: string;
    hand?: CardInstanceState[];
    exile?: CardInstanceState[];
}): GameState {
    return makeState({
        phase: "PRECOMBAT_MAIN",
        activePlayerId: opts.activePlayerId ?? "p1",
        priorityPlayerId: "p1",
        players: [
            makePlayer("p1", {
                // Two untapped Forests pay the copy's {1}{G}.
                battlefield: [
                    card(FOREST, "forest-1"),
                    card(FOREST, "forest-2"),
                ],
                hand: opts.hand ?? [card(BOLT, "hand-bolt")],
                exile: opts.exile ?? [],
                library: [card(FOREST, "lib-forest")],
            }),
            makePlayer("p2"),
        ],
    });
}

const granted = (id: string, extra = {}) =>
    card(BEARS, id, {
        zone: "exile",
        grantedActivatedAbilities: [
            { sourceCardId: q.id, abilityId: ABILITY, seq: 1 },
        ],
        ...extra,
    });

describe("Q, Stacking the Deck — the enters trigger (CR 611.2c, CR 701.13)", () => {
    it("exiles from the top until a nonland card and grants it the ability while it sits in exile", () => {
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [card(q.id, "q")],
                    // One nonland card: every shuffle order ends the walk on it.
                    library: [
                        card(FOREST, "land-1"),
                        card(FOREST, "land-2"),
                        card(BEARS, "the-hit"),
                        card(FOREST, "land-3"),
                    ],
                }),
                makePlayer("p2"),
            ],
        });
        fireAndResolve(state);
        const p1 = getPlayer(state, "p1");
        const hit = p1.exile.find((c) => c.id === "the-hit");
        expect(hit).toBeDefined();
        expect(hit!.grantedActivatedAbilities).toEqual([
            expect.objectContaining({ sourceCardId: q.id, abilityId: ABILITY }),
        ]);
        // The lands exiled on the way carry nothing (only "that nonland card").
        for (const land of p1.exile.filter((c) => c.id !== "the-hit")) {
            expect(land.grantedActivatedAbilities ?? []).toEqual([]);
        }
        // Everything the walk passed over is in exile; the rest stays put.
        expect(p1.exile.length + p1.library.length).toBe(4);
    });

    it("the grant ends when the card leaves exile (CR 400.7)", () => {
        const state = activationBoard({ exile: [granted("exiled-bears")] });
        const p1 = getPlayer(state, "p1");
        // To hand and back into exile: a new object, with no memory of Q.
        moveCard(p1, "exiled-bears", "exile", "hand", state);
        moveCard(p1, "exiled-bears", "hand", "exile", state);
        const back = p1.exile.find((c) => c.id === "exiled-bears")!;
        expect(back.grantedActivatedAbilities ?? []).toEqual([]);
        expect(() =>
            activateAbilityOnState(state, {
                playerId: "p1",
                cardInstanceId: "exiled-bears",
                abilityId: ABILITY,
            })
        ).toThrow();
    });
});

describe("Q, Stacking the Deck — the granted ability, from exile (CR 113.6b, CR 602.2)", () => {
    it("exiles a card from hand as its cost, then offers a cast of a COPY; the exiled card stays (CR 707.12)", () => {
        const state = activationBoard({ exile: [granted("exiled-bears")] });
        activateAbilityOnState(state, {
            playerId: "p1",
            cardInstanceId: "exiled-bears",
            abilityId: ABILITY,
        });
        // The cost leg is a choice of WHICH hand card: parked, nothing paid yet.
        expect(state.pendingActivation?.discardFilterChoice?.action).toBe(
            "exile"
        );
        expect(getPlayer(state, "p1").hand.map((c) => c.id)).toEqual([
            "hand-bolt",
        ]);
        selectActivationDiscardCostOnState(state, {
            playerId: "p1",
            cardInstanceIds: ["hand-bolt"],
        });
        const p1 = getPlayer(state, "p1");
        expect(p1.hand).toHaveLength(0);
        expect(p1.exile.map((c) => c.id)).toContain("hand-bolt");
        expect(p1.graveyard).toHaveLength(0);
        expect(state.stack).toHaveLength(1);

        resolveTopOfStack(state);
        const offer = state.pendingChoices![0];
        expect(offer.playerId).toBe("p1");
        expect(offer.options!.map((o) => o.id)).toContain("cast");
        // The copy exists only once the offer is accepted (CR 707.12); the
        // original is untouched.
        expect(p1.exile.map((c) => c.id)).toContain("exiled-bears");

        applyPendingChoiceSubmit(state, {
            playerId: "p1",
            stackItemId: offer.stackItemId,
            step: offer.step,
            choiceId: offer.choiceId,
            cardInstanceIds: ["cast"],
        });
        // The copy is a spell on the stack; the exiled card was not the one cast.
        const spell = state.stack.find((s) => s.isCopy === true);
        expect(spell).toBeDefined();
        expect(spell!.card.id).toBe(BEARS);
        expect(spell!.controllerId).toBe("p1");
        expect(p1.exile.map((c) => c.id)).toContain("exiled-bears");
        expect(p1.exile.some((c) => c.id === spell!.id)).toBe(false);

        // Resolving it puts a Grizzly Bears onto the battlefield while the
        // exiled original is still there to be copied again.
        resolveTopOfStack(state);
        expect(p1.battlefield.filter((c) => c.card.id === BEARS)).toHaveLength(
            1
        );
        expect(p1.exile.map((c) => c.id)).toContain("exiled-bears");
    });

    it("declining the offer creates nothing and leaves the card exiled", () => {
        const state = activationBoard({ exile: [granted("exiled-bears")] });
        activateAbilityOnState(state, {
            playerId: "p1",
            cardInstanceId: "exiled-bears",
            abilityId: ABILITY,
        });
        selectActivationDiscardCostOnState(state, {
            playerId: "p1",
            cardInstanceIds: ["hand-bolt"],
        });
        resolveTopOfStack(state);
        const offer = state.pendingChoices![0];
        applyPendingChoiceSubmit(state, {
            playerId: "p1",
            stackItemId: offer.stackItemId,
            step: offer.step,
            choiceId: offer.choiceId,
            cardInstanceIds: ["decline"],
        });
        const p1 = getPlayer(state, "p1");
        expect(state.stack).toHaveLength(0);
        // The cost is paid regardless: the hand card stays exiled.
        expect(p1.exile.map((c) => c.id).sort()).toEqual(
            ["exiled-bears", "hand-bolt"].sort()
        );
    });

    it("is activated only during your turn", () => {
        const state = activationBoard({
            activePlayerId: "p2",
            exile: [granted("exiled-bears")],
        });
        expect(() =>
            activateAbilityOnState(state, {
                playerId: "p1",
                cardInstanceId: "exiled-bears",
                abilityId: ABILITY,
            })
        ).toThrow();
    });

    it("needs a card in hand to exile", () => {
        const state = activationBoard({
            hand: [],
            exile: [granted("exiled-bears")],
        });
        expect(() =>
            activateAbilityOnState(state, {
                playerId: "p1",
                cardInstanceId: "exiled-bears",
                abilityId: ABILITY,
            })
        ).toThrow();
    });

    it("only the card's owner may activate it from exile", () => {
        const state = activationBoard({
            exile: [granted("exiled-bears", { ownerId: "p2" })],
        });
        expect(() =>
            activateAbilityOnState(state, {
                playerId: "p1",
                cardInstanceId: "exiled-bears",
                abilityId: ABILITY,
            })
        ).toThrow();
    });
});

describe("Q, Stacking the Deck — what the clients see (wire format)", () => {
    it("the granted ability survives projectPublicState on the exiled card, for both seats", () => {
        const state = activationBoard({ exile: [granted("exiled-bears")] });
        for (const viewer of ["p1", "p2"]) {
            const projected = projectPublicState(state, 1, viewer);
            const exiled = projected.players[0].exile.find(
                (c) => c.id === "exiled-bears"
            );
            expect(exiled?.grantedActivatedAbilities).toEqual([
                expect.objectContaining({
                    sourceCardId: q.id,
                    abilityId: ABILITY,
                }),
            ]);
        }
    });
});

describe("Q, Stacking the Deck — the definition's Effect Scripts", () => {
    it("validates, trigger and granted template alike", () => {
        const def = qFactory();
        const trigger = def.triggerDescriptors![0];
        expect(
            validateEffectScript({
                id: "q",
                name: "Q",
                effects: [...(trigger.effects ?? [])],
            })
        ).toEqual([]);
        const template = def.grantTemplates![0];
        expect(
            validateEffectScript({
                id: "q-template",
                name: "Q",
                effects: template.effects,
            })
        ).toEqual([]);
    });

    it("a copy of 'this card' is cast from exile only", () => {
        const copyFrom = (source: "graveyard" | "hand") =>
            validateEffectScript({
                id: "x",
                name: "X",
                effects: [
                    {
                        op: "castDuringResolution",
                        player: "controller",
                        card: { thisCard: true },
                        source,
                        asCopy: true,
                    },
                ],
            }).join();
        expect(copyFrom("graveyard")).toContain("asCopy");
        expect(copyFrom("hand")).toContain("asCopy");
    });
});
