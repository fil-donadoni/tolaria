// `fetchesLandForOpenDrop` (CR 305.1, CR 305.2): a search for a land card to
// a hand with no land, while this turn's land drop is open, is spent this
// turn. The hold rules read it to stand aside: held for a later window, the
// same search finds the land a drop too late.

import { describe, expect, it } from "vitest";
import { tryGetDefinition } from "../../../cards/registry";
import type { ScenarioSpec } from "../../../debugScenarioSpec";
import type { ActivatedAbility } from "../../../cards/types";
import type { GameState } from "../../state";
import { buildPositionFromSpec } from "../blade/build";
import { fetchesLandForOpenDrop } from "../landDropFetch";

type Placed = [name: string, zone: "hand" | "battlefield"];

function position(
    mine: Placed[],
    extra: Partial<ScenarioSpec> = {}
): GameState {
    const spec: ScenarioSpec = {
        phase: "PRECOMBAT_MAIN",
        turn: 3,
        activePlayer: "me",
        landCount: 0,
        libraryCount: 0,
        cards: [
            ...mine.map(([name, zone]) => ({
                name,
                owner: "me" as const,
                zone,
            })),
            { name: "Forest", owner: "me", zone: "library" },
        ],
        ...extra,
    };
    return buildPositionFromSpec(spec, undefined, "land drop fetch");
}

/** The first activated ability of the named permanent on my battlefield. */
function abilityOf(state: GameState, name: string): ActivatedAbility {
    const card = state.players[0].battlefield.find(
        (c) => tryGetDefinition(String(c.card.id))?.name === name
    );
    const ability = card
        ? tryGetDefinition(String(card.card.id))?.activatedAbilities?.[0]
        : undefined;
    if (!ability) throw new Error(`no ability on ${name}`);
    return ability;
}

const MAP: Placed = ["Expedition Map", "battlefield"];

describe("a land searched to hand for an open land drop (CR 305.1, CR 305.2)", () => {
    it("holds for a land search with the drop open and no land in hand", () => {
        const state = position([MAP, ["Sylvan Scrying", "hand"]]);
        expect(
            fetchesLandForOpenDrop(
                state,
                state.players[0],
                abilityOf(state, "Expedition Map")
            )
        ).toBe(true);
    });

    it("does not hold once the land drop is spent", () => {
        const state = position([MAP], { landsPlayed: { me: 1 } });
        expect(
            fetchesLandForOpenDrop(
                state,
                state.players[0],
                abilityOf(state, "Expedition Map")
            )
        ).toBe(false);
    });

    it("does not hold when the hand already holds a land to play", () => {
        const state = position([MAP, ["Forest", "hand"]]);
        expect(
            fetchesLandForOpenDrop(
                state,
                state.players[0],
                abilityOf(state, "Expedition Map")
            )
        ).toBe(false);
    });

    it("does not hold on the opponent's turn", () => {
        const state = position([MAP], { activePlayer: "opp" });
        expect(
            fetchesLandForOpenDrop(
                state,
                state.players[0],
                abilityOf(state, "Expedition Map")
            )
        ).toBe(false);
    });

    it("does not hold for a search that finds no land", () => {
        // Expedition Map's own search with the filter widened off lands.
        const state = position([MAP]);
        const ability = abilityOf(state, "Expedition Map");
        const artifactSearch: ActivatedAbility = {
            ...ability,
            effects: (ability.effects ?? []).map((op) =>
                op.op === "choice"
                    ? { ...op, filter: { type: "Artifact" } }
                    : op
            ) as ActivatedAbility["effects"],
        };
        expect(
            fetchesLandForOpenDrop(state, state.players[0], artifactSearch)
        ).toBe(false);
    });
});
