// CARDS_EXILED event (issue #1558, CR 400.1 / 603.3b / 608.2i) — batching
// semantics at the emission plumbing in state.ts. The official Laelia, the
// Blade Reforged ruling: "This ability triggers only once for each time
// cards are put into exile this way, no matter how many cards were exiled at
// the same time." This suite proves the CHOKE POINT gets that right — one
// event per exile OCCURRENCE, never one per card — independent of any
// consuming card. Laelia's own trigger-side consumer behavior (scope,
// fromZone filtering, the self-feeding attack->exile->counter loop) is
// exercised separately in
// `convex/cards/sets/c21/__tests__/red.test.ts`.
import { describe, it, expect, beforeAll } from "vitest";
import type { CardInstanceState, GameState } from "../state";
import type { PendingTarget } from "../state";
import {
    buildSpellContext,
    exileWithAttachments,
    flushPendingEvents,
    payExileThisCost,
    payGraveyardCostCards,
    payMayPayCost,
    sendStackItemToGraveyard,
} from "../state";
import { payAlternativeCostHandChoice } from "../activation";
import { buildDelveExileChoice, collapseForcedDelvePick } from "../payWith";
import { finalizeTargetSelection, tryAutoCommitPendingCast } from "../../game";
import { checkStateBasedActions } from "../sba";
import { applyMayPaySubmit } from "../pendingChoiceSubmit";
import { resolveTopOfStack } from "../state";
import { getCardByName, registerTokenDefinition } from "../../cards";
import { cardsExiledTrigger } from "../../cards/abilities/triggers/cardsExiledTrigger";
import type {
    CardDefinition,
    ExpandedCardDefinition,
    GameEvent,
} from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";

const OWN_GRAVEYARD_REDIRECTOR_ID = "test-cards-exiled-own-graveyard-bound";
const P1_SORCERY_ID = "test-cards-exiled-p1-sorcery";

