import FormatSelect from "../format-select";
import type { DeckEditor } from "./useDeckEditor";

/** A new deck's Format, editable until Save. A cube holds it on Freeform: the
 *  two are different pools of cards. */
export default function EditorFormat({ editor }: { editor: DeckEditor }) {
    const { setFormat, format, search } = editor;
    if (!setFormat) return null;
    return (
        <FormatSelect
            value={format}
            readOnly={search.filters.cube !== ""}
            lockedReason="Format is forced to Freeform while a cube is selected"
            onChange={setFormat}
        />
    );
}
