// PROTOTYPE — while a card is dragged, the places it can go.
import type { DeckRow } from "~/lib/deck-page/deckPageTypes";
import { cn } from "~/lib/utils";
import { useState } from "react";
import type { ProtoEditor } from "./use-proto-editor";

const TARGETS = [
    { key: "main", label: "Maindeck" },
    { key: "side", label: "Sideboard" },
    { key: "out", label: "Remove" },
] as const;

export default function DropTargets({ editor }: { editor: ProtoEditor }) {
    const [over, setOver] = useState<string | null>(null);
    const { drag } = editor;
    if (!drag) return null;
    const drop = (key: (typeof TARGETS)[number]["key"], row: DeckRow) => {
        if (key === "out") {
            if (drag.from !== "search") editor.remove(row, drag.from);
        } else if (drag.from === "search") editor.add(row, key);
        else if (drag.from !== key) editor.move(row, drag.from, key);
        editor.setDrag(null);
    };
    return (
        <div className="pointer-events-none fixed inset-x-0 top-28 z-modal flex justify-center gap-3">
            {TARGETS.filter(
                (t) =>
                    t.key !== drag.from &&
                    !(t.key === "out" && drag.from === "search")
            ).map((t) => (
                <div
                    key={t.key}
                    onDragOver={(e) => {
                        e.preventDefault();
                        setOver(t.key);
                    }}
                    onDragLeave={() => setOver(null)}
                    onDrop={() => drop(t.key, drag.row)}
                    className={cn(
                        "pointer-events-auto flex h-20 w-44 items-center justify-center rounded-panel border-2 border-dashed bg-surface-elevated type-panel-title shadow-floating",
                        over === t.key
                            ? "border-accent text-parchment"
                            : "border-border-strong text-text-muted"
                    )}
                >
                    {t.label}
                </div>
            ))}
        </div>
    );
}
