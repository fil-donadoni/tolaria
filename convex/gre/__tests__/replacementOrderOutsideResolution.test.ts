// CR 616.1 (ADR 0190, issue #11884) — the replacement-order choice outside a
// stack resolution. A state-based-action check (CR 704.3), the cleanup step's
// hand-size discard (CR 514.1) and an as-enters answer that completes an
// entry (CR 614.12) are units of work of their own: each is probed on a clone,
// suspends on an owed choice BEFORE any of its events happens, and resumes
// from the answer. A pair that ends the event alike asks nobody.

import { beforeAll, describe, expect, it } from "vitest";
import { registerTokenDefinition } from "../../cards";
import type { EffectOp, ReplacementEffect } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { restInPeace } from "../../cards/sets/big/white.cards";
import { containmentPriest } from "../../cards/sets/c14/white.cards";
import { dauthiVoidwalker } from "../../cards/sets/mh2/black.cards";
import { phyrexianMetamorph } from "../../cards/sets/nph/blue.cards";
import {
    applyPendingChoiceSubmit,
    applyReplacementOrderSubmit,
} from "../pendingChoiceSubmit";
import { advancePhase, finalizeCleanupDiscard } from "../phases";
import { checkStateBasedActions } from "../sba";
import {
    putReanimatedSetOnBattlefield,
    resolveTopOfStack,
    type CardInstanceState,
    type GameState,
} from "../state";
import { getDefinition } from "../../cards/index";

// Registry seam (ADR 0114): the hand-written modules are retired.
const blightsteelColossus = () =>
    getDefinition("7928bb14-7631-4830-a756-26d1ea832ba2");

/** Grizzly Bears — a plain 2/2. */
const BEARS = "ce2d603a-3231-4a8c-bf39-1617586ea870";
const UMBRA = "test-11884-umbra";
const FREE_EXILE = "test-11884-entry-free-exile";
const MILL_ONE = "test-11884-mill-one";
const ENTER_AS_ARTIFACT = "test-11884-entry-as-artifact";

const creatureEntryRewrite = (
    id: string,
    oracleText: string,
    rewrite: "exile" | "artifact"
): ReplacementEffect => ({
    id,
    oracleText,
    eventKind: "enters-battlefield",
    appliesTo: (event) =>
        event.kind === "enters-battlefield" && event.types.includes("Creature"),
    replace: (event) => {
        if (event.kind !== "enters-battlefield")
            return { kind: "modified", event };
        return {
            kind: "modified",
            event:
                rewrite === "exile"
                    ? { ...event, destination: "exile" }
                    : { ...event, types: ["Artifact"] },
        };
    },
});

beforeAll(() => {
    registerTokenDefinition({
        id: MILL_ONE,
        name: MILL_ONE,
        rarity: "common",
        manaCost: { U: 1 },
        types: ["Sorcery"],
        effects: [{ op: "mill", player: "controller", count: 1 } as EffectOp],
    });
    registerTokenDefinition({
        id: UMBRA,
        name: "Test Umbra",
        rarity: "common",
        manaCost: { G: 1 },
        types: ["Enchantment"],
        subtypes: ["Aura"],
        staticAbilities: ["umbra armor"],
        targetRequirement: { type: "Creature", count: 1 },
    });
    registerTokenDefinition({
        id: FREE_EXILE,
        name: "Free Exile",
        rarity: "common",
        types: ["Enchantment"],
        replacementEffects: [
            creatureEntryRewrite(
                "free-exile",
                "If a creature would enter, exile it instead.",
                "exile"
            ),
        ],
    });
    registerTokenDefinition({
        id: ENTER_AS_ARTIFACT,
        name: "Enter As Artifact",
        rarity: "common",
        types: ["Enchantment"],
        replacementEffects: [
            creatureEntryRewrite(
                "as-artifact",
                "If a creature would enter, it enters as a noncreature artifact instead.",
                "artifact"
            ),
        ],
    });
});

function permanent(
    defId: string,
    controller: string,
    id: string,
    extra: Partial<CardInstanceState> = {}
) {
    return makeInstance(defId, {
        id,
        controllerId: controller,
        ownerId: controller,
        ...extra,
    });
}

const player = (state: GameState, id: string) =>
    state.players.find((p) => p.id === id)!;

const zoneIds = (
    state: GameState,
    zone: "hand" | "library" | "graveyard" | "exile" | "battlefield",
    playerId = "p1"
) => player(state, playerId)[zone].map((c) => c.id);

