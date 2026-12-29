// CR 609.7a — the sources of damage that are neither a permanent nor a spell
// on the stack: "any object referred to by an object on the stack, by a
// replacement or prevention effect that's waiting to apply, or by a delayed
// triggered ability that's waiting to trigger (even if that object is no
// longer in the zone it used to be in); or a face-up object in the command
// zone". Each is offered to Circle of Protection: Red's real source choice,
// and picking it prevents the damage that object deals.
import { describe, expect, it } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { getDefinition } from "../../cards";
import { CHANDRA_TORCH_OF_DEFIANCE_EMBLEM_ID } from "../../cards/emblems";
import type { GameEvent } from "../../cards/types";
import { finalizeTargetSelection } from "../../game";
import { projectPublicState } from "../../gameProjections";
import { activateAbilityOnState } from "../activation";
import {
    offBoardSourceId,
    shieldNamesDamageSource,
} from "../damageSourceIdentity";
import { damageSourceChoiceIds } from "../damageSourceChoice";
import { fireDelayedTriggers } from "../phases";
import { applyPendingChoiceSubmit } from "../pendingChoiceSubmit";
import { raiseTriggerTargetSelection } from "../rules";
import { checkStateBasedActions } from "../sba";
import { buildStateFromScenario, specFromState } from "../scenarioBuilder";
import {
    resolveTopOfStack,
    type CardInstanceState,
    type GameState,
} from "../state";
import { collectTriggers, placeTriggersOnStack } from "../triggers";

const CIRCLE = getDefinition("b3dd94c5-42f6-4148-be6e-2a3a4226cc0e");
const FANATIC = getDefinition("ca2ecfd4-c874-4468-8601-87aa110d5a00");
const PUP = getDefinition("3707ab74-9aec-4d30-86e0-ffa5f72d5b4f");
const BOLT = getDefinition("d573ef03-4730-45aa-93dd-e45ac1dbaf4a");
const LIONS = getDefinition("d05b92bd-797e-413f-a8b0-32e0937a1ee0");
const REVERSE_DAMAGE = getDefinition("943baea8-b173-4863-a3ab-dd217d483cd9");
const REANIMATE = getDefinition("ae1ef31c-8ca5-444c-8f39-e1d1827318f5");

/** p1 holds Circle of Protection: Red with mana for it, plus `mine`; p2 holds
 *  `theirs`. */
function board(
    mine: CardInstanceState[] = [],
    theirs: CardInstanceState[] = []
): GameState {
    return makeState({
        players: [
            makePlayer("p1", {
                battlefield: [permanent(CIRCLE.id, "circle", "p1"), ...mine],
                manaPool: { W: 0, U: 0, B: 0, R: 0, G: 0, C: 4 },
            }),
            makePlayer("p2", { battlefield: theirs }),
        ],
    });
}

function permanent(
    cardId: string,
    id: string,
    seat: string,
    extra: Partial<CardInstanceState> = {}
): CardInstanceState {
    return makeInstance(cardId, {
        id,
        controllerId: seat,
        ownerId: seat,
        ...extra,
    });
}

/** Activates the Circle and resolves it up to its source choice. */
function chooseSource(state: GameState): string[] {
    state.priorityPlayerId = "p1";
    activateAbilityOnState(state, {
        playerId: "p1",
        cardInstanceId: "circle",
        abilityId: CIRCLE.activatedAbilities![0]!.id,
    });
    resolveTopOfStack(state);
    return state.pendingChoices?.[0]?.candidateIds ?? [];
}

function submit(state: GameState, id: string): void {
    const head = state.pendingChoices![0]!;
    applyPendingChoiceSubmit(state, {
        playerId: head.playerId,
        stackItemId: head.stackItemId,
        step: head.step,
        choiceId: head.choiceId,
        cardInstanceIds: [id],
    });
}

