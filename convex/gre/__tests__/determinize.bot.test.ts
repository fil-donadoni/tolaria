// Determinization for ISMCTS (issue #112). `determinize` samples one plausible
// world: hidden zones (opponent hand + both libraries) are re-dealt, every
// public fact and every zone COUNT is preserved, and the result is pure and
// reproducible given the RNG stream. See `convex/gre/determinize.ts`.
import { describe, expect, it } from "vitest";
import { getCardByName, getDefinition } from "../../cards";
import { withTemporaryDefinition } from "../../cards/registry";
import { PLACEHOLDER_CARD_ID } from "../constants";
import { unseenRemainder } from "../deckKnowledge";
import { determinize, worldOpponentModel } from "../determinize";
import { applyPendingChoiceSubmit } from "../pendingChoiceSubmit";
import { buildSpellContext, resolveTopOfStack, type GameState } from "../state";
import { projectPublicState } from "../../gameProjections";
import { makeRng } from "../rng";
import { makeBlockDeltaLens, searchWithTrace } from "../search";
import { DEFAULT_EVAL_WEIGHTS } from "../ai/evalWeights";
import {
    LADDER_VARIANTS,
    resolveOpponentModel,
    setSearchVariant,
    type TrueHandModel,
} from "../ai/searchVariant";
import { runBladeScenario } from "../ai/blade/runner";
import type { BladeScenario } from "../ai/blade/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";

const BEARS = getCardByName("Grizzly Bears").id;
const GIANT = getCardByName("Hill Giant").id;
const BOLT = getCardByName("Lightning Bolt").id;
const MOUNTAIN = getCardByName("Mountain").id;

/** A mid-game position with full hidden information so determinize has real
 *  pools to re-deal: observer p1 with a known hand + a stocked library, and a
 *  hidden opponent p2 with hand + library. */
function fullInfoState() {
    const lib = (owner: string, ids: string[]) =>
        ids.map((cardId, i) =>
            makeInstance(cardId, {
                controllerId: owner,
                ownerId: owner,
                id: `${owner}-lib-${i}`,
                zone: "library",
            })
        );
    const hand = (owner: string, ids: string[]) =>
        ids.map((cardId, i) =>
            makeInstance(cardId, {
                controllerId: owner,
                ownerId: owner,
                id: `${owner}-hand-${i}`,
                zone: "hand",
            })
        );
    return makeState({
        players: [
            makePlayer("p1", {
                hand: hand("p1", [BOLT, BEARS]),
                library: lib("p1", [MOUNTAIN, MOUNTAIN, GIANT, BEARS, BOLT]),
                battlefield: [
                    makeInstance(MOUNTAIN, { controllerId: "p1", id: "p1-m" }),
                ],
                graveyard: [
                    makeInstance(BEARS, {
                        controllerId: "p1",
                        id: "p1-gy",
                        zone: "graveyard",
                    }),
                ],
            }),
            makePlayer("p2", {
                hand: hand("p2", [GIANT, BOLT, MOUNTAIN]),
                library: lib("p2", [BEARS, BEARS, GIANT, MOUNTAIN]),
                battlefield: [
                    makeInstance(GIANT, { controllerId: "p2", id: "p2-g" }),
                ],
                life: 17,
            }),
        ],
    });
}

const sortedIds = (cards: { id: string }[]) => cards.map((c) => c.id).sort();

describe("determinize — public state untouched (issue #112)", () => {
    it("leaves battlefields, graveyards, life and the observer's hand identical", () => {
        const state = fullInfoState();
        const out = determinize(state, "p1", makeRng(1));

        const [p1, p2] = out.players;
        // Battlefields and graveyards (public) are byte-identical.
        expect(sortedIds(p1.battlefield)).toEqual(["p1-m"]);
        expect(sortedIds(p2.battlefield)).toEqual(["p2-g"]);
        expect(sortedIds(p1.graveyard)).toEqual(["p1-gy"]);
        expect(p2.life).toBe(17);
        // Observer's own hand is known — kept exactly (same ids).
        expect(sortedIds(p1.hand)).toEqual(["p1-hand-0", "p1-hand-1"]);
    });
});

describe("determinize — respects hidden zone counts (issue #112)", () => {
    it("preserves opponent hand size and both library sizes", () => {
        const state = fullInfoState();
        const out = determinize(state, "p1", makeRng(7));
        const [p1, p2] = out.players;
        expect(p2.hand.length).toBe(3);
        expect(p2.library.length).toBe(4);
        expect(p1.library.length).toBe(5);
    });

    it("preserves the opponent's hidden multiset (hand ∪ library) by card id", () => {
        const state = fullInfoState();
        const before = sortedIds([
            ...state.players[1].hand,
            ...state.players[1].library,
        ]);
        const out = determinize(state, "p1", makeRng(7));
        const after = sortedIds([
            ...out.players[1].hand,
            ...out.players[1].library,
        ]);
        expect(after).toEqual(before);
    });

    it("re-tags dealt cards with the zone they land in", () => {
        const state = fullInfoState();
        const out = determinize(state, "p1", makeRng(3));
        expect(out.players[1].hand.every((c) => c.zone === "hand")).toBe(true);
        expect(out.players[1].library.every((c) => c.zone === "library")).toBe(
            true
        );
    });
});

// Issue #10436 (ADR 0026) — an opponent HAND card the observer has been shown
// (`knownTo`: a look-at-hand effect, a reveal) is a fact on the no-decklist
// path too, exactly as `fillHiddenZonesFrom` already keeps it on the informed
// and blinded ones. Pooling it with the library is what had Deep-Cavern Bat's
// optional pick decline every game: its candidates left the hand.
describe("determinize — a looked-at opponent hand card stays in hand, no decklist (issue #10436)", () => {
    const SEEDS = Array.from({ length: 20 }, (_, i) => i + 1);
    const shownState = () => {
        const state = fullInfoState();
        state.players[1].hand[0].knownTo = ["p1"];
        return state;
    };

    it("keeps the shown card in the opponent's hand with its own id, every seed", () => {
        const state = shownState();
        for (const seed of SEEDS) {
            const p2 = determinize(state, "p1", makeRng(seed)).players[1];
            const kept = p2.hand.find((c) => c.id === "p2-hand-0");
            expect(kept?.card.id).toBe(GIANT);
            expect(kept?.zone).toBe("hand");
            expect(p2.library.some((c) => c.id === "p2-hand-0")).toBe(false);
        }
    });

    it("still re-deals the hand slots the observer has NOT been shown", () => {
        const state = shownState();
        const unknown = ["p2-hand-1", "p2-hand-2"];
        const leftHand = SEEDS.some((seed) => {
            const p2 = determinize(state, "p1", makeRng(seed)).players[1];
            return unknown.some((id) => p2.library.some((c) => c.id === id));
        });
        expect(leftHand).toBe(true);
    });

    it("preserves both zone sizes and never duplicates a card across them", () => {
        const state = shownState();
        const before = sortedIds([
            ...state.players[1].hand,
            ...state.players[1].library,
        ]);
        for (const seed of SEEDS) {
            const p2 = determinize(state, "p1", makeRng(seed)).players[1];
            expect(p2.hand.length).toBe(3);
            expect(p2.library.length).toBe(4);
            expect(sortedIds([...p2.hand, ...p2.library])).toEqual(before);
        }
    });

    it("ignores a stamp that names only the OTHER player — the observer's own gate", () => {
        const state = fullInfoState();
        state.players[1].hand[0].knownTo = ["p2"];
        const leftHand = SEEDS.some((seed) =>
            determinize(state, "p1", makeRng(seed)).players[1].library.some(
                (c) => c.id === "p2-hand-0"
            )
        );
        expect(leftHand).toBe(true);
    });
});

