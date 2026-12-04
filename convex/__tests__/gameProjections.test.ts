import { describe, it, expect } from "vitest";
import { projectFullState, projectPublicState } from "../gameProjections";
import { computeSoloViewerId } from "../soloViewer";
import {
    drawCard,
    exileFaceDownCard,
    grantKnowledge,
    moveCard,
    removeFromZone,
} from "../gre/state";
import { FACE_DOWN_CARD_ID, getCardByName } from "../cards";
import type { CardInstanceState, GameState, PlayerState } from "../gre/state";

function makeCard(
    id: string,
    overrides: Partial<CardInstanceState> = {}
): CardInstanceState {
    return {
        id,
        card: { id: "def-" + id, name: "Cardname " + id, manaCost: { R: 1 } },
        controllerId: "p1",
        ownerId: "p1",
        zone: "hand",
        types: ["Creature"],
        subtypes: [],
        staticAbilities: [],
        isTapped: false,
        ...overrides,
    };
}

function makePlayer(
    id: string,
    overrides: Partial<PlayerState> = {}
): PlayerState {
    return {
        id,
        name: id,
        bgColor: "#000",
        life: 20,
        hand: [],
        library: [],
        graveyard: [],
        exile: [],
        battlefield: [],
        // Ample default pool so projection tests aren't gated by canCast's
        // mana check (CR 601.2f). Tests focused on payment cover that path.
        manaPool: { W: 5, U: 5, B: 5, R: 5, G: 5, C: 5 },
        ...overrides,
    };
}

function makeState(overrides: Partial<GameState> = {}): GameState {
    const p1 = makePlayer("p1", {
        hand: [makeCard("p1-h1"), makeCard("p1-h2")],
        library: [makeCard("p1-l1", { zone: "library" })],
        battlefield: [makeCard("p1-b1", { zone: "battlefield" })],
    });
    const p2 = makePlayer("p2", {
        hand: [
            makeCard("p2-h1", { controllerId: "p2", ownerId: "p2" }),
            makeCard("p2-h2", { controllerId: "p2", ownerId: "p2" }),
            makeCard("p2-h3", { controllerId: "p2", ownerId: "p2" }),
        ],
        library: [
            makeCard("p2-l1", {
                controllerId: "p2",
                ownerId: "p2",
                zone: "library",
            }),
            makeCard("p2-l2", {
                controllerId: "p2",
                ownerId: "p2",
                zone: "library",
            }),
        ],
    });
    return {
        players: [p1, p2],
        stack: [],
        turn: 1,
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        passCount: 0,
        phase: "PRECOMBAT_MAIN",
        rngSeed: 0,
        rngCounter: 0,
        ...overrides,
    };
}

describe("projectPublicState (CR: shape contract)", () => {
    const state = makeState();
    const result = projectPublicState(state, 42, "p1");

    it("includes seq at top level", () => {
        expect(result.seq).toBe(42);
    });

    it("reduces own library to { count, known } (not an array)", () => {
        const me = result.players.find((p) => p.id === "p1")!;
        expect(Array.isArray(me.library)).toBe(false);
        // ADR 0026 — no card is `knownTo` the viewer, so `known` is empty.
        expect(me.library).toEqual({ count: 1, known: [] });
    });

    it("reduces opponent library to { count, known } (not an array)", () => {
        const opp = result.players.find((p) => p.id === "p2")!;
        expect(Array.isArray(opp.library)).toBe(false);
        expect(opp.library).toEqual({ count: 2, known: [] });
    });

    it("keeps own hand as array of slim cards with legalActions", () => {
        const me = result.players.find((p) => p.id === "p1")!;
        expect(me.hand).toHaveLength(2);
        for (const card of me.hand) {
            expect(card).not.toBeNull();
            expect(card!.legalActions).toBeDefined();
            expect(Array.isArray(card!.legalActions)).toBe(true);
        }
    });

    it("nulls every opponent hand slot but preserves length", () => {
        const opp = result.players.find((p) => p.id === "p2")!;
        expect(opp.hand).toHaveLength(3);
        expect(opp.hand.every((c) => c === null)).toBe(true);
    });

    it("slims every card.card to { id } only (drops name, manaCost, …)", () => {
        const me = result.players.find((p) => p.id === "p1")!;
        for (const card of me.hand) {
            expect(Object.keys(card!.card)).toEqual(["id"]);
        }
        for (const card of me.battlefield) {
            expect(Object.keys(card.card)).toEqual(["id"]);
        }
    });

    it("projects battlefield, graveyard, exile as arrays", () => {
        const me = result.players.find((p) => p.id === "p1")!;
        expect(Array.isArray(me.battlefield)).toBe(true);
        expect(Array.isArray(me.graveyard)).toBe(true);
        expect(Array.isArray(me.exile)).toBe(true);
    });
});

describe("projectFullState (CR: debug contract)", () => {
    const state = makeState();
    const result = projectFullState(state, 7);

    it("includes seq at top level", () => {
        expect(result.seq).toBe(7);
    });

    it("keeps every library as array (no { count } collapsing)", () => {
        for (const player of result.players) {
            expect(Array.isArray(player.library)).toBe(true);
        }
    });

    it("computes legalActions for every hand card of every player", () => {
        for (const player of result.players) {
            for (const card of player.hand) {
                expect(card.legalActions).toBeDefined();
                expect(Array.isArray(card.legalActions)).toBe(true);
            }
        }
    });

    it("slims card defs across all zones (hand, library, battlefield, graveyard, exile, stack)", () => {
        for (const player of result.players) {
            for (const card of [
                ...player.hand,
                ...player.library,
                ...player.battlefield,
                ...player.graveyard,
                ...player.exile,
            ]) {
                expect(Object.keys(card.card)).toEqual(["id"]);
            }
        }
        for (const item of result.stack) {
            expect(Object.keys(item.card)).toEqual(["id"]);
        }
    });
});

// Regression (issue #239): a `search-library` choice (CR 401.4 / 701.23)
// exposes the chooser's library face-up via `librarySearch` so the picker pile
// can open. Two failure modes are guarded here:
//  1. In solo mode the projection's viewer must be the choice owner, not the
//     priority/active player. When they diverge (mid-resolution choice — no one
//     holds priority), keying exposure off the priority holder leaves the
//     chooser without its library and the dialog opens empty until a refresh.
//  2. The full/debug projection never populated `librarySearch` at all, so the
//     picker was broken in "show all cards" mode regardless of timing.
describe("search-library library exposure (issue #239, CR 401.4 / 701.23)", () => {
    function stateWithSearch(): GameState {
        // p2 is the chooser; priority still reads as p1 (the active player) —
        // the mid-resolution divergence that the solo viewer must resolve.
        return makeState({
            activePlayerId: "p1",
            priorityPlayerId: "p1",
            pendingChoices: [
                {
                    stackItemId: "s1",
                    step: 0,
                    choiceId: "p2",
                    playerId: "p2",
                    kind: "search-library",
                    zone: "library",
                    count: 1,
                    prompt: "Search your library for a card.",
                },
            ],
        });
    }

    it("projectPublicState exposes librarySearch only to the chooser viewer", () => {
        const state = stateWithSearch();
        const result = projectPublicState(state, 1, "p2");
        const chooser = result.players.find((p) => p.id === "p2")!;
        const other = result.players.find((p) => p.id === "p1")!;
        expect(chooser.librarySearch).toBeDefined();
        expect(chooser.librarySearch!.map((c) => c.id)).toEqual([
            "p2-l1",
            "p2-l2",
        ]);
        expect(other.librarySearch).toBeUndefined();
    });

    it("does NOT expose librarySearch when the viewer is the priority holder, not the chooser", () => {
        // This is the bug: projecting for the priority/active player (p1) — as
        // the old solo viewer did — leaves the real chooser (p2) without a
        // face-up library, so the search dialog opens empty.
        const state = stateWithSearch();
        const result = projectPublicState(state, 1, "p1");
        const chooser = result.players.find((p) => p.id === "p2")!;
        expect(chooser.librarySearch).toBeUndefined();
    });

    it("solo viewer follows the chooser so the picker pile opens without a refresh", () => {
        // Mirrors the composition getPublicState performs for a solo game:
        // computeSoloViewerId(state) → projectPublicState(state, seq, viewerId).
        const state = stateWithSearch();
        const viewerId = computeSoloViewerId({
            activePlayerId: state.activePlayerId,
            priorityPlayerId: state.priorityPlayerId ?? state.activePlayerId,
            phase: state.phase,
            combat: state.combat,
            pendingCast: state.pendingCast,
            pendingActivation: state.pendingActivation,
            pendingTarget: state.pendingTarget,
            pendingChoices: state.pendingChoices,
            playerIds: state.players.map((p) => p.id),
        });
        expect(viewerId).toBe("p2");
        const result = projectPublicState(state, 1, viewerId);
        const chooser = result.players.find((p) => p.id === "p2")!;
        expect(chooser.librarySearch!.map((c) => c.id)).toEqual([
            "p2-l1",
            "p2-l2",
        ]);
    });

    it("projectFullState exposes librarySearch to the chooser in show-all-cards mode", () => {
        const state = stateWithSearch();
        const result = projectFullState(state, 1);
        const chooser = result.players.find((p) => p.id === "p2")!;
        const other = result.players.find((p) => p.id === "p1")!;
        expect(chooser.librarySearch!.map((c) => c.id)).toEqual([
            "p2-l1",
            "p2-l2",
        ]);
        expect(other.librarySearch).toBeUndefined();
    });
});

