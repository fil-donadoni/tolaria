// The CLIENT half of issue #12571 (CR 305.6 / 605.3a). Horizon Canopy under
// Yavimaya, Cradle of Growth offers a free Forest {G} AND its own "Pay 1 life"
// {G}; the picker must tell the two equal-output rows apart. Driven through
// `projectPublicState`: the client only ever sees the projection.

import { describe, it, expect } from "vitest";
import { getManaChoices, getManaChoiceCostLabels } from "../card-utils";
import type { CardInstance } from "~/types/game";
import { projectPublicState } from "@convex/gameProjections";
import { getCardByName } from "@convex/cards";
import { beginApplyingStaticEffects } from "@convex/gre/state";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "@convex/cards/__tests__/setup.helper";

function projectedUnderYavimaya(cardName: string) {
    const yav = makeInstance(getCardByName("Yavimaya, Cradle of Growth").id, {
        id: "wire-yav",
        controllerId: "p1",
        ownerId: "p1",
        zone: "battlefield",
    });
    const land = makeInstance(getCardByName(cardName).id, {
        id: "wire-source",
        controllerId: "p1",
        ownerId: "p1",
        zone: "battlefield",
        isSummoningSick: false,
    });
    const state = makeState({
        players: [
            makePlayer("p1", { battlefield: [yav, land] }),
            makePlayer("p2"),
        ],
    });
    beginApplyingStaticEffects(state, yav);
    const wire = projectPublicState(state, 1, "p1");
    const players = wire.players.map((p) => ({
        id: p.id,
        battlefield: p.battlefield as unknown as CardInstance[],
    }));
    const source = players
        .flatMap((p) => p.battlefield)
        .find((c) => c.id === "wire-source")!;
    return { players, source };
}

describe("equal-output mana choices are labelled by cost (issue #12571)", () => {
    it("Horizon Canopy: free {G}, then {G} and {W} each paying 1 life", () => {
        const { players, source } = projectedUnderYavimaya("Horizon Canopy");
        expect(getManaChoices(source, players)).toEqual([
            { G: 1 },
            { G: 1 },
            { W: 1 },
        ]);
        expect(getManaChoiceCostLabels(source, players)).toEqual([
            null,
            "Pay 1 life",
            "Pay 1 life",
        ]);
    });

    it("Brushland: painless {C} and free {G} carry no label, the pinging ones do", () => {
        const { players, source } = projectedUnderYavimaya("Brushland");
        const labels = getManaChoiceCostLabels(source, players);
        const choices = getManaChoices(source, players)!;
        expect(labels).toHaveLength(choices.length);
        expect(labels.filter((l) => l === "1 damage to you")).toHaveLength(2);
        expect(labels.filter((l) => l === null)).toHaveLength(2);
    });
});
