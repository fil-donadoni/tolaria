// "target … with lesser mana value" on a triggered ability (issue #14672): the
// bound is the mana value of the object whose event fired it (CR 202.3).
//
//  1. GOLDENS — Jackdaw Savior compiled whole; Clement's bounce line.
//  2. REFUSALS — no single object to compare with, or not a target.
//  3. THE COMPARISON — strict, on last known information (CR 608.2h), and
//     "another target" is other than the creature that died.
//  4. RESOLUTION — the target is checked again (CR 608.2b).
import { describe, expect, it } from "vitest";
import { registerTokenDefinition } from "../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
    resolveTriggerOrder,
} from "../../cards/__tests__/setup.helper";
import type { CardDefinition } from "../../cards/types";
import { applyCopy } from "../../gre/copy";
import { getLegalTargets, raiseTriggerTargetSelection } from "../../gre/rules";
import {
    createTokenPermanents,
    emitPermanentEntered,
    processPendingActionTriggers,
    removePermanentTo,
    resolveTopOfStack,
    type CardInstanceState,
    type GameState,
} from "../../gre/state";
import { projectPublicState } from "../../gameProjections";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import {
    descriptorRule,
    targetDescriptorRule,
} from "../grammar/shared/targetFilter";
import { oracleCard } from "./oracle.fixture";

const JACKDAW_LINE =
    "Whenever this creature or another creature you control with flying dies, return another target creature card with lesser mana value from your graveyard to the battlefield.";
const CLEMENT_LINE =
    "Whenever Clement or another creature you control enters, return up to one target creature you control with lesser mana value to its owner's hand.";

const JACKDAW_SAVIOR = oracleCard({
    name: "Jackdaw Savior",
    manaCost: "{2}{W}",
    typeLine: "Creature — Bird Cleric",
    oracleText: `Flying\n${JACKDAW_LINE}`,
    power: "3",
    toughness: "1",
});
const CLEMENT = oracleCard({
    name: "Clement, the Worrywort",
    manaCost: "{1}{G}{U}",
    typeLine: "Legendary Creature — Frog Druid",
    oracleText: `Vigilance\n${CLEMENT_LINE}`,
    power: "3",
    toughness: "3",
});

function definitionOf(card: ReturnType<typeof oracleCard>) {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed")
        throw new Error(`${card.name}: ${JSON.stringify(outcome.gaps)}`);
    return outcome.definition;
}

const descriptorOf = (card: ReturnType<typeof oracleCard>) =>
    sortKeys(definitionOf(card).triggerDescriptors);

describe("lesser mana value — golden fixtures (CR 202.3)", () => {
    it("a graveyard target behind a dies head, 'another': Jackdaw Savior", () => {
        expect(sortKeys(definitionOf(JACKDAW_SAVIOR))).toEqual(
            sortKeys({
                name: "Jackdaw Savior",
                types: ["Creature"],
                subtypes: ["Bird", "Cleric"],
                manaCost: { X: 2, W: 1 },
                power: 3,
                toughness: 1,
                oracleText: JACKDAW_SAVIOR.oracleText,
                staticAbilities: ["flying"],
                triggerDescriptors: [
                    {
                        id: "jackdaw-savior-trigger",
                        oracleText: JACKDAW_LINE,
                        head: {
                            kind: "died",
                            scope: "yours",
                            filter: { requireAbility: "flying" },
                            orSelf: true,
                        },
                        targetRequirement: {
                            type: "Creature",
                            count: 1,
                            mvBelowEventObject: true,
                            zone: "graveyard",
                            controller: "you",
                            excludeEventObject: true,
                        },
                        effects: [
                            {
                                op: "moveZone",
                                target: { target: 0 },
                                to: "battlefield",
                            },
                        ],
                    },
                ],
            })
        );
    });

    it("a battlefield target behind an enters head: Clement's bounce line", () => {
        expect(descriptorOf(CLEMENT)).toEqual([
            expect.objectContaining({
                targetRequirement: sortKeys({
                    type: "Creature",
                    count: { min: 0, max: 1 },
                    mvBelowEventObject: true,
                    controller: "you",
                }),
            }),
        ]);
    });
});