// Regression (issue #262): the sibling mid-resolution choices that ride the
// same peek/reveal exposure as search-library — `reorder-library` (Natural
// Selection), `draw-look-keep` (Aladdin's Lamp) and `reveal-hand` — never
// populated their fields in the full/debug "show all cards" projection, so the
// picker piles opened empty there. The full projection must mirror the public
// projection's `libraryPeek` / `revealedHand` exposure, honoring `zoneOwnerId`
// (the looked-at zone may belong to a different player than the chooser) and
// the looked-at count.
describe("reorder/peek/reveal exposure (issue #262, CR 401.4)", () => {
    // p1 (chooser) reorders the top 2 of p2's library — Natural Selection
    // targeting an opponent: chooser ≠ zone owner.
    function stateWithReorder(): GameState {
        return makeState({
            pendingChoices: [
                {
                    stackItemId: "s1",
                    step: 0,
                    choiceId: "p1",
                    playerId: "p1",
                    zoneOwnerId: "p2",
                    kind: "reorder-library",
                    zone: "library",
                    count: 2,
                    prompt: "Put these cards back in any order (first = top).",
                },
            ],
        });
    }

    // p1 (chooser) looks at the top 2 of their own library and keeps one —
    // Aladdin's Lamp. peekCount comes from candidateIds, not count.
    function stateWithDrawLookKeep(): GameState {
        return makeState({
            players: [
                makePlayer("p1", {
                    library: [
                        makeCard("p1-l1", { zone: "library" }),
                        makeCard("p1-l2", { zone: "library" }),
                        makeCard("p1-l3", { zone: "library" }),
                    ],
                }),
                makePlayer("p2"),
            ],
            pendingChoices: [
                {
                    stackItemId: "s1",
                    step: 0,
                    choiceId: "p1",
                    playerId: "p1",
                    kind: "draw-look-keep",
                    zone: "library",
                    count: 1,
                    candidateIds: ["p1-l1", "p1-l2"],
                    prompt: "Keep one of the looked-at cards.",
                },
            ],
        });
    }

    // p1 (chooser) reveals p2's hand — reveal-hand with a divergent zone owner.
    function stateWithRevealHand(): GameState {
        return makeState({
            pendingChoices: [
                {
                    stackItemId: "s1",
                    step: 0,
                    choiceId: "p1",
                    playerId: "p1",
                    zoneOwnerId: "p2",
                    kind: "reveal-hand",
                    zone: "hand",
                    count: 0,
                    prompt: "Reveal target player's hand.",
                },
            ],
        });
    }

    it("projectPublicState exposes libraryPeek (top N of the zone owner) to the chooser only", () => {
        const result = projectPublicState(stateWithReorder(), 1, "p1");
        const owner = result.players.find((p) => p.id === "p2")!;
        const chooser = result.players.find((p) => p.id === "p1")!;
        // Honors zoneOwnerId: the peek is the opponent's top 2, not p1's own.
        expect(owner.libraryPeek!.map((c) => c.id)).toEqual(["p2-l1", "p2-l2"]);
        expect(chooser.libraryPeek).toBeUndefined();
    });

    it("projectFullState exposes libraryPeek for reorder-library in show-all-cards mode", () => {
        const result = projectFullState(stateWithReorder(), 1);
        const owner = result.players.find((p) => p.id === "p2")!;
        const chooser = result.players.find((p) => p.id === "p1")!;
        expect(owner.libraryPeek!.map((c) => c.id)).toEqual(["p2-l1", "p2-l2"]);
        expect(chooser.libraryPeek).toBeUndefined();
    });

    it("projectFullState exposes libraryPeek for draw-look-keep using candidateIds count", () => {
        const result = projectFullState(stateWithDrawLookKeep(), 1);
        const chooser = result.players.find((p) => p.id === "p1")!;
        // candidateIds.length (2) drives the peek count, not `count` (1).
        expect(chooser.libraryPeek!.map((c) => c.id)).toEqual([
            "p1-l1",
            "p1-l2",
        ]);
    });

    it("projectPublicState matches projectFullState for draw-look-keep", () => {
        const pub = projectPublicState(stateWithDrawLookKeep(), 1, "p1");
        const full = projectFullState(stateWithDrawLookKeep(), 1);
        const pubPeek = pub.players
            .find((p) => p.id === "p1")!
            .libraryPeek!.map((c) => c.id);
        const fullPeek = full.players
            .find((p) => p.id === "p1")!
            .libraryPeek!.map((c) => c.id);
        expect(fullPeek).toEqual(pubPeek);
    });

    it("projectFullState exposes revealedHand (zone owner's hand) for reveal-hand", () => {
        const result = projectFullState(stateWithRevealHand(), 1);
        const owner = result.players.find((p) => p.id === "p2")!;
        const chooser = result.players.find((p) => p.id === "p1")!;
        // zoneOwnerId p2: the revealed hand is p2's (3 cards), exposed to p1.
        expect(owner.revealedHand!.map((c) => c.id)).toEqual([
            "p2-h1",
            "p2-h2",
            "p2-h3",
        ]);
        expect(chooser.revealedHand).toBeUndefined();
    });

    // A pinned reorder-library (Drafna's Restoration) reorders cards that were
    // just moved graveyard → library BOTTOM — they are NOT the current top N.
    // The peek must follow `candidateIds` (the exact cards), not a blind top-N
    // slice, or the picker surfaces the wrong cards.
    function stateWithBottomReorder(): GameState {
        return makeState({
            players: [
                makePlayer("p1"),
                makePlayer("p2", {
                    library: [
                        makeCard("p2-top1", { zone: "library" }),
                        makeCard("p2-top2", { zone: "library" }),
                        // The two reorder candidates sit at the BOTTOM.
                        makeCard("p2-cand-a", { zone: "library" }),
                        makeCard("p2-cand-b", { zone: "library" }),
                    ],
                }),
            ],
            pendingChoices: [
                {
                    stackItemId: "s1",
                    step: 0,
                    choiceId: "p1",
                    playerId: "p1",
                    zoneOwnerId: "p2",
                    kind: "reorder-library",
                    zone: "library",
                    count: 2,
                    candidateIds: ["p2-cand-a", "p2-cand-b"],
                    prompt: "Put these cards on top in any order (rightmost = top).",
                },
            ],
        });
    }

    it("exposes exactly the reorder candidates (not the top N) when the choice pins candidateIds", () => {
        const pub = projectPublicState(stateWithBottomReorder(), 1, "p1");
        const full = projectFullState(stateWithBottomReorder(), 1);
        for (const result of [pub, full]) {
            const owner = result.players.find((p) => p.id === "p2")!;
            // The pinned bottom cards, in candidate order — NOT [top1, top2].
            expect(owner.libraryPeek!.map((c) => c.id)).toEqual([
                "p2-cand-a",
                "p2-cand-b",
            ]);
        }
    });

    it("does NOT expose peek/reveal fields when no exposing choice is active", () => {
        const full = projectFullState(makeState(), 1);
        for (const player of full.players) {
            expect(player.libraryPeek).toBeUndefined();
            expect(player.revealedHand).toBeUndefined();
        }
    });

    // Regression (issue #1698, Seer's Vision hang; widened by #1719 review
    // finding 1, Mind Warp / Leshrac's Sigil) — a hand-zone pick anchored on a
    // DIFFERENT player's hand ("look at target player's hand and choose N
    // cards from it") is the exact same "chooser needs to see a foreign zone"
    // shape as reorder-library/reveal-hand above, but it must expose the
    // ORDINARY `hand` wire field (what `HandCardPick` reads), not
    // `revealedHand` (the `reveal-hand`-only look view). Before #1698 this
    // stayed `null` for every candidate the instant no OTHER mechanism (an
    // explicit `reveal` Op, or a still-battlefield-resident continuous
    // `revealsHand` static) happened to cover that hand — stranding the
    // picker at zero clickable cards forever. Before THIS fix, the #1698
    // gate keyed on `kind === "choose-hand-card"` and missed the IDENTICAL
    // `discard-hand` shape (Mind Warp, Leshrac's Sigil: the caster picks
    // which of the TARGET's cards get discarded) — parametrized over both
    // kinds below so the fixture proves the gate keys on "chooser ≠ zone
    // owner", not on `kind`.
    function stateWithHandPick(
        kind: "choose-hand-card" | "discard-hand"
    ): GameState {
        return makeState({
            pendingChoices: [
                {
                    stackItemId: "s1",
                    step: 0,
                    choiceId: "p1",
                    playerId: "p1",
                    zoneOwnerId: "p2",
                    kind,
                    zone: "hand",
                    count: 1,
                    prompt: "Choose a card",
                },
            ],
        });
    }

    it.each(["choose-hand-card", "discard-hand"] as const)(
        "projectPublicState exposes the zone owner's hand (ordinary `hand` field) to a %s chooser",
        (kind) => {
            const result = projectPublicState(stateWithHandPick(kind), 1, "p1");
            const owner = result.players.find((p) => p.id === "p2")!;
            // p2's default hand (makeState fixture): p2-h1/h2/h3, all real
            // ids — NOT null — because p1 is the active chooser.
            expect(owner.hand.map((c) => c?.id)).toEqual([
                "p2-h1",
                "p2-h2",
                "p2-h3",
            ]);
        }
    );

    it.each(["choose-hand-card", "discard-hand"] as const)(
        "does NOT expose revealedHand for a %s pick (that field is reveal-hand-only)",
        (kind) => {
            const result = projectPublicState(stateWithHandPick(kind), 1, "p1");
            const owner = result.players.find((p) => p.id === "p2")!;
            expect(owner.revealedHand).toBeUndefined();
        }
    );

    // Regression (#1719 review finding 2) — the ORIGINAL negative test here
    // asserted p1's hand (never the exposed zone in this fixture — p2 is)
    // stayed `[null, null]` when viewed by p2. That assertion is vacuous:
    // deleting the `isChooser` gate entirely (or widening it to any viewer)
    // still passes it, since p1's hand was never touched by either code
    // path. These two replacements actually fail on a widened/broken gate.
    it.each(["choose-hand-card", "discard-hand"] as const)(
        "does NOT expose the ZONE OWNER's hand to a viewer who is not the chooser (%s)",
        (kind) => {
            // A viewer that is neither the chooser (p1) nor a real player in
            // this fixture — proves the exposure keys on `isChooser`
            // (chooserId === head.playerId), not merely on "the zone owner
            // isn't looking at their own hand" or an unconditional lookup
            // that would leak the exposed hand to ANY other viewer.
            const result = projectPublicState(
                stateWithHandPick(kind),
                1,
                "not-the-chooser"
            );
            const owner = result.players.find((p) => p.id === "p2")!;
            expect(owner.hand).toEqual([null, null, null]);
        }
    );

    // CR 723.4 — what the player whose information the requester holds would
    // see is visible to the requester too: a chooser among the information
    // seats exposes the looked-at hand exactly as a chooser-viewer does. The
    // Verdict review's read-only board (a spectator holding the deciding
    // seat's information) relies on it to show the hand a Deep-Cavern Bat
    // looked at.
    it.each(["choose-hand-card", "discard-hand"] as const)(
        "exposes the zone owner's hand when the chooser is an information seat (%s)",
        (kind) => {
            const result = projectPublicState(
                stateWithHandPick(kind),
                1,
                "spectator",
                false,
                ["p1"]
            );
            const owner = result.players.find((p) => p.id === "p2")!;
            expect(owner.hand.map((c) => c?.id)).toEqual([
                "p2-h1",
                "p2-h2",
                "p2-h3",
            ]);
        }
    );

    it("exposes nothing for an information seat that is not the chooser", () => {
        const result = projectPublicState(
            stateWithHandPick("choose-hand-card"),
            1,
            "spectator",
            false,
            ["p2"]
        );
        const owner = result.players.find((p) => p.id === "p2")!;
        // p2's own hand is known through the information seat itself; the
        // pick exposes nothing more, and p1's hand stays hidden.
        const chooser = result.players.find((p) => p.id === "p1")!;
        expect(owner.hand.every((c) => c !== null)).toBe(true);
        expect(chooser.hand.every((c) => c === null)).toBe(true);
    });

    it.each(["choose-hand-card", "discard-hand"] as const)(
        "does NOT expose the zone owner's hand once the pick has left the queue (%s)",
        (kind) => {
            // Same zoneOwnerId/hand shape, but the choice is gone — pins the
            // "only while the pick is live" half of the exposure, which the
            // original vacuous test never exercised.
            const state = { ...stateWithHandPick(kind), pendingChoices: [] };
            const result = projectPublicState(state, 1, "p1");
            const owner = result.players.find((p) => p.id === "p2")!;
            expect(owner.hand).toEqual([null, null, null]);
        }
    );

    it.each(["choose-hand-card", "discard-hand"] as const)(
        "does NOT expose the zone owner's hand while the pick sits BEHIND another choice (%s)",
        (kind) => {
            // Distinct from the test above: the pick is still in the queue,
            // just not at its head. This is what pins "head-of-queue only" —
            // clearing the queue entirely would also pass if the gate scanned
            // every entry instead of `pendingChoices[0]`.
            const head = stateWithHandPick(kind).pendingChoices![0];
            const state = makeState({
                pendingChoices: [
                    {
                        stackItemId: "s0",
                        step: 0,
                        choiceId: "unrelated",
                        playerId: "p1",
                        kind: "option",
                        prompt: "Something else first",
                    },
                    head,
                ],
            } as Parameters<typeof makeState>[0]);
            const result = projectPublicState(state, 1, "p1");
            const owner = result.players.find((p) => p.id === "p2")!;
            expect(owner.hand).toEqual([null, null, null]);
        }
    );

    // Regression (#1719 review) — `reveal-hand` is deliberately EXCLUDED from
    // the generalized "chooser ≠ zone owner" gate: it already owns its own
    // dedicated exposure (`revealZoneOwner` → `revealedHand`) and its own
    // modal (`RevealHandView`). The ordinary `hand` field must stay masked
    // for the chooser even though `revealedHand` carries the same cards —
    // otherwise the widened gate would double-expose the same hand through
    // two different fields.
    it("does NOT expose the ordinary `hand` field for a reveal-hand pick (revealedHand is its own field)", () => {
        const result = projectPublicState(stateWithRevealHand(), 1, "p1");
        const owner = result.players.find((p) => p.id === "p2")!;
        expect(owner.hand).toEqual([null, null, null]);
        expect(owner.revealedHand!.map((c) => c.id)).toEqual([
            "p2-h1",
            "p2-h2",
            "p2-h3",
        ]);
    });
});

