import { useState } from "react";
import { createPortal } from "react-dom";
import CardPreviewBody, {
    type CardPreviewBodyProps,
} from "./card-preview-body";
import { dockWidth, type DockSide } from "~/lib/card-preview-placement";
import { initialPreviewFaces } from "~/lib/preview-face-count";
import { previewSurfaceIsolationProps } from "./preview-surface-isolation";

// Issue #332 — in-game desktop card preview is a FIXED panel docked to the
// board's RIGHT column, the side that already hosts the libraries/piles and the
// turn-phase pod. One constant location: whichever card is hovered (hand,
// battlefield, piles, stack), the preview always appears here, so the eye never
// chases a panel around the screen. (It used to dock center-LEFT, which clashed
// with the board content; the lobby/deck-builder keep the beside-the-card
// anchored placement via CardPreviewAnchored instead.)
//
// The mobile centered long-press overlay (ADR 0009) is a separate surface and
// is untouched — it stays driven by the touch long-press path in CardPreview.
//
// The position contract (anchored to the right edge, vertically centered within
// the band ABOVE the controller pod) is asserted by tests via the
// `data-card-preview-dock` marker — a contract, not a pixel value.
//
// Vertical bounds: the dock no longer centers on the whole viewport (which let a
// tall card collide with the controller pod at bottom-right). Instead it spans
// from a small top inset down to a reserved bottom safe-area
// (`--preview-bottom-safe`, see index.css) that clears the pod
// (`fixed bottom-32 right-4`, ~150px tall → ~300px reserved), and the card is
// centered within THAT band. `max-h-full` on the inner container caps the card
// to the band, so full-art + oracle-text cards (e.g. City of Brass) scroll/clamp
// inside it rather than overflowing onto the pod. The pod is right-anchored in
// both orientations, so a single bottom reservation clears it in portrait and
// landscape alike.
// Desktop dock width (QA): 360px. It was 420px, which ate a wide slice of the
// board on a laptop screen without adding readability — the face art scales with
// the panel, so a smaller dock still renders the full oracle text.
const VIEWPORT_PAD = 8;

type CardPreviewDockProps = CardPreviewBodyProps & {
    /** Edge the dock is docked to (issues #8955, #10463): `right` only when the
     *  left dock would cover the hovered card. Default `left`. */
    side?: DockSide;
    /** Pointer entered the dock itself — the hover-intent owner cancels its
     *  close grace so the panel's own controls (the Live text / Printed card
     *  toggle) can actually be clicked. */
    onPointerEnter?: () => void;
    /** Pointer left the dock — resume the close grace. */
    onPointerLeave?: () => void;
};

export default function CardPreviewDock({
    onPointerEnter,
    onPointerLeave,
    side = "left",
    ...props
}: CardPreviewDockProps) {
    // One single-card width per face shown in the current mode (issue #13746).
    const [faces, setFaces] = useState(() => initialPreviewFaces(props));
    const width = dockWidth(faces);
    return createPortal(
        <div
            data-card-preview-dock
            data-card-preview-dock-side={side}
            className={`pointer-events-none fixed z-modal flex items-center ${
                side === "left" ? "left-2 justify-start" : "right-2 justify-end"
            }`}
            style={{
                top: VIEWPORT_PAD,
                bottom: "var(--preview-bottom-safe)",
            }}
        >
            {/* The PANEL takes pointer events (the outer band stays
                transparent): without this the "Printed card" toggle inside the
                body was unclickable, so the printed scan was unreachable on
                desktop. Hovering the panel holds it open (see handlers). */}
            <div
                className="card-preview-dock panel-physical hairline pointer-events-auto flex max-h-full flex-col overflow-hidden rounded-panel"
                style={{ width, maxWidth: "calc(100vw - 16px)" }}
                // Portal'd, but still a REACT descendant of the card instance:
                // isolate its events so the card's context menu / tap only ever
                // fires from the card itself, not from the preview area.
                {...previewSurfaceIsolationProps}
                onPointerEnter={onPointerEnter}
                onPointerLeave={onPointerLeave}
            >
                {/* Capped by `max-h-full`: the body shrinks and scrolls
                    instead of being clipped by `overflow-hidden` (issue
                    #5664). */}
                <div
                    data-card-preview-scroll
                    className="min-h-0 overflow-y-auto"
                >
                    <CardPreviewBody {...props} onFaceCountChange={setFaces} />
                </div>
            </div>
        </div>,
        document.body
    );
}
