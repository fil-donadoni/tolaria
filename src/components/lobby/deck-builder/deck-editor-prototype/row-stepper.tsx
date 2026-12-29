// PROTOTYPE — hover turns the copy badge into − n + and "to the other zone".
import { ArrowRightLeft, Minus, Plus } from "lucide-react";
import { Button } from "~/components/ui/button";
import type { DeckRow } from "~/lib/deck-page/deckPageTypes";
import { cn } from "~/lib/utils";
import type { ProtoEditor, Zone } from "./use-proto-editor";

export default function RowStepper({
    editor,
    row,
    zone,
    shape,
}: {
    editor: ProtoEditor;
    row: DeckRow;
    zone: Zone;
    shape: "tile" | "row";
}) {
    const n = editor.copies(row.name)[zone];
    const other: Zone = zone === "main" ? "side" : "main";
    return (
        <span
            className={cn(
                "pointer-events-none absolute z-10 flex items-center rounded-full bg-surface-elevated text-parchment opacity-0 shadow-resting ring-1 ring-border-strong transition-opacity duration-(--motion-base) group-focus-within/edit:pointer-events-auto group-focus-within/edit:opacity-100 group-hover/edit:pointer-events-auto group-hover/edit:opacity-100 pointer-coarse:hidden",
                n === 0 &&
                    "pointer-events-auto bg-accent text-surface-base opacity-100 ring-accent",
                shape === "tile" ? "top-1 -right-2.5" : "inset-y-1 right-1"
            )}
        >
            {n > 0 && (
                <Button
                    variant="ghost"
                    size="icon-small"
                    aria-label={`Move one ${row.name} to the ${other === "side" ? "sideboard" : "maindeck"}`}
                    onClick={() => editor.move(row, zone, other)}
                >
                    <ArrowRightLeft />
                </Button>
            )}
            {n > 0 && (
                <Button
                    variant="ghost"
                    size="icon-small"
                    aria-label={`Remove one ${row.name}`}
                    onClick={() => editor.remove(row, zone)}
                >
                    <Minus />
                </Button>
            )}
            {n > 0 && (
                <span className="min-w-4 text-center type-secondary font-bold tabular-nums">
                    {n}
                </span>
            )}
            <Button
                variant="ghost"
                size={n === 0 ? "icon-regular" : "icon-small"}
                className={
                    n === 0
                        ? "text-surface-base hover:text-surface-base"
                        : undefined
                }
                aria-label={`Add one ${row.name}`}
                onClick={() => editor.add(row, zone)}
            >
                <Plus />
            </Button>
        </span>
    );
}
