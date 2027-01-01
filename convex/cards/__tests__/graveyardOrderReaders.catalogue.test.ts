// Catalogue guard (issue #15420) — every card whose Oracle text reads
// graveyard POSITION (CR 404.2: the top or bottom card of a graveyard, the
// cards above it) is classified an order reader by `isGraveyardOrderReader`,
// off its structured fields or a `readsGraveyardOrder` declaration. An
// unclassified one would let the CR 404.3 prompt gate skip an arrangement its
// owner's card reads.
import { describe, it, expect } from "vitest";
import { getAllCatalogueCards } from "../index";
import { isGraveyardOrderReader } from "../graveyardOrder";

/** "the top creature card of your graveyard", "the bottom card of target
 *  player's graveyard", "three or more creature cards above it", "a creature
 *  card directly above it". */
const POSITION_PHRASES: readonly RegExp[] = [
    /\b(top|bottom)\b( [a-z]+){0,3} cards? of (your|their|his or her|its owner's|target player's|that player's|an opponent's|each player's|a|target opponent's) graveyards?\b/i,
    /\bcards? (are )?(directly )?(above|below) (it|this card|them|that card)\b/i,
];

const readsPosition = (oracleText: string): boolean =>
    POSITION_PHRASES.some((phrase) => phrase.test(oracleText));

describe("order readers (CR 404.2) — catalogue classification", () => {
    it("classifies every card whose Oracle text reads graveyard position", () => {
        const readers = getAllCatalogueCards().filter((card) =>
            readsPosition(card.oracleText ?? "")
        );
        expect(readers.length).toBeGreaterThan(0);
        const unclassified = readers
            .filter((card) => !isGraveyardOrderReader(card))
            .map((card) => `${card.name} (${card.id})`);
        expect(unclassified).toEqual([]);
    });
});
