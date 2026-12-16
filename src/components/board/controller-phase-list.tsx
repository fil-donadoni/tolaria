// surface-form: dialog
import { Button } from "~/components/ui/button";
import { CloseButton } from "~/components/ui/close-button";
import { useGameContext } from "~/hooks/useGameContext";
import { useSkipPhasePreferences } from "~/hooks/useSkipPhasePreferences";
import { isSkippablePhase } from "~/lib/skip-phase-prefs";
import { COMBAT_PHASES, PHASE_GROUPS } from "~/lib/phase-labels";
import ControllerPhaseRow from "./controller-phase-row";

/** Full turn-structure list revealed by the pod's CTA (#331). Sized to its
 *  content (every phase visible), capped at the viewport height with internal
 *  scroll only past that. Phase names are centered between two stop-toggle
 *  columns headed YOU / OPP. The stop model is the live `useSkipPhasePreferences`
 *  — only its presentation moved out of the cramped left rail. */
export default function ControllerPhaseList({
    onClose,
    showCompactDecoder = false,
    maxHeight = "calc(100dvh - 24px)",
}: {
    /** Upper bound of the dialog's height; the body scrolls past it. */
    maxHeight?: string;
    onClose: () => void;
    /** Forwarded to every {@link ControllerPhaseRow} — see its doc comment.
     *  Defaults off (the desktop pod's panel, and any other bare mount of
     *  this list, has no compact tab to decode); `ControllerPhaseSheet` is
     *  the sole caller that turns it on (#1860 review round 3, finding 2). */
    showCompactDecoder?: boolean;
}) {
    const { phase, turn, extraCombatsThisTurn } = useGameContext();
    const { prefs, toggle, reset } = useSkipPhasePreferences();

    const order = PHASE_GROUPS.flatMap((g) => g.steps).map((s) => s.id);
    const currentIdx = order.indexOf(phase);

    // CR 500.8 (issue #2886) — which combat phase of this turn is being played.
    // Without it the second combat is indistinguishable from the first: the
    // turn counter is unchanged, the rail below visibly walks BACKWARDS with no
    // explanation (its `isPast` cursor resets into the combat range), the
    // compact phase tab renders a byte-identical caption under its documented
    // 7-character budget, and there is no player-visible event log (ADR 0080).
    // A player holding a Phase Stop on Declare Attackers is otherwise handed
    // priority in an attack step they thought was finished.
    //
    // Shown only INSIDE a combat phase: the marker states which combat is being
    // played, so it would be stale the moment the turn moves past it.
    const extraCombats = extraCombatsThisTurn ?? 0;
    const combatMarker =
        extraCombats > 0 && COMBAT_PHASES.has(phase)
            ? ` · Combat ${extraCombats + 1}`
            : "";

    return (
        <div
            role="dialog"
            aria-label="Turn phases"
            className="flex w-[248px] flex-col overflow-hidden rounded-panel border border-[var(--hairline)] bg-surface shadow-2xl backdrop-blur-md"
            style={{ maxHeight }}
        >
            <div className="flex items-center justify-between border-b border-[var(--hairline)] px-3 py-2">
                <span className="type-label font-semibold leading-none text-text-muted">
                    {`Stops · Turn ${turn}${combatMarker}`}
                </span>
                <div className="flex items-center gap-1">
                    <Button
                        type="button"
                        variant="ghost"
                        size="small"
                        onClick={reset}
                    >
                        Defaults
                    </Button>
                    <CloseButton
                        aria-label="Close phase list"
                        onClick={onClose}
                    />
                </div>
            </div>
            <p className="px-3 pt-2 type-label text-text-muted">
                Steps where you always get priority — saved for every game.
            </p>

            {/* Column heads aligned to the rows below: a YOU head over the
             *  left stop column, the centered "Stop on" caption over the phase
             *  names, and an OPP head over the right stop column. Same
             *  `gap-2 px-3` + `w-6` gutters as ControllerPhaseRow so the heads
             *  sit directly above their dots. */}
            <div className="flex items-center gap-2 px-3 py-1 type-label text-text-disabled">
                <span className="w-10 text-center">You</span>
                <span className="flex-1 text-center">Stop on</span>
                <span className="w-10 text-center">Opp</span>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto pb-2">
                {PHASE_GROUPS.map((group) => (
                    <div key={group.label}>
                        <div className="px-3 pb-0.5 pt-2 type-label text-text-disabled">
                            {group.label}
                        </div>
                        {group.steps.map((step) => {
                            const idx = order.indexOf(step.id);
                            return (
                                <ControllerPhaseRow
                                    key={step.id}
                                    phase={step.id}
                                    label={step.label}
                                    compact={step.compact}
                                    isCurrent={step.id === phase}
                                    isPast={currentIdx >= 0 && idx < currentIdx}
                                    skippable={isSkippablePhase(step.id)}
                                    prefs={prefs}
                                    onToggle={toggle}
                                    showCompactDecoder={showCompactDecoder}
                                />
                            );
                        })}
                    </div>
                ))}
            </div>
        </div>
    );
}