function answer(state: GameState, optionId: string) {
    applyReplacementOrderSubmit(state, {
        playerId: state.pendingChoices![0].playerId,
        optionId,
    });
}

const BLIGHTSTEEL = `bs|${blightsteelColossus().replacementEffects![0].id}`;
const REST_IN_PEACE = `rip|${restInPeace().replacementEffects![0].id}`;

describe("CR 704.3 / 616.1 — a state-based-action check is a unit of work", () => {
    // p1's Blightsteel Colossus has eleven -1/-1 counters (CR 704.5f) under
    // p2's Rest in Peace: exile it, or shuffle it into its owner's library.
    // It is on the battlefield, so its controller chooses (CR 616.1).
    function blightsteelBoard(): GameState {
        return makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [
                        permanent(blightsteelColossus().id, "p1", "bs", {
                            counters: { "-1/-1": 11 },
                        }),
                    ],
                }),
                makePlayer("p2", {
                    battlefield: [permanent(restInPeace().id, "p2", "rip")],
                }),
            ],
            activePlayerId: "p2",
            priorityPlayerId: "p2",
        });
    }

    it("asks the creature's controller before the action happens", () => {
        const state = blightsteelBoard();
        checkStateBasedActions(state);
        const head = state.pendingChoices?.[0];
        expect(head?.kind).toBe("replacement-order");
        expect(head?.playerId).toBe("p1");
        expect(head?.replacementOrder?.resume).toBe("sba");
        expect(head?.options?.map((o) => o.id).sort()).toEqual(
            [BLIGHTSTEEL, REST_IN_PEACE].sort()
        );
        expect(state.priorityPlayerId).toBe("p1");
        expect(zoneIds(state, "battlefield")).toContain("bs");
    });

    it("a check made again while the answer is owed does nothing", () => {
        const state = blightsteelBoard();
        checkStateBasedActions(state);
        checkStateBasedActions(state);
        expect(state.pendingChoices).toHaveLength(1);
        expect(zoneIds(state, "battlefield")).toContain("bs");
    });

    it("Rest in Peace first exiles it; priority returns to the active player", () => {
        const state = blightsteelBoard();
        checkStateBasedActions(state);
        answer(state, REST_IN_PEACE);
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(zoneIds(state, "exile")).toContain("bs");
        expect(zoneIds(state, "library")).not.toContain("bs");
        expect(state.priorityPlayerId).toBe("p2");
    });

    it("its own clause first shuffles it into the library, and Rest in Peace does nothing", () => {
        const state = blightsteelBoard();
        checkStateBasedActions(state);
        answer(state, BLIGHTSTEEL);
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(zoneIds(state, "library")).toContain("bs");
        expect(zoneIds(state, "exile")).not.toContain("bs");
    });

    it("two Rest in Peace end the event alike: the creature is exiled and nobody is asked", () => {
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [
                        permanent(BEARS, "p1", "bears", {
                            counters: { "-1/-1": 2 },
                        }),
                    ],
                }),
                makePlayer("p2", {
                    battlefield: [
                        permanent(restInPeace().id, "p2", "rip1"),
                        permanent(restInPeace().id, "p2", "rip2"),
                    ],
                }),
            ],
        });
        checkStateBasedActions(state);
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(zoneIds(state, "exile")).toContain("bears");
    });

    // p1's Grizzly Bears has lethal damage marked (CR 704.5g), a regeneration
    // shield and p1's umbra armor Aura (CR 614.8 / 702.89a).
    function regenerationBoard(): GameState {
        return makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [
                        permanent(BEARS, "p1", "bears", {
                            regenerationShields: 1,
                            damageMarked: 2,
                        }),
                        permanent(UMBRA, "p1", "umbra", {
                            attachedTo: "bears",
                        }),
                    ],
                }),
                makePlayer("p2", {}),
            ],
            activePlayerId: "p2",
            priorityPlayerId: "p2",
        });
    }

    it("lethal damage beside regeneration and umbra armor asks the creature's controller; umbra armor first keeps the shield", () => {
        const state = regenerationBoard();
        checkStateBasedActions(state);
        const head = state.pendingChoices?.[0];
        expect(head?.kind).toBe("replacement-order");
        expect(head?.playerId).toBe("p1");
        expect(head?.options?.map((o) => o.id)).toEqual([
            "regeneration-shield|bears",
            "umbra-armor|umbra",
        ]);
        answer(state, "umbra-armor|umbra");
        const bears = player(state, "p1").battlefield.find(
            (c) => c.id === "bears"
        );
        expect(bears?.regenerationShields).toBe(1);
        expect(bears?.isTapped).toBeFalsy();
        expect(zoneIds(state, "graveyard")).toContain("umbra");
    });

    it("lethal damage with a regeneration shield alone asks nobody", () => {
        const state = regenerationBoard();
        player(state, "p1").battlefield = player(
            state,
            "p1"
        ).battlefield.filter((c) => c.id !== "umbra");
        checkStateBasedActions(state);
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(zoneIds(state, "battlefield")).toContain("bears");
    });
});

