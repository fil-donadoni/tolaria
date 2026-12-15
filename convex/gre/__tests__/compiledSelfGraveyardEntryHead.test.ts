// The self form of the `graveyard-entry` Trigger Head — "when <this> is put
// into a graveyard from anywhere" — through the expanded ability's answer to
// each way a card reaches a graveyard (issue #12779, ADR 0182 §3).
//
// CR 603.6c — a "from anywhere" ability is never a leaves-the-battlefield
// ability, so it is read off the card in the graveyard it reached (CR 603.10)
// and functions there (CR 113.6k), whichever zone the card came from.
//
// The definition carries ONE trigger descriptor, so the registry's expansion
// seam builds the ability; the trigger scan is the real one. The Oracle half
// is `oracle/__tests__/zoneChangeTriggerHeads.test.ts`.

import { describe, expect, it } from "vitest";
import { getDefinition, registerTokenDefinition } from "../../cards";
import type { CardDefinition, GameEvent } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import {
    discardToGraveyard,
    processPendingActionTriggers,
    removePermanentTo,
    resolveTopOfStack,
    type GameState,
} from "../state";
import { collectTriggers } from "../triggers";

const ABILITY = "returner-trigger";

/** A card printing the head, as any permanent type: "from anywhere" is not
 *  "dies", so an enchantment reaching a graveyard fires it too. */
function returner(id: string, types: CardDefinition["types"]): string {
    registerTokenDefinition({
        id,
        name: "Test Returner",
        rarity: "common",
        manaCost: { X: 1 },
        types,
        ...(types.includes("Creature") ? { power: 1, toughness: 1 } : {}),
        triggerDescriptors: [
            {
                id: ABILITY,
                oracleText:
                    "When Test Returner is put into a graveyard from anywhere, draw a card.",
                head: { kind: "graveyard-entry", scope: "self" },
                effects: [{ op: "draw", player: "controller", count: 1 }],
            },
        ],
    });
    return id;
}

const CREATURE = returner("test-12779-creature", ["Creature"]);
const ENCHANTMENT = returner("test-12779-enchantment", ["Enchantment"]);
const SORCERY = returner("test-12779-sorcery", ["Sorcery"]);
const GRIZZLY_BEARS = "ce2d603a-3231-4a8c-bf39-1617586ea870";

type Zone = "battlefield" | "hand" | "graveyard";

const on = (
    defId: string,
    id: string,
    zone: Zone,
    extra: Partial<Parameters<typeof makeInstance>[1]> = {}
) =>
    makeInstance(defId, {
        id,
        controllerId: "p1",
        ownerId: "p1",
        zone,
        ...extra,
    });

const board = (
    zone: Zone,
    cards: ReturnType<typeof makeInstance>[]
): GameState =>
    makeState({
        players: [makePlayer("p1", { [zone]: cards }), makePlayer("p2")],
    });

/** The head's triggers the state put on the stack, after the real scan. */
const fired = (state: GameState) => {
    processPendingActionTriggers(state);
    return state.stack.filter((item) => item.triggeredAbilityId === ABILITY);
};

