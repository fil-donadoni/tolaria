// Grounding-floor parity tests (issue #1520). `contextAwareGrounding` is
// meant to REFINE `contextFreeGrounding`'s representative-magnitude floor
// against real board state — never regress below it. For a genuinely
// unmodeled dynamic amount (`counters`, `kickerCount`, `escaped`) the
// context-aware resolver used to fall back to a bare 0, strictly LESS
// informed than the context-free floor it's supposed to sharpen (a "damage
// equal to charge counters" card priced at zero in a tutor prior).

import { describe, it, expect } from "vitest";
import { contextFreeGrounding } from "../grounding";
import { contextAwareGroundingForChoice } from "../candidateValue";
import {
    makeState,
    makePlayer,
    makeInstance,
} from "../../../cards/__tests__/setup.helper";
import { getCardByName } from "../../../cards";
import type { EffectValue } from "../../../cards/types";

const BEAR_ID = getCardByName("Grizzly Bears").id;

const cf = contextFreeGrounding();

describe("context-aware grounding never regresses below the context-free floor (issue #1520)", () => {
    function stateFor() {
        return makeState({
            players: [makePlayer("p1"), makePlayer("p2")],
            priorityPlayerId: "p1",
            activePlayerId: "p1",
        });
    }

    it("counters: context-aware matches the context-free floor for an unmodeled object", () => {
        const v: EffectValue = {
            counters: { of: { ref: "$source" }, type: "charge" },
        };
        const cfFloor = cf.value(v).amount;
        const state = stateFor();
        const aware = contextAwareGroundingForChoice(state, "p1").value(v);
        expect(aware.amount).toBeGreaterThanOrEqual(cfFloor);
        expect(aware.amount).toBe(cfFloor);
    });

    it("kickerCount: context-aware matches the context-free floor when unresolvable pre-cast", () => {
        const v: EffectValue = { kickerCount: true };
        const cfFloor = cf.value(v).amount;
        const state = stateFor();
        const aware = contextAwareGroundingForChoice(state, "p1").value(v);
        expect(aware.amount).toBeGreaterThanOrEqual(cfFloor);
        expect(aware.amount).toBe(cfFloor);
    });

    it("escaped: context-aware matches the context-free floor for an unmodeled object", () => {
        const v: EffectValue = { escaped: { of: { ref: "$source" } } };
        const cfFloor = cf.value(v).amount;
        const state = stateFor();
        const aware = contextAwareGroundingForChoice(state, "p1").value(v);
        expect(aware.amount).toBeGreaterThanOrEqual(cfFloor);
        expect(aware.amount).toBe(cfFloor);
    });

    it("none of the three unmodeled amounts ground to a bare zero", () => {
        const state = stateFor();
        const grounding = contextAwareGroundingForChoice(state, "p1");
        const values: EffectValue[] = [
            { counters: { of: { ref: "$source" }, type: "charge" } },
            { kickerCount: true },
            { escaped: { of: { ref: "$source" } } },
        ];
        for (const v of values) {
            expect(grounding.value(v).amount).toBeGreaterThan(0);
        }
    });
});

