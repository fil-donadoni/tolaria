// The position the admin disagreement review draws as the real board
// (issue #11452): the Verdict's spec AFTER its setup steps, projected as the
// deciding seat saw it (CR 723.4 — its hand an information seat's) for a
// viewer who acts for nobody, so no card carries an affordance.
import { describe, expect, it } from "vitest";
import { getCardByName } from "../cards";
import type { ScenarioSpec } from "../debugScenarioSpec";
import {
    VERDICT_POSITION_SPECTATOR,
    verdictPositionView,
} from "../verdictPositionView";

const SPEC: ScenarioSpec = {
    cards: [
        { name: "Mountain", owner: "me" },
        { name: "Lightning Bolt", owner: "me", zone: "hand" },
        { name: "Shock", owner: "me", zone: "hand" },
        { name: "Grizzly Bears", owner: "opp" },
        { name: "Giant Growth", owner: "opp", zone: "hand" },
    ],
    turn: 5,
    phase: "PRECOMBAT_MAIN",
};

/** A slim card names its definition by id, never by name. */
const idOf = (name: string) => getCardByName(name)!.id;

function built(view: ReturnType<typeof verdictPositionView>) {
    if (!view.ok) throw new Error(`not built: ${view.reason}`);
    return view;
}

describe("verdictPositionView (issue #11452)", () => {
    it("shows the deciding seat's hand and hides the other's", () => {
        const view = built(verdictPositionView(SPEC, undefined, "me"));
        const me = view.state.players.find((p) => p.id === view.deciderId)!;
        const opp = view.state.players.find((p) => p.id !== view.deciderId)!;
        expect(me.hand.map((c) => c?.card.id).sort()).toEqual(
            [idOf("Lightning Bolt"), idOf("Shock")].sort()
        );
        expect(opp.hand).toEqual([null]);
    });

    it("projects for a spectator: no hand card can act", () => {
        const view = built(verdictPositionView(SPEC, undefined, "me"));
        expect(view.deciderId).not.toBe(VERDICT_POSITION_SPECTATOR);
        const me = view.state.players.find((p) => p.id === view.deciderId)!;
        // The decider holds priority in its main phase with a Mountain up: a
        // projection FOR that seat would offer the Bolt.
        // (A permanent's activations are derived on the client, which the
        // read-only board's inert seams answer: `verdict-real-board.test`.)
        expect(me.hand.length).toBe(2);
        for (const card of me.hand) {
            expect(card?.legalActions ?? []).toEqual([]);
        }
    });

    it("draws the decider at the bottom for the opp seat too", () => {
        const view = built(verdictPositionView(SPEC, undefined, "opp"));
        const opp = view.state.players.find((p) => p.id === view.deciderId)!;
        expect(opp.hand.map((c) => c?.card.id)).toEqual([idOf("Giant Growth")]);
    });

    it("replays the setup steps: the board is the one after them", () => {
        const view = built(
            verdictPositionView(
                SPEC,
                [{ kind: "discard", card: "Shock", controller: "me" }],
                "me"
            )
        );
        const me = view.state.players.find((p) => p.id === view.deciderId)!;
        expect(me.hand.map((c) => c?.card.id)).toEqual([
            idOf("Lightning Bolt"),
        ]);
        expect(me.graveyard.map((c) => c.card.id)).toEqual([idOf("Shock")]);
    });

    it("names the builder's reason when a step finds no purchase", () => {
        const view = verdictPositionView(SPEC, [{ kind: "resolve-top" }], "me");
        expect(view.ok).toBe(false);
        if (!view.ok) expect(view.reason.length).toBeGreaterThan(0);
    });
});
