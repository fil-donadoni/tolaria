import {
    useEffect,
    useMemo,
    useRef,
    type ReactNode,
    type RefObject,
} from "react";
import { useArrowHighlight } from "~/hooks/arrowHighlightContext";
import { SPREAD_GAP, type SpreadSpot } from "~/lib/attachment-spread-placement";
import type { AttachmentRow } from "~/types/battlefield";
import type { CardInstance } from "~/types/game";
import BoardFocusLayer from "./board-focus-layer";

/** A host's attachments laid out beside it at readable size, over the veiled
 *  board (issue #15124). Each one is the real board card: click, Card Menu,
 *  target pick, preview. */
export default function AttachmentSpread({
    hostId,
    hostName,
    rows,
    spot,
    veil,
    byTouch,
    boxRef,
    spreadRef,
    renderCard,
    onDismiss,
}: {
    hostId: string;
    hostName: string;
    rows: readonly AttachmentRow[];
    spot: SpreadSpot;
    veil: boolean;
    byTouch: boolean;
    boxRef: RefObject<HTMLDivElement | null>;
    spreadRef: RefObject<HTMLDivElement | null>;
    renderCard: (card: CardInstance) => ReactNode;
    onDismiss: () => void;
}) {
    const lit = useMemo(() => new Set([hostId]), [hostId]);
    // A card unmounted mid-hover fires no pointerleave: drop its arrow seed.
    const setSeed = useArrowHighlight()?.setSeed;
    const hovered = useRef(false);
    useEffect(
        () => () => {
            if (hovered.current) setSeed?.(null);
        },
        [setSeed]
    );
    return (
        <BoardFocusLayer boardRef={boxRef} nodes={lit} veil={veil}>
            {() => (
                <>
                    {/* Touch: the veiled board only dismisses, never plays a
                        card the player cannot read. */}
                    {byTouch && (
                        <div
                            data-spread-dismiss
                            className="fixed inset-0 z-modal"
                            onClick={(e) => {
                                e.stopPropagation();
                                onDismiss();
                            }}
                        />
                    )}
                    <div
                        ref={spreadRef}
                        role="group"
                        aria-label={`Attached to ${hostName}`}
                        data-attachment-spread={spot.side}
                        data-preview-keep-clear
                        onPointerEnter={() => {
                            hovered.current = true;
                        }}
                        onPointerLeave={() => {
                            hovered.current = false;
                        }}
                        className="fixed z-modal grid"
                        style={{
                            left: spot.left,
                            top: spot.top,
                            gap: SPREAD_GAP,
                            gridTemplateColumns: `repeat(${spot.perRow}, ${spot.w}px)`,
                        }}
                    >
                        {rows.map((r) => (
                            <div key={r.card.id}>
                                <div
                                    className="card-corner shadow-floating"
                                    style={{ width: spot.w, height: spot.h }}
                                >
                                    {renderCard(r.card)}
                                </div>
                                {r.depth > 0 && (
                                    <div className="mt-0.5 truncate rounded-control bg-surface-base px-1 type-secondary text-text-muted">
                                        on {r.hostName}
                                    </div>
                                )}
                            </div>
                        ))}
                    </div>
                </>
            )}
        </BoardFocusLayer>
    );
}