describe("determinize — purity & determinism (issue #112)", () => {
    it("does not mutate the input state", () => {
        const state = fullInfoState();
        const snapshot = JSON.stringify(state);
        determinize(state, "p1", makeRng(42));
        expect(JSON.stringify(state)).toBe(snapshot);
    });

    it("is reproducible: same seed → identical world", () => {
        const state = fullInfoState();
        const a = determinize(state, "p1", makeRng(99));
        const b = determinize(state, "p1", makeRng(99));
        expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    });

    it("re-deals differently across seeds (samples the hidden space)", () => {
        const state = fullInfoState();
        // The opponent's hand is drawn from 7 mixed cards; two different seeds
        // should land on different hands at least once across a few tries.
        const hands = [1, 2, 3, 4, 5].map((s) =>
            sortedIds(
                determinize(state, "p1", makeRng(s)).players[1].hand
            ).join(",")
        );
        expect(new Set(hands).size).toBeGreaterThan(1);
    });

    it("is a faithful no-op when hidden zones are empty (production projection)", () => {
        // The bot's own wire view: own hand known, libraries dropped to empty,
        // opponent hand empty. Nothing to re-deal.
        const state = makeState({
            players: [
                makePlayer("p1", {
                    hand: [makeInstance(BOLT, { id: "h0", zone: "hand" })],
                }),
                makePlayer("p2", {}),
            ],
        });
        const out = determinize(state, "p1", makeRng(5));
        expect(JSON.stringify(out)).toBe(JSON.stringify(state));
    });
});

// ─────────────────────────────────────────────────────────────────────────────
// CR 401.5 (issue #1095) — a continuously-revealed library top is PUBLIC
// information, so determinization must not re-sample it. Without the pin the
// search reasons about a top card the bot can plainly see is a different card:
// the observer's own library gets reshuffled, and the opponent's top card is
// pooled with their hand and can even come back IN HAND.
describe("determinize — a CR 401.5 revealed library top is pinned (issue #1095)", () => {
    const SPY = getCardByName("Goblin Spy").id;

    const lib = (owner: string, ids: string[]) =>
        ids.map((cardId, i) =>
            makeInstance(cardId, {
                controllerId: owner,
                ownerId: owner,
                id: `${owner}-lib-${i}`,
                zone: "library",
            })
        );
    const hand = (owner: string, ids: string[]) =>
        ids.map((cardId, i) =>
            makeInstance(cardId, {
                controllerId: owner,
                ownerId: owner,
                id: `${owner}-hand-${i}`,
                zone: "hand",
            })
        );

    /** `spyOwner` controls a Goblin Spy; both players have hidden zones big
     *  enough that an unpinned shuffle would move the top card with
     *  overwhelming probability across the seeds tried. */
    const stateWithSpy = (spyOwner: "p1" | "p2") =>
        makeState({
            players: [
                makePlayer("p1", {
                    hand: hand("p1", [BOLT, BEARS, GIANT]),
                    library: lib("p1", [
                        MOUNTAIN,
                        BEARS,
                        GIANT,
                        BOLT,
                        BEARS,
                        GIANT,
                        BOLT,
                    ]),
                    battlefield:
                        spyOwner === "p1"
                            ? [
                                  makeInstance(SPY, {
                                      controllerId: "p1",
                                      id: "spy",
                                  }),
                              ]
                            : [],
                }),
                makePlayer("p2", {
                    hand: hand("p2", [BOLT, BEARS, GIANT]),
                    library: lib("p2", [
                        MOUNTAIN,
                        BEARS,
                        GIANT,
                        BOLT,
                        BEARS,
                        GIANT,
                        BOLT,
                    ]),
                    battlefield:
                        spyOwner === "p2"
                            ? [
                                  makeInstance(SPY, {
                                      controllerId: "p2",
                                      id: "spy",
                                  }),
                              ]
                            : [],
                }),
            ],
        });

    it("keeps the OBSERVER's revealed top card at index 0 across every seed", () => {
        const state = stateWithSpy("p1");
        const topId = state.players[0].library[0].id;
        for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
            const out = determinize(state, "p1", makeRng(seed));
            expect(out.players[0].library[0].id).toBe(topId);
            expect(out.players[0].library).toHaveLength(7);
        }
    });

    it("keeps the OPPONENT's revealed top card at index 0 and out of their hand", () => {
        const state = stateWithSpy("p2");
        const topId = state.players[1].library[0].id;
        for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
            const out = determinize(state, "p1", makeRng(seed));
            expect(out.players[1].library[0].id).toBe(topId);
            expect(out.players[1].hand.map((c) => c.id)).not.toContain(topId);
            // Counts are still exact (CR 704.5b depends on them).
            expect(out.players[1].library).toHaveLength(7);
            expect(out.players[1].hand).toHaveLength(3);
        }
    });

    it("still re-deals everything BELOW the pinned top card", () => {
        const state = stateWithSpy("p1");
        const belows = [1, 2, 3, 4, 5].map((s) =>
            determinize(state, "p1", makeRng(s))
                .players[0].library.slice(1)
                .map((c) => c.id)
                .join(",")
        );
        expect(new Set(belows).size).toBeGreaterThan(1);
    });

    it("does NOT pin anything when no Goblin Spy is on the battlefield", () => {
        const state = stateWithSpy("p1");
        state.players[0].battlefield = [];
        const tops = [1, 2, 3, 4, 5, 6, 7, 8].map(
            (s) => determinize(state, "p1", makeRng(s)).players[0].library[0].id
        );
        expect(new Set(tops).size).toBeGreaterThan(1);
    });

    it("does not crash on an empty library under an active reveal", () => {
        const state = stateWithSpy("p1");
        state.players[0].library = [];
        const out = determinize(state, "p1", makeRng(3));
        expect(out.players[0].library).toEqual([]);
    });
});

