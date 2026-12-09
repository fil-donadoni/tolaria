import { useId } from "react";
import { ControlTooltip } from "~/components/ui/control-tooltip";
import type {
    CSSProperties,
    KeyboardEvent,
    MouseEvent,
    ReactNode,
} from "react";
import { useDraggable } from "@dnd-kit/react";
import { cn } from "~/lib/utils";
import { RESPONSE_MOTION } from "~/lib/surface-response";
import { pileCardTop } from "~/lib/card-layout";
import { CARD_RING_TILE_CLASS } from "~/lib/card-ring";
import {
    activateTileOnKey,
    CARD_TILE_ATTR,
    isTileNavKey,
    moveCardTileFocus,
} from "~/lib/card-tile-keyboard";
import CardTileFace from "./card-tile-face";
import type {
    CardTileContext,
    CardTileSignal,
    CardTileSize,
    CardTileTagTone,
} from "./cardTileVariants";

/** What one CONTEXT decides (`cardTileVariants.ts`). */
interface ContextRecipe {
    /** ADR 0009 long-press preview. OFF on an editing surface, where a 250ms
     *  touch hold is the DRAG (PRD #2405 gesture model A, issue #2583); the
     *  card is read through the Peek Panel's Inspect instead. */
    holdPreview: boolean;
    /** Native lazy art. Off only in `zone`, whose piles are the deck being
     *  edited and must not pop in while a card is dragged between them. */
    lazy: boolean;
    /** Enter / Space fire `onClick` on a `role="button"` div (issue #2593).
     *  Off in `pack`: `useDraftKeyboardPicks` owns Enter there. */
    keyActivates: boolean;
    /** Arrow keys walk the piles (`lib/card-tile-keyboard.ts`). */
    gridNav: boolean;
    /** `touch-action` of a draggable tile. Never `touch-none` on a surface
     *  that scrolls under the finger: dnd-kit's 250ms touch Delay never calls
     *  `preventDefault` while it waits, so CSS alone decides whether a quick
     *  swipe starting ON a card may scroll (zone strip scrolls on x, issue
     *  #1633; the phone pack grid on y, issue #2664). */
    touch: string;
    /** Hover / focus lift and press (the face adds the raised shadow). */
    lift: string;
    /** The "this click acts" hover ring: accent "adds" in `search`, danger
     *  "removes" in `zone` (issue #2724). Not a `card-ring` ROLE (ADR 0103
     *  §8), so it borrows the recipe's geometry and supplies its colour. */
    hoverCue: string | null;
    /** The `selected` ring. `zone` keeps a soft wash because the solid
     *  `selected` role is the Featured Card's there, and a card can be both. */
    selectedRing: string;
    /** Extra lift of the selected tile. */
    selectedLift: string;
}

const CONTEXT_RECIPES: Record<CardTileContext, ContextRecipe> = {
    search: {
        holdPreview: false,
        lazy: true,
        keyActivates: true,
        gridNav: false,
        touch: "touch-none",
        lift: "hover:scale-[1.03] active:translate-y-px",
        hoverCue:
            "group-hover:[--card-ring-color:color-mix(in_oklab,var(--color-accent)_60%,transparent)]",
        selectedRing: "card-ring-selected",
        selectedLift: "",
    },
    zone: {
        holdPreview: false,
        lazy: false,
        keyActivates: true,
        gridNav: true,
        touch: "touch-pan-x",
        // `focus-visible:z-20` lifts a focused tile clear of the pile-mates
        // overlapping it: a ring on a 20px sliver is no focus indicator.
        lift: "hover:-translate-y-0.5 hover:z-10 focus-visible:z-20 focus-visible:-translate-y-0.5 active:translate-y-px",
        hoverCue:
            "group-hover:[--card-ring-color:color-mix(in_oklab,var(--color-danger-strong)_70%,transparent)]",
        selectedRing: "[--card-ring-color:var(--color-accent-soft)]",
        selectedLift: "z-10 -translate-y-0.5",
    },
    pack: {
        holdPreview: false,
        lazy: true,
        keyActivates: false,
        gridNav: false,
        touch: "touch-pan-y",
        lift: "hover:-translate-y-0.5 active:translate-y-px",
        hoverCue: null,
        selectedRing: "card-ring-selected",
        selectedLift: "",
    },
    preview: {
        holdPreview: true,
        lazy: true,
        keyActivates: false,
        gridNav: false,
        touch: "",
        lift: "",
        hoverCue: null,
        selectedRing: "card-ring-selected",
        selectedLift: "",
    },
};

