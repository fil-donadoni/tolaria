import type { CardPrinting } from "@convex/cards/catalogue";
import { useMemo } from "react";
import { LAND_SUBTYPE_MANA } from "@convex/gre/constants";
import CardImage from "~/components/cards/card-image";
import ManaSymbol from "~/components/cards/mana-symbol";
import { Button } from "~/components/ui/button";
import PrintingPicker from "~/components/lobby/deck-builder/printing-picker";
import {
    basicLandDefinitionId,
    legalBasicLandPrintings,
    type BasicLandSubtype,
} from "./basicLands";
import { TILE_RESPONSE } from "~/lib/surface-response";
import { ControlTooltip } from "~/components/ui/control-tooltip";

interface BasicLandTileProps {
    subtype: BasicLandSubtype;
    /** The printing in effect for this subtype (stored preference, else Pool
     *  printing, else catalogue default); `null` only when the catalogue has
     *  no definition for the subtype — the tile renders disabled. */
    cardId: string | null;
    /** Current Maindeck copy count of the subtype. */
    count: number;
    /** The deck Format's allowed Sets, `null` offers every printing. */
    allowedSets: string[] | null;
    onAdd: (cardId: string, cardName: string, count: number) => void;
    onRemove: (subtype: BasicLandSubtype) => void;
    onPickArt: (subtype: BasicLandSubtype, printing: CardPrinting) => void;
    disabled: boolean;
}

/** One basic land of the Add Basic bar (issue #5398): its art — tapping it
 *  opens the issue #4122 printing picker, Format-filtered — its mana symbol,
 *  the Maindeck count, `−` and `+`. */
export default function BasicLandTile({
    subtype,
    cardId,
    count,
    allowedSets,
    onAdd,
    onRemove,
    onPickArt,
    disabled,
}: BasicLandTileProps) {
    const basePrintings = useMemo(
        () => legalBasicLandPrintings(subtype, [], allowedSets),
        [subtype, allowedSets]
    );
    const addDisabled = disabled || cardId === null;
    // Removing needs no resolved cardId: the copies are in the Maindeck and
    // are identified by subtype (PR #2320 review B1); the count is the floor.
    const removeDisabled = disabled || count === 0;
    // `setCode` is known only for the definition's own printing; the picker's
    // custom trigger renders none, and the selection ring keys on `printId`.
    const selected = {
        printId: cardId ?? "",
        setCode: basePrintings.find((p) => p.printId === cardId)?.setCode ?? "",
    };

    return (
        // The art carries the width, not the tile (issue #7148): the `−` / `+`
        // pair is two `icon-xs` plates, floored to `--touch-min` (44px) on a
        // coarse pointer (issue #2792) — 92px that a fixed 56px tile spilled
        // into its neighbour, burying `+` under the next tile's `−`. The tile
        // is as wide as the wider of art and stepper.
        <div className="flex w-fit flex-col items-center gap-1">
            <PrintingPicker
                cardName={subtype}
                cardId={basicLandDefinitionId(subtype)}
                basePrintings={basePrintings}
                allowedSets={allowedSets}
                selected={selected}
                onSelect={(p) => onPickArt(subtype, p)}
                renderTrigger={(open) => (
                    <ControlTooltip
                        label={`Choose ${subtype} art`}
                        trigger={
                            <button
                                type="button"
                                onClick={open}
                                disabled={disabled || cardId === null}
                                aria-label={`Choose ${subtype} art`}
                                aria-haspopup="dialog"
                                className={`aspect-5/7 w-14 overflow-hidden md:w-20 short-viewport:w-14 rounded-sm border border-border-subtle/40 bg-surface-elevated/40 hover:border-accent/60 disabled:opacity-40 ${TILE_RESPONSE}`}
                            >
                                {cardId !== null && (
                                    <CardImage card={{ id: cardId }} />
                                )}
                            </button>
                        }
                    />
                )}
            />
            <div className="flex items-center gap-1">
                <ManaSymbol
                    symbol={LAND_SUBTYPE_MANA[subtype]}
                    className="size-4"
                />
                <span
                    className="min-w-[1.5ch] text-center text-sm tabular-nums text-parchment"
                    data-testid={`basic-count-${subtype}`}
                >
                    {count}
                </span>
            </div>
            <div className="flex items-center gap-1">
                <ControlTooltip
                    label={`Remove one ${subtype}`}
                    trigger={
                        <Button
                            type="button"
                            variant="ghost"
                            size="icon-small"
                            aria-label={`Remove one ${subtype}`}
                            disabled={removeDisabled}
                            onClick={() => {
                                if (count > 0) onRemove(subtype);
                            }}
                        >
                            −
                        </Button>
                    }
                />
                <ControlTooltip
                    label={`Add one ${subtype}`}
                    trigger={
                        <Button
                            type="button"
                            variant="ghost"
                            size="icon-small"
                            aria-label={`Add one ${subtype}`}
                            disabled={addDisabled}
                            onClick={() => {
                                if (cardId !== null) onAdd(cardId, subtype, 1);
                            }}
                        >
                            +
                        </Button>
                    }
                />
            </div>
        </div>
    );
}
