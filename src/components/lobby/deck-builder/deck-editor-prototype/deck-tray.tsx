// PROTOTYPE — the deck as a tray: curve on top, then the list by type.
import { X } from "lucide-react";
import { useMemo } from "react";
import DeckGroupHeader from "~/components/lobby/deck-page/deck-group-header";
import DeckListRow from "~/components/lobby/deck-page/deck-list-row";
import DeckStatsCurveChart from "~/components/deckbuilder/deck-stats-curve-chart";
import { Button } from "~/components/ui/button";
import EmptyState from "~/components/ui/empty-state";
import ColorMark from "~/components/cards/color-mark";
import { toggleBucketFocus } from "~/lib/deck-page/deckFocus";
import type { DeckColorKey } from "~/lib/deck-page/deckPageTypes";
import { deckBands } from "~/lib/deck-page/deckPageGroups";
import BasicsButton from "./basics-button";
import { DeckZoneContext } from "./deck-edit-context";
import type { DeckAreaState } from "./use-deck-area";
import type { ProtoEditor } from "./use-proto-editor";

export default function DeckTray({
    editor,
    area,
}: {
    editor: ProtoEditor;
    area: DeckAreaState;
}) {
    const { model } = editor;
    const { focus, setFocus } = area;
    const groups = useMemo(
        () => deckBands(model, "type", false)[0].groups,
        [model]
    );
    return (
        <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-3 type-secondary text-parchment tabular-nums">
                    {model.mana.map((m) => (
                        <span key={m.color} className="flex items-center gap-1">
                            <ColorMark color={m.color as DeckColorKey} />
                            {m.pips}
                        </span>
                    ))}
                </div>
                <BasicsButton editor={editor} />
            </div>
            <DeckStatsCurveChart
                curve={model.buckets.map((b) => b.count)}
                lit={focus?.bucket ?? null}
                onPick={(b) => {
                    const next = toggleBucketFocus(focus, model.buckets[b]);
                    setFocus(next);
                    // The gallery follows the curve: a thin column asks for cards.
                    editor.setFilters({
                        ...editor.filters,
                        manaValues: next ? [b] : [],
                    });
                }}
                className="[--curve-h:72px]"
            />
            {focus && (
                <Button
                    variant="secondary"
                    className="self-start"
                    onClick={() => {
                        setFocus(null);
                        editor.setFilters({
                            ...editor.filters,
                            manaValues: [],
                        });
                    }}
                >
                    {focus.title}
                    <X aria-hidden />
                </Button>
            )}
            {groups.length === 0 && (
                <EmptyState
                    message="No cards yet."
                    className="py-8 text-center"
                />
            )}
            {groups.map((group) => (
                <section key={group.key} aria-label={group.title}>
                    <div className="border-b border-border-subtle">
                        <DeckGroupHeader group={group} />
                    </div>
                    <DeckZoneContext.Provider
                        value={group.key === "side" ? "side" : "main"}
                    >
                        <ul>
                            {group.rows.map((row) => (
                                <DeckListRow
                                    key={row.cardId}
                                    row={row}
                                    reader={area.reader}
                                    dimmed={
                                        !!focus && !focus.ids.has(row.cardId)
                                    }
                                />
                            ))}
                        </ul>
                    </DeckZoneContext.Provider>
                </section>
            ))}
        </div>
    );
}
