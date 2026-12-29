import { FORMAT_RULES } from "@convex/formats";
import { Badge } from "~/components/ui/badge";
import DeckLegalityChip from "../deck-legality-chip";
import type { DeckEditor } from "./useDeckEditor";

/** "56 to go" while only the size is wrong, "Illegal" with its reasons once
 *  anything else is. */
export default function EditorLegality({ editor }: { editor: DeckEditor }) {
    const { empty, missing, format, legality } = editor;
    if (empty) return null;
    if (missing > 0) return <Badge variant="status">{missing} to go</Badge>;
    return (
        <DeckLegalityChip
            formatLabel={FORMAT_RULES[format].label}
            {...legality}
        />
    );
}
