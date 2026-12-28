import { Spinner } from "@/components/ui/spinner";
import VerdictBoardFrame from "./verdict-board-frame";

/** A Verdict's board on its way: the spinner in the centre of the board's
 *  own box (issue #15020). */
export default function VerdictBoardLoading({
    label,
    fill = false,
}: {
    /** What is awaited, for a screen reader. */
    label: string;
    fill?: boolean;
}) {
    return (
        <VerdictBoardFrame
            fill={fill}
            data-testid="verdict-board-loading"
            className="flex items-center justify-center"
        >
            <Spinner size="large" label={label} />
        </VerdictBoardFrame>
    );
}
