// "The amount of mana spent to cast her" as an effect value (CR 400.7d, issue
// #14010): an enters trigger reads the record the cast payment left on the
// permanent the spell became. Driven end to end — payment seam, stack item,
// resolution, trigger, projection — because each hop can drop the record.
import { describe, expect, it } from "vitest";
import { registerTokenDefinition } from "../../cards";
import { expandDefinition } from "../../cards/registry";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { clone } from "../../cards/sets/lea/blue.cards";
import { getCardByName } from "../../cards";
import type { CardDefinition } from "../../cards/types";
import { compileCard } from "../../oracle/compile";
import { oracleCard } from "../../oracle/__tests__/oracle.fixture";
import { payCastManaCost } from "../../game";
import { projectPublicState } from "../../gameProjections";
import { validateEffectScript } from "../effects/validate";
import { getEffectivePower } from "../layers";
import { applyPendingChoiceSubmit } from "../pendingChoiceSubmit";
import { raiseTriggerTargetSelection } from "../rules";
import { compactState, expandState } from "../serialize";
import {
    normalizeManaCost,
    processPendingActionTriggers,
    putReanimatedSetOnBattlefield,
    removeFromZone,
    removePermanentTo,
    resolveTopOfStack,
    type CardInstanceState,
    type GameState,
    type StackItem,
} from "../state";

const EARTHBENDER_ID = "test-14010-mana-spent-earthbender";

function earthbender(): CardDefinition {
    const outcome = compileCard(
        oracleCard({
            name: "Toph, Greatest Earthbender",
            manaCost: "{2}{R}{G}",
            typeLine: "Legendary Creature — Human Warrior Ally",
            oracleText:
                "When Toph enters, earthbend X, where X is the amount of mana spent to cast her.\nLand creatures you control have double strike.",
            power: "3",
            toughness: "3",
        })
    );
    if (outcome.state === "unparsed")
        throw new Error(JSON.stringify(outcome.gaps));
    return expandDefinition({
        ...outcome.definition,
        id: EARTHBENDER_ID,
        rarity: "rare",
    });
}
registerTokenDefinition(earthbender());

const forest = () => getCardByName("Forest");

function board(
    hand: CardInstanceState[],
    extra: CardInstanceState[] = []
): GameState {
    return makeState({
        players: [
            makePlayer("p1", {
                hand,
                battlefield: [
                    makeInstance(forest().id, {
                        id: "land",
                        controllerId: "p1",
                        ownerId: "p1",
                    }),
                    ...extra,
                ],
            }),
            makePlayer("p2"),
        ],
        activePlayerId: "p1",
        priorityPlayerId: "p1",
    });
}

function inHand(cardId: string, id = "subject"): CardInstanceState {
    return makeInstance(cardId, {
        id,
        controllerId: "p1",
        ownerId: "p1",
        zone: "hand",
    });
}

/** Pays `def`'s printed cost through the shared cast payment seam and puts the
 *  spell on the stack with what the payment recorded. */
function castFromHand(state: GameState, def: CardDefinition): void {
    const player = state.players[0];
    const payment = payCastManaCost(
        state,
        player,
        normalizeManaCost(def.manaCost!),
        def,
        [],
        "subject"
    );
    const card = removeFromZone(state, player, "subject", "hand", player.id);
    state.stack.push({
        ...card,
        castById: "p1",
        ...(payment.notedManaSpent
            ? { notedManaSpent: payment.notedManaSpent }
            : {}),
    } as StackItem);
}

/** Puts the waiting enters trigger on the stack, targets the one land and
 *  resolves it. */
function resolveEntersTrigger(state: GameState): void {
    processPendingActionTriggers(state);
    raiseTriggerTargetSelection(state);
    expect(state.stack).toHaveLength(1);
    expect(state.stack[0].targets).toEqual([{ type: "permanent", id: "land" }]);
    resolveTopOfStack(state);
}

function land(state: GameState): CardInstanceState {
    return state.players[0].battlefield.find((c) => c.id === "land")!;
}

