// The portrait vertical budget (#1760) must TILE: no band may overlap the one
// below it, and in particular the viewer battlefield must stop at the TOP of
// the hand strip — the regression that hid the lands/noncreatures back row
// under a full hand, making those lands untappable.
//
// jsdom has no layout engine, so the assertions below resolve the published
// `calc()` expressions themselves against a phone-sized board and a range of
// bar heights (the bar's command row wraps, so its height is state-dependent).
// That is a real geometry check, not a string comparison.
import { describe, it, expect } from "vitest";
import {
    ABOVE_CONTROLLER_BAR,
    CONTROLLER_BAR_CLEARANCE_EXPR,
} from "~/lib/controller-bar-metrics";
import { BAND_V_PAD, CARD_HEIGHT, CARD_WIDTH } from "~/lib/board-layout";
import {
    PORTRAIT_HAND_BAND_H,
    PORTRAIT_HAND_BAND_VAR,
    PORTRAIT_HAND_CARD_W_MAX,
    PORTRAIT_MIDLINE_VAR,
    PORTRAIT_OPP_HAND_BAND_H,
    PORTRAIT_OPP_HAND_BAND_VAR,
    PORTRAIT_OPPONENT_BF_BOTTOM_VAR,
    PORTRAIT_OPPONENT_HAND_BAND,
    PORTRAIT_OPPONENT_SEAT_ANCHOR,
    PORTRAIT_OPPONENT_SEAT_W,
    PORTRAIT_VIEWER_BF_BOTTOM_VAR,
    PORTRAIT_VIEWER_CHROME_BOTTOM_VAR,
    portraitBandVars,
    portraitHandMetrics,
} from "~/lib/portrait-board-bands";

/** The battlefield's OWN scale-from-height math (`bandedRowsLayout`,
 *  `board-layout.ts`): two bands (the creature row + the split lands/other
 *  back row) share the battlefield's height equally, each capped to a
 *  `maxScale` so a full-height card fits its slice, and the card renders at
 *  `CARD_WIDTH * maxScale`. This is the SAME computation
 *  `board-battlefield.tsx`'s `layout()` calls — converting a row height to an
 *  on-screen card width via this function (rather than eyeballing row-height
 *  thresholds) is what makes the 44px touch-target assertions below a REAL
 *  check of tappability, not a proxy. */
function bandedCardWidth(bandHeightPx: number): number {
    const maxScale = Math.max(
        0.1,
        Math.min(1, (bandHeightPx - BAND_V_PAD) / CARD_HEIGHT)
    );
    return CARD_WIDTH * maxScale;
}

// ── A minimal CSS length evaluator ────────────────────────────────────────────
// Handles exactly the grammar this module emits: calc(), parentheses, + - * /,
// px / rem / % lengths, and the two custom properties involved.

function tokenize(expr: string): string[] {
    return expr.match(/[\d.]+(?:px|rem|%)?|[()+\-*/]/g) ?? [];
}

/** Recursive-descent evaluator over `tokens`, returning px. */
function evaluate(tokens: string[], boardHeight: number): number {
    let i = 0;
    const literal = (t: string): number => {
        if (t.endsWith("rem")) return parseFloat(t) * 16;
        if (t.endsWith("%")) return (parseFloat(t) / 100) * boardHeight;
        return parseFloat(t);
    };
    const factor = (): number => {
        const t = tokens[i++];
        if (t === "(") {
            const v = sum();
            i++; // ")"
            return v;
        }
        if (t === "-") return -factor();
        return literal(t as string);
    };
    const product = (): number => {
        let v = factor();
        while (tokens[i] === "*" || tokens[i] === "/") {
            const op = tokens[i++];
            const rhs = factor();
            v = op === "*" ? v * rhs : v / rhs;
        }
        return v;
    };
    const sum = (): number => {
        let v = product();
        while (tokens[i] === "+" || tokens[i] === "-") {
            const op = tokens[i++];
            const rhs = product();
            v = op === "+" ? v + rhs : v - rhs;
        }
        return v;
    };
    return sum();
}

type Board = { height: number; barHeight: number };

/** Resolve one published band value to px, substituting the custom properties
 *  the same way the browser's cascade would. */
