// Draw odds without mulligans: the hypergeometric distribution.

/** C(n, k) as a logarithm, so a large deck cannot overflow. */
function logChoose(n: number, k: number): number {
    let sum = 0;
    for (let i = 1; i <= k; i++) sum += Math.log((n - k + i) / i);
    return sum;
}

/** The chance of at least `want` of `copies` cards among the first `seen` of a
 *  `size`-card deck. */
export function oddsAtLeast(
    size: number,
    copies: number,
    seen: number,
    want: number
): number {
    const drawn = Math.min(seen, size);
    if (want <= 0) return 1;
    if (copies < want || drawn < want) return 0;
    let miss = 0;
    for (let k = 0; k < want; k++) {
        // More other cards than the deck holds: this outcome cannot happen.
        if (drawn - k > size - copies) continue;
        miss += Math.exp(
            logChoose(copies, k) +
                logChoose(size - copies, drawn - k) -
                logChoose(size, drawn)
        );
    }
    return Math.min(1, Math.max(0, 1 - miss));
}

/** A percentage that never calls a possibility 0% or a doubt 100%. */
export function formatOdds(p: number): string {
    if (p > 1e-9 && p < 0.005) return "<1%";
    if (p < 1 - 1e-9 && p > 0.995) return ">99%";
    return `${Math.round(p * 100)}%`;
}

/** Cards in an opening hand (CR 103.5). */
export const OPENING_HAND = 7;

/** When a player has seen this many cards of the library. */
export function describeCardsSeen(seen: number): string {
    if (seen < OPENING_HAND) return `after a mulligan to ${seen}`;
    if (seen === OPENING_HAND) return "your opening hand";
    // CR 103.8a: the player on the play skips their first draw step.
    const drawn = seen - OPENING_HAND;
    return `turn ${drawn + 1} on the play, turn ${drawn} on the draw`;
}

/** A count typed by the viewer, kept between 1 and `max`. */
export const clampCount = (raw: string, max: number): number =>
    Math.min(Math.max(1, max), Math.max(1, Number.parseInt(raw, 10) || 1));
