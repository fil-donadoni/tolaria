// Bot-play sweep — a spell whose amount counts the holder's OWN permanents or
// graveyard cards (CR 122 counting, CR 120.3) is posed with cards that count:
// against a holder with none of them the damage is 0, the cast changes
// nothing, and the search rightly prunes it. Verdicts go through the real
// `playBotReach` pipeline.

import { describe, expect, it } from "vitest";
import { preloadDefinitions } from "../../../cards/registry";
import type { CardDefinition } from "../../../cards/types";
import { playBotReach } from "../botReach";
import { COUNTED_CARDS, countedAmountPose } from "../botReachCountedAmount";

/** "Deals damage to target player or planeswalker equal to the number of
 *  Goblins you control." */
const GOBLIN_COUNT_BURN: CardDefinition = {
    id: "bot-reach-test:goblin-count-burn",
    name: "Bot Reach Goblin Count Burn",
    rarity: "common",
    types: ["Sorcery"],
    manaCost: { R: 1 },
    targetRequirement: { type: ["player", "Planeswalker"], count: 1 },
    effects: [
        {
            op: "dealDamage",
            amount: {
                count: {
                    zone: "battlefield",
                    controller: "controller",
                    filter: { subtype: "Goblin" },
                },
            },
            to: { target: 0 },
        },
    ],
};

/** "... equal to the number of artifact cards in your graveyard." */
const GRAVEYARD_ARTIFACT_BURN: CardDefinition = {
    id: "bot-reach-test:graveyard-artifact-burn",
    name: "Bot Reach Graveyard Artifact Burn",
    rarity: "common",
    types: ["Sorcery"],
    manaCost: { X: 1, R: 2 },
    targetRequirement: { type: ["player", "Planeswalker"], count: 1 },
    effects: [
        {
            op: "dealDamage",
            amount: {
                count: {
                    zone: "graveyard",
                    controller: "controller",
                    filter: { type: ["Artifact"] },
                },
            },
            to: { target: 0 },
        },
    ],
};

/** "... equal to the number of Goblins target OPPONENT controls" — not the
 *  holder's zone: the pose makes no claim. */
const OPPONENT_COUNT_BURN: CardDefinition = {
    ...GOBLIN_COUNT_BURN,
    id: "bot-reach-test:opponent-count-burn",
    name: "Bot Reach Opponent Count Burn",
    effects: [
        {
            op: "dealDamage",
            amount: {
                count: {
                    zone: "battlefield",
                    controller: "opponent",
                    filter: { subtype: "Goblin" },
                },
            },
            to: { target: 0 },
        },
    ],
};

describe("countedAmountPose (CR 122)", () => {
    it("gives the holder Goblins for a count of the Goblins it controls", () => {
        const pose = countedAmountPose(GOBLIN_COUNT_BURN);
        expect(pose).toHaveLength(1);
        expect(pose[0]).toMatchObject({
            owner: "me",
            zone: "battlefield",
            count: COUNTED_CARDS,
        });
    });

    it("gives the holder artifact cards in its graveyard", () => {
        const pose = countedAmountPose(GRAVEYARD_ARTIFACT_BURN);
        expect(pose).toHaveLength(1);
        expect(pose[0]).toMatchObject({ owner: "me", zone: "graveyard" });
    });

    it("poses nothing for a count of another player's zone", () => {
        expect(countedAmountPose(OPPONENT_COUNT_BURN)).toEqual([]);
    });
});

describe("playBotReach on a holder-counted damage amount", () => {
    it("plays a burn counted on the holder's Goblins", () => {
        preloadDefinitions([GOBLIN_COUNT_BURN]);
        expect(playBotReach(GOBLIN_COUNT_BURN)).toEqual({ outcome: "played" });
    }, 600_000);

    it("plays a burn counted on the holder's graveyard artifacts", () => {
        preloadDefinitions([GRAVEYARD_ARTIFACT_BURN]);
        expect(playBotReach(GRAVEYARD_ARTIFACT_BURN)).toEqual({
            outcome: "played",
        });
    }, 600_000);
});