// "If a card would be put into YOUR graveyard from anywhere, exile that card
// instead" (Yawgmoth's Will's shape, mirrors graveyardBoundReplacement.test.ts).
const ownGraveyardRedirector: CardDefinition = {
    id: OWN_GRAVEYARD_REDIRECTOR_ID,
    name: "Test CARDS_EXILED Own-Graveyard Redirector",
    rarity: "common",
    types: ["Artifact"],
    replacementEffects: [
        {
            id: "test-cards-exiled-own-graveyard-redirect",
            oracleText:
                "If a card would be put into your graveyard from anywhere, exile that card instead.",
            eventKind: "graveyard-bound",
            appliesTo: (event, self) => {
                if (event.kind !== "graveyard-bound") return false;
                return event.ownerId === self.controllerId;
            },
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
};

const p1Sorcery: CardDefinition = {
    id: P1_SORCERY_ID,
    name: "Test CARDS_EXILED P1 Sorcery",
    rarity: "common",
    types: ["Sorcery"],
};

beforeAll(() => {
    registerTokenDefinition(ownGraveyardRedirector);
    registerTokenDefinition(p1Sorcery);
});

function redirector(id: string, controllerId: string): CardInstanceState {
    return {
        id,
        card: { id: OWN_GRAVEYARD_REDIRECTOR_ID },
        types: ["Artifact"],
        subtypes: [],
        staticAbilities: [],
        controllerId,
        ownerId: controllerId,
        zone: "battlefield",
        isTapped: false,
    };
}

function bystanderCard(
    id: string,
    ownerId: string,
    zone: CardInstanceState["zone"]
): CardInstanceState {
    return {
        id,
        card: { id: `def-${id}` },
        types: ["Sorcery"],
        subtypes: [],
        staticAbilities: [],
        controllerId: ownerId,
        ownerId,
        zone,
        isTapped: false,
    };
}

function cardsExiledEvents(
    events: GameEvent[]
): Extract<GameEvent, { type: "CARDS_EXILED" }>[] {
    return events.filter(
        (e): e is Extract<GameEvent, { type: "CARDS_EXILED" }> =>
            e.type === "CARDS_EXILED"
    );
}

describe("CARDS_EXILED emission (issue #1558, CR 400.1 / 603.3b / 608.2i)", () => {
    it("millCards batches 3 simultaneously-redirected mills into ONE CARDS_EXILED event, not 3", () => {
        const library = [
            bystanderCard("c1", "p1", "library"),
            bystanderCard("c2", "p1", "library"),
            bystanderCard("c3", "p1", "library"),
        ];
        const state = makeState({
            players: [
                makePlayer("p1", {
                    library,
                    battlefield: [redirector("src1", "p1")],
                }),
                makePlayer("p2"),
            ],
        });
        const stackItem = pushSpell(state, OWN_GRAVEYARD_REDIRECTOR_ID, "p1");
        const ctx = buildSpellContext(state, stackItem);
        ctx.millCards("p1", 3);
        expect(state.players[0].exile).toHaveLength(3);
        expect(state.players[0].graveyard).toHaveLength(0);
        const exiledEvents = cardsExiledEvents(flushPendingEvents(state));
        expect(exiledEvents).toHaveLength(1);
        expect(exiledEvents[0].cards).toHaveLength(3);
        expect(
            exiledEvents[0].cards.map((c) => c.cardInstanceId).sort()
        ).toEqual(["c1", "c2", "c3"]);
        for (const c of exiledEvents[0].cards) {
            expect(c.fromZone).toBe("library");
            expect(c.ownerId).toBe("p1");
        }
    });

    it("moveCardsById batches a 3-card library->exile move into ONE event (issue #3235 — the exileTopOfLibrary Op's primitive)", () => {
        const library = [
            bystanderCard("c1", "p1", "library"),
            bystanderCard("c2", "p1", "library"),
            bystanderCard("c3", "p1", "library"),
        ];
        const state = makeState({
            players: [makePlayer("p1", { library }), makePlayer("p2")],
        });
        const stackItem = pushSpell(state, P1_SORCERY_ID, "p1");
        const ctx = buildSpellContext(state, stackItem);
        // "Exile the top three cards of your library" is ONE instruction and
        // therefore ONE occurrence (CR 603.3b / 608.2i). A `moveCardById` loop
        // emits three events instead, which is exactly how Laelia, the Blade
        // Reforged gets three counters off a single three-card exile — the
        // defect the batched primitive exists to prevent (PR #3549 review).
        const moved = ctx.moveCardsById(
            "p1",
            ["c1", "c2", "c3"],
            "library",
            "exile"
        );
        expect(moved).toEqual(["c1", "c2", "c3"]);
        expect(state.players[0].exile.map((c) => c.id)).toEqual([
            "c1",
            "c2",
            "c3",
        ]);
        const exiledEvents = cardsExiledEvents(flushPendingEvents(state));
        expect(exiledEvents).toHaveLength(1);
        expect(exiledEvents[0].cards.map((c) => c.cardInstanceId)).toEqual([
            "c1",
            "c2",
            "c3",
        ]);
        for (const c of exiledEvents[0].cards) {
            expect(c.fromZone).toBe("library");
            expect(c.ownerId).toBe("p1");
        }
    });

    it("moveCardsById emits NOTHING when the destination is not exile, and skips an id that is not in `from` (CR 608.2b)", () => {
        const library = [bystanderCard("c1", "p1", "library")];
        const state = makeState({
            players: [makePlayer("p1", { library }), makePlayer("p2")],
        });
        const stackItem = pushSpell(state, P1_SORCERY_ID, "p1");
        const ctx = buildSpellContext(state, stackItem);
        const moved = ctx.moveCardsById(
            "p1",
            ["c1", "not-there"],
            "library",
            "hand"
        );
        expect(moved).toEqual(["c1"]);
        expect(cardsExiledEvents(flushPendingEvents(state))).toHaveLength(0);
    });

    it("millCards emits NOTHING when no cards are redirected (plain mill to graveyard)", () => {
        const library = [bystanderCard("c1", "p1", "library")];
        const state = makeState({
            players: [makePlayer("p1", { library }), makePlayer("p2")],
        });
        const stackItem = pushSpell(state, P1_SORCERY_ID, "p1");
        const ctx = buildSpellContext(state, stackItem);
        ctx.millCards("p1", 1);
        expect(cardsExiledEvents(flushPendingEvents(state))).toHaveLength(0);
    });

    it("exileWithAttachments batches a host + its Aura into ONE CARDS_EXILED event (CR 701.13)", () => {
        const host: CardInstanceState = {
            id: "host",
            card: { id: "def-host" },
            types: ["Creature"],
            subtypes: [],
            power: 2,
            toughness: 2,
            staticAbilities: [],
            controllerId: "p1",
            ownerId: "p1",
            zone: "battlefield",
            isTapped: false,
        };
        const aura: CardInstanceState = {
            id: "aura",
            card: { id: "def-aura" },
            types: ["Enchantment"],
            subtypes: ["Aura"],
            staticAbilities: [],
            controllerId: "p1",
            ownerId: "p1",
            zone: "battlefield",
            isTapped: false,
            attachedTo: "host",
        };
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [host, aura] }),
                makePlayer("p2"),
            ],
        });
        exileWithAttachments(state, "host", {
            sourceId: "source",
            returnTapped: false,
        });
        expect(state.players[0].exile.map((c) => c.id).sort()).toEqual([
            "aura",
            "host",
        ]);
        const exiledEvents = cardsExiledEvents(flushPendingEvents(state));
        expect(exiledEvents).toHaveLength(1);
        expect(
            exiledEvents[0].cards.map((c) => c.cardInstanceId).sort()
        ).toEqual(["aura", "host"]);
        for (const c of exiledEvents[0].cards) {
            expect(c.fromZone).toBe("battlefield");
            expect(c.ownerId).toBe("p1");
        }
    });

    it("ctx.exile emits a single-card CARDS_EXILED entry with fromZone battlefield", () => {
        const host: CardInstanceState = {
            id: "host",
            card: { id: "def-host" },
            types: ["Creature"],
            subtypes: [],
            power: 1,
            toughness: 1,
            staticAbilities: [],
            controllerId: "p1",
            ownerId: "p1",
            zone: "battlefield",
            isTapped: false,
        };
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [host] }),
                makePlayer("p2"),
            ],
        });
        const stackItem = pushSpell(state, P1_SORCERY_ID, "p1");
        const ctx = buildSpellContext(state, stackItem);
        ctx.exile({ type: "permanent", id: "host" });
        const exiledEvents = cardsExiledEvents(flushPendingEvents(state));
        expect(exiledEvents).toHaveLength(1);
        expect(exiledEvents[0].cards).toEqual([
            {
                cardInstanceId: "host",
                cardId: "def-host",
                fromZone: "battlefield",
                ownerId: "p1",
            },
        ]);
    });

    it("ctx.exileFaceDown (the impulse-draw primitive) emits a single-card CARDS_EXILED entry with fromZone library", () => {
        const library = [bystanderCard("top", "p1", "library")];
        const state = makeState({
            players: [makePlayer("p1", { library }), makePlayer("p2")],
        });
        const stackItem = pushSpell(state, P1_SORCERY_ID, "p1");
        const ctx = buildSpellContext(state, stackItem);
        ctx.exileFaceDown("p1", "top", "library", "p1", "face-down-exile");
        const exiledEvents = cardsExiledEvents(flushPendingEvents(state));
        expect(exiledEvents).toHaveLength(1);
        expect(exiledEvents[0].cards).toEqual([
            {
                cardInstanceId: "top",
                cardId: "def-top",
                fromZone: "library",
                ownerId: "p1",
            },
        ]);
    });
});

