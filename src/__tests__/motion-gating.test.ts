/// <reference types="node" />
// Reduced-motion gating guard (issue #598, PRD #589).
//
// Every micro-motion animation MUST live behind
// `@media (prefers-reduced-motion: no-preference)` so that when the OS requests
// reduced motion, NOTHING animates (acceptance criterion #2). This is the one
// load-bearing accessibility invariant of the slice, and it lives in plain CSS
// (`src/index.css`) — jsdom can't evaluate media queries, so we assert it by
// reading the stylesheet text (via Node fs, the test runtime) and checking that
// each animation `@keyframes` is only ever *applied* inside the gated block.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
    MOTION_LOOP_TOKENS,
    MOTION_TOKENS,
    isMotionEasing,
} from "@/lib/design-tokens";

const css = readFileSync(resolve(process.cwd(), "src/index.css"), "utf8");

/** Extract the body of the (single) `@media (prefers-reduced-motion:
 *  no-preference)` block, brace-matched so nested rules are included. */
function reducedMotionBlock(source: string): string {
    const marker = "@media (prefers-reduced-motion: no-preference)";
    const start = source.indexOf(marker);
    expect(start, "reduced-motion media query is present").toBeGreaterThan(-1);
    const open = source.indexOf("{", start);
    let depth = 0;
    for (let i = open; i < source.length; i++) {
        if (source[i] === "{") depth++;
        else if (source[i] === "}") {
            depth--;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    throw new Error("unterminated reduced-motion media block");
}

describe("micro-motion is reduced-motion gated (issue #598)", () => {
    const gated = reducedMotionBlock(css);

    // The keyframe names that power the #598 micro-motion. Every `animation:`
    // that applies one of these must sit inside the gated block — never at the
    // top level where it would run regardless of the user's preference.
    const motionAnimations = [
        "runicSpin", // slow-rotating runic title ring
        "ambientBreath", // breathing warm/cool glows
        "kenBurns", // slow ken-burns on the background art
        "selectedPulse", // pulse on the selected Deck
        "arrivalGlow", // zone-arrival emphasis on a just-moved card
        "podBreathe", // controller pod's breath on the player's go (#11674)
        "ambientLiving", // the lobby's living ground (#11691)
    ];

    it.each(motionAnimations)(
        "applies the %s animation only inside the reduced-motion gate",
        (name) => {
            // It is defined as a keyframe and applied somewhere.
            expect(css).toContain(`@keyframes ${name}`);
            const appliedAnywhere = new RegExp(
                `animation:[^;]*\\b${name}\\b`
            ).test(css);
            expect(appliedAnywhere, `${name} is applied`).toBe(true);
            // ...and the application lives inside the gate.
            const appliedInGate = new RegExp(
                `animation:[^;]*\\b${name}\\b`
            ).test(gated);
            expect(
                appliedInGate,
                `${name} must be applied inside the reduced-motion gate`
            ).toBe(true);
        }
    );

    it("applies each motion animation ONLY inside the gate (none leak to top level)", () => {
        // Strip the gated block out, then assert no `animation:` referencing a
        // motion keyframe survives at the top level.
        const outsideGate = css.replace(gated, "");
        for (const name of motionAnimations) {
            const leaked = new RegExp(`animation:[^;]*\\b${name}\\b`).test(
                outsideGate
            );
            expect(
                leaked,
                `${name} must NOT be applied outside the reduced-motion gate`
            ).toBe(false);
        }
    });

    it("gates the deck-row hover-lift transform behind reduced-motion", () => {
        // The hover-lift translate is the only transform-on-hover for rows; it
        // must live in the gate so reduced-motion users get no lift.
        expect(gated).toContain(".deck-row-liftable:hover");
        expect(gated).toMatch(/\.deck-row-liftable:hover\s*\{[^}]*translateY/);
    });
});

// ─────────────────────────────────────────────────────────────────────────────
// Motion TOKENS (issue #2593, ADR 0101 §2).
//
// #598 gated micro-motion behind a media query. That covers ambient animation
// but not the other half of the acceptance criterion: an ordinary transition
// written as `160ms ease-out` inside a `no-preference` block honours the OS
// switch and IGNORES the user's explicit Settings choice (`[data-motion=
// "reduced"]`, #2595), because the media query never matches for them. A
// duration read from `--motion-*` honours both, with no media query of its
// own, which is what "test through the motion tokens" asks for.
//
// Read from the stylesheet text for the same reason as everything above:
// happy-dom evaluates no media queries and has no cascade to interrogate.
// ─────────────────────────────────────────────────────────────────────────────
describe("motion tokens drive reduced motion (issue #2593)", () => {
    // Every duration of the mirror, not a hand list (issue #11671): a new
    // duration token added without its collapse reds here. One-shots collapse
    // to 1ms (their end event still fires); loops to 0s (a 1ms infinite loop
    // strobes — a 0s one has a zero active duration and rests).
    const DURATIONS = MOTION_TOKENS.filter((t) => !isMotionEasing(t)).map(
        (t) => t.name
    );
    const collapsed = (token: string) =>
        MOTION_LOOP_TOKENS.includes(token) ? "0s" : "1ms";

    it("names the loops among the durations, and a 1ms loop nowhere", () => {
        for (const loop of MOTION_LOOP_TOKENS)
            expect(DURATIONS).toContain(loop);
        expect(css).not.toMatch(
            new RegExp(`(${MOTION_LOOP_TOKENS.join("|")}):\\s*1ms`)
        );
    });

    /** The body of `@media (prefers-reduced-motion: reduce)` — the collapse
     *  block, as opposed to the `no-preference` gate above. */
    function reduceBlock(): string {
        const marker = "@media (prefers-reduced-motion: reduce)";
        const start = css.indexOf(marker);
        expect(start, "reduce media query is present").toBeGreaterThan(-1);
        const open = css.indexOf("{", start);
        let depth = 0;
        for (let i = open; i < css.length; i++) {
            if (css[i] === "{") depth++;
            else if (css[i] === "}") {
                depth--;
                if (depth === 0) return css.slice(open + 1, i);
            }
        }
        throw new Error("unterminated reduce media block");
    }

    it("collapses every named duration under the OS reduce switch", () => {
        const block = reduceBlock();
        for (const token of DURATIONS)
            expect(
                block,
                `${token} must collapse under prefers-reduced-motion: reduce`
            ).toMatch(new RegExp(`${token}:\\s*${collapsed(token)};`));
    });

    it("collapses them again for the explicit Settings choice (#2595)", () => {
        const start = css.indexOf('[data-motion="reduced"] {');
        expect(start, "the Settings override rule is present").toBeGreaterThan(
            -1
        );
        const block = css.slice(start, css.indexOf("}", start));
        for (const token of DURATIONS)
            expect(
                block,
                `${token} must collapse under the Settings "reduced" choice`
            ).toMatch(new RegExp(`${token}:\\s*${collapsed(token)};`));
    });

    it("the deck-row lift transition reads the tokens, not a literal", () => {
        const start = css.indexOf(".deck-row-liftable {");
        expect(start).toBeGreaterThan(-1);
        const rule = css.slice(start, css.indexOf("}", start));
        expect(rule).toContain("var(--motion-fast)");
        expect(rule).toContain("var(--motion-ease-standard)");
        expect(rule).not.toMatch(/\d+ms(?!\))/);
    });

    it("the drag ghost's only transition is token-driven", () => {
        // The ghost's POSITION is never transitioned — it has to sit exactly
        // under the finger, and `document.elementFromPoint` resolves the drop
        // target there. What is transitioned is its drop-target response, and
        // that duration is a token so reduced motion collapses it.
        const start = css.indexOf("[data-drag-ghost] {");
        expect(start, "the drag-ghost rule is present").toBeGreaterThan(-1);
        const rule = css.slice(start, css.indexOf("}", start));
        expect(rule).toContain("transition: opacity var(--motion-fast)");
        for (const property of ["left", "top", "transform"])
            expect(rule).not.toContain(`transition: ${property}`);
    });
});

// ─────────────────────────────────────────────────────────────────────────────
// Press response (issue #11674): every button tone sinks on press, the
// primary plate sweeps; both ride the motion tokens so reduced motion lands
// the pressed state without a transition. The pod breathes on `--motion-breathe`.
// ─────────────────────────────────────────────────────────────────────────────
describe("press response and pod breath read the motion tokens (issue #11674)", () => {
    it("the button base transitions through tokens, never a literal duration", () => {
        const start = css.indexOf(".btn-base {");
        const rule = css.slice(start, css.indexOf("}", start));
        expect(rule).toContain("transform var(--motion-fast)");
        expect(rule).not.toMatch(/\d+(\.\d+)?m?s (ease|linear)/);
    });

    it("every tone is pressed through the one base rule, disabled excluded", () => {
        expect(css).toMatch(
            /\.btn-base:active:not\(:is\(:disabled, \[data-disabled\]\)\)\s*\{[^}]*translateY\(1px\)/
        );
    });

    it("the primary sweep is token-timed and only runs while pressed", () => {
        expect(css).toMatch(
            /\.btn-tone-primary:active:not\([^)]*\)\)::after\s*\{[^}]*translateX\(120%\);[^}]*var\(--motion-sweep\)/
        );
        const rest = css.slice(css.indexOf(".btn-tone-primary::after {"));
        expect(rest.slice(0, rest.indexOf("}"))).not.toContain("transition");
    });

    it("the pod breathes only on `data-cue=mine`, on the breathe token", () => {
        const rule = reducedMotionBlock(css).match(
            /\[data-controller-pod\]\[data-cue="mine"\]::after\s*\{[^}]*\}/
        );
        expect(rule, "breath rule lives inside the gate").not.toBeNull();
        expect(rule![0]).toContain("var(--motion-breathe)");
    });
});

// ─────────────────────────────────────────────────────────────────────────────
// The lobby (issue #11691): the ground's loops obey the Settings choice too,
// and the tile response rides the tokens.
// ─────────────────────────────────────────────────────────────────────────────
describe("the lobby's ground and tiles obey the motion preference (issue #11691)", () => {
    it("the Settings choice stops every ground layer, after the media gate", () => {
        const stop =
            /\[data-motion="reduced"\] \[data-ambient-ground\] > \* \{\s*animation: none;/;
        expect(css).toMatch(stop);
        // Equal specificity with the gated rules: source order decides.
        expect(css.search(stop)).toBeGreaterThan(
            css.indexOf("[data-ambient-ground] [data-ambient-art] {")
        );
    });

    it.each([".lobby-tile {", ".lobby-tile [data-tile-art] {"])(
        "%s transitions through tokens, never a literal duration",
        (selector) => {
            const start = css.indexOf(selector);
            expect(start).toBeGreaterThan(-1);
            const rule = css.slice(start, css.indexOf("}", start));
            expect(rule).toContain("var(--motion-");
            expect(rule).not.toMatch(/\d+m?s\b/);
        }
    );
});
