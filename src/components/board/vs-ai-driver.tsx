// Mount point for the vs-AI Bot driver (ADR 0000, issues #109/#110/#113). Runs
// the driver hook for the bot seat and surfaces its "thinking" state as a small
// indicator. The hook queries the bot's own viewpoint and drives its moves;
// Board conditionally mounts this only for vs-AI games, so the hook itself stays
// unconditional inside the component. Beside it, the human half of the
// consult path (issue #10470): what the human decides between two of the
// Bot's consults, so the Brain Worker can continue from the tree it kept —
// and pondering (issue #10472): the Worker grows that tree while the human
// decides.

import { useEffect } from "react";
import type { Id } from "@convex/_generated/dataModel";
import { useVsAiDriver } from "~/hooks/useVsAiDriver";
import { useConsultPathCapture } from "~/hooks/useConsultPathCapture";
import { useBrainPonder } from "~/hooks/useBrainPonder";
import { useViewportMode } from "~/hooks/useViewportMode";
import { setBotThinking } from "~/lib/bot-thinking-store";
import BotThinkingIndicator from "./bot-thinking-indicator";
import BotStuckNotice from "./bot-stuck-notice";
import BotConnectionNotice from "./bot-connection-notice";

export default function VsAiDriver({
    gameId,
    botId,
    humanId,
}: {
    gameId: Id<"games">;
    botId: string | null;
    /** The human's seat: the viewer's own, against the Bot. */
    humanId: string;
}) {
    const { thinking, skipped, subscriptionError, retrySubscription } =
        useVsAiDriver(gameId, botId);
    useConsultPathCapture(gameId, botId, botId ? humanId : null);
    // Issue #10472 — the Worker ponders the human's decisions.
    useBrainPonder(gameId, botId);
    // The desktop pod's status band says "Opponent is thinking" (issue
    // #11645); the phone layouts keep the chip.
    const isDesktop = useViewportMode() === "desktop";
    useEffect(() => {
        setBotThinking(thinking);
        return () => setBotThinking(false);
    }, [thinking]);
    return (
        <>
            <BotThinkingIndicator thinking={thinking && !isDesktop} />
            {/* issue #9003 — rung 5: the ladder found no legal automatic exit,
                so the server advanced the window and filed the fault. A
                transient notice, never a control. */}
            <BotStuckNotice skipped={skipped} />
            {/* issue #3266 review — the driver's OWN subscriptions gave up.
                A bot that stopped because its queries are parked looks exactly
                like a bot that is thinking, forever. */}
            <BotConnectionNotice
                error={subscriptionError}
                onRetry={retrySubscription}
            />
        </>
    );
}
