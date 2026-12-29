// PROTOTYPE — how many cards match, and one way to clear what narrows them.
import { Button } from "~/components/ui/button";
import { clearAllFilters, describeActiveFilters } from "../filterTags";
import type { ProtoEditor } from "./use-proto-editor";

export default function SearchStatus({ editor }: { editor: ProtoEditor }) {
    const { entries, idle } = editor.search;
    if (idle) return null;
    const tags = describeActiveFilters({
        ...editor.filters,
        text: editor.text,
    });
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
                {editor.corrected && (
                    <span className="ml-2 text-text">
                        No exact match, showing “{editor.corrected}”
                    </span>
                )}
            </span>
            <Button
                variant="ghost"
                size="small"
                onClick={() => {
                    editor.setFilters(clearAllFilters(editor.filters));
                    editor.setText("");
                }}
            >
                Clear
            </Button>
        </div>
    );
}