describe("lesser mana value — refused neighbours", () => {
    it.each([
        // CR 603.2c — a batch names no one object.
        "Whenever one or more creatures you control die, return target creature card with lesser mana value from your graveyard to the battlefield.",
        // A step names no object at all.
        "At the beginning of your upkeep, return target creature card with lesser mana value from your graveyard to the battlefield.",
        // An untargeted set has no field for the comparison.
        "Whenever this creature or another creature you control enters, destroy all creatures with lesser mana value.",
        // The nearer antecedent of a later sentence is not the event's object.
        "Whenever another creature you control dies, you gain 1 life. Return target creature card with lesser mana value from your graveyard to the battlefield.",
        // CR 602 — an activated ability has no event.
        "{T}: Return target creature card with lesser mana value from your graveyard to the battlefield.",
    ])("%s", (oracleText) => {
        const outcome = compileCard(
            oracleCard({
                name: "Test Comparer",
                manaCost: "{2}{W}",
                typeLine: "Creature — Bird",
                oracleText,
                power: "1",
                toughness: "1",
            })
        );
        expect(outcome.state).toBe("unparsed");
    });
});

describe("lesser mana value — the descriptor reader", () => {
    it("only a target reads it: every other site would drop the comparison", () => {
        const behindDies = { headNamesMovedPermanent: true };
        const span = "creature you control with lesser mana value";
        expect(targetDescriptorRule.run(span, behindDies).ok).toBe(true);
        expect(descriptorRule.run(span, behindDies).ok).toBe(false);
    });
});

// ─── Behaviour ───────────────────────────────────────────────────────────────

function register(id: string, card: ReturnType<typeof oracleCard>): string {
    registerTokenDefinition({
        ...definitionOf(card),
        id,
        rarity: "common",
    } as CardDefinition);
    return id;
}

const SAVIOR = register("test-14672-savior", JACKDAW_SAVIOR);
const WORRYWORT = register("test-14672-clement", CLEMENT);
const body = (mv: number, oracleText = "") =>
    register(
        `test-14672-mv${mv}${oracleText}`,
        oracleCard({
            name: `Body ${mv} ${oracleText}`.trim(),
            manaCost: `{${mv}}`,
            typeLine: "Creature — Golem",
            oracleText,
            power: "2",
            toughness: "2",
        })
    );
const MV1 = body(1);
const MV2 = body(2);
const MV3 = body(3);
const MV5 = body(5);
const FLYER1 = body(1, "Flying");
const FLYER3 = body(3, "Flying");
const FLYER5 = body(5, "Flying");

const card = (
    cardId: string,
    id: string,
    zone: "battlefield" | "graveyard" = "battlefield"
) => makeInstance(cardId, { id, controllerId: "p1", ownerId: "p1", zone });

function board(
    battlefield: CardInstanceState[],
    graveyard: CardInstanceState[] = []
): GameState {
    return makeState({
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        players: [
            makePlayer("p1", { battlefield, graveyard }),
            makePlayer("p2"),
        ],
    });
}

/** Put the fired triggers on the stack and announce their targets. */
function announce(state: GameState) {
    processPendingActionTriggers(state);
    resolveTriggerOrder(state);
    raiseTriggerTargetSelection(state);
}

/** What the trigger's announcement offers, off the pending prompt or — a lone
 *  legal target is taken without asking — off the stack item. */
function offered(state: GameState): string[] {
    const pending = state.pendingTarget;
    if (!pending) return (state.stack[0]?.targets ?? []).map((t) => t.id);
    return getLegalTargets(
        state,
        { ...pending, type: pending.targetType } as never,
        {
            colors: [],
            types: [],
            subtypes: [],
            supertypes: [],
            isSpell: false,
            stackItemId: undefined,
        },
        "p1"
    ).map((t) => t.id);
}

function enter(state: GameState, cardId: string, id: string) {
    const entering = card(cardId, id);
    state.players[0].battlefield.push(entering);
    emitPermanentEntered(state, entering);
}

const inZone = (state: GameState, zone: "battlefield" | "graveyard" | "hand") =>
    state.players[0][zone].map((c) => c.id).sort();

