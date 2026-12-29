// CR 616.1 (ADR 0190) — draw replacements on the replacement-order seam. When
// two or more draw replacements would modify one draw and the order can change
// how the draw ends (CR 616.1e), the drawing player — the affected player —
// chooses which applies first, each CR 616.1f round its own pick. The choice is
// raised before the unit of work runs: a resolution, or the draw step's
// turn-based draw. An order that cannot matter raises nothing.
import { beforeAll, describe, expect, it } from "vitest";
import { registerTokenDefinition } from "../../cards";
import type {
    CardDefinition,
    DrawReplacementOutcome,
    EffectOp,
} from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { hullbreacher } from "../../cards/sets/cmr/blue.cards";
import { zursWeirding } from "../../cards/sets/ice/blue.cards";
import { enduringRenewal } from "../../cards/sets/ice/white.cards";
import { advancePhase, finalizeDrawReplacementPay } from "../phases";
import {
    applyMayPaySubmit,
    applyPendingChoiceSubmit,
    applyReplacementOrderSubmit,
} from "../pendingChoiceSubmit";
import {
    collectReplacementCandidates,
    isDrawReplacementChoiceOwed,
    type ReplacementCandidate,
} from "../replacements";
import { compactState, expandState } from "../serialize";
import { resolveTopOfStack, type GameState } from "../state";

/** Grizzly Bears — a creature on top of the library (Enduring Renewal bins it). */
const BEARS = "ce2d603a-3231-4a8c-bf39-1617586ea870";

const DRAW_SPELL = "test-616-draw-one";
const ADD_ONE = "test-616-draw-plus-one";
const DOUBLE = "test-616-draw-double";
const ADD_ONE_B = "test-616-draw-plus-one-b";
const BIN_LATER = "test-616-bin-later-draws";
const SKIP_LATER = "test-616-skip-later-draws";
const SKIP_LATER_B = "test-616-skip-later-draws-b";

/** An opponent's draws past their first each turn are skipped (CR 614.10): a
 *  replacement effect, unlike the "can't draw" of a `draw-count-cap`. */
function skipLaterDef(id: string): CardDefinition {
    return {
        id,
        name: id,
        rarity: "common",
        types: ["Enchantment"],
        drawReplacement: {
            id: `${id}-draw`,
            oracleText: `${id}.`,
            applies: (event, source) =>
                event.drawingPlayer !== source.controllerId &&
                event.drawIndexThisTurn >= 1,
            outcome: { kind: "prevent" },
        },
    };
}

/** A count replacement on its controller's own draws. */
function countDef(id: string, outcome: DrawReplacementOutcome): CardDefinition {
    return {
        id,
        name: id,
        rarity: "common",
        types: ["Enchantment"],
        drawReplacement: {
            id: `${id}-draw`,
            oracleText: `${id}.`,
            applies: (event, source) =>
                event.drawingPlayer === source.controllerId,
            outcome,
        },
    };
}

beforeAll(() => {
    registerTokenDefinition({
        id: DRAW_SPELL,
        name: DRAW_SPELL,
        rarity: "common",
        manaCost: { U: 1 },
        types: ["Sorcery"],
        effects: [{ op: "draw", player: "controller", count: 1 } as EffectOp],
    });
    registerTokenDefinition(
        countDef(ADD_ONE, { kind: "modify-count", delta: 1 })
    );
    registerTokenDefinition(
        countDef(ADD_ONE_B, { kind: "modify-count", delta: 1 })
    );
    registerTokenDefinition(
        countDef(DOUBLE, { kind: "multiply-count", factor: 2 })
    );
    registerTokenDefinition(skipLaterDef(SKIP_LATER));
    registerTokenDefinition(skipLaterDef(SKIP_LATER_B));
    // An opponent's draws past their first each turn reveal a creature and
    // bin it instead.
    registerTokenDefinition({
        id: BIN_LATER,
        name: BIN_LATER,
        rarity: "common",
        types: ["Enchantment"],
        drawReplacement: {
            id: `${BIN_LATER}-draw`,
            oracleText: `${BIN_LATER}.`,
            applies: (event, source) =>
                event.drawingPlayer !== source.controllerId &&
                event.drawIndexThisTurn >= 1,
            outcome: { kind: "reveal-type-to-graveyard", cardType: "Creature" },
        },
    });
});

