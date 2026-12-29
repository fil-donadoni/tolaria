import { AlignLeft, LayoutGrid, List } from "lucide-react";
import type { ReactNode } from "react";
import ZoneAddColumnControl from "~/components/deckbuilder/zone-add-column-control";
import ZoneGroupingSelect from "~/components/deckbuilder/zone-grouping-select";
import ZoneSplitCreaturesToggle from "~/components/deckbuilder/zone-split-creatures-toggle";
import SegmentedControl from "~/components/ui/segmented-control";
import BasicsButton from "./basics-button";
import type { DeckEditor } from "./useDeckEditor";
import type { EditorView, EditorViewKind } from "./useEditorView";

const segment = (Icon: typeof List, text: string) => (
    <span className="flex items-center gap-1.5">
        <Icon className="size-3.5" aria-hidden />
        {text}
    </span>
);
const VIEWS: readonly { value: EditorViewKind; label: ReactNode }[] = [
    { value: "piles", label: segment(LayoutGrid, "Piles") },
    { value: "list", label: segment(List, "List") },
    { value: "text", label: segment(AlignLeft, "Text") },
];

/** The deck page's toolbar, plus the text view, the basics and the player's
 *  own Columns. */
export default function DeckToolbar({
    editor,
    view,
}: {
    editor: DeckEditor;
    view: EditorView;
}) {
    return (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 max-md:gap-x-3">
            <SegmentedControl
                options={VIEWS}
                value={view.view}
                onChange={view.setView}
                ariaLabel="Show the deck as"
            />
            {view.view !== "text" && (
                <div className="order-2 flex flex-wrap items-center gap-x-5 gap-y-2">
                    <ZoneGroupingSelect
                        value={view.grouping}
                        onChange={view.setGrouping}
                        zoneLabel="Maindeck"
                    />
                    <ZoneSplitCreaturesToggle
                        on={view.split}
                        onChange={view.setSplit}
                        zoneLabel="Maindeck"
                    />
                    {view.view === "piles" && editor.columns && (
                        <ZoneAddColumnControl
                            onAdd={editor.columns.add}
                            zoneLabel="Maindeck"
                        />
                    )}
                </div>
            )}
            <span className="order-1 md:order-3">
                <BasicsButton editor={editor} />
            </span>
        </div>
    );
}
