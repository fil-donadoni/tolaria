import CardTile from "~/components/cards/card-tile";
import { printingKind, type PickerPrinting } from "~/lib/printingPicker";

interface PrintingTileProps {
    printing: PickerPrinting;
    /** Set code, `#n`-disambiguated among same-Set variants (`editionOptions`). */
    label: string;
    setName: string;
    selected: boolean;
    onSelect: (printing: PickerPrinting) => void;
}

/** One printing in the picker grid (issue #4122), the printing picker's
 *  caller of the one `CardTile` (issue #11638): its image (lazy — a basic
 *  land's grid runs to hundreds), its Set code under it, a Promo / Digital
 *  tag, the full Set name on hover. The `preview` context keeps the ADR 0009
 *  long press — the zoom a phone needs to compare two printings' art. The
 *  chosen one is `selected`, every other one a persistent `candidate`. */
export default function PrintingTile({
    printing,
    label,
    setName,
    selected,
    onSelect,
}: PrintingTileProps) {
    const kind = printingKind(printing);
    return (
        <CardTile
            cardId={printing.printId}
            size="small"
            context="preview"
            fill
            label={label.toUpperCase()}
            selected={selected}
            candidate={!selected}
            tag={kind === "paper" ? undefined : { label: kind, tone: "muted" }}
            onClick={() => onSelect(printing)}
            ariaPressed={selected}
            ariaLabel={
                kind === "paper"
                    ? `${setName} (${label})`
                    : `${setName} (${label}), ${kind}`
            }
            title={setName}
            attrs={{ "data-print-id": printing.printId }}
        />
    );
}
