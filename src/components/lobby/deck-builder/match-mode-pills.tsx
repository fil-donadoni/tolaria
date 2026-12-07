import type { MatchMode } from "./useCardSearch";
import SegmentedControl from "~/components/ui/segmented-control";

interface MatchModePillsProps {
    mode: MatchMode;
    onChange: (mode: MatchMode) => void;
}

const MODE_LABELS: Record<MatchMode, string> = {
    all: "All of these",
    any: "At least one",
};

const ORDER: MatchMode[] = ["all", "any"];

/** Two-pill toggle controlling whether multiple selected values combine with
 *  AND (`all`) or OR (`any`). Rendered by the type/set filters only when 2+
 *  values are selected — a single value makes the choice meaningless. */
export default function MatchModePills({
    mode,
    onChange,
}: MatchModePillsProps) {
    return (
        <SegmentedControl
            ariaLabel="Match mode"
            options={ORDER.map((m) => ({ value: m, label: MODE_LABELS[m] }))}
            value={mode}
            onChange={onChange}
        />
    );
}
