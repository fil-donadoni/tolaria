// "Whenever [you / an opponent / a player] mills a <type> card" and
// "whenever one or more <type> cards are milled" — the card-milled trigger head
// (CR 701.17a: a player mills by putting cards from the top of their library
// into their graveyard, so the miller is the milled card's owner).
//
//  1. ACCEPTED — each printed miller reads as the head's scope, the card noun
//     as its type filter, and "one or more" as one firing per batch
//     (CR 603.2c).
//  2. REFUSED — the neighbours no reading spells: a narrowing the event does
//     not snapshot ("legendary"), a count ("two cards"), a non-card noun,
//     and "a player mills one or more" (Zellix), one occurrence per player
//     who milled, which no batch fold counts (CR 603.2c).
//
// No GOLDEN fixture: every corpus card with this head (Glowing One, Infesting
// Radroach, Mirelurk Queen, Screeching Scorchbeast, The Wise
// Mothman) carries another line the grammar refuses, so none compiles whole.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { oracleCard } from "./oracle.fixture";

function compile(oracleText: string) {
    return compileCard(
        oracleCard({
            name: "Mill Watcher",
            manaCost: "{1}{B}",
            typeLine: "Enchantment",
            oracleText,
        })
    );
}

function headOf(oracleText: string): unknown {
    const outcome = compile(oracleText);
    if (outcome.state === "unparsed") return outcome.gaps[0]?.reason;
    return outcome.definition.triggerDescriptors?.[0]?.head;
}

describe("card-milled head (CR 701.17a)", () => {
    it.each([
        [
            "Whenever a player mills a nonland card",
            {
                kind: "card-milled",
                scope: "any",
                filter: { excludeTypes: ["Land"] },
            },
        ],
        [
            "Whenever an opponent mills a nonland card",
            {
                kind: "card-milled",
                scope: "opponents",
                filter: { excludeTypes: ["Land"] },
            },
        ],
        [
            "Whenever you mill a creature card",
            {
                kind: "card-milled",
                scope: "yours",
                filter: { types: ["Creature"] },
            },
        ],
        [
            "Whenever a player mills a card",
            { kind: "card-milled", scope: "any" },
        ],
        // CR 603.2c — "one or more": one firing per batch.
        [
            "Whenever you mill one or more creature cards",
            {
                kind: "card-milled",
                scope: "yours",
                filter: { types: ["Creature"] },
                oncePerEventBatch: true,
            },
        ],
        [
            "Whenever one or more nonland cards are milled",
            {
                kind: "card-milled",
                scope: "any",
                filter: { excludeTypes: ["Land"] },
                oncePerEventBatch: true,
            },
        ],
    ] as const)("%s", (words, head) => {
        expect(headOf(`${words}, you gain 1 life.`)).toEqual(head);
    });

    it.each([
        "Whenever a player mills a legendary card, you gain 1 life.",
        "Whenever a player mills two cards, you gain 1 life.",
        // CR 603.2c — one occurrence per player who milled: no batch fold.
        "Whenever a player mills one or more creature cards, you gain 1 life.",
        // CR 603.2c — the article and the noun agree in number.
        "Whenever a player mills a creature cards, you gain 1 life.",
        "Whenever you mill one or more creature card, you gain 1 life.",
        "Whenever a player mills a nonland permanent, you gain 1 life.",
        "Whenever a nonland card is milled, you gain 1 life.",
        "Whenever one or more nonland cards are milled by you, you gain 1 life.",
    ])("refuses %s", (text) => {
        expect(compile(text).state).toBe("unparsed");
    });
});