// Wire-format invariant: every transient field on a battlefield permanent
// must reach the client through projectPublicState / projectFullState.
// `slimCard` uses spread, so this is also a regression guard against any
// future refactor replacing the spread with explicit enumeration (the same
// class of bug that broke aura/pump P/T display through toPermanentView).
describe("projection forwards every transient battlefield field", () => {
    function stateWithEnrichedPermanent(): GameState {
        const enriched = makeCard("p1-b1", {
            zone: "battlefield",
            isTapped: true,
            isToken: true,
            isSummoningSick: true,
            isAttacking: true,
            isBlocking: true,
            hasAttackedThisTurn: true,
            hasBlockedThisTurn: true,
            manaCommitted: true,
            damageMarked: 2,
            regenerationShields: 1,
            chosenMana: { R: 1 },
            attachedTo: "host-id",
            counters: { "+1/+1": 1, "+1/+0": 2 },
            // No `auraId` on either row, deliberately: PRD #2064 S5 made the
            // projection DERIVE layer 6 from the registry, and the
            // `auraId`-keyed half of these two arrays is exactly the derived
            // half (`layer6DerivedFields`) — a row naming an aura that is not
            // on this fixture's board is a stale cache the wire now correctly
            // drops (see "a stale aura-keyed grant does not reach the wire"
            // below). The residue-borne rows kept here are the half that stays
            // on the instance until S6, so the spread-not-enumeration invariant
            // this suite guards is still what is being asserted.
            //
            // PRD #2064 S6b-part-2 deleted `grantedStaticAbilities` from
            // `CardInstanceState` outright — it is WIRE output now — so only its
            // activated twin is enriched here.
            grantedActivatedAbilities: [
                {
                    sourceCardId: "src",
                    abilityId: "ability",
                },
            ],
            damagedBySources: ["bolt-1", "bolt-2"],
            controlChanges: [{ auraId: "aura-1", previousControllerId: "p1" }],
        });
        const p1 = makePlayer("p1", { battlefield: [enriched] });
        const p2 = makePlayer("p2");
        return {
            players: [p1, p2],
            stack: [],
            turn: 1,
            activePlayerId: "p1",
            priorityPlayerId: "p1",
            passCount: 0,
            phase: "PRECOMBAT_MAIN",
            rngSeed: 0,
            rngCounter: 0,
            // CR 613.4c (ADR 0082, PRD #2064 S6) — the until-end-of-turn pump
            // that used to be `temporaryPTMods` on the permanent. The wire
            // still CARRIES that field (ADR 0082 decision 4 — the client keeps
            // a materialised snapshot), but as derived output computed here
            // from the registry, so the assertions below are what prove the
            // derivation reaches the wire at all.
            continuousEffects: [
                {
                    id: "ce-1",
                    layer: 7,
                    sublayer: "7c",
                    timestamp: 1,
                    expiry: {
                        kind: "duration",
                        duration: { phase: "end-of-turn" },
                        controllerId: "p1",
                    },
                    affected: { kind: "instances", instanceIds: ["p1-b1"] },
                    payload: { kind: "pt-modify", power: 1, toughness: 0 },
                    characteristicDefining: false,
                },
            ],
        };
    }

    it("projectPublicState preserves every transient field on slim cards", () => {
        const result = projectPublicState(
            stateWithEnrichedPermanent(),
            1,
            "p1"
        );
        const me = result.players.find((p) => p.id === "p1")!;
        const card = me.battlefield[0];
        expect(card.isTapped).toBe(true);
        expect(card.isToken).toBe(true);
        expect(card.isSummoningSick).toBe(true);
        expect(card.isAttacking).toBe(true);
        expect(card.isBlocking).toBe(true);
        expect(card.hasAttackedThisTurn).toBe(true);
        expect(card.hasBlockedThisTurn).toBe(true);
        expect(card.manaCommitted).toBe(true);
        expect(card.damageMarked).toBe(2);
        expect(card.regenerationShields).toBe(1);
        expect(card.chosenMana).toEqual({ R: 1 });
        expect(card.attachedTo).toBe("host-id");
        expect(card.temporaryPTMods).toEqual([{ power: 1, toughness: 0 }]);
        expect(card.counters).toEqual({ "+1/+1": 1, "+1/+0": 2 });
        expect(card.grantedActivatedAbilities).toEqual([
            { sourceCardId: "src", abilityId: "ability" },
        ]);
        expect(card.damagedBySources).toEqual(["bolt-1", "bolt-2"]);
        expect(card.controlChanges).toEqual([
            { auraId: "aura-1", previousControllerId: "p1" },
        ]);
    });

    it("projectFullState preserves every transient field on slim cards", () => {
        const result = projectFullState(stateWithEnrichedPermanent(), 1);
        const me = result.players.find((p) => p.id === "p1")!;
        const card = me.battlefield[0];
        expect(card.attachedTo).toBe("host-id");
        expect(card.temporaryPTMods).toEqual([{ power: 1, toughness: 0 }]);
        expect(card.counters).toEqual({ "+1/+1": 1, "+1/+0": 2 });
        expect(card.hasAttackedThisTurn).toBe(true);
        expect(card.hasBlockedThisTurn).toBe(true);
    });
});