// A permanent watching every exile occurrence off the battlefield or the stack:
// each CARDS_EXILED it sees puts ONE trigger on the stack (CR 603.2c), so the
// stack count is the event count, read through the real trigger scan.
const EXILE_WATCHER_ID = "test-cards-exiled-battlefield-watcher";
// Rest in Peace (RTR 18): "If a card or token would be put into a graveyard
// from anywhere, exile it instead."
const REST_IN_PEACE_ID = "37c2b1d1-faa0-40fd-82f4-216604ce7635";
const exileWatcher: ExpandedCardDefinition = {
    id: EXILE_WATCHER_ID,
    name: "Test CARDS_EXILED Battlefield Watcher",
    rarity: "common",
    types: ["Artifact"],
    triggeredAbilities: [
        cardsExiledTrigger({
            id: "watch",
            oracleText:
                "Whenever one or more cards are put into exile from the battlefield or the stack, do nothing.",
            scope: "any",
            fromZones: ["battlefield", "stack"],
            resolve: () => {},
        }),
    ],
};

function zeroToughnessCreature(id: string): CardInstanceState {
    return {
        id,
        card: { id: `def-${id}` },
        types: ["Creature"],
        subtypes: [],
        power: 1,
        toughness: 0,
        staticAbilities: [],
        controllerId: "p1",
        ownerId: "p1",
        zone: "battlefield",
        isTapped: false,
    };
}