/** What one SIZE decides. The width reads `--card-w` first, so a zoom slider
 *  on an ancestor always wins over the nominal width. */
const SIZE_RECIPES: Record<
    CardTileSize,
    { width: string; sizes?: string; ringWidth: string; badgeText: string }
> = {
    small: {
        width: "w-[var(--card-w,7rem)]",
        sizes: "112px",
        ringWidth: "",
        badgeText: "text-xs leading-4",
    },
    medium: {
        width: "w-[var(--card-w,9rem)]",
        ringWidth: "",
        badgeText: "text-xs",
    },
    large: {
        width: "w-[var(--card-w,11.25rem)]",
        sizes: "180px",
        ringWidth: "[--card-ring-w:4px]",
        badgeText: "text-xs",
    },
};

const TAG_TONES: Record<CardTileTagTone, string> = {
    danger: "bg-danger/20 text-danger-strong",
    accent: "bg-accent-soft text-accent-strong",
    muted: "bg-surface-base/85 text-text-muted",
};

const SIGNAL_RINGS: Record<CardTileSignal, { testId: string; ring: string }> = {
    // Subordinate to `selected`: dimmed, painted first.
    "default-pick": {
        testId: "default-pick-ring",
        ring: "[--card-ring-color:color-mix(in_oklab,var(--color-signal-pending)_55%,transparent)]",
    },
    unattended: {
        testId: "unattended-pick-ring",
        ring: "[--card-ring-color:var(--color-signal-pending)]",
    },
};

export interface CardTileDrag {
    /** dnd-kit draggable id, unique within the surface's provider. */
    id: string;
    /** Payload the surface's `onDragEnd` reads. */
    data: object;
}

export interface CardTileProps {
    /** Registry Card ID or print id to render (`null`: see `fallback`). */
    cardId: string | null;
    /** Name / Scryfall face for a card with no `CardDefinition`. */
    fallback?: { name: string; scryfallId?: string };
    size: CardTileSize;
    context: CardTileContext;
    /** Fill the grid cell instead of the size's nominal width. */
    fill?: boolean;
    /** Text under the face (a Set code, a card name). */
    label?: string;

    // ── Declared states ────────────────────────────────────────────────
    /** You HAVE chosen this card. */
    selected?: boolean;
    /** You MAY choose this card: a persistent ring, no hover needed. */
    candidate?: boolean;
    /** A move on this card is in flight: inert, dimmed, not draggable. */
    pending?: boolean;
    /** The card cannot be used here (the GRE does not implement it): dimmed,
     *  click-through, not draggable. The caller names the reason. */
    unavailable?: boolean;
    /** Identical copies this tile stands for; `> 1` draws a `×N` badge. */
    count?: number;
    /** The deck's Featured Card (PRD #589). */
    featured?: boolean;
    signal?: CardTileSignal;
    /** A pulsing pending ring plus the node (a countdown badge): the clock is
     *  about to act on this card (issue #9165). */
    countdown?: ReactNode;
    /** Top-left label (a pick number). */
    caption?: string;
    /** Top-right tag (banlist status, printing kind). */
    tag?: { label: string; tone: CardTileTagTone };

    // ── Behaviour, supplied by the caller ──────────────────────────────
    onClick?: (e: MouseEvent<HTMLElement>) => void;
    onDoubleClick?: () => void;
    onContextMenu?: (e: MouseEvent<HTMLElement>) => void;
    drag?: CardTileDrag;
    /** Position in an overlaid pile: `absolute` at the staggered `top`. */
    stackIndex?: number;

    // ── Accessibility and seams ────────────────────────────────────────
    title?: string;
    ariaLabel?: string;
    ariaPressed?: boolean;
    /** `data-*` handles other modules read (the card fly, the ui gate). */
    attrs?: Record<`data-${string}`, string | undefined>;
}

