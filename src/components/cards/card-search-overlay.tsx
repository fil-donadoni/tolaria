// surface-form: dialog
import { useState } from "react";
import { Command, CommandDialog } from "@/components/ui/command";
import { CloseButton } from "~/components/ui/close-button";
import { Keycap } from "~/components/ui/keycap";
import { HOTKEYS } from "~/lib/hotkeys";
import { isTextActive } from "~/components/lobby/deck-builder/useCardSearch";
import { cardSearchTarget } from "~/lib/cardSearchTarget";
import CardSearchPreview from "./card-search-preview";
import CardSearchInput from "./card-search-input";

/**
 * The global card search overlay (issue #12184): one input over a live preview
 * of the first matches. Submitting hands the query to `onSearch` (the deck
 * builder opens on it); picking a row hands that card's exact name, quoted.
 *
 * Presentational: it owns the typed text and nothing else — the open state,
 * the hotkey and the navigation live in `CardSearchProvider`, so the three
 * triggers share ONE instance.
 */
export default function CardSearchOverlay({
    open,
    onOpenChange,
    onSearch,
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    /** Open the deck builder on this URL search (`encodeFilters`' own). */
    onSearch: (search: Record<string, unknown>) => void;
}) {
    const [query, setQuery] = useState("");
    const active = isTextActive(query);

    const handleOpenChange = (next: boolean) => {
        // A reopened overlay starts empty, like a command palette.
        if (!next) setQuery("");
        onOpenChange(next);
    };

    return (
        <CommandDialog
            open={open}
            onOpenChange={handleOpenChange}
            title="Search cards"
            description="Search every card by name, type or rules text"
        >
            {/* vimBindings off: cmdk binds Ctrl+K to "previous item" and
                prevents its default, which would swallow the hotkey that
                closes this overlay off macOS. cmdk's own filtering is off: the preview IS the deck builder's
                matcher, and a second filter pass would be a second matcher. */}
            <Command shouldFilter={false} vimBindings={false} loop>
                <div className="relative">
                    <CardSearchInput value={query} onChange={setQuery} />
                    {query.length > 0 && (
                        <CloseButton
                            onClick={() => setQuery("")}
                            className="absolute right-3 top-1/2 -translate-y-1/2"
                            aria-label="Clear search"
                        />
                    )}
                </div>
                <CardSearchPreview
                    query={query}
                    onSearch={() => active && onSearch(cardSearchTarget(query))}
                    onPick={(name) => onSearch(cardSearchTarget(`"${name}"`))}
                />
                <div className="flex items-center justify-between gap-2 border-t border-border-subtle px-3 py-2 text-xs text-text-muted">
                    <span>Search cards from any page</span>
                    <Keycap hotkey={HOTKEYS.searchCards} />
                </div>
            </Command>
        </CommandDialog>
    );
}