describe("'When <this> is put into a graveyard from anywhere' — the four events (CR 603.6c)", () => {
    // Every event a graveyard arrival is reported on, naming one card.
    const arrivals: [string, (id: string) => GameEvent][] = [
        [
            "from the battlefield (PERMANENT_LEFT)",
            (instanceId) =>
                ({
                    type: "PERMANENT_LEFT",
                    instanceId,
                    controllerId: "p1",
                    ownerId: "p1",
                    cardId: ENCHANTMENT,
                    types: ["Enchantment"],
                    subtypes: [],
                    wasAura: false,
                    toZone: "graveyard",
                }) as unknown as GameEvent,
        ],
        [
            "discarded (CARD_DISCARDED, CR 701.9a)",
            (cardInstanceId) =>
                ({
                    type: "CARD_DISCARDED",
                    playerId: "p1",
                    cardInstanceId,
                }) as unknown as GameEvent,
        ],
        [
            "milled (CARD_MILLED, CR 701.17a)",
            (cardInstanceId) => ({
                type: "CARD_MILLED",
                ownerId: "p1",
                cardInstanceId,
            }),
        ],
        [
            "any other move (CARD_PUT_INTO_GRAVEYARD)",
            (cardInstanceId) =>
                ({
                    type: "CARD_PUT_INTO_GRAVEYARD",
                    ownerId: "p1",
                    cardInstanceId,
                    fromZone: "exile",
                }) as unknown as GameEvent,
        ],
    ];
    const answers = (event: GameEvent) =>
        collectTriggers(
            board("graveyard", [
                on(ENCHANTMENT, "self", "graveyard"),
                on(GRIZZLY_BEARS, "other", "graveyard"),
            ]),
            [event]
        ).length;

    it.each(arrivals)("%s: fires once for the source", (_label, event) => {
        expect(answers(event("self"))).toBe(1);
    });

    it.each(arrivals)("%s: silent for another card", (_label, event) => {
        expect(answers(event("other"))).toBe(0);
    });

    it("on the battlefield, watching another permanent arrive, the source is silent", () => {
        const state = board("battlefield", [
            on(ENCHANTMENT, "self", "battlefield"),
            on(GRIZZLY_BEARS, "other", "battlefield"),
        ]);
        removePermanentTo(state, "other", "graveyard");
        expect(fired(state)).toHaveLength(0);
    });
});

describe("'When <this> is put into a graveyard from anywhere' — real departures", () => {
    it.each([
        ["a creature dying fires it ONCE, not once per event", CREATURE],
        ["a noncreature permanent fires it too", ENCHANTMENT],
    ])("%s", (_label, defId) => {
        const state = board("battlefield", [on(defId, "self", "battlefield")]);
        removePermanentTo(state, "self", "graveyard");
        expect(fired(state)).toHaveLength(1);
    });

    it("a discard fires it once", () => {
        const state = board("hand", [on(CREATURE, "self", "hand")]);
        discardToGraveyard(state, "p1", "self", {
            kind: "effect",
            controllerId: "p1",
        });
        expect(fired(state)).toHaveLength(1);
    });

    it("a spell leaving the stack for the graveyard fires it once (CR 608.2n)", () => {
        const state = board("graveyard", []);
        pushSpell(state, SORCERY, "p1");
        resolveTopOfStack(state);
        expect(fired(state)).toHaveLength(1);
    });

    it("bounced, then discarded before triggers are put on the stack: one arrival, one firing", () => {
        // The departure to hand is in the same batch, and the card is in the
        // graveyard by the time the batch is scanned.
        const state = board("battlefield", [
            on(CREATURE, "self", "battlefield"),
        ]);
        removePermanentTo(state, "self", "hand");
        discardToGraveyard(state, "p1", "self", {
            kind: "effect",
            controllerId: "p1",
        });
        expect(fired(state)).toHaveLength(1);
    });

    it("a token printing it fires before it ceases to exist (CR 111.7)", () => {
        const state = board("battlefield", [
            on(CREATURE, "self", "battlefield", { isToken: true }),
        ]);
        removePermanentTo(state, "self", "graveyard");
        expect(fired(state)).toHaveLength(1);
    });

    it("a source that died under another player's control: its owner controls the trigger (CR 113.8)", () => {
        const stolen = on(CREATURE, "self", "battlefield", {
            controllerId: "p2",
        });
        const state = makeState({
            players: [
                makePlayer("p1"),
                makePlayer("p2", { battlefield: [stolen] }),
            ],
        });
        removePermanentTo(state, "self", "graveyard");
        expect(fired(state).map((item) => item.controllerId)).toEqual(["p1"]);
    });
});

