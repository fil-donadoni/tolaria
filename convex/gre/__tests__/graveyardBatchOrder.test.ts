// CR 404.3 (issue #9554) — "If an effect or rule puts two or more cards into
// the same graveyard at the same time, the owner of those cards may arrange
// them in any order."
//
// The batch is one simultaneous event — one resolving instruction (an Effect
// Script Op, a `resolve()` step) or one SBA pass — and is raised as a
// `graveyard-order` prompt at the SBA settle point (`gre/graveyardOrder.ts`).

import { describe, it, expect } from "vitest";
import {
    getPlayer,
    resolveTopOfStack,
    type CardInstanceState,
    type GameState,
} from "../state";
import { activateAbilityOnState } from "../activation";
import { checkStateBasedActions } from "../sba";
import { applyPendingChoiceSubmit } from "../pendingChoiceSubmit";
import { withGraveyardArrivalBatch } from "../graveyardOrder";
import { compactState, expandState } from "../serialize";
import { presentedDefId } from "../copy";
import { getCardByName } from "../../cards";
import {
    makeInstance,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";

const HERMIT_DRUID = getCardByName("Hermit Druid").id;
const SHAPESHIFTER = getCardByName("Volrath's Shapeshifter").id;
const FOREST = getCardByName("Forest").id;
const BEARS = getCardByName("Grizzly Bears").id;
const WURM = getCardByName("Craw Wurm").id;
const BOLT = getCardByName("Lightning Bolt").id;
const LIONS = getCardByName("Savannah Lions").id;
const WRATH = getCardByName("Wrath of God").id;
const NETHER_SHADOW = getCardByName("Nether Shadow").id;

type ReaderZone = "library" | "hand" | "graveyard" | "exile" | "battlefield";

/** Puts an order reader (CR 404.2 — "creature cards above it") owned by
 *  `ownerId` into `zone`: the owner is then asked to arrange (CR 404.3). */
function giveReader(
    state: GameState,
    ownerId: string,
    zone: ReaderZone = "exile",
    cardId: string = NETHER_SHADOW,
    controllerId: string = ownerId
): CardInstanceState {
    const reader = makeInstance(cardId, {
        id: `reader-${ownerId}-${zone}`,
        ownerId,
        controllerId,
        zone,
    });
    const holder = zone === "battlefield" ? controllerId : ownerId;
    const pile = getPlayer(state, holder)[zone];
    if (zone === "library" || zone === "graveyard") pile.unshift(reader);
    else pile.push(reader);
    return reader;
}

function gy(state: GameState, playerId: string): string[] {
    return getPlayer(state, playerId).graveyard.map((c) => c.id);
}

/** Hermit Druid on p1's battlefield, `library` top-first, a {G} floating. */
function druidState(
    library: CardInstanceState[],
    graveyard: CardInstanceState[] = [],
    withReader = true
): { state: GameState; druid: CardInstanceState } {
    const state = makeState();
    if (withReader) giveReader(state, "p1");
    const p1 = getPlayer(state, "p1");
    const druid = makeInstance(HERMIT_DRUID, {
        id: "druid",
        ownerId: "p1",
        controllerId: "p1",
        zone: "battlefield",
    });
    p1.battlefield.push(druid);
    p1.library = library;
    p1.graveyard = graveyard;
    p1.manaPool = { ...p1.manaPool, G: 1 };
    return { state, druid };
}

function lib(cardId: string, id: string): CardInstanceState {
    return makeInstance(cardId, {
        id,
        ownerId: "p1",
        controllerId: "p1",
        zone: "library",
    });
}

function activateDruidAndResolve(state: GameState): void {
    activateAbilityOnState(state, {
        playerId: "p1",
        cardInstanceId: "druid",
        abilityId: "hermit-druid-ability",
    });
    resolveTopOfStack(state);
    checkStateBasedActions(state);
}

function submitOrder(
    state: GameState,
    topmostFirst: string[],
    orderRandomly = false
): void {
    const head = state.pendingChoices![0];
    applyPendingChoiceSubmit(state, {
        playerId: head.playerId,
        stackItemId: head.stackItemId,
        step: head.step,
        choiceId: head.choiceId,
        cardInstanceIds: topmostFirst,
        ...(orderRandomly ? { orderRandomly: true } : {}),
    });
}

describe("CR 404.3 — Hermit Druid's revealed cards are one batch", () => {
    it("prompts the owner; the answer is the graveyard's top-down order above the cards already there", () => {
        const { state } = druidState(
            [
                lib(BEARS, "bears"),
                lib(BOLT, "bolt"),
                lib(WURM, "wurm"),
                lib(FOREST, "forest"),
            ],
            [
                makeInstance(LIONS, {
                    id: "old",
                    ownerId: "p1",
                    controllerId: "p1",
                    zone: "graveyard",
                }),
            ]
        );
        activateDruidAndResolve(state);

        const head = state.pendingChoices?.[0];
        expect(head?.kind).toBe("graveyard-order");
        expect(head?.playerId).toBe("p1");
        expect(head?.stackItemId).toBe("");
        // Topmost first: the engine order (bears in first, wurm last = top).
        expect(head?.candidateIds).toEqual(["wurm", "bolt", "bears"]);
        expect(getPlayer(state, "p1").hand.map((c) => c.id)).toContain(
            "forest"
        );

        submitOrder(state, ["bears", "wurm", "bolt"]);

        // Bottom → top: the pre-existing card stays below the batch.
        expect(gy(state, "p1")).toEqual(["old", "bolt", "wurm", "bears"]);
        expect(state.pendingChoices).toBeUndefined();
        expect(state.pendingGraveyardArrangements).toBeUndefined();
        expect(state.priorityPlayerId).toBe("p1");
    });

    it("refuses an answer that is not a permutation of the batch", () => {
        const { state } = druidState([
            lib(BEARS, "bears"),
            lib(BOLT, "bolt"),
            lib(FOREST, "forest"),
        ]);
        activateDruidAndResolve(state);
        expect(() => submitOrder(state, ["bears"])).toThrow();
        expect(() => submitOrder(state, ["bears", "bears"])).toThrow();
        expect(state.pendingChoices?.[0]?.kind).toBe("graveyard-order");
    });

    it("Volrath's Shapeshifter takes the text of the creature the owner puts on top", () => {
        const { state } = druidState([
            lib(BEARS, "bears"),
            lib(WURM, "wurm"),
            lib(BOLT, "bolt"),
            lib(FOREST, "forest"),
        ]);
        getPlayer(state, "p1").battlefield.push(
            makeInstance(SHAPESHIFTER, {
                id: "shifter",
                ownerId: "p1",
                controllerId: "p1",
                zone: "battlefield",
            })
        );
        activateDruidAndResolve(state);
        // Engine order would leave Lightning Bolt on top (no creature).
        submitOrder(state, ["wurm", "bolt", "bears"]);
        const pile = gy(state, "p1");
        expect(pile[pile.length - 1]).toBe("wurm");
        const shifter = getPlayer(state, "p1").battlefield.find(
            (c) => c.id === "shifter"
        )!;
        expect(presentedDefId(shifter)).toBe(WURM);
    });

    it("survives a save at the prompt (the queue is persisted)", () => {
        const { state } = druidState([
            lib(BEARS, "bears"),
            lib(BOLT, "bolt"),
            lib(FOREST, "forest"),
        ]);
        activateDruidAndResolve(state);
        const round = expandState(compactState(state));
        expect(round.pendingGraveyardArrangements).toEqual(
            state.pendingGraveyardArrangements
        );
        submitOrder(round, ["bears", "bolt"]);
        expect(gy(round, "p1")).toEqual(["bolt", "bears"]);
    });

    it('"Order randomly" draws a seeded permutation server-side', () => {
        const run = (): string[] => {
            const { state } = druidState([
                lib(BEARS, "bears"),
                lib(BOLT, "bolt"),
                lib(WURM, "wurm"),
                lib(LIONS, "lions"),
                lib(FOREST, "forest"),
            ]);
            state.rngSeed = 7;
            state.rngCounter = 0;
            activateDruidAndResolve(state);
            const counter = state.rngCounter;
            submitOrder(state, [], true);
            expect(state.rngCounter).toBeGreaterThan(counter);
            expect(state.pendingChoices).toBeUndefined();
            return gy(state, "p1");
        };
        const first = run();
        expect([...first].sort()).toEqual(["bears", "bolt", "lions", "wurm"]);
        expect(run()).toEqual(first);
    });
});

describe("CR 404.3 — simultaneous deaths", () => {
    function creature(cardId: string, id: string, ownerId: string) {
        return makeInstance(cardId, {
            id,
            ownerId,
            controllerId: ownerId,
            zone: "battlefield",
        });
    }

    it("one SBA pass: two lethal-damaged creatures of one owner prompt that owner", () => {
        const state = makeState();
        const p1 = getPlayer(state, "p1");
        giveReader(state, "p1");
        p1.battlefield.push(
            creature(BEARS, "bears", "p1"),
            creature(LIONS, "lions", "p1")
        );
        p1.battlefield.forEach((c) => (c.damageMarked = 5));
        checkStateBasedActions(state);
        const head = state.pendingChoices?.[0];
        expect(head?.kind).toBe("graveyard-order");
        expect([...(head?.candidateIds ?? [])].sort()).toEqual([
            "bears",
            "lions",
        ]);
    });

    it("a mass destroy over two owners prompts each owner once, APNAP", () => {
        const state = makeState({
            activePlayerId: "p2",
            priorityPlayerId: "p2",
        });
        getPlayer(state, "p1").battlefield.push(
            creature(BEARS, "a-bears", "p1"),
            creature(LIONS, "a-lions", "p1")
        );
        getPlayer(state, "p2").battlefield.push(
            creature(WURM, "b-wurm", "p2"),
            creature(BEARS, "b-bears", "p2")
        );
        giveReader(state, "p1");
        giveReader(state, "p2");
        pushSpell(state, WRATH, "p2");
        resolveTopOfStack(state);
        checkStateBasedActions(state);

        // Active player (p2) first.
        expect(state.pendingChoices?.[0]?.playerId).toBe("p2");
        submitOrder(state, ["b-wurm", "b-bears"]);
        expect(gy(state, "p2").filter((id) => id.startsWith("b-"))).toEqual([
            "b-bears",
            "b-wurm",
        ]);
        expect(state.pendingChoices?.[0]?.playerId).toBe("p1");
        expect(state.pendingChoices?.[0]?.kind).toBe("graveyard-order");
        submitOrder(state, ["a-bears", "a-lions"]);
        expect(gy(state, "p1")).toEqual(["a-lions", "a-bears"]);
        expect(state.pendingChoices).toBeUndefined();
    });
});

describe("CR 404.3 — no prompt when it cannot matter", () => {
    it("a single card", () => {
        const { state } = druidState([lib(BEARS, "bears"), lib(FOREST, "f")]);
        activateDruidAndResolve(state);
        expect(state.pendingChoices).toBeUndefined();
        expect(gy(state, "p1")).toEqual(["bears"]);
    });

    it("a batch of copies of one name", () => {
        const { state } = druidState([
            lib(BEARS, "bears-1"),
            lib(BEARS, "bears-2"),
            lib(FOREST, "f"),
        ]);
        activateDruidAndResolve(state);
        expect(state.pendingChoices).toBeUndefined();
        expect(state.pendingGraveyardArrangements).toBeUndefined();
    });

    it('an effect that says "in a random order" — seeded, no prompt', () => {
        const run = (): string[] => {
            const state = makeState({ rngSeed: 11, rngCounter: 0 });
            const p1 = getPlayer(state, "p1");
            p1.hand = [
                makeInstance(BEARS, { id: "h1", ownerId: "p1", zone: "hand" }),
                makeInstance(BOLT, { id: "h2", ownerId: "p1", zone: "hand" }),
                makeInstance(WURM, { id: "h3", ownerId: "p1", zone: "hand" }),
                makeInstance(LIONS, { id: "h4", ownerId: "p1", zone: "hand" }),
            ];
            withGraveyardArrivalBatch(
                state,
                () => {
                    for (const card of p1.hand.splice(0)) {
                        card.zone = "graveyard";
                        p1.graveyard.push(card);
                    }
                },
                "random"
            );
            expect(state.rngCounter).toBeGreaterThan(0);
            checkStateBasedActions(state);
            expect(state.pendingChoices).toBeUndefined();
            return gy(state, "p1");
        };
        const first = run();
        expect([...first].sort()).toEqual(["h1", "h2", "h3", "h4"]);
        expect(run()).toEqual(first);
    });
});

describe("CR 404.3 — no prompt for an owner with no order reader (CR 404.2)", () => {
    function creature(cardId: string, id: string, ownerId: string) {
        return makeInstance(cardId, {
            id,
            ownerId,
            controllerId: ownerId,
            zone: "battlefield",
        });
    }

    /** Two lethal-damaged creatures of p1's die in one SBA pass. */
    function deathsState(seed = 3): GameState {
        const state = makeState({ rngSeed: seed, rngCounter: 0 });
        const p1 = getPlayer(state, "p1");
        p1.battlefield.push(
            creature(BEARS, "bears", "p1"),
            creature(LIONS, "lions", "p1"),
            creature(WURM, "wurm", "p1")
        );
        p1.battlefield.forEach((c) => (c.damageMarked = 9));
        return state;
    }

    it("a Hermit Druid batch: no prompt, the order is the game's seeded PRNG's", () => {
        const run = (): { pile: string[]; counter: number } => {
            const { state } = druidState(
                [
                    lib(BEARS, "bears"),
                    lib(BOLT, "bolt"),
                    lib(WURM, "wurm"),
                    lib(LIONS, "lions"),
                    lib(FOREST, "forest"),
                ],
                [],
                false
            );
            state.rngSeed = 5;
            state.rngCounter = 0;
            activateDruidAndResolve(state);
            expect(state.pendingChoices).toBeUndefined();
            expect(state.pendingGraveyardArrangements).toBeUndefined();
            return { pile: gy(state, "p1"), counter: state.rngCounter };
        };
        const first = run();
        expect(first.counter).toBeGreaterThan(0);
        expect([...first.pile].sort()).toEqual([
            "bears",
            "bolt",
            "lions",
            "wurm",
        ]);
        expect(run()).toEqual(first);
    });

    it("simultaneous deaths: no prompt, the PRNG decides", () => {
        const state = deathsState();
        checkStateBasedActions(state);
        expect(state.pendingChoices).toBeUndefined();
        expect(state.rngCounter).toBeGreaterThan(0);
        expect([...gy(state, "p1")].sort()).toEqual(["bears", "lions", "wurm"]);
    });

    it("a two-card discard: no prompt, the PRNG decides", () => {
        const state = makeState({ rngSeed: 2, rngCounter: 0 });
        const p1 = getPlayer(state, "p1");
        p1.hand = [
            makeInstance(BEARS, { id: "h1", ownerId: "p1", zone: "hand" }),
            makeInstance(BOLT, { id: "h2", ownerId: "p1", zone: "hand" }),
        ];
        withGraveyardArrivalBatch(state, () => {
            for (const card of p1.hand.splice(0)) {
                card.zone = "graveyard";
                p1.graveyard.push(card);
            }
        });
        checkStateBasedActions(state);
        expect(state.pendingChoices).toBeUndefined();
        expect(state.rngCounter).toBeGreaterThan(0);
        expect([...gy(state, "p1")].sort()).toEqual(["h1", "h2"]);
    });

    it.each<ReaderZone>([
        "library",
        "hand",
        "graveyard",
        "exile",
        "battlefield",
    ])("an order reader the owner owns in the %s raises the prompt", (zone) => {
        const state = deathsState();
        giveReader(state, "p1", zone);
        checkStateBasedActions(state);
        expect(state.pendingChoices?.[0]?.kind).toBe("graveyard-order");
        expect(state.pendingChoices?.[0]?.playerId).toBe("p1");
    });

    it("an order reader on the stack raises the prompt", () => {
        const state = deathsState();
        pushSpell(state, getCardByName("Shallow Grave").id, "p1");
        checkStateBasedActions(state);
        expect(state.pendingChoices?.[0]?.kind).toBe("graveyard-order");
    });

    it("an order reader only in the opponent's deck raises no prompt", () => {
        const state = deathsState();
        giveReader(state, "p2", "library");
        giveReader(state, "p2", "battlefield");
        checkStateBasedActions(state);
        expect(state.pendingChoices).toBeUndefined();
    });

    it("a reader the owner controls but does not own counts", () => {
        const state = deathsState();
        giveReader(state, "p2", "battlefield", NETHER_SHADOW, "p1");
        checkStateBasedActions(state);
        expect(state.pendingChoices?.[0]?.playerId).toBe("p1");
    });

    it("a reader the owner controls as a copy counts", () => {
        const state = deathsState();
        const copy = giveReader(state, "p1", "battlefield", BEARS);
        copy.copiedFrom = BEARS;
        copy.card = { ...copy.card, id: SHAPESHIFTER } as typeof copy.card;
        checkStateBasedActions(state);
        expect(state.pendingChoices?.[0]?.playerId).toBe("p1");
    });

    it("a reader the owner owns under a copy of a non-reader counts", () => {
        const state = deathsState();
        const copy = giveReader(state, "p1", "battlefield", BEARS);
        copy.copiedFrom = NETHER_SHADOW;
        checkStateBasedActions(state);
        expect(state.pendingChoices?.[0]?.playerId).toBe("p1");
    });

    it("a reader the owner owns face down counts", () => {
        const state = deathsState();
        const hidden = giveReader(state, "p1", "exile", BEARS);
        hidden.faceDown = true;
        hidden.faceDownOf = NETHER_SHADOW;
        checkStateBasedActions(state);
        expect(state.pendingChoices?.[0]?.playerId).toBe("p1");
    });

    it.each([
        "Thought Shucker",
        "Dragon's Rage Channeler",
        "Firebolt",
        "Murktide Regent",
    ])(
        "%s (threshold, delirium, flashback, delve) alone raises no prompt",
        (name) => {
            const state = deathsState();
            giveReader(state, "p1", "hand", getCardByName(name).id);
            checkStateBasedActions(state);
            expect(state.pendingChoices).toBeUndefined();
        }
    );

    it("one event over both graveyards judges each owner apart", () => {
        const state = makeState({
            activePlayerId: "p1",
            priorityPlayerId: "p1",
            rngSeed: 4,
            rngCounter: 0,
        });
        getPlayer(state, "p1").battlefield.push(
            creature(BEARS, "a-bears", "p1"),
            creature(LIONS, "a-lions", "p1")
        );
        getPlayer(state, "p2").battlefield.push(
            creature(WURM, "b-wurm", "p2"),
            creature(BEARS, "b-bears", "p2")
        );
        giveReader(state, "p2", "library");
        pushSpell(state, WRATH, "p1");
        resolveTopOfStack(state);
        checkStateBasedActions(state);
        expect(state.rngCounter).toBeGreaterThan(0);
        expect(state.pendingChoices).toHaveLength(1);
        expect(state.pendingChoices?.[0]?.playerId).toBe("p2");
        expect(state.pendingGraveyardArrangements).toHaveLength(1);
    });

    it("the auto-order preference keeps the arrival order, unshuffled", () => {
        const state = deathsState();
        state.autoOrderSeatIds = ["p1"];
        checkStateBasedActions(state);
        expect(state.pendingChoices).toBeUndefined();
        expect(state.rngCounter).toBe(0);
        expect(gy(state, "p1")).toEqual(["bears", "lions", "wurm"]);
    });
});
