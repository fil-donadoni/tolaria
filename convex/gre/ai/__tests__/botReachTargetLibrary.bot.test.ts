// Bot-play sweep — a spell that searches a TARGET player's library (CR
// 701.23a) is posed against libraries where what it finds matters: an exiling
// search can empty the opponent's library (CR 704.5b), a graveyard-bound one
// finds a card castable from there on its own (CR 702.34a flashback). On the
// filler libraries both spent a card for nothing and the Bot rightly passed.
// Verdicts go through the real `playBotReach` pipeline.

import { describe, expect, it } from "vitest";
import { preloadDefinitions } from "../../../cards/registry";
import type { CardDefinition } from "../../../cards/types";
import { botReachSpec, playBotReach } from "../botReach";
import { targetLibraryPose } from "../botReachTargetLibrary";

/** Denying Wind's compiled shape: "Search target player's library for up to
 *  seven cards and exile them. Then that player shuffles." */
const TARGET_LIBRARY_EXILE: CardDefinition = {
    id: "bot-reach-test:target-library-exile",
    name: "Bot Reach Target Library Exile",
    rarity: "common",
    types: ["Sorcery"],
    manaCost: { X: 7, U: 2 },
    targetRequirement: { type: "player", count: 1 },
    effects: [
        {
            op: "choice",
            kind: "search-library",
            player: "controller",
            zone: "library",
            zoneOwnerId: { target: 0 },
            count: { min: 0, max: 7 },
            prompt: "Search that player's library for up to seven cards.",
            bind: "$found",
        },
        {
            op: "moveZone",
            cards: { ref: "$found" },
            player: { target: 0 },
            from: "library",
            to: "exile",
        },
        { op: "libraryLook", action: "shuffle", player: { target: 0 } },
    ],
};

/** Quiet Speculation's compiled shape: "Search target player's library for up
 *  to three cards with flashback and put them into that player's graveyard.
 *  Then the player shuffles." */
const TARGET_LIBRARY_FLASHBACK: CardDefinition = {
    id: "bot-reach-test:target-library-flashback",
    name: "Bot Reach Target Library Flashback",
    rarity: "common",
    types: ["Sorcery"],
    manaCost: { X: 1, U: 1 },
    targetRequirement: { type: "player", count: 1 },
    effects: [
        {
            op: "choice",
            kind: "search-library",
            player: "controller",
            zone: "library",
            zoneOwnerId: { target: 0 },
            filter: { hasFlashback: true },
            count: { min: 0, max: 3 },
            prompt: "Search that player's library for up to three cards with flashback.",
            bind: "$found",
        },
        {
            op: "moveZone",
            cards: { ref: "$found" },
            player: { target: 0 },
            from: "library",
            to: "graveyard",
        },
        { op: "libraryLook", action: "shuffle", player: { target: 0 } },
    ],
};

describe("targetLibraryPose (CR 701.23a)", () => {
    it("sizes the opponent's library to what an exiling search takes", () => {
        const spec = botReachSpec(TARGET_LIBRARY_EXILE);
        expect(spec.libraryCount).toBe(0);
        const opp = (spec.cards ?? []).filter(
            (c) => c.owner === "opp" && c.zone === "library"
        );
        expect(opp).toEqual([
            { name: "Island", owner: "opp", zone: "library", count: 7 },
        ]);
    });

    it("seeds the holder's library with a flashback card", () => {
        expect(targetLibraryPose(TARGET_LIBRARY_FLASHBACK, "Island")).toEqual({
            cards: [
                {
                    name: "Deep Analysis",
                    owner: "me",
                    zone: "library",
                    count: 3,
                },
            ],
            ownsLibraries: false,
        });
    });
});

describe("playBotReach on a target-library search", () => {
    for (const def of [TARGET_LIBRARY_EXILE, TARGET_LIBRARY_FLASHBACK])
        it(`plays ${def.name}`, () => {
            preloadDefinitions([def]);
            expect(playBotReach(def)).toEqual({ outcome: "played" });
        }, 600_000);
});