function resolve(value: string, board: Board): number {
    const vars = portraitBandVars() as Record<string, string>;
    const substituted = value
        .replace(/var\(--controller-bar-h,\s*8rem\)/g, `${board.barHeight}px`)
        .replace(
            new RegExp(`var\\(${PORTRAIT_HAND_BAND_VAR}\\)`, "g"),
            vars[PORTRAIT_HAND_BAND_VAR] as string
        )
        .replace(
            new RegExp(`var\\(${PORTRAIT_OPP_HAND_BAND_VAR}\\)`, "g"),
            vars[PORTRAIT_OPP_HAND_BAND_VAR] as string
        )
        .replace(/calc/g, "");
    return evaluate(tokenize(substituted), board.height);
}

/** Every band's top/bottom edge, measured from the TOP of the board (px). */
function bandBoxes(board: Board) {
    const vars = portraitBandVars() as Record<string, string>;
    const handH = resolve(vars[PORTRAIT_HAND_BAND_VAR] as string, board);
    const oppHandH = resolve(vars[PORTRAIT_OPP_HAND_BAND_VAR] as string, board);
    const midline = resolve(vars[PORTRAIT_MIDLINE_VAR] as string, board);
    const oppBfBottom = resolve(
        vars[PORTRAIT_OPPONENT_BF_BOTTOM_VAR] as string,
        board
    );
    const viewerBfBottom = resolve(
        vars[PORTRAIT_VIEWER_BF_BOTTOM_VAR] as string,
        board
    );
    const clearance = resolve(`calc${CONTROLLER_BAR_CLEARANCE_EXPR}`, board);
    return {
        // The opponent's strip is its OWN, smaller band since #1875 —
        // backs only, so the viewer-sized band wasted board height on it.
        opponentHand: { top: 0, bottom: oppHandH },
        opponentBattlefield: {
            top: oppHandH,
            bottom: board.height - oppBfBottom,
        },
        viewerBattlefield: {
            top: midline,
            bottom: board.height - viewerBfBottom,
        },
        viewerHand: {
            top: board.height - clearance - handH,
            bottom: board.height - clearance,
        },
        bar: { top: board.height - clearance, bottom: board.height },
    };
}

// A 390×844 phone: `main` is the viewport, the bar measures ~106px on one line
// and ~150px once its command row wraps (DECLARE_ATTACKERS).
const PHONE: Board[] = [
    { height: 844, barHeight: 106 },
    { height: 844, barHeight: 150 },
    { height: 667, barHeight: 106 },
];

describe("portrait band budget tiles without overlap (#1760)", () => {
    it.each(PHONE)(
        "viewer battlefield stops flush at the top of the hand strip (h=$height bar=$barHeight)",
        (board) => {
            // THE #1760 regression: the battlefield used to end ~140px below
            // the hand strip's top. No seat chrome is reserved between them
            // since the phone seat became a ring (issue #13112).
            const b = bandBoxes(board);
            expect(b.viewerBattlefield.bottom).toBeCloseTo(b.viewerHand.top, 5);
        }
    );

    it.each(PHONE)(
        "no band overlaps its neighbour, top to bottom (h=$height bar=$barHeight)",
        (board) => {
            const b = bandBoxes(board);
            const order = [
                b.opponentHand,
                b.opponentBattlefield,
                b.viewerBattlefield,
                b.viewerHand,
                b.bar,
            ];
            for (let i = 0; i + 1 < order.length; i++) {
                expect(order[i]!.bottom).toBeLessThanOrEqual(
                    order[i + 1]!.top + 1e-6
                );
                expect(order[i]!.bottom).toBeGreaterThan(order[i]!.top);
            }
            expect(order.at(-1)!.bottom).toBeCloseTo(board.height, 5);
        }
    );

    it.each(PHONE)(
        "both battlefields get the same height (h=$height bar=$barHeight)",
        (board) => {
            const b = bandBoxes(board);
            const opp =
                b.opponentBattlefield.bottom - b.opponentBattlefield.top;
            const viewer = b.viewerBattlefield.bottom - b.viewerBattlefield.top;
            expect(viewer).toBeCloseTo(opp, 5);
            expect(viewer).toBeGreaterThan(0);
        }
    );

    it("keeps the whole viewer battlefield clear of the hand for a 7-card hand", () => {
        // The hand strip is a fixed band: past the scroll threshold the portrait
        // hand scrolls horizontally instead of getting taller, so a 7-card hand
        // occupies exactly the band the battlefield already reserves. The back
        // row (lands + other noncreatures) is centred at 0.74 of the
        // battlefield band — the deepest point any permanent reaches.
        const BACK_ROW_CENTER_Y_FRAC = 0.74;
        for (const board of PHONE) {
            const b = bandBoxes(board);
            const height = b.viewerBattlefield.bottom - b.viewerBattlefield.top;
            const backRowCenter =
                b.viewerBattlefield.top + BACK_ROW_CENTER_Y_FRAC * height;
            expect(backRowCenter).toBeLessThan(b.viewerHand.top);
            // and its row slice (half the band) also clears the hand
            expect(b.viewerBattlefield.top + height).toBeLessThanOrEqual(
                b.viewerHand.top
            );
        }
    });

    // #1814 round-2 review, finding 4: the original version of this check
    // filtered the 667px board out of the ">80px" sweep with a bare
    // `PHONE.filter(...)` and gave the excluded board a loose window — a
    // silent skip. The 667×106 phone then sat a few px under 80 as a
    // documented shortfall; #1875 (the smaller opponent hand band folds
    // ~half the freed space into each battlefield, ~+11.7px per row on this
    // board) lifted it to ~90px, so ALL PHONE combos now clear the target
    // and no board needs a carve-out here at all.
    it.each(PHONE)(
        "leaves the viewer battlefield a usable (>80px) band (h=$height bar=$barHeight)",
        (board) => {
            const b = bandBoxes(board);
            const rowHeight =
                (b.viewerBattlefield.bottom - b.viewerBattlefield.top) / 2;
            expect(rowHeight).toBeGreaterThan(80);
        }
    );
});

