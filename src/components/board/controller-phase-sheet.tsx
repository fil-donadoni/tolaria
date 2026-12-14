// surface-form: dialog
import ControllerPhaseList from "./controller-phase-list";
import { Sheet, SheetContent } from "~/components/ui/sheet";

/** Portrait bottom sheet (#335) holding the full phase list: the shared
 *  sheet's bottom mode (`ui/sheet.tsx`, issue #11633) around the SAME
 *  {@link ControllerPhaseList} the desktop panel uses, so the YOU/OPP stop
 *  toggles route through the identical `useSkipPhasePreferences` path — only
 *  the shell (bottom sheet vs. right-edge panel) and the touch sizing differ.
 *  The `[data-phase-sheet]` flag scopes the larger hit targets via a sibling
 *  stylesheet rule without forking the list component.
 *
 *  Dismissal is the sheet's own: the grip drag (issue #1761, now the one
 *  swipe gesture every bottom sheet shares), the backdrop, Escape, and the
 *  list's X.
 *
 *  No breakpoint hides it (issue #12664): only the portrait bottom bar opens
 *  it, and the shared sheet's scrim is never hidden, so a `md:hidden` panel
 *  left a scrim with nothing on it once the viewport crossed 768px with the
 *  sheet open (a rotation). It stays open and dismissable instead. */
export default function ControllerPhaseSheet({
    onClose,
}: {
    onClose: () => void;
}) {
    return (
        <Sheet open onOpenChange={(next) => !next && onClose()}>
            <SheetContent
                side="bottom"
                aria-label="Phase sheet"
                data-phase-sheet=""
            >
                {/* The bottom bar's Phase tab shows the abbreviated
                 *  `compact` step word in this portrait context, so the
                 *  sheet is the one place the row's `({compact})` decoder
                 *  earns its keep (#1860 review round 3, finding 2). */}
                <ControllerPhaseList onClose={onClose} showCompactDecoder />
            </SheetContent>
        </Sheet>
    );
}
