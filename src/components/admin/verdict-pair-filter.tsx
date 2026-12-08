import SegmentedControl from "@/components/ui/segmented-control";
import { PAIR_FILTERS, type PairFilter } from "./verdict-review-model";

/** The admin's pair filter (issue #4801, user story 35): complete pairs,
 *  incomplete Conditional Verdicts, Absolute Verdicts — each with its count. */
export default function VerdictPairFilter({
    value,
    counts,
    onChange,
}: {
    value: PairFilter;
    counts: Record<PairFilter, number>;
    onChange: (next: PairFilter) => void;
}) {
    return (
        <SegmentedControl
            ariaLabel="Filter verdicts by pair"
            value={value}
            onChange={onChange}
            className="flex flex-wrap self-start"
            options={PAIR_FILTERS.map((filter) => ({
                value: filter.id,
                label: `${filter.label} (${counts[filter.id]})`,
            }))}
        />
    );
}
