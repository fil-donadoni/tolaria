import { useState } from "react";
import { useAction, useQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import type { ReviewVerdict } from "@convex/verdictReview";
import { Panel, PanelBody, PanelHeader } from "@/components/ui/panel";
import VerdictDisagreementDetail from "./verdict-disagreement-detail";
import VerdictDisagreementRow from "./verdict-disagreement-row";
import VerdictGuidelineMaterial from "./verdict-guideline-material";
import {
    guidelineMaterial,
    loadJudgeResult,
    standingRulings,
    type JudgeResultLoad,
} from "./verdict-review-model";

type Loaded = Extract<JudgeResultLoad, { ok: true }>;

/**
 * The owner–model disagreement review (PRD issue #11330, ADR 0187): load a
 * `verdicts:judge` result file, and the exam Verdicts the model answered
 * differently are listed — each with the rebuilt board, the player's answer,
 * the model's move and its reasoning — to be ruled "I was right" or "the
 * model was right".
 *
 * The file is read in the browser and never uploaded: only the Verdict ids
 * it names go to the server, which opens them from the Verdict Store in one
 * action. Rulings are a reactive query, so a ruling shows at once.
 */
export default function VerdictDisagreementPanel() {
    const openVerdicts = useAction(
        api.verdictReviewActions.disagreementVerdicts
    );
    const rulings = useQuery(api.verdictResolutions.judgeRulings, {});
    const [loaded, setLoaded] = useState<Loaded | null>(null);
    const [verdicts, setVerdicts] = useState<Map<string, ReviewVerdict>>(
        new Map()
    );
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [openId, setOpenId] = useState<string | null>(null);
    const standing = standingRulings(rulings ?? []);

    async function load(file: File) {
        setError(null);
        setOpenId(null);
        const result = loadJudgeResult(await file.text());
        if (!result.ok) {
            setLoaded(null);
            setError(result.error);
            return;
        }
        setLoaded(result);
        setLoading(true);
        try {
            const out = (await openVerdicts({
                verdictIds: result.disagreements.map((d) => d.verdictId),
            })) as { verdicts: ReviewVerdict[] };
            setVerdicts(new Map(out.verdicts.map((v) => [v.verdictId, v])));
        } catch (cause) {
            setError(
                cause instanceof Error
                    ? cause.message
                    : "Could not open the Verdicts"
            );
        } finally {
            setLoading(false);
        }
    }

    const disagreements = loaded?.disagreements ?? [];
    const open = disagreements.find((d) => d.verdictId === openId) ?? null;
    const ruled = disagreements.filter((d) => standing.has(d.verdictId)).length;

    return (
        <Panel>
            <PanelHeader
                title="Disagreements with the model"
                subtitle={
                    loaded === null
                        ? "Load a verdicts:judge result file"
                        : `${disagreements.length} disagreements · ${ruled} ruled · ${loaded.result.model}, ${loaded.result.promptVersion}`
                }
            />
            <PanelBody className="flex flex-col gap-3">
                <label className="flex flex-col gap-1 text-sm text-text">
                    Judge result file (the --out of verdicts:judge)
                    <input
                        type="file"
                        accept="application/json,.json"
                        disabled={loading}
                        onChange={(event) => {
                            const file = event.target.files?.[0];
                            if (file) void load(file);
                        }}
                        className="text-sm"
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
                {loaded !== null && open !== null ? (
                    <VerdictDisagreementDetail
                        key={open.verdictId}
                        disagreement={open}
                        verdict={verdicts.get(open.verdictId)}
                        ruling={standing.get(open.verdictId)}
                        model={loaded.result.model}
                        promptVersion={loaded.result.promptVersion}
                        onBack={() => setOpenId(null)}
                        onRuled={() => undefined}
                    />
                ) : (
                    loaded !== null &&
                    (disagreements.length === 0 ? (
                        <span className="text-sm text-text-disabled">
                            The model agrees with every answer in this file.
                        </span>
                    ) : (
                        <ul className="flex flex-col gap-2">
                            {disagreements.map((d) => (
                                <VerdictDisagreementRow
                                    key={d.verdictId}
                                    disagreement={d}
                                    ruling={standing.get(d.verdictId)}
                                    onOpen={() => setOpenId(d.verdictId)}
                                />
                            ))}
                        </ul>
                    ))
                )}
                <VerdictGuidelineMaterial
                    material={guidelineMaterial(rulings ?? [])}
                />
            </PanelBody>
        </Panel>
    );
}
