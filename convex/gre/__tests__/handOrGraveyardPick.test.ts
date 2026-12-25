// One pick over two of the controller's zones at once (CR 400.1 — each player
// has their own hand and graveyard): "You may put a Bird creature card from
// your hand or graveyard onto the battlefield with a finality counter on it."
// The `choice` Op picks from `zone: "hand-or-graveyard"` and the `cards`-shape
// `moveZone` puts the pick onto the battlefield from whichever zone holds it,
// with the counter it enters with (CR 122.6) on either path.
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
import { eligibleZonePickCards } from "../zonePickEligibility";

const BIRD_ID = "test-hog-bird";
const BEAR_ID = "test-hog-bear";

registerTokenDefinition({
    id: BIRD_ID,
    name: BIRD_ID,
    rarity: "common",
    manaCost: { W: 1 },
    types: ["Creature"],
    subtypes: ["Bird"],
    power: 1,
    toughness: 1,
});
registerTokenDefinition({
    id: BEAR_ID,
    name: BEAR_ID,
    rarity: "common",
    manaCost: { G: 1 },
    types: ["Creature"],
    subtypes: ["Bear"],
    power: 2,
    toughness: 2,
});

const PUT_BIRD: EffectOp[] = [
    {
        op: "choice",
        kind: "choose-graveyard-card",
        player: "controller",
        zone: "hand-or-graveyard",
        filter: { type: "Creature", subtype: "Bird" },
        count: { min: 0, max: 1 },
        prompt: "You may put a Bird creature card from your hand or graveyard onto the battlefield with a finality counter on it.",
        bind: "$picked",
    },
    {
        op: "moveZone",
        cards: { ref: "$picked" },
        player: "controller",
        from: "hand-or-graveyard",
        to: "battlefield",
        entersWithCounters: { finality: 1 },
    },
];

registerTokenDefinition({
    id: "test-hog-put-bird",
    name: "test-hog-put-bird",
    rarity: "common",
    manaCost: { W: 1 },
    types: ["Sorcery"],
    effects: PUT_BIRD,
});

function inZone(
    cardId: string,
    id: string,
    zone: "hand" | "graveyard"
): CardInstanceState {
    return makeInstance(cardId, {
        id,
        controllerId: "p1",
        ownerId: "p1",
        zone,
    });
}

function raise() {
    const handBird = inZone(BIRD_ID, "hand-bird", "hand");
    const handBear = inZone(BEAR_ID, "hand-bear", "hand");
    const yardBird = inZone(BIRD_ID, "yard-bird", "graveyard");
    const yardBear = inZone(BEAR_ID, "yard-bear", "graveyard");
    const state = makeState({
        players: [
            makePlayer("p1", {
                hand: [handBird, handBear],
                graveyard: [yardBird, yardBear],
            }),
            makePlayer("p2"),
        ],
    });
    pushSpell(state, "test-hog-put-bird", "p1");
    resolveTopOfStack(state);
    return { state, head: state.pendingChoices![0]! };
}

/** The fixture's own cards in a zone — the resolved spell lands beside them. */
function ids(zone: readonly CardInstanceState[]): string[] {
    return zone.map((c) => c.id).filter((id) => /^(hand|yard)-/.test(id));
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

describe("a pick from your hand or graveyard (CR 400.1)", () => {
    it("raises one pick over both zones, narrowed by the filter, visible after projection", () => {
        const { state, head } = raise();
        expect(head.zone).toBe("hand-or-graveyard");
        expect(head.candidateIds).toEqual(["hand-bird", "yard-bird"]);
        expect(eligibleZonePickCards(state, head).map((c) => c.id)).toEqual([
            "hand-bird",
            "yard-bird",
        ]);
        const projected = projectPublicState(state, 1, "p1");
        expect(projected.pendingChoices?.[0]?.zone).toBe("hand-or-graveyard");
        expect(projected.pendingChoices?.[0]?.candidateIds).toEqual([
            "hand-bird",
            "yard-bird",
        ]);
    });

    it("puts a card picked from the hand onto the battlefield with its entry counter (CR 122.6)", () => {
        const { state } = raise();
        submit(state, ["hand-bird"]);
        const p1 = state.players[0]!;
        expect(p1.hand.map((c) => c.id)).toEqual(["hand-bear"]);
        const entered = p1.battlefield.find((c) => c.id === "hand-bird");
        expect(entered?.counters?.finality).toBe(1);
        const projected = projectPublicState(state, 1, "p2");
        expect(
            projected.players[0]!.battlefield.find((c) => c.id === "hand-bird")
                ?.counters?.finality
        ).toBe(1);
    });

    it("puts a card picked from the graveyard onto the battlefield with its entry counter (CR 122.6)", () => {
        const { state } = raise();
        submit(state, ["yard-bird"]);
        const p1 = state.players[0]!;
        expect(ids(p1.graveyard)).toEqual(["yard-bear"]);
        expect(p1.hand.map((c) => c.id)).toEqual(["hand-bird", "hand-bear"]);
        const entered = p1.battlefield.find((c) => c.id === "yard-bird");
        expect(entered?.counters?.finality).toBe(1);
    });

    it("declining picks nothing and moves nothing (CR 608.2d)", () => {
        const { state } = raise();
        submit(state, []);
        expect(state.players[0]!.battlefield).toEqual([]);
        expect(ids(state.players[0]!.hand)).toEqual(["hand-bird", "hand-bear"]);
        expect(ids(state.players[0]!.graveyard)).toEqual([
            "yard-bird",
            "yard-bear",
        ]);
    });

    it("refuses a card outside the filtered pool, in either zone", () => {
        for (const id of ["hand-bear", "yard-bear"]) {
            const { state } = raise();
            expect(() => submit(state, [id])).toThrow();
        }
    });
});

describe("hand-or-graveyard Effect Script shape (CR 400.1)", () => {
    const script = (effects: unknown[]) =>
        validateEffectScript({
            id: "t",
            name: "Test",
            effects,
        } as never).join("\n");

    it("validates the pick and the move", () => {
        expect(script(PUT_BIRD)).toBe("");
    });

    it("pairs the two-zone pool with choose-graveyard-card only", () => {
        expect(
            script([{ ...PUT_BIRD[0], kind: "choose-hand-card" }, PUT_BIRD[1]])
        ).toMatch(/hand-or-graveyard/);
    });

    it("moves a two-zone pick onto the battlefield only", () => {
        expect(script([PUT_BIRD[0], { ...PUT_BIRD[1], to: "exile" }])).toMatch(
            /hand-or-graveyard/
        );
    });

    it("gives the hand entry its counters too (CR 122.6)", () => {
        expect(
            script([
                {
                    ...PUT_BIRD[0],
                    kind: "choose-hand-card",
                    zone: "hand",
                },
                { ...PUT_BIRD[1], from: "hand" },
            ])
        ).toBe("");
    });
});
