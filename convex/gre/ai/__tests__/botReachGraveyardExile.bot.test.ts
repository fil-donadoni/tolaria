// Bot-play sweep (issue #4829) — a spell that exiles a player's graveyard
// (CR 404.1) is posed against an opponent whose graveyard holds a card it can
// cast from there. Verdicts go through the real `playBotReach` pipeline.

import { describe, expect, it } from "vitest";
import { getCardByName } from "../../../cards";
import { preloadDefinitions } from "../../../cards/registry";
import type { CardDefinition } from "../../../cards/types";
import { playBotReach } from "../botReach";
import { graveyardExilePose } from "../botReachGraveyardExile";

/** "Exile all graveyards." — the compiled script: no target, one sweep of
 *  each player's graveyard. */
const EXILE_ALL_GRAVEYARDS: CardDefinition = {
    id: "bot-reach-test:exile-all-graveyards",
    name: "Bot Reach Exile All Graveyards",
    rarity: "rare",
    types: ["Sorcery"],
    manaCost: { X: 1, W: 1 },
    effects: [
        {
            op: "moveZone",
            player: "controller",
            fromZones: ["graveyard"],
            filter: {},
            to: "exile",
        },
        {
            op: "moveZone",
            player: "opponent",
            fromZones: ["graveyard"],
            filter: {},
            to: "exile",
        },
    ],
};

/** "Exile your graveyard." — only the caster's own. */
const EXILE_OWN_GRAVEYARD: CardDefinition = {
    ...EXILE_ALL_GRAVEYARDS,
    id: "bot-reach-test:exile-own-graveyard",
    name: "Bot Reach Exile Own Graveyard",
    effects: [EXILE_ALL_GRAVEYARDS.effects![0]!],
};

describe("graveyardExilePose", () => {
    it("poses the opposing graveyard cards for Haunting Echoes", () => {
        const pose = graveyardExilePose(getCardByName("Haunting Echoes")!);
        expect(pose).toHaveLength(2);
        expect(pose[0]).toMatchObject({ owner: "opp", zone: "graveyard" });
    });

    it("poses the targets for Decompose, which exiles target cards from a graveyard", () => {
        const pose = graveyardExilePose(getCardByName("Decompose")!);
        expect(pose).toHaveLength(2);
        expect(pose[0]).toMatchObject({ owner: "opp", zone: "graveyard" });
    });

    it("poses the opposing graveyard cards for an untargeted exile of all graveyards", () => {
        const pose = graveyardExilePose(EXILE_ALL_GRAVEYARDS);
        expect(pose).toHaveLength(2);
        expect(pose[0]).toMatchObject({ owner: "opp", zone: "graveyard" });
    });

    it("poses nothing for an untargeted exile of the caster's own graveyard", () => {
        expect(graveyardExilePose(EXILE_OWN_GRAVEYARD)).toEqual([]);
    });

    it("poses nothing for a reanimation that exiles the creatures it bound", () => {
        expect(graveyardExilePose(getCardByName("Living Death")!)).toEqual([]);
    });

    it("poses nothing for a spell that leaves graveyards alone", () => {
        expect(graveyardExilePose(getCardByName("Lightning Bolt")!)).toEqual(
            []
        );
    });
});

describe("playBotReach on graveyard exile", () => {
    it("plays Haunting Echoes against a graveyard worth exiling", () => {
        // Default budget (issue #5071): the pose fills the evaluator's
        // graveyard-reach cap, so the cast is chosen on every seed 1–20 at
        // both seats, not by the search seed.
        const verdict = playBotReach(getCardByName("Haunting Echoes")!);
        expect(verdict.outcome).toBe("played");
    });

    it("plays Decompose against graveyard cards worth exiling", () => {
        const verdict = playBotReach(getCardByName("Decompose")!);
        expect(verdict.outcome).toBe("played");
    }, 600_000);

    it("plays an untargeted exile of all graveyards against a graveyard worth exiling", () => {
        preloadDefinitions([EXILE_ALL_GRAVEYARDS]);
        const verdict = playBotReach(EXILE_ALL_GRAVEYARDS);
        expect(verdict.outcome).toBe("played");
    }, 600_000);
});