describe("CR 514.1 / 616.1 — the cleanup step's hand-size discard is a unit of work", () => {
    // p1 ends the turn with Blightsteel Colossus among eight cards in hand,
    // under p2's Rest in Peace (or two). A card in hand has no controller, so
    // its owner chooses (CR 616.1).
    function cleanupBoard(ripIds: string[]): GameState {
        const hand = [
            makeInstance(blightsteelColossus().id, {
                id: "bs",
                controllerId: "p1",
                ownerId: "p1",
                zone: "hand",
            }),
            ...Array.from({ length: 7 }, (_, i) =>
                makeInstance(BEARS, {
                    id: `bears-${i}`,
                    controllerId: "p1",
                    ownerId: "p1",
                    zone: "hand",
                })
            ),
        ];
        const state = makeState({
            phase: "END_STEP",
            players: [
                makePlayer("p1", { hand }),
                makePlayer("p2", {
                    battlefield: ripIds.map((id) =>
                        permanent(restInPeace().id, "p2", id)
                    ),
                }),
            ],
        });
        advancePhase(state);
        expect(state.phase).toBe("CLEANUP");
        expect(state.pendingChoices?.[0]?.kind).toBe("discard-hand");
        return state;
    }

    it("asks the card's owner before the card leaves the hand", () => {
        const state = cleanupBoard(["rip"]);
        finalizeCleanupDiscard(state, ["bs"]);
        const head = state.pendingChoices?.[0];
        expect(head?.kind).toBe("replacement-order");
        expect(head?.playerId).toBe("p1");
        expect(head?.replacementOrder?.resume).toBe("cleanup-discard");
        expect(head?.options?.map((o) => o.id).sort()).toEqual(
            [BLIGHTSTEEL, REST_IN_PEACE].sort()
        );
        expect(state.pendingChoices).toHaveLength(1);
        expect(zoneIds(state, "hand")).toContain("bs");
        expect(state.phase).toBe("CLEANUP");
    });

    it("Rest in Peace first exiles it, and the cleanup step finishes", () => {
        const state = cleanupBoard(["rip"]);
        finalizeCleanupDiscard(state, ["bs"]);
        answer(state, REST_IN_PEACE);
        expect(zoneIds(state, "exile")).toContain("bs");
        expect(zoneIds(state, "hand")).not.toContain("bs");
        expect(state.pendingCleanupDiscard).toBeUndefined();
        expect(state.phase).not.toBe("CLEANUP");
    });

    it("its own clause first shuffles it into the library", () => {
        const state = cleanupBoard(["rip"]);
        finalizeCleanupDiscard(state, ["bs"]);
        answer(state, BLIGHTSTEEL);
        expect(zoneIds(state, "library")).toContain("bs");
        expect(zoneIds(state, "exile")).not.toContain("bs");
    });

    it("a card two Rest in Peace exile alike is discarded without asking", () => {
        const state = cleanupBoard(["rip1", "rip2"]);
        finalizeCleanupDiscard(state, ["bears-0"]);
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(zoneIds(state, "exile")).toContain("bears-0");
        expect(state.phase).not.toBe("CLEANUP");
    });
});

