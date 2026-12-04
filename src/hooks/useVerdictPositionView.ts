import { useQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import type { VerdictJudgement } from "@convex/gre/ai/verdicts/identity";
import type { VerdictPositionView } from "@convex/verdictPositionView";

/** A Verdict's position rebuilt on the server (issue #11452), with the cards
 *  each candidate picks named in it. One argument shape for every caller, so
 *  the board and the labels beside it share one subscription. `undefined`
 *  while loading. */
export function useVerdictPositionView(
    judgement: Pick<VerdictJudgement, "spec" | "setup" | "seat" | "candidates">
): VerdictPositionView | undefined {
    return useQuery(api.verdictPositionView.positionView, {
        spec: judgement.spec,
        ...(judgement.setup ? { setup: judgement.setup } : {}),
        seat: judgement.seat,
        candidateKeys: judgement.candidates.map((c) => c.key),
    });
}
