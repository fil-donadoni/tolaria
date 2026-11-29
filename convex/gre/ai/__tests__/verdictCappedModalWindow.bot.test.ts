// A capped modal window, lowered (issue #10981).
//
// A "choose two" card shares its per-card `MAX_COMBINATIONS` window between
// its mode combinations (`modeCombinationBudget`), and a combination past its
// share is cut. The cut used to keep whichever moves the board walk reached
// first, and that walk follows absolute `players[]` index and zone position,
// which differ between a live game and that game rebuilt from its
// `ScenarioSpec`: the lowering rebuilds the Bot as `players[0]`, while live it
// can sit second. Both boards offered the same legal moves and kept different
// subsets of them, so `different-decision` refused a board captured perfectly.
//
// The fixture is the reported shape: Kozilek's Command (choose two of four
// modes) with X ≤ 1, a player target and a graveyard-card target, the Bot
// seated second on the live board.

import { describe, expect, it } from "vitest";
import {
    buildSetupFreeVerdictState,
    candidateMoves,
} from "../verdicts/candidates";
import { lowerDecision } from "../verdicts/lowering";
import { describeMove } from "../../describeMove";
import { canonicalMoveKey } from "../../canonicalMoveKey";
import {
    enumerateMoves,
    type ModeCombinationTruncation,
    type Move,
} from "../../moves";
import type { GameState } from "../../state";
import type { ScenarioSpec } from "../../../debugScenarioSpec";

const COMMAND = "Kozilek's Command";

/** Kozilek's Command in hand over `wastes` Wastes, with enough players,
 *  one-drops and graveyard cards that a combination can overflow its share. */
function commandBoard(wastes: number, graveyard: number): ScenarioSpec {
    const cards: ScenarioSpec["cards"] = [
        { name: COMMAND, owner: "me", zone: "hand" },
        { name: "Wastes", owner: "me", zone: "battlefield", count: wastes },
        {
            name: "Savannah Lions",
            owner: "opp",
            zone: "battlefield",
            count: 2,
        },
        { name: "Tide Shaper", owner: "me", zone: "battlefield" },
        { name: "Hill Giant", owner: "me", zone: "battlefield" },
    ];
    const graveyardCards: ScenarioSpec["cards"] = [
        { name: "Lightning Bolt", owner: "opp", zone: "graveyard" },
        { name: "Giant Growth", owner: "me", zone: "graveyard" },
        { name: "Dark Ritual", owner: "me", zone: "graveyard" },
        { name: "Shock", owner: "opp", zone: "graveyard" },
    ];
    return {
        cards: cards.concat(graveyardCards.slice(0, graveyard)),
        phase: "PRECOMBAT_MAIN",
        turn: 3,
        landCount: 0,
        libraryCount: 20,
    };
}

/** The live board as the Bot met it: seated SECOND, every zone in the
 *  opposite order from the one the rebuild lays out. */
function seatedSecond(spec: ScenarioSpec): { live: GameState; botId: string } {
    const live = buildSetupFreeVerdictState(spec);
    const botId = live.players[0].id;
    live.players.reverse();
    for (const player of live.players) {
        player.battlefield.reverse();
        player.graveyard.reverse();
        player.hand.reverse();
    }
    return { live, botId };
}

function commandCasts(
    state: GameState,
    botId: string,
    onTruncated?: (t: ModeCombinationTruncation) => void
): Move[] {
    return enumerateMoves(state, botId, { onTruncated }).filter(
        (move) => move.kind === "cast-spell" && move.chosenModeIds !== undefined
    );
}

const canonicalKeys = (moves: Move[], state: GameState, botId: string) =>
    moves.map((move) => canonicalMoveKey(move, state, botId)).sort();