// ─────────────────────────────────────────────────────────────────────────────
// Issue #2789 / PRD #2787 — the INFORMED opponent. With a decklist for the
// opponent's seat, their hidden zones stop being re-dealt from whatever they
// happen to hold and start being SAMPLED from what that decklist still admits.
// Without it the simulated opponent holds placeholders, resolves to no
// `CardDefinition`, and therefore never casts anything from this moment to the
// end of the game — a systematic optimism no search budget corrects.
describe("determinize — informed opponent sampling (issue #2789)", () => {
    /** `hiddenCount` opaque placeholders, exactly what the state adapter hands
     *  the search for a blind seat's hidden zone. */
    const opaque = (owner: string, zone: "hand" | "library", n: number) =>
        Array.from({ length: n }, (_, i) => ({
            id: `placeholder:${zone}:${owner}:${i}`,
            card: { id: PLACEHOLDER_CARD_ID },
            controllerId: owner,
            ownerId: owner,
            zone,
            types: [],
            subtypes: [],
            staticAbilities: [],
            isTapped: false,
        }));

    /** The production shape: observer p1 sees its own hand; opponent p2's
     *  hidden zones arrive as counts filled with placeholders. */
    const wireShapedState = (handCount: number, libraryCount: number) =>
        makeState({
            players: [
                makePlayer("p1", {
                    hand: [makeInstance(BOLT, { id: "p1-h0", zone: "hand" })],
                }),
                makePlayer("p2", {
                    hand: opaque("p2", "hand", handCount),
                    library: opaque("p2", "library", libraryCount),
                }),
            ],
        });

    const OPP_DECK = [BEARS, BEARS, BEARS, BEARS, GIANT, BOLT, MOUNTAIN];
    const knowledge = (cardIds: string[]) => [{ playerId: "p2", cardIds }];
    const cardIds = (cards: { card: Record<string, unknown> }[]) =>
        cards.map((c) => String(c.card.id ?? ""));

    it("fills the opponent's hidden zones with REAL identities from their decklist", () => {
        const state = wireShapedState(2, 4);
        const out = determinize(state, "p1", makeRng(11), knowledge(OPP_DECK));

        const hidden = [...out.players[1].hand, ...out.players[1].library];
        expect(hidden).toHaveLength(6);
        // Nothing opaque survives: every slot is a card the deck could hold.
        expect(cardIds(hidden)).not.toContain(PLACEHOLDER_CARD_ID);
        for (const id of cardIds(hidden)) expect(OPP_DECK).toContain(id);
    });

    it("draws only as many cards as it places — work scales with the slots, not the decklist (issue #2878)", () => {
        // Two hidden hand slots, no library, a 60-card decklist: the sampler
        // owes two draws. The observer's own library is empty, so every rng
        // call below is the opponent's sample.
        const deck60 = Array.from(
            { length: 60 },
            (_, i) => [BEARS, GIANT, BOLT, MOUNTAIN][i % 4]
        );
        const state = wireShapedState(2, 0);
        const inner = makeRng(29);
        let calls = 0;
        const counted = () => {
            calls++;
            return inner();
        };
        const out = determinize(state, "p1", counted, knowledge(deck60));

        expect(out.players[1].hand).toHaveLength(2);
        expect(cardIds(out.players[1].hand)).not.toContain(PLACEHOLDER_CARD_ID);
        expect(calls).toBe(2);
        // Same seed, same knowledge: the identical world.
        const again = determinize(state, "p1", makeRng(29), knowledge(deck60));
        expect(cardIds(again.players[1].hand)).toEqual(
            cardIds(out.players[1].hand)
        );
    });

    it("is a no-op for a seat with NO entry — the blind path is untouched", () => {
        const state = wireShapedState(2, 4);
        const blind = determinize(state, "p1", makeRng(11));
        // Knowledge for a seat that is not in this game changes nothing.
        const other = determinize(state, "p1", makeRng(11), [
            { playerId: "nobody", cardIds: OPP_DECK },
        ]);
        expect(JSON.stringify(other)).toBe(JSON.stringify(blind));
    });

    it("never imagines a fifth copy of a four-of (evidence consistency)", () => {
        // Three Bears already accounted for in public zones, so the deck admits
        // exactly ONE more — and the hidden zones have six slots to fill.
        const state = wireShapedState(2, 4);
        state.players[1].battlefield = [
            makeInstance(BEARS, { controllerId: "p2", id: "p2-bf-0" }),
            makeInstance(BEARS, { controllerId: "p2", id: "p2-bf-1" }),
        ];
        state.players[1].graveyard = [
            makeInstance(BEARS, {
                controllerId: "p2",
                ownerId: "p2",
                id: "p2-gy-0",
                zone: "graveyard",
            }),
        ];

        for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
            const out = determinize(
                state,
                "p1",
                makeRng(seed),
                knowledge(OPP_DECK)
            );
            const hidden = cardIds([
                ...out.players[1].hand,
                ...out.players[1].library,
            ]);
            expect(hidden.filter((id) => id === BEARS)).toHaveLength(1);
            // Counts are public facts and survive regardless (CR 704.5b).
            expect(out.players[1].hand).toHaveLength(2);
            expect(out.players[1].library).toHaveLength(4);
        }
    });

    it("pads with placeholders when the decklist runs out, keeping counts exact", () => {
        // Two cards of deck knowledge against six hidden slots: four slots have
        // no identity the deck can supply. A short library would deck the
        // opponent out early and hand the bot a phantom win (CR 704.5b).
        const state = wireShapedState(2, 4);
        const out = determinize(
            state,
            "p1",
            makeRng(3),
            knowledge([BOLT, GIANT])
        );

        expect(out.players[1].hand).toHaveLength(2);
        expect(out.players[1].library).toHaveLength(4);
        const hidden = cardIds([
            ...out.players[1].hand,
            ...out.players[1].library,
        ]);
        expect(hidden.filter((id) => id === PLACEHOLDER_CARD_ID)).toHaveLength(
            4
        );
    });

    it("keeps a CR 401.5 revealed top card pinned, and out of the imagined hand", () => {
        const SPY = getCardByName("Goblin Spy").id;
        const state = wireShapedState(2, 4);
        // p2 controls the Spy, so p2's top card is public to p1 as well.
        state.players[1].battlefield = [
            makeInstance(SPY, { controllerId: "p2", id: "p2-spy" }),
        ];
        state.players[1].library = [
            makeInstance(GIANT, {
                controllerId: "p2",
                ownerId: "p2",
                id: "p2-top",
                zone: "library",
            }),
            ...opaque("p2", "library", 3),
        ];

        for (const seed of [1, 2, 3, 4, 5, 6]) {
            const out = determinize(
                state,
                "p1",
                makeRng(seed),
                knowledge(OPP_DECK)
            );
            // The real instance is still at index 0 — not a guess of the same
            // name, the SAME instance.
            expect(out.players[1].library[0].id).toBe("p2-top");
            // …and it was struck from the pool, so it is not dealt a SECOND
            // time into the hand: the deck holds exactly one Hill Giant.
            const hidden = cardIds([
                ...out.players[1].hand,
                ...out.players[1].library,
            ]);
            expect(hidden.filter((id) => id === GIANT)).toHaveLength(1);
            expect(out.players[1].library).toHaveLength(4);
            expect(out.players[1].hand).toHaveLength(2);
        }
    });

    it("never re-samples the OBSERVER's own hand, even with an entry for that seat", () => {
        const state = wireShapedState(2, 4);
        const out = determinize(state, "p1", makeRng(5), [
            { playerId: "p1", cardIds: OPP_DECK },
            { playerId: "p2", cardIds: OPP_DECK },
        ]);
        // The bot SEES its own hand; re-deriving it from the decklist would
        // destroy information it legitimately has.
        expect(out.players[0].hand.map((c) => c.id)).toEqual(["p1-h0"]);
        expect(cardIds(out.players[0].hand)).toEqual([BOLT]);
    });

    it("keeps a hidden card the observer HAS been shown, instead of guessing over it", () => {
        // A face-up-revealed opponent hand card (a Thoughtseige-style pick, a
        // reveal effect) carries `knownTo` naming the observer. Sampling over
        // it would have the bot forget a card it is looking at RIGHT NOW —
        // strictly worse than the blind path, which at least only moves it.
        const state = wireShapedState(2, 4);
        const revealed = makeInstance(GIANT, {
            controllerId: "p2",
            ownerId: "p2",
            id: "p2-revealed",
            zone: "hand",
        });
        revealed.knownTo = ["p1", "p2"];
        state.players[1].hand = [revealed, ...opaque("p2", "hand", 1)];

        for (const seed of [1, 2, 3, 4, 5, 6]) {
            const out = determinize(
                state,
                "p1",
                makeRng(seed),
                knowledge(OPP_DECK)
            );
            const hand = out.players[1].hand;
            expect(hand).toHaveLength(2);
            // The REAL instance survives — same id, so a move naming it still
            // round-trips to the server.
            expect(hand.map((c) => c.id)).toContain("p2-revealed");
            // …and it was struck from the pool, so the deck's single Hill
            // Giant is not dealt a second time somewhere the observer cannot
            // see.
            const hidden = cardIds([...hand, ...out.players[1].library]);
            expect(hidden.filter((id) => id === GIANT)).toHaveLength(1);
        }
    });

    it("still samples a hidden card the observer has NOT been shown", () => {
        // The mirror: `knownTo` naming only its owner must not pin anything,
        // or the informed path would leak the opponent's real hand.
        const state = wireShapedState(1, 4);
        const secret = makeInstance(GIANT, {
            controllerId: "p2",
            ownerId: "p2",
            id: "p2-secret",
            zone: "hand",
        });
        secret.knownTo = ["p2"];
        state.players[1].hand = [secret];

        const out = determinize(state, "p1", makeRng(9), knowledge(OPP_DECK));
        expect(out.players[1].hand.map((c) => c.id)).not.toContain("p2-secret");
    });

    it("is reproducible: same seed and knowledge → identical world", () => {
        const state = wireShapedState(2, 4);
        const a = determinize(state, "p1", makeRng(77), knowledge(OPP_DECK));
        const b = determinize(state, "p1", makeRng(77), knowledge(OPP_DECK));
        expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    });

    it("samples a DIFFERENT hand across seeds", () => {
        const state = wireShapedState(2, 4);
        const hands = [1, 2, 3, 4, 5, 6, 7, 8].map((s) =>
            cardIds(
                determinize(state, "p1", makeRng(s), knowledge(OPP_DECK))
                    .players[1].hand
            )
                .sort()
                .join(",")
        );
        expect(new Set(hands).size).toBeGreaterThan(1);
    });

    it("does not mutate the input state", () => {
        const state = wireShapedState(2, 4);
        const snapshot = JSON.stringify(state);
        determinize(state, "p1", makeRng(42), knowledge(OPP_DECK));
        expect(JSON.stringify(state)).toBe(snapshot);
    });
});

