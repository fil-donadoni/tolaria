// PROTOTYPE — the deck page's body as an editor: same curve, Piles, List,
// Group and Split, plus Text and the basic lands.
import { AlignLeft, LayoutGrid, List, Search, X } from "lucide-react";
import type { ReactNode } from "react";
import DeckCurvePanel from "~/components/lobby/deck-page/deck-curve-panel";
import DeckListView from "~/components/lobby/deck-page/deck-list-view";
import DeckPilesView from "~/components/lobby/deck-page/deck-piles-view";
import ZoneGroupingSelect from "~/components/deckbuilder/zone-grouping-select";
import ZoneSplitCreaturesToggle from "~/components/deckbuilder/zone-split-creatures-toggle";
import { Button } from "~/components/ui/button";
import SegmentedControl from "~/components/ui/segmented-control";
import { toggleBucketFocus } from "~/lib/deck-page/deckFocus";
import BasicsButton from "./basics-button";
import StartPanel from "./start-panel";
import TextView from "./text-view";
import type { AreaView, DeckAreaState } from "./use-deck-area";
import type { ProtoEditor } from "./use-proto-editor";

const seg = (Icon: typeof List, text: string) => (
    <span className="flex items-center gap-1.5">
        <Icon className="size-3.5" aria-hidden />
        {text}
    </span>
);
const VIEWS: readonly { value: AreaView; label: ReactNode }[] = [
    { value: "piles", label: seg(LayoutGrid, "Piles") },
    { value: "list", label: seg(List, "List") },
    { value: "text", label: seg(AlignLeft, "Text") },
];

export default function DeckArea({
    editor,
    area,
    curve,
    onFind,
    lead,
}: {
    editor: ProtoEditor;
    area: DeckAreaState;
    curve: boolean;
    /** Show the search, already narrowed to this mana value. */
    onFind: () => void;
    lead?: ReactNode;
}) {
    const { model } = editor;
    const { view, focus, setFocus, bands, reader } = area;
    const View = view === "list" ? DeckListView : DeckPilesView;
    const bucket = focus?.bucket;
    const empty = model.main.length + model.side.length === 0;
    if (empty && view !== "text")
        return (
            <StartPanel
                editor={editor}
                onSearch={onFind}
                onPaste={() => area.setView("text")}
            />
        );
    return (
        <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 max-md:gap-x-3">
                {lead}
                <SegmentedControl
                    options={VIEWS}
                    value={view}
                    onChange={area.setView}
                    ariaLabel="Show the deck as"
                />
                {view !== "text" && (
                    <div className="order-2 flex flex-wrap items-center gap-x-5 gap-y-2">
                        <ZoneGroupingSelect
                            value={area.grouping}
                            onChange={area.setGrouping}
                            zoneLabel="Maindeck"
                        />
                        <ZoneSplitCreaturesToggle
                            on={area.split}
                            onChange={area.setSplit}
                            zoneLabel="Maindeck"
                        />
                    </div>
                )}
                <span className="order-1 md:order-3">
                    <BasicsButton editor={editor} />
                </span>
            </div>
            {curve && view !== "text" && model.size > 0 && (
                <DeckCurvePanel
                    model={model}
                    lit={bucket ?? null}
                    phone={area.phone}
                    onPick={(b) =>
                        setFocus(toggleBucketFocus(focus, model.buckets[b]))
                    }
                />
            )}
            {focus && bucket !== undefined && (
                <div className="flex items-center gap-2">
                    <Button variant="secondary" onClick={() => setFocus(null)}>
                        {focus.title}
                        <X aria-hidden />
                    </Button>
                    <Button
                        variant="ghost"
                        onClick={() => {
                            editor.setFilters({
                                ...editor.filters,
                                ...(editor.colors.length > 0 &&
                                    editor.inColors),
                                manaValues: [bucket],
                            });
                            onFind();
                        }}
                    >
                        <Search aria-hidden />
                        Find more at {focus.title}
                    </Button>
                </div>
            )}
            {view === "text" ? (
                <TextView
                    editor={editor}
                    onDone={() => area.setView("piles")}
                />
            ) : (
                <View bands={bands} focus={focus} reader={reader} />
            )}
        </div>
    );
}
