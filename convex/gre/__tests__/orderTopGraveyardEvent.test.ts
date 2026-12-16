// The `orderTop` graveyard leg (CR 701.25a Surveil, CR 701.44a Explore's "put
// the card into your graveyard") is a library → graveyard move that is not a
// mill (CR 701.17a), so it is the residual "put into a graveyard from
// anywhere" entry: one CARD_PUT_INTO_GRAVEYARD per card that lands, after it
// lands. A CR 614 graveyard-bound redirect reports what really happened
// instead (CARDS_EXILED for an exile redirect, nothing for a card shuffled
// back into the library it never left).
//
// Driven end to end: a resolving spell raises the `order-top` choice, the
// answer goes through `applyPendingChoiceSubmit`, and the post-resolution
// trigger scan decides whether Moonshadow ("whenever one or more permanent
// cards are put into your graveyard from anywhere …", CR 603.2 / 603.2c) puts
// its trigger on the stack.

import { describe, expect, it } from "vitest";
import {
    getCardByName,
    getDefinition,
    registerTokenDefinition,
} from "../../cards";
import { withTemporaryDefinition } from "../../cards/registry";
import type { CardDefinition, GameEvent } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { applyPendingChoiceSubmit } from "../pendingChoiceSubmit";
import {
    resolveTopOfStack,
    type CardInstanceState,
    type GameState,
} from "../state";

const MOONSHADOW = getDefinition("2573e694-eaa0-42ca-b470-2ab507cbcec1").id;
const IMPULSE = getDefinition("9d710a97-062f-4773-b6c6-8aeddeb3b6e8").id;
const BEARS = getCardByName("Grizzly Bears").id;

/** Instant: the controller surveils `count` (CR 701.25a). */
const surveilSpell = (count: number): CardDefinition => ({
    ...getDefinition(IMPULSE),
    effects: [
        {
            op: "scryReorder",
            player: "controller",
            count,
            destination: "graveyard",
        },
    ],
});

/** Instant: the target creature explores (CR 701.44a). */
const exploreSpell = (): CardDefinition => ({
    ...getDefinition(IMPULSE),
    effects: [{ op: "explore", target: { target: 0 } }],
});

/** "If a card would be put into your graveyard from anywhere, exile it
 *  instead" (Yawgmoth's Will / Dauthi Voidwalker shape). */
const OWN_EXILE_REDIRECTOR = "test-order-top-own-exile-redirector";
/** "If this card would be put into a graveyard from anywhere, shuffle it into
 *  its owner's library instead" (Blightsteel Colossus shape). */
const SELF_LIBRARY_REDIRECTOR = "test-order-top-self-library-redirector";

registerTokenDefinition({
    id: OWN_EXILE_REDIRECTOR,
    name: "Test Order-Top Exile Redirector",
    rarity: "common",
    types: ["Artifact"],
    replacementEffects: [
        {
            id: "test-order-top-own-exile",
            oracleText:
                "If a card would be put into your graveyard from anywhere, exile that card instead.",
            eventKind: "graveyard-bound",
            appliesTo: (event, self) =>
                event.kind === "graveyard-bound" &&
                event.ownerId === self.controllerId,
            replace: (event) => {
                if (event.kind !== "graveyard-bound") {
                    throw new Error("unexpected event kind");
                }
                return {
                    kind: "modified",
                    event: { ...event, destination: "exile" },
                };
            },
        },
    ],
});
registerTokenDefinition({
    id: SELF_LIBRARY_REDIRECTOR,
    name: "Test Order-Top Library Redirector",
    rarity: "common",
    types: ["Artifact"],
    replacementEffects: [
        {
            id: "test-order-top-self-library",
            oracleText:
                "If this card would be put into a graveyard from anywhere, shuffle it into its owner's library instead.",
            eventKind: "graveyard-bound",
            appliesFromAnyZone: true,
            appliesTo: (event, self) =>
                event.kind === "graveyard-bound" &&
                event.cardInstanceId === self.id,
            replace: (event) => {
                if (event.kind !== "graveyard-bound") {
                    throw new Error("unexpected event kind");
                }
                return {
                    kind: "modified",
                    event: { ...event, destination: "library" },
                };
            },
        },
    ],
});