function permanent(cardId: string, controller: string, id: string) {
    return makeInstance(cardId, {
        id,
        controllerId: controller,
        ownerId: controller,
        zone: "battlefield",
    });
}

function library(owner: string, n: number, firstCardId?: string) {
    return Array.from({ length: n }, (_, i) =>
        makeInstance(i === 0 && firstCardId ? firstCardId : BEARS, {
            id: `${owner}-lib-${i}`,
            ownerId: owner,
            zone: "library",
        })
    );
}

/** p1 (active) resolves a one-card draw spell, having already drawn a card
 *  this turn; p2 controls `opp`, p1 controls `own`. */
function stackBoard(
    opp: ReturnType<typeof permanent>[],
    own: ReturnType<typeof permanent>[] = []
): GameState {
    const state = makeState({
        players: [
            makePlayer("p1", {
                library: library("p1", 5),
                battlefield: own,
                drawnThisTurn: ["earlier-draw"],
            }),
            makePlayer("p2", { battlefield: opp }),
        ],
        activePlayerId: "p1",
        priorityPlayerId: "p1",
    });
    pushSpell(state, DRAW_SPELL, "p1");
    return state;
}

function answer(state: GameState, optionId: string) {
    applyReplacementOrderSubmit(state, {
        playerId: state.pendingChoices![0].playerId,
        optionId,
    });
}

const treasures = (state: GameState, playerId: string) =>
    state.players
        .find((p) => p.id === playerId)!
        .battlefield.filter((c) => c.isToken).length;

const HULLBREACHER = "hb|hullbreacher-draw";
const SKIP = `skip|${SKIP_LATER}-draw`;

describe("CR 616.1e — a diverging pair of draw replacements on a resolving spell", () => {
    // p1's second draw this turn: Hullbreacher replaces it with a Treasure for
    // p2, the skip replaces it. Whichever applies first ends the draw.
    const board = () =>
        stackBoard([
            permanent(hullbreacher().id, "p2", "hb"),
            permanent(SKIP_LATER, "p2", "skip"),
        ]);

    it("asks the drawing player before anything resolves, naming each effect", () => {
        const state = board();
        expect(resolveTopOfStack(state)).toBeNull();
        const head = state.pendingChoices?.[0];
        expect(head?.kind).toBe("replacement-order");
        expect(head?.playerId).toBe("p1");
        expect(head?.replacementOrder?.resume).toBe("stack");
        expect(head?.options?.map((o) => o.id)).toEqual([HULLBREACHER, SKIP]);
        expect(head?.options?.[1].label).toBe(`${SKIP_LATER}: ${SKIP_LATER}.`);
        expect(head?.prompt).toBe(
            "You would draw a card. Choose which effect applies first."
        );
        // Nothing ran: the spell is still on the stack, no card, no Treasure.
        expect(state.stack).toHaveLength(1);
        expect(state.players[0].hand).toHaveLength(0);
        expect(treasures(state, "p2")).toBe(0);
    });

    it("the skip first: no draw, and Hullbreacher makes no Treasure", () => {
        const state = board();
        resolveTopOfStack(state);
        answer(state, SKIP);
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(state.stack).toHaveLength(0);
        expect(state.players[0].hand).toHaveLength(0);
        expect(treasures(state, "p2")).toBe(0);
        // The unit ran for real: its answers are gone.
        expect(state.replacementOrderDecisions).toBeUndefined();
    });

    it("Hullbreacher first makes p2 a Treasure — the conservative order's outcome", () => {
        const state = board();
        resolveTopOfStack(state);
        answer(state, HULLBREACHER);
        expect(state.stack).toHaveLength(0);
        expect(state.players[0].hand).toHaveLength(0);
        expect(treasures(state, "p2")).toBe(1);
    });
});

describe("CR 616.1e — draw replacements whose order cannot matter raise no prompt", () => {
    it("two skips end the draw the same way", () => {
        const state = stackBoard([
            permanent(SKIP_LATER, "p2", "skip"),
            permanent(SKIP_LATER_B, "p2", "skip-b"),
        ]);
        expect(resolveTopOfStack(state)).not.toBeNull();
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(state.players[0].hand).toHaveLength(0);
    });

    it("two +1 count replacements commute: two extra cards, no prompt", () => {
        const state = stackBoard(
            [],
            [
                permanent(ADD_ONE, "p1", "add-a"),
                permanent(ADD_ONE_B, "p1", "add-b"),
            ]
        );
        expect(resolveTopOfStack(state)).not.toBeNull();
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(state.players[0].hand).toHaveLength(3);
    });
});