function watcherTriggersOnStack(state: GameState): number {
    return state.stack.filter((item) => item.triggerSourceId === "watcher")
        .length;
}

describe("CARDS_EXILED from the battlefield-departure funnel (CR 406.2 / 603.2c / 704.3)", () => {
    beforeAll(() => registerTokenDefinition(exileWatcher));

    function boardWithRestInPeace(creatures: CardInstanceState[]) {
        return makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [
                        makeInstance(REST_IN_PEACE_ID, { id: "rip" }),
                        ...creatures,
                    ],
                }),
                makePlayer("p2", {
                    battlefield: [
                        makeInstance(EXILE_WATCHER_ID, {
                            id: "watcher",
                            controllerId: "p2",
                        }),
                    ],
                }),
            ],
        });
    }

    it("an SBA death Rest in Peace redirects to exile fires the event once", () => {
        const state = boardWithRestInPeace([zeroToughnessCreature("dying")]);
        checkStateBasedActions(state);
        expect(state.players[0].exile.map((c) => c.id)).toEqual(["dying"]);
        expect(watcherTriggersOnStack(state)).toBe(1);
    });

    it("two creatures dying in one SBA pass under Rest in Peace are ONE exile occurrence", () => {
        const state = boardWithRestInPeace([
            zeroToughnessCreature("a"),
            zeroToughnessCreature("b"),
        ]);
        checkStateBasedActions(state);
        expect(state.players[0].exile.map((c) => c.id).sort()).toEqual([
            "a",
            "b",
        ]);
        expect(watcherTriggersOnStack(state)).toBe(1);
    });

    it("a sacrifice Rest in Peace redirects reports one battlefield exile, with no second emit from the caller", () => {
        const state = boardWithRestInPeace([
            { ...zeroToughnessCreature("victim"), toughness: 2 },
        ]);
        const stackItem = pushSpell(state, P1_SORCERY_ID, "p1");
        const ctx = buildSpellContext(state, stackItem);
        ctx.sacrifice("victim");
        const exiledEvents = cardsExiledEvents(flushPendingEvents(state));
        expect(exiledEvents).toHaveLength(1);
        expect(exiledEvents[0].cards).toEqual([
            {
                cardInstanceId: "victim",
                cardId: "def-victim",
                fromZone: "battlefield",
                ownerId: "p1",
            },
        ]);
    });

    it("a spell card Rest in Peace exiles off the stack reports fromZone stack", () => {
        const state = boardWithRestInPeace([]);
        const stackItem = pushSpell(state, P1_SORCERY_ID, "p1");
        state.stack = state.stack.filter((i) => i.id !== stackItem.id);
        sendStackItemToGraveyard(state, stackItem);
        expect(state.players[0].exile.map((c) => c.id)).toEqual([stackItem.id]);
        const exiledEvents = cardsExiledEvents(flushPendingEvents(state));
        expect(exiledEvents).toHaveLength(1);
        expect(exiledEvents[0].cards[0]).toMatchObject({
            cardInstanceId: stackItem.id,
            fromZone: "stack",
            ownerId: "p1",
        });
    });

    // CR 111.6 / 108.2b — a token isn't a card, so its exile is no "card put
    // into exile"; a card exiled beside it still is.
    it("a token exiled from the battlefield is no card put into exile (CR 111.6)", () => {
        const state = boardWithRestInPeace([
            { ...zeroToughnessCreature("token"), isToken: true },
        ]);
        checkStateBasedActions(state);
        expect(state.players[0].battlefield.map((c) => c.id)).toEqual(["rip"]);
        expect(watcherTriggersOnStack(state)).toBe(0);
    });

    it("a token and a card exiled together report the card alone (CR 111.6)", () => {
        const state = boardWithRestInPeace([
            { ...zeroToughnessCreature("token"), isToken: true },
            zeroToughnessCreature("card"),
        ]);
        checkStateBasedActions(state);
        expect(watcherTriggersOnStack(state)).toBe(1);
        const trigger = state.stack.find(
            (item) => item.triggerSourceId === "watcher"
        );
        const event = trigger?.triggerEvent as
            | Extract<GameEvent, { type: "CARDS_EXILED" }>
            | undefined;
        expect(event?.cards.map((c) => c.cardInstanceId)).toEqual(["card"]);
    });
});

