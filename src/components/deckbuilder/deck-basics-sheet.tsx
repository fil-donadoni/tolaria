// surface-form: dialog
import type { ReactNode } from "react";
import { Sheet, SheetContent } from "~/components/ui/sheet";

/**
 * The basic-lands BOTTOM SHEET (issue #2584, PRD #2405 slice 5).
 *
 * `PoolBasicLandsBar` is the ONE basics bar both builders already share
 * (#1627/#1629) and it stays that — this only changes WHERE it is mounted on a
 * phone. Inline, it is a permanent band of five steppers plus an art picker
 * competing with the card panes for a 844px-tall screen; behind the bottom
 * bar's `Lands` button it costs nothing until asked for.
 *
 * Modal, unlike the Peek Panel: adding lands is a deliberate detour, not the
 * "tap the next card" flow the panel has to stay out of the way of. A tap on
 * the scrim closes it.
 *
 * The sheet MACHINERY (portal, scrim, grip, title row, height cap, Escape) is
 * the shared sheet's bottom mode (`ui/sheet.tsx`, issue #11633).
 */
export default function DeckBasicsSheet({
    open,
    onClose,
    children,
}: {
    open: boolean;
    onClose: () => void;
    children: ReactNode;
}) {
    return (
        <Sheet open={open} onOpenChange={(next) => !next && onClose()}>
            <SheetContent
                side="bottom"
                title="Basic lands"
                data-basics-sheet=""
            >
                {children}
            </SheetContent>
        </Sheet>
    );
}