describe("CR 616.1e / 616.1f — a +1 and a doubling do not commute", () => {
    const board = () =>
        stackBoard(
            [],
            [permanent(ADD_ONE, "p1", "add"), permanent(DOUBLE, "p1", "dbl")]
        );

    it("+1 first then doubling: four cards", () => {
        const state = board();
        resolveTopOfStack(state);
        expect(state.pendingChoices?.[0]?.options?.map((o) => o.id)).toEqual([
            `add|${ADD_ONE}-draw`,
            `dbl|${DOUBLE}-draw`,
        ]);
        answer(state, `add|${ADD_ONE}-draw`);
        expect(state.stack).toHaveLength(0);
        expect(state.players[0].hand).toHaveLength(4);
    });

    it("doubling first then +1: three cards", () => {
        const state = board();
        resolveTopOfStack(state);
        answer(state, `dbl|${DOUBLE}-draw`);
        expect(state.stack).toHaveLength(0);
        expect(state.players[0].hand).toHaveLength(3);
    });
});

describe("CR 616.1 — the draw step's turn-based draw, with Zur's Weirding's pay choice after the order", () => {
    // p1's draw step: p1's Enduring Renewal bins a creature drawn (the top is
    // Grizzly Bears), p2's Zur's Weirding reveals it and lets p2 pay 2 life to
    // bin it. Both apply; they end the draw differently.
    const ZURS = "zurs|zurs-weirding-draw";
    const RENEWAL = "renewal|enduring-renewal-draw";
    function drawStepBoard(): GameState {
        const state = makeState({
            turn: 2,
            phase: "UPKEEP",
            activePlayerId: "p1",
            priorityPlayerId: "p1",
            players: [
                makePlayer("p1", {
                    library: library("p1", 3),
                    battlefield: [
                        permanent(enduringRenewal().id, "p1", "renewal"),
                    ],
                }),
                makePlayer("p2", {
                    battlefield: [permanent(zursWeirding().id, "p2", "zurs")],
                }),
            ],
        });
        advancePhase(state); // → DRAW
        return state;
    }

    it("suspends the draw step on the drawing player's order choice before the draw", () => {
        const state = drawStepBoard();
        expect(state.phase).toBe("DRAW");
        const head = state.pendingChoices?.[0];
        expect(head?.kind).toBe("replacement-order");
        expect(head?.playerId).toBe("p1");
        expect(head?.replacementOrder?.resume).toBe("draw-step");
        expect(head?.options?.map((o) => o.id)).toEqual([RENEWAL, ZURS]);
        expect(state.priorityPlayerId).toBe("p1");
        expect(state.players[0].library).toHaveLength(3);
        expect(state.players[0].graveyard).toHaveLength(0);
    });

    it("Zur's Weirding first: its pay choice for p2 fires next, unchanged", () => {
        const state = drawStepBoard();
        answer(state, ZURS);
        const head = state.pendingChoices?.[0];
        expect(head?.kind).toBe("draw-replacement");
        expect(head?.playerId).toBe("p2");
        expect(head?.cardInstanceId).toBe("p1-lib-0");
        expect(head?.cost).toEqual({ life: 2 });
        expect(state.priorityPlayerId).toBe("p2");
        // Declined → p1 draws the revealed card.
        finalizeDrawReplacementPay(state, false);
        expect(state.players[0].hand.map((c) => c.id)).toEqual(["p1-lib-0"]);
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(state.priorityPlayerId).toBe("p1");
    });

    it("Enduring Renewal first: the creature is binned, no pay choice", () => {
        const state = drawStepBoard();
        answer(state, RENEWAL);
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(state.players[0].graveyard.map((c) => c.id)).toEqual([
            "p1-lib-0",
        ]);
        expect(state.players[0].hand).toHaveLength(0);
        expect(state.priorityPlayerId).toBe("p1");
    });
});

