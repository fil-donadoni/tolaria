// PROTOTYPE — throwaway. Question: what should the deck editor with card search
// look like, now that /decks/$slug has its new design? Reference: Archidekt.
// ?variant=A Workbench, B Quick add, C Gallery, 0 today's editor.
// Nothing reaches the server. A new deck is kept in localStorage, before Save
// and after; edits to an existing deck live until the page reloads.
// VERDICT (owner, 2026-12-29): B Quick add. The card preview answers to a click
// only, here, on the deck page and in Sideboarding. A and C are rejected.
import { useCallback, useState, type ComponentProps } from "react";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { storeShelfFormat } from "~/lib/session";
import DeckBuilder from "../deck-builder";
import { DeckEditContext } from "./deck-edit-context";
import DropTargets from "./drop-targets";
import { clearDraft } from "./new-deck-draft";
import ProtoSwitcher from "./proto-switcher";
import ResumeDraftDialog from "./resume-draft-dialog";
import SavedDeckPage from "./saved-deck-page";
import { isSavedDeck, saveDeck } from "./saved-decks";
import { useProtoEditor } from "./use-proto-editor";
import VariantA from "./variant-a";
import VariantB from "./variant-b";
import VariantC from "./variant-c";

const ITEMS = [
    { key: "A", name: "Workbench" },
    { key: "B", name: "Quick add" },
    { key: "C", name: "Gallery" },
    { key: "0", name: "Today" },
] as const;
const VARIANTS = { A: VariantA, B: VariantB, C: VariantC };

// Today's editor autosaves: here its sinks go nowhere.
const SINK = {
    create: () => Promise.resolve("prototype"),
    update: () => Promise.resolve(),
};
const NO_SAVE = { user: SINK, preset: SINK };

export default function DeckEditorPrototype(
    props: ComponentProps<typeof DeckBuilder>
) {
    const { variant } = useSearch({ strict: false }) as { variant?: unknown };
    // Held here too: today's editor rewrites the query string and drops it.
    const [picked, setPicked] = useState(variant);
    const asked = String(picked ?? "B").toUpperCase();
    const key = ITEMS.find((i) => i.key === asked)?.key ?? "B";
    const navigate = useNavigate();
    const change = useCallback(
        (next: string) => {
            setPicked(next);
            void navigate({
                to: ".",
                search: { variant: next } as never,
                replace: true,
            });
        },
        [navigate]
    );
    const editor = useProtoEditor(props);
    const [done, setDone] = useState(false);
    const lobby = () => void navigate({ to: "/" });
    if (done)
        return (
            <SavedDeckPage
                editor={editor}
                onBack={lobby}
                onEdit={() => setDone(false)}
            />
        );
    const Variant = key === "0" ? null : VARIANTS[key];
    return (
        <DeckEditContext.Provider value={Variant ? editor : null}>
            {Variant ? (
                <Variant
                    key={key}
                    editor={editor}
                    onClose={() => {
                        const { name, format, art, deck } = editor;
                        const own = props.initialDeck?.presetId;
                        const cards = deck.main.length + deck.side.length;
                        if (!editor.isNew && !isSavedDeck(own))
                            return setDone(true);
                        // Save never asks: legal or not, complete or not: the draft
                        // has served its purpose.
                        clearDraft();
                        if (editor.isNew && cards === 0) return lobby();
                        const slug = saveDeck(
                            { name, format, art, ...deck },
                            own
                        );
                        // The lobby lists one format at a time: this deck's.
                        storeShelfFormat(format);
                        void navigate({ to: "/decks/$slug", params: { slug } });
                    }}
                />
            ) : (
                <DeckBuilder {...props} sinks={NO_SAVE} onDelete={undefined} />
            )}
            <DropTargets editor={editor} />
            <ResumeDraftDialog editor={editor} />
            <ProtoSwitcher items={ITEMS} current={key} onChange={change} />
        </DeckEditContext.Provider>
    );
}
