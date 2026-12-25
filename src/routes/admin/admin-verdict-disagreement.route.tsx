// `/admin/verdicts/$verdictId` — one owner–model disagreement opened (PRD
// issue #11330, ADR 0187): its own address, so it can be reloaded, linked and
// left with the browser's back button. The loaded judge file is held above
// it, in `DisagreementReviewProvider`.
import { Link, useNavigate, useParams } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import AdminPageFrame from "@/components/admin/admin-page-frame";
import VerdictDisagreementDetail from "@/components/admin/verdict-disagreement-detail";
import {
    RULING_RECORDED_TEXT,
    standingRulings,
} from "@/components/admin/verdict-review-model";
import { Panel, PanelBody } from "@/components/ui/panel";
import { useDisagreementReview } from "~/hooks/useDisagreementReview";

export default function AdminVerdictDisagreementRoute() {
    const { verdictId } = useParams({ from: "/admin/verdicts/$verdictId" });
    const navigate = useNavigate();
    const { loaded, verdicts, loading, setNotice } = useDisagreementReview();
    const rulings = useQuery(api.verdictResolutions.judgeRulings, {});
    const disagreement =
        loaded?.disagreements.find((d) => d.verdictId === verdictId) ?? null;
    const backToList = () =>
        void navigate({
            to: "/admin/verdicts",
            search: { tab: "disagreements" },
        });

    return (
        <AdminPageFrame title="Disagreement with the model">
            <Panel>
                <PanelBody className="flex flex-col gap-3">
                    {loaded === null || disagreement === null ? (
                        <p className="text-sm text-text-muted">
                            {loaded === null
                                ? "No judge result file is loaded in this tab"
                                : "The loaded judge result file does not disagree on this Verdict"}{" "}
                            ({verdictId}).{" "}
                            <Link
                                to="/admin/verdicts"
                                search={{ tab: "disagreements" }}
                                className="text-text underline underline-offset-4"
                            >
                                Back to the Verdict Review
                            </Link>
                        </p>
                    ) : (
                        <VerdictDisagreementDetail
                            key={verdictId}
                            disagreement={disagreement}
                            verdict={verdicts.get(verdictId)}
                            verdictLoading={loading}
                            ruling={standingRulings(rulings ?? []).get(
                                verdictId
                            )}
                            model={loaded.model}
                            promptVersion={loaded.promptVersion}
                            onBack={backToList}
                            onRuled={(ruling) => {
                                setNotice(RULING_RECORDED_TEXT[ruling]);
                                backToList();
                            }}
                        />
                    )}
                </PanelBody>
            </Panel>
        </AdminPageFrame>
    );
}
