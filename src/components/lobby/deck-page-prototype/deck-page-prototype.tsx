// PROTOTYPE — throwaway. Question: what should /decks/$slug look like?
// Three variants plus today's page, on the existing route, via ?variant=.
import { useCallback, type ComponentProps } from "react";
import { useNavigate, useParams, useSearch } from "@tanstack/react-router";
import DeckDetail from "~/components/lobby/deck-detail";
import { Button } from "~/components/ui/button";
import { useDeckModel } from "./deck-model";
import ProtoSwitcher from "./proto-switcher";
import VariantA from "./variant-a";
import VariantB from "./variant-b";
import VariantC from "./variant-c";

const ITEMS = [
    { key: "A", name: "Curve on the piles" },
    { key: "B", name: "Decklist + reader" },
    { key: "C", name: "Showcase" },
    { key: "0", name: "Today" },
] as const;

export default function DeckPagePrototype(
    props: ComponentProps<typeof DeckDetail>
) {
    const { deck, onBack, onSelect, onEdit, onDelete } = props;
    const { slug } = useParams({ from: "/decks/$slug" });
    const search = useSearch({ strict: false }) as { variant?: unknown };
    const variant = String(search.variant ?? "A");
    const navigate = useNavigate();
    const model = useDeckModel(deck);
    const change = useCallback(
        (key: string) =>
            void navigate({
                to: "/decks/$slug",
                params: { slug },
                search: { variant: key } as never,
                replace: true,
            }),
        [navigate, slug]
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
    const shared = { deck, model, onBack, actions };
    return (
        <>
            {variant === "A" && <VariantA {...shared} />}
            {variant === "B" && <VariantB {...shared} />}
            {variant === "C" && <VariantC {...shared} />}
            {variant === "0" && <DeckDetail {...props} />}
            <ProtoSwitcher items={ITEMS} current={variant} onChange={change} />
        </>
    );
}
