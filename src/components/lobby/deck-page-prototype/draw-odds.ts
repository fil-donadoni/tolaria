// PROTOTYPE — throwaway. Hypergeometric draw odds, no mulligans.

/** P(at least `want` of `copies` among `seen` cards of a `size`-card deck). */
export function oddsAtLeast(
    size: number,
    copies: number,
    seen: number,
    want: number
): number {
    const n = Math.min(seen, size);
    if (want <= 0) return 1;
    if (copies < want || n < want) return 0;
    const logChoose = (a: number, b: number) => {
        let s = 0;
        for (let i = 1; i <= b; i++) s += Math.log((a - b + i) / i);
        return s;
    };
    let miss = 0;
    for (let k = 0; k < want; k++) {
        if (k > copies || n - k > size - copies) continue;
        miss += Math.exp(
            logChoose(copies, k) +
                logChoose(size - copies, n - k) -
                logChoose(size, n)
        );
    }
    return Math.min(1, Math.max(0, 1 - miss));
}

export function percent(p: number): string {
    if (p > 0 && p < 0.005) return "<1%";
    if (p < 1 && p > 0.995) return ">99%";
    return `${Math.round(p * 100)}%`;
}
