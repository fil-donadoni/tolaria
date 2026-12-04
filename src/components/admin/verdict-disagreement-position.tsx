import type { ReviewVerdict } from "@convex/verdictReview";
import { useVerdictPositionView } from "~/hooks/useVerdictPositionView";
import VerdictAnswerCard from "./verdict-answer-card";
import VerdictPositionBoard from "./verdict-position-board";
import { withCandidateCards } from "./verdict-review-model";

/** An opened disagreement's position: the rebuilt board, the candidates and
 *  the player's answer — each candidate naming the cards it picks in that
 *  board, the stored descriptions only counting them. */
export default function VerdictDisagreementPosition({
    verdict,
}: {
    verdict: ReviewVerdict;
}) {
    const view = useVerdictPositionView(verdict.judgement);
    const named = withCandidateCards(
        verdict,
        view?.ok ? view.candidateCards : undefined
    );
    return (
        <>
            <VerdictPositionBoard verdicts={[named]} real />
            <VerdictAnswerCard verdict={named} index={0} />
        </>
    );
}