describe("battlefield card width stays tappable (#1814 round-2 review — hard constraint)", () => {
    // Finding 1 of the round-2 review: a fixed WORST-CASE reservation sized
    // to the desktop nameplate (5.5rem/88px) shrank the viewer battlefield's
    // rows to ~63px on a 667×106 phone — a 120×168 card scaled down to
    // 35×49px, under the 44px touch-target floor. `bandedCardWidth` (above)
    // runs the SAME row-height → card-width math `board-battlefield.tsx`
    // does, so this is a real tappability check, not a row-height proxy.
    it.each(PHONE)(
        "renders battlefield cards >= 44px wide (h=$height bar=$barHeight)",
        (board) => {
            const b = bandBoxes(board);
            const bfHeight =
                b.viewerBattlefield.bottom - b.viewerBattlefield.top;
            // Two bands (creature row + the split lands/other back row)
            // share the battlefield equally — the same split
            // `board-battlefield.tsx`'s `bandedRowsLayout` call uses.
            const rowHeight = bfHeight / 2;
            expect(bandedCardWidth(rowHeight)).toBeGreaterThanOrEqual(44);
        }
    );
});

describe("the opponent's seat ring by their hand (issue #13112)", () => {
    // Tailwind spacing: `right-N` = N × 0.25rem; the piles column sits at
    // `right-2` with 44px chips, the ring is 44px (`size-11`).
    const rem = (value: string) => parseFloat(value);
    const RING_PX = 44;
    const PILES_RIGHT_PX = 8;
    const PILE_CHIP_PX = 44;

    it("the hand strip ends PORTRAIT_OPPONENT_SEAT_W short of the right edge", () => {
        expect(PORTRAIT_OPPONENT_HAND_BAND).toContain(
            `right-[${PORTRAIT_OPPONENT_SEAT_W}]`
        );
        expect(PORTRAIT_OPPONENT_HAND_BAND).not.toMatch(/\bright-0\b/);
    });

    it("the ring sits clear of the piles column and inside the room the strip gave up", () => {
        const right = PORTRAIT_OPPONENT_SEAT_ANCHOR.match(/\bright-(\d+)\b/);
        expect(right).not.toBeNull();
        const ringRightPx = Number(right![1]) * 4;
        // Clear of the piles column (its left edge is 52px from the edge)…
        expect(ringRightPx).toBeGreaterThanOrEqual(
            PILES_RIGHT_PX + PILE_CHIP_PX
        );
        // …and its left edge inside the strip's give-up, so no card is
        // covered.
        expect(ringRightPx + RING_PX).toBeLessThanOrEqual(
            rem(PORTRAIT_OPPONENT_SEAT_W) * 16
        );
        // Vertically centred in the opponent's hand band.
        expect(PORTRAIT_OPPONENT_SEAT_ANCHOR).toContain(
            "top-[calc(var(--portrait-opp-hand-h)/2)]"
        );
        expect(PORTRAIT_OPPONENT_SEAT_ANCHOR).toContain("-translate-y-1/2");
    });
});

