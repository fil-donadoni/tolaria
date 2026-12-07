import {
    DRAFT_PACK_SIZE_MODES,
    type DraftPackSizeMode,
} from "./draftPackSizing";
import SegmentedControl from "~/components/ui/segmented-control";

/**
 * The desktop Booster's size control (issue #9166): three named intents —
 * Fit all / Large / Read — replacing the unlabelled zoom slider new players
 * never noticed. A radiogroup, so the choice is announced as one.
 */
export default function DraftPackSizeControl({
    mode,
    onChange,
}: {
    mode: DraftPackSizeMode;
    onChange: (mode: DraftPackSizeMode) => void;
}) {
    return (
        <div data-slot="draft-pack-size-control" className="flex shrink-0">
            <SegmentedControl
                ariaLabel="Booster card size"
                options={DRAFT_PACK_SIZE_MODES.map((m) => ({
                    value: m.mode,
                    label: m.label,
                    hint: m.hint,
                }))}
                value={mode}
                onChange={onChange}
            />
        </div>
    );
}
