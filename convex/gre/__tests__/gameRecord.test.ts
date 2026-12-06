// The end-of-game record (`gre/gameRecord.ts`): both life totals turn by turn
// and the per-player counts, recorded by the engine at its choke points and
// shipped only once the game is over. Driven through the real seams — the
// game start (`createInitialGameState` → mulligan declarations), the turn
// walk (`passPriorityOnState`), `resolveTopOfStack`, `resolveCombatDamage`,
// `applyPlayLand`, `gainLifeEmitting` — and read back through the real
// serialization and the real public projection. Sizes and placement:
// `docs/research/end-of-game-data-io-2026-12-04.md`.

import { describe, expect, it } from "vitest";
import { getCardByName, getDefinition } from "../../cards";
import { makePlayer, makeState } from "../../cards/__tests__/setup.helper";
import type { ScenarioSpec } from "../../debugScenarioSpec";
import { projectPublicState } from "../../gameProjections";
import { resolveCombatDamage } from "../applyMove";
import { confirmAttackersOnState } from "../attackDeclaration";
import { refreshExpectedInput } from "../expectedInput";
import {
    GAME_RECORD_VALUE_LIMIT,
    LIFE_SERIES_MAX_TURNS,
    recordTurnLife,
} from "../gameRecord";
import { applyMulliganBottomChoice, recordDeclaration } from "../mulligan";
import { passPriorityOnState } from "../owedInputDeclines";
import { applyPlayLand } from "../playLand";
import { buildStateFromScenario } from "../scenarioBuilder";
import { compactState, expandState, splitCompactState } from "../serialize";
import { createInitialGameState, type PlayerInput } from "../setup";
import {
    dealDamageFromPermanentToPlayer,
    drawCard,
    gainLifeEmitting,
    getPlayer,
    resolveFight,
    resolveTopOfStack,
    type CardInstanceState,
    type GameState,
} from "../state";

function deckPlayer(id: string): PlayerInput {
    const forest = getCardByName("Forest");
    return {
        id,
        name: id,
        bgColor: "#000000",
        deck: {
            id: `deck-${id}`,
            name: "test",
            format: "freeform",
            cards: Array.from({ length: 40 }, () => ({
                cardId: forest.id,
                cardName: forest.name,
            })),
        },
    };
}

/** A real game start: both keep, the first turn begins (CR 103.5). */
function startedGame(): GameState {
    const state = createInitialGameState(
        [deckPlayer("p1"), deckPlayer("p2")],
        0x11684
    );
    recordDeclaration(state, "p1", "keep");
    recordDeclaration(state, "p2", "keep");
    // Hands well under the maximum hand size: the turn walk never stops on a
    // cleanup discard (CR 514.1).
    for (const p of state.players) p.hand = p.hand.slice(0, 2);
    return state;
}

/** One step of the turn walk: the active player declares no attackers
 *  (CR 508.1a), otherwise the priority holder passes (CR 117.4). */
function step(state: GameState): void {
    refreshExpectedInput(state);
    if (state.combat && !state.combat.confirmed) {
        confirmAttackersOnState(state, state.activePlayerId);
        return;
    }
    passPriorityOnState(state, state.priorityPlayerId);
}

/** Walk until global turn `turn` has begun. Hands stay under the maximum
 *  hand size, so no cleanup discard interrupts. */
function passUntilTurn(state: GameState, turn: number): void {
    for (let guard = 0; state.turn < turn; guard++) {
        if (guard > 500) throw new Error("the turn walk did not advance");
        step(state);
    }
}

/** Walk until the active player holds priority in `phase`. */
function passUntilPhase(state: GameState, phase: GameState["phase"]): void {
    for (let guard = 0; state.phase !== phase; guard++) {
        if (guard > 500) throw new Error(`never reached ${phase}`);
        step(state);
    }
}

function build(spec: ScenarioSpec): GameState {
    return buildStateFromScenario(
        makeState({ players: [makePlayer("p1"), makePlayer("p2")] }),
        spec
    );
}

function permanentNamed(
    state: GameState,
    name: string
): CardInstanceState | undefined {
    for (const p of state.players) {
        const card = p.battlefield.find(
            (c) => getDefinition(c.card.id as string)?.name === name
        );
        if (card) return card;
    }
    return undefined;
}

const counts = (state: GameState, playerId: string) =>
    getPlayer(state, playerId).gameCounts;

