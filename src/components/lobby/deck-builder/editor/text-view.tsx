import { Banner } from "~/components/ui/banner";
import { Button } from "~/components/ui/button";
import { Panel } from "~/components/ui/panel";
import { Textarea } from "~/components/ui/textarea";
import UnknownLine from "./unknown-line";
import type { DeckEditor } from "./useDeckEditor";
import { useDecklistText } from "./useDecklistText";

const PLACEHOLDER =
    "Deck\n4 Lightning Bolt\n20 Mountain\n\nSideboard\n2 Pyroblast";

/** The whole list as text, checked while you type. */
export default function TextView({
    editor,
    onDone,
}: {
    editor: DeckEditor;
    onDone: () => void;
}) {
    const list = useDecklistText(editor);
    const { parsed, unknown } = list;
    const skipped = parsed.unresolved.length;
    const action = editor.empty ? "Add these cards" : "Replace the deck";
    return (
        <div className="grid gap-4 md:grid-cols-2">
            <Textarea
                aria-label="Decklist"
                placeholder={PLACEHOLDER}
                value={list.text}
                onChange={(e) => list.setText(e.target.value)}
                spellCheck={false}
                rows={24}
                className="resize-y font-mono"
            />
            <Panel
                density="comfortable"
                className="flex flex-col gap-3 self-start"
            >
                <p className="type-body text-text" aria-live="polite">
                    {parsed.cards.length} maindeck · {parsed.sideboard.length}{" "}
                    sideboard
                </p>
                {unknown.map(({ line, near }) => (
                    <UnknownLine
                        key={line}
                        line={line}
                        near={near}
                        onPick={(name) => list.correct(line, name)}
                    />
                ))}
                {list.printingsFailed && (
                    <Banner tone="danger" role="alert">
                        Printings could not be loaded. Press again to use the
                        original printings, which this format may not allow.
                    </Banner>
                )}
                <Button
                    className="self-start"
                    disabled={!list.changed || list.applying}
                    onClick={() =>
                        void list.apply().then((done) => done && onDone())
                    }
                >
                    {skipped > 0
                        ? `${action}, skip ${skipped} ${skipped === 1 ? "line" : "lines"}`
                        : action}
                </Button>
            </Panel>
        </div>
    );
}
