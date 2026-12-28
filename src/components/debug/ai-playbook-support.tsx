// What stands behind a Playbook suggestion (issue #15005): the judged
// positions near this one, how near, and what likeness alone would have said.
// Behind a disclosure: it answers "why", never "what".

import type { PlaybookTrace } from "@convex/gre";
import { playbookEntrySource } from "~/lib/ai/playbook-phrases";
import { withSymbols } from "~/lib/oracle-text";

export default function AiPlaybookSupport({
    playbook,
    likeness,
}: {
    playbook: PlaybookTrace;
    likeness?: string;
}) {
    const count = playbook.entries.length;
    return (
        <details className="type-secondary min-w-0 text-text-muted">
            <summary className="cursor-pointer">
                {count === 0
                    ? "No similar judged position played it"
                    : `${count} similar judged ${count === 1 ? "position" : "positions"} played it`}
            </summary>
            <div className="mt-1 flex flex-col gap-1.5">
                {count > 0 && (
                    <table className="w-full table-fixed">
                        <thead>
                            <tr className="text-left align-bottom text-text-disabled">
                                <th className="font-normal">Judged by</th>
                                <th className="w-20 text-right font-normal">
                                    Position distance
                                </th>
                                <th className="w-20 text-right font-normal">
                                    Move distance
                                </th>
                            </tr>
                        </thead>
                        <tbody>
                            {playbook.entries.map((entry) => (
                                <tr key={entry.entryId} className="align-top">
                                    <td className="break-words">
                                        {playbookEntrySource(entry)}
                                    </td>
                                    <td className="text-right tabular-nums">
                                        {entry.distance}
                                    </td>
                                    <td className="text-right tabular-nums">
                                        {Number(entry.moveDistance.toFixed(2))}
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                )}
                <span className="break-words">
                    Distance 0 is the same position, or the same move.
                </span>
                {likeness && (
                    <span className="break-words">{withSymbols(likeness)}</span>
                )}
                {playbook.ms !== undefined && (
                    <span>Answered in {Math.round(playbook.ms)} ms.</span>
                )}
            </div>
        </details>
    );
}
