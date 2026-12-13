// Bot-play sweep — a spell that only puts the top of the holder's own library
// back in an order the holder chooses (a `scryReorder` with
// `destination: "none"`) is posed against a library holding spells, with the
// lands that cast them. Over a library of basic lands every order is the same
// draw, and the Bot rightly passed. Verdicts go through the real
// `playBotReach` pipeline.

import { describe, expect, it } from "vitest";
import { preloadDefinitions } from "../../../cards/registry";
import type { CardDefinition, EffectOp } from "../../../cards/types";
import { botReachSpec, playBotReach } from "../botReach";

/** "Look at the top five cards of your library, then put them back in any
 *  order." */
const REORDER: CardDefinition = {
    id: "bot-reach-test:library-reorder",
    name: "Bot Reach Library Reorder",
    rarity: "common",
    types: ["Sorcery"],
    manaCost: { U: 1 },
    effects: [
        {
            op: "scryReorder",
            player: "controller",
            count: 5,
            destination: "none",
        },
    ],
};

const withReorder = (
    id: string,
    patch: Partial<Extract<EffectOp, { op: "scryReorder" }>>
): CardDefinition => ({
    ...REORDER,
    id: `bot-reach-test:${id}`,
    name: `Bot Reach ${id}`,
    effects: [
        {
            ...(REORDER.effects![0] as Extract<
                EffectOp,
                { op: "scryReorder" }
            >),
            ...patch,
        },
    ],
});

/** The holder's cards the pose seeds beyond the filler pile, in `zone`. */
const holderCards = (def: CardDefinition, zone: "library" | "battlefield") =>
    botReachSpec(def).cards.filter((c) => c.owner === "me" && c.zone === zone);

describe("botReachSpec on a reorder of the holder's own library", () => {
    it("stocks the holder's library with spells", () => {
        expect(holderCards(REORDER, "library")).not.toHaveLength(0);
    });

    it("gives the holder the lands that cast the stocked spell", () => {
        const plain = holderCards(
            withReorder("bottoms", {
                destination: "library-bottom",
            }),
            "battlefield"
        ).length;
        expect(holderCards(REORDER, "battlefield").length).toBeGreaterThan(
            plain
        );
    });

    it("makes no claim for a scry that bottoms what it does not keep", () => {
        const scry = withReorder("scry", { destination: "library-bottom" });
        expect(holderCards(scry, "library")).toHaveLength(0);
    });

    it("makes no claim for a reorder someone else decides", () => {
        const fateseal = withReorder("fateseal", { chooser: "opponent" });
        expect(holderCards(fateseal, "library")).toHaveLength(0);
    });
});

describe("playBotReach on a reorder of the holder's own library", () => {
    it("plays it", () => {
        preloadDefinitions([REORDER]);
        expect(playBotReach(REORDER)).toEqual({ outcome: "played" });
    }, 600_000);
});