const inLibrary = (id: string, defId: string): CardInstanceState =>
    makeInstance(defId, {
        id,
        controllerId: "p1",
        ownerId: "p1",
        zone: "library",
    });

function moonshadowBoard(
    library: CardInstanceState[],
    extraBattlefield: CardInstanceState[] = []
): GameState {
    const shadow = makeInstance(MOONSHADOW, {
        id: "shadow",
        controllerId: "p1",
        ownerId: "p1",
    });
    shadow.counters = { "-1/-1": 6 };
    return makeState({
        players: [
            makePlayer("p1", {
                library,
                battlefield: [
                    shadow,
                    makeInstance(BEARS, {
                        id: "explorer",
                        controllerId: "p1",
                        ownerId: "p1",
                    }),
                    ...extraBattlefield,
                ],
            }),
            makePlayer("p2"),
        ],
    });
}

/** Answers the open `order-top` head: `keep` on top, `binned` away. */
function answer(state: GameState, keep: string[], binned: string[]): void {
    const head = state.pendingChoices![0];
    expect(head.kind).toBe("order-top");
    applyPendingChoiceSubmit(state, {
        playerId: head.playerId,
        stackItemId: head.stackItemId,
        step: head.step,
        choiceId: head.choiceId,
        cardInstanceIds: keep,
        secondZoneIds: binned,
    });
}

/** Captures every event the engine drains while `run` executes. */
function capturingEvents(state: GameState, run: () => void): GameEvent[] {
    const seen: GameEvent[] = [];
    let pending: GameEvent[] | undefined = state.pendingEvents;
    Object.defineProperty(state, "pendingEvents", {
        configurable: true,
        enumerable: true,
        get: () => pending,
        set: (next: GameEvent[] | undefined) => {
            const before = pending ?? [];
            for (const e of next ?? []) if (!before.includes(e)) seen.push(e);
            pending = next;
        },
    });
    try {
        run();
    } finally {
        Object.defineProperty(state, "pendingEvents", {
            configurable: true,
            enumerable: true,
            writable: true,
            value: pending,
        });
    }
    return seen;
}

const moonshadowTriggers = (state: GameState) =>
    state.stack.filter((s) => s.id !== "s-spell" && s.card.id === MOONSHADOW);

const counters = (state: GameState) =>
    state.players[0].battlefield.find((c) => c.id === "shadow")!.counters?.[
        "-1/-1"
    ] ?? 0;

/** The library-origin graveyard entries — the resolving spell's own trip
 *  off the stack (`fromZone: "stack"`) is not the subject. */
const libraryEntries = (events: GameEvent[]) =>
    events.filter(
        (e): e is Extract<GameEvent, { type: "CARD_PUT_INTO_GRAVEYARD" }> =>
            e.type === "CARD_PUT_INTO_GRAVEYARD" && e.fromZone === "library"
    );

/** The `CARDS_EXILED` batches carrying a library-origin card. */
const libraryExiles = (events: GameEvent[]) =>
    events.filter(
        (e): e is Extract<GameEvent, { type: "CARDS_EXILED" }> =>
            e.type === "CARDS_EXILED" &&
            e.cards.some((c) => c.fromZone === "library")
    );

/** Casts the surveil spell and answers its `order-top` choice. */
function surveil(
    state: GameState,
    count: number,
    keep: string[],
    binned: string[]
): GameEvent[] {
    return withTemporaryDefinition(surveilSpell(count), () =>
        capturingEvents(state, () => {
            pushSpell(state, IMPULSE, "p1");
            resolveTopOfStack(state);
            answer(state, keep, binned);
        })
    );
}

