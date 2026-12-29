import { Search } from "lucide-react";
import { useEffect, useRef } from "react";
import { registerCardSearchField } from "~/lib/cardSearchField";
import IconInput from "./icon-input";
import type { EditorSearch } from "./useEditorSearch";

/** The card search's box. While it is on screen ⌘/Ctrl+K comes here. */
export default function SearchField({ search }: { search: EditorSearch }) {
    const input = useRef<HTMLInputElement>(null);
    useEffect(
        () =>
            input.current ? registerCardSearchField(input.current) : undefined,
        []
    );
    return (
        <IconInput
            ref={input}
            icon={Search}
            aria-label="Search cards"
            placeholder="Name, rules text, t:goblin, mv<=2…"
            value={search.text}
            onChange={(e) => search.setText(e.target.value)}
            onKeyDown={(e) => {
                // A space ends the last word: a token becomes its filter.
                if (e.key === "Enter") search.setText(`${search.text} `);
            }}
        />
    );
}
