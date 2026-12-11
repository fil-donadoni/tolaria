// Loop certificate (CR 732.1b / 732.2a): the gate, the kind, and N.
//
// Anchor/current pairs are built by hand here so each axis can be moved in
// isolation; the real-iteration counterpart (Splinter Twin + Deceiver Exarch
// through the search's own move path) is `loopCertificate.bot.test.ts`.
import { describe, expect, it } from "vitest";
import { getCardByName } from "../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import {
    DEFAULT_LOOP_REPEAT_CAP,
    detectLoop,
    newLoopProbeMeter,
    type LoopObservation,
    type LoopProbeMeter,
    type LoopStep,
} from "../loopCertificate";
import type { CardInstanceState, GameState } from "../state";

const BEARS = getCardByName("Grizzly Bears").id;
const FOREST = getCardByName("Forest").id;

function library(n: number): CardInstanceState[] {
    return Array.from({ length: n }, (_, i) =>
        makeInstance(FOREST, { id: `lib-${i}`, zone: "library" })
    );
}

/** p1 holds priority with a creature (the loop's "engine") and a Forest. */
function anchorState(libraryCount = 30): GameState {
    return makeState({
        players: [
            makePlayer("p1", {
                battlefield: [
                    makeInstance(BEARS, {
                        id: "engine",
                        isSummoningSick: false,
                    }),
                    makeInstance(FOREST, { id: "land" }),
                ],
                library: library(libraryCount),
            }),
            makePlayer("p2", {
                library: library(30).map((c) => ({
                    ...c,
                    id: `opp-${c.id}`,
                    controllerId: "p2",
                    ownerId: "p2",
                })),
            }),
        ],
    });
}

const ACTIVATE: LoopStep<string> = {
    actorId: "p1",
    kind: "activate",
    move: "engine-ability",
};
const OPP_PASS: LoopStep<string> = {
    actorId: "p2",
    kind: "pass",
    move: "pass",
};
const OWN_PASS: LoopStep<string> = {
    actorId: "p1",
    kind: "pass",
    move: "pass",
};
const OWN_SEQUENCE = [ACTIVATE, OPP_PASS, OWN_PASS, OPP_PASS];

function p(state: GameState, id: string) {
    return state.players.find((x) => x.id === id)!;
}

function addToken(state: GameState, id: string) {
    p(state, "p1").battlefield.push(
        makeInstance(BEARS, { id, isToken: true, isSummoningSick: true })
    );
}

function observe(
    anchor: GameState,
    current: GameState,
    extra: Partial<LoopObservation<string>> = {}
): LoopObservation<string> {
    return {
        proposerId: "p1",
        anchor,
        current,
        sequence: OWN_SEQUENCE,
        isLegalAgain: () => true,
        ...extra,
    };
}

function run(
    anchor: GameState,
    mutate: (current: GameState) => void,
    extra: Partial<LoopObservation<string>> = {},
    meter: LoopProbeMeter = newLoopProbeMeter()
) {
    const current = structuredClone(anchor);
    mutate(current);
    return { cert: detectLoop(observe(anchor, current, extra), meter), meter };
}

