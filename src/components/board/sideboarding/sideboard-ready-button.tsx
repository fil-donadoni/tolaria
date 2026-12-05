import { Button } from "~/components/ui/button";
import { AlertTriangle, ArrowRight, Loader2 } from "lucide-react";
import { cn } from "~/lib/utils";

/** The Ready CTA (issue #9820), three states: a tall ivory plate with a soft
 *  pulsing glow when it can fire (`.ready-glow`, motion-gated in
 *  index.css); a red "⚠ Add N more to Maindeck" statement when the Maindeck
 *  is under its starting size (never a grey dead button); and, after Ready,
 *  "Ready — waiting for <opponent>…" with a spinner. */
export default function SideboardReadyButton({
    gameNumber,
    missing,
    waiting,
    waitingFor,
    onReady,
}: {
    gameNumber: number;
    /** Cards the Maindeck is short of its starting size (≤ 0 = legal). */
    missing: number;
    /** Ready is in flight or done. */
    waiting: boolean;
    waitingFor: string;
    onReady: () => void;
}) {
    const blocked = missing > 0;
    const canFire = !blocked && !waiting;
    return (
        <Button
            type="button"
            onClick={onReady}
            disabled={!canFire}
            data-ready-state={
                waiting ? "waiting" : blocked ? "blocked" : "ready"
            }
            data-ready-glow={canFire ? "true" : undefined}
            variant={
                canFire
                    ? "primary"
                    : blocked && !waiting
                      ? "destructive"
                      : "secondary"
            }
            size="large"
            className={cn(
                "w-full md:w-auto",
                canFire && "ready-glow in-data-[motion=reduced]:animate-none"
            )}
        >
            {waiting ? (
                <>
                    <Loader2 className="size-4 animate-spin motion-reduce:animate-none" />
                    Ready — waiting for {waitingFor}…
                </>
            ) : blocked ? (
                <>
                    <AlertTriangle className="size-4" />
                    Add {missing} more to Maindeck
                </>
            ) : (
                <>
                    Ready for game {gameNumber}
                    <ArrowRight className="size-5" strokeWidth={2.5} />
                </>
            )}
        </Button>
    );
}
