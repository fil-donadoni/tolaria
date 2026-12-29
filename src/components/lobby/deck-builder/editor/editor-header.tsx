import { Undo2 } from "lucide-react";
import { FORMAT_RULES } from "@convex/formats";
import SideboardZoneLabel from "~/components/board/sideboarding/sideboard-zone-label";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { SIDEBOARD_LIMIT } from "~/lib/deckSideboard";
import DeckExportButton from "../deck-export-button";
import EditorFormat from "./editor-format";
import EditorLegality from "./editor-legality";
import EditorMenu from "./editor-menu";
import type { DeckEditor } from "./useDeckEditor";

/** The deck's name, size and legality, and the way out. */
export default function EditorHeader({
    editor,
    onDelete,
}: {
    editor: DeckEditor;
    onDelete?: () => Promise<void>;
}) {
    const { deck, minMain } = editor;
    const size = deck.cards.length;
    const side = deck.sideboard.length;
    return (
        <header className="flex shrink-0 flex-wrap items-center gap-x-5 gap-y-2 short-viewport:gap-y-1">
            <div className="flex min-w-0 flex-1 basis-40 items-center gap-1">
                <Input
                    aria-label="Deck name"
                    value={deck.name}
                    onChange={(e) => editor.setName(e.target.value)}
                    className="-ml-2 h-auto max-w-md min-w-0 border-transparent bg-transparent px-2 type-page-title text-parchment hover:border-border-subtle md:type-page-title"
                />
            </div>
            <div className="flex items-center gap-4 max-md:order-last max-md:w-full max-md:flex-wrap max-md:gap-y-2 [&_div]:mb-0">
                <SideboardZoneLabel count={size}>Main</SideboardZoneLabel>
                {size < minMain && (
                    <span className="-ml-3 type-secondary text-text-muted tabular-nums">
                        / {minMain}
                    </span>
                )}
                <SideboardZoneLabel count={side}>Side</SideboardZoneLabel>
                {side > SIDEBOARD_LIMIT && (
                    <span className="-ml-3 type-secondary text-danger-strong">
                        over limit
                    </span>
                )}
                {editor.setFormat && !editor.empty ? (
                    <EditorFormat editor={editor} />
                ) : (
                    <span className="type-secondary text-text-muted max-sm:hidden">
                        {FORMAT_RULES[editor.format].label}
                    </span>
                )}
                <EditorLegality editor={editor} />
            </div>
            <div className="flex items-center gap-2 max-md:ml-auto">
                <Button
                    variant="ghost"
                    size="icon-large"
                    aria-label="Undo"
                    disabled={!editor.canUndo}
                    onClick={editor.undo}
                >
                    <Undo2 />
                </Button>
                <span className="max-sm:hidden">
                    <DeckExportButton deck={deck} />
                </span>
                <EditorMenu editor={editor} onDelete={onDelete} />
                <Button
                    size="large"
                    disabled={editor.saving}
                    onClick={() => void editor.save()}
                >
                    Save
                </Button>
            </div>
        </header>
    );
}
