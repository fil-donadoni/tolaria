import { Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import SegmentedControl from "~/components/ui/segmented-control";
import { FORMAT_RULES } from "@convex/formats";
import { SHELF_FORMATS, type ShelfFormat } from "~/lib/deckShelfFormats";
import type { LobbyDeck } from "~/lib/deckTypes";
import { limitedDeckCount, shelfFormatCount } from "~/lib/deckShelfFormats";
import { cn } from "~/lib/utils";

interface DeckFormatRailProps {
    decks: readonly LobbyDeck[];
    value: ShelfFormat;
    onChange: (format: ShelfFormat) => void;
}

const ENTRY =
    "flex min-h-11 shrink-0 items-center justify-between gap-3 rounded-md border px-3 py-2 text-sm";

/**
 * The deck shelf's Format rail (issue #11692): one entry per shelf Format in
 * the fixed order, each counting "mine + presets", then a link to the Limited
 * archive. A left column from `md` up; on a phone a horizontal strip, so the
 * deck tiles keep the page's width. There is no "all" entry.
 */
export default function DeckFormatRail({
    decks,
    value,
    onChange,
}: DeckFormatRailProps) {
    return (
        <div className="flex gap-1.5 overflow-x-auto pb-1 md:w-48 md:shrink-0 md:flex-col md:overflow-visible md:pb-0">
            <SegmentedControl
                ariaLabel="Format"
                value={value}
                onChange={onChange}
                className="flex shrink-0 gap-1.5 border-0 bg-transparent p-0 md:flex-col md:items-stretch"
                itemClassName="min-h-11 shrink-0 justify-between gap-3 px-3 text-sm"
                options={SHELF_FORMATS.map((format) => {
                    const { mine, presets } = shelfFormatCount(decks, format);
                    return {
                        value: format,
                        ariaLabel: `${FORMAT_RULES[format].label}, ${mine} of yours plus ${presets} presets`,
                        label: (
                            <>
                                {FORMAT_RULES[format].label}
                                <span className="text-xs font-medium tabular-nums opacity-70">
                                    {mine} + {presets}
                                </span>
                            </>
                        ),
                    };
                })}
            />
            <Link
                to="/limited/decks"
                className={cn(
                    ENTRY,
                    "border-dashed border-[var(--hairline-strong)] text-text-muted hover:text-parchment md:mt-2"
                )}
            >
                <span className="inline-flex items-center gap-1.5">
                    Limited decks
                    <ArrowRight aria-hidden className="size-3.5" />
                </span>
                <span className="text-xs tabular-nums">
                    {limitedDeckCount(decks)}
                </span>
            </Link>
        </div>
    );
}
