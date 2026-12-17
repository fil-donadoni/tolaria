// The v4 Button contract (ADR 0103 §3, PRD #2721, issue #2723).
//
// These assert the CLASS CONTRACT, never pixels: which tone recipe a variant
// resolves to, and which height rung a size resolves to. The colours those
// recipes paint are asserted where they are declared — `src/index.css`, parsed
// by `src/__tests__/design-tokens.test.ts` — because happy-dom resolves no
// custom property and would report every one of them as an empty string.
import { describe, it, expect } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { HOTKEYS } from "~/lib/hotkeys";
import { Button } from "../button";

/** Token-exact membership (issue #2666). A bare `toContain` on `className` is
 *  a raw substring match: `"btn-tone-primary"` would be satisfied by a longer
 *  sibling sharing the prefix, and `"min-h-12"` by `"min-h-120"`. */
function classTokens(el: Element): string[] {
    return el.className.split(/\s+/).filter(Boolean);
}

/** Renders into its OWN container and reads back from it — several rows below
 *  render more than one Button inside a single `it`, and a `screen`-scoped
 *  query would then match every button mounted so far in that test. */
function renderButton(props: React.ComponentProps<typeof Button> = {}) {
    const { container } = render(<Button {...props}>Press</Button>);
    return container.querySelector('[data-slot="button"]')!;
}

describe("Button — v4 tones (ADR 0103 §3)", () => {
    // "primary = opaque ivory plate; secondary = hairline; ghost = text;
    // danger = danger hairline". The NAMES are unchanged from v3 — 67 files
    // import this component and none of them moved — only the material each
    // name resolves to.
    it.each([
        ["primary", "btn-tone-primary"],
        ["pending", "btn-tone-pending"],
        ["secondary", "btn-tone-secondary"],
        ["destructive", "btn-tone-destructive"],
        ["ghost", "btn-tone-ghost"],
    ] as const)("variant %s resolves to the %s recipe", (variant, recipe) => {
        expect(classTokens(renderButton({ variant }))).toContain(recipe);
    });

    // Issue #11624: the five tones ARE the family — navigation is a real
    // link (`.text-link`), never a button tone.
    it("offers no link tone (a type error, checked by tsc)", () => {
        // @ts-expect-error the `link` tone is retired (issue #11624)
        const tokens = classTokens(renderButton({ variant: "link" }));
        expect(tokens.some((t) => t.includes("underline"))).toBe(false);
    });

    it("defaults to the primary plate when no variant is given", () => {
        expect(classTokens(renderButton())).toContain("btn-tone-primary");
    });

    // Every button, whatever its tone, is on the shared base (the display
    // face, the rounded rectangle, the transition) and carries a VISIBLE
    // focus ring. The ring was 1.41:1 before the accent remap; losing it
    // again is a keyboard-navigation regression no visual review would catch.
    // Issue #11625: the ring is the ONE `:focus-visible` rule (unlayered, so
    // it outranks any utility the button could carry — its old
    // `focus-visible:outline-*` utilities were dead under it).
    it("every variant keeps the shared base and paints the one focus ring", () => {
        for (const variant of [
            "primary",
            "secondary",
            "destructive",
            "ghost",
        ] as const) {
            const tokens = classTokens(renderButton({ variant }));
            expect(tokens, variant).toContain("btn-base");
            expect(
                tokens.filter((t) => /^focus(-visible)?:/.test(t)),
                variant
            ).toEqual([]);
        }
    });
});