describe("loop certificate — kinds and N (CR 732.2a)", () => {
    it("a token loop certifies `advantage` with N = the declared cap, carrying the sequence and the delta", () => {
        const { cert } = run(anchorState(), (s) => {
            addToken(s, "token-1");
            s.nextInstanceId = (s.nextInstanceId ?? 0) + 1;
        });
        expect(cert).not.toBeNull();
        expect(cert!.kind).toBe("advantage");
        expect(cert!.repetitions).toBe(DEFAULT_LOOP_REPEAT_CAP);
        expect(cert!.sequence).toEqual(OWN_SEQUENCE);
        expect(cert!.delta.tokens).toBe(1);
        expect(cert!.delta.life).toEqual({ p1: 0, p2: 0 });

        const capped = run(anchorState(), (s) => addToken(s, "token-1"), {
            cap: 7,
        });
        expect(capped.cert!.repetitions).toBe(7);
    });

    it("CR 704.5a — a drain loop is `lethal` with N = the smallest count that reaches 0 life", () => {
        // Opponent 20 → 17 this iteration (3 per repetition): 17 needs 6 more.
        const { cert } = run(anchorState(), (s) => {
            p(s, "p2").life -= 3;
            p(s, "p1").life += 3;
        });
        expect(cert!.kind).toBe("lethal");
        expect(cert!.repetitions).toBe(6);
        expect(17 - 5 * 3).toBeGreaterThan(0);
        expect(17 - 6 * 3).toBeLessThanOrEqual(0);
    });

    it("CR 704.5c — a poison loop is `lethal` at ten counters", () => {
        const { cert } = run(anchorState(), (s) => {
            p(s, "p2").poisonCounters = 3;
        });
        // 3 now, +3 per repetition: 6, 9, 12 → the third repetition.
        expect(cert!.kind).toBe("lethal");
        expect(cert!.repetitions).toBe(3);
    });

    it("CR 704.5a — a drain the proposer dies to first is not `lethal`: it is `advantage`, capped by the proposer's own survival", () => {
        const anchor = anchorState();
        p(anchor, "p1").life = 5;
        const { cert } = run(anchor, (s) => {
            p(s, "p2").life -= 3; // 17: lethal at 6 more
            p(s, "p1").life -= 1; // 4: dead at the 4th more
        });
        expect(cert!.kind).toBe("advantage");
        expect(cert!.repetitions).toBe(3);
    });

    it("CR 704.5a — an advantage loop paying life stops at the last repetition the proposer survives", () => {
        const { cert } = run(anchorState(), (s) => {
            addToken(s, "token-1");
            p(s, "p1").life -= 2; // 18, paying 2 each time: 9 more leave 0.
        });
        expect(cert!.kind).toBe("advantage");
        expect(cert!.repetitions).toBe(8);
    });
});

describe("loop certificate — an advantage loop never decks its controller (CR 704.5b)", () => {
    function drawLoop(
        libraryCount: number,
        perIteration: number,
        cap?: number
    ) {
        const anchor = anchorState(libraryCount);
        return run(
            anchor,
            (s) => {
                const me = p(s, "p1");
                for (let i = 0; i < perIteration; i++) {
                    const card = me.library.shift()!;
                    me.hand.push({ ...card, zone: "hand" });
                }
            },
            cap === undefined ? {} : { cap }
        ).cert;
    }

    it("a one-card draw loop over a 7-card library proposes exactly the 6 draws left — the 7th would be from an empty library", () => {
        const cert = drawLoop(7, 1);
        expect(cert!.kind).toBe("advantage");
        expect(cert!.delta.handCards).toBe(1);
        expect(cert!.delta.libraryCards).toBe(-1);
        expect(cert!.repetitions).toBe(6);
        // The certificate's own arithmetic: N leaves 0 cards, N + 1 needs one
        // that is not there.
        expect(6 + cert!.repetitions * cert!.delta.libraryCards).toBe(0);
    });

    it("draws of two over an odd library stop short of the empty draw", () => {
        // 9 in library, 2 drawn this iteration → 7 left: 3 more draws of 2.
        expect(drawLoop(9, 2)!.repetitions).toBe(3);
    });

    it("a deep library falls back to the declared cap", () => {
        expect(drawLoop(30, 1, 5)!.repetitions).toBe(5);
    });

    it("a library already emptied by the iteration certifies nothing", () => {
        expect(drawLoop(1, 1)).toBeNull();
    });
});

