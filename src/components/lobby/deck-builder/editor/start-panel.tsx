import { AlignLeft, Plus, Search } from "lucide-react";
import { Button } from "~/components/ui/button";
import { Panel } from "~/components/ui/panel";
import EditorFormat from "./editor-format";
import type { DeckEditor } from "./useDeckEditor";

/** The first screen of a deck with no cards: its format, then three ways in
 *  (issue #15196). */
export default function StartPanel({
    editor,
    onType,
    onSearch,
    onPaste,
}: {
    editor: DeckEditor;
    onType: () => void;
    onSearch: () => void;
    onPaste: () => void;
}) {
    const ways = [
        {
            icon: Plus,
            title: "Type a card",
            text: "Write “4 lightning bolt” and press Enter.",
            go: onType,
        },
        {
            icon: Search,
            title: "Search every card",
            text: "Browse by colour, type and mana value.",
            go: onSearch,
        },
        {
            icon: AlignLeft,
            title: "Paste a list",
            text: "Bring a deck in from anywhere.",
            go: onPaste,
        },
    ];
    return (
        <Panel density="comfortable" className="flex flex-col gap-5">
            {editor.setFormat && (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                    <EditorFormat editor={editor} />
                    <span className="type-secondary text-text-muted">
                        {editor.minMain > 0
                            ? `At least ${editor.minMain} cards. The search only offers cards legal here.`
                            : "Any card, any number of cards."}
                    </span>
                </div>
            )}
            <div className="grid gap-3 md:grid-cols-3">
                {ways.map(({ icon: Icon, title, text, go }) => (
                    <Button
                        key={title}
                        variant="secondary"
                        onClick={go}
                        className="h-auto flex-col items-start justify-start gap-1 p-4 text-left whitespace-normal"
                    >
                        <span className="flex items-center gap-2 type-panel-title text-parchment">
                            <Icon aria-hidden />
                            {title}
                        </span>
                        <span className="type-secondary font-normal text-text-muted">
                            {text}
                        </span>
                    </Button>
                ))}
            </div>
        </Panel>
    );
}
