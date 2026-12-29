import DeckColumnActions from "~/components/deckbuilder/deck-column-actions";
import DeckListView from "~/components/lobby/deck-page/deck-list-view";
import DeckPilesView from "~/components/lobby/deck-page/deck-piles-view";
import type {
    DeckCardExtrasFor,
    DeckGroup,
    DeckGroupExtras,
} from "~/lib/deck-page/deckPageTypes";
import RowStepper from "./row-stepper";
import type { DeckEditor } from "./useDeckEditor";
import type { EditorView } from "./useEditorView";

/** The deck page's own Piles or List, with ⇄ − n + on every card and the
 *  player's Columns to drop cards on. */
export default function DeckCards({
    editor,
    view,
}: {
    editor: DeckEditor;
    view: EditorView;
}) {
    const { bands, focus, reader, drag } = view;
    const { columns } = editor;
    const extras: DeckCardExtrasFor = (row, zone, shape) => ({
        illegal: editor.illegal(row.name),
        drag: drag.source(row, zone),
        controls: (
            <RowStepper
                name={row.name}
                count={row.count}
                zone={zone}
                shape={shape}
                onAdd={() => editor.add(row, zone)}
                onRemove={() => editor.remove(row.cardId, zone)}
                onMove={() => editor.move(row.cardId, zone)}
            />
        ),
    });
    const groupExtras = (group: DeckGroup): DeckGroupExtras => ({
        ...drag.groupDrop(group),
        ...(group.manual &&
            columns && {
                actions: (
                    <DeckColumnActions
                        columnId={group.key}
                        label={group.title}
                        onRename={columns.rename}
                        onDelete={columns.remove}
                        deletable={group.rows.length === 0}
                    />
                ),
            }),
    });
    const shared = { bands, focus, reader, extras };
    return view.view === "list" ? (
        <DeckListView {...shared} />
    ) : (
        <DeckPilesView {...shared} groupExtras={groupExtras} />
    );
}