describe("unseenRemainder — what the decklist still admits (issue #2789)", () => {
    const DECK = [BEARS, BEARS, GIANT, BOLT];

    it("subtracts public zones but never the hidden zones themselves", () => {
        const state = makeState({
            players: [
                makePlayer("p1", {}),
                makePlayer("p2", {
                    // Hidden zones hold a Bolt; subtracting them would be
                    // circular — these are the zones being sampled.
                    hand: [
                        makeInstance(BOLT, {
                            controllerId: "p2",
                            ownerId: "p2",
                            id: "h",
                            zone: "hand",
                        }),
                    ],
                    battlefield: [
                        makeInstance(BEARS, { controllerId: "p2", id: "bf" }),
                    ],
                    graveyard: [
                        makeInstance(GIANT, {
                            controllerId: "p2",
                            ownerId: "p2",
                            id: "gy",
                            zone: "graveyard",
                        }),
                    ],
                }),
            ],
        });
        const out = unseenRemainder(state, state.players[1], DECK, "p1");
        expect(out.sort()).toEqual([BEARS, BOLT].sort());
    });

    it("does not subtract a card in exile the observer has not been shown", () => {
        // Face-down EXILE (impulse draw, foretell) keeps the card's real id and
        // is gated by `knownTo` alone — a `faceDown` check does not see it, so
        // this is the shape that actually leaks (review finding on PR #2874).
        const hidden = makeInstance(BOLT, {
            controllerId: "p2",
            ownerId: "p2",
            id: "exiled",
            zone: "exile",
        });
        hidden.knownTo = ["p2"];
        const state = makeState({
            players: [
                makePlayer("p1", {}),
                makePlayer("p2", { exile: [hidden] }),
            ],
        });
        // p1 cannot read it — the Bolt stays admitted.
        expect(unseenRemainder(state, state.players[1], DECK, "p1")).toContain(
            BOLT
        );
        // p2 can, so from THEIR viewpoint it is accounted for.
        expect(
            unseenRemainder(state, state.players[1], DECK, "p2")
        ).not.toContain(BOLT);
    });

    it("does not subtract a face-down exile NO player may look at, for either observer (CR 406.3, issue #3812)", () => {
        // Suppress / Memory Jar: face down with no knower — no `knownTo` at
        // all, marked by its producer alone. Read as "absent knownTo = public"
        // it would be accounted for and leak its identity to the search.
        const hidden = makeInstance(BOLT, {
            controllerId: "p2",
            ownerId: "p2",
            id: "exiled",
            zone: "exile",
        });
        hidden.faceDownBy = "face-down-exile";
        const state = makeState({
            players: [
                makePlayer("p1", {}),
                makePlayer("p2", { exile: [hidden] }),
            ],
        });
        for (const observer of ["p1", "p2"]) {
            expect(
                unseenRemainder(state, state.players[1], DECK, observer)
            ).toContain(BOLT);
        }
    });

    it("subtracts a permanent whose CONTROL changed — it is still this seat's copy", () => {
        // `applyControlChange` splices the instance onto the new controller's
        // battlefield and leaves `ownerId` alone. Scanning only the seat's own
        // battlefield misses it, and the bot imagines a second copy of a card
        // it is looking at on its OWN board.
        const stolen = makeInstance(GIANT, {
            controllerId: "p1",
            ownerId: "p2",
            id: "stolen",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [stolen] }),
                makePlayer("p2", {}),
            ],
        });
        const out = unseenRemainder(state, state.players[1], DECK, "p1");
        expect(out).not.toContain(GIANT);
    });

    it("subtracts a phased-out permanent — off the battlefield but still public", () => {
        const state = makeState({
            players: [makePlayer("p1", {}), makePlayer("p2", {})],
        });
        state.phasedOut = [
            {
                id: "bundle",
                cards: [
                    makeInstance(GIANT, {
                        controllerId: "p2",
                        ownerId: "p2",
                        id: "phased",
                    }),
                ],
                returnOn: "untap-cycle",
            },
        ] as unknown as GameState["phasedOut"];
        const out = unseenRemainder(state, state.players[1], DECK, "p1");
        expect(out).not.toContain(GIANT);
    });

    it("does not subtract a spell COPY on the stack — a copy is not a card", () => {
        const real = makeInstance(BOLT, {
            controllerId: "p2",
            ownerId: "p2",
            id: "real-bolt",
            zone: "stack",
        });
        const copy = makeInstance(BOLT, {
            controllerId: "p2",
            ownerId: "p2",
            id: "copy-bolt",
            zone: "stack",
        });
        const state = makeState({
            players: [makePlayer("p1", {}), makePlayer("p2", {})],
        });
        state.stack = [
            { ...real, castById: "p2" },
            { ...copy, castById: "p2", isCopy: true },
        ] as GameState["stack"];
        // DECK holds one Bolt; the real spell accounts for it, the copy must
        // not account for a second one that was never in the deck.
        const out = unseenRemainder(state, state.players[1], DECK, "p1");
        expect(out.filter((id) => id === BOLT)).toHaveLength(0);
        // …and with only the COPY on the stack, the Bolt is still admitted.
        state.stack = [
            { ...copy, castById: "p2", isCopy: true },
        ] as GameState["stack"];
        expect(unseenRemainder(state, state.players[1], DECK, "p1")).toContain(
            BOLT
        );
    });

    it("is deterministic in ORDER — the decklist's, not a Map's insertion order", () => {
        const state = makeState({
            players: [makePlayer("p1", {}), makePlayer("p2", {})],
        });
        const a = unseenRemainder(state, state.players[1], DECK, "p1");
        const b = unseenRemainder(state, state.players[1], DECK, "p1");
        expect(a).toEqual(DECK);
        expect(a).toEqual(b);
    });
});