describe("a capped mode-combination window keeps the same moves on two builds (issue #10981)", () => {
    it("the board overflows the choose-two share — the premise of every test below", () => {
        const state = buildSetupFreeVerdictState(commandBoard(3, 4));
        const cuts: ModeCombinationTruncation[] = [];
        commandCasts(state, state.players[0].id, (t) => cuts.push(t));
        expect(cuts.length).toBeGreaterThan(0);
        expect(cuts.every((cut) => cut.cardName === COMMAND)).toBe(true);
    });

    it("a seat-swapped, zone-reversed board keeps the same capped set under canonicalMoveKey", () => {
        const spec = commandBoard(3, 4);
        const first = buildSetupFreeVerdictState(spec);
        const firstBot = first.players[0].id;
        const { live, botId } = seatedSecond(spec);

        expect(canonicalKeys(commandCasts(live, botId), live, botId)).toEqual(
            canonicalKeys(commandCasts(first, firstBot), first, firstBot)
        );
    });

    it("lowers the Bot's decision on that board, and every pick resolves to a rebuilt candidate", () => {
        const { live, botId } = seatedSecond(commandBoard(3, 4));
        const casts = candidateMoves(live, botId).filter(
            (move) => move.kind === "cast-spell"
        );
        expect(casts.length).toBeGreaterThan(10);

        for (const cast of casts) {
            const chosen = describeMove(cast, live);
            const outcome = lowerDecision(live, botId, chosen);
            if (!outcome.ok) throw new Error(`${chosen}: ${outcome.error}`);
            const { candidates, botPickIndex } = outcome.lowered;
            expect(candidates[botPickIndex]).toBeDefined();
        }
    });

    it("a window within its share is not cut and keeps every move", () => {
        // X is 0 with two Wastes: spawn + scry-draw is 2 × 2 player pairs, and
        // each "exile up to 0 cards" pair is one empty target set per player.
        const spec = commandBoard(2, 4);
        const state = buildSetupFreeVerdictState(spec);
        const cuts: ModeCombinationTruncation[] = [];
        const casts = commandCasts(state, state.players[0].id, (t) =>
            cuts.push(t)
        );
        expect(cuts).toEqual([]);
        const perCombination = new Map<string, number>();
        for (const move of casts) {
            if (move.kind !== "cast-spell") continue;
            const key = (move.chosenModeIds ?? []).join("+");
            perCombination.set(key, (perCombination.get(key) ?? 0) + 1);
        }
        expect(Object.fromEntries(perCombination)).toEqual({
            "spawn+scry-draw": 4,
            "spawn+exile-graveyards": 2,
            "scry-draw+exile-graveyards": 2,
        });

        const { live, botId } = seatedSecond(spec);
        expect(canonicalKeys(commandCasts(live, botId), live, botId)).toEqual(
            canonicalKeys(casts, state, state.players[0].id)
        );
    });
});

describe("a cut window whose lists still differ names the cut (issue #10981)", () => {
    it("refuses as truncated-window, naming the card and its mode combination", () => {
        // Two Bears (mana value 2) make exile-creature legal only at X = 2,
        // where "exile up to two cards" picks one card from EACH graveyard: a
        // set whose array order follows the seat walk, which the canonical key
        // keeps as semantic, so that uncut window lists differ on the two
        // builds. Meanwhile spawn + scry-draw (three X values × four player
        // pairs) is cut. Lists that differ beside a cut window are refused
        // with the cut named, not as a lowering that lost a fact.
        const { live, botId } = seatedSecond({
            cards: [
                { name: COMMAND, owner: "me", zone: "hand" },
                { name: "Wastes", owner: "me", zone: "battlefield", count: 4 },
                {
                    name: "Grizzly Bears",
                    owner: "opp",
                    zone: "battlefield",
                    count: 2,
                },
                { name: "Lightning Bolt", owner: "opp", zone: "graveyard" },
                { name: "Giant Growth", owner: "me", zone: "graveyard" },
            ],
            phase: "PRECOMBAT_MAIN",
            turn: 3,
            landCount: 0,
            libraryCount: 20,
        });
        const pass = candidateMoves(live, botId).find(
            (move) => move.kind === "pass"
        );
        expect(pass).toBeDefined();

        const outcome = lowerDecision(live, botId, describeMove(pass!, live));

        expect(outcome.ok).toBe(false);
        if (outcome.ok) return;
        expect(outcome.kind).toBe("truncated-window");
        expect(outcome.error).toContain(`${COMMAND} [`);
        expect(outcome.error).toMatch(/kept 10, cut \d+ in play/);
        expect(outcome.error).not.toContain("offers a different decision");
        // The position is still carried, so the refusal can be rebuilt.
        expect(outcome.spec?.cards.some((c) => c.name === COMMAND)).toBe(true);
    });
});
