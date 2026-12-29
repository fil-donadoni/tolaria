// CR 702.52 — Dredge on the draw seam. A `dredge N` card in the drawing
// player's own graveyard is an OPTIONAL draw replacement ("you may instead
// mill N cards and return this card from your graveyard to your hand", CR
// 702.52a), offered on the CR 616.1 replacement-order pick beside the
// battlefield's draw replacements. With only optional replacements left the
// pick also offers "Draw normally" (CR 616.1e).
// keyword is shipped by Life from the Loam; these tests use a test-registered fixture.
import { beforeAll, describe, expect, it } from "vitest";
import { registerTokenDefinition } from "../../cards";
import type { CardDefinition, EffectOp } from "../../cards/types";
import {
    MECHANICS_REGISTRY,
    isNamedMechanic,
} from "../../cards/mechanicsRegistry";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { hullbreacher } from "../../cards/sets/cmr/blue.cards";
import { quantumRiddler } from "../../cards/sets/eoe/blue.cards";
import { projectPublicState } from "../../gameProjections";
import { advancePhase } from "../phases";
import { applyReplacementOrderSubmit } from "../pendingChoiceSubmit";
import { DRAW_NORMALLY_OPTION_ID } from "../replacements";
import { compactState, expandState } from "../serialize";
import {
    commitDrawPlan,
    planDrawStep,
    resolveTopOfStack,
    type GameState,
} from "../state";

/** Grizzly Bears — filler for libraries. */
const BEARS = "ce2d603a-3231-4a8c-bf39-1617586ea870";
const DREDGE_3 = "test-702-52-dredge-three";
const DREDGE_2 = "test-702-52-dredge-two";
const DRAW_ONE = "test-702-52-draw-one";
const DRAW_TWO = "test-702-52-draw-two";

function dredger(id: string, n: number): CardDefinition {
    return {
        id,
        name: id,
        rarity: "common",
        manaCost: { G: 1 },
        types: ["Sorcery"],
        staticAbilities: [`dredge ${n}`],
    };
}

function drawSpell(id: string, count: number): CardDefinition {
    return {
        id,
        name: id,
        rarity: "common",
        manaCost: { U: 1 },
        types: ["Sorcery"],
        effects: [{ op: "draw", player: "controller", count } as EffectOp],
    };
}

beforeAll(() => {
    registerTokenDefinition(dredger(DREDGE_3, 3));
    registerTokenDefinition(dredger(DREDGE_2, 2));
    registerTokenDefinition(drawSpell(DRAW_ONE, 1));
    registerTokenDefinition(drawSpell(DRAW_TWO, 2));
});

function library(owner: string, n: number) {
    return Array.from({ length: n }, (_, i) =>
        makeInstance(BEARS, {
            id: `${owner}-lib-${i}`,
            ownerId: owner,
            zone: "library",
        })
    );
}

function inGraveyard(cardId: string, owner: string, id: string) {
    return makeInstance(cardId, {
        id,
        ownerId: owner,
        controllerId: owner,
        zone: "graveyard",
    });
}

function permanent(cardId: string, controller: string, id: string) {
    return makeInstance(cardId, {
        id,
        controllerId: controller,
        ownerId: controller,
        zone: "battlefield",
    });
}

/** p1 (active) resolves `spell`; `p1Graveyard` / `p2Graveyard` hold the
 *  dredge cards. */
function stackBoard(opts: {
    spell?: string;
    libraryCount?: number;
    p1Graveyard?: ReturnType<typeof inGraveyard>[];
    p2Graveyard?: ReturnType<typeof inGraveyard>[];
    p1Battlefield?: ReturnType<typeof permanent>[];
    p2Battlefield?: ReturnType<typeof permanent>[];
}): GameState {
    const state = makeState({
        players: [
            makePlayer("p1", {
                library: library("p1", opts.libraryCount ?? 5),
                graveyard: opts.p1Graveyard ?? [],
                battlefield: opts.p1Battlefield ?? [],
            }),
            makePlayer("p2", {
                library: library("p2", 5),
                graveyard: opts.p2Graveyard ?? [],
                battlefield: opts.p2Battlefield ?? [],
            }),
        ],
        activePlayerId: "p1",
        priorityPlayerId: "p1",
    });
    pushSpell(state, opts.spell ?? DRAW_ONE, "p1");
    return state;
}

