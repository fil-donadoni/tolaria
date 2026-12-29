import { Button } from "~/components/ui/button";
import { DEFAULT_FILTERS, type CardSearchFilters } from "../useCardSearch";
import type { EditorSearch } from "./useEditorSearch";

const STARTS: readonly {
    label: string;
    filters: Partial<CardSearchFilters>;
}[] = [
    { label: "One-drops", filters: { manaValues: [1] } },
    { label: "Creatures", filters: { types: ["Creature"] } },
    { label: "Instants", filters: { types: ["Instant"] } },
    { label: "Lands", filters: { types: ["Land"] } },
];

/** What the card search offers before anything is asked: a kind of card, in
 *  the deck's own colours once it has some. */
export default function ResultsStart({ search }: { search: EditorSearch }) {
    const { inColors, setFilters } = search;
    const colored = (inColors.colors ?? []).length > 0;
    const start = (patch: Partial<CardSearchFilters>) =>
        setFilters((f) => ({
            ...DEFAULT_FILTERS,
            sort: f.sort,
            sortDirection: f.sortDirection,
            ...(colored && inColors),
            ...patch,
        }));
    return (
        <div className="flex flex-col items-center gap-3 px-4 py-10 text-center">
            <p className="type-body text-text">
                {colored
                    ? "Start from what this deck can cast"
                    : "Start from a kind of card"}
            </p>
            <div className="flex flex-wrap justify-center gap-2">
                {STARTS.map((s) => (
                    <Button
                        key={s.label}
                        variant="secondary"
                        onClick={() => start(s.filters)}
                    >
                        {s.label}
                    </Button>
                ))}
                {colored && (
                    <Button variant="secondary" onClick={() => start({})}>
                        Everything
                    </Button>
                )}
            </div>
            <p className="type-secondary text-text-muted">
                Or type: <code>goblin</code>, <code>t:instant</code>,{" "}
                <code>c:rg</code>, <code>mv&lt;=2</code>
            </p>
        </div>
    );
}