/** Answers the open target selection with p1. */
function aimAtP1(state: GameState): void {
    const pending = state.pendingTarget!;
    pending.selected = [{ type: "player", id: "p1" }];
    finalizeTargetSelection(state, pending, pending.playerId);
}

/** p2 sacrifices its Mogg Fanatic aiming at p1. */
function sacrificeFanatic(state: GameState): void {
    state.priorityPlayerId = "p2";
    activateAbilityOnState(state, {
        playerId: "p2",
        cardInstanceId: "fanatic",
        abilityId: FANATIC.activatedAbilities![0]!.id,
    });
    aimAtP1(state);
}

/** p2 Bolts p1's Jackal Pup and the Pup's trigger goes on the stack. */
function boltThePup(state: GameState): void {
    pushSpell(state, BOLT.id, "p2", [{ type: "permanent", id: "pup" }]);
    resolveTopOfStack(state);
    settle(state);
}

function spentBolt(state: GameState): string {
    return state.players[1].graveyard.find(
        (c) => (c.card as { id: string }).id === BOLT.id
    )!.id;
}

/** State-based actions, then the triggers they leave waiting. */
function settle(state: GameState): void {
    checkStateBasedActions(state);
}

describe("a departed source of an ability on the stack (CR 609.7a)", () => {
    it("a triggered ability's source that left the battlefield is offered, and choosing it prevents the damage", () => {
        const state = board([permanent(PUP.id, "pup", "p1")]);
        boltThePup(state);
        expect(state.players[0].graveyard.map((c) => c.id)).toEqual(["pup"]);
        expect(state.stack).toHaveLength(1);

        expect(chooseSource(state)).toContain(offBoardSourceId("pup"));
        submit(state, offBoardSourceId("pup"));
        resolveTopOfStack(state);
        expect(state.players[0].life).toBe(20);
        expect(state.preventionEffects).toBeUndefined();
    });

    it("a permanent's shield covers the damage of its own triggered ability (CR 113.7)", () => {
        const state = board([
            permanent(PUP.id, "pup", "p1", { counters: { "+1/+1": 5 } }),
        ]);
        boltThePup(state);
        expect(state.stack).toHaveLength(1);

        // The spent Bolt is the source of the damage the trigger is about.
        expect(chooseSource(state)).toEqual([
            "pup",
            offBoardSourceId(spentBolt(state)),
        ]);
        submit(state, "pup");
        resolveTopOfStack(state);
        expect(state.players[0].life).toBe(20);
        expect(state.preventionEffects).toBeUndefined();
    });

    it("the qualifier reads last known information (CR 608.2h): a red source sees the red Fanatic, not one that left white", () => {
        const red = board([], [permanent(FANATIC.id, "fanatic", "p2")]);
        sacrificeFanatic(red);
        expect(chooseSource(red)).toEqual([offBoardSourceId("fanatic")]);

        const white = board(
            [],
            [
                permanent(FANATIC.id, "fanatic", "p2", {
                    colorOverride: ["W"],
                } as Partial<CardInstanceState>),
            ]
        );
        sacrificeFanatic(white);
        expect(chooseSource(white)).toEqual([]);
        // Unqualified, it is still a source that can be chosen.
        expect(damageSourceChoiceIds(white)).toContain(
            offBoardSourceId("fanatic")
        );
    });
});