// ── Partial library-order knowledge (issue #1524) ────────────────────────────
//
// A scry keep, a Brainstorm put-back and an Impulse/Stock Up bottoming all
// leave the observer knowing a card AND its position (ADR 0026, `knownTo`).
// Before #1524 `determinize` reshuffled the observer's WHOLE library on every
// ISMCTS iteration, so the bot forgot a card it had scryed to the top one
// action ago. The known runs must now survive at their exact indices while the
// unknown middle is still re-dealt.

/** A longer library so "the unknown middle is still shuffled" is a claim with
 *  room to be false. Ten distinct positions, ids `p{n}-lib-{i}`. */
function knowledgeState(): GameState {
    const ids = [
        BOLT,
        BEARS,
        GIANT,
        MOUNTAIN,
        BEARS,
        GIANT,
        MOUNTAIN,
        BOLT,
        BEARS,
        GIANT,
    ];
    const lib = (owner: string) =>
        ids.map((cardId, i) =>
            makeInstance(cardId, {
                controllerId: owner,
                ownerId: owner,
                id: `${owner}-lib-${i}`,
                zone: "library",
            })
        );
    return makeState({
        players: [
            makePlayer("p1", { library: lib("p1") }),
            makePlayer("p2", {
                library: lib("p2"),
                hand: [BEARS, GIANT, MOUNTAIN].map((cardId, i) =>
                    makeInstance(cardId, {
                        controllerId: "p2",
                        ownerId: "p2",
                        id: `p2-hand-${i}`,
                        zone: "hand",
                    })
                ),
            }),
        ],
    });
}

/** Stamp ADR 0026 knowledge onto library positions, exactly as `grantKnowledge`
 *  does when a scry/surveil/Brainstorm submit path resolves. */
function know(
    state: GameState,
    playerId: string,
    indices: number[],
    knowerId: string
): void {
    const player = state.players.find((p) => p.id === playerId)!;
    for (const i of indices) {
        const card = player.library[i];
        card.knownTo = [...(card.knownTo ?? []), knowerId];
    }
}

const SEEDS = [1, 2, 3, 7, 11, 42, 1337];

describe("determinize — known library runs are pinned (issue #1524)", () => {
    it("keeps the observer's known TOP run at its exact indices, every seed", () => {
        const state = knowledgeState();
        know(state, "p1", [0, 1, 2], "p1");
        const expected = state.players[0].library.slice(0, 3).map((c) => c.id);

        for (const seed of SEEDS) {
            const out = determinize(state, "p1", makeRng(seed));
            expect(out.players[0].library.slice(0, 3).map((c) => c.id)).toEqual(
                expected
            );
            expect(out.players[0].library).toHaveLength(10);
        }
    });

    it("keeps the observer's known BOTTOM run at its exact indices, every seed", () => {
        const state = knowledgeState();
        know(state, "p1", [8, 9], "p1");
        const expected = state.players[0].library.slice(8).map((c) => c.id);

        for (const seed of SEEDS) {
            const out = determinize(state, "p1", makeRng(seed));
            expect(out.players[0].library.slice(8).map((c) => c.id)).toEqual(
                expected
            );
            expect(out.players[0].library).toHaveLength(10);
        }
    });

    it("re-deals every position OUTSIDE the known runs — no leak of unknown order", () => {
        const state = knowledgeState();
        know(state, "p1", [0, 9], "p1");
        // Each unknown slot must be seen holding at least two different cards
        // across the seed sweep, or the shuffle is not reaching it.
        const seen = new Map<number, Set<string>>();
        for (const seed of SEEDS) {
            const out = determinize(state, "p1", makeRng(seed));
            out.players[0].library.forEach((c, i) => {
                if (!seen.has(i)) seen.set(i, new Set());
                seen.get(i)!.add(c.id);
            });
        }
        for (let i = 1; i <= 8; i++) {
            expect(seen.get(i)!.size).toBeGreaterThan(1);
        }
        // …and the pinned ends never moved.
        expect(seen.get(0)!.size).toBe(1);
        expect(seen.get(9)!.size).toBe(1);
    });

    it("does NOT pin a known card the projection would not grant — one buried between unknowns", () => {
        // ADR 0026: position certainty is lost the moment an unknown card
        // straddles a known one, so index 5 is contiguous with neither end and
        // the wire never emits it. Pinning it would hand the search a position
        // the viewer was never shown.
        const state = knowledgeState();
        know(state, "p1", [5], "p1");
        const buried = state.players[0].library[5].id;
        const seen = new Set<string>();
        for (const seed of SEEDS) {
            seen.add(
                determinize(state, "p1", makeRng(seed)).players[0].library[5].id
            );
        }
        expect(seen.size).toBeGreaterThan(1);
        expect(seen).toContain(buried);
    });

    describe("agrees with the projection on witnessed placements (ADR 0026)", () => {
        /** p1's library with a public insert at index 1 and, at index 3, a card
         *  revealed to both players earlier and then put back privately: its
         *  identity is known to both, its position to p1 alone. */
        function placedState(): GameState {
            const state = knowledgeState();
            const library = state.players[0].library;
            const bear = makeInstance(BEARS, {
                controllerId: "p1",
                ownerId: "p1",
                id: "inserted",
            });
            state.players[0].battlefield.push(bear);
            const item = {
                ...makeInstance(BEARS, { controllerId: "p1", ownerId: "p1" }),
                id: "s1",
                castById: "p1",
                targets: [],
                resolutionStep: 0,
            };
            state.stack.push(item);
            buildSpellContext(state, item).putIntoLibraryFromBattlefield(
                { type: "permanent", id: "inserted" },
                2
            );
            state.stack.pop();
            library[3].knownTo = ["p1", "p2"];
            library[3].libraryPositionKnownTo = ["p1"];
            return state;
        }

        it.each([
            ["p1", [1, 3]],
            ["p2", [1]],
        ])(
            "%s: pins exactly the indices the wire grants",
            (observer, expected) => {
                const state = placedState();
                const granted = projectPublicState(state, 1, observer)
                    .players[0].library.known.map((k) => k.index)
                    .sort((a, b) => a - b);
                expect(granted).toEqual(expected);

                const real = state.players[0].library.map((c) => c.id);
                const stable = (index: number) =>
                    SEEDS.every(
                        (seed) =>
                            determinize(state, observer, makeRng(seed))
                                .players[0].library[index].id === real[index]
                    );
                const pinned = real.flatMap((_, i) => (stable(i) ? [i] : []));
                expect(pinned).toEqual(granted);
            }
        );
    });

    it("ignores knowledge held by the OTHER player — the observer's own gate", () => {
        const state = knowledgeState();
        know(state, "p1", [0, 1], "p2");
        const seen = new Set<string>();
        for (const seed of SEEDS) {
            seen.add(
                determinize(state, "p1", makeRng(seed)).players[0].library[0].id
            );
        }
        expect(seen.size).toBeGreaterThan(1);
    });

    it("pins an OPPONENT library card the observer knows, and withholds it from the hand", () => {
        // A fateseal / an opponent-aimed surveil: the observer was shown the
        // top of p2's library. It stays where it is, and — as with a CR 401.5
        // revealed top — it can never turn up in p2's hand.
        const state = knowledgeState();
        know(state, "p2", [0], "p1");
        const known = state.players[1].library[0].id;

        for (const seed of SEEDS) {
            const out = determinize(state, "p1", makeRng(seed));
            const p2 = out.players[1];
            expect(p2.library[0].id).toBe(known);
            expect(p2.hand.map((c) => c.id)).not.toContain(known);
            expect(p2.hand).toHaveLength(3);
            expect(p2.library).toHaveLength(10);
            // Every other position is still pooled with the hand and re-dealt.
            expect(p2.library.slice(1)).toHaveLength(9);
        }
    });

    it("pins an INFORMED opponent's known library card at its own index, not at the front", () => {
        // The #2789 path kept a `knownTo` library card but collapsed every one
        // of them to the front of the sampled library — a position the observer
        // was never shown. It now stays exactly where the projection says.
        const state = knowledgeState();
        know(state, "p2", [9], "p1");
        const known = state.players[1].library[9].id;
        const deck: string[] = Array.from({ length: 13 }, () => MOUNTAIN);

        for (const seed of SEEDS) {
            const out = determinize(state, "p1", makeRng(seed), [
                { playerId: "p2", cardIds: deck },
            ]);
            const p2 = out.players[1];
            expect(p2.library[9].id).toBe(known);
            expect(p2.hand.map((c) => c.id)).not.toContain(known);
            expect(p2.library).toHaveLength(10);
            expect(p2.hand).toHaveLength(3);
        }
    });

    it("stays pure and seed-reproducible with runs pinned", () => {
        const state = knowledgeState();
        know(state, "p1", [0, 1], "p1");
        know(state, "p2", [0], "p1");
        const before = JSON.stringify(state);

        const a = determinize(state, "p1", makeRng(5));
        const b = determinize(state, "p1", makeRng(5));
        expect(JSON.stringify(a)).toEqual(JSON.stringify(b));
        expect(JSON.stringify(state)).toEqual(before);
    });
});

