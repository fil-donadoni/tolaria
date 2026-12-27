/** A cap on the TOTAL mana value of a pick — the shared, PURE core of
 *  `choice { maxTotalManaValue }`: "return up to two creature cards with total
 *  mana value 4 or less from your graveyard to the battlefield".
 *
 *  The description is on the SET, not on each card: CR 202.3 gives every
 *  card its mana value, and the picks' sum may not exceed the cap.
 *
 *  A LEAF module, like `distinctPick.ts`: ids and a mana-value reader in,
 *  booleans and numbers out. The reader is the caller's — the server's
 *  `graveyardCardManaValue` over the live zone, the client's over the
 *  projected one (a graveyard is public, CR 400.2) — so the submit
 *  validator, the Op's `count` ceiling, the client's click gate and the Bot's
 *  greedy pick all apply the same rule. */
export type ManaValueOf = (id: string) => number;

/** Is `picks`' summed mana value at or under `cap`? An empty pick is legal. */
export function fitsTotalManaValue(
    picks: readonly string[],
    manaValueOf: ManaValueOf,
    cap: number
): boolean {
    let total = 0;
    for (let i = 0; i < picks.length; i++) total += manaValueOf(picks[i]);
    return total <= cap;
}

/** Can `cardId` be ADDED to `picks` and stay at or under `cap`? The client's
 *  per-card click gate and the Bot's greedy prefix test. Re-picking an
 *  already-picked card is a deselect, not an add, so it returns false. */
export function canAddUnderTotalManaValue(
    picks: readonly string[],
    cardId: string,
    manaValueOf: ManaValueOf,
    cap: number
): boolean {
    if (picks.includes(cardId)) return false;
    return fitsTotalManaValue(picks.concat([cardId]), manaValueOf, cap);
}

/** The MOST cards a legal pick can hold: the cheapest cards, taken in
 *  ascending mana value while the sum stays under `cap`. Drives the choice's
 *  `count` ceiling (CR 608.2b: never offer a pick that cannot be made). */
export function maxPicksUnderTotalManaValue(
    candidateIds: readonly string[],
    manaValueOf: ManaValueOf,
    cap: number
): number {
    const values = candidateIds.map(manaValueOf).sort((a, b) => a - b);
    let total = 0;
    let n = 0;
    for (let i = 0; i < values.length; i++) {
        if (total + values[i] > cap) break;
        total += values[i];
        n++;
    }
    return n;
}
