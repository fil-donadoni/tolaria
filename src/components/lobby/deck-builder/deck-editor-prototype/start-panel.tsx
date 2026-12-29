// PROTOTYPE — a new deck's first screen: its format, then three ways in.
import { AlignLeft, Plus, Search } from "lucide-react";
import { Button } from "~/components/ui/button";
import { Panel } from "~/components/ui/panel";
import FormatSelect from "../format-select";
import type { ProtoEditor } from "./use-proto-editor";

export default function StartPanel({
    editor,
    onSearch,
    onPaste,
}: {
    editor: ProtoEditor;
    onSearch: () => void;
    onPaste: () => void;
}) {
    const ways = [
        {
            icon: Plus,
            title: "Type a card",
            text: "Write “4 lightning bolt” and press Enter.",
            go: () =>
                document
                    .querySelector<HTMLInputElement>("[data-proto-search]")
                    ?.focus(),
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
            {editor.isNew && (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                    <FormatSelect
                        value={editor.format}
                        readOnly={false}
                        onChange={editor.setFormat}
                    />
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