describe("CR 616.1 — a pay choice raised by the picked effect does not re-ask the order", () => {
    it("the DSL draw Op keeps its pay plan across the may-pay suspension", () => {
        const state = stackBoard(
            [permanent(zursWeirding().id, "p2", "zurs")],
            [permanent(enduringRenewal().id, "p1", "renewal")]
        );
        resolveTopOfStack(state);
        expect(state.pendingChoices?.[0]?.kind).toBe("replacement-order");
        answer(state, "zurs|zurs-weirding-draw");
        expect(state.pendingChoices?.[0]?.kind).toBe("may-pay");
        applyMayPaySubmit(state, { playerId: "p2", accept: false });
        // The resolution completed on the pay answer: no second order prompt.
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(state.stack).toHaveLength(0);
        expect(state.players[0].hand.map((c) => c.id)).toEqual(["p1-lib-0"]);
    });
});

describe("isDrawReplacementChoiceOwed — the draw family's equivalence table (CR 616.1e)", () => {
    function candidates(
        own: ReturnType<typeof permanent>[],
        opp: ReturnType<typeof permanent>[] = []
    ): ReplacementCandidate[] {
        const state = stackBoard(opp, own);
        return collectReplacementCandidates(state, "draw", {
            kind: "draw",
            drawingPlayer: "p1",
            drawIndexThisTurn: 1,
            isTurnBasedDrawStepDraw: false,
            requestedCount: 1,
        });
    }
    const owed = (set: ReplacementCandidate[]) =>
        isDrawReplacementChoiceOwed(
            set.filter(
                (
                    c
                ): c is Extract<
                    ReplacementCandidate,
                    { candidateClass: "draw-replacement" }
                > => c.candidateClass === "draw-replacement"
            )
        );

    it.each([
        ["two deltas commute", [ADD_ONE, ADD_ONE_B], [], false],
        ["a delta beside a factor", [ADD_ONE, DOUBLE], [], true],
        [
            "one terminal beside counts (CR 121.2 — a count first splits the draw)",
            [ADD_ONE, DOUBLE],
            [hullbreacher().id],
            true,
        ],
        [
            "two terminals with different results",
            [],
            [hullbreacher().id, SKIP_LATER],
            true,
        ],
        ["two prevent terminals", [], [SKIP_LATER, SKIP_LATER_B], false],
        [
            "two Hullbreachers under one controller",
            [],
            [hullbreacher().id, hullbreacher().id],
            false,
        ],
        ["a single replacement", [ADD_ONE], [], false],
    ] as const)("%s → owed %s", (_name, own, opp, expected) => {
        const set = candidates(
            own.map((id, i) => permanent(id, "p1", `own-${i}`)),
            opp.map((id, i) => permanent(id, "p2", `opp-${i}`))
        );
        expect(owed(set)).toBe(expected);
    });
});

describe("CR 121.2 / 616.1f — a count applied before a terminal splits the draw", () => {
    const board = () =>
        stackBoard(
            [permanent(hullbreacher().id, "p2", "hb")],
            [permanent(ADD_ONE, "p1", "add")]
        );

    it("asks the drawing player: the +1 beside Hullbreacher changes the result", () => {
        const state = board();
        resolveTopOfStack(state);
        expect(state.pendingChoices?.[0]?.playerId).toBe("p1");
        expect(state.pendingChoices?.[0]?.options?.map((o) => o.id)).toEqual([
            `add|${ADD_ONE}-draw`,
            HULLBREACHER,
        ]);
    });

    it("+1 first: two individual draws, Hullbreacher replaces each (CR 614.5 — the +1 does not re-apply)", () => {
        const state = board();
        resolveTopOfStack(state);
        answer(state, `add|${ADD_ONE}-draw`);
        expect(state.stack).toHaveLength(0);
        expect(state.players[0].hand).toHaveLength(0);
        expect(treasures(state, "p2")).toBe(2);
    });

    it("Hullbreacher first: the single draw becomes one Treasure", () => {
        const state = board();
        resolveTopOfStack(state);
        answer(state, HULLBREACHER);
        expect(state.stack).toHaveLength(0);
        expect(state.players[0].hand).toHaveLength(0);
        expect(treasures(state, "p2")).toBe(1);
    });

    it("CR 121.2 — a +1 on the first draw of the turn: the skip replaces the second individual draw", () => {
        const state = stackBoard(
            [permanent(SKIP_LATER, "p2", "skip")],
            [permanent(ADD_ONE, "p1", "add")]
        );
        state.players[0].drawnThisTurn = [];
        expect(resolveTopOfStack(state)).not.toBeNull();
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(state.players[0].hand).toHaveLength(1);
    });
});

