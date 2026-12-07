import { useNavigate } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import { Panel, PanelBody, PanelHeader } from "@/components/ui/panel";
import { useDisagreementReview } from "~/hooks/useDisagreementReview";
import VerdictDisagreementGroup from "./verdict-disagreement-group";
import VerdictDisagreementRow from "./verdict-disagreement-row";
import VerdictGuidelineMaterial from "./verdict-guideline-material";
import { guidelineMaterial, standingRulings } from "./verdict-review-model";
import { Input } from "~/components/ui/input";

/**
 * The owner–model disagreement review (PRD issue #11330, ADR 0187): load a
 * `verdicts:judge` result file, and the exam Verdicts the model answered
 * differently are listed — the ones still to rule first, the ruled ones
 * folded away — each opening at `/admin/verdicts/$verdictId` with the rebuilt
 * board, the player's answer, the model's move and its reasoning, to be ruled
 * "I was right", "the model was right" or "both stand".
 *
 * The loaded file lives in `DisagreementReviewProvider`, above both routes.
 * Rulings are a reactive query, so a ruling shows at once.
 */
export default function VerdictDisagreementPanel() {
    const { loaded, verdicts, loading, error, notice, setNotice, load } =
        useDisagreementReview();
    const navigate = useNavigate();
    const rulings = useQuery(api.verdictResolutions.judgeRulings, {});
    const standing = standingRulings(rulings ?? []);

    const disagreements = loaded?.disagreements ?? [];
    const toRule = disagreements.filter((d) => !standing.has(d.verdictId));
    const ruled = disagreements.filter((d) => standing.has(d.verdictId));

    function openOne(verdictId: string) {
        setNotice(null);
        void navigate({
            to: "/admin/verdicts/$verdictId",
            params: { verdictId },
        });
    }

    const rows = (list: typeof disagreements) =>
        list.map((d) => (
            <VerdictDisagreementRow
                key={d.verdictId}
                disagreement={d}
                verdict={verdicts.get(d.verdictId)}
                ruling={standing.get(d.verdictId)}
                onOpen={() => openOne(d.verdictId)}
            />
        ));

    return (
        <Panel>
            <PanelHeader
                title="Disagreements with the model"
                subtitle={
                    loaded === null
                        ? "Load a verdicts:judge result file"
                        : `${disagreements.length} disagreements · ${ruled.length} ruled · ${loaded.model}, ${loaded.promptVersion}`
                }
            />
            <PanelBody className="flex flex-col gap-3">
                <label className="flex flex-col gap-1 text-sm text-text">
                    Judge result file (the --out of verdicts:judge)
                    <Input
                        type="file"
                        accept="application/json,.json"
                        disabled={loading}
                        onChange={(event) => {
                            const file = event.target.files?.[0];
                            if (file) void load(file);
                        }}
                    />
                </label>
                {error && (
                    <p className="break-words text-sm text-danger-strong">
                        {error}
                    </p>
                )}
                {loading && (
                    <p className="text-xs text-text-muted">
                        Opening the Verdicts…
                    </p>
                )}
                {notice !== null && (
                    <p role="status" className="text-sm text-signal-self">
                        {notice}
                    </p>
                )}
                {loaded !== null &&
                    (disagreements.length === 0 ? (
                        <span className="text-sm text-text-disabled">
                            The model agrees with every answer in this file.
                        </span>
                    ) : (
                        <>
                            <VerdictDisagreementGroup
                                title="To rule"
                                count={toRule.length}
                                tone="open"
                                defaultOpen
                            >
                                {rows(toRule)}
                            </VerdictDisagreementGroup>
                            <VerdictDisagreementGroup
                                title="Ruled"
                                count={ruled.length}
                                tone="ruled"
                                defaultOpen={false}
                            >
                                {rows(ruled)}
                            </VerdictDisagreementGroup>
                        </>
                    ))}
                <VerdictGuidelineMaterial
                    material={guidelineMaterial(rulings ?? [])}
                />
            </PanelBody>
        </Panel>
    );
}
