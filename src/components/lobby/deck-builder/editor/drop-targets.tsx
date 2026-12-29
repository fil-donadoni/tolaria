import { Panel } from "~/components/ui/panel";
import { cn } from "~/lib/utils";
import type { EditorDrag } from "./useEditorDrag";

const TARGETS = [
    { key: "main", label: "Maindeck" },
    { key: "side", label: "Sideboard" },
    { key: "out", label: "Remove" },
] as const;

/** While a card is dragged, the places it can go. */
export default function DropTargets({ drag }: { drag: EditorDrag }) {
    const { dragged, over } = drag;
    if (!dragged) return null;
    const { from } = dragged;
    return (
        <div className="pointer-events-none fixed inset-x-0 top-28 z-modal flex justify-center gap-3">
            {TARGETS.filter(
                ({ key }) =>
                    key !== from && !(key === "out" && from === "search")
            ).map(({ key, label }) => (
                <Panel
                    key={key}
                    {...drag.target(`zone:${key}`, (card) =>
                        key === "out"
                            ? drag.dropOut(card)
                            : drag.dropInZone(card, key)
                    )}
                    className={cn(
                        "pointer-events-auto flex h-20 w-44 items-center justify-center border-2 border-dashed type-panel-title",
                        over === `zone:${key}`
                            ? "border-accent text-parchment"
                            : "border-border-strong text-text-muted"
                    )}
                >
                    {label}
                </Panel>
            ))}
        </div>
    );
}
