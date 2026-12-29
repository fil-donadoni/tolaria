// surface-form: dialog
import { FORMAT_RULES } from "@convex/formats";
import { Button } from "~/components/ui/button";
import GameDialog from "~/components/ui/game-dialog";
import type { DeckEditor } from "./useDeckEditor";

/** Back on New Deck with an unsaved one: go on with it, or start over (issue
 *  #15196). */
export default function ResumeDraftDialog({ editor }: { editor: DeckEditor }) {
    const { deck } = editor;
    const n = deck.cards.length + deck.sideboard.length;
    return (
        <GameDialog
            open={editor.resuming}
            // Closing it any other way keeps the deck: only the button drops it.
            onOpenChange={(open) => !open && editor.resume()}
            title="Continue your unsaved deck?"
            subtitle={`${deck.name} · ${FORMAT_RULES[deck.format].label} · ${n} ${n === 1 ? "card" : "cards"}`}
        >
            <div className="mt-4 flex justify-end gap-2">
                <Button
                    size="large"
                    variant="secondary"
                    onClick={editor.startOver}
                >
                    Start over
                </Button>
                <Button size="large" onClick={editor.resume}>
                    Continue
                </Button>
            </div>
        </GameDialog>
    );
}
