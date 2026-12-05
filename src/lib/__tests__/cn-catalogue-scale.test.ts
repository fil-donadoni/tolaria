// Issue #11625: `cn()` (tailwind-merge) must know the catalogue scale's names.
// Stock tailwind-merge reads `shadow-resting` as a shadow COLOUR and an
// unknown `rounded-*` / `type-*` as no group at all — so a caller's override
// either silently drops the token or leaves two conflicting classes behind.
import { describe, it, expect } from "vitest";
import { cn } from "@/lib/utils";

describe("cn() resolves the catalogue scale (issue #11625)", () => {
    it("a shadow level is a shadow, not a colour: a shadow colour keeps it", () => {
        expect(cn("shadow-resting", "shadow-black/40")).toBe(
            "shadow-resting shadow-black/40"
        );
    });

    it("a later shadow level replaces an earlier shadow", () => {
        expect(cn("shadow-lg", "shadow-floating")).toBe("shadow-floating");
    });

    it("the bevel is an inset shadow (issue #11671): it keeps an outer shadow and an inset colour, and replaces an earlier inset shadow", () => {
        expect(cn("inset-shadow-bevel", "shadow-raised")).toBe(
            "inset-shadow-bevel shadow-raised"
        );
        expect(cn("inset-shadow-bevel", "inset-shadow-black/40")).toBe(
            "inset-shadow-bevel inset-shadow-black/40"
        );
        expect(cn("inset-shadow-xs", "inset-shadow-bevel")).toBe(
            "inset-shadow-bevel"
        );
    });

    it("a later radius token replaces an earlier radius", () => {
        expect(cn("rounded-sm", "rounded-control")).toBe("rounded-control");
        expect(cn("rounded-panel", "rounded-round")).toBe("rounded-round");
    });

    it("the caps tracking replaces an earlier tracking", () => {
        expect(cn("tracking-wider", "tracking-caps")).toBe("tracking-caps");
    });

    it("a text step and a font size override each other, in either order", () => {
        expect(cn("text-sm", "type-body")).toBe("type-body");
        expect(cn("type-body", "text-xs")).toBe("text-xs");
        expect(cn("type-label", "type-secondary")).toBe("type-secondary");
    });

    it("a text step never displaces a text colour", () => {
        expect(cn("type-secondary", "text-text-muted")).toBe(
            "type-secondary text-text-muted"
        );
        expect(cn("text-text-muted", "type-secondary")).toBe(
            "text-text-muted type-secondary"
        );
    });
});