describe("CR 121.2 / 616.1f — an individual draw of a resized draw asks its own pick", () => {
    // p1's +1 resizes p1's first draw of the turn into two individual draws.
    // The first is p1's first draw (the skip does not apply; in the draw step
    // Hullbreacher exempts it too); the second is p1's second draw this
    // turn, where the skip and Hullbreacher both apply and end it differently.
    const opp = () => [
        permanent(SKIP_LATER, "p2", "skip"),
        permanent(hullbreacher().id, "p2", "hb"),
    ];
    function drawStepBoard(): GameState {
        const state = makeState({
            turn: 2,
            phase: "UPKEEP",
            activePlayerId: "p1",
            priorityPlayerId: "p1",
            players: [
                makePlayer("p1", {
                    library: library("p1", 3),
                    battlefield: [permanent(ADD_ONE, "p1", "add")],
                }),
                makePlayer("p2", { battlefield: opp() }),
            ],
        });
        advancePhase(state); // → DRAW
        return state;
    }

    it("the draw step suspends on the second draw's pick, before any draw", () => {
        const state = drawStepBoard();
        const head = state.pendingChoices?.[0];
        expect(head?.kind).toBe("replacement-order");
        expect(head?.playerId).toBe("p1");
        expect(head?.replacementOrder?.resume).toBe("draw-step");
        expect([...(head?.options?.map((o) => o.id) ?? [])].sort()).toEqual(
            [HULLBREACHER, SKIP].sort()
        );
        expect(state.players[0].hand).toHaveLength(0);
    });

    it("draw step, Hullbreacher picked: one card drawn, one Treasure for p2", () => {
        const state = drawStepBoard();
        answer(state, HULLBREACHER);
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(state.players[0].hand.map((c) => c.id)).toEqual(["p1-lib-0"]);
        expect(treasures(state, "p2")).toBe(1);
        expect(state.priorityPlayerId).toBe("p1");
    });

    it("draw step, the skip picked: one card drawn, no Treasure", () => {
        const state = drawStepBoard();
        answer(state, SKIP);
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(state.players[0].hand.map((c) => c.id)).toEqual(["p1-lib-0"]);
        expect(treasures(state, "p2")).toBe(0);
    });

    it("DSL draw Op: the resolution suspends on the second draw's pick and resumes", () => {
        // Off the draw step Hullbreacher would replace the first draw too; a
        // replacement reading only the later draws stands in for it.
        const state = stackBoard(
            [
                permanent(SKIP_LATER, "p2", "skip"),
                permanent(BIN_LATER, "p2", "bin"),
            ],
            [permanent(ADD_ONE, "p1", "add")]
        );
        state.players[0].drawnThisTurn = [];
        resolveTopOfStack(state);
        expect(state.pendingChoices?.[0]?.kind).toBe("replacement-order");
        expect(state.pendingChoices?.[0]?.options?.map((o) => o.id)).toEqual([
            SKIP,
            `bin|${BIN_LATER}-draw`,
        ]);
        expect(state.players[0].hand).toHaveLength(0);
        answer(state, `bin|${BIN_LATER}-draw`);
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(state.stack).toHaveLength(0);
        expect(state.players[0].hand.map((c) => c.id)).toEqual(["p1-lib-0"]);
        expect(state.players[0].graveyard.map((c) => c.id)).toContain(
            "p1-lib-1"
        );
        expect(state.players[0].library).toHaveLength(3);
    });
});

describe("CR 616.1f — a resized draw asks one individual draw's pick at a time", () => {
    // Two +1s resize p1's first draw of the turn to three individual draws;
    // the second and the third each owe a pick between the skip and a
    // binning replacement, and the third's depends on how the second ended.
    it("the third draw's pick is raised only after the second's is answered", () => {
        const state = stackBoard(
            [
                permanent(SKIP_LATER, "p2", "skip"),
                permanent(BIN_LATER, "p2", "bin"),
            ],
            [
                permanent(ADD_ONE, "p1", "add-a"),
                permanent(ADD_ONE_B, "p1", "add-b"),
            ]
        );
        state.players[0].drawnThisTurn = [];
        resolveTopOfStack(state);
        expect(state.pendingChoices ?? []).toHaveLength(1);
        answer(state, `bin|${BIN_LATER}-draw`);
        expect(state.pendingChoices ?? []).toHaveLength(1);
        answer(state, SKIP);
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(state.stack).toHaveLength(0);
        expect(state.players[0].hand.map((c) => c.id)).toEqual(["p1-lib-0"]);
        expect(state.players[0].graveyard.map((c) => c.id)).toContain(
            "p1-lib-1"
        );
        expect(state.players[0].library).toHaveLength(3);
    });
});

