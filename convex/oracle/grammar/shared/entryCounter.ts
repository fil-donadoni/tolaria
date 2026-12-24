/**
 * Shared sub-grammar: the ENTRY-COUNTER rider — "… to the battlefield with a
 * finality counter on it", "… with a +1/+1 counter on it", "… with a flying
 * counter on it" (CR 122.6).
 *
 * The rider closes a battlefield destination and names ONE counter the
 * permanent enters with: placed as it enters, so no "enters" watcher sees it
 * arrive bare (the `entersWithCounters` field of the `moveZone` Op). The kind
 * is a closed set — the ones the engine reads by name: the two P/T counters
 * (CR 122.1a), the finality counter (CR 122.1h) and the keyword counters of
 * CR 122.1b. Every other kind (a shield, an oil, a stun counter) stays
 * refused, and so does a rider placing two counters or "an additional" one.
 */

/**
 * CR 122.1b — "The keywords that a keyword counter can be are flying, first
 * strike, double strike, deathtouch, decayed, exalted, haste, hexproof,
 * indestructible, lifelink, menace, reach, shadow, trample, and vigilance".
 */
const KEYWORD_COUNTERS = [
    "flying",
    "first strike",
    "double strike",
    "deathtouch",
    "decayed",
    "exalted",
    "haste",
    "hexproof",
    "indestructible",
    "lifelink",
    "menace",
    "reach",
    "shadow",
    "trample",
    "vigilance",
] as const;

/** CR 122.1a — the P/T counters; CR 122.1h — the finality counter. */
const ENTRY_COUNTER_KINDS: ReadonlySet<string> = new Set<string>([
    "+1/+1",
    "-1/-1",
    "finality",
    ...KEYWORD_COUNTERS,
]);

/** CR 122.6 — " with a <kind> counter on it", closing the span. */
const RIDER = / with an? (.+?) counter on it$/;

/**
 * Split the entry-counter rider off the END of `span`: the span before it
 * and the one counter kind, or `null` when the span closes on no rider of a
 * kind this grammar reads.
 */
export function splitEntryCounter(
    span: string
): { readonly rest: string; readonly counter: string } | null {
    const hit = span.match(RIDER);
    if (hit === null || !ENTRY_COUNTER_KINDS.has(hit[1]!)) return null;
    return { rest: span.slice(0, hit.index), counter: hit[1]! };
}