describe("determinize — an explored card kept on top is pinned for the opponent (CR 701.44a)", () => {
    // The reveal is public and the keep-or-graveyard outcome is observable, so
    // p1 knows p2's top card exactly as the wire shows it; the search must not
    // re-deal it (ADR 0026: one derivation, `knownLibraryIndices`).
    it("pins the kept card at the explorer's top, agreeing with the projection", () => {
        const IMPULSE = getDefinition("9d710a97-062f-4773-b6c6-8aeddeb3b6e8");
        withTemporaryDefinition(
            { ...IMPULSE, effects: [{ op: "explore", target: { target: 0 } }] },
            () => {
                const state = knowledgeState();
                state.players[1].battlefield.push(
                    makeInstance(BEARS, {
                        id: "scout",
                        controllerId: "p2",
                        ownerId: "p2",
                    })
                );
                pushSpell(state, IMPULSE.id, "p2", [
                    { type: "permanent", id: "scout" },
                ]);
                resolveTopOfStack(state);
                const head = state.pendingChoices![0];
                expect(head.kind).toBe("order-top");
                applyPendingChoiceSubmit(state, {
                    playerId: head.playerId,
                    stackItemId: head.stackItemId,
                    step: head.step,
                    choiceId: head.choiceId,
                    cardInstanceIds: ["p2-lib-0"],
                    secondZoneIds: [],
                });
                const granted = projectPublicState(
                    state,
                    1,
                    "p1"
                ).players[1].library.known.map((k) => k.index);
                expect(granted).toEqual([0]);
                for (const seed of SEEDS) {
                    const out = determinize(state, "p1", makeRng(seed));
                    expect(out.players[1].library[0].id).toBe("p2-lib-0");
                    expect(out.players[1].hand.map((c) => c.id)).not.toContain(
                        "p2-lib-0"
                    );
                }
            }
        );
    });
});

// ---------------------------------------------------------------------------
// Blinded seats — the ladder's information-REMOVAL knob (issue #2791,
// PRD #2787). `opponentModel: "blind"` is what manufactures the blind arm of
// the informed-vs-blind ceiling experiment: headless self-play searches the
// FULL-INFORMATION state, where the ordinary `determinizeOpponent` pools the
// opponent's real hand with its real library and re-deals — already the deck's
// unseen remainder — so without this knob both arms of that experiment are
// informed and the run measures nothing.
// ---------------------------------------------------------------------------

const hiddenIds = (state: GameState) =>
    [...state.players[1].hand, ...state.players[1].library].map((c) =>
        String(c.card.id)
    );

describe("determinize — blinded opponent (issue #2791)", () => {
    it("replaces every unseen opponent card with an opaque placeholder, where the same seed left real cards", () => {
        const state = fullInfoState();

        const blind = determinize(state, "p1", makeRng(7), undefined, "blind");
        const seeing = determinize(state, "p1", makeRng(7));

        // Zone counts are public facts and survive either way (CR 704.5b reads
        // the library size, so a short pile would deck the opponent out early).
        expect(blind.players[1].hand).toHaveLength(3);
        expect(blind.players[1].library).toHaveLength(4);

        // Blinded: nothing the observer was not shown has an identity, so the
        // simulated opponent can never cast anything again.
        expect(hiddenIds(blind)).toEqual(Array(7).fill(PLACEHOLDER_CARD_ID));
        // Same seed, knob off: the pooled re-deal hands back REAL cards — the
        // opponent's own remaining multiset. That is the contrast the ladder
        // experiment needs and could not otherwise get.
        expect(hiddenIds(seeing)).not.toContain(PLACEHOLDER_CARD_ID);
    });

    it("leaves the observer's own seat alone", () => {
        const state = fullInfoState();
        const blind = determinize(state, "p1", makeRng(7), undefined, "blind");

        // Own hand kept exactly; own library keeps its real content (only the
        // ORDER is hidden from its owner).
        expect(sortedIds(blind.players[0].hand)).toEqual([
            "p1-hand-0",
            "p1-hand-1",
        ]);
        expect(
            blind.players[0].library.map((c) => String(c.card.id))
        ).not.toContain(PLACEHOLDER_CARD_ID);
    });

    it("keeps a hand card the observer has been SHOWN", () => {
        const state = fullInfoState();
        // A face-up-revealed hand card: `knownTo` is the engine's record that
        // the observer may act on this identity. Blinding is about what it was
        // never shown, so this one is a fact to keep, not a guess to erase.
        state.players[1].hand[0].knownTo = ["p1"];
        const shownId = String(state.players[1].hand[0].card.id);

        const blind = determinize(state, "p1", makeRng(7), undefined, "blind");

        expect(blind.players[1].hand[0].card.id).toBe(shownId);
        expect(blind.players[1].hand[0].knownTo).toEqual(["p1"]);
        // Every other hidden slot is still opaque.
        expect(hiddenIds(blind).slice(1)).toEqual(
            Array(6).fill(PLACEHOLDER_CARD_ID)
        );
    });

    it("is the VARIANT that asks for it — no other registry entry does", () => {
        expect(resolveOpponentModel(LADDER_VARIANTS["opponent-blind"])).toBe(
            "blind"
        );
        expect(resolveOpponentModel(LADDER_VARIANTS.placebo)).toBeNull();
        // Live play and every test that installs no variant.
        expect(resolveOpponentModel(null)).toBeNull();
    });
});

