// A reflexive triggered ability that reads the card its action discarded
// ("When you discard a card this way, …", CR 603.12): the card's mana value is
// worked out as the ability is created, once as a number its body reads
// (`capture: { value }`) and once as the ceiling on its target
// (`targetManaValueAtMost`). The card is found wherever the discard put it.

import { describe, expect, it } from "vitest";
import { registerTokenDefinition } from "../../cards";
import { withTemporaryDefinition } from "../../cards/registry";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import type { CardDefinition, EffectValue } from "../../cards/types";
import { finalizeTargetSelection } from "../../game";
import { projectPublicState } from "../../gameProjections";
import { activateAbilityOnState } from "../activation";
import { applyPendingChoiceSubmit } from "../pendingChoiceSubmit";
import { compactState, expandState } from "../serialize";
import { resolveTopOfStack, type GameState } from "../state";
import { raiseTriggerTargetSelection } from "../rules";

const SOURCE_ID = "test-14403-outlet";
const ABILITY_ID = "outlet-ability";

const DISCARDED_MANA_VALUE: EffectValue = {
    sum: {
        of: { ref: "$discarded" },
        read: "manaValue",
        zone: "discarded",
        player: "controller",
    },
};

/** "{T}: Discard a card. When you discard a nonland card this way, destroy
 *  target creature an opponent controls with mana value less than or equal to
 *  the mana value of the discarded card and you gain that much life." */
const OUTLET: CardDefinition = {
    id: SOURCE_ID,
    name: "Discard Outlet",
    rarity: "common",
    manaCost: { X: 1 },
    types: ["Artifact"],
    activatedAbilities: [
        {
            id: ABILITY_ID,
            cost: { tap: true },
            useStack: true,
            oracleText: "Discard a card. When you discard a nonland card …",
            effects: [
                {
                    op: "choice",
                    kind: "choose-hand-card",
                    player: "controller",
                    zone: "hand",
                    count: { min: 0, max: 1 },
                    prompt: "Discard a card.",
                    bind: "$discarded",
                },
                {
                    op: "discard",
                    player: "controller",
                    cards: { ref: "$discarded" },
                },
                {
                    op: "if",
                    predicate: {
                        picksMatchFilter: { ref: "$discarded" },
                        player: "controller",
                        filter: { excludeType: "Land" },
                        zone: "discarded",
                    },
                    then: [
                        {
                            op: "reflexiveTrigger",
                            oracleText: "When you discard a nonland card …",
                            capture: {
                                $manaValue: { value: DISCARDED_MANA_VALUE },
                            },
                            targetManaValueAtMost: DISCARDED_MANA_VALUE,
                            targetRequirement: {
                                type: "Creature",
                                count: 1,
                                controller: "opponent",
                            },
                            effects: [
                                { op: "destroy", target: { target: 0 } },
                                {
                                    op: "gainLife",
                                    player: "controller",
                                    amount: { ref: "$manaValue" },
                                },
                            ],
                        },
                    ],
                },
            ],
        },
    ],
};

const card = (id: string, over: Partial<CardDefinition>) => {
    registerTokenDefinition({
        id,
        name: id,
        rarity: "common",
        types: ["Creature"],
        power: 1,
        toughness: 1,
        ...over,
    });
    return id;
};
const THREE = card("test-14403-mv3", { manaCost: { X: 2, B: 1 } });
const FOUR = card("test-14403-mv4", { manaCost: { X: 3, B: 1 } });
const LAND = card("test-14403-land", {
    types: ["Land"],
    power: undefined,
    toughness: undefined,
});
const MADNESS = card("test-14403-madness", {
    manaCost: { X: 2, B: 1 },
    madness: { X: 1 },
});

/** Activates the outlet, discards `inHand` (or nothing), and stops as the
 *  reflexive ability, if any, asks for its target. */
function discard(inHand: string, pick = true): GameState {
    const theirs = (def: string, id: string) =>
        makeInstance(def, { id, controllerId: "p2", ownerId: "p2" });
    const state = makeState({
        players: [
            makePlayer("p1", {
                battlefield: [
                    makeInstance(SOURCE_ID, { id: "out", controllerId: "p1" }),
                ],
                hand: [
                    makeInstance(inHand, {
                        id: "held",
                        controllerId: "p1",
                        ownerId: "p1",
                        zone: "hand",
                    }),
                ],
            }),
            makePlayer("p2", {
                battlefield: [
                    theirs(THREE, "small"),
                    theirs(THREE, "other"),
                    theirs(FOUR, "big"),
                ],
            }),
        ],
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        phase: "PRECOMBAT_MAIN",
    });
    activateAbilityOnState(state, {
        playerId: "p1",
        cardInstanceId: "out",
        abilityId: ABILITY_ID,
    });
    resolveTopOfStack(state);
    const head = state.pendingChoices![0]!;
    applyPendingChoiceSubmit(state, {
        playerId: "p1",
        stackItemId: head.stackItemId,
        step: head.step,
        choiceId: head.choiceId,
        cardInstanceIds: pick ? ["held"] : [],
    });
    raiseTriggerTargetSelection(state);
    return state;
}

function aimAt(state: GameState, id: string): void {
    state.pendingTarget!.selected = [{ type: "permanent", id } as never];
    finalizeTargetSelection(
        state,
        state.pendingTarget!,
        state.pendingTarget!.playerId
    );
}

const run = (test: () => void) => withTemporaryDefinition(OUTLET, test);

describe("a reflexive ability reading the discarded card (CR 603.12, CR 701.9a)", () => {
    it("caps its target by the card's mana value, and the client reads a number (CR 202.3)", () => {
        run(() => {
            const state = discard(THREE);
            expect(state.pendingTarget?.mvFilter).toEqual({ max: 3 });
            expect(
                projectPublicState(state, 1, "p1").pendingTarget?.mvFilter
            ).toEqual({ max: 3 });
        });
    });

    it("keeps the number it was created with, whatever becomes of the card (CR 608.2h)", () => {
        run(() => {
            const state = discard(THREE);
            aimAt(state, "small");
            state.players[0]!.graveyard = [];
            const saved = expandState(compactState(state));
            resolveTopOfStack(saved);
            expect(saved.players[1]!.battlefield.map((c) => c.id)).toEqual([
                "other",
                "big",
            ]);
            expect(saved.players[0]!.life).toBe(23);
        });
    });

    it("finds a card a replacement sent to exile instead: it was discarded (CR 702.35a)", () => {
        run(() => {
            const state = discard(MADNESS);
            expect(state.players[0]!.exile.map((c) => c.id)).toEqual(["held"]);
            const reflexive = state.stack.find((s) => s.reflexiveTrigger);
            expect(reflexive?.inlineTargetRequirement?.mvFilter).toEqual({
                max: 3,
            });
        });
    });

    it.each([
        ["a land, which the class excludes", LAND, true],
        ["no card at all", THREE, false],
    ])("does not trigger on %s", (_name, held, pick) => {
        run(() => {
            const state = discard(held, pick);
            expect(state.stack).toEqual([]);
            expect(state.pendingTarget).toBeUndefined();
        });
    });
});
