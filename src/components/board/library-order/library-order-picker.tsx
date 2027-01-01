// The ordered top-of-library drag picker (scry / surveil / ponder) — the real
// UI, folded in from the throwaway `prototype/scry`. Rebuilt on the HAND's
// reorder mechanism (pointer capture + DEFERRED commit) rather than a dnd
// library: the card's DOM node never moves during a drag (it stays keyed by
// INSTANCE id, only its transform changes), so pointer capture is never dropped
// mid-gesture — the same trick that makes the hand smooth.
//
// One continuous strip: [ second zone ][ library mock ][ top zone ]. Which side
// of the library a card is released on decides its destination:
//   • Scry    (`library-bottom`) — second zone = BOTTOM of library (fused fan).
//   • Surveil (`graveyard`)      — second zone = GRAVEYARD (detached dashed box).
//   • Ponder  (`none`)           — no second zone (all kept, order only).
// Rightmost = top of library (drawn first). On confirm the picker submits the
// kept cards topmost-first as `cardInstanceIds` and the rest as `secondZoneIds`.
//
// `distribute` mode (Impulse / Stock Up, `look-distribute`) reuses the same
// strip with different chrome: the RIGHT zone is the KEEP pile — labelled
// HAND or TOP OF LIBRARY per `distribute.keepTo` (issue #2070, Thassa's
// Oracle) — constrained to exactly `keep` cards, and the LEFT zone is the
// ordered BOTTOM. Cards start in the BOTTOM zone; the player pulls exactly
// `keep` up to the keep pile. On confirm the kept cards go out as
// `cardInstanceIds`, the bottom cards (ordered) as `secondZoneIds`.
import { Button } from "~/components/ui/button";
import { useCallback, useMemo, useRef, useState } from "react";
import type {
    LookDistributeDestination,
    LookDistributeKeepTo,
} from "@convex/gre/types";
import {
    canAddCategorizedPick,
    type PickCategory,
} from "@convex/gre/categorizedPick";
import { SLOT_SPRING } from "~/lib/board-motion";
import { Hand, Skull, Swords } from "lucide-react";
import { activateTileOnKey } from "~/lib/card-tile-keyboard";
import { cardDefName } from "~/lib/restricted-mana";
import { useMinimizedChoice } from "~/hooks/useMinimizedChoice";
import { useLateElementWidth } from "~/hooks/useLateElementWidth";
import { useViewportHeight } from "~/hooks/useViewportHeight";
import { useViewportWidth } from "~/hooks/useViewportWidth";
import {
    fitTileWidth,
    libraryStripShrinksAt,
    FOCUSED_CHOICE_PHONE_CHROME_X,
    STRIP_WRAPPER_PADDING_X,
} from "~/lib/reorder-strip-width";
import OrderCard from "./order-card";
import DeckMock from "./deck-mock";
import LibraryLayersIcon from "./library-layers-icon";
import ZoneSlot from "./zone-slot";
import {
    CARD_W,
    naturalTileWidthAt,
    MIN_CARD_W,
    cardHeightFor,
    deckWidthFor,
    BOTTOM_OVERLAP,
    LIB_OVERLAP,
    LIFT,
    DRAG_START_PX,
    REVEAL,
    fanScale,
    largeTileWidthAt,
} from "./constants";
import { insertionIndex, stripLayout, type Zone } from "./layout";
import { useEdgeAutoScroll } from "./useEdgeAutoScroll";
import FocusedChoice from "~/components/ui/focused-choice";
import { focusedChoiceHeading } from "~/lib/focused-choice";

/** Zone label chrome (phase 2, winner A): every picker zone declares its name
 *  + ordering hint + icon up front — the fused text labels under the strip are
 *  gone (they were the Narset hand/top confusion). */
type ZoneMeta = {
    title: string;
    hint: string;
    /** Where its cards go, as the Done button says it. */
    words: string;
    icon:
        | "library-top"
        | "library-bottom"
        | "hand"
        | "graveyard"
        | "battlefield";
};

function ZoneLabel({ meta, accent }: { meta: ZoneMeta; accent: boolean }) {
    const Icon =
        meta.icon === "hand"
            ? Hand
            : meta.icon === "graveyard"
              ? Skull
              : Swords;
    return (
        <div
            className={`flex items-center gap-2 rounded-sm border px-2 py-1 ${
                accent
                    ? "border-accent/50 bg-accent-soft/20 text-accent-strong"
                    : "border-border-subtle bg-surface-elevated/40 text-text-muted"
            }`}
        >
            {meta.icon === "library-top" || meta.icon === "library-bottom" ? (
                <LibraryLayersIcon
                    layer={meta.icon === "library-top" ? "top" : "bottom"}
                />
            ) : (
                <Icon className="h-4 w-4" />
            )}
            <div className="leading-tight">
                <p className="type-label font-bold whitespace-nowrap">
                    {meta.title}
                </p>
                <p className="type-secondary opacity-80 short-viewport:hidden">
                    {meta.hint}
                </p>
            </div>
        </div>
    );
}