// CR 121.1 (issue #3240) — the per-turn draw tally is a LIVE board fact at a
// pre-cast choice node for the perspective player, exactly like
// `lifeGainedThisTurn`. Grounding it at the generic unknown-ref floor instead
// would price Proft's Eidetic Memory's payoff by a constant no matter how many
// cards the caster has actually drawn — the wrong-magnitude failure mode
// issue #1520 is about, and one no suite reds on its own.
describe("cardsDrawnThisTurn grounds against the live board (CR 121.1, issue #3240)", () => {
    function stateWith(drawn: string[]) {
        return makeState({
            players: [
                makePlayer("p1", { drawnThisTurn: drawn }),
                makePlayer("p2", { drawnThisTurn: ["x"] }),
            ],
            priorityPlayerId: "p1",
            activePlayerId: "p1",
        });
    }

    it("reads the perspective player's actual tally, and TRACKS it", () => {
        const v: EffectValue = { cardsDrawnThisTurn: { of: "controller" } };
        const g = (drawn: string[]) =>
            contextAwareGroundingForChoice(stateWith(drawn), "p1").value(v)
                .amount;
        expect(g([])).toBe(0);
        expect(g(["a", "b", "c"])).toBe(3);
        // Not the context-free constant: the whole point is that this member
        // is resolvable pre-cast.
        expect(g(["a", "b", "c"])).not.toBe(cf.value(v).amount);
    });

    it("a non-controller selector is not announced yet, so it takes the floor", () => {
        const v: EffectValue = { cardsDrawnThisTurn: { of: "opponent" } };
        const aware = contextAwareGroundingForChoice(
            stateWith(["a", "b", "c"]),
            "p1"
        ).value(v);
        expect(aware.amount).toBe(cf.value(v).amount);
    });

    it("inside a `difference`, the tally operand tracks the board too", () => {
        const v: EffectValue = {
            difference: {
                from: { cardsDrawnThisTurn: { of: "controller" } },
                minus: 1,
            },
        };
        const g = (drawn: string[]) =>
            contextAwareGroundingForChoice(stateWith(drawn), "p1").value(v)
                .amount;
        expect(g(["a", "b", "c", "d"])).toBe(3);
        expect(g(["a", "b"])).toBe(1);
    });
});