/** The board the informed-opponent blade pair uses (issue #2789), with the
 *  opponent's hidden pool CONCENTRATED: three tricks in hand against a
 *  three-card library, so a pooled re-deal of the real cards puts a trick in
 *  the imagined hand essentially every iteration. Hill Giant attacking into an
 *  untapped Grizzly Bears behind one Forest is a 3-damage gift when the trick
 *  exists and a free hit when it does not.
 *
 *  `libraryCount` seeds basics matched to the colours PRESENT
 *  (`scenarioBuilder.ts`), so with {R, G} on the board each library is
 *  [Mountain, Forest, Mountain] — not inert filler. Two consequences worth
 *  stating rather than glossing: the Forest is a live second land, so blinding
 *  removes the opponent's imagined MANA DEVELOPMENT as well as the trick; and
 *  the count applies to BOTH seats, so the bot is three cards from decking too.
 *  Both are symmetric across the two arms, so neither is what separates them,
 *  and blinding preserves the library COUNT (CR 704.5b) so deck-out lands
 *  identically either way. */
const CONCENTRATED_TRICK: BladeScenario = {
    label: "issue #2791 wiring: opponent-blind reaches determinize",
    spec: {
        cards: [
            {
                name: "Hill Giant",
                owner: "me",
                zone: "battlefield",
                summoningSick: false,
            },
            {
                name: "Grizzly Bears",
                owner: "opp",
                zone: "battlefield",
                summoningSick: false,
            },
            { name: "Forest", owner: "opp", zone: "battlefield" },
            { name: "Giant Growth", owner: "opp", zone: "hand" },
            { name: "Giant Growth", owner: "opp", zone: "hand" },
            { name: "Giant Growth", owner: "opp", zone: "hand" },
        ],
        phase: "DECLARE_ATTACKERS",
        turn: 3,
        landCount: 0,
        libraryCount: 3,
    },
    bot: "me",
    // 800, not 400: at 400 the control arm held on ~11 seeds in 12, so a
    // refit moving unrelated weights by under 1% flipped seed 2 into the
    // attack (the RED reverted out of issue #8027). At 800 it holds 12/12.
    budget: { iterations: 800 },
    seeds: [0xb1ade, 1, 2],
    // Report-only: this entry lives in a test file, is never enumerated by the
    // blade suite (`registry.ts` is its only source), and one of the two arms
    // below is asserted to FAIL it. `must` would read as a registry claim it
    // is not making.
    tier: "stretch",
    expect: { forbidden: [{ kind: "declare-attackers", card: "Hill Giant" }] },
};

describe("opponent-blind variant — end to end through search (issue #2791)", () => {
    it("changes the DECISION: seeing the real hand holds back, blinded walks in", () => {
        // Control: the ladder's default arm. The hidden pool is the opponent's
        // real cards, so the search imagines the trick and declines the attack.
        const seeing = runBladeScenario(CONCENTRATED_TRICK, null);
        expect(seeing.ok, seeing.failureMessage).toBe(true);

        // Candidate: the same position, the same seeds, the same budget — the
        // variant is the only input that differs. Placeholders resolve to no
        // `CardDefinition`, so the simulated opponent never casts the trick and
        // the attack looks free. This is the wiring proof that the knob reaches
        // `determinize` through `search`.
        //
        // It is not a CONTROLLED world-by-world comparison and does not claim
        // to be: an empty pool draws no rng, so blinding also shifts the whole
        // iteration's stream (rollouts, tie-breaks). On the ladder that is what
        // the `placebo` band exists to bound; here it is why the assertion is
        // every-seed rather than one.
        const blinded = runBladeScenario(
            CONCENTRATED_TRICK,
            LADDER_VARIANTS["opponent-blind"]
        );
        expect(blinded.ok).toBe(false);
        // EVERY seed walks in — the per-seed claim. `ok === false` alone would
        // be satisfied by one seed of three, and matching `move.kind` would
        // assert nothing at all: at a DECLARE_ATTACKERS window every move has
        // kind `declare-attackers`, the zero-attacker "don't attack" the
        // control arm returns included.
        expect(blinded.seeds.every((s) => !s.ok)).toBe(true);
    });
});

/** A WIRE-viewpoint position (what the production client searches): the
 *  opponent's hand and library are opaque placeholders, and the seat's
 *  decklist arrives as Deck Knowledge. p2 holds two hidden cards and a
 *  five-card library out of a seven-card list. */
function wireViewState(): GameState {
    const opaque = (owner: string, zone: "hand" | "library", n: number) =>
        Array.from({ length: n }, (_, i) => ({
            id: `placeholder:${zone}:${owner}:${i}`,
            card: { id: PLACEHOLDER_CARD_ID },
            controllerId: owner,
            ownerId: owner,
            zone,
            types: [],
            subtypes: [],
            staticAbilities: [],
            isTapped: false,
        }));
    return makeState({
        players: [
            makePlayer("p1", {
                hand: [makeInstance(BOLT, { id: "p1-h0", zone: "hand" })],
                library: [MOUNTAIN, GIANT, BEARS].map((cardId, i) =>
                    makeInstance(cardId, { id: `p1-lib-${i}`, zone: "library" })
                ),
            }),
            makePlayer("p2", {
                hand: opaque("p2", "hand", 2),
                library: opaque("p2", "library", 5),
            }),
        ],
    });
}
const WIRE_OPP_DECK = [BEARS, BEARS, BEARS, BEARS, GIANT, BOLT, MOUNTAIN];
const WIRE_KNOWLEDGE = [{ playerId: "p2", cardIds: WIRE_OPP_DECK }];
const cardIdsOf = (cards: { card: { id?: unknown } }[]) =>
    cards.map((c) => String(c.card.id)).sort();
const trueHand = (
    share: number,
    cardIds: string[],
    playerId = "p2"
): TrueHandModel => ({
    kind: "true-hand",
    share,
    hands: [{ playerId, cardIds }],
});