// Ketramose, the New Dawn: "Whenever one or more cards are put into exile from
// graveyards and/or the battlefield during your turn, you draw a card and lose
// 1 life." — the card's own expanded ability, through the real exile primitive
// and trigger scan (issue #12793).
describe("cards-exiled during your turn (CR 603.2)", () => {
    const KETRAMOSE_ID = "cffae8d0-7b4e-42ed-8124-24a86b38f490";

    function ketramoseTriggers(activePlayerId: string): number {
        const state = makeState({
            activePlayerId,
            players: [
                makePlayer("p1", {
                    battlefield: [makeInstance(KETRAMOSE_ID, { id: "ketra" })],
                }),
                makePlayer("p2", {
                    battlefield: [
                        {
                            ...zeroToughnessCreature("victim"),
                            toughness: 2,
                            controllerId: "p2",
                            ownerId: "p2",
                        },
                    ],
                }),
            ],
        });
        const stackItem = pushSpell(state, P1_SORCERY_ID, "p1");
        buildSpellContext(state, stackItem).exile({
            type: "permanent",
            id: "victim",
        });
        expect(state.players[1].exile.map((c) => c.id)).toEqual(["victim"]);
        checkStateBasedActions(state);
        return state.stack.filter((item) => item.triggerSourceId === "ketra")
            .length;
    }

    it("an exile on the controller's turn fires it; on an opponent's it does not", () => {
        expect(ketramoseTriggers("p1")).toBe(1);
        expect(ketramoseTriggers("p2")).toBe(0);
    });
});

// ─── A card exiled to pay a COST (CR 406.2 / 603.2c) ──────────────────────
// CR 406.2 — to exile an object is to put it into exile from whatever zone it
// is in; nothing exempts a cost. Each payment is ONE occurrence (CR 603.2c):
// one CARDS_EXILED however many cards it moved.

const TREASURE_CRUISE_ID = "7a59d4b1-6cf4-44ec-8a96-1bb7094fea21"; // {7}{U}, delve
const ISLAND_ID = "90a57c0e-fa61-45ef-955d-d296403967d5";
const MOUNTAIN_ID = "eace2c85-976c-425e-9800-5a6ccbd91b56";
const KETRAMOSE_ID = "cffae8d0-7b4e-42ed-8124-24a86b38f490";
const MARCH_ID = "553fb946-2706-475b-89f9-e4355ec9ea2b"; // March of Otherworldly Light
const BEAR_ID = "ce2d603a-3231-4a8c-bf39-1617586ea870"; // Grizzly Bears

function costCard(
    id: string,
    zone: "hand" | "graveyard",
    ownerId = "p1"
): CardInstanceState {
    return makeInstance(MOUNTAIN_ID, {
        id,
        controllerId: ownerId,
        ownerId,
        zone,
    });
}

/** "Whenever one or more cards are put into exile from <zone>" — the commit
 *  drains its events into triggers, so a cast-commit test counts these. */
function costZoneWatcher(zone: "hand" | "graveyard"): ExpandedCardDefinition {
    return {
        id: `test-cards-exiled-${zone}-watcher`,
        name: `Test CARDS_EXILED ${zone} Watcher`,
        rarity: "common",
        types: ["Artifact"],
        triggeredAbilities: [
            cardsExiledTrigger({
                id: `watch-${zone}`,
                oracleText: `Whenever one or more cards are put into exile from a ${zone}, do nothing.`,
                scope: "any",
                fromZones: [zone],
                resolve: () => {},
            }),
        ],
    };
}

function onlyExileEvent(state: GameState) {
    const events = cardsExiledEvents(flushPendingEvents(state));
    expect(events).toHaveLength(1);
    return events[0].cards.map((c) => `${c.fromZone}:${c.cardInstanceId}`);
}