function answer(state: GameState, optionId: string) {
    applyReplacementOrderSubmit(state, {
        playerId: state.pendingChoices![0].playerId,
        optionId,
    });
}

const ids = (cards: readonly { id: string }[]) => cards.map((c) => c.id);
/** p1's graveyard without the resolved draw spell itself. */
const graveyardIds = (state: GameState) =>
    ids(state.players[0].graveyard).filter((id) => !id.startsWith("inst-"));
const optionIds = (state: GameState) =>
    state.pendingChoices?.[0]?.options?.map((o) => o.id);
const DREDGE_A = "gy-a|dredge";
const DREDGE_B = "gy-b|dredge";

describe("CR 702.52a — a lone dredger is offered on a DSL draw, with Draw normally", () => {
    const board = () =>
        stackBoard({ p1Graveyard: [inGraveyard(DREDGE_3, "p1", "gy-a")] });

    it("suspends the resolution on the drawing player's pick before anything runs", () => {
        const state = board();
        expect(resolveTopOfStack(state)).toBeNull();
        const head = state.pendingChoices?.[0];
        expect(head?.kind).toBe("replacement-order");
        expect(head?.playerId).toBe("p1");
        expect(head?.options).toEqual([
            {
                id: DREDGE_A,
                label: `${DREDGE_3}: Dredge 3 (If you would draw a card, you may mill 3 cards instead. If you do, return this card from your graveyard to your hand.)`,
                sourceInstanceId: "gy-a",
                sourceZone: "graveyard",
                dredge: 3,
            },
            {
                id: DRAW_NORMALLY_OPTION_ID,
                label: "Draw normally",
                declinesReplacement: true,
            },
        ]);
        expect(state.players[0].hand).toHaveLength(0);
        expect(state.players[0].library).toHaveLength(5);
    });

    it("dredging mills three, returns the card to hand and draws nothing", () => {
        const state = board();
        resolveTopOfStack(state);
        answer(state, DREDGE_A);
        expect(state.stack).toHaveLength(0);
        expect(ids(state.players[0].hand)).toEqual(["gy-a"]);
        expect(graveyardIds(state)).toEqual([
            "p1-lib-0",
            "p1-lib-1",
            "p1-lib-2",
        ]);
        expect(state.players[0].library).toHaveLength(2);
        // CR 702.52a — not a draw: the turn's draw tally is untouched.
        expect(state.players[0].drawnThisTurn ?? []).toEqual([]);
        expect(state.players[0].hasDrawnFromEmpty).toBeFalsy();
    });

    it("Draw normally draws the top card and leaves the dredger in the graveyard", () => {
        const state = board();
        resolveTopOfStack(state);
        answer(state, DRAW_NORMALLY_OPTION_ID);
        expect(state.stack).toHaveLength(0);
        expect(ids(state.players[0].hand)).toEqual(["p1-lib-0"]);
        expect(graveyardIds(state)).toEqual(["gy-a"]);
    });
});

describe("CR 702.52b — the library must hold at least N cards", () => {
    it("library = N: offered", () => {
        const state = stackBoard({
            libraryCount: 3,
            p1Graveyard: [inGraveyard(DREDGE_3, "p1", "gy-a")],
        });
        resolveTopOfStack(state);
        expect(optionIds(state)).toEqual([DREDGE_A, DRAW_NORMALLY_OPTION_ID]);
        answer(state, DREDGE_A);
        expect(state.players[0].library).toHaveLength(0);
        expect(ids(state.players[0].hand)).toEqual(["gy-a"]);
    });

    it("library = N − 1: not offered, the draw just happens", () => {
        const state = stackBoard({
            libraryCount: 2,
            p1Graveyard: [inGraveyard(DREDGE_3, "p1", "gy-a")],
        });
        expect(resolveTopOfStack(state)).not.toBeNull();
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(ids(state.players[0].hand)).toEqual(["p1-lib-0"]);
    });
});

