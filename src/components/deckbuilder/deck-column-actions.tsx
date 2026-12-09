import { useState } from "react";
import { MANUAL_COLUMN_LABEL_MAX } from "@convex/deckLayout";
import { Button } from "~/components/ui/button";
import { Check, Pencil, X } from "lucide-react";
import { Input } from "~/components/ui/input";
import { ControlTooltip } from "~/components/ui/control-tooltip";

/** The one reason a Column can refuse to be deleted (ADR 0075 §2: "deletable
 *  only while empty"), shown to the player rather than left as a dead control.
 *  Exported so the mounted test asserts the SAME string the UI renders. */
export const COLUMN_DELETE_BLOCKED_REASON =
    "Move its cards out first — a column can only be deleted while it is empty.";

export interface DeckColumnActionsProps {
    columnId: string;
    label: string;
    /** Renaming is offered for MANUAL Columns only: a generated Column's label
     *  is derived from its Grouping (`MV 5`, `White`) and would be regenerated
     *  over on the next resolve, and the Catch-All's label is fixed. */
    onRename?: (columnId: string, label: string) => void;
    /** Absent = this Column can never be deleted (the Catch-All). Present with
     *  `deletable: false` = it could be, but is not empty right now — which is
     *  rendered as a disabled control carrying the reason, never as a missing
     *  one, so the rule is discoverable instead of mysterious. */
    onDelete?: (columnId: string) => void;
    deletable: boolean;
}

/**
 * The rename/delete controls in one Column's header (ADR 0075 §2, PRD #1617
 * stories 17–20, issue #1626).
 *
 * The delete rule is the whole point and is enforced by the ENGINE
 * (`canDeleteColumn`), computed over the column's UNFILTERED cards: a Zone
 * filter hides cards without emptying a Column, so judging deletability on
 * what is currently VISIBLE would let a filter authorise a deletion that
 * displaces the cards it is hiding — exactly the "a deletion can never lose a
 * card" guarantee the empty-only rule exists to give.
 */
export default function DeckColumnActions({
    columnId,
    label,
    onRename,
    onDelete,
    deletable,
}: DeckColumnActionsProps) {
    const [renaming, setRenaming] = useState(false);
    const [draft, setDraft] = useState(label);

    if (renaming && onRename) {
        return (
            <form
                className="flex items-center gap-0.5"
                onSubmit={(e) => {
                    e.preventDefault();
                    onRename(columnId, draft);
                    setRenaming(false);
                }}
            >
                <Input
                    autoFocus
                    value={draft}
                    maxLength={MANUAL_COLUMN_LABEL_MAX}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={(e) => {
                        if (e.key === "Escape") {
                            setDraft(label);
                            setRenaming(false);
                        }
                    }}
                    className="px-1"
                    aria-label={`Rename column ${label}`}
                />
                <Button
                    variant="ghost"
                    size="icon-small"
                    type="submit"
                    aria-label={`Save name for column ${label}`}
                >
                    <Check aria-hidden />
                </Button>
            </form>
        );
    }

    return (
        <span className="flex shrink-0 items-center gap-0.5">
            {onRename && (
                <ControlTooltip
                    label={`Rename column ${label}`}
                    trigger={
                        <Button
                            variant="ghost"
                            size="icon-small"
                            type="button"
                            onClick={() => {
                                setDraft(label);
                                setRenaming(true);
                            }}
                            aria-label={`Rename column ${label}`}
                        >
                            <Pencil aria-hidden />
                        </Button>
                    }
                />
            )}
            {onDelete && (
                <ControlTooltip
                    disabledHost={deletable ? undefined : "inline-flex"}
                    label={
                        deletable
                            ? `Delete column ${label}`
                            : COLUMN_DELETE_BLOCKED_REASON
                    }
                    trigger={
                        <Button
                            variant="ghost"
                            size="icon-small"
                            type="button"
                            disabled={!deletable}
                            onClick={() => onDelete(columnId)}
                            className="enabled:hover:text-danger-strong"
                            aria-label={
                                deletable
                                    ? `Delete column ${label}`
                                    : `Cannot delete column ${label}. ${COLUMN_DELETE_BLOCKED_REASON}`
                            }
                        >
                            <X aria-hidden />
                        </Button>
                    }
                />
            )}
        </span>
    );
}