describe("band budget is derived, not hand-tuned", () => {
    it("reserves the hand band and the measured bar in the battlefield inset", () => {
        const vars = portraitBandVars() as Record<string, string>;
        const inset = vars[PORTRAIT_VIEWER_BF_BOTTOM_VAR] as string;
        // Both inputs must appear via their named vars — a literal px
        // reservation spliced in directly (rather than composed through
        // `var(...)`) is the bug this sweep exists to catch.
        expect(inset).toContain("var(--controller-bar-h");
        expect(inset).toContain(`var(${PORTRAIT_HAND_BAND_VAR})`);
        expect(inset).not.toMatch(/\d+px/);
    });

    it("publishes each seat's hand band as its own named constant (#1875 — the opponent's is deliberately smaller)", () => {
        // Pre-#1875 the two strips shared one band; the opponent's hand only
        // ever renders backs, so it now gets a smaller band of its own. Both
        // published values must be the module's exported constants (no
        // inline literal drift), and the opponent's must actually be the
        // smaller of the two — equal bands would silently undo the reclaim.
        const vars = portraitBandVars() as Record<string, string>;
        expect(vars[PORTRAIT_HAND_BAND_VAR]).toBe(PORTRAIT_HAND_BAND_H);
        expect(vars[PORTRAIT_OPP_HAND_BAND_VAR]).toBe(PORTRAIT_OPP_HAND_BAND_H);
        expect(parseFloat(PORTRAIT_OPP_HAND_BAND_H)).toBeLessThan(
            parseFloat(PORTRAIT_HAND_BAND_H)
        );
    });

    it("folds the hand-band difference into the midline split, so both battlefields stay equal (#1875)", () => {
        // The viewer's inset
        // alone carries the full (taller) viewer hand band, so the midline
        // must absorb half the DIFFERENCE between the two hand bands or the
        // viewer battlefield ends up shorter than the opponent's.
        const vars = portraitBandVars() as Record<string, string>;
        const midline = vars[PORTRAIT_MIDLINE_VAR] as string;
        expect(midline).toContain(`var(${PORTRAIT_HAND_BAND_VAR})`);
        expect(midline).toContain(`- var(${PORTRAIT_OPP_HAND_BAND_VAR})`);
        expect(midline).toContain("/ 2");
    });

    it("the viewer's floating seat chrome anchors at the hand band's top edge", () => {
        const vars = portraitBandVars() as Record<string, string>;
        const bottom = vars[PORTRAIT_VIEWER_CHROME_BOTTOM_VAR] as string;
        expect(bottom).toContain("var(--controller-bar-h");
        expect(bottom).toContain(`var(${PORTRAIT_HAND_BAND_VAR})`);
    });

    it("pins the composable clearance to the class spelling (#1759 seam)", () => {
        expect(ABOVE_CONTROLLER_BAR).toBe(
            `bottom-[calc${CONTROLLER_BAR_CLEARANCE_EXPR.replace(/\s+/g, "")}]`
        );
    });
});