describe("CR 702.52a — only the drawing player's own graveyard dredges", () => {
    it("an opponent's graveyard dredger is never offered", () => {
        const state = stackBoard({
            p2Graveyard: [inGraveyard(DREDGE_3, "p2", "gy-opp")],
        });
        expect(resolveTopOfStack(state)).not.toBeNull();
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(ids(state.players[0].hand)).toEqual(["p1-lib-0"]);
        expect(ids(state.players[1].graveyard)).toEqual(["gy-opp"]);
    });
});

describe("CR 616.1e — two dredgers are two options", () => {
    const board = () =>
        stackBoard({
            p1Graveyard: [
                inGraveyard(DREDGE_3, "p1", "gy-a"),
                inGraveyard(DREDGE_2, "p1", "gy-b"),
            ],
        });

    it("offers each, then Draw normally", () => {
        const state = board();
        resolveTopOfStack(state);
        expect(optionIds(state)).toEqual([
            DREDGE_A,
            DREDGE_B,
            DRAW_NORMALLY_OPTION_ID,
        ]);
    });

    it.each([
        [DREDGE_A, "gy-a", 3, "gy-b"],
        [DREDGE_B, "gy-b", 2, "gy-a"],
    ])("%s returns its own card", (option, returned, milled, stays) => {
        const state = board();
        resolveTopOfStack(state);
        answer(state, option);
        expect(ids(state.players[0].hand)).toEqual([returned]);
        expect(ids(state.players[0].graveyard)).toContain(stays);
        expect(state.players[0].library).toHaveLength(5 - milled);
    });
});

describe("CR 614.11a / 121.2 — inside a multi-card draw each draw is offered dredge", () => {
    it("draw two, one dredger: dredge the first; the second draw has no dredger left", () => {
        const state = stackBoard({
            spell: DRAW_TWO,
            p1Graveyard: [inGraveyard(DREDGE_3, "p1", "gy-a")],
        });
        resolveTopOfStack(state);
        expect(optionIds(state)).toEqual([DREDGE_A, DRAW_NORMALLY_OPTION_ID]);
        answer(state, DREDGE_A);
        // Any further pick is about the second draw; answer it whichever way
        // the drawing player is asked, until the resolution completes.
        while ((state.pendingChoices?.length ?? 0) > 0) {
            expect(optionIds(state)).toContain(DRAW_NORMALLY_OPTION_ID);
            answer(state, DRAW_NORMALLY_OPTION_ID);
        }
        expect(state.stack).toHaveLength(0);
        // Mill 3, the dredger back, then the second draw takes the new top.
        expect(ids(state.players[0].hand)).toEqual(["gy-a", "p1-lib-3"]);
        expect(state.players[0].library).toHaveLength(1);
    });

    it("draw two, two dredgers: the second draw is asked again, offering only the one still in the graveyard", () => {
        const state = stackBoard({
            spell: DRAW_TWO,
            p1Graveyard: [
                inGraveyard(DREDGE_3, "p1", "gy-a"),
                inGraveyard(DREDGE_2, "p1", "gy-b"),
            ],
        });
        resolveTopOfStack(state);
        answer(state, DREDGE_A);
        const asked: (string[] | undefined)[] = [];
        while ((state.pendingChoices?.length ?? 0) > 0) {
            asked.push(optionIds(state));
            const offered = optionIds(state) ?? [];
            answer(state, offered.includes(DREDGE_B) ? DREDGE_B : offered[0]);
        }
        // The last prompt was the second draw's, asked after the first was
        // dredged: gy-a is in hand by then, so only gy-b is offered.
        expect(asked[asked.length - 1]).toEqual([
            DREDGE_B,
            DRAW_NORMALLY_OPTION_ID,
        ]);
        expect(state.stack).toHaveLength(0);
        expect(ids(state.players[0].hand).sort()).toEqual(["gy-a", "gy-b"]);
        // 3 + 2 milled, nothing drawn.
        expect(state.players[0].library).toHaveLength(0);
        expect(state.players[0].drawnThisTurn ?? []).toEqual([]);
    });
});