const META_LIBRARY_TOP: ZoneMeta = {
    title: "Top of library",
    hint: "1 is drawn first",
    icon: "library-top",
    words: "on top",
};
const META_LIBRARY_BOTTOM: ZoneMeta = {
    title: "Bottom of library",
    hint: "leftmost ends up deepest",
    icon: "library-bottom",
    words: "on the bottom",
};
const META_HAND: ZoneMeta = {
    title: "Your hand",
    hint: "cards you keep",
    icon: "hand",
    words: "in hand",
};
/** `keepTo: "library-top"` chrome (issue #2070, Thassa's Oracle) — the
 *  "distribute" mode's keep pile when the kept card(s) go back on top of the
 *  library instead of to hand. Same icon/family as `META_LIBRARY_TOP` (it
 *  IS the library's top) but its own hint text: "distribute" mode's keep
 *  pile is capped at `keep`, unlike the order-top modes' uncapped top zone. */
const META_LIBRARY_TOP_KEEP: ZoneMeta = {
    title: "Top of library",
    hint: "cards you keep",
    icon: "library-top",
    words: "on top",
};
/** `keepTo: "battlefield"` chrome (issue #3249, Aang, at the Crossroads) — the
 *  keep pile when the kept card is PUT onto the battlefield, never cast. */
const META_BATTLEFIELD_KEEP: ZoneMeta = {
    title: "Battlefield",
    hint: "put onto the battlefield",
    icon: "battlefield",
    words: "onto the battlefield",
};
const META_HAND_POOL: ZoneMeta = {
    title: "Your hand",
    hint: "source pool",
    icon: "hand",
    words: "in hand",
};
const META_GRAVEYARD: ZoneMeta = {
    title: "Graveyard",
    hint: "leaves the library",
    icon: "graveyard",
    words: "to the graveyard",
};
/** `graveyardOrder` chrome (CR 404.3, issue #9554) — the one zone of the
 *  order-only strip when the cards being arranged sit on top of a graveyard. */
const META_GRAVEYARD_TOP: ZoneMeta = {
    title: "Top of graveyard",
    hint: "rightmost = topmost",
    icon: "graveyard",
    words: "to the graveyard",
};
const META_EXILE: ZoneMeta = {
    title: "Exile",
    hint: "removed from the game",
    icon: "graveyard",
    words: "to exile",
};

/** A phone on its side: as short as `short-viewport` (`src/index.css`). */
const SHORT_VIEWPORT_H = 500;

/** The desktop card width for `count` cards in a box `boxW` wide, or null on a
 *  phone and before the box is measured. The strip is as wide as its widest
 *  split (`stripLayout`), so the size never changes while cards move. */
function largeStripCardWidth(
    count: number,
    zones: { hasSecond: boolean; detached: boolean; detachRight: boolean },
    boxW: number,
    viewportW: number,
    viewportH: number
): number | null {
    if (boxW <= 0 || libraryStripShrinksAt(viewportW)) return null;
    if (viewportH <= SHORT_VIEWPORT_H) return null;
    return fitTileWidth({
        stripWidthAt: (w) =>
            stripLayout(
                count,
                0,
                count,
                zones.hasSecond,
                zones.detached,
                zones.detachRight,
                w
            ).stripW,
        naturalTileW: largeTileWidthAt(boxW, viewportH),
        minTileW: CARD_W,
        availableWidth: boxW - 2 * STRIP_WRAPPER_PADDING_X.desktop,
    });
}

/** The library, the labels and the zone boxes move as the cards do. */
const SLIDE = `left ${SLOT_SPRING.cssDuration} ${SLOT_SPRING.cssEasing}, width ${SLOT_SPRING.cssDuration} ${SLOT_SPRING.cssEasing}`;

export type LookedAtCard = { instanceId: string; defId: string };

type Drag = {
    id: string;
    /** Live strip-local pointer x. */
    pointerX: number;
    /** pointer − card center at grab time, so the card tracks the pointer 1:1. */
    grabOffsetX: number;
};

const clamp = (v: number, lo: number, hi: number) =>
    Math.min(hi, Math.max(lo, v));

/** Zone chrome per destination (labels/hints/detach flags). */
function chromeFor(destination: LookDistributeDestination): {
    leftMeta: ZoneMeta | null;
    rightMeta: ZoneMeta;
    hasSecond: boolean;
    detached: boolean;
} {
    switch (destination) {
        case "library-bottom":
            return {
                leftMeta: META_LIBRARY_BOTTOM,
                rightMeta: META_LIBRARY_TOP,
                hasSecond: true,
                detached: false,
            };
        case "graveyard":
            return {
                leftMeta: META_GRAVEYARD,
                rightMeta: META_LIBRARY_TOP,
                hasSecond: true,
                detached: true,
            };
        case "exile":
            // Unreachable in practice (an `exile` destination always routes to
            // the grid pick, never the drag picker) — kept only so the widened
            // `LookDistributeDestination` prop type is exhaustively handled.
            return {
                leftMeta: META_EXILE,
                rightMeta: META_LIBRARY_TOP,
                hasSecond: true,
                detached: true,
            };
        case "none":
            return {
                leftMeta: null,
                rightMeta: META_LIBRARY_TOP,
                hasSecond: false,
                detached: false,
            };
    }
}