describe("true-hand opponent model — the Arm Census's Clairvoyant and Dose arms", () => {
    it("Clairvoyant on a wire viewpoint: the true Hand, the Library from the rest", () => {
        const state = wireViewState();
        const model = trueHand(1, [GIANT, BOLT]);
        const orders = new Set<string>();
        for (let seed = 1; seed <= 20; seed++) {
            const world = determinize(
                state,
                "p1",
                makeRng(seed),
                WIRE_KNOWLEDGE,
                worldOpponentModel(model, seed)
            );
            const opp = world.players[1];
            expect(cardIdsOf(opp.hand)).toEqual([GIANT, BOLT].sort());
            // The Unseen Remainder with the Hand struck: four Bears, a Mountain.
            expect(cardIdsOf(opp.library)).toEqual(
                [BEARS, BEARS, BEARS, BEARS, MOUNTAIN].sort()
            );
            expect(opp.hand).toHaveLength(2);
            expect(opp.library).toHaveLength(5);
            orders.add(opp.library.map((c) => String(c.card.id)).join(","));
            // The observer's own seat: same hand, same library contents.
            expect(world.players[0].hand.map((c) => c.id)).toEqual(["p1-h0"]);
            expect(sortedIds(world.players[0].library)).toEqual([
                "p1-lib-0",
                "p1-lib-1",
                "p1-lib-2",
            ]);
        }
        // The Library ORDER is still re-sampled world by world.
        expect(orders.size).toBeGreaterThan(1);
    });

    it("Clairvoyant on a full-information state: the true Hand, the seat's own rest", () => {
        // p2's real hand is Giant, Bolt, Mountain; the census supplies it.
        const state = fullInfoState();
        const model = trueHand(1, [GIANT, BOLT, MOUNTAIN]);
        const orders = new Set<string>();
        for (let seed = 1; seed <= 20; seed++) {
            const world = determinize(
                state,
                "p1",
                makeRng(seed),
                undefined,
                model
            );
            const opp = world.players[1];
            expect(cardIdsOf(opp.hand)).toEqual([GIANT, BOLT, MOUNTAIN].sort());
            expect(cardIdsOf(opp.library)).toEqual(
                [BEARS, BEARS, GIANT, MOUNTAIN].sort()
            );
            orders.add(opp.library.map((c) => String(c.card.id)).join(","));
            expect(sortedIds(world.players[0].hand)).toEqual([
                "p1-hand-0",
                "p1-hand-1",
            ]);
            expect(world.players[0].library).toHaveLength(5);
        }
        expect(orders.size).toBeGreaterThan(1);
    });

    it("Dose: the true Hand in exactly the stated share of worlds, and in no other", () => {
        // A Hand the ordinary draw can never deal (the list holds ONE Giant),
        // so a world showing two Giants can only be a true-hand world.
        const state = wireViewState();
        for (const share of [0.25, 0.5]) {
            const model = trueHand(share, [GIANT, GIANT]);
            const held = (seed: number) => {
                const rng = makeRng(seed);
                const at: number[] = [];
                for (let k = 0; k < 400; k++) {
                    const world = determinize(
                        state,
                        "p1",
                        rng,
                        WIRE_KNOWLEDGE,
                        worldOpponentModel(model, k)
                    );
                    const ids = cardIdsOf(world.players[1].hand).join(",");
                    if (ids === `${GIANT},${GIANT}`) at.push(k);
                }
                return at;
            };
            const first = held(5);
            expect(first).toHaveLength(400 * share);
            // Deterministic: the same worlds, whatever the seed.
            expect(held(99)).toEqual(first);
        }
    });

    it("an ordinary Dose world is the informed draw, call for call", () => {
        const state = wireViewState();
        const model = trueHand(0.25, [GIANT, BOLT]);
        // World 0 of a 25% dose is an ordinary world.
        expect(worldOpponentModel(model, 0)).toBeNull();
        const dosed = determinize(
            state,
            "p1",
            makeRng(3),
            WIRE_KNOWLEDGE,
            worldOpponentModel(model, 0)
        );
        const plain = determinize(state, "p1", makeRng(3), WIRE_KNOWLEDGE);
        expect(dosed).toEqual(plain);
    });

    it("refuses without a supplied Hand, naming the missing input", () => {
        const state = wireViewState();
        const noHands: TrueHandModel = { kind: "true-hand", share: 1 };
        expect(() =>
            determinize(state, "p1", makeRng(1), WIRE_KNOWLEDGE, noHands)
        ).toThrow(/true Hand.*hands/);
        expect(() =>
            resolveOpponentModel({ name: "x", opponentModel: noHands })
        ).toThrow(/true Hand.*hands/);
        // A Hand for another seat is no Hand for this one.
        expect(() =>
            determinize(
                state,
                "p1",
                makeRng(1),
                WIRE_KNOWLEDGE,
                trueHand(1, [GIANT, BOLT], "p3")
            )
        ).toThrow(/p2/);
        // The named arms carry no Hand: selected as they are, they refuse.
        for (const name of ["clairvoyant", "dose-25", "dose-50"]) {
            expect(() => resolveOpponentModel(LADDER_VARIANTS[name])).toThrow(
                /true Hand/
            );
        }
    });

    it("refuses a Hand that is not the seat's hand", () => {
        const state = wireViewState();
        // Three cards for a two-card hand.
        expect(() =>
            determinize(
                state,
                "p1",
                makeRng(1),
                WIRE_KNOWLEDGE,
                trueHand(1, [GIANT, BOLT, BEARS])
            )
        ).toThrow(/3 card\(s\).*2/);
        // A hand card the observer was SHOWN must be in the supplied Hand.
        const shown = fullInfoState();
        shown.players[1].hand[0].knownTo = ["p1"]; // a Hill Giant
        expect(() =>
            determinize(
                shown,
                "p1",
                makeRng(1),
                undefined,
                trueHand(1, [BOLT, MOUNTAIN, BEARS])
            )
        ).toThrow(/shown/);
    });

    it("rejects a share outside (0, 1]", () => {
        for (const share of [0, -0.5, 1.5, Number.NaN]) {
            expect(() =>
                resolveOpponentModel({
                    name: "x",
                    opponentModel: trueHand(share, [GIANT, BOLT]),
                })
            ).toThrow(/share/);
        }
    });

    it("reaches determinize through the search, world by world", () => {
        // A Hand of the wrong size makes every true-hand world throw, so the
        // iteration that first throws names the world the search dosed.
        const state = fullInfoState();
        const attempt = (share: number, iterations: number) => {
            setSearchVariant({
                name: "dose-probe",
                opponentModel: trueHand(share, [GIANT]),
            });
            try {
                searchWithTrace(state, "p1", { iterations }, 7);
                return "ran";
            } catch (e) {
                return String((e as Error).message);
            } finally {
                setSearchVariant(null);
            }
        };
        // Clairvoyant: the very first world holds the Hand.
        expect(attempt(1, 1)).toMatch(/1 card\(s\).*3/);
        // A 50% dose: world 0 is ordinary, world 1 holds the Hand.
        expect(attempt(0.5, 1)).toBe("ran");
        expect(attempt(0.5, 2)).toMatch(/1 card\(s\).*3/);
        // The block tie-break's lens samples its worlds under the same rule:
        // of two lens worlds under a 50% dose, the second holds the Hand.
        const lens = (samples: number) => () =>
            makeBlockDeltaLens(
                state,
                "p1",
                7,
                { ...DEFAULT_EVAL_WEIGHTS, blockWorldSamples: samples },
                undefined,
                trueHand(0.5, [GIANT])
            )({ kind: "pass" });
        expect(lens(1)).not.toThrow();
        expect(lens(2)).toThrow(/1 card\(s\).*3/);
        // An arm selected without a Hand refuses before searching anything.
        setSearchVariant(LADDER_VARIANTS.clairvoyant);
        try {
            expect(() =>
                searchWithTrace(state, "p1", { iterations: 1 }, 7)
            ).toThrow(/true Hand/);
        } finally {
            setSearchVariant(null);
        }
    });
});
