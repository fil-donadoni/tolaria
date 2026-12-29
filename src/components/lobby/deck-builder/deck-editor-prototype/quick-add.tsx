// PROTOTYPE — "4 bolt", Enter. Also finds what the deck already plays.
import { Plus, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { FORMAT_RULES } from "@convex/formats";
import { foldCardName } from "@convex/cards/textNormalize";
import FeaturedDeckArt from "~/components/lobby/featured-deck-art";
import { Button } from "~/components/ui/button";
import type { DeckRow } from "~/lib/deck-page/deckPageTypes";
import { formatOracleText } from "~/lib/oracle-text";
import { useSearchIndex } from "~/lib/searchIndex";
import { cn } from "~/lib/utils";
import { nameRank, nearName } from "./fuzzy-name";
import IconInput from "./icon-input";
import type { ProtoEditor, Zone } from "./use-proto-editor";

const SHOWN = 8;

export default function QuickAdd({
    editor,
    onSearch,
    up = false,
}: {
    editor: ProtoEditor;
    /** Carries the typed words over to the full search. */
    onSearch: (text: string) => void;
    /** Opens upwards, above a bar at the bottom of a phone. */
    up?: boolean;
}) {
    const [typed, setTyped] = useState("");
    const [at, setAt] = useState(0);
    const [said, setSaid] = useState("");
    const { rows } = useSearchIndex();
    const [, count, words] = /^(?:(\d+)x?\s+)?(.*)$/i.exec(typed.trimStart())!;
    const n = Math.min(60, Number(count ?? 1)) || 1;
    const want = foldCardName(words.trim());
    const { copies, fits, colors, rowOf } = editor;
    const found = useMemo(() => {
        if (want.length < 2) return [];
        const pool = (rows ?? []).filter(fits);
        let hits = pool.flatMap((r) => {
            const k = nameRank(r.nameFold, want);
            return k === null ? [] : [{ r, k }];
        });
        // Only when nothing answers the words as typed: they may be mistyped.
        if (hits.length === 0)
            hits = pool.flatMap((r) => {
                const near = nearName(r.nameFold, want);
                return near ? [{ r, k: near.edits }] : [];
            });
        const weigh = ({ r, k }: (typeof hits)[number]) => {
            const owned = copies(r.name);
            const castable =
                colors.length === 0 ||
                r.colors.every((c) => colors.includes(c));
            return (
                k + (castable ? 0 : 6) - (owned.main + owned.side > 0 ? 18 : 0)
            );
        };
        return hits
            .map((h) => ({ r: h.r, k: weigh(h) }))
            .sort((a, b) => a.k - b.k || a.r.name.localeCompare(b.r.name))
            .slice(0, SHOWN)
            .map(({ r }) => rowOf(r));
    }, [rows, want, colors, fits, copies, rowOf]);
    const type = (next: string) => {
        setTyped(next);
        setAt(0);
    };
    const add = (row: DeckRow, zone: Zone) => {
        editor.add(row, zone, n);
        setSaid(
            `Added ${n} ${row.name}${zone === "side" ? " to the sideboard" : ""}`
        );
        type("");
    };
    return (
        <div className="relative min-w-0 flex-1">
            <IconInput
                icon={Plus}
                data-proto-search
                role="combobox"
                aria-expanded={found.length > 0}
                aria-controls="quick-add-list"
                aria-label="Quick add"
                placeholder={said || "Quick add: 4 lightning bolt"}
                value={typed}
                onChange={(e) => type(e.target.value)}
                onKeyDown={(e) => {
                    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                        e.preventDefault();
                        const d = e.key === "ArrowDown" ? 1 : -1;
                        if (found.length)
                            setAt((at + d + found.length) % found.length);
                    } else if (e.key === "Enter") {
                        if (e.metaKey || e.ctrlKey) onSearch(words);
                        else if (found[at])
                            add(found[at], e.shiftKey ? "side" : "main");
                    } else if (e.key === "Escape") {
                        type("");
                    }
                }}
            />
            <span role="status" className="sr-only">
                {said}
            </span>
            {want.length >= 2 && (
                <div
                    className={cn(
                        "absolute inset-x-0 z-30 min-w-72 overflow-hidden rounded-panel border border-border-strong bg-popover shadow-floating",
                        up ? "bottom-full mb-2" : "top-full mt-2"
                    )}
                >
                    {found.length === 0 && rows && (
                        <p className="px-3 py-2 type-body text-text-muted">
                            No {FORMAT_RULES[editor.format].label} card has this
                            name.
                        </p>
                    )}
                    <ul
                        id="quick-add-list"
                        role="listbox"
                        aria-label="Matching cards"
                    >
                        {found.map((row, i) => {
                            const { main, side } = copies(row.name);
                            return (
                                <li
                                    key={row.cardId}
                                    role="option"
                                    aria-selected={i === at}
                                >
                                    <Button
                                        variant="ghost"
                                        tabIndex={-1}
                                        onPointerMove={() =>
                                            i !== at && setAt(i)
                                        }
                                        onClick={(e) =>
                                            add(
                                                row,
                                                e.shiftKey ? "side" : "main"
                                            )
                                        }
                                        className={cn(
                                            "relative overflow-hidden w-full justify-start gap-3 rounded-none pointer-coarse:h-11",
                                            i === at &&
                                                "bg-accent-soft text-parchment"
                                        )}
                                    >
                                        <span
                                            aria-hidden
                                            className="absolute inset-y-0 right-0 w-2/5 opacity-35 [mask-image:linear-gradient(to_right,transparent,black)]"
                                        >
                                            <FeaturedDeckArt
                                                featuredCardId={row.cardId}
                                                className="size-full"
                                                objectPosition="object-[50%_30%]"
                                            />
                                        </span>
                                        <span className="relative min-w-0 flex-1 truncate text-left type-body">
                                            {row.name}
                                        </span>
                                        {main + side > 0 && (
                                            <span className="relative type-secondary text-success-strong tabular-nums">
                                                {main > 0 && `${main} in deck`}
                                                {main > 0 && side > 0 && ", "}
                                                {side > 0 && `${side} side`}
                                            </span>
                                        )}
                                        <span className="relative type-body">
                                            {formatOracleText(row.cost)}
                                        </span>
                                    </Button>
                                </li>
                            );
                        })}
                    </ul>
                    <Button
                        variant="ghost"
                        className="w-full justify-start rounded-none border-t border-border-subtle"
                        onClick={() => onSearch(words)}
                    >
                        <Search aria-hidden />
                        Search every card for “{words.trim()}”
                    </Button>
                    <p className="border-t border-border-subtle px-3 py-1.5 type-secondary text-text-muted pointer-coarse:hidden">
                        Enter adds {n} · Shift+Enter to the sideboard · ⌘Enter
                        searches
                    </p>
                </div>
            )}
        </div>
    );
}
