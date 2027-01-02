// A token sized at resolution has no number to print (issue #15647).
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { tryGetCardByName } from "@convex/cards/catalogue";
import { deckTokens } from "~/lib/deck-page/deckTokens";
import DeckTokenFigure from "../deck-token-figure";

function tokensOf(name: string) {
    const def = tryGetCardByName(name);
    if (!def) throw new Error(`no such card: ${name}`);
    return deckTokens([
        { cardId: def.id, cardName: name, definitionId: def.id },
    ]);
}

afterEach(cleanup);

describe("DeckTokenFigure", () => {
    it("prints X/X for a token sized at resolution", () => {
        const [token] = tokensOf("Skyclave Apparition");
        render(<DeckTokenFigure token={token} prints={new Map()} />);
        expect(screen.getByText("X/X")).toBeTruthy();
    });

    it("prints the numbers of a fixed-size token", () => {
        const [token] = tokensOf("Call of the Herd");
        render(<DeckTokenFigure token={token} prints={new Map()} />);
        expect(screen.getByText("3/3")).toBeTruthy();
    });
});
