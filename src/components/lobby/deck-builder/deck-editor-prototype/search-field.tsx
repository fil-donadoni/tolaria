// PROTOTYPE — the search box, always the full width of what holds it.
import { Search } from "lucide-react";
import IconInput from "./icon-input";
import type { ProtoEditor } from "./use-proto-editor";

export default function SearchField({ editor }: { editor: ProtoEditor }) {
    return (
        <IconInput
            icon={Search}
            data-proto-search
            aria-label="Search cards"
            placeholder="Name, rules text, t:goblin, mv<=2…"
            value={editor.text}
            onChange={(e) => editor.setText(e.target.value)}
            onKeyDown={(e) => {
                if (e.key === "Enter") editor.setText(`${editor.text} `);
            }}
        />
    );
}
