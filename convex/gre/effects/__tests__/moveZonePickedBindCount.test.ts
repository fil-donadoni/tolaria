// CR 603.7c + CR 608.2c — `bindCount` on the `cards` shape of `moveZone`: how
// many of the picked cards the move put into `to`. The permanent test for the
// field (gre-development.md § Per-Op test regime), run through the compiled
// script of the one card that reads it, Glimpse the Impossible: exile three,
// and at the next end step put the ones still exiled into the graveyard and
// create an Eldrazi Spawn for each.

import { describe, expect, it } from "vitest";
import { registerTokenDefinition } from "../../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../../cards/__tests__/setup.helper";
import { compileCard } from "../../../oracle/compile";
import { oracleCard } from "../../../oracle/__tests__/oracle.fixture";
import { fireDelayedTriggers } from "../../phases";
import { resolveTopOfStack, type GameState } from "../../state";

const GLIMPSE_ID = "test-remain-exiled-glimpse";
const FILLER_ID = "test-remain-exiled-filler";

const compiled = compileCard(
    oracleCard({
        name: "Glimpse the Impossible",
        manaCost: "{2}{R}",
        typeLine: "Sorcery",
        oracleText:
            'Exile the top three cards of your library. You may play those cards this turn. At the beginning of the next end step, if any of those cards remain exiled, put them into your graveyard, then create a 0/1 colorless Eldrazi Spawn creature token for each card put into your graveyard this way. Those tokens have "Sacrifice this token: Add {C}."',
        power: undefined,
        toughness: undefined,
    })
);
if (compiled.state !== "ready") throw new Error("Glimpse does not compile");
registerTokenDefinition({
    ...compiled.definition,
    id: GLIMPSE_ID,
    rarity: "common",
});
registerTokenDefinition({
    id: FILLER_ID,
    name: FILLER_ID,
    rarity: "common",
    manaCost: { R: 1 },
    types: ["Instant"],
});

function castGlimpse(): GameState {
    const library = ["l1", "l2", "l3", "l4"].map((id) =>
        makeInstance(FILLER_ID, {
            id,
            controllerId: "p1",
            ownerId: "p1",
            zone: "library",
        })
    );
    const state = makeState({
        players: [makePlayer("p1", { library }), makePlayer("p2")],
    });
    pushSpell(state, GLIMPSE_ID, "p1");
    resolveTopOfStack(state);
    return state;
}

function runEndStep(state: GameState): void {
    fireDelayedTriggers(state, "next-end-step");
    resolveTopOfStack(state);
}

const spawns = (state: GameState) =>
    state.players[0].battlefield.filter((c) => c.isToken === true);

describe("moveZone — the cards shape's bindCount (CR 603.7c + CR 608.2c)", () => {
    it("counts every card still exiled: three exiled, three to the graveyard, three Spawn", () => {
        const state = castGlimpse();
        expect(state.players[0].exile.map((c) => c.id).sort()).toEqual([
            "l1",
            "l2",
            "l3",
        ]);
        runEndStep(state);
        expect(state.players[0].exile).toHaveLength(0);
        expect(
            state.players[0].graveyard
                .map((c) => c.id)
                .filter((id) => id.startsWith("l"))
                .sort()
        ).toEqual(["l1", "l2", "l3"]);
        expect(spawns(state)).toHaveLength(3);
    });

    it("skips a card no longer exiled: one played from exile, two Spawn (CR 603.7c)", () => {
        const state = castGlimpse();
        // The card played this turn left exile: moved by hand to the hand, as
        // a cast from exile would take it to the stack.
        const played = state.players[0].exile.find((c) => c.id === "l2")!;
        state.players[0].exile = state.players[0].exile.filter(
            (c) => c.id !== "l2"
        );
        state.players[0].hand.push({ ...played, zone: "hand" });
        runEndStep(state);
        expect(state.players[0].hand.map((c) => c.id)).toEqual(["l2"]);
        expect(spawns(state)).toHaveLength(2);
    });

    it("creates nothing when none remain exiled", () => {
        const state = castGlimpse();
        state.players[0].graveyard.push(
            ...state.players[0].exile.map((c) => ({
                ...c,
                zone: "graveyard" as const,
            }))
        );
        state.players[0].exile = [];
        runEndStep(state);
        // A card already in the graveyard was not put there "this way".
        expect(spawns(state)).toHaveLength(0);
    });
});
