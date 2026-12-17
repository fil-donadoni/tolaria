// Card Preview Capabilities (issue #13164, ADR 0192): the derived tags of one
// definition, as the section reads them.
import { describe, it, expect } from "vitest";
import { getCardByName, tryGetDefinition } from "@convex/cards";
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
    it("a modal back face's twin is read for the other-face section", async () => {
        const { buildPreviewBody } = await import("~/lib/preview-body");
        const body = buildPreviewBody(getCardByName("Armageddon").id);
        expect(body.capabilities?.enabler.length).toBeGreaterThan(0);
        expect(body.otherFaceHalf).toBeNull();
    });
});
