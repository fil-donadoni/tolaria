// PROTOTYPE — throwaway. Sideboarding's cascade heading: title, then count.
import { ColorMark } from "./curve-shared";
import { total } from "./deck-model";
import type { DeckGroup } from "./deck-groups";

export default function ColumnHeader({ group }: { group: DeckGroup }) {
    return (
        <div className="mb-1.5 flex items-center justify-between text-xs">
            <span className="flex items-center gap-1.5 text-parchment">
                {group.color && (
                    <span aria-hidden>
                        <ColorMark color={group.color} size={14} />
                    </span>
                )}
                {group.title}
            </span>
            <span className="text-text-muted tabular-nums">
                {total(group.rows)}
            </span>
        </div>
    );
}
