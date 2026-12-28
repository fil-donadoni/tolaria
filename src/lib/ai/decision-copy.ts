// One bot decision as text, to paste into a debugging session (issue #15005):
// a few lines a human can check, then everything the trace holds — each root
// move with its rating, its parts, its evaluation terms, and the Playbook's
// whole reading — as JSON.
//
// The search keeps no moves below the root in its trace, so neither does this.

import type { AiTraceRecord } from "./trace-store";
import { PLAYBOOK_TRIAL } from "./playbook-trial";
import { formatPolicyMargin } from "./playbook-phrases";
import { ratingOf, searchShareOf } from "./decision-figures";

export function decisionDebugText(record: AiTraceRecord): string {
    const { trace } = record;
    const pb = trace.playbook;
    const moves = trace.candidates.map((c) => {
        const parts = c.scoreParts
            ? ` (next turn ${ratingOf(c.scoreParts.playouts)}, right away ${ratingOf(c.scoreParts.position)}, playbook ${ratingOf(c.scoreParts.playbook)})`
            : "";
        const mark = c.label === trace.chosen ? " [played]" : "";
        return `- ${c.label}${mark}: rating ${ratingOf(c.score)}${parts}, ${c.visits} visits (${searchShareOf(c, trace.candidates)}%)`;
    });
    const playbook = !pb
        ? ["Playbook: not asked"]
        : [
              `Playbook: ${pb.proposal ?? "no suggestion"}${pb.absence ? ` (${pb.absence})` : ""}${pb.proposal ? (pb.followed ? " [played]" : " [not played]") : ""}, pull ${pb.pull ?? "none"}, weight ${pb.weight}`,
              ...(pb.policy?.runnersUp ?? []).map(
                  (r) => `- ${r.label}: ${formatPolicyMargin(r.margin)}`
              ),
          ];
    return [
        `Bot decision: ${trace.chosen}`,
        `Decided by: ${trace.mechanism}; via ${record.via}; state seq ${record.seq ?? "unknown"}; Playbook arm: ${PLAYBOOK_TRIAL?.name ?? "none"}`,
        "",
        ...playbook,
        "",
        `Search: ${trace.iterationsCompleted}/${trace.iterationsRequested} iterations, ${trace.iterationsKept ?? 0} kept, stopped by ${trace.stoppedBy}`,
        ...moves,
        "",
        "```json",
        JSON.stringify(record, null, 1),
        "```",
    ].join("\n");
}
