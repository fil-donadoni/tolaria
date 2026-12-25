// "You may cast that card by discarding a card rather than paying its mana
// cost" (CR 608.2g, CR 118.9): the discard is an alternative cost, chosen from
// the caster's hand after the targets (CR 601.2c, 601.2h).

import { describe, expect, it } from "vitest";
import { getCardByName, registerTokenDefinition } from "../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import type { CardDefinition, EffectOp } from "../../cards/types";
import { validateEffectScript } from "../effects/validate";
import { applyPendingChoiceSubmit } from "../pendingChoiceSubmit";
import { resolveTopOfStack } from "../state";
import type { CardInstanceState, GameState } from "../state";

const define = (
    id: string,
    def: Omit<CardDefinition, "id" | "name" | "rarity">
): string => {
    registerTokenDefinition({
        id,
        name: id,
        rarity: "common",
        ...def,
    } as CardDefinition);
    return id;
};

const WALK = define("test-cdr-discard-walk", {
    types: ["Sorcery"],
    manaCost: { R: 1 },
    effects: [
        {
            op: "castDuringResolution",
            fromTopOfLibrary: true,
            player: "controller",
            alternativeDiscard: 1,
            resultBind: "$cast",
        },
        {
            op: "if",
            predicate: { binding: "$cast" },
            then: [{ op: "gainLife", player: "controller", amount: 1 }],
            else: [{ op: "gainLife", player: "controller", amount: 5 }],
        },
    ],
});
/** Far beyond the caster's (absent) mana: only the discard can pay for it. */
const EXPENSIVE = define("test-cdr-discard-expensive", {
    types: ["Creature"],
    manaCost: { generic: 9, R: 1 },
    power: 9,
    toughness: 9,
});
const X_SPELL = define("test-cdr-discard-x", {
    types: ["Sorcery"],
    manaCost: { X: "X", R: 1 },
    effects: [{ op: "draw", player: "controller", count: 1 }],
});
const BOLT = define("test-cdr-discard-bolt", {
    types: ["Instant"],
    manaCost: { R: 1 },
    targetRequirement: { type: "Creature", count: 1 },
    effects: [{ op: "destroy", target: { target: 0 } }],
});
const TAX = define("test-cdr-discard-tax", {
    types: ["Artifact"],
    staticEffects: [
        {
            kind: "cost-modifier",
            appliesToSpell: () => true,
            costIncrease: { generic: 1 },
        },
    ],
} as unknown as Omit<CardDefinition, "id" | "name" | "rarity">);

const own = (id: string, name: string, zone: CardInstanceState["zone"]) =>
    makeInstance(name, {
        id,
        zone,
        controllerId: "p1",
        ownerId: "p1",
    });

function offered(
    topId: string,
    handSize: number,
    opts: { mine?: CardInstanceState[]; theirs?: CardInstanceState[] } = {}
): GameState {
    const land = getCardByName("Swamp").id;
    const state = makeState({
        players: [
            makePlayer("p1", {
                battlefield: opts.mine ?? [],
                hand: Array.from({ length: handSize }, (_, i) =>
                    own(`hand-${i}`, land, "hand")
                ),
                library: [own("top", topId, "library")],
            }),
            makePlayer("p2", { battlefield: opts.theirs ?? [] }),
        ],
    });
    pushSpell(state, WALK, "p1");
    resolveTopOfStack(state);
    return state;
}

function submit(state: GameState, ...ids: string[]): void {
    const head = state.pendingChoices![0];
    applyPendingChoiceSubmit(state, {
        playerId: head.playerId,
        stackItemId: head.stackItemId,
        step: head.step,
        choiceId: head.choiceId,
        cardInstanceIds: ids,
    });
}

const optionIds = (state: GameState) =>
    state.pendingChoices?.[0]?.options?.map((o) => o.id);

