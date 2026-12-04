// `/admin/verdicts` — where a contested position is rebuilt and the
// contradiction resolved, and where any verdict is judged cold (issue #3582,
// PRD #3574, ADR 0128 §6), and where each exam Verdict a language model answered
// differently is ruled (PRD issue #11330, ADR 0187), and where a Playbook
// owner sample is read on the board and ruled (issue #11779).
import AdminPageFrame from "@/components/admin/admin-page-frame";
import PlaybookReviewPanel from "@/components/admin/playbook-review-panel";
import VerdictColdOpenPanel from "@/components/admin/verdict-cold-open-panel";
import VerdictDisagreementPanel from "@/components/admin/verdict-disagreement-panel";
import VerdictPairList from "@/components/admin/verdict-pair-list";
import VerdictReviewPanel from "@/components/admin/verdict-review-panel";

export default function AdminVerdictsRoute() {
    return (
        <AdminPageFrame
            title="Verdict Review"
            description="Two testers who judged one position differently keep both judgements out of the Verdict Lock until someone looks at the board and decides. Resolving records which answer is right and why each other one is not; nothing is deleted."
        >
            <VerdictReviewPanel />
            <VerdictDisagreementPanel />
            <PlaybookReviewPanel />
            <VerdictPairList />
            <VerdictColdOpenPanel />
        </AdminPageFrame>
    );
}