describe("projectPublicState legal actions timing", () => {
    it("yields 'cast' on a Creature in main phase with empty stack", () => {
        const state = makeState();
        const result = projectPublicState(state, 1, "p1");
        const me = result.players.find((p) => p.id === "p1")!;
        expect(me.hand[0]!.legalActions).toContain("cast");
    });

    it("returns all debug actions when allActions=true", () => {
        const state = makeState();
        const result = projectPublicState(state, 1, "p1", true);
        const me = result.players.find((p) => p.id === "p1")!;
        expect(me.hand[0]!.legalActions.length).toBeGreaterThan(1);
    });
});

// ---------------------------------------------------------------------------
// Persistent card knowledge — ADR 0026 / PRD #338
// ---------------------------------------------------------------------------
describe("projectPublicState — knownTo (ADR 0026)", () => {
    it("exposes a viewer-known library card sparsely at its top index", () => {
        const state = makeState();
        // p1 knows p1-l1 at the top of their own library.
        const p1 = state.players.find((p) => p.id === "p1")!;
        p1.library[0].knownTo = ["p1"];

        const instanceId = p1.library[0].id; // "p1-l1"
        const defId = (p1.library[0].card as { id: string }).id; // "def-p1-l1"
        const forP1 = projectPublicState(state, 1, "p1");
        const lib = forP1.players.find((p) => p.id === "p1")!.library;
        expect(lib.count).toBe(1);
        expect(lib.known).toHaveLength(1);
        expect(lib.known[0].index).toBe(0);
        expect(lib.known[0].card.id).toBe(instanceId);
        expect(lib.known[0].card.card.id).toBe(defId);
    });

    it("hides a known library card from a viewer not in knownTo", () => {
        const state = makeState();
        state.players.find((p) => p.id === "p1")!.library[0].knownTo = ["p1"];
        const forP2 = projectPublicState(state, 1, "p2");
        const lib = forP2.players.find((p) => p.id === "p1")!.library;
        expect(lib.known).toEqual([]);
    });

    it("never emits raw knownTo on a projected library card", () => {
        const state = makeState();
        state.players.find((p) => p.id === "p1")!.library[0].knownTo = ["p1"];
        const forP1 = projectPublicState(state, 1, "p1");
        const card = forP1.players.find((p) => p.id === "p1")!.library.known[0]
            .card;
        expect((card as { knownTo?: string[] }).knownTo).toBeUndefined();
    });

    it("flags own-hand cards seenByOpponent and reveals known opponent-hand slots", () => {
        const state = makeState();
        // p2 knows p1's first hand card (e.g. Duress — future slice).
        state.players.find((p) => p.id === "p1")!.hand[0].knownTo = ["p2"];

        // p1's own view: the known card carries seenByOpponent; the other does not.
        const forP1 = projectPublicState(state, 1, "p1");
        const myHand = forP1.players.find((p) => p.id === "p1")!.hand;
        expect(myHand[0]!.seenByOpponent).toBe(true);
        expect(myHand[1]!.seenByOpponent).toBeUndefined();

        // p2's view of p1's hand: known slot carries identity, rest are null.
        const forP2 = projectPublicState(state, 1, "p2");
        const oppHand = forP2.players.find((p) => p.id === "p1")!.hand;
        expect(oppHand).toHaveLength(2);
        expect(oppHand[0]).not.toBeNull();
        expect(oppHand[1]).toBeNull();
        expect((oppHand[0] as { knownTo?: string[] }).knownTo).toBeUndefined();
    });

    it("does NOT flag seenByOpponent when only the owner knows a hand card", () => {
        const state = makeState();
        state.players.find((p) => p.id === "p1")!.hand[0].knownTo = ["p1"];
        const forP1 = projectPublicState(state, 1, "p1");
        const myHand = forP1.players.find((p) => p.id === "p1")!.hand;
        expect(myHand[0]!.seenByOpponent).toBeUndefined();
    });

    // Slice 2 (#340) — a REVEALED library card (knownTo = all players) projects
    // face-up to EVERY viewer, including the library owner who would otherwise
    // not auto-know their own order. A look (single knower) does not.
    it("reveal: a library card known to all players is exposed to every viewer", () => {
        const state = makeState();
        const p2 = state.players.find((p) => p.id === "p2")!;
        // p2-l1 revealed to both players (markKnownToAll on p2's library).
        p2.library[0].knownTo = ["p1", "p2"];
        const instanceId = p2.library[0].id; // "p2-l1"

        // The library owner sees their own revealed top card.
        const forP2 = projectPublicState(state, 1, "p2");
        const ownerLib = forP2.players.find((p) => p.id === "p2")!.library;
        expect(ownerLib.count).toBe(2);
        expect(ownerLib.known).toHaveLength(1);
        expect(ownerLib.known[0].index).toBe(0);
        expect(ownerLib.known[0].card.id).toBe(instanceId);

        // The opponent sees the same revealed card at the same index.
        const forP1 = projectPublicState(state, 1, "p1");
        const oppLib = forP1.players.find((p) => p.id === "p2")!.library;
        expect(oppLib.known).toHaveLength(1);
        expect(oppLib.known[0].index).toBe(0);
        expect(oppLib.known[0].card.id).toBe(instanceId);

        // Raw knownTo never crosses the wire for either viewer.
        expect(
            (oppLib.known[0].card as { knownTo?: string[] }).knownTo
        ).toBeUndefined();
        expect(
            (ownerLib.known[0].card as { knownTo?: string[] }).knownTo
        ).toBeUndefined();
    });

    // Slice 5 (#344) — cross-zone movement → projection, end-to-end through the
    // real primitives. An opponent who saw the top of the library still knows
    // the card after the owner draws it: it projects face-up to the opponent
    // and carries `seenByOpponent` in the owner's hand.
    it("witnessed draw: a card the opponent saw on top stays known after drawing it (post-transfer scoping)", () => {
        const state = makeState();
        const p1 = state.players.find((p) => p.id === "p1")!;
        // p2 saw p1's top-of-library card (e.g. a reveal-top effect).
        p1.library[0].knownTo = ["p2"];
        const seenId = p1.library[0].id; // "p1-l1"

        // The owner draws it — library→hand is hidden→hidden, knowledge persists.
        drawCard(p1);
        expect(p1.hand.some((c) => c.id === seenId)).toBe(true);

        // Owner's view: the drawn card is flagged seenByOpponent.
        const forP1 = projectPublicState(state, 1, "p1");
        const ownHand = forP1.players.find((p) => p.id === "p1")!.hand;
        const ownSlot = ownHand.find((c) => c?.id === seenId)!;
        expect(ownSlot.seenByOpponent).toBe(true);

        // Opponent's view of p1's hand: the witnessed card is revealed, the rest
        // are null. Raw knownTo never crosses the wire.
        const forP2 = projectPublicState(state, 1, "p2");
        const oppView = forP2.players.find((p) => p.id === "p1")!.hand;
        const revealed = oppView.find((c) => c?.id === seenId)!;
        expect(revealed).not.toBeNull();
        expect((revealed as { knownTo?: string[] }).knownTo).toBeUndefined();
        expect(oppView.filter((c) => c !== null)).toHaveLength(1);
    });

    // Slice 5 (#344) — a self-scryed card (knownTo = owner only) drawn into hand
    // is known to the owner only and is NOT flagged seenByOpponent.
    it("self-scry then draw: the card is owner-known only, never flagged seenByOpponent", () => {
        const state = makeState();
        const p1 = state.players.find((p) => p.id === "p1")!;
        p1.library[0].knownTo = ["p1"]; // owner scryed it to top
        const scryedId = p1.library[0].id;

        drawCard(p1);

        const forP1 = projectPublicState(state, 1, "p1");
        const ownSlot = forP1.players
            .find((p) => p.id === "p1")!
            .hand.find((c) => c?.id === scryedId)!;
        expect(ownSlot.seenByOpponent).toBeUndefined();

        // The opponent does not see it in p1's hand.
        const forP2 = projectPublicState(state, 1, "p2");
        const oppView = forP2.players.find((p) => p.id === "p1")!.hand;
        expect(oppView.every((c) => c === null)).toBe(true);
    });

    // Slice 5 (#344) — play to a public zone (stack) then return to a hidden
    // zone: old knowledge does NOT resurrect. Casting routes through
    // `removeFromZone`, which empties knownTo at the public-zone boundary.
    it("play-to-public then return-to-hidden: old knowledge does not resurrect", () => {
        const state = makeState();
        const p1 = state.players.find((p) => p.id === "p1")!;
        p1.hand[0].knownTo = ["p2"];
        const cardId = p1.hand[0].id;

        // Cast it: hand → stack (public). Knowledge is emptied.
        const onStack = removeFromZone(state, p1, cardId, "hand", p1.id);
        expect(onStack.knownTo).toBeUndefined();

        // Simulate a return to a hidden zone (e.g. countered to hand): the card
        // carries no knownTo, so the opponent does not re-learn it.
        onStack.zone = "hand";
        p1.hand.push(onStack);

        const forP2 = projectPublicState(state, 1, "p2");
        const oppView = forP2.players.find((p) => p.id === "p1")!.hand;
        const returned = oppView.find((c) => c?.id === cardId);
        expect(returned).toBeUndefined(); // hidden — slot is null, not present by id
    });

    it("reveal vs look: a single-knower library card stays hidden from the other player", () => {
        const state = makeState();
        const p2 = state.players.find((p) => p.id === "p2")!;
        // Only p1 looked — not a reveal.
        p2.library[0].knownTo = ["p1"];

        const forP1 = projectPublicState(state, 1, "p1");
        expect(
            forP1.players.find((p) => p.id === "p2")!.library.known
        ).toHaveLength(1);

        // The library owner p2 did not learn it (no auto-knowledge of own order).
        const forP2 = projectPublicState(state, 1, "p2");
        expect(forP2.players.find((p) => p.id === "p2")!.library.known).toEqual(
            []
        );
    });
});