describe("lesser mana value — the comparison (CR 202.3, CR 608.2h)", () => {
    it("is strict: an equal mana value is no target", () => {
        const state = board(
            [card(SAVIOR, "savior"), card(FLYER3, "flyer")],
            [
                card(MV1, "one", "graveyard"),
                card(MV2, "two", "graveyard"),
                card(MV3, "three", "graveyard"),
                card(MV5, "five", "graveyard"),
            ]
        );
        removePermanentTo(state, "flyer", "graveyard");
        announce(state);
        expect(state.pendingTarget?.mvFilter).toEqual({ max: 2 });
        expect(offered(state).sort()).toEqual(["one", "two"]);
        // The client highlights off the wire, so the bound has to survive it.
        expect(
            projectPublicState(state, 0, "p1").pendingTarget?.mvFilter
        ).toEqual({ max: 2 });
    });

    it("the source's own death compares with the source", () => {
        const state = board(
            [card(SAVIOR, "savior")],
            [card(MV2, "two", "graveyard"), card(MV3, "three", "graveyard")]
        );
        removePermanentTo(state, "savior", "graveyard");
        announce(state);
        expect(offered(state)).toEqual(["two"]);
        resolveTopOfStack(state);
        expect(inZone(state, "battlefield")).toEqual(["two"]);
    });

    it("no lesser card removes the ability from the stack (CR 603.3d)", () => {
        const state = board(
            [card(SAVIOR, "savior"), card(FLYER1, "flyer")],
            [card(MV1, "one", "graveyard")]
        );
        removePermanentTo(state, "flyer", "graveyard");
        announce(state);
        expect(state.stack).toEqual([]);
        expect(state.pendingTarget).toBeUndefined();
    });

    it("'another' bars the creature that died, not the source that died beside it", () => {
        const state = board([card(SAVIOR, "savior"), card(FLYER5, "flyer")]);
        removePermanentTo(state, "savior", "graveyard");
        // CR 603.10a — the leaves trigger looks back, so the source sees a
        // creature that dies at the same time.
        removePermanentTo(state, "flyer", "graveyard");
        processPendingActionTriggers(state);
        resolveTriggerOrder(state);
        raiseTriggerTargetSelection(state);
        const targets = state.stack.map((s) => [
            s.triggerEvent?.type === "CREATURE_DIED"
                ? s.triggerEvent.creatureInstanceId
                : "",
            (s.targets ?? []).map((t) => t.id),
        ]);
        expect(targets).toEqual([["flyer", ["savior"]]]);
    });

    it("reads the mana value it died with, and still bars its cheaper card", () => {
        const flyer = card(FLYER1, "flyer");
        const state = board(
            [card(SAVIOR, "savior"), flyer, card(FLYER5, "model")],
            [card(MV3, "three", "graveyard")]
        );
        applyCopy(state, flyer, state.players[0].battlefield[2]!);
        removePermanentTo(state, "flyer", "graveyard");
        announce(state);
        expect(offered(state)).toEqual(["three"]);
    });

    it("a battlefield target: a token has mana value 0 (CR 202.3a)", () => {
        const state = board([card(WORRYWORT, "clement")]);
        createTokenPermanents(
            state,
            {
                name: "Rabbit",
                types: ["Creature"],
                subtypes: ["Rabbit"],
                power: 1,
                toughness: 1,
                colors: ["W"],
            },
            "p1"
        );
        state.pendingEvents = [];
        const token = state.players[0].battlefield[1]!.id;
        enter(state, MV1, "newcomer");
        announce(state);
        expect(state.pendingTarget).toBeDefined();
        expect(offered(state)).toEqual([token]);
    });
});

describe("lesser mana value — on resolution (CR 608.2b)", () => {
    function bounceAnnounced() {
        const state = board([
            card(WORRYWORT, "clement"),
            card(MV2, "two"),
            card(MV5, "model"),
        ]);
        enter(state, MV3, "newcomer");
        announce(state);
        expect(offered(state)).toEqual(["two"]);
        state.stack[0]!.targets = [{ type: "permanent", id: "two" }];
        state.pendingTarget = undefined;
        return state;
    }

    it("a target still below the bound is returned", () => {
        const state = bounceAnnounced();
        resolveTopOfStack(state);
        expect(inZone(state, "hand")).toEqual(["two"]);
    });

    it("a target whose mana value rose to the bound is illegal", () => {
        const state = bounceAnnounced();
        const [, two, model] = state.players[0].battlefield;
        applyCopy(state, two!, model!);
        resolveTopOfStack(state);
        expect(inZone(state, "hand")).toEqual([]);
    });

    it("an event object that has left answers as it last existed (CR 608.2h)", () => {
        const state = bounceAnnounced();
        const newcomer = state.players[0].battlefield.find(
            (c) => c.id === "newcomer"
        )!;
        const model = state.players[0].battlefield.find(
            (c) => c.id === "model"
        )!;
        // It left as a mana value 5 copy, so a target of 3 is still below it.
        applyCopy(state, newcomer, model);
        const two = state.players[0].battlefield.find((c) => c.id === "two")!;
        two.manaCostOverride = { X: 3 };
        removePermanentTo(state, "newcomer", "graveyard");
        resolveTopOfStack(state);
        expect(inZone(state, "hand")).toEqual(["two"]);
    });
});
