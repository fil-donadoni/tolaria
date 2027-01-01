// Bot-play sweep (issue #4830) — a spell that returns every card of a type from
// the holder's graveyard to the battlefield (CR 404.1, CR 400.7) is posed with
// such cards in that graveyard. Verdicts go through the real `playBotReach`
// pipeline.

import { describe, expect, it } from "vitest";
import { getCardByName } from "../../../cards";
import { playBotReach } from "../botReach";
import { graveyardReturnPose } from "../botReachGraveyardReturn";

describe("graveyardReturnPose", () => {
    it("poses enchantments in the holder's graveyard for Replenish", () => {
        const pose = graveyardReturnPose(getCardByName("Replenish")!);
        expect(pose).toHaveLength(1);
        expect(pose[0]).toMatchObject({
            name: "Castle",
            owner: "me",
            zone: "graveyard",
        });
    });

    it("poses nothing for a spell that leaves graveyards alone", () => {
        expect(graveyardReturnPose(getCardByName("Lightning Bolt")!)).toEqual(
            []
        );
    });
});

describe("playBotReach on a graveyard return", () => {
    it("plays Replenish against a graveyard worth returning", () => {
        const verdict = playBotReach(getCardByName("Replenish")!);
        expect(verdict.outcome).toBe("played");
    });
});

// A return from EVERY graveyard (no controller) is stocked on the holder's
// side, and a pile split of the holder's graveyard returns a pile the same way.
describe("graveyardReturnPose — every player's graveyard and a pile split", () => {
    it("stocks the holder's graveyard for a return from every graveyard", () => {
        expect(
            graveyardReturnPose(getCardByName("Twilight's Call")!)
        ).toMatchObject([
            { name: "Grizzly Bears", owner: "me", zone: "graveyard" },
        ]);
    });

    it("stocks the holder's graveyard for a split that returns a pile", () => {
        expect(
            graveyardReturnPose(getCardByName("Death or Glory")!)
        ).toMatchObject([
            { name: "Grizzly Bears", owner: "me", zone: "graveyard" },
        ]);
    });

    it("plays Twilight's Call once the holder's graveyard holds more", () => {
        const verdict = playBotReach(getCardByName("Twilight's Call")!);
        expect(verdict.outcome).toBe("played");
    });
});
