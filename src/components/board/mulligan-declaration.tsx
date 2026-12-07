import { useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { handSizeAfterNextMulligan } from "~/lib/opening-hand";
import { Button } from "~/components/ui/button";

/** Keep / Mulligan-to-N for the declaring player (CR 103.5). */
export default function MulliganDeclaration({
    gameId,
    viewerId,
    mulligansTaken,
}: {
    gameId: Id<"games">;
    viewerId: string;
    mulligansTaken: number;
}) {
    const declareMulligan = useMutation(api.game.declareMulligan);
    const [isBusy, setIsBusy] = useState(false);
    const nextHandSize = handSizeAfterNextMulligan(mulligansTaken);

    const declare = async (decision: "keep" | "mull") => {
        if (isBusy) return;
        setIsBusy(true);
        try {
            await declareMulligan({ gameId, playerId: viewerId, decision });
        } finally {
            setIsBusy(false);
        }
    };

    return (
        <div className="flex flex-wrap justify-center gap-2">
            <Button
                type="button"
                variant="primary"
                onClick={() => void declare("keep")}
                disabled={isBusy}
            >
                Keep
            </Button>
            <Button
                type="button"
                variant="destructive"
                onClick={() => void declare("mull")}
                disabled={isBusy || nextHandSize < 0}
            >
                {nextHandSize >= 0
                    ? `Mulligan to ${nextHandSize}`
                    : "Cannot mulligan further"}
            </Button>
        </div>
    );
}