// ---------------------------------------------------------------------------
// Bidirectional known run (ADR 0026 — scry/Impulse-bottomed cards are known)
// A card the controller looked at and PLACED at the bottom in a chosen order
// stays known (position-certain) until an uncertainty event. The projection
// therefore exposes the contiguous known run from the BOTTOM as well as from
// the TOP; a card known but buried in the middle (unknown at both ends) stays
// face-down — position certainty is lost once an unknown card straddles it.
// ---------------------------------------------------------------------------
describe("projectPublicState — bidirectional known run (ADR 0026)", () => {
    function makeLib(knownFlags: boolean[]): GameState {
        const library = knownFlags.map((known, i) =>
            makeCard(`p1-l${i}`, {
                zone: "library",
                ...(known ? { knownTo: ["p1"] } : {}),
            })
        );
        const state = makeState();
        state.players.find((p) => p.id === "p1")!.library = library;
        return state;
    }

    it("exposes the contiguous known run from the bottom at absolute indices", () => {
        // 5-card library, viewer knows only the bottom two (indices 3,4).
        const state = makeLib([false, false, false, true, true]);
        const lib = projectPublicState(state, 1, "p1").players.find(
            (p) => p.id === "p1"
        )!.library;
        expect(lib.count).toBe(5);
        expect(lib.known.map((k) => k.index).sort((a, b) => a - b)).toEqual([
            3, 4,
        ]);
        expect(lib.known.find((k) => k.index === 3)!.card.id).toBe("p1-l3");
        expect(lib.known.find((k) => k.index === 4)!.card.id).toBe("p1-l4");
    });

    it("exposes top and bottom runs together, hiding a buried known card", () => {
        // known: top(0), buried(2), bottom(4). Only 0 and 4 are contiguous from
        // an end — index 2 is buried between unknowns and stays face-down.
        const state = makeLib([true, false, true, false, true]);
        const lib = projectPublicState(state, 1, "p1").players.find(
            (p) => p.id === "p1"
        )!.library;
        expect(lib.known.map((k) => k.index).sort((a, b) => a - b)).toEqual([
            0, 4,
        ]);
    });

    it("does not double-count when the whole library is known", () => {
        const state = makeLib([true, true, true]);
        const lib = projectPublicState(state, 1, "p1").players.find(
            (p) => p.id === "p1"
        )!.library;
        expect(lib.known.map((k) => k.index).sort((a, b) => a - b)).toEqual([
            0, 1, 2,
        ]);
        expect(lib.known).toHaveLength(3); // no duplicates
    });

    it("gates the bottom run by knownTo (hidden from a non-knower)", () => {
        const state = makeLib([false, false, true, true]);
        const forP2 = projectPublicState(state, 1, "p2");
        expect(forP2.players.find((p) => p.id === "p1")!.library.known).toEqual(
            []
        );
    });
});

