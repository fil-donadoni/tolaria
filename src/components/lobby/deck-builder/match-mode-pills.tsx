import SegmentedControl from "~/components/ui/segmented-control";
import type { MatchMode } from "./useCardSearch";

interface MatchModePillsProps {
    mode: MatchMode;
    onChange: (mode: MatchMode) => void;
}

const OPTIONS: readonly { value: MatchMode; label: string }[] = [
    { value: "all", label: "All of these" },
    { value: "any", label: "At least one" },
];

/** Two-segment choice of whether multiple selected values combine with AND
 *  (`all`) or OR (`any`). Rendered by the type/set filters only when 2+ values
 *  are selected — a single value makes the choice meaningless. */
export default function MatchModePills({
    mode,
    onChange,
}: MatchModePillsProps) {
    return (
        <SegmentedControl
            options={OPTIONS}
            value={mode}
            onChange={onChange}
            ariaLabel="Match mode"
            className="type-secondary"
        />
    );
}
