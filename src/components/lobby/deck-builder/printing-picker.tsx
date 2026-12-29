// surface-form: dialog
import { useMemo, useState, type ReactNode } from "react";
import { ImagesIcon, SearchIcon } from "lucide-react";
import type { CardPrinting } from "@convex/cards/catalogue";
import GameDialog from "~/components/ui/game-dialog";
import { Input } from "~/components/ui/input";
import { useDebouncedValue } from "~/hooks/useDebouncedValue";
import { editionOptions } from "~/lib/editions";
import {
    countByKind,
    filterByKind,
    inSets,
    matchSetCodes,
    mergePrintings,
    restrictSets,
    type PickerPrinting,
    type PrintingKindFilter,
} from "~/lib/printingPicker";
import { useCardPrintings } from "~/lib/useCardPrintings";
import { useScryfallSetNames } from "~/lib/useScryfallSetNames";
import PrintingKindChips from "./printing-kind-chips";
import PrintingTile from "./printing-tile";
import { Button } from "~/components/ui/button";
import { Checkbox } from "~/components/ui/checkbox";
import { ControlTooltip } from "~/components/ui/control-tooltip";

const SET_QUERY_DEBOUNCE_MS = 250;

interface PrintingPickerProps {
    cardName: string;
    /** Card Definition id the `cardPrints` table is keyed by; `null` for a
     *  Full Catalogue entry, whose printings come from Scryfall instead
     *  (`basePrintings`, fed by `onOpen`). */
    cardId: string | null;
    /** Printings known without the table: the hand-written catalogue's (the
     *  Definition's own printing among them, which the table never holds) or
     *  Scryfall's editions for a Full Catalogue entry. */
    basePrintings: readonly CardPrinting[];
    /** The deck's Format allowed Sets (Old School / Alpha 40), `null`
     *  otherwise — no printing outside them is ever offered (ADR 0140). */
    allowedSets: string[] | null;
    selected: CardPrinting;
    onSelect: (printing: PickerPrinting, everywhere?: boolean) => void;
    /** Offers to keep the pick as the user's printing of this card in the whole
     *  game; `true` when the selected one already is. Absent, nothing is offered. */
    everywhere?: boolean;
    /** Fired when the picker opens — the Full Catalogue path's Scryfall
     *  editions load. */
    onOpen?: () => void;
    /** Replaces the footer button with the caller's own trigger (issue
     *  #5398: a basic land's art tile). `open` opens the dialog; the caller
     *  owns the trigger's accessible name. */
    renderTrigger?: (open: () => void) => ReactNode;
}

/**
 * The deck builder's visual printing picker (issue #4122, owner-chosen
 * layout: a dialog grid with kind chips and a Set text filter). The footer
 * button names the chosen printing's Set; it opens a grid of every printing's
 * image, read from `cardPrints` only then, a page at a time. The text filter
 * resolves a Set name or code ("odyssey", "ody") to Set codes and restricts
 * the QUERY to them, so a basic land's four Odyssey printings are found
 * without paging through its other thousand. One click picks and closes.
 */
export default function PrintingPicker({
    cardName,
    cardId,
    basePrintings,
    allowedSets,
    selected,
    onSelect,
    everywhere,
    onOpen,
    renderTrigger,
}: PrintingPickerProps) {
    const [open, setOpen] = useState(false);
    const [setQuery, setSetQuery] = useState("");
    const [keep, setKeep] = useState(false);
    const [kind, setKind] = useState<PrintingKindFilter>("all");
    const debouncedQuery = useDebouncedValue(setQuery, SET_QUERY_DEBOUNCE_MS);
    const setNames = useScryfallSetNames(open);

    const sets = useMemo(
        () =>
            restrictSets(
                allowedSets,
                matchSetCodes(
                    debouncedQuery,
                    setNames,
                    basePrintings.map((p) => p.setCode)
                )
            ),
        [allowedSets, debouncedQuery, setNames, basePrintings]
    );
    const table = useCardPrintings(cardId, sets, open);

    const printings = useMemo(
        () =>
            mergePrintings(
                basePrintings.filter((p) => inSets(p, sets)),
                table.printings
            ),
        [basePrintings, sets, table.printings]
    );
    const counts = useMemo(() => countByKind(printings), [printings]);
    const visible = useMemo(
        () => filterByKind(printings, kind),
        [printings, kind]
    );
    const labels = useMemo(
        () => new Map(editionOptions(visible).map((o) => [o.printId, o.label])),
        [visible]
    );

    const handleOpenChange = (next: boolean) => {
        setOpen(next);
        if (next) {
            setKeep(everywhere ?? false);
            onOpen?.();
        }
    };
    const pick = (p: PickerPrinting) => {
        if (everywhere === undefined) onSelect(p);
        else onSelect(p, keep);
        setOpen(false);
    };
    const nameOf = (code: string) =>
        setNames.get(code.toLowerCase()) ?? code.toUpperCase();

    return (
        <>
            {renderTrigger ? (
                renderTrigger(() => handleOpenChange(true))
            ) : (
                <ControlTooltip
                    label={`Printing: ${nameOf(selected.setCode)}`}
                    trigger={
                        <Button
                            variant="secondary"
                            size="small"
                            type="button"
                            onClick={(e) => {
                                // The cell's own click adds the card; this one must not.
                                e.stopPropagation();
                                handleOpenChange(true);
                            }}
                            aria-label={`Choose printing of ${cardName}`}
                            aria-haspopup="dialog"
                            className="w-full gap-1"
                        >
                            <span className="truncate">{selected.setCode}</span>
                            <ImagesIcon className="size-3 shrink-0 opacity-60" />
                        </Button>
                    }
                />
            )}
            <GameDialog
                open={open}
                onOpenChange={handleOpenChange}
                title={cardName}
                size="wide"
                showCloseButton
                stats={
                    <>
                        <label className="relative min-w-40 flex-1">
                            <span className="sr-only">Filter by set</span>
                            <SearchIcon className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-text-disabled" />
                            <Input
                                type="search"
                                value={setQuery}
                                onChange={(e) => setSetQuery(e.target.value)}
                                placeholder="Set name or code…"
                                className="pl-7"
                            />
                        </label>
                        <PrintingKindChips
                            counts={counts}
                            value={kind}
                            onChange={setKind}
                            partial={table.canLoadMore}
                        />
                    </>
                }
            >
                {everywhere !== undefined && (
                    <label className="mb-3 flex w-fit cursor-pointer items-center gap-2 type-body text-text select-none">
                        <Checkbox checked={keep} onCheckedChange={setKeep} />
                        Set this printing for {cardName} in the whole game?
                    </label>
                )}
                {visible.length === 0 ? (
                    <p className="py-6 text-center text-sm text-text-muted">
                        {table.loading
                            ? "Loading printings…"
                            : table.canLoadMore
                              ? "No match among the printings loaded so far."
                              : "No printing matches."}
                    </p>
                ) : (
                    <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6">
                        {visible.map((p) => (
                            <PrintingTile
                                key={p.printId}
                                printing={p}
                                label={
                                    labels.get(p.printId) ??
                                    p.setCode.toUpperCase()
                                }
                                setName={nameOf(p.setCode)}
                                selected={p.printId === selected.printId}
                                onSelect={pick}
                            />
                        ))}
                    </div>
                )}
                {table.canLoadMore && (
                    <Button
                        variant="ghost"
                        size="small"
                        type="button"
                        onClick={table.loadMore}
                        className="mt-3 w-full"
                    >
                        Load more
                    </Button>
                )}
            </GameDialog>
        </>
    );
}