// Every SCOPE and ZONE member of `EffectCountSpec` must be threaded through the
// context-aware count reader (`resolveCountSpecAgainstBoard`,
// `gre/ai/candidateValue.ts`). Its zone switch used to be a permissive
// `battlefield ? battlefield : graveyard` ternary and its scope switch had no
// `smallestAcrossPlayers` branch, so both new members FAILED OPEN: a library
// count read the GRAVEYARD, and a min-across-players count read the
// perspective player's zone alone. Neither is a crash — just a silently wrong
// bot valuation, which is exactly why it needs a test.
describe("context-aware count grounding threads every EffectCountSpec zone/scope (CR 122 / 401, issue #783)", () => {
    /** p1's library `own` deep, p2's `opp` deep, both graveyards `gy` deep. */
    function stateWith(own: number, opp: number, gy: number) {
        const pile = (
            owner: string,
            zone: "library" | "graveyard",
            n: number
        ) =>
            Array.from({ length: n }, (_, i) =>
                makeInstance(BEAR_ID, {
                    id: `${owner}-${zone}-${i}`,
                    controllerId: owner,
                    ownerId: owner,
                    zone,
                })
            );
        return makeState({
            players: [
                makePlayer("p1", {
                    library: pile("p1", "library", own),
                    graveyard: pile("p1", "graveyard", gy),
                }),
                makePlayer("p2", {
                    library: pile("p2", "library", opp),
                    graveyard: pile("p2", "graveyard", gy),
                }),
            ],
        });
    }

    it('CR 401 — a `zone: "library"` count reads the LIBRARY, not the graveyard', () => {
        // Distinct pile sizes: reading the wrong zone yields a different number.
        const state = stateWith(7, 30, 3);
        const v: EffectValue = {
            count: { zone: "library", controller: "controller" },
        };
        expect(
            contextAwareGroundingForChoice(state, "p1").value(v).amount
        ).toBe(7);
    });

    it("CR 122 — `smallestAcrossPlayers` takes the MIN across players, not the perspective player's own zone", () => {
        // The OPPONENT holds the small library — the shape Shelldock Isle's "if
        // a library has twenty or fewer cards in it" gate turns on.
        const state = stateWith(40, 12, 3);
        const v: EffectValue = {
            count: { zone: "library", smallestAcrossPlayers: true },
        };
        expect(
            contextAwareGroundingForChoice(state, "p1").value(v).amount
        ).toBe(12);
    });

    it("CR 122 — `acrossAllPlayers` still SUMS, and the single-player scope still reads one zone", () => {
        const state = stateWith(40, 12, 3);
        const grounding = contextAwareGroundingForChoice(state, "p1");
        expect(
            grounding.value({
                count: { zone: "library", acrossAllPlayers: true },
            }).amount
        ).toBe(52);
        expect(
            grounding.value({
                count: { zone: "graveyard", controller: "opponent" },
            }).amount
        ).toBe(3);
    });

    // issue #3807 — `picks` narrows a graveyard count to a binding that only
    // exists MID-RESOLUTION. Before the card is cast there is no picked set,
    // and the live graveyard answers a different question: every matching card
    // ALREADY there, none of which was discarded this way. Reading it anyway is
    // the same fail-open the zone/scope members above shipped with — Gerrard's
    // Verdict against a graveyard full of lands would price as a huge life
    // swing that the spell cannot actually produce.
    it("CR 608.2h — a `picks`-narrowed count does NOT read the live graveyard", () => {
        const state = stateWith(40, 12, 3);
        const grounding = contextAwareGroundingForChoice(state, "p1");
        const bare = grounding.value({
            count: { zone: "graveyard", controller: "opponent" },
        }).amount;
        expect(bare).toBe(3);
        const narrowed = grounding.value({
            count: {
                zone: "graveyard",
                controller: "opponent",
                picks: { ref: "$discarded" },
            },
        }).amount;
        expect(narrowed).not.toBe(bare);
        // The representative floor, scaled by the printed literal — never 0,
        // which would price the clause below the context-free floor (#1520).
        expect(narrowed).toBe(1);
        expect(
            grounding.value({
                count: {
                    zone: "graveyard",
                    controller: "opponent",
                    picks: { ref: "$discarded" },
                    times: 3,
                },
            }).amount
        ).toBe(3);
    });

    // issue #2150 — the hand count grew a `filter` (CR 402.3 / 701.20a: the
    // card reveals the hand mid-resolution, so "the number of cards of that
    // color revealed this way" counts a PUBLIC set). Before the card is cast
    // the hand is still hidden, and this reader has no honest answer: its
    // `matchesCountFilter` does not evaluate `color` at all, so a colour
    // filter would fall through and price at the WHOLE HAND SIZE — Darigaaz,
    // the Igniter against a five-card hand reading as five damage for a clause
    // that deals one. Same shape as `picks` above, same fallback.
    it("CR 402.3 — a FILTERED hand count does not read the hidden hand's size", () => {
        const hand = (owner: string, n: number) =>
            Array.from({ length: n }, (_, i) =>
                makeInstance(BEAR_ID, {
                    id: `${owner}-hand-${i}`,
                    controllerId: owner,
                    ownerId: owner,
                    zone: "hand",
                })
            );
        const state = makeState({
            players: [
                makePlayer("p1"),
                makePlayer("p2", { hand: hand("p2", 5) }),
            ],
        });
        const grounding = contextAwareGroundingForChoice(state, "p1");
        // The UNFILTERED read is a cardinality every player may make and is
        // untouched (CR 402.3, issue #2006 — Dark Suspicions).
        expect(
            grounding.value({
                count: { zone: "hand", controller: "opponent" },
            }).amount
        ).toBe(5);
        // The filtered read falls back to the representative magnitude —
        // never the hand size, and never 0 (#1520: a context-aware zero would
        // price the clause below the context-free floor it refines).
        expect(
            grounding.value({
                count: {
                    zone: "hand",
                    controller: "opponent",
                    filter: { color: "B" },
                },
            }).amount
        ).toBe(1);
        // A type filter takes the same exit: the dimension `matchesCountFilter`
        // DOES read would answer from the real hand server-side and from the
        // opaque wire placeholders a client-side Brain holds (ADR 0074).
        expect(
            grounding.value({
                count: {
                    zone: "hand",
                    controller: "opponent",
                    filter: { type: "Creature" },
                },
            }).amount
        ).toBe(1);
        // The printed literal still scales it, as it does for `picks`.
        expect(
            grounding.value({
                count: {
                    zone: "hand",
                    controller: "opponent",
                    filter: { color: "B" },
                    times: 3,
                },
            }).amount
        ).toBe(3);
        // The perspective player's OWN hand is exempt — CR 402.3 lets a
        // player look at their own hand at any time, and the client-side
        // rehydration hands the viewer their real cards, so the read is
        // honest and identical on both sides of the authority boundary. Two
        // of p1's three cards are creatures.
        const ownState = makeState({
            players: [
                makePlayer("p1", { hand: hand("p1", 3) }),
                makePlayer("p2"),
            ],
        });
        expect(
            contextAwareGroundingForChoice(ownState, "p1").value({
                count: {
                    zone: "hand",
                    controller: "controller",
                    filter: { type: "Creature" },
                },
            }).amount
        ).toBe(3);
    });
});

