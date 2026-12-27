// A pick capped by TOTAL mana value (CR 202.3): "Return up to two creature
// cards with total mana value 4 or less from your graveyard to the
// battlefield." The `choice` Op's `maxTotalManaValue` narrows the pool to the
// cards that fit, sizes the pick by the cheapest ones (CR 609.3), rides the
// PendingChoice through the projection, and the submit validator refuses a
// pick summing past the cap.
import { describe, expect, it } from "vitest";
import { registerTokenDefinition } from "../../cards";
import type { EffectOp } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { resolveTopOfStack, type CardInstanceState } from "../state";
import { applyPendingChoiceSubmit } from "../pendingChoiceSubmit";
import { validateEffectScript } from "../effects/validate";
import { projectPublicState } from "../../gameProjections";

function validate(effects: EffectOp[]): string {
    return validateEffectScript({
        id: "t",
        name: "Test",
        effects,
    } as never).join("\n");
}

function creature(id: string, generic: number): void {
    registerTokenDefinition({
        id,
        name: id,
        rarity: "common",
        manaCost: { X: generic - 1, B: 1 },
        types: ["Creature"],
        power: 1,
        toughness: 1,
    });
}
creature("test-tmv-one", 1);
creature("test-tmv-two", 2);
creature("test-tmv-three", 3);
creature("test-tmv-five", 5);

const RETURN_CAPPED: EffectOp[] = [
    {
        op: "choice",
        kind: "choose-graveyard-card",
        player: "controller",
        zone: "graveyard",
        filter: { type: "Creature" },
        maxTotalManaValue: 4,
        count: { min: 0, max: 2 },
        prompt: "Return up to two creature cards with total mana value 4 or less from your graveyard to the battlefield.",
        bind: "$picked",
    },
    {
        op: "moveZone",
        cards: { ref: "$picked" },
        player: "controller",
        from: "graveyard",
        to: "battlefield",
    },
];

registerTokenDefinition({
    id: "test-tmv-return",
    name: "test-tmv-return",
    rarity: "common",
    manaCost: { B: 1 },
    types: ["Sorcery"],
    effects: RETURN_CAPPED,
});

function inYard(cardId: string, id: string): CardInstanceState {
    return makeInstance(cardId, {
        id,
        controllerId: "p1",
        ownerId: "p1",
        zone: "graveyard",
    });
}

function raise(yard: [string, string][]) {
    const state = makeState({
        players: [
            makePlayer("p1", {
                graveyard: yard.map(([card, id]) => inYard(card, id)),
            }),
            makePlayer("p2"),
        ],
    });
    pushSpell(state, "test-tmv-return", "p1");
    resolveTopOfStack(state);
    return { state, head: state.pendingChoices?.[0] };
}

function submit(state: ReturnType<typeof raise>["state"], ids: string[]): void {
    const head = state.pendingChoices![0]!;
    applyPendingChoiceSubmit(state, {
        playerId: "p1",
        stackItemId: head.stackItemId,
        step: head.step,
        choiceId: head.choiceId,
        cardInstanceIds: ids,
    });
}

const YARD: [string, string][] = [
    ["test-tmv-one", "one"],
    ["test-tmv-three", "three"],
    ["test-tmv-two", "two"],
    ["test-tmv-five", "five"],
];

describe("a pick capped by total mana value (CR 202.3)", () => {
    it("validates the capped script", () => {
        expect(validate(RETURN_CAPPED)).toBe("");
    });

    it("refuses the cap off the graveyard, and a cap that is not a positive integer", () => {
        const [pick, move] = RETURN_CAPPED as [
            Extract<EffectOp, { op: "choice" }>,
            EffectOp,
        ];
        const onBattlefield = {
            ...pick,
            kind: "choose-permanents" as const,
            zone: "battlefield" as const,
        };
        expect(validate([onBattlefield, move])).toMatch(/maxTotalManaValue/);
        expect(validate([{ ...pick, maxTotalManaValue: 0 }, move])).toMatch(
            /maxTotalManaValue/
        );
        expect(validate([{ ...pick, count: 2 }, move])).toMatch(
            /maxTotalManaValue/
        );
        expect(validate([{ ...pick, allControllers: true }, move])).toMatch(
            /maxTotalManaValue/
        );
    });

    it("CR 202.3 — a card over the cap alone is never a candidate; the cap rides the projection", () => {
        const { state, head } = raise(YARD);
        expect(head?.candidateIds).toEqual(["one", "three", "two"]);
        expect(head?.maxTotalManaValue).toBe(4);
        expect(head?.count).toEqual({ min: 0, max: 2 });
        const projected = projectPublicState(state, 1, "p1");
        expect(projected.pendingChoices?.[0]?.maxTotalManaValue).toBe(4);
    });

    it("CR 609.3 — the ceiling is how many of the cheapest cards fit together", () => {
        const { head } = raise([
            ["test-tmv-three", "a"],
            ["test-tmv-three", "b"],
        ]);
        expect(head?.count).toEqual({ min: 0, max: 1 });
    });

    it("CR 202.3 — a pick summing past the cap is refused", () => {
        const { state } = raise(YARD);
        expect(() => submit(state, ["three", "two"])).toThrow(
            /total mana value/
        );
    });

    it("CR 202.3 — a pick within the cap returns both cards to the battlefield", () => {
        const { state } = raise(YARD);
        submit(state, ["one", "three"]);
        const battlefield = state.players[0]!.battlefield.map((c) => c.id);
        expect(battlefield).toEqual(expect.arrayContaining(["one", "three"]));
        expect(state.players[0]!.graveyard.map((c) => c.id)).not.toContain(
            "three"
        );
    });
});
