// Bot-play sweep — a spell that looks at the top of the holder's own library
// and puts cards from among them into hand (a `lookDistribute` with
// `keepTo: "hand"`) is posed against a library holding spells, the pose a
// `draw` already gets. Over a library of basic lands the look kept nothing
// worth the card and the Bot rightly passed. Verdicts go through the real
// `playBotReach` pipeline.

import { describe, expect, it } from "vitest";
import { preloadDefinitions } from "../../../cards/registry";
import type { CardDefinition, EffectOp } from "../../../cards/types";
import { botReachSpec, playBotReach } from "../botReach";

/** "Look at the top seven cards of your library. Put two of them into your
 *  hand and the rest into your graveyard." */
const LOOK_INTO_HAND: CardDefinition = {
    id: "bot-reach-test:look-into-hand",
    name: "Bot Reach Look Into Hand",
    rarity: "common",
    types: ["Sorcery"],
    manaCost: { X: 2, U: 3 },
    effects: [
        {
            op: "lookDistribute",
            keepTo: "hand",
            player: "controller",
            look: 7,
            take: 2,
            destination: "graveyard",
        },
    ],
};

const withLook = (
    id: string,
    patch: Partial<Extract<EffectOp, { op: "lookDistribute" }>>
): CardDefinition => ({
    ...LOOK_INTO_HAND,
    id: `bot-reach-test:${id}`,
    name: `Bot Reach ${id}`,
    effects: [
        {
            ...(LOOK_INTO_HAND.effects![0] as Extract<
                EffectOp,
                { op: "lookDistribute" }
            >),
            ...patch,
        },
    ],
});

/** The holder's library cards the pose seeds beyond the filler pile. */
const stockedLibrary = (def: CardDefinition) =>
    botReachSpec(def).cards.filter(
        (c) => c.owner === "me" && c.zone === "library"
    );

describe("botReachSpec on a look into the holder's hand", () => {
    it("stocks the holder's library with spells", () => {
        expect(stockedLibrary(LOOK_INTO_HAND)).not.toHaveLength(0);
    });

    it("stocks it for a look whose filter keeps the stocked spell", () => {
        const creatures = withLook("look-creature", {
            filter: { type: "Creature" },
            optional: true,
        });
        expect(stockedLibrary(creatures)).not.toHaveLength(0);
    });

    it("makes no claim for a look whose filter the stocked spell fails", () => {
        const instants = withLook("look-instant", {
            filter: { type: "Instant" },
            optional: true,
        });
        expect(stockedLibrary(instants)).toHaveLength(0);
    });

    it("makes no claim for a look that keeps onto the library", () => {
        const onTop = withLook("look-library", { keepTo: "library-top" });
        expect(stockedLibrary(onTop)).toHaveLength(0);
    });
});

describe("playBotReach on a look into the holder's hand", () => {
    it("plays it", () => {
        preloadDefinitions([LOOK_INTO_HAND]);
        expect(playBotReach(LOOK_INTO_HAND)).toEqual({ outcome: "played" });
    }, 600_000);
});
