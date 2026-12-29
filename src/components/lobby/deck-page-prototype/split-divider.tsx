// PROTOTYPE — throwaway. The deckbuilder's "Split creatures" divider; the real
// page extracts it from `deck-split-grid.tsx`.
import { ChevronDown, ChevronUp } from "lucide-react";
import type { DeckBand } from "./deck-groups";

export default function SplitDivider({
    bands,
}: {
    bands: readonly DeckBand[];
}) {
    return (
        <div className="relative my-4 flex h-6 items-center">
            <span className="absolute inset-x-0 top-1/2 h-px bg-border-strong" />
            <span className="relative flex shrink-0 items-center gap-2 rounded-full border border-border-strong bg-surface-base px-2 py-0.5 type-label font-semibold whitespace-nowrap text-text-muted">
                <span>
                    <ChevronUp aria-hidden className="inline size-3" />{" "}
                    Creatures {bands[0].count}
                </span>
                <span className="text-text-disabled">·</span>
                <span>
                    <ChevronDown aria-hidden className="inline size-3" />{" "}
                    Non-creatures {bands[1].count}
                </span>
            </span>
        </div>
    );
}
