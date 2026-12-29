// PROTOTYPE — the whole list as text, checked while you type.
import { useMemo, useState } from "react";
import { Button } from "~/components/ui/button";
import { Panel } from "~/components/ui/panel";
import { Textarea } from "~/components/ui/textarea";
import { deckToText, parseDecklist } from "~/lib/deckImport";
import { useSearchIndex } from "~/lib/searchIndex";
import type { DeckCard } from "~/types/game";
import type { ProtoEditor } from "./use-proto-editor";

function distance(a: string, b: string): number {
    let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
        const cur = [i];
        for (let j = 1; j <= b.length; j++)
            cur[j] = Math.min(
                prev[j] + 1,
                cur[j - 1] + 1,
                prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
            );
        prev = cur;
    }
    return prev[b.length];
}

export default function TextView({
    editor,
    onDone,
}: {
    editor: ProtoEditor;
    onDone: () => void;
}) {
    const isEmpty = editor.deck.main.length + editor.deck.side.length === 0;
    const written = deckToText({
        cards: editor.deck.main,
        sideboard: editor.deck.side,
    });
    const current = isEmpty ? "" : written;
    const [text, setText] = useState(current);
    const { rows } = useSearchIndex();
    const parsed = useMemo(
        () => parseDecklist(text, editor.format),
        [text, editor.format]
    );
    const doubts = useMemo(
        () =>
            parsed.unresolved.map((line) => {
                const [, n = "", typed = line] =
                    /^(\d+)x?\s+(.*)$/i.exec(line) ?? [];
                const want = typed.toLowerCase();
                const near = (rows ?? [])
                    .filter((r) => Math.abs(r.name.length - want.length) <= 4)
                    .map((r) => ({
                        name: r.name,
                        d: distance(want, r.nameLower),
                    }))
                    .filter((r) => r.d <= Math.max(2, want.length / 3))
                    .sort((a, b) => a.d - b.d)
                    .slice(0, 3);
                return { line, n, near };
            }),
        [parsed.unresolved, rows]
    );
    return (
        <div className="grid gap-4 md:grid-cols-2">
            <Textarea
                aria-label="Decklist"
                placeholder={
                    "Deck\n4 Lightning Bolt\n20 Mountain\n\nSideboard\n2 Pyroblast"
                }
                value={text}
                onChange={(e) => setText(e.target.value)}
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
                {doubts.map(({ line, n, near }) => (
                    <div
                        key={line}
                        className="flex flex-wrap items-center gap-2"
                    >
                        <span className="type-body text-danger-strong">
                            {line}
                        </span>
                        {near.length === 0 && (
                            <span className="type-secondary text-text-muted">
                                No card is close to this name.
                            </span>
                        )}
                        {near.map((c) => (
                            <Button
                                key={c.name}
                                variant="secondary"
                                onClick={() =>
                                    setText(
                                        text.replace(
                                            line,
                                            `${n || 1} ${c.name}`
                                        )
                                    )
                                }
                            >
                                {c.name}
                            </Button>
                        ))}
                    </div>
                ))}
                <Button
                    className="self-start"
                    disabled={text === current}
                    onClick={() => {
                        // The text has names only: a card the deck already has
                        // keeps its printing, a new one takes the preferred.
                        const print = (c: DeckCard): DeckCard => {
                            const had = [
                                ...editor.deck.main,
                                ...editor.deck.side,
                            ].find((x) => x.cardName === c.cardName);
                            const id = editor.chosen(c.cardName ?? "")?.printId;
                            return had ?? (id ? { ...c, cardId: id } : c);
                        };
                        editor.change(() => ({
                            main: parsed.cards.map(print),
                            side: parsed.sideboard.map(print),
                        }));
                        onDone();
                    }}
                >
                    {doubts.length > 0
                        ? `${isEmpty ? "Add these cards" : "Replace the deck"}, skip ${doubts.length} ${doubts.length === 1 ? "line" : "lines"}`
                        : isEmpty
                          ? "Add these cards"
                          : "Replace the deck"}
                </Button>
            </Panel>
        </div>
    );
}
