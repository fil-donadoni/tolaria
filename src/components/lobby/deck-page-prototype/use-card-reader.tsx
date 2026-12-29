// PROTOTYPE — throwaway. Mouse-over opens the shared preview beside the card;
// a TAP opens the shared Inspect Overlay, stepping through the list.
import {
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState,
    type PointerEvent as ReactPointerEvent,
} from "react";
import CardPreviewAnchored from "~/components/cards/card-preview-anchored";
import type { CardPreviewView } from "~/components/cards/card-preview-mode-toggle";
import InspectOverlay from "~/components/editing/inspect-overlay";
import useSessionPreviewView from "~/hooks/useSessionPreviewView";
import { buildPreviewBody } from "~/lib/preview-body";
import type { Row } from "./deck-model";

const DWELL_MS = 120;
const GRACE_MS = 140;

export interface CardReader {
    /** Under the pointer now. */
    hovered: string | null;
    /** What the fixed preview column shows: the last card pointed at. */
    current: string | null;
    view: CardPreviewView;
    setView: (view: CardPreviewView) => void;
    focusCard: (cardId: string) => void;
    hoverProps: (cardId: string) => {
        onPointerEnter: (e: ReactPointerEvent<HTMLElement>) => void;
        onPointerLeave: (e: ReactPointerEvent<HTMLElement>) => void;
    };
    inspect: (cardId: string) => void;
    layer: React.ReactNode;
}

export function useCardReader({
    order,
    floating = true,
}: {
    order: readonly Row[];
    /** false: the page has its own fixed preview, nothing floats. */
    floating?: boolean;
}): CardReader {
    const [hovered, setHovered] = useState<string | null>(null);
    const [inspected, setInspected] = useState<string | null>(null);
    const [current, setCurrent] = useState<string | null>(null);
    const [view, setView] = useSessionPreviewView();
    const anchorRef = useRef<HTMLDivElement | null>(null);
    const timer = useRef<number | undefined>(undefined);
    useEffect(() => () => window.clearTimeout(timer.current), []);

    // Entering the floating panel keeps it open, so its tabs stay usable.
    useEffect(() => {
        if (!hovered || !floating) return;
        const onOver = (e: PointerEvent) => {
            if (!(e.target instanceof Element)) return;
            if (e.target.closest("[data-card-preview-anchored]"))
                window.clearTimeout(timer.current);
            else if (!e.target.closest("[data-proto-card]")) {
                window.clearTimeout(timer.current);
                timer.current = window.setTimeout(
                    () => setHovered(null),
                    GRACE_MS
                );
            }
        };
        document.addEventListener("pointerover", onOver);
        return () => document.removeEventListener("pointerover", onOver);
    }, [hovered, floating]);

    const hoverProps = useCallback(
        (cardId: string) => ({
            "data-proto-card": cardId,
            onPointerEnter: (e: ReactPointerEvent<HTMLElement>) => {
                if (e.pointerType !== "mouse") return;
                const el = e.currentTarget as HTMLDivElement;
                setCurrent(cardId);
                window.clearTimeout(timer.current);
                timer.current = window.setTimeout(() => {
                    anchorRef.current = el;
                    setHovered(cardId);
                }, DWELL_MS);
            },
            onPointerLeave: (e: ReactPointerEvent<HTMLElement>) => {
                if (e.pointerType !== "mouse") return;
                window.clearTimeout(timer.current);
                timer.current = window.setTimeout(
                    () => setHovered(null),
                    GRACE_MS
                );
            },
        }),
        []
    );

    // The full-screen read is the TOUCH read. With a preview column a tap fills
    // the column; a mouse already has its preview on hover.
    const touched = useRef(false);
    useEffect(() => {
        const onDown = (e: PointerEvent) => {
            touched.current = e.pointerType !== "mouse";
        };
        document.addEventListener("pointerdown", onDown, true);
        return () => document.removeEventListener("pointerdown", onDown, true);
    }, []);
    const inspect = useCallback(
        (cardId: string) => {
            setCurrent(cardId);
            if (!floating || !touched.current) return;
            window.clearTimeout(timer.current);
            setHovered(null);
            setInspected(cardId);
        },
        [floating]
    );

    const body = useMemo(
        () => (hovered && floating ? buildPreviewBody(hovered) : null),
        [hovered, floating]
    );
    const at = order.findIndex((r) => r.cardId === inspected);
    const step = (i: number) =>
        at >= 0 && order[i] ? () => setInspected(order[i].cardId) : undefined;

    const layer = (
        <>
            {body && !inspected && (
                <CardPreviewAnchored
                    key={hovered}
                    {...body}
                    size="md"
                    anchorRef={anchorRef}
                    view={view}
                    onViewChange={setView}
                />
            )}
            {inspected && (
                <InspectOverlay
                    cardId={inspected}
                    onClose={() => setInspected(null)}
                    view={view}
                    onViewChange={setView}
                    onStep={{ previous: step(at - 1), next: step(at + 1) }}
                />
            )}
        </>
    );
    return {
        hovered,
        current: floating ? hovered : current,
        view,
        setView,
        focusCard: setCurrent,
        hoverProps,
        inspect,
        layer,
    };
}
