// One root candidate, in the search's own numbers (the `details` disclosure of
// an `AiDecisionSummary`).
//
// This is the ORIGINAL trace line, unchanged in content and moved out of
// `ai-decision-trace.tsx` when issue #3404 put a plain-language reading in
// front of it. It stays the diagnostic of record: when two target choices show
// the SAME hand/creature terms, the spell's effect was never simulated (e.g.
// casting Braingeyser on the human, or Giant Growth on the player's creature).
// The words above it cannot show that — only the per-term numbers can.

import { Star } from "lucide-react";
import type { CandidateTrace, EvalTerms } from "@convex/gre";
import { EVAL_TERM_LABELS, EVAL_TERM_ORDER } from "~/lib/ai/eval-term-labels";
import { ControlTooltip } from "~/components/ui/control-tooltip";

/** Round to at most 3 decimals, dropping float noise (252.39999999999998 → 252.4). */
function r3(n: number): number {
    return Math.round(n * 1000) / 1000;
}

function termLine(terms: EvalTerms): string {
    return EVAL_TERM_ORDER.filter((k) => terms[k] !== 0)
        .map((k) => `${EVAL_TERM_LABELS[k].short}${r3(terms[k])}`)
        .join(" ");
}

/** A spelled-out tooltip for one side's eval terms, e.g.
 *  "Life 128 · Creatures 473 · Mana 12" — the hover companion to the terse
 *  `termLine`, so each letter is recognisable without opening the legend. */
function termTitle(side: string, terms: EvalTerms): string {
    const parts = EVAL_TERM_ORDER.filter((k) => terms[k] !== 0).map(
        (k) => `${EVAL_TERM_LABELS[k].name} ${r3(terms[k])}`
    );
    return parts.length ? `${side}: ${parts.join(" · ")}` : `${side}: —`;
}

export default function AiCandidateRow({
    cand,
    chosen,
}: {
    cand: CandidateTrace;
    chosen: boolean;
}) {
    const { self, opp, margin, danger } = cand.eval;
    return (
        <div
            className={`rounded px-1.5 py-1 ${
                chosen ? "bg-signal-self/15" : "bg-surface-elevated/30"
            }`}
        >
            <div className="flex items-baseline justify-between gap-2">
                <span className="truncate text-text">
                    {chosen && (
                        <Star
                            aria-label="Chosen"
                            className="mr-1 inline size-3 fill-current text-signal-self"
                        />
                    )}
                    {cand.label}
                </span>
                <span className="shrink-0 text-text-muted tabular-nums">
                    <ControlTooltip
                        label="Visits — times this move was simulated"
                        trigger={<span>v{cand.visits}</span>}
                    />{" "}
                    <ControlTooltip
                        label="Mean reward — win-rate estimate, 0–1"
                        trigger={<span>r{cand.meanReward.toFixed(2)}</span>}
                    />{" "}
                    {cand.oneplyReward !== undefined && (
                        <>
                            <ControlTooltip
                                label="One-ply reward — the Evaluation of the position right after this move, 0–1"
                                trigger={
                                    <span>h{cand.oneplyReward.toFixed(2)}</span>
                                }
                            />{" "}
                        </>
                    )}
                    <ControlTooltip
                        label="Score — the blended root verdict: (1 − λ) · mean reward + λ · one-ply reward"
                        trigger={<span>s{cand.score.toFixed(2)}</span>}
                    />{" "}
                    <ControlTooltip
                        label="Availability — times this move was a legal option"
                        trigger={<span>a{cand.avail}</span>}
                    />
                </span>
            </div>
            <div className="mt-0.5 text-[10px] leading-tight text-text-muted">
                <ControlTooltip
                    label="Material margin (self − opp)"
                    trigger={
                        <span
                            className={
                                margin < 0
                                    ? "text-signal-opponent"
                                    : "text-signal-self"
                            }
                        >
                            Δ{r3(margin)}
                        </span>
                    }
                />{" "}
                {danger !== 0 && (
                    <ControlTooltip
                        label="Danger Clock — race term; negative = losing the race"
                        trigger={
                            <span
                                className={
                                    danger < 0
                                        ? "text-signal-opponent"
                                        : "text-signal-self"
                                }
                            >
                                clk{danger > 0 ? "+" : ""}
                                {Math.round(danger)}{" "}
                            </span>
                        }
                    />
                )}
                <ControlTooltip
                    label={termTitle("self", self)}
                    trigger={<span className="text-text">self</span>}
                />{" "}
                <ControlTooltip
                    label={termTitle("self", self)}
                    trigger={<span>{termLine(self) || "—"}</span>}
                />{" "}
                <ControlTooltip
                    label={termTitle("opp", opp)}
                    trigger={<span className="text-text">opp</span>}
                />{" "}
                <ControlTooltip
                    label={termTitle("opp", opp)}
                    trigger={<span>{termLine(opp) || "—"}</span>}
                />
            </div>
        </div>
    );
}
