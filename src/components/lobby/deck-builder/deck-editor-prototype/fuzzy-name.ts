// PROTOTYPE — names found with words skipped, in any order, or mistyped.
const clean = (s: string) => s.replace(/['’]/g, "");
const split = (s: string) =>
    clean(s)
        .split(/[^\p{L}\p{N}]+/u)
        .filter(Boolean);
const WORDS = new Map<string, readonly string[]>();
function wordsOf(nameFold: string): readonly string[] {
    let words = WORDS.get(nameFold);
    if (!words) WORDS.set(nameFold, (words = split(nameFold)));
    return words;
}

/** How well a name answers the words as typed, 0 the best; null, not at all. */
export function nameRank(nameFold: string, want: string): number | null {
    const at = nameFold.indexOf(want);
    if (at === 0) return 0;
    if (at > 0) return nameFold[at - 1] === " " ? 1 : 2;
    const tokens = split(want);
    if (tokens.length === 0) return null;
    const words = wordsOf(nameFold);
    if (tokens.every((t) => words.some((w) => w.startsWith(t)))) return 3;
    if (tokens.every((t) => words.some((w) => w.includes(t)))) return 4;
    return words.join("").includes(tokens.join("")) ? 5 : null;
}

const slack = (token: string) =>
    token.length >= 8 ? 2 : token.length >= 4 ? 1 : 0;

/** Edits (a swap of two letters is one) from `token` to the nearest beginning
 *  of `word`; `max + 1` once it is more than `max`. */
function prefixEdits(token: string, word: string, max: number): number {
    if (word.length < token.length - max) return max + 1;
    const n = Math.min(word.length, token.length + max);
    let before: number[] = [];
    let last = Array.from({ length: n + 1 }, (_, j) => j);
    for (let i = 1; i <= token.length; i++) {
        const row = [i];
        for (let j = 1; j <= n; j++) {
            const same = token[i - 1] === word[j - 1];
            row[j] = Math.min(
                last[j] + 1,
                row[j - 1] + 1,
                last[j - 1] + (same ? 0 : 1)
            );
            if (
                i > 1 &&
                j > 1 &&
                token[i - 1] === word[j - 2] &&
                token[i - 2] === word[j - 1]
            )
                row[j] = Math.min(row[j], before[j - 2] + 1);
        }
        if (Math.min(...row) > max) return max + 1;
        before = last;
        last = row;
    }
    return Math.min(...last);
}

/** The words of a name closest to what was typed, when every one is near. */
export function nearName(
    nameFold: string,
    want: string
): { edits: number; words: string[] } | null {
    const words = wordsOf(nameFold);
    let edits = 0;
    const found: string[] = [];
    for (const token of split(want)) {
        const max = slack(token);
        let best = max + 1;
        let word = "";
        for (const w of words) {
            const d = w.startsWith(token) ? 0 : prefixEdits(token, w, max);
            if (d < best) {
                best = d;
                word = w;
            }
        }
        if (best > max) return null;
        edits += best;
        found.push(best === 0 ? token : word);
    }
    return found.length > 0 ? { edits, words: found } : null;
}
