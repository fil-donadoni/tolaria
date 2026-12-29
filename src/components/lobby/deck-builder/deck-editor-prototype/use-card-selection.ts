// PROTOTYPE — the card preview answers to a click, never to the pointer passing
// by: the way from a card to its controls crosses other cards.
// Same shape as the deck page's reader, so its views take either.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { DeckCardReader } from "~/hooks/useDeckCardReader";
import useSessionPreviewView from "~/hooks/useSessionPreviewView";
import type { DeckRow } from "~/lib/deck-page/deckPageTypes";

const nothing = () => {};

export function useCardSelection({
    order,
    owned,
    column,
}: {
    order: readonly DeckRow[];
    /** Every card of the deck: a new printing reaches the selected card. */
    owned: readonly DeckRow[];
    column: boolean;
}): DeckCardReader {
    const [picked, setPicked] = useState<DeckRow | null>(null);
    const [inspected, setInspected] = useState<DeckRow | null>(null);
    const [view, setView] = useSessionPreviewView();
    const anchorRef = useRef<HTMLElement | null>(null);
    const live = useCallback(
        (row: DeckRow | null) =>
            row &&
            (owned.find((r) => r.cardId === row.cardId) ??
                owned.find((r) => r.name === row.name) ??
                row),
        [owned]
    );
    const current = live(picked);

    // Without the column the preview sits beside the card until you click away.
    const floats = picked !== null && !column;
    useEffect(() => {
        if (!floats) return;
        const onDown = (e: PointerEvent) => {
            if (
                e.target instanceof Element &&
                !e.target.closest(
                    "[data-card-preview-anchored],[data-deck-card]"
                )
            )
                setPicked(null);
        };
        const onKey = (e: KeyboardEvent) =>
            e.key === "Escape" && setPicked(null);
        document.addEventListener("pointerdown", onDown);
        document.addEventListener("keydown", onKey);
        return () => {
            document.removeEventListener("pointerdown", onDown);
            document.removeEventListener("keydown", onKey);
        };
    }, [floats]);

    const cardProps = useCallback<DeckCardReader["cardProps"]>(
        (row) => ({
            "data-deck-card": row.cardId,
            onPointerEnter: nothing,
            onPointerLeave: nothing,
            onPointerDown: nothing,
            onFocus: nothing,
            onClick: (e) => {
                const how = (e.nativeEvent as PointerEvent).pointerType;
                if (!column && how === "touch") {
                    setInspected(row);
                    return;
                }
                anchorRef.current = e.currentTarget;
                setPicked(row);
            },
        }),
        [column]
    );

    const stops = useMemo(
        () => [...new Map(order.map((r) => [r.cardId, r])).values()],
        [order]
    );
    const seen = live(inspected);
    const at = stops.findIndex((r) => r.cardId === seen?.cardId);
    const step = (i: number) =>
        at >= 0 && stops[i] ? () => setInspected(stops[i]) : undefined;
    return {
        current,
        hovered: column ? null : current,
        anchorRef,
        inspected: seen,
        onStep: { previous: step(at - 1), next: step(at + 1) },
        closeInspect: () => setInspected(null),
        view,
        setView,
        cardProps,
    };
}