describe("a source only a waiting effect refers to (CR 609.7a)", () => {
    it("the source of a waiting delayed triggered ability is offered", () => {
        const state = board();
        state.players[1].graveyard.push(
            permanent(BOLT.id, "spent-bolt", "p2", { zone: "graveyard" })
        );
        expect(damageSourceChoiceIds(state)).toEqual(["circle"]);
        state.delayedTriggers = [
            {
                id: "delayed-1",
                sourceCardId: BOLT.id,
                sourceInstanceId: "spent-bolt",
                triggerId: "inline",
                controller: "p2",
                timing: "next-end-step",
                payload: {},
                effects: [],
            },
        ];
        expect(chooseSource(state)).toEqual([offBoardSourceId("spent-bolt")]);
    });

    it("choosing that source prevents the damage its delayed ability deals (CR 603.7d)", () => {
        const state = board();
        state.players[1].graveyard.push(
            permanent(BOLT.id, "spent-bolt", "p2", { zone: "graveyard" })
        );
        state.delayedTriggers = [
            {
                id: "delayed-1",
                sourceCardId: BOLT.id,
                sourceInstanceId: "spent-bolt",
                triggerId: "inline",
                controller: "p2",
                timing: "next-end-step",
                payload: {},
                effects: [
                    {
                        op: "dealDamage",
                        amount: 3,
                        to: { player: "opponent" },
                    },
                ],
            },
        ];
        const unshielded = structuredClone(state);
        chooseSource(state);
        submit(state, offBoardSourceId("spent-bolt"));
        for (const s of [state, unshielded]) {
            fireDelayedTriggers(s, "next-end-step");
            expect(s.stack).toHaveLength(1);
            resolveTopOfStack(s);
        }
        expect(unshielded.players[0].life).toBe(17);
        expect(state.players[0].life).toBe(20);
        expect(state.preventionEffects).toBeUndefined();
    });

    it("the source a waiting shield names is offered, and a card nothing refers to is not", () => {
        const state = board();
        state.players[1].graveyard.push(
            permanent(BOLT.id, "spent-bolt", "p2", { zone: "graveyard" }),
            permanent(BOLT.id, "other-bolt", "p2", { zone: "graveyard" })
        );
        state.preventionEffects = [
            {
                sourceInstanceId: "spent-bolt",
                playerId: "p2",
                duration: { phase: "end-of-turn" },
            },
        ];
        expect(chooseSource(state)).toEqual([offBoardSourceId("spent-bolt")]);
    });

    it("a card in a hidden zone is never revealed by the choice", () => {
        const state = board();
        state.players[1].hand.push(
            permanent(BOLT.id, "hidden-bolt", "p2", { zone: "hand" })
        );
        state.players[1].exile.push(
            permanent(BOLT.id, "face-down-bolt", "p2", {
                zone: "exile",
                knownTo: ["p2"],
            })
        );
        state.preventionEffects = ["hidden-bolt", "face-down-bolt"].map(
            (sourceInstanceId) => ({
                sourceInstanceId,
                playerId: "p2",
                duration: { phase: "end-of-turn" as const },
            })
        );
        expect(damageSourceChoiceIds(state)).toEqual(["circle"]);
    });
});

describe("an emblem as a source of damage (CR 609.7a / 114.4)", () => {
    it("is offered to an unqualified choice, shown as an emblem, and its shield prevents its damage", () => {
        const state = board();
        state.emblems = [
            {
                id: "emblem-1",
                ownerId: "p2",
                emblemId: CHANDRA_TORCH_OF_DEFIANCE_EMBLEM_ID,
                name: "Chandra, Torch of Defiance emblem",
                text: "",
            } as NonNullable<GameState["emblems"]>[number],
        ];
        // An emblem has no colour, so "a red source" never names it.
        expect(damageSourceChoiceIds(state)).toEqual(["circle", "emblem-1"]);
        expect(chooseSource(state)).toEqual([]);

        const trigger = collectTriggers(state, [
            {
                type: "SPELL_CAST",
                casterId: "p2",
                spellInstanceId: "s1",
                spellCardId: LIONS.id,
                spellTypes: ["Creature"],
                spellSubtypes: [],
                spellColors: ["W"],
                priorSpellCount: 0,
            } as GameEvent,
        ]);
        placeTriggersOnStack(state, trigger);
        expect(raiseTriggerTargetSelection(state)).toBe(true);
        aimAtP1(state);
        pushSpell(state, REVERSE_DAMAGE.id, "p1");
        resolveTopOfStack(state);
        const choice = projectPublicState(state, 1, "p1").pendingChoices![0]!;
        expect(choice.offBoardCandidates).toContainEqual({
            id: "emblem-1",
            cardId: CHANDRA_TORCH_OF_DEFIANCE_EMBLEM_ID,
            location: "command",
        });
        submit(state, "emblem-1");
        // The emblem's 5 damage: prevented, and gained as life instead.
        while (state.stack.length > 0) resolveTopOfStack(state);
        expect(state.players[0].life).toBe(25);
    });
});