// ---------------------------------------------------------------------------
// Face-down exile / impulse-draw — ADR 0026 / PRD #338 (slice 6, #342)
// Exile is normally public; a face-down exile is the CR 406.3 exception, gated
// per-viewer by `knownTo` exactly like a hidden zone.
// ---------------------------------------------------------------------------
describe("projectPublicState — face-down exile (ADR 0026 slice 6, CR 406.3)", () => {
    // End-to-end through the real primitive: p1 impulse-exiles their own top
    // card. Their projection reveals it; the opponent's hides it.
    function stateWithFaceDownExile() {
        const state = makeState();
        const p1 = state.players.find((p) => p.id === "p1")!;
        exileFaceDownCard(
            p1,
            p1.library[0].id,
            "library",
            "p1",
            "face-down-exile"
        );
        return state;
    }

    it("reveals the exiled card's real identity to the controller", () => {
        const state = stateWithFaceDownExile();
        const exiledId = state.players.find((p) => p.id === "p1")!.exile[0].id;
        const defId = "def-p1-l1";

        const forP1 = projectPublicState(state, 1, "p1");
        const exile = forP1.players.find((p) => p.id === "p1")!.exile;
        expect(exile).toHaveLength(1);
        expect(exile[0].id).toBe(exiledId);
        expect(exile[0].card.id).toBe(defId); // real identity, not the sentinel
    });

    it("hides the exiled card's identity from the opponent (face-down sentinel)", () => {
        const state = stateWithFaceDownExile();
        const exiledId = state.players.find((p) => p.id === "p1")!.exile[0].id;

        const forP2 = projectPublicState(state, 1, "p2");
        const exile = forP2.players.find((p) => p.id === "p1")!.exile;
        // The card is still present (a face-down card the opponent can count),
        // but its identity is the sentinel, not the real def.
        expect(exile).toHaveLength(1);
        expect(exile[0].id).toBe(exiledId);
        expect(exile[0].card.id).toBe(FACE_DOWN_CARD_ID);
        expect(exile[0].card.id).not.toBe("def-p1-l1");
    });

    it("never emits raw knownTo on a face-down exiled card, for either viewer", () => {
        const state = stateWithFaceDownExile();
        const forP1 = projectPublicState(state, 1, "p1");
        const forP2 = projectPublicState(state, 1, "p2");
        const p1Card = forP1.players.find((p) => p.id === "p1")!.exile[0];
        const p2Card = forP2.players.find((p) => p.id === "p1")!.exile[0];
        expect((p1Card as { knownTo?: string[] }).knownTo).toBeUndefined();
        expect((p2Card as { knownTo?: string[] }).knownTo).toBeUndefined();
    });

    it("does not strip faceDownOf-style leaks for the opponent", () => {
        const state = stateWithFaceDownExile();
        const forP2 = projectPublicState(state, 1, "p2");
        const p2Card = forP2.players.find((p) => p.id === "p1")!.exile[0];
        expect((p2Card as { faceDownOf?: string }).faceDownOf).toBeUndefined();
    });

    // issue #2092 — a face-down exile card's CHARACTERISTICS live on the
    // instance, not the definition (`convex/gre/state.ts`), so masking only
    // `card.id` leaves `types`/`subtypes`/`power`/`toughness`/`staticAbilities`
    // crossing the wire to a non-knower. CR 406.3: a face-down card in exile is
    // "a card" with no characteristics to show — the opponent should not learn
    // it's e.g. a 4/4 flying Dragon just because it's sitting face down.
    it("masks types/subtypes/power/toughness/staticAbilities from a non-knower (issue #2092)", () => {
        const state = makeState();
        const p1 = state.players.find((p) => p.id === "p1")!;
        p1.library = [
            makeCard("p1-l1", {
                zone: "library",
                types: ["Creature"],
                subtypes: ["Dragon"],
                power: 4,
                toughness: 4,
                staticAbilities: ["flying"],
            }),
        ];
        exileFaceDownCard(
            p1,
            p1.library[0].id,
            "library",
            "p1",
            "face-down-exile"
        );

        const forP2 = projectPublicState(state, 1, "p2");
        const p2Card = forP2.players.find((p) => p.id === "p1")!.exile[0] as {
            types: string[];
            subtypes: string[];
            power?: number;
            toughness?: number;
            staticAbilities: string[];
        };
        expect(p2Card.types).toEqual([]);
        expect(p2Card.subtypes).toEqual([]);
        expect(p2Card.staticAbilities).toEqual([]);
        expect(p2Card.power).toBeUndefined();
        expect(p2Card.toughness).toBeUndefined();
    });

    // issue #2178 — the non-knower leg is an ALLOW-LIST: a graveyard-origin
    // instance carries identity-bearing fields (counters, granted*, textChanges,
    // copiedFrom, …) the library/hand origins never do, and none may survive.
    it("hides every identity-bearing field of a graveyard-origin face-down exile (issue #2178, CR 406.3)", () => {
        const state = makeState();
        const p1 = state.players.find((p) => p.id === "p1")!;
        p1.graveyard = [
            makeCard("p1-g1", {
                zone: "graveyard",
                types: ["Creature"],
                power: 4,
                toughness: 4,
                counters: { "+1/+1": 2 },
                colorOverride: ["R"],
                printedSubtypes: ["Dragon"],
                grantedTypes: ["Artifact"],
                grantedSubtypes: ["Dragon"],
                grantedColors: ["R"],
                grantedSupertypes: ["Legendary"],
                grantedStaticAbilities: ["flying"],
                textChanges: [{ from: "Island", to: "Swamp" }],
                chosenName: "Shivan Dragon",
                copiedFrom: "shivan-dragon",
                grantedFlashback: { mana: { R: 1 } },
                damageMarked: 3,
                isToken: true,
                exiledBySourceId: "src-1",
                castableFromExileBy: "p1",
            } as never),
        ];
        exileFaceDownCard(
            p1,
            p1.graveyard[0].id,
            "graveyard",
            "p1",
            "face-down-exile",
            state
        );

        const forP2 = projectPublicState(state, 1, "p2");
        const p2Card = forP2.players.find((p) => p.id === "p1")!
            .exile[0] as Record<string, unknown>;
        for (const key of [
            "counters",
            "colorOverride",
            "printedSubtypes",
            "grantedTypes",
            "grantedSubtypes",
            "grantedColors",
            "grantedSupertypes",
            "grantedStaticAbilities",
            "textChanges",
            "chosenName",
            "copiedFrom",
            "grantedFlashback",
            "damageMarked",
            "isToken",
            "power",
            "toughness",
        ]) {
            expect(p2Card[key], key).toBeUndefined();
        }
        expect(p2Card.faceDown).toBe(true);
        expect((p2Card.card as { id: string }).id).toBe(FACE_DOWN_CARD_ID);
        expect(p2Card.ownerId).toBe("p1");
        // The allow-listed optional fields still cross the wire.
        expect(p2Card.faceDownBy).toBe("face-down-exile");
        expect(p2Card.exiledBySourceId).toBe("src-1");
        expect(p2Card.castableFromExileBy).toBe("p1");
    });

    it("does NOT mask characteristics from the knower/controller (issue #2092)", () => {
        const state = makeState();
        const p1 = state.players.find((p) => p.id === "p1")!;
        p1.library = [
            makeCard("p1-l1", {
                zone: "library",
                types: ["Creature"],
                subtypes: ["Dragon"],
                power: 4,
                toughness: 4,
                staticAbilities: ["flying"],
            }),
        ];
        exileFaceDownCard(
            p1,
            p1.library[0].id,
            "library",
            "p1",
            "face-down-exile"
        );

        const forP1 = projectPublicState(state, 1, "p1");
        const p1Card = forP1.players.find((p) => p.id === "p1")!.exile[0] as {
            types: string[];
            subtypes: string[];
            power?: number;
            toughness?: number;
            staticAbilities: string[];
        };
        expect(p1Card.types).toEqual(["Creature"]);
        expect(p1Card.subtypes).toEqual(["Dragon"]);
        expect(p1Card.staticAbilities).toEqual(["flying"]);
        expect(p1Card.power).toBe(4);
        expect(p1Card.toughness).toBe(4);
    });

    it("keeps an ordinary face-up exiled card public to all viewers", () => {
        // A card sent to exile via the normal path has no knownTo, so it stays
        // public — the face-down gate only triggers on non-empty knownTo.
        const state = makeState();
        const p1 = state.players.find((p) => p.id === "p1")!;
        const faceUp = makeCard("p1-x1", { zone: "exile" });
        p1.exile.push(faceUp);

        const forP2 = projectPublicState(state, 1, "p2");
        const card = forP2.players
            .find((p) => p.id === "p1")!
            .exile.find((c) => c.id === "p1-x1")!;
        expect(card.card.id).toBe("def-p1-x1"); // real identity to everyone
    });

    // issue #3001 — the regression the impulse fix rides on: a card its
    // controller had LOOKED at (scry, surveil, a Future Sight-style top-card
    // grant) carries a live `knownTo` while it sits in the library, and that
    // stamp
    // must die the moment it reaches the public exile zone. If it survived,
    // every impulse card would go back to being hidden from the opponent by
    // accident, with no producer and no call site to blame.
    it("clears a stale look-grant when the looked-at card is then exiled FACE UP (CR 406.3)", () => {
        const state = makeState();
        const p1 = state.players.find((p) => p.id === "p1")!;
        const top = p1.library[0];
        // The look: only the controller knows the top card (ADR 0026).
        grantKnowledge(state, "p1", [top.id], "p1");
        expect(top.knownTo).toEqual(["p1"]);

        // The exile: the ordinary zone-mover, the path every impulse card now
        // takes. Entering a public zone empties the per-viewer knowledge.
        moveCard(p1, top.id, "library", "exile");
        expect(p1.exile[0].knownTo).toBeUndefined();

        for (const viewer of ["p1", "p2"] as const) {
            const projected = projectPublicState(state, 1, viewer);
            const slim = projected.players
                .find((p) => p.id === "p1")!
                .exile.find((c) => c.id === top.id)!;
            expect(slim.card.id).toBe("def-p1-l1"); // real identity to BOTH
            expect(slim.card.id).not.toBe(FACE_DOWN_CARD_ID);
            expect(slim.faceDown).toBeUndefined();
            expect(slim.faceDownBy).toBeUndefined();
        }
    });
});

