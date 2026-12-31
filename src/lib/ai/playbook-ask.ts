// The page's half of the Playbook question (ADR 0187 Decision 3, issue
// #11341): between the Brain Worker, which computes the question, and the
// server, which asks the service — under ONE deadline, and paid for out of
// the search's own budget.
//
// THE DEADLINE. From the moment the consult starts, the question has
// `PLAYBOOK_ASK_TIMEOUT_MS` to come back answered: the Worker computing it,
// the round trip to the server, the server's own bounded wait for the service
// (`PLAYBOOK_SERVICE_TIMEOUT_MS`, `convex/playbookService.ts`). Past it the
// Playbook is "absent" (`timeout`) and a late answer is dropped.
//
// THE BUDGET. The time the question took — answered or not — comes out of the
// search's wall-clock cap (`budgetAfterPlaybook`), and the consult's own
// timeout runs from the consult's start, not from the search's: a consult
// that asks never ends later than one that does not (PRD issue #10017
// measured the cap binding in the field).
//
// NEVER THROWS, NEVER WAITS PAST THE DEADLINE: every failure is a reply that
// says why, and the Bot plays as today.

import { reportHandledError } from "~/lib/diagnostics/handled-errors";
import type { SearchBudget } from "@convex/gre";
import type { PlaybookRequest } from "@convex/gre/ai/playbook/contract";
import type { PlaybookQuestionAsked } from "@convex/gre/ai/playbook/question";
import type { PlaybookReply } from "@convex/gre/ai/playbook/remote";
import type { PlaybookAskResult } from "@convex/playbookService";

/** How long a Bot decision may wait for the Playbook, from the consult's
 *  start: the Worker's question, the browser → server → service round trip
 *  and back. Stated in the PR of issue #11341 with the measured cost. */
export const PLAYBOOK_ASK_TIMEOUT_MS = 800;

/** After a deployment answers `unconfigured`, how long the page stops asking:
 *  a deployment with no service costs no round trip per decision. */
export const PLAYBOOK_UNCONFIGURED_BACKOFF_MS = 10 * 60_000;

/** The server's answer to one question (`api.playbook.propose`). */
export type PlaybookAsker = (
    request: PlaybookRequest
) => Promise<PlaybookAskResult>;

/** The search budget left once the question took `ms`: the wall-clock cap
 *  shrinks by it, never below 1 ms; a budget with no cap is unchanged. */
export function budgetAfterPlaybook(
    budget: SearchBudget,
    ms: number
): SearchBudget {
    if (budget.timeMs === undefined || ms <= 0) return budget;
    return { ...budget, timeMs: Math.max(1, budget.timeMs - Math.ceil(ms)) };
}

/** Ask the Playbook for one consult: `question` is the Worker's answer to
 *  the question message, `asker` the server. Resolves within `timeoutMs` of
 *  the call with the reply the consult carries, or `null` when there was no
 *  question to ask (a forced move, a controlled seat). */
export async function askPlaybook(
    question: () => Promise<PlaybookQuestionAsked | null>,
    asker: PlaybookAsker,
    now: () => number,
    timeoutMs: number = PLAYBOOK_ASK_TIMEOUT_MS
): Promise<PlaybookReply | null> {
    const startedAt = now();
    const elapsed = () => Math.max(0, now() - startedAt);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<PlaybookReply>((resolve) => {
        timer = setTimeout(
            () =>
                resolve({
                    answered: false,
                    absence: "timeout",
                    ms: elapsed(),
                }),
            timeoutMs
        );
    });
    const asked = (async (): Promise<PlaybookReply | null> => {
        let asking: PlaybookQuestionAsked | null;
        try {
            asking = await question();
        } catch (cause: unknown) {
            reportHandledError(cause, "playbook-question");
            return null;
        }
        if (!asking) return null;
        let result: PlaybookAskResult;
        try {
            result = await asker(asking.request);
        } catch {
            return { answered: false, absence: "failed", ms: elapsed() };
        }
        return result.answered
            ? {
                  answered: true,
                  keys: asking.keys,
                  answer: result.answer,
                  ms: elapsed(),
              }
            : { answered: false, absence: result.absence, ms: elapsed() };
    })();
    try {
        return await Promise.race([asked, late]);
    } finally {
        clearTimeout(timer);
    }
}