describe("Button — three sizes, an icon-only square in each (issue #11624)", () => {
    // The names say what each rung is FOR; the values are today's (the
    // rename moved no pixel): `regular` was `sm`, `small` was `xs`, `large`
    // was `default`.
    it("the retired size names are type errors (checked by tsc)", () => {
        const retired = [
            // @ts-expect-error `sm` is now `regular` (issue #11624)
            renderButton({ size: "sm" }),
            // @ts-expect-error `xs` is now `small`
            renderButton({ size: "xs" }),
            // @ts-expect-error `default` is now `large`
            renderButton({ size: "default" }),
            // @ts-expect-error `lg` folded into `large`
            renderButton({ size: "lg" }),
            // @ts-expect-error `icon` is now `icon-large`
            renderButton({ size: "icon" }),
            // @ts-expect-error `icon-sm` is now `icon-regular`
            renderButton({ size: "icon-sm" }),
            // @ts-expect-error `icon-xs` is now `icon-small`
            renderButton({ size: "icon-xs" }),
        ];
        expect(retired).toHaveLength(7);
    });

    it("defaults to the regular rung, on the dense control token", () => {
        expect(classTokens(renderButton())).toContain(
            "min-h-[var(--control-h-sm)]"
        );
        expect(classTokens(renderButton({ size: "regular" }))).toContain(
            "min-h-[var(--control-h-sm)]"
        );
    });

    // The rung is `max(--control-h, 40px)`, NOT a flat 40px. `--control-h` is
    // 44px on a coarse pointer (WCAG 2.5.8) and 32px on a fine one, so the
    // `max()` raises the desktop rung to 40 and leaves the touch rung at 44.
    // A flat 40px would have SHRUNK every touch target by 4px — the one
    // direction this rung must never move.
    it("the large rung floors at 40px without shrinking the touch rung", () => {
        expect(classTokens(renderButton({ size: "large" }))).toContain(
            "min-h-[max(var(--control-h),40px)]"
        );
    });

    // Issue #2792: the dense rungs keep their fixed-px plate on a fine pointer
    // and carry the `--touch-min` floor (0px fine, 44px coarse) on both axes.
    it.each(["small", "icon-small", "icon-regular", "icon-large"] as const)(
        "size %s carries the --touch-min floor, not the large rung",
        (size) => {
            const tokens = classTokens(renderButton({ size }));
            expect(tokens).toContain("min-h-[var(--touch-min)]");
            expect(tokens).toContain("min-w-[var(--touch-min)]");
            expect(tokens).not.toContain("min-h-[max(var(--control-h),40px)]");
        }
    );

    it.each([
        ["icon-small", "size-6"],
        ["icon-regular", "size-7"],
        ["icon-large", "size-8"],
    ] as const)("the %s square is %s, no padding", (size, square) => {
        const tokens = classTokens(renderButton({ size }));
        expect(tokens).toContain(square);
        expect(tokens).toContain("p-0");
    });
});

describe("Button — keycap option (issue #11624; the keycap never names it, issues #9088, #9833)", () => {
    // Since PR #8958 gave Pass Turn the text shortcut `P`, a text hint leaked
    // into the accessible name ("Pass Turn [P]") and `check:ui`'s game-board
    // assertion — `role=button name="Pass Turn"` — stopped finding it.
    it.each([
        ["passTurn", "P"],
        ["passPriority", "Space"],
        ["passUntilAction", "Enter"],
    ] as const)(
        "a %s keycap leaves the accessible name as the label alone",
        (id, aria) => {
            render(<Button keycap={HOTKEYS[id]}>Pass Turn</Button>);
            const button = screen.getByRole("button", { name: "Pass Turn" });
            expect(button.getAttribute("aria-keyshortcuts")).toBe(aria);
            cleanup();
        }
    );

    it("draws the declared key as the shared keycap after the label", () => {
        render(<Button keycap={HOTKEYS.passTurn}>Pass Turn</Button>);
        const button = screen.getByRole("button", { name: "Pass Turn" });
        const cap = button.querySelector('[data-slot="keycap"]');
        expect(cap?.getAttribute("aria-hidden")).toBe("true");
        expect(cap?.querySelector('[data-slot="kbd"]')?.textContent).toBe("P");
        expect(button.textContent).not.toContain("[P]");
        cleanup();
    });

    it("no keycap, no cap and no aria-keyshortcuts", () => {
        render(<Button>Pass</Button>);
        const button = screen.getByRole("button", { name: "Pass" });
        expect(button.hasAttribute("aria-keyshortcuts")).toBe(false);
        expect(button.querySelector('[data-slot="keycap"]')).toBeNull();
        cleanup();
    });
});

describe("Button — disabled plate", () => {
    // The disabled look is an OPAQUE low-contrast plate, not a faded one:
    // `opacity` on a plate over card art leaks the art through the label.
    // Issue #11625: the plate is the shared `control-disabled` recipe, the
    // one every control wears (its values: design-tokens.test.ts).
    it("carries the shared disabled recipe", () => {
        const btn = renderButton({ disabled: true, variant: "primary" });
        const tokens = classTokens(btn);
        expect(tokens).toContain("control-disabled");
        expect(tokens.filter((t) => /^disabled:/.test(t))).toEqual([]);
        expect(btn.hasAttribute("disabled")).toBe(true);
    });
});
