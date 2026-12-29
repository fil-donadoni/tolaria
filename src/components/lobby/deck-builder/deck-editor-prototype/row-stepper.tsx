// PROTOTYPE — hover turns the copy badge into ⇄ − n +, as tall as the strip of
// card a pile leaves visible. The rest of the strip still selects the card.
// "+" keeps its place from no copy to many, so it can be pressed repeatedly.
import { ArrowRightLeft, Minus, Plus } from "lucide-react";
import { Button } from "~/components/ui/button";
import type { DeckRow } from "~/lib/deck-page/deckPageTypes";
import { cn } from "~/lib/utils";
import type { ProtoEditor, Zone } from "./use-proto-editor";

const PRESS = "size-9 rounded-full [&_svg]:size-6";
const PLATE =
    "bg-white/12 text-parchment hover:bg-accent hover:text-surface-base";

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
                "pointer-events-none absolute top-0 z-10 flex h-9 items-center rounded-full bg-surface-elevated text-parchment opacity-0 shadow-raised ring-1 ring-border-strong transition-opacity duration-(--motion-base) ring-inset group-focus-within/edit:pointer-events-auto group-focus-within/edit:opacity-100 group-hover/edit:pointer-events-auto group-hover/edit:opacity-100 pointer-coarse:hidden",
                n === 0 &&
                    "pointer-events-auto bg-accent opacity-100 ring-accent",
                shape === "tile" ? "-right-2.5" : "right-0"
            )}
        >
            {n > 0 && (
                <>
                    <Button
                        variant="ghost"
                        size="icon-large"
                        className={cn(PRESS, PLATE, "mr-1")}
                        aria-label={`Move one ${row.name} to the ${other === "side" ? "sideboard" : "maindeck"}`}
                        onClick={() => editor.move(row, zone, other)}
                    >
                        <ArrowRightLeft />
                    </Button>
                    <Button
                        variant="ghost"
                        size="icon-large"
                        className={cn(PRESS, PLATE)}
                        aria-label={`Remove one ${row.name}`}
                        onClick={() => editor.remove(row, zone)}
                    >
                        <Minus />
                    </Button>
                    <span className="w-6 text-center type-body font-bold tabular-nums">
                        {n}
                    </span>
                </>
            )}
            <Button
                variant="ghost"
                size="icon-large"
                className={cn(
                    PRESS,
                    n === 0
                        ? "text-surface-base hover:text-surface-base"
                        : PLATE
                )}
                aria-label={`Add one ${row.name}`}
                onClick={() => editor.add(row, zone)}
            >
                <Plus />
            </Button>
        </span>
    );
}
