import { useState } from "react";
import { useQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import type { MutationError } from "~/lib/mutation-error";
import { copyMinified } from "~/lib/clipboard";
import { Button } from "~/components/ui/button";

/** The alarm row's Copy button: puts the full error content together with the
 *  current game state, minified, on the clipboard. The full state is fetched
 *  lazily — only while the error shows, which is as long as this is mounted. */
export default function ErrorCopyButton({
    error,
    gameId,
}: {
    error: MutationError;
    gameId: Id<"games">;
}) {
    const [copied, setCopied] = useState(false);
    const state = useQuery(api.game.getFullState, { gameId });

    function handleCopy() {
        copyMinified({ error: error.detail, state });
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
    }

    return (
        <Button
            type="button"
            variant="destructive"
            size="small"
            onClick={handleCopy}
            className="min-h-[max(var(--touch-min),1.5rem)] min-w-[max(var(--touch-min),1.5rem)] rounded-sm"
        >
            {copied ? "Copied!" : "Copy"}
        </Button>
    );
}
