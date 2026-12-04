// `/admin/verdicts` layout: the disagreement review's loaded judge file is
// held here, above the page and each `$verdictId` it opens (PRD issue
// #11330), so opening and leaving a disagreement keeps it.
import { Outlet } from "@tanstack/react-router";
import DisagreementReviewProvider from "@/components/admin/disagreement-review-provider";

export default function AdminVerdictsLayoutRoute() {
    return (
        <DisagreementReviewProvider>
            <Outlet />
        </DisagreementReviewProvider>
    );
}