// `scaled` (issue #2366) — a fixed multiplier times a terminal (literal,
// count, or X). The failure mode this guards against (issue #1520's own
// precedent, restated in the `scaled` branches of both grounders): falling
// through to a FIXED representative constant instead of the multiplied
// magnitude, which would price "twice X" or "twice a board count" at the
// SAME number regardless of the multiplier — a wrong-magnitude bug, not a
// merely-imprecise one.
describe("scaled grounds to the multiplied magnitude, not a flat constant (issue #2366)", () => {
    function stateFor() {
        return makeState({
            players: [makePlayer("p1"), makePlayer("p2")],
            priorityPlayerId: "p1",
            activePlayerId: "p1",
        });
    }

    it("context-free: a scaled X grounds to `times` * the assumed-X floor, board-scaling", () => {
        const bareX = cf.value({ X: true });
        const scaledX = cf.value({ scaled: { value: { X: true }, times: 2 } });
        expect(scaledX.amount).toBe(bareX.amount * 2);
        expect(scaledX.scaling).toBe(true);
    });

    it("context-free: a scaled literal grounds to `times` * the literal, non-scaling", () => {
        const scaled = cf.value({ scaled: { value: 3, times: 4 } });
        expect(scaled.amount).toBe(12);
        expect(scaled.scaling).toBe(false);
    });

    it("context-aware: a scaled X grounds to `times` * the assumed-X fallback (no announced cast pre-choice)", () => {
        const state = stateFor();
        const bareX = contextAwareGroundingForChoice(state, "p1").value({
            X: true,
        });
        const scaledX = contextAwareGroundingForChoice(state, "p1").value({
            scaled: { value: { X: true }, times: 3 },
        });
        expect(scaledX.amount).toBe(bareX.amount * 3);
    });

    it("context-aware: a scaled count grounds to `times` * the REAL board count, distinguishing board sizes", () => {
        const bears = (n: number) =>
            Array.from({ length: n }, (_, i) =>
                makeInstance(BEAR_ID, {
                    id: `p1-scaled-bf-${i}`,
                    controllerId: "p1",
                    ownerId: "p1",
                    zone: "battlefield",
                })
            );
        const v: EffectValue = {
            scaled: {
                value: {
                    count: { zone: "battlefield", controller: "controller" },
                },
                times: 2,
            },
        };
        const empty = makeState({
            players: [makePlayer("p1"), makePlayer("p2")],
        });
        const crowded = makeState({
            players: [
                makePlayer("p1", { battlefield: bears(5) }),
                makePlayer("p2"),
            ],
        });
        expect(
            contextAwareGroundingForChoice(empty, "p1").value(v).amount
        ).toBe(0);
        expect(
            contextAwareGroundingForChoice(crowded, "p1").value(v).amount
        ).toBe(10);
    });
});

