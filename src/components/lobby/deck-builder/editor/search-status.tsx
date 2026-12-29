import { Button } from "~/components/ui/button";
import { clearAllFilters, describeActiveFilters } from "../filterTags";
import type { EditorSearch } from "./useEditorSearch";

/** How many cards match and what narrows them, with one way to clear it. */
export default function SearchStatus({ search }: { search: EditorSearch }) {
    const { entries, idle, loading, filters, text, corrected } = search;
    if (idle || loading) return null;
    const tags = describeActiveFilters({ ...filters, text });
    return (
        <div className="flex min-h-7 items-center justify-between gap-3 type-secondary text-text-muted">
            <span aria-live="polite">
                <strong className="text-parchment tabular-nums">
                    {entries.length}
                </strong>{" "}
                {entries.length === 1 ? "card" : "cards"}
                <span className="ml-2">
                    {tags.map((t) => t.label).join(" · ")}
                </span>
                {corrected && (
                    <span className="ml-2 text-text">
                        No exact match, showing “{corrected}”
                    </span>
                )}
            </span>
            <Button
                variant="ghost"
                size="small"
                onClick={() => {
                    search.setText("");
                    search.setFilters(
                        clearAllFilters({ ...filters, text: "" })
                    );
                }}
            >
                Clear
            </Button>
        </div>
    );
}