describe("CR 616.1 / 614.5 — an armed next-draw look (Aladdin's Lamp) joins the draw step's pick", () => {
    // p1's draw step: p1 armed a "look at the top 2" next-draw replacement
    // this turn, and p1's Enduring Renewal reveals the top card instead,
    // binning it if it is a creature (the library is all Grizzly Bears).
    // Both are draw replacements of the same draw: p1, the drawing (affected)
    // player, chooses one (CR 616.1); whichever applies ends the draw.
    const LAMP = "drawLookReplacements|0";
    const RENEWAL = "renewal|enduring-renewal-draw";
    function lampBoard(withRenewal = true): GameState {
        const state = makeState({
            turn: 2,
            phase: "UPKEEP",
            activePlayerId: "p1",
            priorityPlayerId: "p1",
            players: [
                makePlayer("p1", {
                    library: library("p1", 4),
                    battlefield: withRenewal
                        ? [permanent(enduringRenewal().id, "p1", "renewal")]
                        : [],
                }),
                makePlayer("p2"),
            ],
        });
        state.drawLookReplacements = [{ playerId: "p1", x: 2 }];
        advancePhase(state); // → DRAW
        return state;
    }

    it("raises one replacement-order pick for the drawing player, labelling the look option", () => {
        const state = lampBoard();
        expect(state.phase).toBe("DRAW");
        expect(state.pendingChoices).toHaveLength(1);
        const head = state.pendingChoices![0];
        expect(head.kind).toBe("replacement-order");
        expect(head.playerId).toBe("p1");
        expect(head.replacementOrder?.resume).toBe("draw-step");
        expect(head.options?.map((o) => o.id)).toEqual([LAMP, RENEWAL]);
        expect(head.options?.[0].label).toBe(
            "Next draw this turn: look at the top 2 cards of your library, put all but one of them on the bottom in a random order, then draw a card."
        );
        // Nothing happened yet: the arming stands, nothing left the library.
        expect(state.drawLookReplacements).toEqual([{ playerId: "p1", x: 2 }]);
        expect(state.players[0].library).toHaveLength(4);
        expect(state.players[0].graveyard).toHaveLength(0);
    });

    it("the look picked: the arming is spent and the keep prompt opens, nothing binned", () => {
        const state = lampBoard();
        answer(state, LAMP);
        expect(state.drawLookReplacements).toBeUndefined();
        const head = state.pendingChoices?.[0];
        expect(head?.kind).toBe("draw-look-keep");
        expect(head?.playerId).toBe("p1");
        expect(head?.candidateIds).toEqual(["p1-lib-0", "p1-lib-1"]);
        expect(state.players[0].hand).toHaveLength(0);
        expect(state.players[0].graveyard).toHaveLength(0);
    });

    it("CR 614.5 / 614.6 — Enduring Renewal picked: the creature is binned, no card, and the look stays armed (it never applied)", () => {
        const state = lampBoard();
        answer(state, RENEWAL);
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(state.players[0].graveyard.map((c) => c.id)).toEqual([
            "p1-lib-0",
        ]);
        expect(state.players[0].hand).toHaveLength(0);
        expect(state.drawLookReplacements).toEqual([{ playerId: "p1", x: 2 }]);
        expect(state.priorityPlayerId).toBe("p1");
    });

    it("alone, the armed look replaces the draw with no order prompt", () => {
        const state = lampBoard(false);
        expect(state.pendingChoices).toHaveLength(1);
        expect(state.pendingChoices![0].kind).toBe("draw-look-keep");
        expect(state.drawLookReplacements).toBeUndefined();
    });

    it("the suspended pick survives a serialize round-trip and resumes", () => {
        const state = expandState(compactState(lampBoard()));
        answer(state, LAMP);
        expect(state.pendingChoices?.[0]?.kind).toBe("draw-look-keep");
        expect(state.drawLookReplacements).toBeUndefined();
        expect(state.players[0].graveyard).toHaveLength(0);
    });
});