describe("the source's cast-time X grounds as an X, not a bound object's stat (CR 400.7d)", () => {
    const castX: EffectValue = { ref: "$source.chosenXOnCast" };
    const halfX: EffectValue = {
        divide: { value: castX, by: 2, rounding: "down" },
    };

    it("context-free: the X magnitude, flagged board-scaling, and a bound stat is neither", () => {
        expect(cf.value(castX)).toEqual({ amount: 2, scaling: true });
        expect(cf.value({ ref: "$source.power" }).scaling).toBe(false);
    });

    it("a divide over it keeps the flag and rounds the way the card says", () => {
        expect(cf.value(halfX)).toEqual({ amount: 1, scaling: true });
    });

    it("context-aware: matches the context-free floor, undivided and divided", () => {
        const state = makeState({
            players: [makePlayer("p1"), makePlayer("p2")],
        });
        const aware = contextAwareGroundingForChoice(state, "p1");
        expect(aware.value(castX).amount).toBe(cf.value(castX).amount);
        expect(aware.value(halfX).amount).toBe(cf.value(halfX).amount);
    });
});

// `plus` (issue #12359) — a literal or count PLUS a literal or count. The
// failure mode is the `scaled` one above: falling through to the flat
// CF_ASSUMED_REF floor prices "2 plus a board count" the same whatever the
// literal and whatever the board.
describe("plus grounds to the sum of its operands, not a flat constant (issue #12359)", () => {
    const boardCount = {
        count: { zone: "battlefield", controller: "controller" },
    } as const;

    it("context-free: literal + count is the literal plus the assumed-count floor, board-scaling", () => {
        const bareCount = cf.value(boardCount);
        const sum = cf.value({ plus: { value: 2, add: boardCount } });
        expect(sum.amount).toBe(2 + bareCount.amount);
        expect(sum.scaling).toBe(true);
        expect(cf.value({ plus: { value: 2, add: 3 } })).toEqual({
            amount: 5,
            scaling: false,
        });
    });

    it("context-aware: literal + count reads the REAL board count", () => {
        const bears = Array.from({ length: 3 }, (_, i) =>
            makeInstance(BEAR_ID, {
                id: `p1-plus-bf-${i}`,
                controllerId: "p1",
                ownerId: "p1",
                zone: "battlefield",
            })
        );
        const v: EffectValue = { plus: { value: 2, add: boardCount } };
        const empty = makeState({
            players: [makePlayer("p1"), makePlayer("p2")],
        });
        const crowded = makeState({
            players: [
                makePlayer("p1", { battlefield: bears }),
                makePlayer("p2"),
            ],
        });
        expect(
            contextAwareGroundingForChoice(empty, "p1").value(v).amount
        ).toBe(2);
        expect(
            contextAwareGroundingForChoice(crowded, "p1").value(v).amount
        ).toBe(5);
    });
});

describe("the powers of the Bot's own creatures ground against the live board (CR 208.1, issue #14047)", () => {
    const creature = (id: string, owner: string, counters = 0) =>
        makeInstance(getCardByName("Grizzly Bears").id, {
            id,
            controllerId: owner,
            ownerId: owner,
            counters: { "+1/+1": counters },
        });
    const amountOf = (v: EffectValue) =>
        contextAwareGroundingForChoice(
            makeState({
                players: [
                    makePlayer("p1", {
                        battlefield: [
                            creature("a", "p1"),
                            creature("b", "p1", 3),
                            makeInstance(getCardByName("Forest").id, {
                                id: "land",
                            }),
                        ],
                    }),
                    makePlayer("p2", {
                        battlefield: [creature("c", "p2", 9)],
                    }),
                ],
            }),
            "p1"
        ).value(v).amount;

    it("sums the total and picks the greatest", () => {
        expect(amountOf({ totalPower: { of: "controller" } })).toBe(7);
        expect(amountOf({ greatestPower: { of: "controller" } })).toBe(5);
    });

    it("takes the floor for a player not announced yet", () => {
        const v: EffectValue = { totalPower: { of: "opponent" } };
        expect(amountOf(v)).toBe(cf.value(v).amount);
    });
});
