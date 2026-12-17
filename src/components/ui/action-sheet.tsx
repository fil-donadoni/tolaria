import { useId } from "react";
import { withSymbols } from "~/lib/oracle-text";
import { Button } from "~/components/ui/button";
import { Sheet, SheetContent } from "~/components/ui/sheet";

export type ActionSheetItem = {
    key: string;
    label: React.ReactNode;
    onSelect: (e: React.MouseEvent | React.TouchEvent) => void;
    /** A choice inside the row (a mana ability's symbols): the row's text
     *  labels the group and each choice is its own target. */
    choices?: {
        key: string;
        /** Accessible name: `label` is usually a symbol. */
        name: string;
        label: React.ReactNode;
        onSelect: () => void;
    }[];
};

type ActionSheetProps = {
    open: boolean;
    onClose: () => void;
    items: ActionSheetItem[];
};

/**
 * The item-list CONTENT of the shared sheet's bottom mode (issue #11633): a
 * list of verbs, one row each, in `SheetContent side="bottom"`. The shell —
 * portal, scrim, grip, swipe-to-dismiss, height cap — is the sheet's own;
 * this file only lays out the rows and closes after a pick.
 */
export default function ActionSheet({
    open,
    onClose,
    items,
}: ActionSheetProps) {
    const id = useId();
    return (
        <Sheet open={open} onOpenChange={(next) => !next && onClose()}>
            <SheetContent
                side="bottom"
                aria-label="Actions"
                // Queryable handle (issue #2584) — the sheet portals to
                // `document.body`, so a test scoping a click to it has nothing
                // else to select on.
                data-action-sheet
            >
                <div className="flex flex-col gap-[var(--menu-row-gap)] px-2 pb-[max(env(safe-area-inset-bottom),1rem)]">
                    {items.map((item) =>
                        item.choices ? (
                            <div
                                key={item.key}
                                role="group"
                                aria-labelledby={`${id}-${item.key}`}
                                className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 text-sm text-text"
                            >
                                <span id={`${id}-${item.key}`}>
                                    {withSymbols(item.label)}
                                </span>
                                <span className="flex flex-wrap gap-1">
                                    {item.choices.map((choice) => (
                                        <Button
                                            key={choice.key}
                                            variant="ghost"
                                            size="large"
                                            aria-label={choice.name}
                                            onClick={() => {
                                                choice.onSelect();
                                                onClose();
                                            }}
                                        >
                                            {choice.label}
                                        </Button>
                                    ))}
                                </span>
                            </div>
                        ) : (
                            <button
                                key={item.key}
                                type="button"
                                // `--menu-row-h` (44px, ADR 0103 §5) — a MIN,
                                // so a wrapping label still grows the row.
                                className="w-full min-h-[var(--menu-row-h)] text-left px-4 py-3 text-sm text-text rounded-lg active:bg-surface-elevated transition-colors"
                                onClick={(e) => {
                                    item.onSelect(e);
                                    onClose();
                                }}
                            >
                                {withSymbols(item.label)}
                            </button>
                        )
                    )}
                </div>
            </SheetContent>
        </Sheet>
    );
}
