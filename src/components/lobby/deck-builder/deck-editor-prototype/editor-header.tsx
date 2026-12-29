// PROTOTYPE — one header for the three variants: name, size, legality, way out.
import { Undo2 } from "lucide-react";
import { FORMAT_RULES } from "@convex/formats";
import SideboardZoneLabel from "~/components/board/sideboarding/sideboard-zone-label";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import DeckExportButton from "../deck-export-button";
import DeckLegalityChip from "../deck-legality-chip";
import FormatSelect from "../format-select";
import type { ProtoEditor } from "./use-proto-editor";

export default function EditorHeader({
    editor,
    onClose,
}: {
    editor: ProtoEditor;
    onClose: () => void;
}) {
    const label = FORMAT_RULES[editor.format].label;
    return (
        <header className="flex shrink-0 flex-wrap items-center gap-x-5 gap-y-2 short-viewport:gap-y-1">
            <div className="flex min-w-0 flex-1 basis-40 items-center gap-1">
                <Input
                    aria-label="Deck name"
                    value={editor.name}
                    onChange={(e) => editor.setName(e.target.value)}
                    className="h-auto max-w-md min-w-0 border-transparent bg-transparent -ml-2 px-2 type-page-title text-parchment md:type-page-title hover:border-border-subtle"
                />
            </div>
            <div className="flex items-center gap-4 max-md:order-last max-md:w-full max-md:flex-wrap max-md:gap-y-2 [&_div]:mb-0">
                <SideboardZoneLabel count={editor.model.size}>
                    Main
                </SideboardZoneLabel>
                {editor.model.size < editor.minMain && (
                    <span className="-ml-3 type-secondary text-text-muted tabular-nums">
                        / {editor.minMain}
                    </span>
                )}
                <SideboardZoneLabel count={editor.deck.side.length}>
                    Side
                </SideboardZoneLabel>
                {editor.isNew && editor.model.size > 0 ? (
                    <FormatSelect
                        value={editor.format}
                        readOnly={false}
                        onChange={editor.setFormat}
                    />
                ) : (
                    <span className="type-secondary text-text-muted max-sm:hidden">
                        {label}
                    </span>
                )}
                {editor.model.size === 0 ? null : editor.missing > 0 ? (
                    <Badge variant="status">{editor.missing} to go</Badge>
                ) : (
                    <DeckLegalityChip
                        formatLabel={label}
                        {...editor.legality}
                    />
                )}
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
                    <DeckExportButton
                        deck={{
                            cards: editor.deck.main,
                            sideboard: editor.deck.side,
                        }}
                    />
                </span>
                <Button size="large" onClick={onClose}>
                    Save
                </Button>
            </div>
        </header>
    );
}