describe("CR 121.2 — a pay choice inside an individual draw of a resized draw suspends at that draw", () => {
    // p1's +1 resizes p1's draw into two individual draws; p2's Zur's
    // Weirding replaces each of them (the +1 does not re-apply, CR 614.5),
    // so p2 is offered the pay choice once per individual draw.
    const ADD = `add|${ADD_ONE}-draw`;
    const opp = () => [permanent(zursWeirding().id, "p2", "zurs")];
    const own = () => [permanent(ADD_ONE, "p1", "add")];
    const p1 = (state: GameState) => state.players[0];
    const p2 = (state: GameState) => state.players[1];

    it("DSL draw Op: one pay choice per individual draw, each answer commits only its own draw", () => {
        let state = stackBoard(opp(), own());
        resolveTopOfStack(state);
        answer(state, ADD);
        expect(state.pendingChoices?.[0]?.kind).toBe("may-pay");
        expect(state.pendingChoices?.[0]?.playerId).toBe("p2");
        expect(p1(state).hand).toHaveLength(0);
        applyMayPaySubmit(state, { playerId: "p2", accept: false });
        // The first individual draw is drawn; the second asks again.
        expect(p1(state).hand.map((c) => c.id)).toEqual(["p1-lib-0"]);
        expect(state.pendingChoices).toHaveLength(1);
        expect(state.pendingChoices?.[0]?.kind).toBe("may-pay");
        expect(state.stack).toHaveLength(1);
        state = expandState(compactState(state));
        applyMayPaySubmit(state, { playerId: "p2", accept: true });
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(state.stack).toHaveLength(0);
        // The earlier individual draw is not re-committed on the resume.
        expect(p1(state).hand.map((c) => c.id)).toEqual(["p1-lib-0"]);
        expect(p1(state).graveyard.map((c) => c.id)).toContain("p1-lib-1");
        expect(p1(state).library).toHaveLength(3);
        expect(p2(state).life).toBe(18);
    });

    function drawStepBoard(): GameState {
        const state = makeState({
            turn: 2,
            phase: "UPKEEP",
            activePlayerId: "p1",
            priorityPlayerId: "p1",
            players: [
                makePlayer("p1", {
                    library: library("p1", 4),
                    battlefield: own(),
                }),
                makePlayer("p2", { battlefield: opp() }),
            ],
        });
        advancePhase(state); // → DRAW
        return state;
    }

    it("draw step: one pay choice per individual draw, then the priority window resumes", () => {
        let state = drawStepBoard();
        answer(state, ADD);
        expect(state.pendingChoices?.[0]?.kind).toBe("draw-replacement");
        expect(state.pendingChoices?.[0]?.cardInstanceId).toBe("p1-lib-0");
        finalizeDrawReplacementPay(state, false);
        expect(p1(state).hand.map((c) => c.id)).toEqual(["p1-lib-0"]);
        expect(state.pendingChoices).toHaveLength(1);
        expect(state.pendingChoices?.[0]?.kind).toBe("draw-replacement");
        expect(state.pendingChoices?.[0]?.cardInstanceId).toBe("p1-lib-1");
        expect(state.priorityPlayerId).toBe("p2");
        state = expandState(compactState(state));
        finalizeDrawReplacementPay(state, true);
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(p1(state).hand.map((c) => c.id)).toEqual(["p1-lib-0"]);
        expect(p1(state).graveyard.map((c) => c.id)).toEqual(["p1-lib-1"]);
        expect(p1(state).library).toHaveLength(2);
        expect(p2(state).life).toBe(18);
        expect(state.phase).toBe("DRAW");
        expect(state.priorityPlayerId).toBe("p1");
    });
});

