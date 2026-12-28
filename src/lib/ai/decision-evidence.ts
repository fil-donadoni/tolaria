// A reported Bot decision, whole (issue #15034): the log "Copy decision" gives
// and the position the search was handed. Built once, at the press, so the
// dialog previews what the report sends even after the ring has moved on.

import {
    boundedBotDecision,
    type ReportedBotDecision,
} from "@convex/bugReportConsent";
import { decisionDebugText } from "./decision-copy";
import { getAiTraceSource, type AiTraceRecord } from "./trace-store";

export function decisionEvidence(record: AiTraceRecord): ReportedBotDecision {
    const source = getAiTraceSource(record.id);
    return boundedBotDecision({
        log: decisionDebugText(record),
        ...(record.seq === undefined ? {} : { seq: record.seq }),
        ...(source ? { position: JSON.stringify(source) } : {}),
    });
}