describe("CARDS_EXILED from a cost payment (CR 406.2 / 603.2c)", () => {
    beforeAll(() => {
        registerTokenDefinition(costZoneWatcher("hand"));
        registerTokenDefinition(costZoneWatcher("graveyard"));
    });
    const watcher = (zone: "hand" | "graveyard") =>
        makeInstance(costZoneWatcher(zone).id, {
            id: "watcher",
            controllerId: "p2",
            ownerId: "p2",
        });
    const watcherTriggers = (state: GameState) =>
        state.stack.filter((i) => i.triggerSourceId === "watcher").length;

    function delveBoard(
        battlefield: CardInstanceState[] = [],
        opponentBattlefield: CardInstanceState[] = []
    ) {
        const spell = makeInstance(TREASURE_CRUISE_ID, {
            id: "cruise",
            controllerId: "p1",
            ownerId: "p1",
            zone: "hand",
        });
        const state = makeState({
            players: [
                makePlayer("p1", {
                    hand: [spell],
                    battlefield,
                    graveyard: Array.from({ length: 7 }, (_, i) =>
                        costCard(`gy${i}`, "graveyard")
                    ),
                }),
                makePlayer("p2", { battlefield: opponentBattlefield }),
            ],
            activePlayerId: "p1",
            priorityPlayerId: "p1",
        });
        const player = state.players[0];
        const cost: Record<string, number> = { X: 7, U: 1 };
        const choice = buildDelveExileChoice(player, spell, cost, spell.id, 7)!;
        collapseForcedDelvePick(player, spell.id, choice, cost);
        player.manaPool = { W: 0, U: 1, B: 0, R: 0, G: 0, C: 0 };
        state.pendingCast = {
            playerId: "p1",
            cardInstanceId: "cruise",
            manaCost: cost,
            tappedLandIds: [],
            exileFromGraveyardChoice: choice,
        };
        return state;
    }

    it("delve's seven-card graveyard exile at cast commit triggers a watcher ONCE", () => {
        const state = delveBoard([], [watcher("graveyard")]);
        tryAutoCommitPendingCast(state, "p1");
        expect(state.players[0].exile).toHaveLength(7);
        expect(watcherTriggers(state)).toBe(1);
    });

    it("Ketramose triggers once on its controller's turn when delve exiles from the graveyard", () => {
        const state = delveBoard([
            makeInstance(KETRAMOSE_ID, { id: "ketramose", controllerId: "p1" }),
            makeInstance(ISLAND_ID, { id: "isle", controllerId: "p1" }),
        ]);
        tryAutoCommitPendingCast(state, "p1");
        checkStateBasedActions(state);
        expect(
            state.stack.filter((i) => i.triggerSourceId === "ketramose")
        ).toHaveLength(1);
    });

    it("a two-card hand exile pick at cast commit triggers a hand watcher ONCE", () => {
        const spell = makeInstance(MARCH_ID, {
            id: "march",
            controllerId: "p1",
            ownerId: "p1",
            zone: "hand",
        });
        const lion = (id: string) =>
            makeInstance(getCardByName("Lion Sash")!.id, {
                id,
                controllerId: "p1",
                ownerId: "p1",
                zone: "hand",
            });
        const state = makeState({
            players: [
                makePlayer("p1", { hand: [spell, lion("w0"), lion("w1")] }),
                makePlayer("p2", {
                    battlefield: [
                        watcher("hand"),
                        makeInstance(BEAR_ID, {
                            id: "victim",
                            controllerId: "p2",
                            ownerId: "p2",
                        }),
                    ],
                }),
            ],
            activePlayerId: "p1",
            priorityPlayerId: "p1",
        });
        const pt: PendingTarget = {
            playerId: "p1",
            cardInstanceId: spell.id,
            targetType: "any",
            count: 1,
            selected: [{ type: "permanent", id: "victim" }] as never,
            chosenX: 4,
        };
        state.pendingTarget = pt;
        finalizeTargetSelection(state, pt, "p1");
        // No land: the shortfall forces both white cards, collapsed at park.
        expect(state.pendingCast?.exileFromGraveyardChoice?.zone).toBe("hand");
        state.players[0].manaPool = { W: 1, U: 0, B: 0, R: 0, G: 0, C: 0 };
        tryAutoCommitPendingCast(state, "p1");
        expect(state.players[0].exile.map((c) => c.id).sort()).toEqual([
            "w0",
            "w1",
        ]);
        expect(watcherTriggers(state)).toBe(1);
    });

    it("an alternative cost's hand exile is ONE event (payAlternativeCostHandChoice)", () => {
        const state = makeState({
            players: [
                makePlayer("p1", {
                    hand: [costCard("h0", "hand"), costCard("h1", "hand")],
                }),
                makePlayer("p2"),
            ],
        });
        expect(
            payAlternativeCostHandChoice(state, "p1", {
                action: "exile",
                requirements: [{ filter: {}, count: 2 }],
                excludeInstanceId: "spell",
                pickedCardIds: ["h0", "h1"],
            })
        ).toBe(true);
        expect(onlyExileEvent(state)).toEqual(["hand:h0", "hand:h1"]);
    });

    it("a graveyard exile cost is ONE event (payGraveyardCostCards)", () => {
        const state = makeState({
            players: [
                makePlayer("p1", {
                    graveyard: [
                        costCard("g0", "graveyard"),
                        costCard("g1", "graveyard"),
                    ],
                }),
                makePlayer("p2"),
            ],
        });
        payGraveyardCostCards(state, state.players[0], ["g0", "g1"], undefined);
        expect(onlyExileEvent(state)).toEqual(["graveyard:g0", "graveyard:g1"]);
    });

    it('"Exile this card" from the graveyard and from the hand each report it (payExileThisCost)', () => {
        const state = makeState({
            players: [
                makePlayer("p1", {
                    hand: [costCard("guide", "hand")],
                    graveyard: [costCard("embalmer", "graveyard")],
                }),
                makePlayer("p2"),
            ],
        });
        const player = state.players[0];
        expect(payExileThisCost(state, player, "embalmer", "graveyard")).toBe(
            true
        );
        expect(onlyExileEvent(state)).toEqual(["graveyard:embalmer"]);
        expect(payExileThisCost(state, player, "guide", "hand")).toBe(true);
        expect(onlyExileEvent(state)).toEqual(["hand:guide"]);
    });

    it("a may-pay hand exile leg is ONE event (payMayPayCost)", () => {
        const state = makeState({
            players: [
                makePlayer("p1", {
                    hand: [costCard("h0", "hand"), costCard("h1", "hand")],
                }),
                makePlayer("p2"),
            ],
        });
        payMayPayCost(state, "p1", {
            hand: {
                action: "exile",
                requirements: [{ filter: {}, count: 2 }],
            },
        });
        expect(onlyExileEvent(state)).toEqual(["hand:h0", "hand:h1"]);
    });

    it("a may-pay graveyard exile leg is ONE event (payMayPayCost)", () => {
        const state = makeState({
            players: [
                makePlayer("p1", {
                    graveyard: [
                        costCard("g0", "graveyard"),
                        costCard("g1", "graveyard"),
                    ],
                }),
                makePlayer("p2"),
            ],
        });
        payMayPayCost(
            state,
            "p1",
            { graveyard: { action: "exile-chosen", filter: {}, count: 2 } },
            undefined,
            undefined,
            undefined,
            ["g0", "g1"]
        );
        expect(onlyExileEvent(state)).toEqual(["graveyard:g0", "graveyard:g1"]);
    });
});