describe("C5 named counters + draw-game projection (#384, CR 122 / 104.4a)", () => {
    it("named + P/T counters on a battlefield permanent survive both projections", () => {
        const state = makeState();
        const perm = state.players[0].battlefield[0];
        perm.counters = { sleep: 2, pin: 3, "+1/+1": 1, "-0/-2": 4 };

        const pub = projectPublicState(state, 1, "p1");
        const slimPub = pub.players[0].battlefield.find(
            (c) => c.id === "p1-b1"
        )!;
        expect(slimPub.counters).toEqual({
            sleep: 2,
            pin: 3,
            "+1/+1": 1,
            "-0/-2": 4,
        });

        const full = projectFullState(state, 1);
        const slimFull = full.players[0].battlefield.find(
            (c) => c.id === "p1-b1"
        )!;
        expect(slimFull.counters).toEqual({
            sleep: 2,
            pin: 3,
            "+1/+1": 1,
            "-0/-2": 4,
        });
    });

    it("a drawn game (CR 104.4a) projects with isDraw and no winner/loser", () => {
        const state = makeState({
            gameOver: {
                winnerId: "",
                loserId: "",
                reason: "draw",
                isDraw: true,
            },
        });
        const pub = projectPublicState(state, 1, "p1");
        expect(pub.gameOver?.isDraw).toBe(true);
        expect(pub.gameOver?.reason).toBe("draw");
        expect(pub.gameOver?.winnerId).toBe("");
    });
});

// Divide-as-you-choose wire-lock (CR 601.2d / 120.4): the client reads
// `pendingTarget.divideTotal` (to show the steppers + un-stack identical
// permanents) and `pendingTarget.divideAmounts` (the running split). Both must
// survive the projection verbatim — a refactor that reshapes pendingTarget must
// not silently drop them and re-break the "divides evenly" symptom.
describe("divide-as-you-choose pendingTarget survives the wire (CR 601.2d)", () => {
    it("preserves divideTotal + divideAmounts through projectPublicState", () => {
        const state = makeState({
            pendingTarget: {
                playerId: "p1",
                cardInstanceId: "pyro1",
                targetType: "Creature",
                selected: [{ type: "permanent", id: "a" }],
                divideTotal: 4,
                divideAmounts: { "permanent:a": 3 },
            },
        } as unknown as Partial<GameState>);
        const pub = projectPublicState(state, 1, "p1");
        expect(pub.pendingTarget?.divideTotal).toBe(4);
        expect(pub.pendingTarget?.divideAmounts).toEqual({ "permanent:a": 3 });
    });
});

