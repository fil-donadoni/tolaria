// PROTOTYPE — throwaway. Question: what should /decks/$slug look like?
// Piles | List (?view=) over shared stats. ?variant=1|2|3 is the mana curve,
// ?variant=0 is today's page.
// The first round (A, B, C) is commit e8109b9049.
import { useCallback, type ComponentProps } from "react";
import { useNavigate, useParams, useSearch } from "@tanstack/react-router";
import DeckDetail from "~/components/lobby/deck-detail";
import { Button } from "~/components/ui/button";
import DeckPage, { type DeckView } from "./deck-page";
import ProtoSwitcher from "./proto-switcher";

const ITEMS = [
    { key: "1", name: "Slim columns" },
    { key: "2", name: "One block per card" },
    { key: "3", name: "One row per colour" },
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
    const asked = String(search.variant ?? "1");
    const variant = ITEMS.find((i) => i.key === asked)?.key ?? "1";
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