// ─── A sweep written as data is ONE exile event (CR 603.2c) ───────────────
// "Destroy all …" / "Exile all …" is one simultaneous event: a forEach that
// destroys or exiles each member reports every card it puts into exile —
// directly or through Rest in Peace — in a single CARDS_EXILED, so
// Ketramose's "whenever one or more cards are put into exile" triggers once.
// Ketramose is indestructible: only the exile sweep takes it too.
describe("a destroy-all or exile-all sweep is one exile event (CR 603.2c)", () => {
    const sweepBoard = (
        spellName: string,
        options: { restInPeace: boolean; victims: "bears" | "lands" }
    ) => {
        const victimId = options.victims === "bears" ? BEAR_ID : MOUNTAIN_ID;
        const state = makeState({
            activePlayerId: "p1",
            players: [
                makePlayer("p1", {
                    battlefield: [
                        makeInstance(KETRAMOSE_ID, { id: "ketramose" }),
                        ...(options.restInPeace
                            ? [makeInstance(REST_IN_PEACE_ID, { id: "rip" })]
                            : []),
                    ],
                }),
                makePlayer("p2", {
                    battlefield: [0, 1, 2].map((i) =>
                        makeInstance(victimId, {
                            id: `victim${i}`,
                            controllerId: "p2",
                            ownerId: "p2",
                        })
                    ),
                }),
            ],
        });
        pushSpell(state, getCardByName(spellName)!.id, "p1");
        return state;
    };

    /** Resolves the sweep; returns the Ketramose triggers it put on the
     *  stack and the cards each of their events reports. */
    function resolveSweep(state: GameState) {
        resolveTopOfStack(state);
        checkStateBasedActions(state);
        const triggers = state.stack.filter(
            (i) => i.triggerSourceId === "ketramose"
        );
        const reported = triggers.map((t) =>
            (
                t.triggerEvent as Extract<GameEvent, { type: "CARDS_EXILED" }>
            ).cards
                .map((c) => c.cardInstanceId)
                .sort()
        );
        return { triggers: triggers.length, reported };
    }

    it.each([
        [
            "Sunfall",
            false,
            "bears",
            ["ketramose", "victim0", "victim1", "victim2"],
        ],
        ["Wrath of God", true, "bears", ["victim0", "victim1", "victim2"]],
        ["Jokulhaups", true, "bears", ["victim0", "victim1", "victim2"]],
        ["Armageddon", true, "lands", ["victim0", "victim1", "victim2"]],
        ["Damnation", true, "bears", ["victim0", "victim1", "victim2"]],
        ["Obliterate", true, "bears", ["victim0", "victim1", "victim2"]],
    ] as const)(
        "%s (Rest in Peace: %s) triggers Ketramose once, naming every card",
        (spellName, restInPeace, victims, exiled) => {
            const state = sweepBoard(spellName, { restInPeace, victims });
            const { triggers, reported } = resolveSweep(state);
            expect(triggers).toBe(1);
            expect(reported).toEqual([[...exiled]]);
        }
    );

    // "For each creature, you may spare it; exile each one you don't" — the
    // body suspends on every member's choice, so the batch closes at each
    // suspension: every card is still reported exactly once.
    const SPARE_SWEEP_ID = "test-cards-exiled-spare-sweep";
    const spareSweep: CardDefinition = {
        id: SPARE_SWEEP_ID,
        name: "Test CARDS_EXILED Spare Sweep",
        rarity: "common",
        types: ["Sorcery"],
        effects: [
            {
                op: "forEach",
                select: {
                    set: "permanents",
                    zone: "battlefield",
                    filter: { type: "Creature" },
                },
                effects: [
                    {
                        op: "mayPay",
                        player: "controller",
                        prompt: "Spare this creature?",
                        bind: "$spare",
                    },
                    {
                        op: "if",
                        predicate: { not: { binding: "$spare" } },
                        then: [{ op: "exile", target: { ref: "$each" } }],
                    },
                ],
            },
        ],
    };

    it("a sweep whose body suspends reports each card exactly once", () => {
        registerTokenDefinition(spareSweep);
        const state = sweepBoard("Sunfall", {
            restInPeace: false,
            victims: "bears",
        });
        state.stack = [];
        // Ketramose is spared; the three Bears are not.
        const answers = [true, false, false, false];
        pushSpell(state, SPARE_SWEEP_ID, "p1");
        resolveTopOfStack(state);
        for (const accept of answers) {
            expect(state.pendingChoices?.[0]?.kind).toBe("may-pay");
            applyMayPaySubmit(state, { playerId: "p1", accept });
        }
        expect(state.pendingChoices ?? []).toEqual([]);
        checkStateBasedActions(state);
        const reported = state.stack
            .filter((i) => i.triggerSourceId === "ketramose")
            .flatMap((t) =>
                (
                    t.triggerEvent as Extract<
                        GameEvent,
                        { type: "CARDS_EXILED" }
                    >
                ).cards.map((c) => c.cardInstanceId)
            )
            .sort();
        expect(reported).toEqual(["victim0", "victim1", "victim2"]);
    });

    // CR 603.2c — a destroy-all event holds one occurrence per creature put
    // into a graveyard: the one exile event leaves a death trigger per creature.
    it("a destroy sweep still fires a death trigger per creature (CR 603.2c)", () => {
        const state = sweepBoard("Wrath of God", {
            restInPeace: false,
            victims: "bears",
        });
        state.players[0].battlefield.push(
            makeInstance(getCardByName("Blade of the Bloodchief")!.id, {
                id: "blade",
            })
        );
        resolveTopOfStack(state);
        checkStateBasedActions(state);
        expect(
            state.stack.filter((i) => i.triggerSourceId === "blade")
        ).toHaveLength(3);
    });

    it("a token swept beside the cards is not reported (CR 111.6)", () => {
        const state = sweepBoard("Sunfall", {
            restInPeace: false,
            victims: "bears",
        });
        state.players[1].battlefield[0].isToken = true;
        const { triggers, reported } = resolveSweep(state);
        expect(triggers).toBe(1);
        expect(reported).toEqual([["ketramose", "victim1", "victim2"]]);
    });
});