// Fact or Fiction (ADR 0053) — a LIBRARY-zone divide is hidden, so the
// projection must expose the divided cards face-up to the acting player: the
// divided `candidateIds` to the DIVIDER (step 1, `divide-piles`), and the two
// completed piles to the CHOOSER (step 2, `pick-pile`). Battlefield / graveyard
// divides are already public and need no exposure.
describe("pile-division library exposure (ADR 0053, CR 401.4)", () => {
    // p1 casts Fact or Fiction on their own library; p2 (opponent) divides the
    // revealed top 3. Chooser of `divide-piles` = the divider p2; zone owner =
    // p1's library.
    function stateWithDivide(): GameState {
        return makeState({
            players: [
                makePlayer("p1", {
                    library: [
                        makeCard("p1-l1", { zone: "library" }),
                        makeCard("p1-l2", { zone: "library" }),
                        makeCard("p1-l3", { zone: "library" }),
                    ],
                }),
                makePlayer("p2"),
            ],
            pendingChoices: [
                {
                    stackItemId: "s1",
                    step: 0,
                    choiceId: "fof:divide",
                    playerId: "p2",
                    zoneOwnerId: "p1",
                    kind: "divide-piles",
                    zone: "library",
                    count: { min: 0, max: 3 },
                    candidateIds: ["p1-l1", "p1-l2", "p1-l3"],
                    prompt: "Separate the revealed cards into two piles.",
                },
            ],
        });
    }

    // Step 2: p2 submitted pile A = [l1], pile B = [l2, l3]; now p1 (caster)
    // chooses. The pile cards still sit in p1's library.
    function stateWithPick(): GameState {
        return makeState({
            players: [
                makePlayer("p1", {
                    library: [
                        makeCard("p1-l1", { zone: "library" }),
                        makeCard("p1-l2", { zone: "library" }),
                        makeCard("p1-l3", { zone: "library" }),
                    ],
                }),
                makePlayer("p2"),
            ],
            pendingChoices: [
                {
                    stackItemId: "s1",
                    step: 0,
                    choiceId: "fof:pick",
                    playerId: "p1",
                    kind: "pick-pile",
                    count: 1,
                    pileA: ["p1-l1"],
                    pileB: ["p1-l2", "p1-l3"],
                    prompt: "Choose a pile.",
                },
            ],
        });
    }

    it("exposes the divided candidateIds face-up to the divider only", () => {
        const result = projectPublicState(stateWithDivide(), 1, "p2");
        const owner = result.players.find((p) => p.id === "p1")!;
        expect(owner.libraryPeek!.map((c) => c.id)).toEqual([
            "p1-l1",
            "p1-l2",
            "p1-l3",
        ]);
    });

    it("hides the divided cards from the non-divider (the caster waits)", () => {
        const result = projectPublicState(stateWithDivide(), 1, "p1");
        const owner = result.players.find((p) => p.id === "p1")!;
        expect(owner.libraryPeek).toBeUndefined();
    });

    it("exposes both piles face-up to the chooser at pick-pile", () => {
        const result = projectPublicState(stateWithPick(), 1, "p1");
        const owner = result.players.find((p) => p.id === "p1")!;
        expect(new Set(owner.libraryPeek!.map((c) => c.id))).toEqual(
            new Set(["p1-l1", "p1-l2", "p1-l3"])
        );
    });

    it("hides the piles from the non-chooser at pick-pile", () => {
        const result = projectPublicState(stateWithPick(), 1, "p2");
        const owner = result.players.find((p) => p.id === "p1")!;
        expect(owner.libraryPeek).toBeUndefined();
    });
});

describe("companion slot wire projection (CR 702.139c, ADR 0064, issue #1391)", () => {
    const MOUNTAIN = getCardByName("Mountain").id;

    function stateWithCompanion(
        overrides: Partial<PlayerState> = {}
    ): GameState {
        const p1 = makePlayer("p1", {
            battlefield: [
                makeCard("p1-land-1", {
                    zone: "battlefield",
                    types: ["Land"],
                    card: { id: MOUNTAIN },
                }),
                makeCard("p1-land-2", {
                    zone: "battlefield",
                    types: ["Land"],
                    card: { id: MOUNTAIN },
                }),
                makeCard("p1-land-3", {
                    zone: "battlefield",
                    types: ["Land"],
                    card: { id: MOUNTAIN },
                }),
            ],
            companion: {
                instance: makeCard("p1-companion", { zone: "library" }),
                used: false,
            },
            ...overrides,
        });
        const p2 = makePlayer("p2");
        return makeState({
            players: [p1, p2],
            phase: "PRECOMBAT_MAIN" as GameState["phase"],
            activePlayerId: "p1",
            priorityPlayerId: "p1",
            stack: [],
        });
    }

    // SURFACE assertion driven THROUGH projectPublicState (the reducer) —
    // a hand-built view would mask a dropped field (gre-development.md
    // "Frontend wiring analysis").
    it("reveals the companion slot to BOTH players (CR 702.139c)", () => {
        const state = stateWithCompanion();
        for (const viewerId of ["p1", "p2"]) {
            const projected = projectPublicState(state, 1, viewerId);
            const owner = projected.players.find((p) => p.id === "p1")!;
            expect(owner.companion?.instance.id).toBe("p1-companion");
            expect(owner.companion?.used).toBe(false);
        }
    });

    it("carries the canSummon affordance ONLY to the companion's own controller", () => {
        const state = stateWithCompanion();
        const ownView = projectPublicState(state, 1, "p1");
        const opponentView = projectPublicState(state, 1, "p2");
        expect(
            ownView.players.find((p) => p.id === "p1")!.companion?.canSummon
        ).toBe(true);
        expect(
            opponentView.players.find((p) => p.id === "p1")!.companion
                ?.canSummon
        ).toBeUndefined();
    });

    it("canSummon reads false once the companion has been used", () => {
        const state = stateWithCompanion({
            companion: {
                instance: makeCard("p1-companion", { zone: "library" }),
                used: true,
            },
        });
        const projected = projectPublicState(state, 1, "p1");
        const owner = projected.players.find((p) => p.id === "p1")!;
        expect(owner.companion?.used).toBe(true);
        expect(owner.companion?.canSummon).toBe(false);
    });

    it("carries the companion slot through the full debug projection too", () => {
        const state = stateWithCompanion();
        const projected = projectFullState(state, 1);
        const owner = projected.players.find((p) => p.id === "p1")!;
        expect(owner.companion?.instance.id).toBe("p1-companion");
        expect(owner.companion?.canSummon).toBe(true);
    });

    it("omits the companion field entirely when the slot is empty", () => {
        const state = stateWithCompanion({ companion: undefined });
        const projected = projectPublicState(state, 1, "p1");
        const owner = projected.players.find((p) => p.id === "p1")!;
        expect(owner.companion).toBeUndefined();
    });
});

// CR 601.2g (issue #1445) — the parked generic-mana spend choice must survive
// the wire: `pendingCast`/`pendingActivation` are NOT in either projection's
// `Omit<...>` list, so they ride the trailing `...state` spread untouched —
// but a dropped field is exactly the class of bug this test guards against
// (gre-development.md "Frontend wiring analysis": a wire-strip is silent
// server-side and only shows up as a missing prompt client-side).
describe("manaSpendChoice survives the wire (CR 601.2g, issue #1445)", () => {
    it("preserves pendingCast.manaSpendChoice through projectPublicState", () => {
        const state = makeState({
            pendingCast: {
                playerId: "p1",
                cardInstanceId: "spell1",
                manaCost: { generic: 1 },
                tappedLandIds: [],
                manaSpendChoice: { generic: 1, candidateColors: ["U", "G"] },
            },
        } as unknown as Partial<GameState>);
        const projected = projectPublicState(state, 1, "p1");
        expect(projected.pendingCast?.manaSpendChoice).toEqual({
            generic: 1,
            candidateColors: ["U", "G"],
        });
    });

    it("preserves pendingActivation.manaSpendChoice through projectPublicState", () => {
        const state = makeState({
            pendingActivation: {
                playerId: "p1",
                cardInstanceId: "art1",
                abilityId: "tap-for-white",
                manaCost: { generic: 1 },
                tappedLandIds: [],
                manaSpendChoice: { generic: 1, candidateColors: ["W", "B"] },
            },
        } as unknown as Partial<GameState>);
        const projected = projectPublicState(state, 1, "p1");
        expect(projected.pendingActivation?.manaSpendChoice).toEqual({
            generic: 1,
            candidateColors: ["W", "B"],
        });
    });

    it("preserves manaSpendChoice through the full debug projection too", () => {
        const state = makeState({
            pendingCast: {
                playerId: "p1",
                cardInstanceId: "spell1",
                manaCost: { generic: 2 },
                tappedLandIds: [],
                manaSpendChoice: { generic: 2, candidateColors: ["R", "G"] },
            },
        } as unknown as Partial<GameState>);
        const projected = projectFullState(state, 1);
        expect(projected.pendingCast?.manaSpendChoice).toEqual({
            generic: 2,
            candidateColors: ["R", "G"],
        });
    });
});
