// surface-form: dialog
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import type { DeckEntryIdentity } from "~/lib/deckCardShape";
import { buildDeckPreviewBody } from "~/lib/deckPreviewBody";
import { useViewportMode } from "~/hooks/useViewportMode";
import CardPreviewFace from "~/components/cards/card-preview-face";
import PrintedFaceImage from "~/components/cards/printed-face-image";
import CardPreviewRulings from "~/components/cards/card-preview-rulings";
import CardPreviewModeToggle, {
    type CardPreviewView,
} from "~/components/cards/card-preview-mode-toggle";
import { acceptsShortcut } from "~/lib/keyboard-shortcuts";
import EditingActionButton from "./editing-action-button";
import type { EditingSurfaceAction } from "./editing-surface-action";

/** The scrim's padding per side, in rem — `p-3` in the className below. The
 *  panel's cap subtracts both sides of it, so the two are one number. */
const SCRIM_PAD_REM = 0.75;

/** The overlay's own controls — Oracle/Printed, ‹ ›, × — sit in the rows
 *  marked `data-inspect-controls` below: the header and, stacked, the row
 *  under the card. Tap-anywhere dismissal exempts
 *  them AS A CLASS (issue #2668): ANY interactive element rendered inside
 *  that row matches this selector and is exempt automatically, so a future
 *  control (or the face toggle, which used to be missing) never has to opt
 *  out by hand — the shape that let the toggle silently fall through the
 *  old per-control list. `:is(...)` lists every interactive tag CR-adjacent
 *  UI actually uses, not just `<button>` — a review on this same issue
 *  measured that a `<select>` dropped into the row was NOT exempt under a
 *  `button`-only selector, i.e. it reproduced the exact bug one level up.
 *  Scoped to those rows on purpose: it must NOT reach the action row
 *  below (`actions.length > 0`), whose primary/non-primary distinction is a
 *  separate, unrelated exemption (see `EditingActionButton`'s
 *  `stopPropagation` prop). */
const CONTROL_ROW_SELECTOR =
    '[data-inspect-controls] :is(button, a, input, select, textarea, [role="button"])';

export interface InspectOverlayProps {
    /** Registry card id, or the printing a deck holds, being inspected. */
    cardId: string;
    /** Names the card when `cardId` is a printing the registry may not know. */
    identity?: DeckEntryIdentity;
    /** Surface CTAs, rendered inside the overlay so read → act is one flow. */
    actions?: readonly EditingSurfaceAction[];
    onClose: () => void;
    /** Draft Room (PRD #2405 D15): a tap ANYWHERE closes, so read → back to
     *  picking is one tap. Two things are exempt: the `primary` action (it
     *  must fire, not be swallowed by the dismiss) and the header row's own
     *  controls — Oracle/Printed, ‹ ›, × — exempt as a class (issue #2668),
     *  never a per-control list. Off by default: the deckbuilder wants the
     *  overlay to stay put while the player reads. */
    tapAnywhereCloses?: boolean;
    /** ‹ › step through the surface's current row / column. Omit an end to
     *  disable that arrow. */
    onStep?: { previous?: () => void; next?: () => void };
    /** Override the viewport-derived split. */
    layout?: "stacked" | "split";
    /** Controlled face mode (issue #9820): Sideboarding passes the viewer's
     *  session choice so the overlay opens on it and writes changes back.
     *  Omitted: the overlay owns its mode, starting on Oracle. */
    view?: CardPreviewView;
    onViewChange?: (view: CardPreviewView) => void;
}

/**
 * The Inspect Overlay (PRD #2405, issue #2583) — the editing surfaces' full
 * card read.
 *
 * The two things that make it different from the board's long-press preview
 * (`CardPreview`'s overlay, ADR 0009, untouched):
 *
 * 1. **It never exceeds `100dvh`** (`100dvh` minus the scrim's own padding,
 *    so the RENDERED box fits too). `dvh`, not `vh`: on mobile Safari/Chrome
 *    `100vh` is the LARGE viewport — the height the page has once the URL bar
 *    has scrolled away — so a `90vh` panel genuinely overflows a 390px-tall
 *    landscape phone that still has its chrome. `dvh` tracks the viewport as
 *    it actually is.
 * 2. **Landscape splits art | text.** At 844×390 a stacked art-over-text
 *    preview leaves the oracle text a ~120px slit; side by side, the art gets
 *    the height and the text scrolls beside it (`CardPreviewFace layout="split"`).
 *
 * Off the board there is no game state, so the face toggle reads
 * Oracle / Printed rather than Live text / Printed card — same component,
 * different vocabulary.
 */