describe("end-of-game counts, recorded at the engine's choke points", () => {
    it("the opening hand and a mulligan redraw are not draws of the game; the first real draw is (CR 103.5 / CR 121.1)", () => {
        const state = createInitialGameState(
            [deckPlayer("p1"), deckPlayer("p2")],
            0x11684
        );
        recordDeclaration(state, "p1", "keep");
        recordDeclaration(state, "p2", "mull");
        recordDeclaration(state, "p2", "keep");
        const p2 = getPlayer(state, "p2");
        applyMulliganBottomChoice(state, [p2.hand[0].id]);
        expect(state.turn).toBe(1);
        expect(counts(state, "p1")).toBeUndefined();
        expect(counts(state, "p2")).toBeUndefined();

        drawCard(p2);
        expect(counts(state, "p2")?.cardsDrawn).toBe(1);
        expect(counts(state, "p1")).toBeUndefined();
    });

    it("the turn-based draw counts for the player who draws (CR 121.1)", () => {
        const state = startedGame();
        // The starting player skips the first draw (CR 103.8a); the other
        // draws in the draw step of turn 2.
        passUntilTurn(state, 3);
        expect(counts(state, "p1")?.cardsDrawn ?? 0).toBe(0);
        expect(counts(state, "p2")?.cardsDrawn).toBe(1);
    });

    it("a land played counts for its player (CR 305.1)", () => {
        const state = startedGame();
        passUntilPhase(state, "PRECOMBAT_MAIN");
        const p1 = getPlayer(state, "p1");
        applyPlayLand(state, p1, p1.hand[0].id);
        expect(p1.battlefield).toHaveLength(1);
        expect(counts(state, "p1")?.landsPlayed).toBe(1);
        expect(counts(state, "p2")).toBeUndefined();
    });

    it("noncombat damage counts for the source's controller, whatever the recipient (CR 120.1)", () => {
        const state = build({
            cards: [
                { name: "Grizzly Bears", owner: "opp", zone: "battlefield" },
            ],
            stack: [
                {
                    kind: "spell",
                    name: "Lightning Bolt",
                    controller: "me",
                    targets: [{ kind: "player", seat: "opp" }],
                },
                {
                    kind: "spell",
                    name: "Lightning Bolt",
                    controller: "me",
                    targets: [
                        {
                            kind: "permanent",
                            name: "Grizzly Bears",
                            seat: "opp",
                        },
                    ],
                },
            ],
        });
        resolveTopOfStack(state);
        resolveTopOfStack(state);
        expect(getPlayer(state, "p2").life).toBe(17);
        expect(counts(state, "p1")?.damageDealt).toBe(6);
        expect(counts(state, "p2")?.damageDealt ?? 0).toBe(0);
    });

    it("combat damage counts for each side, and the creature that died is lost by its controller (CR 120.1 / CR 700.4)", () => {
        const state = build({
            cards: [
                {
                    name: "Grizzly Bears",
                    owner: "me",
                    zone: "battlefield",
                    summoningSick: false,
                },
                {
                    name: "Hill Giant",
                    owner: "opp",
                    zone: "battlefield",
                    summoningSick: false,
                },
            ],
            phase: "DECLARE_BLOCKERS",
            combat: {
                attackers: ["Grizzly Bears"],
                confirmed: true,
                blockers: [{ blocker: "Hill Giant", blocking: [0] }],
                blockersConfirmed: true,
            },
        });
        resolveCombatDamage(state);
        expect(permanentNamed(state, "Grizzly Bears")).toBeUndefined();
        expect(counts(state, "p1")?.damageDealt).toBe(2);
        expect(counts(state, "p2")?.damageDealt).toBe(3);
        expect(counts(state, "p1")?.creaturesLost).toBe(1);
        expect(counts(state, "p2")?.creaturesLost ?? 0).toBe(0);
    });

    it("unblocked combat damage to the defending player counts for the attacker's controller (CR 120.1)", () => {
        const state = build({
            cards: [
                {
                    name: "Grizzly Bears",
                    owner: "me",
                    zone: "battlefield",
                    summoningSick: false,
                },
            ],
            phase: "DECLARE_BLOCKERS",
            combat: {
                attackers: ["Grizzly Bears"],
                confirmed: true,
                blockers: [],
                blockersConfirmed: true,
            },
        });
        resolveCombatDamage(state);
        expect(getPlayer(state, "p2").life).toBe(18);
        expect(counts(state, "p1")?.damageDealt).toBe(2);
    });

    it("damage a permanent deals outside combat counts for its controller: a fight, a source hitting a player (CR 120.1)", () => {
        const state = build({
            cards: [
                { name: "Grizzly Bears", owner: "me", zone: "battlefield" },
                { name: "Hill Giant", owner: "opp", zone: "battlefield" },
            ],
        });
        const bears = permanentNamed(state, "Grizzly Bears")!;
        const giant = permanentNamed(state, "Hill Giant")!;
        resolveFight(state, bears.id, giant.id);
        expect(counts(state, "p1")?.damageDealt).toBe(2);
        expect(counts(state, "p2")?.damageDealt).toBe(3);
        dealDamageFromPermanentToPlayer(state, giant, "p2", "p1", 4);
        expect(getPlayer(state, "p1").life).toBe(16);
        expect(counts(state, "p2")?.damageDealt).toBe(7);
    });

    it("a life gain replaced by draws counts the draws, not the gain (CR 121.1 / CR 614.1a)", () => {
        const state = build({
            cards: [
                { name: "Lich", owner: "me", zone: "battlefield" },
                { name: "Forest", owner: "me", zone: "library" },
                { name: "Forest", owner: "me", zone: "library" },
                { name: "Forest", owner: "me", zone: "library" },
            ],
        });
        gainLifeEmitting(state, "p1", 2);
        expect(getPlayer(state, "p1").hand).toHaveLength(2);
        expect(counts(state, "p1")?.cardsDrawn).toBe(2);
        expect(counts(state, "p1")?.lifeGained ?? 0).toBe(0);
    });

    it("life gained sums every gain event; a gain of 0 is none (CR 119.3 / CR 119.9)", () => {
        const state = build({ cards: [] });
        gainLifeEmitting(state, "p2", 4);
        gainLifeEmitting(state, "p2", 0);
        gainLifeEmitting(state, "p2", 1);
        expect(getPlayer(state, "p2").life).toBe(25);
        expect(counts(state, "p2")?.lifeGained).toBe(5);
        expect(counts(state, "p1")).toBeUndefined();
    });

    it("a count saturates at the record's value limit", () => {
        const state = build({ cards: [] });
        gainLifeEmitting(state, "p1", GAME_RECORD_VALUE_LIMIT);
        gainLifeEmitting(state, "p1", 7);
        expect(counts(state, "p1")?.lifeGained).toBe(GAME_RECORD_VALUE_LIMIT);
    });
});

