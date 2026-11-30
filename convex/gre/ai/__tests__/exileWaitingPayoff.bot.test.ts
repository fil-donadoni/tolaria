// Issue #9728 — a card waiting in exile on its own counter-paced upkeep
// trigger (CR 113.6b, `zone: "exile"`), read by the dominance probe and the
// leaf evaluator (`ai/exileWaitingPayoff.ts`).

import { describe, expect, it } from "vitest";
import type { ScenarioCard } from "../../../debugScenarioSpec";
import { enumerateMoves } from "../../moves";
import { evaluate } from "../../evaluate";
import type { CardInstanceState, GameState } from "../../state";
import { tryGetDefinition } from "../../../cards";
import { buildBladeState } from "../blade/runner";
import type { BladeScenario } from "../blade/types";
import { exileWaitingReturns } from "../exileWaitingPayoff";

const EVE = "All Hallow's Eve";

/** A card instance carries its definition id, never its name. */
function nameOf(card: CardInstanceState): string | undefined {
    return tryGetDefinition(String(card.card.id ?? ""))?.name;
}

function board(cards: ScenarioCard[], scream = 2): GameState {
    const state = buildBladeState({
        label: "exile-waiting payoff",
        spec: {
            phase: "PRECOMBAT_MAIN",
            turn: 5,
            landCount: 0,
            libraryCount: 20,
            cards: [
                { name: "Swamp", owner: "me", zone: "battlefield", count: 4 },
                ...cards,
            ],
        },
        bot: "me",
        budget: { iterations: 1 },
        tier: "must",
        expect: { moves: [{ kind: "pass" }] },
    } satisfies BladeScenario);
    for (const player of state.players) {
        for (const card of player.exile) {
            if (nameOf(card) === EVE) card.counters = { scream };
        }
    }
    return state;
}

/** The waiting card, placed in exile. A scenario places counters only on a
 *  permanent, so `board` stamps its scream counters after the build. */
const WAITING_EVE: ScenarioCard = { name: EVE, owner: "me", zone: "exile" };

/** `state` with the waiting card taken out of exile: the same board with no
 *  payoff scheduled. */
function withoutEve(state: GameState): GameState {
    return {
        ...state,
        players: state.players.map((p) => ({
            ...p,
            exile: p.exile.filter((c) => nameOf(c) !== EVE),
        })),
    };
}

describe("exile-waiting payoff (CR 113.6b, issue #9728)", () => {
    it("returns every player's creature card to its owner, after the counter load", () => {
        const state = board([
            WAITING_EVE,
            { name: "Shivan Dragon", owner: "me", zone: "graveyard" },
            { name: "Grizzly Bears", owner: "opp", zone: "graveyard" },
            { name: "Swamp", owner: "opp", zone: "graveyard" },
        ]);
        const [me, opp] = state.players;
        const returns = exileWaitingReturns(state).map((r) => ({
            name: nameOf(r.card),
            to: r.to,
            wait: r.wait,
        }));
        expect(returns).toEqual([
            { name: "Shivan Dragon", to: me.id, wait: 2 },
            { name: "Grizzly Bears", to: opp.id, wait: 2 },
        ]);
    });

    it("reads the wait off the counters left, and nothing once none is left (CR 603.4)", () => {
        const one = board(
            [
                WAITING_EVE,
                { name: "Shivan Dragon", owner: "me", zone: "graveyard" },
            ],
            1
        );
        expect(exileWaitingReturns(one).map((r) => r.wait)).toEqual([1]);
        const none = board(
            [
                WAITING_EVE,
                { name: "Shivan Dragon", owner: "me", zone: "graveyard" },
            ],
            0
        );
        expect(exileWaitingReturns(none)).toEqual([]);
    });

    it("prices the payoff for the player whose graveyard holds the creatures", () => {
        const mine = board([
            WAITING_EVE,
            { name: "Shivan Dragon", owner: "me", zone: "graveyard" },
        ]);
        const theirs = board([
            WAITING_EVE,
            { name: "Shivan Dragon", owner: "opp", zone: "graveyard" },
        ]);
        const me = mine.players[0].id;
        expect(evaluate(mine, me)).toBeGreaterThan(
            evaluate(withoutEve(mine), me)
        );
        expect(evaluate(theirs, me)).toBeLessThan(
            evaluate(withoutEve(theirs), me)
        );
    });

    it("never prunes the cast as a no-op: the card waits in exile, unspent", () => {
        const state = board([
            { name: EVE, owner: "me", zone: "hand" },
            { name: "Shivan Dragon", owner: "me", zone: "graveyard" },
        ]);
        const pid = state.players[0].id;
        const kept = enumerateMoves(state, pid, { pruneDominatedNoOps: true });
        expect(kept.some((m) => m.kind === "cast-spell")).toBe(true);
    });
});