describe("portrait hand card metrics (#1770 follow-up from #1790)", () => {
    it("stays at the historical max on a tall-enough board", () => {
        // 844 / 667 (the two boards this budget targets that clear the
        // overflow threshold below) both leave the fixed card unclamped.
        expect(portraitHandMetrics(844).cardWidth).toBe(
            PORTRAIT_HAND_CARD_W_MAX
        );
        expect(portraitHandMetrics(667).cardWidth).toBe(
            PORTRAIT_HAND_CARD_W_MAX
        );
    });

    it("clamps below the 665px threshold — 106.4/0.16 — where the fixed card overflowed the band", () => {
        // The regression: a 76px-wide (106.4px-tall) card on a 16% band
        // shorter than 106.4px overflows the band's TOP edge. 665px is exact:
        // 0.16 * 665 = 106.4.
        const { cardWidth } = portraitHandMetrics(600);
        expect(cardWidth).toBeLessThan(PORTRAIT_HAND_CARD_W_MAX);
        // The derived card's height never exceeds the ACTUAL band height.
        const bandHeightPx = 600 * 0.16;
        expect((cardWidth * 7) / 5).toBeLessThanOrEqual(bandHeightPx);
    });

    it("scales the overlap with the derived width, keeping the historical ratio", () => {
        const { cardWidth, overlap } = portraitHandMetrics(500);
        expect(cardWidth).toBeLessThan(PORTRAIT_HAND_CARD_W_MAX);
        expect(overlap).toBe(Math.round(cardWidth * (26 / 76)));
    });

    it("never produces a degenerate (zero or negative) card on a very short board", () => {
        const { cardWidth, overlap } = portraitHandMetrics(50);
        expect(cardWidth).toBeGreaterThan(0);
        expect(overlap).toBeGreaterThanOrEqual(0);
        expect(overlap).toBeLessThan(cardWidth);
    });

    it("derives the opponent seat's backs from its OWN smaller band (#1875)", () => {
        // Same math, the opponent's fraction: the card can never be taller
        // than the band that hosts it (#1790), which since #1875 is
        // `PORTRAIT_OPP_HAND_BAND_H` for the opponent's strip. On every
        // supported board the derived back is strictly smaller than the
        // viewer's card at the same height.
        for (const h of [844, 667, 600]) {
            const viewer = portraitHandMetrics(h);
            const opp = portraitHandMetrics(h, "opponent");
            const oppBandPx = h * (parseFloat(PORTRAIT_OPP_HAND_BAND_H) / 100);
            expect((opp.cardWidth * 7) / 5).toBeLessThanOrEqual(oppBandPx);
            expect(opp.cardWidth).toBeLessThan(viewer.cardWidth);
            expect(opp.cardWidth).toBeGreaterThan(0);
            expect(opp.overlap).toBe(Math.round(opp.cardWidth * (26 / 76)));
        }
    });

    it("the explicit viewer seat is the default (existing callers keep their sizing)", () => {
        expect(portraitHandMetrics(844, "viewer")).toEqual(
            portraitHandMetrics(844)
        );
    });
});

describe("short-viewport wrap combo (#1770 follow-up from #1790)", () => {
    // The one combo `PHONE` deliberately excludes: a 667px board (the
    // shortest phone this budget targets) combined with the bar's WRAPPED
    // two-line state (150px, e.g. mid DECLARE_ATTACKERS). Tiling still holds
    // — the bands are arithmetically FORCED to, whatever the absolute sizes
    // — and the row now clears the ~80px legibility floor too (~79px while a
    // nameplate band was reserved, ~67px before #1875).

    const SHORT_WRAPPED: Board = { height: 667, barHeight: 150 };

    it("still tiles without overlap", () => {
        const b = bandBoxes(SHORT_WRAPPED);
        const order = [
            b.opponentHand,
            b.opponentBattlefield,
            b.viewerBattlefield,
            b.viewerHand,
            b.bar,
        ];
        for (let i = 0; i + 1 < order.length; i++) {
            expect(order[i]!.bottom).toBeLessThanOrEqual(
                order[i + 1]!.top + 1e-6
            );
            expect(order[i]!.bottom).toBeGreaterThan(order[i]!.top);
        }
        expect(order.at(-1)!.bottom).toBeCloseTo(SHORT_WRAPPED.height, 5);
    });

    it("clears the ~80px legibility floor since no seat band is reserved (issue #13112)", () => {
        // The reserved nameplate band used to stack on top of this combo's
        // wrapped-bar shortfall, leaving the row at ~79px. With the phone
        // seat a ring (in the bar / at the end of the opponent's hand
        // strip), half its ~26px returns to each battlefield.
        const b = bandBoxes(SHORT_WRAPPED);
        const rowHeight =
            (b.viewerBattlefield.bottom - b.viewerBattlefield.top) / 2;
        expect(rowHeight).toBeGreaterThan(80);
    });

    it("clears the 44px card floor even on this combo since #1875 (previously the one documented ~38px shortfall)", () => {
        // This used to be the ONE combo under the 44px hard touch-target
        // floor (a two-line bar on the shortest supported phone, mid
        // `DECLARE_ATTACKERS`) — documented at ~38px rather than silently
        // filtered. The smaller opponent hand band (#1875) returns ~11.7px
        // to each battlefield row on this board, lifting the card to ~46px:
        // the floor now holds on EVERY supported combo, including this one.
        const b = bandBoxes(SHORT_WRAPPED);
        const bfHeight = b.viewerBattlefield.bottom - b.viewerBattlefield.top;
        const cardWidth = bandedCardWidth(bfHeight / 2);
        expect(cardWidth).toBeGreaterThanOrEqual(44);
    });
});
