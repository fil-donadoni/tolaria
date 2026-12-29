// Cycle-free registry accessor for "a card with flashback" (CR 702.34a), the
// twin of `supertypeLookup.ts`: a static's count reads it off a slim `{ id }`
// reference, and `compiledStatics.ts` cannot import the registry back.

let hasPrintedFlashback: ((cardId: string) => boolean) | null = null;

/** Injected once by the registry after it is built. */
export function setCardFlashbackLookup(fn: (cardId: string) => boolean): void {
    hasPrintedFlashback = fn;
}

/** Whether the registered card prints flashback; false for an unknown id. */
export function printsFlashback(cardId: string): boolean {
    return hasPrintedFlashback?.(cardId) ?? false;
}