describe("orderTop graveyard leg emits the graveyard-entry event (CR 701.25a / 603.2)", () => {
    it("surveil 1 binning a creature card triggers Moonshadow; resolving it leaves five counters", () => {
        const state = moonshadowBoard([inLibrary("c1", BEARS)]);
        surveil(state, 1, [], ["c1"]);
        expect(state.players[0].graveyard.map((c) => c.id)).toContain("c1");
        expect(moonshadowTriggers(state)).toHaveLength(1);
        while (state.stack.length > 0) resolveTopOfStack(state);
        expect(counters(state)).toBe(5);
    });

    it("emits one CARD_PUT_INTO_GRAVEYARD per binned card, from the library, with its types", () => {
        const state = moonshadowBoard([
            inLibrary("c1", BEARS),
            inLibrary("c2", IMPULSE),
        ]);
        const events = surveil(state, 2, [], ["c1", "c2"]);
        expect(libraryEntries(events)).toEqual([
            expect.objectContaining({
                ownerId: "p1",
                cardInstanceId: "c1",
                cardId: BEARS,
                fromZone: "library",
                types: ["Creature"],
            }),
            expect.objectContaining({
                cardInstanceId: "c2",
                cardId: IMPULSE,
                fromZone: "library",
                types: ["Instant"],
            }),
        ]);
    });

    it("CR 603.2c — surveil 2 binning two permanent cards triggers Moonshadow exactly once", () => {
        const state = moonshadowBoard([
            inLibrary("c1", BEARS),
            inLibrary("c2", BEARS),
        ]);
        surveil(state, 2, [], ["c1", "c2"]);
        expect(moonshadowTriggers(state)).toHaveLength(1);
    });

    it("surveil binning an instant does not trigger Moonshadow", () => {
        const state = moonshadowBoard([inLibrary("c1", IMPULSE)]);
        surveil(state, 1, [], ["c1"]);
        expect(state.players[0].graveyard.map((c) => c.id)).toContain("c1");
        expect(moonshadowTriggers(state)).toHaveLength(0);
    });

    it("CR 701.44a — Explore binning a permanent card triggers Moonshadow", () => {
        const state = moonshadowBoard([inLibrary("c1", BEARS)]);
        withTemporaryDefinition(exploreSpell(), () => {
            pushSpell(state, IMPULSE, "p1", [
                { type: "permanent", id: "explorer" },
            ]);
            resolveTopOfStack(state);
            answer(state, [], ["c1"]);
        });
        expect(state.players[0].graveyard.map((c) => c.id)).toContain("c1");
        expect(moonshadowTriggers(state)).toHaveLength(1);
    });

    it("CR 614 — an exile redirect emits no CARD_PUT_INTO_GRAVEYARD and ONE CARDS_EXILED for the batch", () => {
        const redirector = makeInstance(OWN_EXILE_REDIRECTOR, {
            id: "redirector",
            controllerId: "p1",
            ownerId: "p1",
        });
        const state = moonshadowBoard(
            [inLibrary("c1", BEARS), inLibrary("c2", BEARS)],
            [redirector]
        );
        const events = surveil(state, 2, [], ["c1", "c2"]);
        const exiledIds = state.players[0].exile.map((c) => c.id);
        expect(exiledIds).toEqual(expect.arrayContaining(["c1", "c2"]));
        expect(libraryEntries(events)).toEqual([]);
        const exiled = libraryExiles(events);
        expect(exiled).toHaveLength(1);
        expect(exiled[0]).toEqual({
            type: "CARDS_EXILED",
            cards: [
                {
                    cardInstanceId: "c1",
                    cardId: BEARS,
                    fromZone: "library",
                    ownerId: "p1",
                },
                {
                    cardInstanceId: "c2",
                    cardId: BEARS,
                    fromZone: "library",
                    ownerId: "p1",
                },
            ],
        });
        expect(moonshadowTriggers(state)).toHaveLength(0);
    });

    it("CR 614 — a library redirect emits no graveyard entry, keeps the kept card on top, and reports no library entry (the card never left its library)", () => {
        const state = moonshadowBoard([
            inLibrary("k1", IMPULSE),
            inLibrary("b1", BEARS),
            inLibrary("self1", SELF_LIBRARY_REDIRECTOR),
            inLibrary("u1", IMPULSE),
        ]);
        const events = surveil(state, 3, ["k1"], ["b1", "self1"]);
        const p1 = state.players[0];
        expect(p1.library[0].id).toBe("k1");
        expect(p1.library.map((c) => c.id).sort()).toEqual([
            "k1",
            "self1",
            "u1",
        ]);
        expect(libraryEntries(events).map((e) => e.cardInstanceId)).toEqual([
            "b1",
        ]);
        expect(events.some((e) => e.type === "CARDS_PUT_INTO_LIBRARY")).toBe(
            false
        );
    });
});
