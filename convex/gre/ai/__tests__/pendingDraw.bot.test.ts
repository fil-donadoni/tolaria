// A scheduled draw read as a card on its way (issue #11094).
//
// `bun run cr 603.7a`: "Delayed triggered abilities are created during the
// resolution of spells or abilities". A cantrip whose draw is delayed ("draw a
// card at the beginning of the next turn's upkeep" — Portent) leaves its
// caster's hand now and draws a turn later (CR 121.1), so every leaf before
// that upkeep used to read the cast as a card thrown away. `evaluate`'s hand
// term now credits the queued draw at its library's mean latent worth.

import { describe, expect, it } from "vitest";
import type { DelayedTriggerInstance, GameState } from "../../state";
import { evaluateBreakdown } from "../../evaluate";
import { buildPositionFromSpec } from "../blade/build";
import { pendingDrawCount } from "../pendingDraw";
import { tryGetCardByName } from "../../../cards";

/** An empty hand over 18 Hill Giants, with `triggers` queued. */
function position(
    triggers: (me: string, opp: string) => DelayedTriggerInstance[]
): {
    state: GameState;
    me: string;
    opp: string;
} {
    const state = buildPositionFromSpec({
        phase: "PRECOMBAT_MAIN",
        turn: 3,
        libraryCount: 0,
        cards: [
            { name: "Island", owner: "me", zone: "battlefield", count: 4 },
            { name: "Hill Giant", owner: "me", zone: "library", count: 18 },
            { name: "Forest", owner: "opp", zone: "library", count: 20 },
        ],
    });
    const me = state.activePlayerId;
    const opp = state.players.find((p) => p.id !== me)!.id;
    state.delayedTriggers = triggers(me, opp);
    return { state, me, opp };
}

/** An inline (Effect Script) delayed trigger, the `delayedTrigger` Op's. */
function inlineDraw(
    controller: string,
    timing: DelayedTriggerInstance["timing"],
    player: "controller" | "opponent" = "controller"
): DelayedTriggerInstance {
    return {
        id: `delayed-${controller}-${timing}-${player}`,
        sourceCardId: "oracle-bot-reach:test",
        triggerId: "inline",
        controller,
        timing,
        payload: {},
        effects: [{ op: "draw", player, count: 1 }],
    };
}

function handTerm(state: GameState, me: string): number {
    return evaluateBreakdown(state, me).self.hand;
}

describe("pendingDrawCount — CR 603.7a delayed draws (issue #11094)", () => {
    it("counts an inline next-upkeep draw for its controller", () => {
        const { state, me, opp } = position((me) => [
            inlineDraw(me, "next-upkeep"),
        ]);
        expect(pendingDrawCount(state, me)).toBe(1);
        expect(pendingDrawCount(state, opp)).toBe(0);
    });

    it("credits an opponent-draw to the controller's opponent", () => {
        const { state, me, opp } = position((me) => [
            inlineDraw(me, "next-upkeep", "opponent"),
        ]);
        expect(pendingDrawCount(state, me)).toBe(0);
        expect(pendingDrawCount(state, opp)).toBe(1);
    });

    it("reads a template-path trigger's body off its card definition", () => {
        const portent = tryGetCardByName("Portent")!;
        const { state, me } = position((me) => [
            {
                id: "delayed-template",
                sourceCardId: portent.id,
                triggerId: portent.delayedTriggers![0]!.id,
                controller: me,
                timing: "next-upkeep",
                payload: {},
            },
        ]);
        expect(pendingDrawCount(state, me)).toBe(1);
    });

    it("ignores a timing that waits on a board event", () => {
        const { state, me } = position((me) => [
            inlineDraw(me, "leaves-battlefield"),
        ]);
        expect(pendingDrawCount(state, me)).toBe(0);
    });
});

describe("evaluate — the hand term credits a scheduled draw (issue #11094)", () => {
    it("a queued draw is worth one library-mean card in hand", () => {
        const none = position(() => []);
        const queued = position((me) => [inlineDraw(me, "next-upkeep")]);
        expect(handTerm(none.state, none.me)).toBe(0);
        const credit = handTerm(queued.state, queued.me);
        expect(credit).toBeGreaterThan(0);
        // Every library card is a Hill Giant: the credit is one of them.
        const twice = position((me) => [
            inlineDraw(me, "next-upkeep"),
            inlineDraw(me, "next-end-step"),
        ]);
        expect(handTerm(twice.state, twice.me)).toBeCloseTo(2 * credit, 6);
    });

    it("the opponent's queued draw moves only the opponent's hand", () => {
        const { state, me, opp } = position((_me, opp) => [
            inlineDraw(opp, "next-upkeep"),
        ]);
        expect(handTerm(state, me)).toBe(0);
        expect(evaluateBreakdown(state, me).opp.hand).toBeGreaterThan(0);
        expect(pendingDrawCount(state, opp)).toBe(1);
    });
});
