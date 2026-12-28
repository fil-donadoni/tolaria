// Box for the Bot's last DecisionTrace, mounted at the top of the left
// `DebugSheet` (issue #3403).
//
// It does NOT POSITION itself — the sheet owns placement, which is what lets
// the same box sit in a 400px-wide phone sheet and a desktop one. What it does
// own is the OPEN BODY'S max-height: 40vh, lifted to 65vh from `lg` up
// (issue #3492), because a desktop sheet was showing a short scroller inside a
// column of unused vertical space. The variant is `lg` (1024px) and not `md`
// deliberately — the landscape-phone viewport is 844x390, wide enough for `md`
// and only 390px TALL, so an `md` lift would have spent the one viewport where
// the height budget is actually scarce.
//
// It keeps its own collapse toggle so a tester can fold the trace away and
// still reach the actions below it, and it has no outside-click listener of
// its own: the sheet is non-modal and pointer-undismissable, so watching the
// bot decide while clicking through the board is the normal way to use it.
// Mounted only for a vs-AI game (see `debug-sheet.tsx`). Reads the client-only
// trace store via the inner `AiDecisionTrace`.

import { ChevronDown, ChevronRight } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "~/components/ui/button";
import { Panel } from "~/components/ui/panel";
import { installAiTraceSeam } from "~/lib/ai/dev-trace-seam";
import AiDecisionTrace from "./ai-decision-trace";
import AiEscalationLog from "./ai-escalation-log";

export default function AiDecisionTraceBox() {
    const [open, setOpen] = useState(true);

    // The DEV-only trace seam (issue #3652), installed HERE because this box
    // is the one mount that exists exactly when a populated ring matters: a
    // vs-AI game with the debug sheet open. `check:ui`'s `game-debug-sheet-ai`
    // surface measures this box over a declared position (ADR 0132 §4), which
    // parks priority on the human seat — so the Bot never moves under the
    // probe and never writes the ring either. The seam is what puts a fixed
    // decision in it; `installAiTraceSeam` is a no-op in a production build.
    useEffect(() => {
        installAiTraceSeam();
    }, []);

    return (
        <Panel density="compact" className="w-full min-w-0 shrink-0 px-3 py-2">
            {/* Toggle kept as the original compact dev affordance — the big
                    Beleren `PanelHeader` band is deliberately NOT used here. */}
            <Button
                variant="ghost"
                size="small"
                aria-expanded={open}
                onClick={() => setOpen((v) => !v)}
                className="w-full justify-between px-0"
            >
                <span className="font-semibold">Bot trace</span>
                <span className="text-text-disabled">
                    {open ? (
                        <ChevronDown aria-hidden className="size-3" />
                    ) : (
                        <ChevronRight aria-hidden className="size-3" />
                    )}
                </span>
            </Button>
            {open && (
                <div
                    data-ai-trace-body=""
                    className="mt-2 flex max-h-[40vh] flex-col gap-2 overflow-y-auto border-t border-border-accent/20 pt-2 lg:max-h-[65vh]"
                >
                    <AiDecisionTrace />
                    {/* issue #2284 — a decision the bot could NOT make has no
                        DecisionTrace to ride on, so the escalations get their
                        own list. Renders nothing while the liveness invariant
                        holds normally. */}
                    <AiEscalationLog />
                </div>
            )}
        </Panel>
    );
}