describe("the life series, one entry per global turn", () => {
    it("entry 0 is the starting life totals; entry k the totals as turn k ends", () => {
        const state = startedGame();
        expect(state.lifeSeries).toEqual([20, 20]);

        passUntilPhase(state, "PRECOMBAT_MAIN");
        gainLifeEmitting(state, "p1", 3);
        passUntilTurn(state, 2);
        expect(state.lifeSeries).toEqual([20, 20, 23, 20]);

        getPlayer(state, "p2").life = 14;
        passUntilTurn(state, 3);
        getPlayer(state, "p1").life = 9;
        passUntilTurn(state, 4);
        expect(state.lifeSeries).toEqual([20, 20, 23, 20, 23, 14, 9, 14]);
    });

    it("a skipped turn is a global turn and records its own entry (CR 614.10)", () => {
        const state = startedGame();
        getPlayer(state, "p2").skipNextTurn = 1;
        passUntilTurn(state, 2);
        // Turn 2 was p2's, skipped: turn 3 is p1's again.
        expect(state.turn).toBe(3);
        expect(state.activePlayerId).toBe("p1");
        expect(state.lifeSeries).toEqual([20, 20, 20, 20, 20, 20]);
    });

    it("stops after the turn cap and clamps each value", () => {
        const state = makeState({
            players: [makePlayer("p1"), makePlayer("p2")],
        });
        state.turn = LIFE_SERIES_MAX_TURNS;
        state.lifeSeries = Array.from(
            { length: LIFE_SERIES_MAX_TURNS * 2 },
            () => 20
        );
        state.players[0].life = 5_000_000;
        state.players[1].life = -5_000_000;
        recordTurnLife(state);
        expect(state.lifeSeries.slice(-2)).toEqual([
            GAME_RECORD_VALUE_LIMIT,
            -GAME_RECORD_VALUE_LIMIT,
        ]);
        state.turn += 1;
        recordTurnLife(state);
        expect(state.lifeSeries).toHaveLength((LIFE_SERIES_MAX_TURNS + 1) * 2);
    });

    it("records a turn once, however often its end is reached", () => {
        const state = startedGame();
        recordTurnLife(state);
        recordTurnLife(state);
        expect(state.lifeSeries).toEqual([20, 20, 20, 20]);
    });

    it("records nothing for a game whose first turn it did not see begin", () => {
        const state = build({ cards: [], turn: 5 });
        expect(state.lifeSeries).toBeUndefined();
        recordTurnLife(state);
        expect(state.lifeSeries).toBeUndefined();
        const turnOne = build({ cards: [], life: { me: 7, opp: 12 } });
        expect(turnOne.lifeSeries).toEqual([7, 12]);
    });
});