describe("loop certificate — the proposer survives every repetition's low point, not only its net (CR 704.3)", () => {
    it("CR 704.5a — paying 5 and gaining 4 is a net -1, but each repetition passes through life - 5", () => {
        const anchor = anchorState();
        p(anchor, "p1").life = 10;
        const { cert } = run(anchor, (s) => {
            addToken(s, "token-1");
            p(s, "p1").life = 9;
            s.lifeLostThisTurn = { p1: 5 };
            s.lifeGainedThisTurn = { p1: 4 };
        });
        // Repetition k starts at 9 - (k - 1) and dips 5 below that: k = 4
        // dips to 1, k = 5 to 0.
        expect(cert!.delta.proposerLifeLost).toBe(5);
        expect(cert!.repetitions).toBe(4);

        const atFive = anchorState();
        p(atFive, "p1").life = 6;
        const dead = run(atFive, (s) => {
            addToken(s, "token-1");
            p(s, "p1").life = 5;
            s.lifeLostThisTurn = { p1: 5 };
            s.lifeGainedThisTurn = { p1: 4 };
        });
        expect(dead.cert).toBeNull();
    });

    it("CR 704.5b — drawing 2 and putting 1 back needs 2 cards at the start of each repetition", () => {
        function drawTwoPutOneBack(libraryCount: number) {
            return run(anchorState(libraryCount), (s) => {
                const me = p(s, "p1");
                const drawn = me.library.splice(0, 2);
                me.drawnThisTurn = drawn.map((c) => c.id);
                me.hand.push({ ...drawn[0], zone: "hand" });
                me.library.unshift(drawn[1]);
            }).cert;
        }
        // 3 → 2 left: one more repetition draws both, puts 1 back; the next
        // would draw from a 1-card library twice.
        const cert = drawTwoPutOneBack(3);
        expect(cert!.delta.proposerDraws).toBe(2);
        expect(cert!.repetitions).toBe(1);
        // 2 → 1 left: the very next repetition's second draw is from an
        // empty library.
        expect(drawTwoPutOneBack(2)).toBeNull();
    });
});

describe("loop certificate — what does NOT certify", () => {
    it("CR 732.3 — a fragmented loop (the opponent acts, not only passes) does not certify, before any fingerprint work", () => {
        const meter = newLoopProbeMeter();
        const opponentActs: LoopStep<string> = {
            actorId: "p2",
            kind: "activate",
            move: "opp-ability",
        };
        const { cert } = run(
            anchorState(),
            (s) => addToken(s, "token-1"),
            { sequence: [ACTIVATE, opponentActs, OWN_PASS, OPP_PASS] },
            meter
        );
        expect(cert).toBeNull();
        expect(meter.legalityProbes).toBe(0);
        expect(meter.fingerprintComparisons).toBe(0);

        const opensOnOpponent = run(
            anchorState(),
            (s) => addToken(s, "token-1"),
            {
                sequence: [{ ...ACTIVATE, actorId: "p2" }, OWN_PASS],
            }
        );
        expect(opensOnOpponent.cert).toBeNull();
    });

    it("CR 732.1b — a repeatable action that gains nothing does not certify, and pays no probe", () => {
        const meter = newLoopProbeMeter();
        // Same shape, nothing gained (tap then untap: a {0} toggle).
        const same = run(anchorState(), () => {}, {}, meter);
        expect(same.cert).toBeNull();
        // A pure cost (life paid, nothing gained) is not a gain either.
        const costOnly = run(
            anchorState(),
            (s) => {
                p(s, "p1").life -= 1;
            },
            {},
            meter
        );
        expect(costOnly.cert).toBeNull();
        // Floating mana SPENT is not a mana gain.
        const spent = anchorState();
        p(spent, "p1").manaPool.G = 2;
        expect(
            run(
                spent,
                (s) => {
                    p(s, "p1").manaPool.G = 1;
                },
                {},
                meter
            ).cert
        ).toBeNull();
        expect(meter.legalityProbes).toBe(0);
        expect(meter.fingerprintComparisons).toBe(0);
    });

    it("an action that is not legal again does not certify, and never reaches the fingerprint", () => {
        const meter = newLoopProbeMeter();
        const { cert } = run(
            anchorState(),
            (s) => addToken(s, "token-1"),
            { isLegalAgain: () => false },
            meter
        );
        expect(cert).toBeNull();
        expect(meter.legalityProbes).toBe(1);
        expect(meter.fingerprintComparisons).toBe(0);
    });

    it("an unresolved stack, or priority elsewhere, does not certify", () => {
        const onStack = run(anchorState(), (s) => {
            addToken(s, "token-1");
            s.stack.push({
                ...makeInstance(BEARS, { id: "spell" }),
                castById: "p1",
            } as GameState["stack"][number]);
        });
        expect(onStack.cert).toBeNull();
        const elsewhere = run(anchorState(), (s) => {
            addToken(s, "token-1");
            s.priorityPlayerId = "p2";
        });
        expect(elsewhere.cert).toBeNull();
    });
});

