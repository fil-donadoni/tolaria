// Bot-play sweep (ADR 0105 § 7.2) — a destroying sweep confined to creatures
// of one colour ("Destroy all white creatures"). CR 105.1 names five colours;
// the creature surplus the position gives the opponent was a green filler
// alone, so a sweep naming any other colour met nothing it could destroy and
// the search rightly passed: the position, not the Bot, read `never-chosen`.
// The pose is pinned per colour (cheap enough to be seen red); the play once.

import { describe, expect, it } from "vitest";
import { getCardByName, getDefinition } from "../../../cards";
import { getCardColors } from "../../../cards/colors";
import type { Color } from "../../../cards/types";
import { withTemporaryDefinition } from "../../../cards/registry";
import { buildBotReachState, playBotReach } from "../botReach";
import { forEachDestroy } from "./botReachPlay.fixture";

const COLOURS: readonly Color[] = ["W", "U", "B", "R", "G"];

/** The opponent's creatures of `colour` minus the holder's, at `seat`. */
const colourAhead = (
    def: Parameters<typeof buildBotReachState>[0],
    seat: 0 | 1,
    colour: Color
): number => {
    const { state, holderId } = buildBotReachState(def, seat);
    const count = (own: boolean) =>
        state.players
            .find((p) => (p.id === holderId) === own)!
            .battlefield.filter(
                (c) =>
                    c.types.includes("Creature") &&
                    getCardColors(getDefinition(c.card.id as string)).includes(
                        colour
                    )
            ).length;
    return count(false) - count(true);
};

describe("Bot-play sweep — a destroying sweep of one colour's creatures (CR 105.1, 701.8a)", () => {
    it("poses the opponent's surplus of creatures in the colour the sweep names, for every colour", () => {
        for (const colour of COLOURS) {
            const def = forEachDestroy(`colour-sweep-${colour}`, {
                filter: { type: "Creature", color: colour },
            });
            withTemporaryDefinition(def, () => {
                for (const seat of [0, 1] as const)
                    expect(
                        colourAhead(def, seat, colour),
                        `${colour} seat ${seat}`
                    ).toBeGreaterThan(0);
            });
        }
    });

    it("played — a sweep of white creatures is cast against the opponent's white surplus", () => {
        expect(playBotReach(getCardByName("Virtue's Ruin"))).toEqual({
            outcome: "played",
        });
    });
});