export default function LibraryOrderPicker({
    lookedAt,
    destination,
    prompt,
    submitting,
    distribute,
    putBack,
    graveyardOrder,
    onConfirm,
}: {
    lookedAt: LookedAtCard[];
    destination: LookDistributeDestination;
    prompt: string;
    submitting: boolean;
    /** `look-distribute` mode (Impulse / Stock Up / Thassa's Oracle): the
     *  RIGHT zone is the KEEP pile (up to `keep` cards), the LEFT zone the
     *  ordered bottom. Omit for the scry/surveil/ponder order-top modes.
     *  `min` (default = `keep`) is the floor: for an OPTIONAL "you may" dig
     *  (Narset, min 0) the player can submit with fewer than `keep` kept.
     *  `eligibleIds`, when present, restricts which looked-at cards may enter
     *  the KEEP zone (Narset's "noncreature, nonland" filter) — a
     *  non-eligible card is bounced back to the BOTTOM if dragged onto the
     *  keep side. `keepTo` (issue #2070) — `"hand"` (default, every card
     *  before #2070), `"library-top"` (Thassa's Oracle) or `"battlefield"`
     *  (Aang, at the Crossroads, issue #3249) — labels the keep zone "Your
     *  hand", "Top of library" or "Battlefield"; purely cosmetic, the submit
     *  shape is identical either way (the GRE, not the picker, applies the
     *  actual move). `categories` (issue #1364, Atraxa) is the CATEGORIZED
     *  keep: at most one card per category and each card claimable by only
     *  one of them, so a drag onto the keep pile that would leave no
     *  injective card → category assignment is bounced back to the BOTTOM.
     *  Legality runs through the shared `categorizedPick` matching the
     *  server validates the submit with, never a re-derived client rule. */
    distribute?: {
        keep: number;
        min?: number;
        eligibleIds?: string[];
        keepTo?: LookDistributeKeepTo;
        categories?: PickCategory[];
    };
    /** `putBack` mode (Brainstorm, CR 401.4): the LEFT zone is the HAND (source
     *  pool), the RIGHT zone the TOP OF LIBRARY — pull up to `keep` cards onto
     *  the top and order them (right = topmost). The top zone is HARD-CAPPED at
     *  `keep`; leftover hand cards move nowhere (`onConfirm`'s second array is
     *  ignored by the caller). `min` (default = `keep`, the exact Brainstorm
     *  shape) is the FLOOR: a RANGED put-back (Sylvan Library's `rangedTopdeck`,
     *  CR 119.4 — put back or pay life per kept card, issue #1691) passes
     *  `min` 0 so the player may put none back, or the CR 119.4 floor when they
     *  cannot pay for every kept card. Mutually exclusive with `distribute`. */
    putBack?: { keep: number; min?: number };
    /** `graveyardOrder` mode (CR 404.3, issue #9554): order-only, like Ponder's
     *  `none`, over cards on top of a GRAVEYARD — the zone reads "Top of
     *  graveyard", no library mock is drawn, and an "Order randomly" button
     *  under the strip asks the server for a seeded random order. Pass
     *  `destination: "none"` with it. */
    graveyardOrder?: { onOrderRandomly: () => void };
    /** `topTopmostFirst` = kept cards, topmost first (or the HAND cards in
     *  `distribute` mode / the cards put on top in `putBack` mode); `secondIds`
     *  = the rest, ordered, sent to the destination (empty for `none` and
     *  ignored by the `putBack` caller). Both are INSTANCE ids. */
    onConfirm: (topTopmostFirst: string[], secondIds: string[]) => void;
}) {
    // The container hides without unmounting, so the drag order survives a
    // look at the board (issue #315).
    const { isMinimized, minimize } = useMinimizedChoice();

    // `distribute` mode's LEFT zone follows `destination` (issue #1101,
    // Reviving Vapors): `library-bottom` (Impulse / Stock Up / Narset) reads
    // BOTTOM, fused with the library fan like scry's own bottom leg;
    // `graveyard` reads GRAVEYARD and detaches, mirroring Surveil's own
    // graveyard leg in the non-distribute `chromeFor` branch below. The RIGHT
    // (keep) zone reads HAND, TOP OF LIBRARY or BATTLEFIELD per
    // `distribute.keepTo` (issue #2070, Thassa's Oracle; issue #3249, Aang) —
    // `keepTo` defaults to `"hand"` (every card shipped before #2070) when the
    // caller omits it.
    const keepTo = distribute?.keepTo ?? "hand";
    const chrome = distribute
        ? {
              leftMeta:
                  destination === "graveyard"
                      ? META_GRAVEYARD
                      : destination === "exile"
                        ? META_EXILE
                        : META_LIBRARY_BOTTOM,
              rightMeta:
                  keepTo === "hand"
                      ? META_HAND
                      : keepTo === "battlefield"
                        ? META_BATTLEFIELD_KEEP
                        : META_LIBRARY_TOP_KEEP,
              hasSecond: true,
              detached: destination === "graveyard" || destination === "exile",
          }
        : putBack
          ? {
                leftMeta: META_HAND_POOL,
                rightMeta: META_LIBRARY_TOP,
                hasSecond: true,
                // Detached so the HAND pool reads as its own zone, set apart
                // from the library with the wider gap (GAP_DETACHED).
                detached: true,
            }
          : graveyardOrder
            ? { ...chromeFor("none"), rightMeta: META_GRAVEYARD_TOP }
            : chromeFor(destination);
    const { leftMeta, rightMeta, hasSecond, detached } = chrome;
    // The distribute KEEP zone is DETACHED from the library mock (QA Narset)
    // whenever it leaves the library — HAND or BATTLEFIELD (issue #3249): a
    // real gap + an accent panel instead of the fused under-deck tuck, so
    // "drag right" never reads as "top of library". A `keepTo: "library-top"`
    // keep zone (Thassa's Oracle) stays UN-detached — it fuses with the
    // library mock like the ordinary order-top modes, because it genuinely IS
    // the library top.
    const detachRight = distribute !== undefined && keepTo !== "library-top";

    // Both `distribute` and `putBack` are "pool" modes: every card starts in the
    // LEFT (`second`) zone and the player pulls exactly `keep` into the RIGHT
    // (`top`) zone. `putBack` additionally HARD-CAPS the top zone at `keep`.
    const poolMode = distribute !== undefined || putBack !== undefined;
    const keep = distribute?.keep ?? putBack?.keep;
    const topCap = putBack ? putBack.keep : undefined;
    // Optional-dig floor (Narset): the hand may hold as few as `min`. The
    // mandatory dig and Brainstorm's put-back keep the exact-`keep` requirement
    // (min === keep); a RANGED put-back (Sylvan Library, issue #1691) passes its
    // own `min` — 0 at a healthy life total, the CR 119.4 floor otherwise.
    const minKeep = distribute
        ? (distribute.min ?? distribute.keep)
        : (putBack?.min ?? keep);
    // Hand-eligible allow-list (Narset's "noncreature, nonland"): a card outside
    // it can never sit in the HAND (top) zone. Undefined = every card eligible.
    // The array ref is stable across renders (from the projected choice), so the
    // drop-resolution memo below keys on it directly and builds the Set inside.
    const eligibleIds = distribute?.eligibleIds;
    const categories = distribute?.categories;

    const defById = useMemo(
        () => Object.fromEntries(lookedAt.map((c) => [c.instanceId, c.defId])),
        [lookedAt]
    );

    // Committed order (instance ids), stored LEFT→RIGHT with rightmost = top of
    // library. In order-top mode `lookedAt` arrives top-to-bottom (index 0 =
    // current top) and is REVERSED into the fan so the current top card sits
    // rightmost — confirming without any drag reproduces the original order
    // exactly. In `distribute` mode every card starts in the BOTTOM (left) zone
    // in look order; the player pulls exactly `keep` up to the HAND (right)
    // zone. Dragging moves cards between the two arrays ON RELEASE only
    // (deferred commit).
    const [top, setTop] = useState<string[]>(() =>
        poolMode ? [] : [...lookedAt].reverse().map((c) => c.instanceId)
    );
    const [second, setSecond] = useState<string[]>(() =>
        poolMode ? lookedAt.map((c) => c.instanceId) : []
    );
    const [drag, setDrag] = useState<Drag | null>(null);

    const containerRef = useRef<HTMLDivElement>(null);
    /** The strip's horizontal scroll container (`overflow-x-auto`) — the
     *  element edge auto-scroll moves (issue #9813). */
    const scrollerRef = useRef<HTMLDivElement>(null);
    const press = useRef<{
        id: string;
        pointerId: number;
        startX: number;
        startY: number;
        grabOffsetX: number;
        active: boolean;
        /** Latest pointer client x — auto-scroll re-derives the strip-local
         *  position from it when the strip scrolls under a still pointer. */
        lastClientX: number;
    } | null>(null);

    /** Set when a drag gesture just committed, so the click the browser may
     *  still fire after release never toggles the card (issue #9995). */
    const dragEndedRef = useRef(false);

    const localX = useCallback((clientX: number) => {
        const rect = containerRef.current?.getBoundingClientRect();
        return clientX - (rect?.left ?? 0);
    }, []);

    // Responsive tile width (issue #1765): a 5+ card scry strip at the
    // natural CARD_W overflows a 390px phone viewport and gets cut off on the
    // right. Shrink the tile width so the strip's CURRENT (non-drag) shape
    // fits the live viewport, floored at MIN_CARD_W for readability — below
    // the floor the strip stops shrinking and its own horizontal scroll
    // (`overflow-x-auto`) is the fallback instead. `fitTileWidth` only needs
    // this layout's OWN footprint function (its docs: the total strip width is
    // affine in the tile width regardless of the zones/gaps below), so no
    // hardcoded pixel width lives in this component's math. `availableWidth`
    // is what the Focused Choice box leaves the strip on a phone
    // (`FOCUSED_CHOICE_PHONE_CHROME_X`), so even a 3-card scry fits 390px.
    //
    // Desktop/tablet (issue #9813): never below the natural CARD_W
    // whatever the batch size (above it, `largeStripCardWidth`), and the horizontal scroll plus
    // edge auto-scroll (below) carry a large reorder. Only a phone fits: in
    // portrait by width, in landscape by height (`naturalTileWidthAt`).
    const viewportW = useViewportWidth();
    const viewportH = useViewportHeight();
    const naturalCardW = naturalTileWidthAt(viewportH);
    const { ref: boxRef, width: boxW } = useLateElementWidth<HTMLDivElement>();
    const count = lookedAt.length;
    const largeCardW = useMemo(
        () =>
            largeStripCardWidth(
                count,
                { hasSecond, detached, detachRight },
                boxW,
                viewportW,
                viewportH
            ),
        [count, hasSecond, detached, detachRight, boxW, viewportW, viewportH]
    );
    const fittedCardW = useMemo(
        () =>
            !libraryStripShrinksAt(viewportW)
                ? naturalCardW
                : fitTileWidth({
                      stripWidthAt: (w) =>
                          stripLayout(
                              count,
                              second.length,
                              top.length,
                              hasSecond,
                              detached,
                              detachRight,
                              w
                          ).stripW,
                      naturalTileW: naturalCardW,
                      minTileW: MIN_CARD_W,
                      availableWidth: viewportW - FOCUSED_CHOICE_PHONE_CHROME_X,
                  }),
        [
            count,
            second.length,
            top.length,
            hasSecond,
            detached,
            detachRight,
            viewportW,
            naturalCardW,
        ]
    );
    const cardW = largeCardW ?? fittedCardW;
    const cardH = cardHeightFor(cardW);
    const labelsInStrip = largeCardW !== null;

    // ---- Live drop resolution (pure; recomputed each render while dragging) ----
    const view = useMemo(() => {
        if (!drag) {
            const layout = stripLayout(
                count,
                second.length,
                top.length,
                hasSecond,
                detached,
                detachRight,
                cardW
            );
            const place = new Map<string, { x: number; z: number }>();
            second.forEach((id, i) =>
                place.set(id, { x: layout.center("second", i), z: 10 + i })
            );
            top.forEach((id, i) =>
                place.set(id, { x: layout.center("top", i), z: 200 + i })
            );
            return {
                layout,
                place,
                dragX: 0,
                _commit: null as null | {
                    destZone: Zone;
                    dropIndex: number;
                },
            };
        }

        const top0 = top.filter((id) => id !== drag.id);
        const second0 = second.filter((id) => id !== drag.id);

        const hit = stripLayout(
            count,
            second0.length,
            top0.length,
            hasSecond,
            detached,
            detachRight,
            cardW
        );
        let destZone: Zone =
            hasSecond && drag.pointerX < hit.libCenter ? "second" : "top";
        // putBack cap (CR 401.4, exactly `keep` on top): the top zone holds at
        // most `topCap` cards. A HAND→top drag into an already-full top is
        // rejected (the card stays in HAND); a within-top reorder still works
        // because `top0` excludes the dragged card, so its length is under cap.
        if (
            topCap !== undefined &&
            destZone === "top" &&
            top0.length >= topCap
        ) {
            destZone = "second";
        }
        // Hand-eligibility (Narset): a non-eligible card dragged onto the HAND
        // (top) side is bounced back to the BOTTOM — it can only be bottomed.
        if (
            destZone === "top" &&
            eligibleIds !== undefined &&
            !eligibleIds.includes(drag.id)
        ) {
            destZone = "second";
        }
        // Categorized keep (Atraxa, issue #1364): a card whose addition would
        // leave the hand pile unmatchable (a second creature with nothing else
        // to seat it) is bounced back to the BOTTOM. `top0` already excludes
        // the dragged card, so a within-hand reorder is never blocked.
        if (
            destZone === "top" &&
            categories !== undefined &&
            !canAddCategorizedPick(categories, top0, drag.id)
        ) {
            destZone = "second";
        }
        const destArr = destZone === "second" ? second0 : top0;
        const layout = stripLayout(
            count,
            second0.length + (destZone === "second" ? 1 : 0),
            top0.length + (destZone === "top" ? 1 : 0),
            hasSecond,
            detached,
            detachRight,
            cardW
        );
        const dropIndex = insertionIndex(
            layout,
            destZone,
            destArr.length,
            drag.pointerX
        );

        const nextTop = [...top0];
        const nextSecond = [...second0];
        (destZone === "second" ? nextSecond : nextTop).splice(
            dropIndex,
            0,
            drag.id
        );

        const place = new Map<string, { x: number; z: number }>();
        nextSecond.forEach((id, i) =>
            place.set(id, { x: layout.center("second", i), z: 10 + i })
        );
        nextTop.forEach((id, i) =>
            place.set(id, { x: layout.center("top", i), z: 200 + i })
        );

        const dragX = clamp(
            drag.pointerX - drag.grabOffsetX,
            cardW / 2,
            layout.stripW - cardW / 2
        );

        return {
            layout,
            place,
            dragX,
            _commit: { destZone, dropIndex } as null | {
                destZone: Zone;
                dropIndex: number;
            },
        };
    }, [
        drag,
        top,
        second,
        hasSecond,
        detached,
        detachRight,
        topCap,
        eligibleIds,
        categories,
        count,
        cardW,
    ]);

    // ---- Gesture (mirrors the hand's activation feel; no cast branch) ----
    const onPointerDown = useCallback(
        (e: React.PointerEvent<HTMLDivElement>, id: string) => {
            if (e.button !== 0 || submitting) return;
            dragEndedRef.current = false;
            const zone = top.includes(id) ? "top" : "second";
            const idx = (zone === "top" ? top : second).indexOf(id);
            const layout = stripLayout(
                count,
                second.length,
                top.length,
                hasSecond,
                detached,
                detachRight,
                cardW
            );
            const center = layout.center(zone, idx);
            press.current = {
                id,
                pointerId: e.pointerId,
                startX: e.clientX,
                startY: e.clientY,
                grabOffsetX: localX(e.clientX) - center,
                active: false,
                lastClientX: e.clientX,
            };
        },
        [
            top,
            second,
            hasSecond,
            detached,
            detachRight,
            count,
            cardW,
            localX,
            submitting,
        ]
    );

    const onPointerMove = useCallback(
        (e: React.PointerEvent<HTMLDivElement>) => {
            const p = press.current;
            if (!p) return;
            p.lastClientX = e.clientX;
            if (!p.active) {
                if (
                    Math.hypot(e.clientX - p.startX, e.clientY - p.startY) <
                    DRAG_START_PX
                )
                    return;
                p.active = true;
                e.currentTarget.setPointerCapture(p.pointerId);
            }
            setDrag({
                id: p.id,
                pointerX: localX(e.clientX),
                grabOffsetX: p.grabOffsetX,
            });
        },
        [localX]
    );

    // ---- Edge auto-scroll (issue #9813) ----
    // The strip scrolled under the pointer (auto-scroll frame, wheel, manual
    // scroll) without a pointermove: re-derive the strip-local pointer x from
    // the last client x — `localX` reads the container's LIVE rect, which
    // already carries the new `scrollLeft` — so the gap preview, the zone
    // side (library-mock hit-test) and the commit-on-release all follow the
    // card to where it visually is. Bails out on an unchanged x.
    const refreshDragPointer = useCallback(() => {
        const p = press.current;
        if (!p?.active) return;
        const pointerX = localX(p.lastClientX);
        setDrag((d) => (d && d.pointerX !== pointerX ? { ...d, pointerX } : d));
    }, [localX]);
    const getPointerClientX = useCallback(
        () => (press.current?.active ? press.current.lastClientX : null),
        []
    );
    // Scrolls only the outer container — pointer capture stays on the strip
    // container, so neither mouse nor touch loses the gesture mid-scroll.
    useEdgeAutoScroll({
        active: drag !== null,
        scrollerRef,
        getPointerClientX,
        onScrolled: refreshDragPointer,
    });

    const commit = useCallback(() => {
        const p = press.current;
        press.current = null;
        if (!p || !p.active) {
            setDrag(null);
            return;
        }
        dragEndedRef.current = true;
        const c = view._commit;
        setDrag(null);
        if (!c) return;
        const top0 = top.filter((id) => id !== p.id);
        const second0 = second.filter((id) => id !== p.id);
        if (c.destZone === "second") {
            second0.splice(c.dropIndex, 0, p.id);
        } else {
            top0.splice(c.dropIndex, 0, p.id);
        }
        setTop(top0);
        setSecond(second0);
    }, [view, top, second]);

    const onPointerUp = useCallback(
        (e: React.PointerEvent<HTMLDivElement>) => {
            if (
                press.current &&
                e.currentTarget.hasPointerCapture(press.current.pointerId)
            ) {
                e.currentTarget.releasePointerCapture(press.current.pointerId);
            }
            commit();
        },
        [commit]
    );

    const onLostPointerCapture = useCallback(
        (e: React.PointerEvent<HTMLDivElement>) => {
            // Touch-only trap: a touch pointerdown gives the pressed CARD
            // implicit pointer capture, so our first setPointerCapture on the
            // CONTAINER (drag activation) transfers it — firing
            // `lostpointercapture` on the card, which bubbles here and used to
            // commit() instantly, killing the drag on its first move (the
            // "card jumps away" mobile glitch). Only the CONTAINER itself
            // losing capture may commit; the card→container transfer must not.
            if (e.target !== e.currentTarget) return;
            if (press.current) commit();
        },
        [commit]
    );

    // `distribute` / `putBack` require the HAND (right) zone to hold between
    // `minKeep` and `keep` cards before Done is legal (the engine enforces the
    // same count; gating here avoids a rejected submit). A mandatory dig and an
    // exact `putBack` (Brainstorm) pin min === keep; a ranged `putBack` (Sylvan
    // Library) passes its own `min`; an optional dig (Narset) sets minKeep 0 so
    // the player may decline. order-top modes accept any split.
    const confirmDisabled =
        submitting ||
        (keep !== undefined
            ? top.length > keep || top.length < (minKeep ?? keep)
            : false);

    // ---- Click / keyboard path (issue #9995, WCAG 2.1.1) ----
    // Same destination rules as a drag release: the pool-mode caps, the
    // eligibility allow-list and the categorized keep all gate a move to the
    // TOP zone, so the keyboard can never reach a state a drag cannot.
    const toggleCard = (id: string) => {
        if (submitting || !hasSecond) return;
        if (top.includes(id)) {
            setTop(top.filter((x) => x !== id));
            setSecond([...second, id]);
            return;
        }
        const top0 = top;
        if (topCap !== undefined && top0.length >= topCap) return;
        if (eligibleIds !== undefined && !eligibleIds.includes(id)) return;
        if (
            categories !== undefined &&
            !canAddCategorizedPick(categories, top0, id)
        )
            return;
        setSecond(second.filter((x) => x !== id));
        setTop([...top0, id]);
    };
    // Left→right order, rightmost = topmost: ArrowRight moves one slot right.
    const shiftCard = (id: string, delta: -1 | 1) => {
        if (submitting) return;
        const inTop = top.includes(id);
        const arr = [...(inTop ? top : second)];
        const i = arr.indexOf(id);
        const j = i + delta;
        if (i < 0 || j < 0 || j >= arr.length) return;
        [arr[i], arr[j]] = [arr[j], arr[i]];
        (inTop ? setTop : setSecond)(arr);
    };
    const onCardKeyDown = (e: React.KeyboardEvent<HTMLElement>, id: string) => {
        // Keys handled here never reach the board's window hotkeys: Space is
        // the controller's pass/confirm key and would submit the choice.
        if (activateTileOnKey(e, () => toggleCard(id))) {
            e.stopPropagation();
            return;
        }
        if (e.target !== e.currentTarget) return;
        if (e.altKey || e.ctrlKey || e.metaKey) return;
        if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
            e.preventDefault();
            e.stopPropagation();
            shiftCard(id, e.key === "ArrowLeft" ? -1 : 1);
        }
    };

    const handleConfirm = () => {
        if (confirmDisabled) return;
        // Rightmost = topmost, so reverse the left→right `top` array.
        const topTopmostFirst = [...top].reverse();
        onConfirm(topTopmostFirst, hasSecond ? second : []);
    };

    const containerH = cardH + LIFT;
    const { title, subtitle } = focusedChoiceHeading(
        prompt,
        putBack
            ? "Put back on top"
            : graveyardOrder
              ? "Order your graveyard"
              : distribute
                ? "Choose cards to keep"
                : "Arrange the cards"
    );

    // `FocusedChoice` portals to <body>: on the portrait board this picker
    // mounts inside BoardPileChips' `hidden` wrapper, and `fixed` does not
    // escape an ancestor that is unrendered.
    return (
        // surface-form: focused-choice
        <FocusedChoice
            collapsed={isMinimized}
            onCollapse={minimize}
            title={title}
            subtitle={subtitle}
            counter={
                keep !== undefined ? `${top.length} of ${keep}` : undefined
            }
            confirm={{
                label: "Done",
                hint: hasSecond
                    ? `${top.length} ${rightMeta.words}, ${second.length} ${leftMeta?.words}`
                    : undefined,
                onClick: handleConfirm,
                disabled: confirmDisabled,
            }}
        >
            <div ref={boxRef} className="w-full min-w-0">
                <div className="mx-auto flex w-fit min-w-[min(100%,34rem)] max-w-full flex-col gap-4 short-viewport:gap-2">
                    {/* Zone labels ABOVE the strip (phase 2, winner A): every zone
                    declares name + ordering hint + icon before you drag. The
                    right zone is the accent one when it's YOURS (hand). */}
                    {!labelsInStrip && (
                        <div className="flex items-start justify-between gap-4 px-2">
                            {leftMeta ? (
                                <ZoneLabel meta={leftMeta} accent={false} />
                            ) : (
                                <span />
                            )}
                            <ZoneLabel meta={rightMeta} accent={detachRight} />
                        </div>
                    )}

                    {/* overflow-x-auto (issue #1765): the strip shrinks its tile
                    width to fit first (`fitTileWidth`), but a strip that still
                    can't fit even at the readability floor (MIN_CARD_W) falls
                    back to an obvious horizontal scroll rather than clipping
                    cards off-screen — mirrors TriggerOrderPrompt's own
                    fallback. On desktop/tablet (issue #9813) the tiles never
                    shrink, so this scroll carries every large reorder, and
                    holding a dragged card near either edge auto-scrolls it
                    (`useEdgeAutoScroll`). The dragged card's `dragX` is clamped within
                    `stripW` (never past either strip edge), so a drag never
                    fights the scroll. Horizontal padding gives the scaled edge
                    cards + their drop-shadow room to breathe; on a phone the
                    strip runs to the box's edge instead.
                    `justify-center-safe` (not `justify-center`, review fix):
                    plain `justify-center` on an overflowing flex child clamps
                    `scrollLeft` at 0 the moment the centered content is wider
                    than the viewport, making the LEFT half of the strip —
                    the BOTTOM/GRAVEYARD drop zone — permanently unreachable
                    by scroll. `safe center` (CR-of-CSS: falls back to `start`
                    alignment when the content overflows) keeps both ends
                    scrollable. */}
                    <div
                        ref={scrollerRef}
                        onScroll={refreshDragPointer}
                        className="flex justify-center-safe overflow-x-auto overflow-y-hidden px-0 pb-8 pt-2 sm:px-10 short-viewport:pt-0 short-viewport:pb-2"
                    >
                        <div
                            ref={containerRef}
                            className={`relative shrink-0 touch-none select-none ${labelsInStrip ? "mt-14" : ""}`}
                            style={{
                                width: view.layout.stripW,
                                height: containerH,
                            }}
                            onPointerMove={onPointerMove}
                            onPointerUp={onPointerUp}
                            onPointerCancel={onPointerUp}
                            onLostPointerCapture={onLostPointerCapture}
                        >
                            {/* Each label stands on its own zone and moves with it. */}
                            {labelsInStrip && (
                                <div className="pointer-events-none absolute inset-x-0 bottom-full mb-2">
                                    {leftMeta && (
                                        <div
                                            className="absolute bottom-0"
                                            style={{
                                                transition: SLIDE,
                                                left: view.layout.secondStart,
                                            }}
                                        >
                                            <ZoneLabel
                                                meta={leftMeta}
                                                accent={false}
                                            />
                                        </div>
                                    )}
                                    <div
                                        className="absolute bottom-0"
                                        style={{
                                            transition: SLIDE,
                                            left:
                                                view.layout.topStart +
                                                (detachRight
                                                    ? 0
                                                    : LIB_OVERLAP *
                                                      fanScale(cardW)),
                                        }}
                                    >
                                        <ZoneLabel
                                            meta={rightMeta}
                                            accent={detachRight}
                                        />
                                    </div>
                                </div>
                            )}
                            {detached && (
                                <div
                                    className="absolute rounded-xl border-2 border-dashed border-secondary-accent/60 bg-secondary-accent/5"
                                    style={{
                                        transition: SLIDE,
                                        left: view.layout.secondStart - 10,
                                        top: LIFT - 6,
                                        width: view.layout.secondSlotW + 20,
                                        height: cardH + 12,
                                        zIndex: 0,
                                    }}
                                />
                            )}
                            {/* The distribute HAND zone's accent panel (QA Narset):
                            a solid accent frame set apart from the library —
                            "yours", never confusable with the top of it. */}
                            {detachRight && (
                                <div
                                    className="absolute rounded-xl border border-accent/60 bg-accent-soft/10"
                                    style={{
                                        transition: SLIDE,
                                        left: view.layout.topStart - 10,
                                        top: LIFT - 6,
                                        width:
                                            Math.max(
                                                (top.length - 1) *
                                                    REVEAL *
                                                    fanScale(cardW) +
                                                    cardW,
                                                cardW
                                            ) + 20,
                                        height: cardH + 12,
                                        zIndex: 0,
                                    }}
                                />
                            )}

                            {hasSecond && second.length === 0 && (
                                <ZoneSlot
                                    left={view.layout.secondStart}
                                    top={LIFT}
                                    width={cardW}
                                    height={cardH}
                                    hidden={
                                        detached
                                            ? 0
                                            : BOTTOM_OVERLAP * fanScale(cardW)
                                    }
                                    side="left"
                                />
                            )}
                            {top.length === 0 && (
                                <ZoneSlot
                                    left={view.layout.topStart}
                                    top={LIFT}
                                    width={cardW}
                                    height={cardH}
                                    hidden={
                                        detachRight
                                            ? 0
                                            : LIB_OVERLAP * fanScale(cardW)
                                    }
                                    side="right"
                                />
                            )}
                            {!graveyardOrder && (
                                <div
                                    className="absolute"
                                    style={{
                                        transition: SLIDE,
                                        left: view.layout.libStart,
                                        top: LIFT,
                                        width: deckWidthFor(cardW),
                                        height: cardH,
                                        zIndex: 100,
                                    }}
                                >
                                    <DeckMock cardW={cardW} cardH={cardH} />
                                </div>
                            )}

                            {lookedAt.map((c) => {
                                const p = view.place.get(c.instanceId);
                                const isDrag = drag?.id === c.instanceId;
                                const x = isDrag ? view.dragX : (p?.x ?? 0);
                                const z = isDrag ? 999 : (p?.z ?? 1);
                                return (
                                    <div
                                        key={c.instanceId}
                                        className={
                                            submitting
                                                ? "absolute"
                                                : "absolute cursor-grab active:cursor-grabbing"
                                        }
                                        role="button"
                                        tabIndex={0}
                                        aria-disabled={submitting || undefined}
                                        aria-label={`${cardDefName(defById[c.instanceId]) ?? "Card"} — ${
                                            top.includes(c.instanceId)
                                                ? rightMeta.title
                                                : (leftMeta?.title ??
                                                  rightMeta.title)
                                        }${hasSecond ? ". Enter to move to the other zone, arrow keys to reorder" : ". Arrow keys to reorder"}`}
                                        onClick={() => {
                                            if (dragEndedRef.current) {
                                                dragEndedRef.current = false;
                                                return;
                                            }
                                            toggleCard(c.instanceId);
                                        }}
                                        onKeyDown={(e) =>
                                            onCardKeyDown(e, c.instanceId)
                                        }
                                        onPointerDown={(e) =>
                                            onPointerDown(e, c.instanceId)
                                        }
                                        style={{
                                            left: 0,
                                            top: LIFT,
                                            width: cardW,
                                            zIndex: z,
                                            transform: `translate(${x - cardW / 2}px, ${
                                                isDrag ? -LIFT : 0
                                            }px) scale(${isDrag ? 1.05 : 1})`,
                                            transition: isDrag
                                                ? "none"
                                                : `transform ${SLOT_SPRING.cssDuration} ${SLOT_SPRING.cssEasing}`,
                                            filter: isDrag
                                                ? "drop-shadow(0 12px 18px rgba(0,0,0,0.5))"
                                                : undefined,
                                        }}
                                    >
                                        <OrderCard
                                            defId={defById[c.instanceId]}
                                            cardW={cardW}
                                            cardH={cardH}
                                        />
                                        {rightMeta === META_LIBRARY_TOP &&
                                            top.includes(c.instanceId) && (
                                                <span className="pointer-events-none absolute top-1 left-1 flex size-6 items-center justify-center rounded-round bg-background type-body text-text shadow-raised">
                                                    {top.length -
                                                        top.indexOf(
                                                            c.instanceId
                                                        )}
                                                </span>
                                            )}
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                </div>
            </div>

            {graveyardOrder && (
                <Button
                    type="button"
                    disabled={submitting}
                    onClick={graveyardOrder.onOrderRandomly}
                    variant="secondary"
                    size="regular"
                    className="self-center"
                >
                    Order randomly
                </Button>
            )}
        </FocusedChoice>
    );
}