describe("CR 614.12 / 616.1 — an as-enters answer that completes an entry is a unit of work", () => {
    // p1 reanimates Phyrexian Metamorph with no stack item: its copy choice
    // parks the entry before the CR 614 entry replacements, which run on the
    // answer, outside any resolution (ADR 0190 Amendment II; CR 614.12). It
    // copies p2's Grizzly Bears, so it would enter as a 2/2 creature. p2
    // controls both rewrites; the entering object's controller chooses (CR
    // 616.1).
    function board(rewrites: string[]): GameState {
        return makeState({
            players: [
                makePlayer("p1", {
                    graveyard: [
                        makeInstance(phyrexianMetamorph().id, {
                            id: "meta",
                            controllerId: "p1",
                            ownerId: "p1",
                            zone: "graveyard",
                        }),
                    ],
                }),
                makePlayer("p2", {
                    battlefield: [
                        permanent(BEARS, "p2", "bears"),
                        ...rewrites.map((defId, i) =>
                            permanent(defId, "p2", `rewrite-${i}`)
                        ),
                    ],
                }),
            ],
            activePlayerId: "p1",
            priorityPlayerId: "p1",
        });
    }

    function reanimateAsBearsCopy(state: GameState) {
        const [card] = state.players[0].graveyard.splice(0, 1);
        putReanimatedSetOnBattlefield(state, [{ card, controllerId: "p1" }]);
        const h = state.pendingChoices![0];
        expect(h.asEntersCardId).toBe("meta");
        applyPendingChoiceSubmit(state, {
            playerId: h.playerId,
            stackItemId: h.stackItemId,
            step: h.step,
            choiceId: h.choiceId,
            cardInstanceIds: ["bears"],
        });
    }

    const PRIEST = `rewrite-0|${containmentPriest().replacementEffects![0].id}`;
    const AS_ARTIFACT = "rewrite-1|as-artifact";

    it("an exile beside a rewrite that hides it from the exile asks the entering object's controller before it enters", () => {
        const state = board([containmentPriest().id, ENTER_AS_ARTIFACT]);
        reanimateAsBearsCopy(state);
        const head = state.pendingChoices?.[0];
        expect(head?.kind).toBe("replacement-order");
        expect(head?.playerId).toBe("p1");
        expect(head?.replacementOrder?.resume).toBe("as-enters");
        expect(head?.options?.map((o) => o.id).sort()).toEqual(
            [PRIEST, AS_ARTIFACT].sort()
        );
        expect(state.stagedEntries?.map((e) => e.card.id)).toEqual(["meta"]);
        expect(zoneIds(state, "exile")).not.toContain("meta");
        expect(zoneIds(state, "battlefield")).not.toContain("meta");
    });

    it("the rewrite first: it enters as the copy, and Containment Priest no longer applies", () => {
        const state = board([containmentPriest().id, ENTER_AS_ARTIFACT]);
        reanimateAsBearsCopy(state);
        answer(state, AS_ARTIFACT);
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(state.stagedEntries).toBeUndefined();
        expect(zoneIds(state, "battlefield")).toContain("meta");
        expect(state.priorityPlayerId).toBe("p1");
    });

    it("Containment Priest first: it is exiled", () => {
        const state = board([containmentPriest().id, ENTER_AS_ARTIFACT]);
        reanimateAsBearsCopy(state);
        answer(state, PRIEST);
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(zoneIds(state, "exile")).toContain("meta");
        expect(zoneIds(state, "battlefield")).not.toContain("meta");
    });

    it("two exiles end the entry alike: it is exiled and nobody is asked", () => {
        const state = board([containmentPriest().id, FREE_EXILE]);
        reanimateAsBearsCopy(state);
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(zoneIds(state, "exile")).toContain("meta");
    });
});

describe("CR 616.1 — a check made between two answers of another unit leaves its picks alone", () => {
    // p1 resolves "mill one card" under p2's Dauthi Voidwalker and p1's own
    // Rest in Peace: the milled card and the resolving sorcery each owe p1 a
    // choice, so the resolution queues two. A state-based-action check run
    // after the first answer (the Bot's search applier does) must neither
    // act nor clear the first pick from the ledger.
    it("the second answer resumes the resolution with both picks", () => {
        const state = makeState({
            players: [
                makePlayer("p1", {
                    library: [
                        makeInstance(BEARS, {
                            id: "milled",
                            controllerId: "p1",
                            ownerId: "p1",
                            zone: "library",
                        }),
                    ],
                    battlefield: [permanent(restInPeace().id, "p1", "rip")],
                }),
                makePlayer("p2", {
                    battlefield: [
                        permanent(dauthiVoidwalker().id, "p2", "dauthi"),
                    ],
                }),
            ],
        });
        pushSpell(state, MILL_ONE, "p1");
        expect(resolveTopOfStack(state)).toBeNull();
        expect(state.pendingChoices).toHaveLength(2);
        answer(state, REST_IN_PEACE);
        checkStateBasedActions(state);
        expect(state.replacementOrderDecisions).toHaveLength(1);
        answer(state, REST_IN_PEACE);
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(state.stack).toHaveLength(0);
        expect(zoneIds(state, "exile")).toContain("milled");
    });
});