describe("CR 614.1a / 614.6 — an armed next-draw look (Aladdin's Lamp) replaces any draw this turn", () => {
    // p1 armed a "look at the top 2" next-draw replacement this turn. The
    // look replaces the next card p1 would draw, wherever that draw comes
    // from: a resolving spell's draw, or one individual draw of a draw a
    // count replacement resized (CR 121.2 / 616.1f).
    const LAMP = "drawLookReplacements|0";
    const DOUBLE_ID = `double|${DOUBLE}-draw`;
    const p1 = (state: GameState) => state.players[0];

    function keep(state: GameState, cardId: string) {
        const head = state.pendingChoices![0];
        applyPendingChoiceSubmit(state, {
            playerId: head.playerId,
            stackItemId: head.stackItemId,
            step: head.step,
            choiceId: head.choiceId,
            cardInstanceIds: [cardId],
        });
    }

    function armedStackBoard(own: ReturnType<typeof permanent>[] = []) {
        const state = stackBoard([], own);
        state.players[0].drawnThisTurn = [];
        state.drawLookReplacements = [{ playerId: "p1", x: 2 }];
        return state;
    }

    it("a one-card draw spell: the keep prompt opens mid-resolution and the resolution finishes after the answer", () => {
        let state = armedStackBoard();
        resolveTopOfStack(state);
        const head = state.pendingChoices?.[0];
        expect(head?.kind).toBe("draw-look-keep");
        expect(head?.playerId).toBe("p1");
        expect(head?.stackItemId).toBe(state.stack[0]?.id);
        expect(head?.candidateIds).toEqual(["p1-lib-0", "p1-lib-1"]);
        // CR 614.5 — the look applied: the one-shot arming is spent.
        expect(state.drawLookReplacements).toBeUndefined();
        expect(p1(state).hand).toHaveLength(0);
        // The suspended resolution survives a serialize round-trip.
        state = expandState(compactState(state));
        keep(state, "p1-lib-1");
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(state.stack).toHaveLength(0);
        expect(p1(state).hand.map((c) => c.id)).toEqual(["p1-lib-1"]);
        // The other looked-at card went to the bottom; nothing else moved.
        const lib = p1(state).library.map((c) => c.id);
        expect(lib).toHaveLength(4);
        expect(lib[lib.length - 1]).toBe("p1-lib-0");
        expect(lib[0]).toBe("p1-lib-2");
    });

    it("a resized draw in a resolution: the count picked first, the look replaces the first individual draw only", () => {
        const state = armedStackBoard([permanent(DOUBLE, "p1", "double")]);
        resolveTopOfStack(state);
        expect(state.pendingChoices?.[0]?.kind).toBe("replacement-order");
        answer(state, DOUBLE_ID);
        expect(state.pendingChoices?.[0]?.kind).toBe("draw-look-keep");
        expect(state.drawLookReplacements).toBeUndefined();
        keep(state, "p1-lib-1");
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(state.stack).toHaveLength(0);
        // The kept card, then the second individual draw: the new top.
        expect(p1(state).hand.map((c) => c.id)).toEqual([
            "p1-lib-1",
            "p1-lib-2",
        ]);
    });

    function drawStepBoard(): GameState {
        const state = makeState({
            turn: 2,
            phase: "UPKEEP",
            activePlayerId: "p1",
            priorityPlayerId: "p1",
            players: [
                makePlayer("p1", {
                    library: library("p1", 5),
                    battlefield: [permanent(DOUBLE, "p1", "double")],
                }),
                makePlayer("p2"),
            ],
        });
        state.drawLookReplacements = [{ playerId: "p1", x: 2 }];
        advancePhase(state); // → DRAW
        return state;
    }

    it("draw step: the doubling picked first, the look still replaces one individual draw", () => {
        let state = drawStepBoard();
        const order = state.pendingChoices?.[0];
        expect(order?.kind).toBe("replacement-order");
        expect([...(order?.options?.map((o) => o.id) ?? [])].sort()).toEqual(
            [DOUBLE_ID, LAMP].sort()
        );
        answer(state, DOUBLE_ID);
        const head = state.pendingChoices?.[0];
        expect(head?.kind).toBe("draw-look-keep");
        expect(head?.candidateIds).toEqual(["p1-lib-0", "p1-lib-1"]);
        expect(state.drawLookReplacements).toBeUndefined();
        expect(p1(state).hand).toHaveLength(0);
        state = expandState(compactState(state));
        keep(state, "p1-lib-1");
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(p1(state).hand.map((c) => c.id)).toEqual([
            "p1-lib-1",
            "p1-lib-2",
        ]);
        expect(state.phase).toBe("DRAW");
        expect(state.priorityPlayerId).toBe("p1");
    });
});