describe("CR 616.1 — dredge beside a mandatory replacement", () => {
    it("Hullbreacher: dredge is choosable, Draw normally is not offered, and dredging makes no Treasure", () => {
        const state = stackBoard({
            p1Graveyard: [inGraveyard(DREDGE_3, "p1", "gy-a")],
            p2Battlefield: [permanent(hullbreacher().id, "p2", "hb")],
        });
        resolveTopOfStack(state);
        // The drawing player's own replacement seats first.
        expect(optionIds(state)).toEqual([DREDGE_A, "hb|hullbreacher-draw"]);
        answer(state, DREDGE_A);
        expect(state.stack).toHaveLength(0);
        expect(ids(state.players[0].hand)).toEqual(["gy-a"]);
        expect(state.players[1].battlefield.filter((c) => c.isToken)).toEqual(
            []
        );
    });

    it("Quantum Riddler's +1 first: each resulting draw is asked again and the +1 does not re-apply (CR 614.5)", () => {
        const state = stackBoard({
            p1Graveyard: [inGraveyard(DREDGE_3, "p1", "gy-a")],
            p1Battlefield: [permanent(quantumRiddler().id, "p1", "qr")],
        });
        resolveTopOfStack(state);
        const riddler = "qr|quantum-riddler-draw";
        expect(optionIds(state)).toEqual([riddler, DREDGE_A]);
        answer(state, riddler);
        // The first individual draw: the +1 is spent, dredge or draw.
        expect(optionIds(state)).toEqual([DREDGE_A, DRAW_NORMALLY_OPTION_ID]);
        answer(state, DREDGE_A);
        while ((state.pendingChoices?.length ?? 0) > 0) {
            expect(optionIds(state)).not.toContain(riddler);
            answer(state, DRAW_NORMALLY_OPTION_ID);
        }
        expect(state.stack).toHaveLength(0);
        // Two individual draws: one dredged, one drawn — never a third.
        expect(ids(state.players[0].hand)).toEqual(["gy-a", "p1-lib-3"]);
    });
});

describe("CR 702.52a — the draw step's turn-based draw offers dredge", () => {
    function drawStepBoard(): GameState {
        const state = makeState({
            turn: 2,
            phase: "UPKEEP",
            activePlayerId: "p1",
            priorityPlayerId: "p1",
            players: [
                makePlayer("p1", {
                    library: library("p1", 5),
                    graveyard: [inGraveyard(DREDGE_3, "p1", "gy-a")],
                }),
                makePlayer("p2", { library: library("p2", 5) }),
            ],
        });
        advancePhase(state); // → DRAW
        return state;
    }

    it("suspends the step on the pick, and dredging resumes it with the card in hand", () => {
        const state = drawStepBoard();
        expect(state.phase).toBe("DRAW");
        const head = state.pendingChoices?.[0];
        expect(head?.kind).toBe("replacement-order");
        expect(head?.replacementOrder?.resume).toBe("draw-step");
        expect(optionIds(state)).toEqual([DREDGE_A, DRAW_NORMALLY_OPTION_ID]);
        answer(state, DREDGE_A);
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(ids(state.players[0].hand)).toEqual(["gy-a"]);
        expect(state.players[0].library).toHaveLength(2);
        expect(state.players[0].drawnThisTurn ?? []).toEqual([]);
        expect(state.priorityPlayerId).toBe("p1");
    });
});

