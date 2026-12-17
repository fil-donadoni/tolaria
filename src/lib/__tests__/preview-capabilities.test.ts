// Card Preview Capabilities (issue #13164, ADR 0192): the derived tags of one
// definition, as the section reads them.
import { describe, it, expect } from "vitest";
import { getCardByName, tryGetDefinition } from "@convex/cards";
import { modalBackFaceDefinitionId } from "@convex/cards/modalDfc";
import { buildPreviewBody } from "~/lib/preview-body";
import type { CardInstance } from "~/types/game";
import { buildPreviewCapabilities } from "~/lib/preview-capabilities";

const def = (name: string) => tryGetDefinition(getCardByName(name).id)!;

describe("buildPreviewCapabilities", () => {
    it("lists a goal with its magnitude and its admitted mark", () => {
        const caps = buildPreviewCapabilities(def("Armageddon"))!;
        const land = caps.enabler.find((r) => r.goal === "in-graveyard.land");
        expect(land?.admitted).toBe(true);
        const cheap = caps.enabler.find((r) => r.goal === "cheap-spell");
        expect(cheap?.admitted).toBe(false);
        expect(cheap?.magnitude?.value).toBe(4);
        expect(cheap?.magnitude?.unit).toBeTruthy();
    });

    it("names an unread shape with its site and reason", () => {
        const caps = buildPreviewCapabilities(def("Animate Artifact"))!;
        expect(caps.unread).toContainEqual(
            expect.objectContaining({
                site: "staticEffects[1]",
                family: "in-graveyard",
            })
        );
    });

    it("names an opaque body with no family", () => {
        const caps = buildPreviewCapabilities(def("Berserk"))!;
        expect(caps.unread).toContainEqual(
            expect.objectContaining({ site: "spell", family: null })
        );
    });

    it("is null without a definition and for a card with nothing derived", () => {
        expect(buildPreviewCapabilities(null)).toBeNull();
        expect(buildPreviewCapabilities(def("Plains"))).toBeNull();
    });
});

describe("buildPreviewBody carries the Capabilities", () => {
    const FRONT = getCardByName("Jennifer Walters").id;
    const TWIN = modalBackFaceDefinitionId(FRONT);

    it("a face of its own carries its tags; Plains carries none", () => {
        const body = buildPreviewBody(getCardByName("Armageddon").id);
        expect(body.capabilities?.enabler.length).toBeGreaterThan(0);
        expect(
            buildPreviewBody(getCardByName("Plains").id).capabilities
        ).toBeNull();
    });

    it("a modal front shows its back face's tags in the other-face section", () => {
        const body = buildPreviewBody(FRONT);
        expect(body.otherFaceHalf?.face).toBe("back");
        expect(body.otherFaceHalf?.capabilities).toEqual(
            buildPreviewCapabilities(tryGetDefinition(TWIN))
        );
        expect(body.otherFaceHalf?.capabilities).not.toBeNull();
    });

    it("a modal back shows the front's tags in the other-face section", () => {
        const body = buildPreviewBody(TWIN);
        expect(body.otherFaceHalf?.face).toBe("front");
        expect(body.otherFaceHalf?.capabilities).toEqual(
            buildPreviewCapabilities(tryGetDefinition(FRONT))
        );
        expect(body.otherFaceHalf?.capabilities).not.toBeNull();
    });

    it("a token carries none, on either face", () => {
        const body = buildPreviewBody(FRONT, {
            isToken: true,
        } as CardInstance);
        expect(body.capabilities).toBeNull();
        expect(body.otherFaceHalf?.capabilities).toBeNull();
    });
});
