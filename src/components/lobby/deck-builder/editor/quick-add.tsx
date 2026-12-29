import { Plus, Search } from "lucide-react";
import { useEffect, useState } from "react";
import { FORMAT_RULES } from "@convex/formats";
import { Button } from "~/components/ui/button";
import { Panel } from "~/components/ui/panel";
import { registerCardSearchField } from "~/lib/cardSearchField";
import type { DeckRow } from "~/lib/deck-page/deckPageTypes";
import { isMacPlatform } from "~/lib/hotkeys";
import { QUICK_ADD_MIN } from "~/lib/quickAdd";
import { cn } from "~/lib/utils";
import IconInput from "./icon-input";
import QuickAddOption from "./quick-add-option";
import type { DeckEditor } from "./useDeckEditor";
import type { EditorView } from "./useEditorView";
import { useQuickAdd } from "./useQuickAdd";

const LIST_ID = "quick-add-list";
const optionId = (i: number) => `${LIST_ID}-${i}`;

/** "4 lightning bolt", Enter (issue #15196). */
export default function QuickAdd({
    editor,
    view,
    searching,
    onSearch,
}: {
    editor: DeckEditor;
    view: EditorView;
    /** The card search is open, with a field of its own. */
    searching: boolean;
    /** Carries the typed words over to the card search. */
    onSearch: (words: string) => void;
}) {
    const [typed, setTyped] = useState("");
    const [at, setAt] = useState(0);
    const [said, setSaid] = useState("");
    const { count, words, want, found, ready, settle } = useQuickAdd(
        editor,
        typed
    );
    const input = view.quickAdd;
    // ⌘/Ctrl+K goes to the field on screen: the card search's while it is open.
    useEffect(() => {
        if (searching || !input.current) return;
        return registerCardSearchField(input.current);
    }, [searching, input]);

    const type = (next: string) => {
        setTyped(next);
        setAt(0);
    };
    const add = (row: DeckRow, toSideboard: boolean) => {
        editor.add(row, toSideboard ? "side" : "main", count);
        setSaid(
            `Added ${count} ${row.name}${toSideboard ? " to the sideboard" : ""}`
        );
        type("");
    };
    const search = () => {
        onSearch(words);
        type("");
    };
    const open = want.length >= QUICK_ADD_MIN;
    return (
        <div className="relative min-w-0 flex-1">
            <IconInput
                ref={input}
                icon={Plus}
                role="combobox"
                aria-expanded={open && found.length > 0}
                aria-controls={LIST_ID}
                aria-activedescendant={
                    open && found[at] ? optionId(at) : undefined
                }
                aria-autocomplete="list"
                aria-label="Quick add"
                autoComplete="off"
                placeholder={said || "Quick add: 4 lightning bolt"}
                value={typed}
                onChange={(e) => type(e.target.value)}
                onKeyDown={(e) => {
                    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                        e.preventDefault();
                        const step = e.key === "ArrowDown" ? 1 : -1;
                        if (found.length)
                            setAt((at + step + found.length) % found.length);
                    } else if (e.key === "Enter") {
                        if (e.metaKey || e.ctrlKey) return search();
                        const row = settle()[at];
                        if (row) add(row, e.shiftKey);
                    } else if (e.key === "Escape") {
                        type("");
                    }
                }}
            />
            <span role="status" className="sr-only">
                {said}
            </span>
            {open && (
                <Panel
                    tone="accent"
                    className={cn(
                        "absolute inset-x-0 z-30 min-w-72 overflow-hidden p-0",
                        // At the bottom of a phone it opens upwards.
                        view.phone ? "bottom-full mb-2" : "top-full mt-2"
                    )}
                >
                    {found.length === 0 && ready && (
                        <p className="px-3 py-2 type-body text-text-muted">
                            No {FORMAT_RULES[editor.format].label} card has this
                            name.
                        </p>
                    )}
                    <ul id={LIST_ID} role="listbox" aria-label="Matching cards">
                        {found.map((row, i) => (
                            <QuickAddOption
                                key={row.cardId}
                                id={optionId(i)}
                                row={row}
                                {...editor.copiesNamed(row.name)}
                                active={i === at}
                                onPoint={() => i !== at && setAt(i)}
                                onPick={(side) => add(row, side)}
                            />
                        ))}
                    </ul>
                    <Button
                        variant="ghost"
                        className="w-full justify-start rounded-none border-t border-border-subtle"
                        onClick={search}
                    >
                        <Search aria-hidden />
                        Search every card for “{words}”
                    </Button>
                    <p className="border-t border-border-subtle px-3 py-1.5 type-secondary text-text-muted pointer-coarse:hidden">
                        Enter adds {count} · Shift+Enter to the sideboard ·{" "}
                        {isMacPlatform() ? "⌘" : "Ctrl+"}Enter searches
                    </p>
                </Panel>
            )}
        </div>
    );
}