describe("the chosen object, not its card (CR 400.7)", () => {
    it("a permanent that died and came back is a new object the shield does not name", () => {
        const state = board([], [permanent(PUP.id, "pup", "p2")]);
        chooseSource(state);
        submit(state, "pup");
        pushSpell(state, BOLT.id, "p1", [{ type: "permanent", id: "pup" }]);
        resolveTopOfStack(state);
        settle(state);
        // Its controller's own trigger, dealt by the object that died.
        while (state.stack.length > 0) resolveTopOfStack(state);
        expect(shieldNamesDamageSource(state, "pup", "pup")).toBe(true);

        pushSpell(state, REANIMATE.id, "p2", [
            { type: "graveyard-card", id: "pup", playerId: "p2" },
        ] as never);
        resolveTopOfStack(state);
        expect(state.players[1].battlefield.map((c) => c.id)).toEqual(["pup"]);
        expect(state.preventionEffects).toBeUndefined();
    });

    it("the shield keeps the departed object while its ability is on the stack, and never the returned one", () => {
        const state = board([], [permanent(FANATIC.id, "fanatic", "p2")]);
        sacrificeFanatic(state);
        chooseSource(state);
        submit(state, offBoardSourceId("fanatic"));
        pushSpell(state, REANIMATE.id, "p2", [
            { type: "graveyard-card", id: "fanatic", playerId: "p2" },
        ] as never);
        resolveTopOfStack(state);
        expect(state.players[1].battlefield.map((c) => c.id)).toEqual([
            "fanatic",
        ]);
        const shield = state.preventionEffects![0]!.sourceInstanceId;
        expect(shield).toBe(offBoardSourceId("fanatic"));
        // The ability of the object that died is still covered…
        resolveTopOfStack(state);
        expect(state.players[0].life).toBe(20);
        expect(state.preventionEffects).toBeUndefined();
        // …and the creature that came back never was.
        expect(shieldNamesDamageSource(state, shield, "fanatic")).toBe(false);
    });
});

describe("off-board source keys outside the engine", () => {
    it("the projection says where each one is, and the pool's keys are the ones it lists", () => {
        const state = board([], [permanent(FANATIC.id, "fanatic", "p2")]);
        sacrificeFanatic(state);
        const ids = chooseSource(state);
        const choice = projectPublicState(state, 1, "p1").pendingChoices![0]!;
        expect(choice.offBoardCandidates).toEqual([
            { id: ids[0], cardId: FANATIC.id, location: "graveyard" },
        ]);
    });

    it("a shield naming a departed source survives a Scenario Spec round trip", () => {
        const state = board([], [permanent(FANATIC.id, "fanatic", "p2")]);
        sacrificeFanatic(state);
        chooseSource(state);
        submit(state, offBoardSourceId("fanatic"));
        const { spec, notCaptured } = specFromState(state, { mySeatId: "p1" });
        expect(notCaptured.map((n) => n.field)).not.toContain(
            "preventionEffects"
        );
        const rebuilt = buildStateFromScenario(board(), spec, "p1");
        const named = rebuilt.players
            .flatMap((p) => p.graveyard)
            .find((c) => (c.card as { id: string }).id === FANATIC.id)!;
        expect(rebuilt.preventionEffects![0]!.sourceInstanceId).toBe(
            offBoardSourceId(named.id)
        );
    });
});