describe("cast during resolution by discarding a card (CR 118.9)", () => {
    it("casts it for the chosen discard and no mana", () => {
        const state = offered(EXPENSIVE, 2);
        expect(optionIds(state)).toContain("cast");
        submit(state, "cast");
        const pick = state.pendingChoices![0];
        expect(pick.kind).toBe("choose-hand-card");
        submit(state, "hand-1");
        const [p1] = state.players;
        expect(p1.hand.map((c) => c.id)).toEqual(["hand-0"]);
        expect(p1.graveyard.map((c) => c.id)).toContain("hand-1");
        expect(state.stack.some((s) => s.id === "top")).toBe(true);
        expect(p1.life).toBe(21);
    });

    it("a hand of exactly one card is no choice (it is discarded)", () => {
        const state = offered(EXPENSIVE, 1);
        submit(state, "cast");
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(state.players[0].hand).toHaveLength(0);
        expect(state.stack.some((s) => s.id === "top")).toBe(true);
    });

    it("an empty hand cannot pay it: no cast is offered (CR 601.2h)", () => {
        const state = offered(EXPENSIVE, 0);
        expect(optionIds(state)).not.toContain("cast");
    });

    it("declining discards nothing and leaves the card in exile", () => {
        const state = offered(EXPENSIVE, 2);
        submit(state, "decline");
        const [p1] = state.players;
        expect(p1.hand).toHaveLength(2);
        expect(p1.exile.map((c) => c.id)).toEqual(["top"]);
        expect(p1.life).toBe(25);
    });

    it("X is 0 and never asked (CR 107.3b)", () => {
        const state = offered(X_SPELL, 1);
        submit(state, "cast");
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(state.stack.find((s) => s.id === "top")?.chosenX ?? 0).toBe(0);
    });

    it("targets are announced before the discard (CR 601.2c, 601.2h)", () => {
        const bear = makeInstance(getCardByName("Grizzly Bears").id, {
            id: "bear",
            controllerId: "p2",
            ownerId: "p2",
        });
        const state = offered(BOLT, 2, { theirs: [bear] });
        submit(state, "cast");
        expect(state.pendingChoices![0].candidateIds).toEqual(["bear"]);
        submit(state, "bear");
        expect(state.pendingChoices![0].kind).toBe("choose-hand-card");
        expect(state.players[0].hand).toHaveLength(2);
        submit(state, "hand-0");
        expect(
            state.stack.find((s) => s.id === "top")?.targets?.map((t) => t.id)
        ).toEqual(["bear"]);
    });

    it("a cost increase still applies to it (CR 118.9d)", () => {
        const taxed = offered(EXPENSIVE, 1, {
            mine: [own("tax", TAX, "battlefield")],
        });
        expect(optionIds(taxed)).not.toContain("cast");
    });

    it("is one payment only: the validator refuses a second one (CR 118.9a)", () => {
        const errors = (extra: object) =>
            validateEffectScript({
                id: "t-cdr-discard",
                name: "t-cdr-discard",
                effects: [
                    {
                        op: "castDuringResolution",
                        fromTopOfLibrary: true,
                        player: "controller",
                        alternativeDiscard: 1,
                        ...extra,
                    },
                ] as unknown as EffectOp[],
            }).length;
        expect(errors({})).toBe(0);
        expect(errors({ alternativeDiscard: 0 })).toBeGreaterThan(0);
        expect(errors({ free: true })).toBeGreaterThan(0);
        expect(errors({ alternativeCost: { R: 1 } })).toBeGreaterThan(0);
        expect(errors({ includesLand: true })).toBeGreaterThan(0);
    });

    it("either half of a split card can be cast for the discard (CR 709.3)", () => {
        const state = offered(getCardByName("Life // Death").id, 1);
        const faces = optionIds(state)!.filter((id) => id !== "decline");
        expect(faces.length).toBeGreaterThan(0);
        submit(state, faces[0]);
        expect(state.players[0].hand).toHaveLength(0);
        expect(state.stack.some((s) => s.id === "top")).toBe(true);
    });
});
