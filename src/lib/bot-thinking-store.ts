// "The Bot is thinking" (issue #113), for the surface that shows it.
//
// The driver that knows it (`vs-ai-driver.tsx`) and the controller pod that
// says it (issue #11645) sit in unrelated subtrees, and lifting the flag into
// the board would re-render the whole board twice per Bot decision. Same
// shape as `pending-intent-store.ts`: one live game per client.

let thinking = false;
const listeners = new Set<() => void>();

export function setBotThinking(next: boolean): void {
    if (next === thinking) return;
    thinking = next;
    for (const l of listeners) l();
}

export function isBotThinking(): boolean {
    return thinking;
}

export function subscribeBotThinking(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}