export default function InspectOverlay({
    cardId,
    identity,
    actions = [],
    onClose,
    tapAnywhereCloses = false,
    onStep,
    layout,
    view,
    onViewChange,
}: InspectOverlayProps) {
    const viewportMode = useViewportMode();
    const [ownMode, setOwnMode] = useState<CardPreviewView>("computed");
    const mode = view ?? ownMode;
    const setMode = onViewChange ?? setOwnMode;
    const panelRef = useRef<HTMLDivElement>(null);

    // ESCAPE CLOSES, AND FOCUS COMES IN WITH THE OVERLAY (issue #2593).
    //
    // This is `role="dialog" aria-modal="true"` and it shipped (#2583) with
    // neither: dismissal was a scrim TAP or the Close button, so a keyboard
    // user who opened it had no way out that did not involve finding a button
    // they could not see — `aria-modal` tells a screen reader the rest of the
    // page is inert, which makes "just tab back to the surface" wrong as well
    // as unpleasant. Bound on `window` (capture-free) rather than on the panel
    // because focus may legitimately sit on the scrim or on a portalled child.
    //
    // `whileDialogOpen` is the point of the option: every OTHER window
    // shortcut in the app defers to an open dialog, and this binding IS the
    // open dialog's.
    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key !== "Escape") return;
            if (!acceptsShortcut(event, { whileDialogOpen: true })) return;
            event.preventDefault();
            onClose();
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [onClose]);

    // Move focus into the panel on open so the first Tab lands on the
    // overlay's own controls rather than continuing from wherever the surface
    // underneath left it. `-1` tab stop: the panel takes focus, it is not part
    // of the tab ring afterwards.
    useEffect(() => {
        panelRef.current?.focus();
    }, []);
    // No `CardInstance`, no `GameContext`: an editing surface holds card
    // IDENTITIES, never permanents, so the face is the printed/oracle card.
    const body = buildDeckPreviewBody(cardId, identity);
    // Rulings (issue #4817) need a print: same anti-leak gate as the preview
    // body. Stepping ‹ › keeps `mode`; a card with no print falls back to the
    // Oracle face rather than an empty Rulings view.
    const rulingsPrintId = body.printedImageId?.id ?? null;
    const viewMode: CardPreviewView =
        mode === "rulings" && !rulingsPrintId ? "computed" : mode;
    const split =
        (layout ?? (viewportMode === "portrait" ? "stacked" : "split")) ===
        "split";

    const round = {
        minHeight: "var(--control-h)",
        minWidth: "var(--control-h)",
    };
    const step = (
        label: string,
        go: (() => void) | undefined,
        icon: ReactNode
    ) =>
        onStep && (
            <button
                type="button"
                aria-label={label}
                disabled={!go}
                onClick={() => go?.()}
                style={round}
                className="flex shrink-0 items-center justify-center rounded-full text-text-muted disabled:opacity-30"
            >
                {icon}
            </button>
        );
    const switcher = (
        <div
            className={`flex items-center gap-1 ${split ? "" : "w-full justify-between"}`}
        >
            {step(
                "Previous card",
                onStep?.previous,
                <ChevronLeft className="size-4" />
            )}
            {body.printedImageSrc && (
                <CardPreviewModeToggle
                    mode={viewMode}
                    onChange={setMode}
                    computedLabel="Oracle"
                    printedLabel="Printed"
                    showRulings={!!rulingsPrintId}
                    className={split ? "shrink-0" : "min-w-0 flex-1"}
                    compact
                />
            )}
            {step(
                "Next card",
                onStep?.next,
                <ChevronRight className="size-4" />
            )}
        </div>
    );
    const close = (
        <button
            type="button"
            aria-label="Close inspect overlay"
            onClick={onClose}
            style={round}
            className="flex shrink-0 items-center justify-center rounded-full text-text-muted"
        >
            <X className="size-4" />
        </button>
    );

    return createPortal(
        <div
            data-inspect-overlay
            role="dialog"
            aria-modal="true"
            aria-label={body.displayName}
            className="z-modal modal-scrim fixed inset-0 flex items-center justify-center p-3"
            onClick={onClose}
        >
            <div
                ref={panelRef}
                tabIndex={-1}
                data-inspect-panel
                // v4 panel material (ADR 0103 §5, issue #2728): hairline
                // edge + `.panel-physical` instead of the v3 opaque
                // `border-accent/50 bg-surface shadow-2xl` — no corner
                // brackets, no glow.
                className="panel-physical hairline flex w-full max-w-[720px] flex-col overflow-hidden rounded-[var(--panel-radius)]"
                // The whole contract of this component in one declaration.
                // `- 1.5rem` is the scrim's own `p-3` padding, both sides: a
                // flat `100dvh` panel is TALLER than the padded content box
                // it centres in, so it hangs 12px past each viewport edge
                // (issue #2583 review). Subtracting the padding is what makes
                // "never exceeds 100dvh" true of the rendered box and not
                // just of the declaration.
                style={{ maxHeight: `calc(100dvh - ${SCRIM_PAD_REM * 2}rem)` }}
                onClick={(e) => {
                    if (!tapAnywhereCloses) {
                        e.stopPropagation();
                        return;
                    }
                    // Class-based exemption (issue #2668): any control in
                    // the header row stops the dismiss here, regardless of
                    // which one it is. The row's own buttons no longer need
                    // to `stopPropagation()` themselves — this is the single
                    // place that decides, so a new control added to the row
                    // is exempt for free instead of silently falling through.
                    if ((e.target as Element).closest(CONTROL_ROW_SELECTOR)) {
                        e.stopPropagation();
                    }
                }}
            >
                {/* The header names the card and closes; stepping and the view
                    switch share one centred row (issue #15161). Stacked, that
                    row sits under the card, by the thumb. The name is dialog
                    CHROME, not the card's own face, so it reads in the chrome
                    face, never Beleren (ADR 0103 §4). */}
                <div
                    data-inspect-controls
                    className={
                        split
                            ? "grid shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-2 border-b border-border-subtle py-1.5 pr-1.5 pl-4"
                            : "flex shrink-0 items-center gap-2 border-b border-border-subtle py-1 pr-1 pl-4"
                    }
                >
                    <div className="min-w-0 flex-1 truncate type-panel-title text-parchment">
                        {body.displayName}
                    </div>
                    {split && switcher}
                    <div className="justify-self-end">{close}</div>
                </div>

                <div
                    data-inspect-content={split ? "split" : "stacked"}
                    className={`flex min-h-0 flex-1 ${
                        split ? "flex-row" : "flex-col overflow-y-auto"
                    } ${viewMode === "printed" ? "gap-4 p-4" : ""}`}
                >
                    {viewMode === "rulings" && rulingsPrintId ? (
                        <div className="min-w-0 flex-1 overflow-y-auto">
                            <CardPreviewRulings
                                key={rulingsPrintId}
                                printId={rulingsPrintId}
                            />
                        </div>
                    ) : mode === "printed" && body.printedImageId ? (
                        <>
                            <PrintedFaceImage
                                imageId={body.printedImageId.id}
                                face={body.printedImageId.face}
                                alt={`${body.displayName} (printed)`}
                                className={`card-corner object-contain ${split ? "mx-auto max-h-full w-auto" : "w-full"}`}
                            />
                            {/* CR 712 (issue #3552) — the printed BACK of a
                                double-faced card, beside the front in the
                                split row and below it in the stacked column. */}
                            {body.otherFaceHalf?.printedImageId && (
                                <PrintedFaceImage
                                    imageId={
                                        body.otherFaceHalf.printedImageId.id
                                    }
                                    face={
                                        body.otherFaceHalf.printedImageId.face
                                    }
                                    alt={`${body.otherFaceHalf.name} (printed ${body.otherFaceHalf.face} face)`}
                                    className={`card-corner min-w-0 object-contain ${split ? "mx-auto max-h-full w-auto" : "w-full"}`}
                                    backFaceMarker
                                />
                            )}
                        </>
                    ) : (
                        <CardPreviewFace
                            {...body}
                            size="md"
                            layout={split ? "split" : "stacked"}
                        />
                    )}
                </div>

                {!split && (body.printedImageSrc || onStep) && (
                    <div
                        data-inspect-controls
                        className="flex shrink-0 justify-center border-t border-border-subtle px-1 py-1.5"
                    >
                        {switcher}
                    </div>
                )}

                {actions.length > 0 && (
                    <div className="flex shrink-0 flex-wrap gap-2 border-t border-border-subtle p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
                        {actions.map((action) => (
                            <EditingActionButton
                                key={action.label}
                                action={action}
                                stopPropagation={
                                    tapAnywhereCloses && action.primary
                                }
                                className="flex-1"
                            />
                        ))}
                    </div>
                )}
            </div>
        </div>,
        document.body
    );
}
