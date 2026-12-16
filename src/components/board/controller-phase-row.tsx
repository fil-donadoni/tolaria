import type { Phase } from "@convex/gre/types";
import {
    isPhaseSkipped,
    type PhaseSkipPrefs,
    type Side,
} from "~/lib/skip-phase-prefs";
import { phaseLabel } from "~/lib/phase-labels";
import PhaseStopDot from "./phase-stop-dot";
import { ControlTooltip } from "~/components/ui/control-tooltip";

type ControllerPhaseRowProps = {
    phase: Phase;
    label: string;
    /** The portrait bottom bar Phase tab's readable step word for this phase
     *  (`PhaseStep.compact`, e.g. "ATTACK", "1ST DMG") — shown next to the
     *  full label so the tab's abbreviated form is auto-decoding from here
     *  (#1818 review fixup, finding 4: the sheet must show ANY abbreviated
     *  form the tab keeps, alongside the long label). */
    compact: string;
    isCurrent: boolean;
    isPast: boolean;
    /** Skippable phases get the YOU/OPP stop toggles; non-skippable (untap,
     *  cleanup) render the label only, with empty dot gutters for alignment. */
    skippable: boolean;
    prefs: PhaseSkipPrefs;
    onToggle: (phase: Phase, side: Side) => void;
    /** Whether to render the `({compact})` decoder next to the label. True
     *  only in the portrait bottom sheet, where the bar's Phase tab actually
     *  shows the abbreviated `compact` word this decodes — the desktop pod's
     *  panel (`w-[248px]`) has no width budget for it AND doesn't need it,
     *  since its own tab there already shows the unabridged label (#1860
     *  review round 3, finding 2). Threaded from {@link ControllerPhaseList}
     *  via one prop; `ControllerPhaseSheet` is the only caller that sets it. */
    showCompactDecoder: boolean;
};

function stopTooltip(phase: Phase, side: Side, stopOn: boolean) {
    const who = side === "self" ? "your turn" : "your opponent's turn";
    return (
        <div className="max-w-[180px] leading-tight">
            <div className="font-semibold">
                {phaseLabel(phase)} — {who}
            </div>
            <div className="text-background/70 mt-0.5">
                {stopOn
                    ? "Priority will stop here. Click to auto-pass instead."
                    : "Auto-passing. Click to stop here and take priority."}
            </div>
        </div>
    );
}

/** One row of the expanded phase list (#331): a YOU stop dot, the centered
 *  plain-language phase name, and an OPP stop dot. Toggles route through the
 *  SAME `useSkipPhasePreferences` path the old PhaseStepCell used — only the
 *  presentation moved. */
export default function ControllerPhaseRow({
    phase,
    label,
    compact,
    isCurrent,
    isPast,
    skippable,
    prefs,
    onToggle,
    showCompactDecoder,
}: ControllerPhaseRowProps) {
    const selfStop = !isPhaseSkipped(prefs, phase, "self");
    const opponentStop = !isPhaseSkipped(prefs, phase, "opponent");

    return (
        <div
            data-current={isCurrent || undefined}
            aria-current={isCurrent ? "step" : undefined}
            className={`flex items-center gap-2 px-3 ${
                isCurrent ? "bg-accent-soft/30" : ""
            }`}
        >
            <span className="grid h-8 w-10 place-items-center shrink-0">
                {skippable && (
                    <PhaseStopDot
                        active={selfStop}
                        onClick={() => onToggle(phase, "self")}
                        ariaLabel={`Stop on my turn (${phase})`}
                        tooltip={stopTooltip(phase, "self", selfStop)}
                    />
                )}
            </span>
            <ControlTooltip
                label={phase}
                trigger={
                    <span
                        className={`flex flex-1 items-baseline justify-center gap-1 text-center text-xs ${
                            isCurrent
                                ? "text-display text-text"
                                : isPast
                                  ? "text-text-disabled"
                                  : "text-text"
                        }`}
                    >
                        <span>{label}</span>
                        {/* The tab's compact step word, alongside the long label —
                         *  auto-decodes the tab's abbreviated value row from here
                         *  (#1818 review fixup, finding 4). A leaf span of its own so
                         *  it never merges into the `label` text node above. Sheet-only
                         *  (#1860 review round 3, finding 2): the desktop panel's
                         *  `w-[248px]` list has no width budget for it, and its own
                         *  tab already shows the unabridged label, so the decoder
                         *  would just wrap the row without decoding anything new. */}
                        {showCompactDecoder && (
                            <span className="type-label text-text-disabled">
                                ({compact})
                            </span>
                        )}
                    </span>
                }
            />
            <span className="grid h-8 w-10 place-items-center shrink-0">
                {skippable && (
                    <PhaseStopDot
                        active={opponentStop}
                        onClick={() => onToggle(phase, "opponent")}
                        ariaLabel={`Stop on opponent's turn (${phase})`}
                        tooltip={stopTooltip(phase, "opponent", opponentStop)}
                    />
                )}
            </span>
        </div>
    );
}
