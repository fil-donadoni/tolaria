// What a deck entry previews as (issue #15161): its definition's text, its own
// printing's art.
import { describe, it, expect } from "vitest";
import { tryGetCardByName } from "@convex/cards/catalogue";
import { buildDeckPreviewBody } from "../deckPreviewBody";
import { buildPreviewBody } from "../preview-body";

const PRINTING = "aaaaaaaa-0000-4000-8000-000000000001";

describe("buildDeckPreviewBody", () => {
    it("reads an alternate printing's text off its definition, and keeps its art", () => {
        const body = buildDeckPreviewBody(PRINTING, {
            cardName: "Lightning Bolt",
        });
        expect(body.displayName).toBe("Lightning Bolt");
        expect(body.manaCost).toBe("{R}");
        expect(body.printedImageId?.id).toBe(PRINTING);
    });

    it("names a card the engine does not implement", () => {
        const body = buildDeckPreviewBody(PRINTING, {
            cardName: "Unprinted Thing",
        });
        expect(body.displayName).toBe("Unprinted Thing");
        expect(body.printedImageId?.id).toBe(PRINTING);
    });

    it("is the plain preview for a card the registry knows", () => {
        const { id } = tryGetCardByName("Lightning Bolt")!;
        expect(buildDeckPreviewBody(id)).toEqual(buildPreviewBody(id));
    });
});