/** THE card tile outside the board (issue #11638, PRD #11621 § E/I): search
 *  results, deck zones, the draft pack, review grids, the banlist and the
 *  printing picker all render this one component, so the face, the ring
 *  recipe and the badges cannot drift between them.
 *
 *  The element follows what the caller hands it: a draggable is a
 *  `role="button"` div (the drag source IS the click target — a nested
 *  control would swallow the drag activation); a clickable non-draggable is
 *  a native `<button>`; with neither it is a plain, non-focusable box.
 *
 *  Rings are overlay `div`s after the art (a `.card-ring` on the `<img>`
 *  itself would never paint, `card-ring-replaced-elements.test.ts`), and the
 *  tile is `isolate` so a buried pile card's ring stays under the cards on
 *  top of it (issue #3426). */
export default function CardTile({
    cardId,
    fallback,
    size,
    context,
    fill = false,
    label,
    selected = false,
    candidate = false,
    pending = false,
    unavailable = false,
    count,
    featured = false,
    signal,
    countdown,
    caption,
    tag,
    onClick,
    onDoubleClick,
    onContextMenu,
    drag,
    stackIndex,
    title,
    ariaLabel,
    ariaPressed,
    attrs,
}: CardTileProps) {
    const recipe = CONTEXT_RECIPES[context];
    const sizing = SIZE_RECIPES[size];
    const fallbackId = useId();
    // Called unconditionally (hook order); a tile with no `drag` registers a
    // disabled draggable that never starts and never gets the element.
    const { ref, isDragging } = useDraggable({
        id: drag?.id ?? fallbackId,
        data: drag?.data as Record<string, unknown> | undefined,
        disabled: !drag || pending || unavailable,
    });
    const inert = unavailable;
    const draggable = !!drag && !inert;
    const clickable = !!onClick && !inert;
    const stacked = stackIndex !== undefined;
    // The tiles that lift are the ones whose shadow rises with them.
    const responds = (draggable || clickable) && !pending && !!recipe.lift;

    const handleKeyDown = (e: KeyboardEvent<HTMLElement>) => {
        if (recipe.keyActivates && onClick) {
            const target = e.currentTarget;
            if (activateTileOnKey(e, () => target.click())) return;
        }
        if (!recipe.gridNav) return;
        if (e.target !== e.currentTarget) return;
        if (e.altKey || e.ctrlKey || e.metaKey) return;
        if (!isTileNavKey(e.key)) return;
        // At the edge of the grid the arrow falls through and scrolls.
        if (moveCardTileFocus(e.currentTarget, e.key)) e.preventDefault();
    };

    const rootClass = cn(
        // No `outline-none`: an interactive tile is a tab stop and the global
        // `:focus-visible` outline (src/index.css) is the keyboard cursor.
        "group shrink-0 select-none",
        RESPONSE_MOTION,
        CARD_RING_TILE_CLASS,
        fill ? "w-full" : sizing.width,
        stacked ? "absolute left-0" : "relative",
        label ? "flex min-w-0 flex-col items-center gap-1" : "block",
        // The touch gesture holds while pending: the scroller still scrolls.
        draggable && recipe.touch,
        draggable && !pending && "cursor-grab",
        responds && recipe.lift,
        pending && "cursor-not-allowed opacity-60",
        inert && "pointer-events-none opacity-40",
        isDragging && "opacity-30",
        selected && recipe.selectedLift
    );

    const face = (
        <>
            <CardTileFace
                cardId={cardId}
                fallback={fallback}
                sizes={sizing.sizes}
                lazy={recipe.lazy}
                holdPreview={recipe.holdPreview}
            />
            {recipe.hoverCue && (draggable || clickable) && (
                <div
                    className={cn(
                        "card-ring pointer-events-none absolute inset-0",
                        recipe.hoverCue
                    )}
                />
            )}
            {candidate && !selected && (
                <div className="card-ring card-ring-candidate pointer-events-none absolute inset-0" />
            )}
            {/* Painted BEFORE `featured` / `selected`, so the player's own
                choice always outranks the engine's by construction. */}
            {signal && (
                <div
                    data-testid={SIGNAL_RINGS[signal].testId}
                    className={cn(
                        "card-ring pointer-events-none absolute inset-0",
                        SIGNAL_RINGS[signal].ring
                    )}
                />
            )}
            {featured && (
                <div className="card-ring card-ring-selected pointer-events-none absolute inset-0" />
            )}
            {selected && (
                <div
                    data-testid="selection-ring"
                    className={cn(
                        "card-ring pointer-events-none absolute inset-0",
                        recipe.selectedRing,
                        sizing.ringWidth
                    )}
                />
            )}
            {countdown && (
                <>
                    <div
                        data-testid="autopick-ring"
                        className="card-ring pointer-events-none absolute inset-0 [--card-ring-color:var(--color-signal-pending)] [--card-ring-w:6px] motion-safe:animate-pulse"
                    />
                    {countdown}
                </>
            )}
            {caption && (
                <span
                    data-slot="card-caption"
                    className={cn(
                        "pointer-events-none absolute top-0.5 left-0.5 rounded-sm border border-border-accent/70 bg-surface-base/90 px-1 font-semibold text-parchment",
                        sizing.badgeText
                    )}
                >
                    {caption}
                </span>
            )}
            {tag && (
                <span
                    data-slot="card-tag"
                    className={cn(
                        "pointer-events-none absolute top-1 right-1 rounded-sm px-1.5 py-0.5 type-label font-semibold",
                        TAG_TONES[tag.tone]
                    )}
                >
                    {tag.label}
                </span>
            )}
            {/* A LABEL, not a control: no role, no tab stop. */}
            {count !== undefined && count > 1 && (
                <span
                    data-slot="card-count"
                    className={cn(
                        "pointer-events-none absolute right-0.5 bottom-0.5 rounded-sm border border-border-accent/70 bg-surface-base/90 px-1 font-semibold text-parchment",
                        sizing.badgeText
                    )}
                >
                    ×{count}
                </span>
            )}
        </>
    );

    const content = label ? (
        <>
            <div
                className={cn(
                    "relative aspect-5/7 w-full card-corner shadow-resting",
                    RESPONSE_MOTION,
                    responds && "group-hover:shadow-raised"
                )}
            >
                {face}
            </div>
            <span
                className={cn(
                    "max-w-full truncate text-xs",
                    selected ? "text-parchment" : "text-text-muted"
                )}
            >
                {label}
            </span>
        </>
    ) : (
        face
    );

    const shared = {
        "aria-label": ariaLabel,
        "aria-pressed": ariaPressed,
        style: (stacked ? { top: pileCardTop(stackIndex) } : undefined) as
            | CSSProperties
            | undefined,
        ...attrs,
    };
    // With a label the root is the column; the face box above carries both.
    const faceBoxClass = label
        ? ""
        : cn(
              "aspect-5/7 card-corner shadow-resting",
              responds && "hover:shadow-raised"
          );

    const root = draggable ? (
        <div
            ref={ref}
            role="button"
            tabIndex={pending ? -1 : 0}
            aria-disabled={pending || undefined}
            {...(recipe.gridNav ? { [CARD_TILE_ATTR]: "" } : {})}
            onClick={onClick}
            onDoubleClick={onDoubleClick}
            onContextMenu={onContextMenu}
            onKeyDown={handleKeyDown}
            className={cn(rootClass, faceBoxClass)}
            {...shared}
        >
            {content}
        </div>
    ) : clickable ? (
        <button
            type="button"
            disabled={pending || undefined}
            onClick={onClick}
            onDoubleClick={onDoubleClick}
            onContextMenu={onContextMenu}
            className={cn(rootClass, faceBoxClass)}
            {...shared}
        >
            {content}
        </button>
    ) : (
        <div
            aria-disabled={inert || undefined}
            className={cn(rootClass, faceBoxClass, "cursor-default")}
            {...shared}
        >
            {content}
        </div>
    );
    // `iconOnly={false}`: the face is the card, the hint a note about it.
    return title === undefined ? (
        root
    ) : (
        <ControlTooltip label={title} iconOnly={false} trigger={root} />
    );
}