describe("loop certificate — a no-loop board pays at most one fingerprint comparison per decision", () => {
    it("measured over a batch of gated decisions with every gate passing but the shape different", () => {
        const meter = newLoopProbeMeter();
        const decisions = 12;
        for (let i = 0; i < decisions; i++) {
            const { cert } = run(
                anchorState(),
                (s) => {
                    addToken(s, `token-${i}`);
                    // The iteration left the land tapped: not the same shape.
                    p(s, "p1").battlefield.find(
                        (c) => c.id === "land"
                    )!.isTapped = true;
                },
                {},
                meter
            );
            expect(cert).toBeNull();
        }
        expect(meter.decisions).toBe(decisions);
        expect(meter.fingerprintComparisons).toBe(decisions);
        expect(
            meter.fingerprintComparisons / meter.decisions
        ).toBeLessThanOrEqual(1);
    });
});

describe("loop shape — the decided exclusions, and the denylist default", () => {
    it("marked damage and summoning sickness never break the shape (CR 120.6 / 302.6)", () => {
        const anchor = anchorState();
        p(anchor, "p1").battlefield.find((c) => c.id === "engine")!.toughness =
            10;
        const { cert } = run(anchor, (s) => {
            addToken(s, "token-1");
            const engine = p(s, "p1").battlefield.find(
                (c) => c.id === "engine"
            )!;
            engine.damageMarked = 1;
            engine.isSummoningSick = true;
        });
        expect(cert).not.toBeNull();
        // CR 704.5g — the damage left out of the shape still bounds N: 1 per
        // repetition on a toughness-10 engine holding 1 allows 8 more (9 is
        // lethal).
        expect(cert!.repetitions).toBe(8);
    });

    it("CR 704.5g — damage building up on the loop's own creature to lethal certifies nothing", () => {
        // A 2/2 taking 1 per iteration dies on the next one.
        const { cert } = run(anchorState(), (s) => {
            addToken(s, "token-1");
            p(s, "p1").battlefield.find(
                (c) => c.id === "engine"
            )!.damageMarked = 1;
        });
        expect(cert).toBeNull();
    });

    it("a field no rule names — one added to GameState later — is hashed: a difference there is a missed loop, never a false certificate", () => {
        const { cert, meter } = run(anchorState(), (s) => {
            addToken(s, "token-1");
            (s as unknown as Record<string, unknown>).someFutureField = 1;
        });
        expect(meter.fingerprintComparisons).toBe(1);
        expect(cert).toBeNull();
    });

    it("a card field no rule names is hashed too", () => {
        const { cert } = run(anchorState(), (s) => {
            addToken(s, "token-1");
            const engine = p(s, "p1").battlefield.find(
                (c) => c.id === "engine"
            )!;
            (engine as unknown as Record<string, unknown>).someFutureCardField =
                true;
        });
        expect(cert).toBeNull();
    });

    it("an opponent's new token is not the proposer's resource: it stays in the shape", () => {
        const { cert } = run(anchorState(), (s) => {
            addToken(s, "token-1");
            p(s, "p2").battlefield.push(
                makeInstance(BEARS, {
                    id: "opp-token",
                    isToken: true,
                    controllerId: "p2",
                    ownerId: "p2",
                })
            );
        });
        expect(cert).toBeNull();
    });

    it("a continuous effect touching a pre-existing permanent stays in the shape even when it also touches the new token", () => {
        const { cert } = run(anchorState(), (s) => {
            addToken(s, "token-1");
            s.continuousEffects = [
                {
                    id: "ce-1",
                    timestamp: 1,
                    layer: 7,
                    expiry: { kind: "end-of-turn" },
                    affected: {
                        kind: "instances",
                        instanceIds: ["engine", "token-1"],
                    },
                    payload: { kind: "pt-modify", power: -1, toughness: -1 },
                    characteristicDefining: false,
                } as unknown as NonNullable<
                    GameState["continuousEffects"]
                >[number],
            ];
        });
        expect(cert).toBeNull();
    });
});
