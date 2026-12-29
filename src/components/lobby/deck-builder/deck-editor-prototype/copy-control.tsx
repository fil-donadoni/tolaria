// PROTOTYPE — the labelled "− n +" of a card in one zone, finger-sized on touch.
import { Minus, Plus } from "lucide-react";
import { Button } from "~/components/ui/button";
import type { DeckRow } from "~/lib/deck-page/deckPageTypes";
import { cn } from "~/lib/utils";
import type { ProtoEditor, Zone } from "./use-proto-editor";

export default function CopyControl({
    editor,
    row,
    zone,
    label,
}: {
    editor: ProtoEditor;
    row: DeckRow;
    zone: Zone;
    label?: string;
}) {
    const n = editor.copies(row.name)[zone];
    return (
        <div
            className={cn(
                "flex items-center",
                label ? "gap-1" : "justify-between"
            )}
        >
            {label && (
                <span className="mr-auto type-body text-text">{label}</span>
            )}
            <Button
                variant="secondary"
                size="icon-large"
                disabled={n === 0}
                aria-label={`Remove one ${row.name}`}
                onClick={() => editor.remove(row, zone)}
            >
                <Minus />
            </Button>
            <span className="min-w-5 text-center type-body font-bold text-parchment tabular-nums">
                {n}
            </span>
            <Button
                variant="secondary"
                size="icon-large"
                aria-label={`Add one ${row.name}`}
                onClick={() => editor.add(row, zone)}
            >
                <Plus />
            </Button>
        </div>
    );
}
