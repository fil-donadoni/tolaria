// PROTOTYPE (throwaway, issue #15005) — B, side by side: a verdict sentence,
// then ONE table. A row is a move, the Playbook's opinion and the search's are
// two columns, so a disagreement is a row that wins on one side only.
import { BookOpen, Star } from "lucide-react";
import type { AiTraceRecord } from "~/lib/ai/trace-store";
import { ratingOf, searchShareOf } from "~/lib/ai/decision-figures";
import {
    MECHANISM_SENTENCES,
    comparePositions,
} from "~/lib/ai/decision-phrases";
import { playbookReading } from "~/lib/ai/playbook-phrases";
import AiDecisionActions from "../ai-decision-actions";
import AiDecisionNumbers from "../ai-decision-numbers";
import AiPlaybookSupport from "../ai-playbook-support";

export default function VariantB({ record }: { record: AiTraceRecord }) {
    const { trace } = record;
    const reading = trace.playbook ? playbookReading(trace.playbook) : null;
    const suggestion = reading?.kind === "suggestion" ? reading : null;
    const margins = new Map<string, string>();
    if (suggestion) {
        margins.set(suggestion.move, "Best");
        for (const r of suggestion.runnersUp) margins.set(r.label, r.margin);
    }
    const labels = [
        ...new Set([
            ...margins.keys(),
            trace.chosen,
            ...trace.candidates.slice(0, 4).map((c) => c.label),
        ]),
    ];
    const played = trace.candidates.find((c) => c.label === trace.chosen);
    const agree = suggestion?.followed;

    return (
        <article className="type-secondary flex min-w-0 flex-col gap-2 rounded-control border border-border-subtle p-2">
            <p className="type-body text-text">
                {suggestion === null ? (
                    <>
                        Played <b className="text-parchment">{trace.chosen}</b>.
                    </>
                ) : agree ? (
                    <>
                        Played <b className="text-parchment">{trace.chosen}</b>,{" "}
                        <span className="text-signal-self">
                            as the Playbook suggests
                        </span>
                        .
                    </>
                ) : (
                    <>
                        <span className="text-signal-pending">
                            Playbook wanted
                        </span>{" "}
                        <b className="text-parchment">{suggestion.move}</b>. The
                        search played{" "}
                        <b className="text-parchment">{trace.chosen}</b>.
                    </>
                )}
            </p>
            <table className="w-full table-fixed border-collapse">
                <thead>
                    <tr className="type-label text-text-disabled">
                        <th className="pb-1 text-left font-normal">Move</th>
                        <th className="w-20 pb-1 text-right font-normal">
                            Playbook
                        </th>
                        <th className="w-24 pb-1 text-right font-normal">
                            Search
                        </th>
                    </tr>
                </thead>
                <tbody>
                    {labels.map((label) => {
                        const cand = trace.candidates.find(
                            (c) => c.label === label
                        );
                        const isPlayed = label === trace.chosen;
                        const isBest = label === suggestion?.move;
                        return (
                            <tr
                                key={label}
                                className={`border-t border-border-subtle align-top ${isPlayed ? "bg-signal-self/10" : ""}`}
                            >
                                <td className="py-1.5 pr-2 pl-1 break-words">
                                    <span
                                        className={`text-text ${isPlayed || isBest ? "font-semibold" : ""}`}
                                    >
                                        {isPlayed && (
                                            <Star className="mr-1 inline size-3 fill-current text-signal-self" />
                                        )}
                                        {label}
                                    </span>
                                    {!isPlayed &&
                                        cand &&
                                        played &&
                                        !cand.unavailable && (
                                            <span className="block text-text-disabled">
                                                {comparePositions(
                                                    played.eval,
                                                    cand.eval
                                                ).join(", ")}
                                            </span>
                                        )}
                                </td>
                                <td
                                    className={`py-1.5 text-right tabular-nums ${isBest ? "font-semibold text-parchment" : "text-text"}`}
                                >
                                    {isBest && (
                                        <BookOpen className="mr-1 inline size-3 text-signal-pending" />
                                    )}
                                    {margins.get(label) ?? (
                                        <span className="text-text-disabled">
                                            –
                                        </span>
                                    )}
                                </td>
                                <td className="py-1.5 pr-1 text-right tabular-nums">
                                    {cand ? (
                                        <>
                                            <span
                                                className={`text-text ${isPlayed ? "font-semibold" : ""}`}
                                            >
                                                {ratingOf(cand.score)}
                                                <span className="text-text-disabled">
                                                    {" "}
                                                    / 100
                                                </span>
                                            </span>
                                            <span className="block text-text-disabled">
                                                {searchShareOf(
                                                    cand,
                                                    trace.candidates
                                                )}
                                                % looked at
                                            </span>
                                        </>
                                    ) : (
                                        <span className="text-text-disabled">
                                            –
                                        </span>
                                    )}
                                </td>
                            </tr>
                        );
                    })}
                </tbody>
            </table>
            <p className="text-text-muted">
                <b className="font-semibold text-text">Search:</b>{" "}
                {MECHANISM_SENTENCES[trace.mechanism]}
                {reading && (
                    <>
                        <br />
                        <b className="font-semibold text-text">
                            Playbook:
                        </b>{" "}
                        {reading.kind === "silent"
                            ? reading.sentence
                            : reading.steering}
                    </>
                )}
            </p>
            {suggestion && trace.playbook && (
                <AiPlaybookSupport
                    playbook={trace.playbook}
                    likeness={suggestion.likeness}
                />
            )}
            <AiDecisionNumbers trace={trace} />
            <AiDecisionActions record={record} />
        </article>
    );
}