describe("CR 702.52a — nobody chose it: an optional replacement never applies by default", () => {
    it("a draw outside a decision session (no one is asked) draws normally", () => {
        const state = makeState({
            players: [
                makePlayer("p1", {
                    library: library("p1", 5),
                    graveyard: [inGraveyard(DREDGE_3, "p1", "gy-a")],
                }),
                makePlayer("p2", {}),
            ],
            activePlayerId: "p1",
            priorityPlayerId: "p1",
        });
        expect(planDrawStep(state, "p1", 1, false)).toEqual({
            kind: "normal",
            count: 1,
        });
    });
});

describe("CR 702.52a — the dredge commit", () => {
    function commitBoard(): GameState {
        return makeState({
            players: [
                makePlayer("p1", {
                    library: library("p1", 5),
                    graveyard: [inGraveyard(DREDGE_3, "p1", "gy-a")],
                }),
                makePlayer("p2", {}),
            ],
            activePlayerId: "p1",
            priorityPlayerId: "p1",
        });
    }

    it("mills through the single mill choke point: a CARD_MILLED each, no CARD_DRAWN", () => {
        const state = commitBoard();
        state.pendingEvents = [];
        const drawn = commitDrawPlan(
            state,
            "p1",
            { kind: "dredge", sourceId: "gy-a", mill: 3 },
            { isTurnBasedDrawStepDraw: false }
        );
        expect(drawn).toBe(0);
        const types = (state.pendingEvents ?? []).map((e) => e.type);
        expect(types.filter((t) => t === "CARD_MILLED")).toHaveLength(3);
        expect(types).not.toContain("CARD_DRAWN");
        expect(ids(state.players[0].hand)).toEqual(["gy-a"]);
        expect(state.players[0].drawnThisTurn ?? []).toEqual([]);
    });

    it("honours a graveyard-bound exile redirect on the milled cards", () => {
        const state = commitBoard();
        state.graveyardBoundRedirectThisTurn = [{ ownerId: "p1" }];
        commitDrawPlan(
            state,
            "p1",
            { kind: "dredge", sourceId: "gy-a", mill: 3 },
            { isTurnBasedDrawStepDraw: false }
        );
        expect(ids(state.players[0].exile)).toEqual([
            "p1-lib-0",
            "p1-lib-1",
            "p1-lib-2",
        ]);
        expect(state.players[0].graveyard).toHaveLength(0);
        expect(ids(state.players[0].hand)).toEqual(["gy-a"]);
    });
});

describe("dredge options on the wire and through persistence", () => {
    function pending(): GameState {
        const state = stackBoard({
            p1Graveyard: [inGraveyard(DREDGE_3, "p1", "gy-a")],
        });
        resolveTopOfStack(state);
        return state;
    }

    it("survives a serialize round trip with the pick pending", () => {
        const state = pending();
        const restored = expandState(compactState(state));
        expect(restored.pendingChoices).toEqual(state.pendingChoices);
        answer(restored, DREDGE_A);
        expect(ids(restored.players[0].hand)).toEqual(["gy-a"]);
    });

    it("the chooser's projection carries the dredge card, zone and N; the opponent's carries no options", () => {
        const state = pending();
        const mine = projectPublicState(state, 1, "p1").pendingChoices?.[0];
        expect(mine?.options?.[0]).toMatchObject({
            id: DREDGE_A,
            sourceInstanceId: "gy-a",
            sourceZone: "graveyard",
            dredge: 3,
        });
        expect(mine?.options?.[1]).toMatchObject({
            id: DRAW_NORMALLY_OPTION_ID,
            declinesReplacement: true,
        });
        const theirs = projectPublicState(state, 1, "p2").pendingChoices?.[0];
        expect(theirs?.kind).toBe("replacement-order");
        expect(theirs?.options).toBeUndefined();
    });
});

describe("Mechanics Registry — dredge N (CR 702.52)", () => {
    it("`dredge 3` binds to the Dredge row, which is implemented", () => {
        expect(isNamedMechanic("dredge 3")).toBe(true);
        const row = MECHANICS_REGISTRY.find((r) =>
            r.bindingPattern?.test("dredge 3")
        );
        expect(row?.id).toBe("dredge");
        expect(row?.status).toBe("implemented");
    });
});
