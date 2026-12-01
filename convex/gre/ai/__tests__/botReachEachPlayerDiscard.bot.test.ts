// Bot-play sweep — a spell that makes EVERY player discard (CR 701.9a) is
// posed against an opponent holding a hand of spells. Against an
// empty opposing hand the discard only cost the holder, and the Bot rightly
// passed. Verdicts go through the real `playBotReach` pipeline.

import { describe, expect, it } from "vitest";
import { preloadDefinitions } from "../../../cards/registry";
import type { CardDefinition } from "../../../cards/types";
import { noxiousVapors as noxiousVaporsFactory } from "../../../cards/sets/pls/black.cards";

const noxiousVapors = noxiousVaporsFactory();
import { botReachSpec, playBotReach } from "../botReach";
import { discardsFromEachPlayer } from "../botReachEachPlayerDiscard";

/** "Each player discards two cards at random." — the plain each-player
 *  shape. */
const EACH_PLAYER_DISCARD: CardDefinition = {
    id: "bot-reach-test:each-player-discard",
    name: "Bot Reach Each Player Discard",
    rarity: "common",
    types: ["Sorcery"],
    manaCost: { X: 1, B: 1 },
    effects: [
        {
            op: "forEach",
            select: { set: "players" },
            effects: [
                { op: "discardAtRandom", player: { ref: "$each" }, count: 2 },
            ],
        },
    ],
};

/** "Each player discards their hand, then draws seven cards." — a wheel
 *  refills what it empties, so it makes no claim. */
const EACH_PLAYER_WHEEL: CardDefinition = {
    ...EACH_PLAYER_DISCARD,
    id: "bot-reach-test:each-player-wheel",
    name: "Bot Reach Each Player Wheel",
    effects: [
        {
            op: "forEach",
            select: { set: "players" },
            effects: [
                { op: "discard", player: { ref: "$each" } },
                { op: "draw", player: { ref: "$each" }, count: 7 },
            ],
        },
    ],
};

/** "You discard two cards at random." — the holder's own discard makes no claim. */
const OWN_DISCARD: CardDefinition = {
    ...EACH_PLAYER_DISCARD,
    id: "bot-reach-test:own-discard",
    name: "Bot Reach Own Discard",
    effects: [{ op: "discardAtRandom", player: "controller", count: 2 }],
};

describe("discardsFromEachPlayer (CR 701.9a)", () => {
    it("claims a categorized pick whose sweep discards", () => {
        expect(discardsFromEachPlayer(noxiousVapors)).toBe(true);
    });

    it("claims a plain each-player discard", () => {
        expect(discardsFromEachPlayer(EACH_PLAYER_DISCARD)).toBe(true);
    });

    it("refuses a wheel", () => {
        expect(discardsFromEachPlayer(EACH_PLAYER_WHEEL)).toBe(false);
    });

    it("refuses the holder's own discard", () => {
        expect(discardsFromEachPlayer(OWN_DISCARD)).toBe(false);
    });

    it("gives the opponent a hand of spells", () => {
        const spec = botReachSpec(noxiousVapors);
        expect(spec.hiddenHand?.opp).toBeGreaterThan(0);
        expect(
            (spec.cards ?? []).some(
                (c) => c.owner === "opp" && c.zone === "library"
            )
        ).toBe(true);
    });
});

describe("playBotReach on an each-player discard", () => {
    it("plays Noxious Vapors", () => {
        preloadDefinitions([noxiousVapors]);
        expect(playBotReach(noxiousVapors)).toEqual({ outcome: "played" });
    }, 600_000);
});
