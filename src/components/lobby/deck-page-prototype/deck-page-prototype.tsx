// PROTOTYPE — throwaway. Question: what should /decks/$slug look like?
// Piles | List (?view=) over shared stats. ?variant=1a|1b|1c is the mana curve,
// ?variant=0 is today's page.
// VERDICT (owner, 2026-12-29): 1b Ivory, both views, and the multicolour gold.
// Earlier rounds: A, B, C in e8109b9049; curves 1, 2, 3 in 95c9a0d274.
import { useCallback, type ComponentProps } from "react";
import { useNavigate, useParams, useSearch } from "@tanstack/react-router";
import DeckDetail from "~/components/lobby/deck-detail";
import { Button } from "~/components/ui/button";
import DeckPage, { type DeckView } from "./deck-page";
import ProtoSwitcher from "./proto-switcher";

const ITEMS = [
    { key: "1a", name: "Plate" },
    { key: "1b", name: "Ivory" },
    { key: "1c", name: "Symbols" },
    { key: "0", name: "Today" },
] as const;

export default function DeckPagePrototype(
    props: ComponentProps<typeof DeckDetail>
) {
    const { deck, onBack, onSelect, onEdit, onDelete } = props;
    const { slug } = useParams({ from: "/decks/$slug" });
    const search = useSearch({ strict: false }) as {
        variant?: unknown;
        view?: unknown;
    };
    const view: DeckView = search.view === "list" ? "list" : "piles";
    const asked = String(search.variant ?? "1b");
    const variant = ITEMS.find((i) => i.key === asked)?.key ?? "1b";
    const navigate = useNavigate();
    const go = useCallback(
        (next: { variant?: string; view?: string }) =>
            void navigate({
                to: "/decks/$slug",
                params: { slug },
                search: next as never,
                replace: true,
                resetScroll: false,
            }),
        [navigate, slug]
    );
    const change = useCallback(
        (key: string) => go({ variant: key, view }),
        [go, view]
    );
    const actions = (
        <>
            {onEdit && (
                <Button size="large" variant="secondary" onClick={onEdit}>
                    Edit
                </Button>
            )}
            {/* Stub: the prototype never deletes. */}
            {onDelete && (
                <Button size="large" variant="destructive">
                    Delete
                </Button>
            )}
            <Button size="large" variant="primary" onClick={onSelect}>
                Play
            </Button>
        </>
    );
    return (
        <>
            {variant === "0" ? (
                <DeckDetail {...props} />
            ) : (
                <DeckPage
                    deck={deck}
                    onBack={onBack}
                    actions={actions}
                    view={view}
                    onView={(v) => go({ variant, view: v })}
                    curve={variant}
                />
            )}
            <ProtoSwitcher items={ITEMS} current={variant} onChange={change} />
        </>
    );
}
