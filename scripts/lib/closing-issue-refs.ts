/** The issues a PR body closes, by GitHub's own keywords. Only a BARE `#N`
 *  closes — `Closes issue #N` does not, so it does not count here either. */
export function closingIssueRefs(body: string): number[] {
    const refs = new Set<number>();
    const re = /\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?):?\s+#(\d+)\b/gi;
    for (const m of body.matchAll(re)) refs.add(Number(m[1]));
    return [...refs];
}
