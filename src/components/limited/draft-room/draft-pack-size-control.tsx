import SegmentedControl from "~/components/ui/segmented-control";
import {
    DRAFT_PACK_SIZE_MODES,
    type DraftPackSizeMode,
} from "./draftPackSizing";
import SegmentedControl from "~/components/ui/segmented-control";

/**
 * The desktop Booster's size control (issue #9166): three named intents —
 * Fit all / Large / Read — replacing the unlabelled zoom slider new players
 * never noticed.
 */
export default function DraftPackSizeControl({
    mode,
    onChange,
}: {
    mode: DraftPackSizeMode;
    onChange: (mode: DraftPackSizeMode) => void;
}) {
    return (
        <SegmentedControl
            data-slot="draft-pack-size-control"
            ariaLabel="Booster card size"
            value={mode}
            onChange={onChange}
            className="shrink-0"
            itemClassName="min-h-[var(--control-h)] px-3 text-sm font-semibold"
            options={DRAFT_PACK_SIZE_MODES.map((m) => ({
                value: m.mode,
                label: m.label,
                hint: m.hint,
            }))}
        />
    );
}
