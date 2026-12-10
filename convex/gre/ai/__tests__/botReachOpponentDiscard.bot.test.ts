// Bot-play sweep — a spell that makes "each opponent" discard (CR 701.9a; the
// `"opponent"` player selector, no announced target) is posed against an
// opponent holding a hand of spells, the pose a target-aimed discard already
// gets. Against a hand of lands the two discards took nothing worth the card
// and the Bot rightly passed. Verdicts go through the real `playBotReach`
// pipeline.

import { describe, expect, it } from "vitest";
import { preloadDefinitions } from "../../../cards/registry";
import type { CardDefinition } from "../../../cards/types";
import { botReachSpec, playBotReach } from "../botReach";

/** "Each opponent discards two cards." — the opponent picks. */
const OPPONENT_DISCARD: CardDefinition = {
    id: "bot-reach-test:opponent-discard",
    name: "Bot Reach Opponent Discard",
    rarity: "common",
    types: ["Sorcery"],
    manaCost: { X: 3, B: 1 },
    effects: [
        {
            op: "choice",
            kind: "discard-hand",
            player: "opponent",
            zone: "hand",
            count: 2,
            prompt: "Discard two cards.",
            bind: "$discard1",
        },
        { op: "discard", player: "opponent", cards: { ref: "$discard1" } },
    ],
};

/** "Discard two cards." — the holder's own discard makes no claim. */
const OWN_DISCARD: CardDefinition = {
    ...OPPONENT_DISCARD,
    id: "bot-reach-test:own-discard-two",
    name: "Bot Reach Own Discard Two",
    effects: [
        {
            op: "choice",
            kind: "choose-hand-card",
            player: "controller",
            zone: "hand",
            count: 2,
            prompt: "Discard two cards.",
            bind: "$discard1",
        },
        { op: "discard", player: "controller", cards: { ref: "$discard1" } },
    ],
};

const opponentHand = (def: CardDefinition) => botReachSpec(def).hiddenHand?.opp;

describe("botReachSpec on an each-opponent discard (CR 701.9a)", () => {
    it("gives the opponent a hand of spells", () => {
        expect(opponentHand(OPPONENT_DISCARD)).toBeGreaterThan(0);
    });

    it("leaves the holder's own discard alone", () => {
        expect(opponentHand(OWN_DISCARD)).toBeUndefined();
    });
});

describe("playBotReach on an each-opponent discard", () => {
    it("plays it", () => {
        preloadDefinitions([OPPONENT_DISCARD]);
        expect(playBotReach(OPPONENT_DISCARD)).toEqual({ outcome: "played" });
    }, 600_000);
});
