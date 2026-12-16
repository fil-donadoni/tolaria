import { useSyncExternalStore } from "react";
import { isBotThinking, subscribeBotThinking } from "~/lib/bot-thinking-store";

/** `true` while the vs-AI Bot is searching for its move. */
export function useBotThinking(): boolean {
    return useSyncExternalStore(
        subscribeBotThinking,
        isBotThinking,
        () => false
    );
}