/** A game at turn 3 with both records non-empty. */
function recordedGame(): GameState {
    const state = startedGame();
    passUntilPhase(state, "PRECOMBAT_MAIN");
    const p1 = getPlayer(state, "p1");
    applyPlayLand(state, p1, p1.hand[0].id);
    gainLifeEmitting(state, "p1", 2);
    passUntilTurn(state, 3);
    return state;
}

describe("the record survives save and load", () => {
    it("the single-row document round-trips both records", () => {
        const state = recordedGame();
        expect(state.lifeSeries).toHaveLength(6);
        const reloaded = expandState(compactState(state));
        expect(reloaded.lifeSeries).toEqual(state.lifeSeries);
        expect(getPlayer(reloaded, "p1").gameCounts).toEqual(
            getPlayer(state, "p1").gameCounts
        );
        expect(getPlayer(reloaded, "p2").gameCounts).toEqual(
            getPlayer(state, "p2").gameCounts
        );
    });

    it("the split document keeps the series off the hot row, in its own part", () => {
        const state = recordedGame();
        const { hot, libraries, outsideGame, cardIds, lifeSeries } =
            splitCompactState(state);
        expect(hot.lifeSeries).toBeUndefined();
        expect(lifeSeries).toEqual(state.lifeSeries);
        const reloaded = expandState(hot, libraries, {
            cardIds,
            outsideGame,
            lifeSeries,
        });
        expect(reloaded).toEqual(expandState(compactState(state)));
    });
});

describe("the record stays within the I/O analysis's bound", () => {
    it("the counts of both seats take at most 128 bytes of the hot row, every value at its limit", () => {
        const state = makeState({
            players: [makePlayer("p1"), makePlayer("p2")],
        });
        const atLimit = {
            cardsDrawn: GAME_RECORD_VALUE_LIMIT,
            landsPlayed: GAME_RECORD_VALUE_LIMIT,
            damageDealt: GAME_RECORD_VALUE_LIMIT,
            lifeGained: GAME_RECORD_VALUE_LIMIT,
            creaturesLost: GAME_RECORD_VALUE_LIMIT,
        };
        for (const p of state.players) p.gameCounts = { ...atLimit };
        const { hot } = splitCompactState(state);
        const bytes = (hot.players as Record<string, unknown>[])
            .map((p) => `"gameCounts":${JSON.stringify(p.gameCounts)},`)
            .join("").length;
        expect(bytes).toBeGreaterThan(0);
        expect(bytes).toBeLessThanOrEqual(128);
    });

    it("the series takes at most 3.3 KB, at the turn cap with every value at the clamp", () => {
        const state = makeState({
            players: [makePlayer("p1"), makePlayer("p2")],
        });
        state.lifeSeries = [-GAME_RECORD_VALUE_LIMIT, -GAME_RECORD_VALUE_LIMIT];
        state.players[0].life = -9_000_000;
        state.players[1].life = -9_000_000;
        for (state.turn = 1; state.turn <= 250; state.turn++) {
            recordTurnLife(state);
        }
        const { lifeSeries } = splitCompactState(state);
        expect(lifeSeries).toHaveLength((LIFE_SERIES_MAX_TURNS + 1) * 2);
        expect(JSON.stringify(lifeSeries).length).toBeLessThanOrEqual(3300);
    });
});

describe("the record crosses the wire only once the game is over (real projection)", () => {
    it("absent while the game runs", () => {
        const state = recordedGame();
        const view = projectPublicState(state, 1, "p1");
        expect(view.lifeSeries).toBeUndefined();
        for (const p of view.players) expect(p.gameCounts).toBeUndefined();
    });

    it("present, for every seat's view, once the game is over", () => {
        const state = recordedGame();
        state.gameOver = { winnerId: "p1", loserId: "p2", reason: "concede" };
        for (const viewer of ["p1", "p2"]) {
            const view = projectPublicState(state, 1, viewer);
            expect(view.lifeSeries).toEqual(state.lifeSeries);
            expect(view.players[0].gameCounts).toEqual({
                cardsDrawn: 0,
                landsPlayed: 1,
                damageDealt: 0,
                lifeGained: 2,
                creaturesLost: 0,
            });
            expect(view.players[1].gameCounts?.cardsDrawn).toBe(1);
        }
    });
});
