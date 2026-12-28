// What the evaluation counts in the position a move leads to: one row per
// term, both players, and the difference from the move that was played.

import type { CandidateTrace } from "@convex/gre";
import { formatDelta, termFigures } from "~/lib/ai/decision-figures";
import { ControlTooltip } from "~/components/ui/control-tooltip";

export default function AiTermTable({
    cand,
    played,
}: {
    cand: CandidateTrace;
    played?: CandidateTrace;
}) {
    const rows = termFigures(cand, played?.unavailable ? undefined : played);
    if (rows.length === 0) return null;
    return (
        <table className="mt-1 w-full table-fixed">
            <thead>
                <tr className="text-right text-text-disabled">
                    <th className="text-left font-normal">
                        {cand === played ? "Counts" : "Counts, and vs played"}
                    </th>
                    <th className="w-28 font-normal">Bot</th>
                    <th className="w-28 font-normal">Opponent</th>
                </tr>
            </thead>
            <tbody>
                {rows.map((row) => (
                    <tr
                        key={row.key}
                        className="text-right align-top tabular-nums"
                    >
                        <th
                            scope="row"
                            className="text-left font-normal break-words"
                        >
                            <ControlTooltip
                                label={row.hint}
                                trigger={<span>{row.name}</span>}
                            />
                        </th>
                        <td className="text-text">
                            {row.self}{" "}
                            <span className="text-text-disabled">
                                {formatDelta(row.selfDelta)}
                            </span>
                        </td>
                        <td className="text-text">
                            {row.opp}{" "}
                            <span className="text-text-disabled">
                                {formatDelta(row.oppDelta)}
                            </span>
                        </td>
                    </tr>
                ))}
            </tbody>
        </table>
    );
}