describe("'you' on a card in a graveyard is its owner (CR 109.5 / 113.8)", () => {
    const WATCHER = "test-12779-graveyard-watcher";
    registerTokenDefinition({
        id: WATCHER,
        name: "Test Watcher",
        rarity: "common",
        manaCost: { X: 1 },
        types: ["Creature"],
        power: 1,
        toughness: 1,
        triggerDescriptors: [
            {
                id: ABILITY,
                oracleText:
                    "Whenever a creature you control enters, draw a card.",
                head: { kind: "entered", scope: "yours" },
                zone: "graveyard",
                effects: [{ op: "draw", player: "controller", count: 1 }],
            },
        ],
    });

    it("a card that triggers on its own cycling (CR 702.29c)", () => {
        const CYCLER = "test-12779-cycler";
        registerTokenDefinition({
            id: CYCLER,
            name: "Test Cycler",
            rarity: "common",
            manaCost: { X: 1 },
            types: ["Creature"],
            power: 1,
            toughness: 1,
            triggerDescriptors: [
                {
                    id: ABILITY,
                    oracleText: "When you cycle this card, draw a card.",
                    head: { kind: "cycled" },
                    effects: [{ op: "draw", player: "controller", count: 1 }],
                },
            ],
        });
        const state = board("graveyard", [
            on(CYCLER, "self", "graveyard", { controllerId: "p2" }),
        ]);
        const cycled = {
            type: "CARD_DISCARDED",
            playerId: "p1",
            cardInstanceId: "self",
            cause: "cycling",
        } as const;
        expect(
            collectTriggers(state, [cycled]).map((t) => t.controllerId)
        ).toEqual(["p1"]);
    });

    // The watcher is p1's card; p2 controlled the permanent it was.
    it.each([
        ["its owner's creature fires it", "p1", ["p1"]],
        ["its last controller's creature does not", "p2", []],
    ])("%s", (_label, enteringUnder, controllers) => {
        const entering = makeInstance(GRIZZLY_BEARS, {
            id: "bears",
            controllerId: enteringUnder,
            ownerId: enteringUnder,
            zone: "battlefield",
        });
        const seat = (id: string) => ({
            battlefield: id === enteringUnder ? [entering] : [],
            graveyard:
                id === "p1"
                    ? [on(WATCHER, "self", "graveyard", { controllerId: "p2" })]
                    : [],
        });
        const state = makeState({
            players: [
                makePlayer("p1", seat("p1")),
                makePlayer("p2", seat("p2")),
            ],
        });
        const entered = {
            type: "PERMANENT_ENTERED",
            instanceId: "bears",
            controllerId: enteringUnder,
            cardId: GRIZZLY_BEARS,
            types: ["Creature"],
            subtypes: ["Bear"],
        } as unknown as GameEvent;
        expect(
            collectTriggers(state, [entered]).map((t) => t.controllerId)
        ).toEqual(controllers);
    });
});

describe("the cards that print it (CR 603.6c)", () => {
    it.each([
        ["543d55cb-3a6b-4620-af25-10ae74ed32c4", "worldspine-wurm-shuffle"],
        ["67600383-bbb8-411c-b8e6-2296650bc747", "emrakul-shuffle-graveyard"],
    ])("%s authors the head, with no headless matches", (cardId, abilityId) => {
        const ability = getDefinition(cardId).triggeredAbilities?.find(
            (a) => a.id === abilityId
        );
        expect(ability?.head).toEqual({
            kind: "graveyard-entry",
            scope: "self",
        });
        // Neither creature needs to BE one as it goes: the head reads the
        // departure, not the death.
        const state = board("graveyard", [on(cardId, "self", "graveyard")]);
        const left = {
            type: "PERMANENT_LEFT",
            instanceId: "self",
            controllerId: "p1",
            ownerId: "p1",
            cardId,
            types: ["Land"],
            subtypes: [],
            wasAura: false,
            toZone: "graveyard",
        } as unknown as GameEvent;
        expect(
            collectTriggers(state, [left]).map((t) => t.triggeredAbilityId)
        ).toContain(abilityId);
    });
});
