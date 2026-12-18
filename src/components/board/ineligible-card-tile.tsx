import type { ReactNode } from "react";

/** A pile card a choice cannot pick: dimmed, not clickable (issue #933).
 *
 *  The fade composites over an opaque backing of the tile's own (issue
 *  #13290). The Focused Choice container is transparent over the board (issue
 *  #11648), so a bare `opacity-40` let the blurred board show THROUGH the
 *  card: a see-through face whose detail is diluted by whatever sits behind
 *  the picker at that viewport, which the nightly raster walk read as a soft
 *  card. Over the backing, a dimmed card reads as a darker card, the same at
 *  every viewport. */
export default function IneligibleCardTile({
    children,
}: {
    children: ReactNode;
}) {
    return (
        <div className="w-full h-full card-corner bg-surface-base">
            <div className="w-full h-full card-corner opacity-40">
                {children}
            </div>
        </div>
    );
}