describe("the amount of mana spent to cast the source (CR 400.7d)", () => {
    it("counts every mana spent, colourless included, and projects the earthbent land", () => {
        const state = board([inHand(EARTHBENDER_ID)]);
        Object.assign(state.players[0].manaPool, { R: 1, G: 1, C: 2 });
        castFromHand(state, earthbender());
        resolveTopOfStack(state);
        resolveEntersTrigger(state);

        expect(land(state).counters?.["+1/+1"]).toBe(4);
        const wire = projectPublicState(state, 1, "p2");
        const seen = wire.players[0].battlefield.find((c) => c.id === "land")!;
        expect(getEffectivePower(wire, seen)).toBe(4);
        expect(seen.types).toEqual(
            expect.arrayContaining(["Land", "Creature"])
        );
        // CR 205.2b — "Land creatures you control have double strike".
        expect(seen.staticAbilities).toContain("double strike");
        const self = wire.players[0].battlefield.find(
            (c) => c.id === "subject"
        )!;
        expect(self.staticAbilities ?? []).not.toContain("double strike");
    });

    it("counts restricted mana that paid the cost (CR 106.6)", () => {
        const state = board([inHand(EARTHBENDER_ID)]);
        Object.assign(state.players[0].manaPool, { R: 1, C: 2 });
        state.players[0].restrictedMana = [
            { color: "G", amount: 1, restriction: "creature-spell" },
        ];
        castFromHand(state, earthbender());
        expect(state.stack[0].notedManaSpent).toEqual({ R: 1, G: 1, C: 2 });
        resolveTopOfStack(state);
        resolveEntersTrigger(state);
        expect(land(state).counters?.["+1/+1"]).toBe(4);
    });

    it("survives a save between the entry and the trigger's resolution", () => {
        const state = board([inHand(EARTHBENDER_ID)]);
        Object.assign(state.players[0].manaPool, { R: 1, G: 3 });
        castFromHand(state, earthbender());
        resolveTopOfStack(state);
        const loaded = expandState(compactState(state));
        resolveEntersTrigger(loaded);
        expect(land(loaded).counters?.["+1/+1"]).toBe(4);
    });

    it("is read off last-known information when the source has left (CR 608.2h)", () => {
        const state = board([inHand(EARTHBENDER_ID)]);
        Object.assign(state.players[0].manaPool, { R: 1, G: 3 });
        castFromHand(state, earthbender());
        resolveTopOfStack(state);
        processPendingActionTriggers(state);
        raiseTriggerTargetSelection(state);
        removePermanentTo(state, "subject", "graveyard");
        resolveTopOfStack(state);
        expect(land(state).counters?.["+1/+1"]).toBe(4);
    });

    it("is 0 for a permanent that came back without being cast, whatever its earlier cast cost (CR 400.7)", () => {
        const state = board([inHand(EARTHBENDER_ID)]);
        Object.assign(state.players[0].manaPool, { R: 1, G: 3 });
        castFromHand(state, earthbender());
        resolveTopOfStack(state);
        resolveEntersTrigger(state);
        expect(land(state).counters?.["+1/+1"]).toBe(4);

        removePermanentTo(state, "subject", "graveyard");
        const card = state.players[0].graveyard.pop()!;
        putReanimatedSetOnBattlefield(state, [{ card, controllerId: "p1" }]);
        resolveEntersTrigger(state);
        expect(land(state).counters?.["+1/+1"]).toBe(4);
    });

    it("a creature that entered as a copy reads the mana spent on its OWN spell (CR 707.5)", () => {
        const state = board(
            [inHand(clone().id)],
            [
                makeInstance(EARTHBENDER_ID, {
                    id: "original",
                    controllerId: "p1",
                    ownerId: "p1",
                    notedManaSpentOnCast: { R: 9 },
                }),
            ]
        );
        state.players[0].battlefield[1].controllerId = "p2";
        state.players[1].battlefield.push(
            state.players[0].battlefield.splice(1, 1)[0]
        );
        Object.assign(state.players[0].manaPool, { U: 4 });
        castFromHand(state, clone());
        resolveTopOfStack(state);
        const choice = state.pendingChoices![0];
        applyPendingChoiceSubmit(state, {
            playerId: choice.playerId,
            stackItemId: choice.stackItemId,
            step: choice.step,
            choiceId: choice.choiceId,
            cardInstanceIds: ["original"],
        });
        resolveEntersTrigger(state);
        expect(land(state).counters?.["+1/+1"]).toBe(4);
    });
});

describe("a script reading the value must ask the payment to record it", () => {
    it("is refused without noteManaSpent and accepted with it", () => {
        const def = earthbender();
        expect(validateEffectScript(def)).toEqual([]);
        const errors = validateEffectScript({
            ...def,
            noteManaSpent: undefined,
        });
        expect(errors).toHaveLength(1);
        expect(errors[0]).toContain("noteManaSpent");
    });
});
