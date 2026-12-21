// Bot-play sweep — a spell that takes cards off the top of the holder's own
// library and casts them free as it resolves (CR 608.2g) is posed against a
// library holding spells. Over a library of basic lands the walk exiles every
// card and casts nothing, and the Bot rightly passed. Verdicts go through the
// real `playBotReach` pipeline.

import { describe, expect, it } from "vitest";
import { preloadDefinitions } from "../../../cards/registry";
import type { CardDefinition, EffectOp } from "../../../cards/types";
import { botReachSpec, playBotReach } from "../botReach";

const WALK: Extract<EffectOp, { op: "revealUntilMatch" }> = {
    op: "revealUntilMatch",
    player: "controller",
    filter: {},
    matchTotalManaValue: 4,
    match: "exile",
    rest: "exile",
    bind: "$exiled",
};
const FREE_CASTS: Extract<EffectOp, { op: "castDuringResolution" }> = {
    op: "castDuringResolution",
    player: "controller",
    card: { ref: "$exiled" },
    source: "exile",
    free: true,
    anyNumber: true,
};

const spell = (id: string, effects: EffectOp[]): CardDefinition => ({
    id: `bot-reach-test:${id}`,
    name: `Bot Reach ${id}`,
    rarity: "mythic",
    types: ["Sorcery"],
    manaCost: { X: 5, R: 2 },
    effects,
});

/** "Exile cards from the top of your library until you exile cards with total
 *  mana value 4 or greater. You may cast any number of spells from among them
 *  without paying their mana costs." */
const FREE_CAST_WALK = spell("free-cast-walk", [WALK, FREE_CASTS]);

/** The holder's library cards the pose seeds beyond the filler pile. */
const stocked = (def: CardDefinition) =>
    botReachSpec(def).cards.filter(
        (c) => c.owner === "me" && c.zone === "library"
    );

describe("botReachSpec on free casts off the holder's own library", () => {
    it("stocks the holder's library with spells", () => {
        expect(stocked(FREE_CAST_WALK)).not.toHaveLength(0);
    });

    it("reads the fixed-window exile the same way", () => {
        const window = spell("free-cast-window", [
            {
                op: "exileTopOfLibrary",
                player: "controller",
                count: 4,
                bindAll: "$exiled",
            },
            FREE_CASTS,
        ]);
        expect(stocked(window)).not.toHaveLength(0);
    });

    it("makes no claim for a walk nothing is cast from, or off another player's library", () => {
        expect(stocked(spell("walk-alone", [WALK]))).toHaveLength(0);
        expect(
            stocked(
                spell("opponent-walk", [
                    { ...WALK, player: "opponent" },
                    FREE_CASTS,
                ])
            )
        ).toHaveLength(0);
    });
});

describe("playBotReach on free casts off the holder's own library", () => {
    it("plays it", () => {
        preloadDefinitions([FREE_CAST_WALK]);
        expect(playBotReach(FREE_CAST_WALK)).toEqual({ outcome: "played" });
    }, 600_000);
});
