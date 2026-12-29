// Forgiving card-name matching (issue #15196): the ONE matcher of the deck
// editor's quick add and card search. Names are found with words skipped,
// shortened or in any order; typos count only when a caller asks, because
// nothing matched as typed. All names arrive folded (`foldCardName`).
const split = (s: string) =>
    s
        .replace(/['’]/g, "")
        .split(/[^\p{L}\p{N}]+/u)
        .filter(Boolean);

/** Splitting ~15,000 names at every keystroke would be most of the cost. */
const WORDS = new Map<string, readonly string[]>();
function wordsOf(nameFold: string): readonly string[] {
    let words = WORDS.get(nameFold);
    if (!words) WORDS.set(nameFold, (words = split(nameFold)));
    return words;
}

/** How well a name answers the words as typed, 0 the best; `null`, not at
 *  all. */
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

/** Typos a word may hold: none under 4 letters, two from 8. */
const slack = (token: string) =>
    token.length >= 8 ? 2 : token.length >= 4 ? 1 : 0;

/** Edits (a swap of two letters is one) from `typed` to `word`, or to its
 *  nearest beginning; `max + 1` once it is more than `max`. */
function edits(
    typed: string,
    word: string,
    max: number,
    whole = false
): number {
    if (word.length < typed.length - max) return max + 1;
    if (whole && word.length > typed.length + max) return max + 1;
    const n = Math.min(word.length, typed.length + max);
    let before: number[] = [];
    let last = Array.from({ length: n + 1 }, (_, j) => j);
    for (let i = 1; i <= typed.length; i++) {
        const row = [i];
        for (let j = 1; j <= n; j++) {
            const same = typed[i - 1] === word[j - 1];
            row[j] = Math.min(
                last[j] + 1,
                row[j - 1] + 1,
                last[j - 1] + (same ? 0 : 1)
            );
            if (
                i > 1 &&
                j > 1 &&
                typed[i - 1] === word[j - 2] &&
                typed[i - 2] === word[j - 1]
            )
                row[j] = Math.min(row[j], before[j - 2] + 1);
        }
        if (Math.min(...row) > max) return max + 1;
        before = last;
        last = row;
    }
    return whole ? last[n] : Math.min(...last);
}

/** The words of a name closest to what was typed, when every one is near. */
export function nearName(
    nameFold: string,
    want: string
): { edits: number; words: string[] } | null {
    const words = wordsOf(nameFold);
    let total = 0;
    const found: string[] = [];
    for (const token of split(want)) {
        const max = slack(token);
        let best = max + 1;
        let word = "";
        for (const w of words) {
            const d = w.startsWith(token) ? 0 : edits(token, w, max);
            if (d < best) {
                best = d;
                word = w;
            }
        }
        if (best > max) return null;
        total += best;
        found.push(best === 0 ? token : word);
    }
    return found.length > 0 ? { edits: total, words: found } : null;
}

/** What to search instead of words no card says: the nearest card name's own
 *  words, `null` when no name is near. */
export function correctedQuery(
    names: Iterable<string>,
    want: string
): string | null {
    let best: { edits: number; text: string } | null = null;
    for (const nameFold of names) {
        if (nameRank(nameFold, want) !== null) return nameFold;
        const near = nearName(nameFold, want);
        if (near && near.edits > 0 && (!best || near.edits < best.edits))
            best = { edits: near.edits, text: near.words.join(" ") };
    }
    return best?.text ?? null;
}

/** The names closest to a whole line that names no card, the nearest first. */
export function closestNames<T extends { nameFold: string }>(
    rows: readonly T[],
    typed: string,
    shown = 3
): T[] {
    const max = Math.max(2, Math.floor(typed.length / 3));
    return rows
        .filter((r) => Math.abs(r.nameFold.length - typed.length) <= 4)
        .map((row) => ({ row, d: edits(typed, row.nameFold, max, true) }))
        .filter(({ d }) => d <= max)
        .sort((a, b) => a.d - b.d)
        .slice(0, shown)
        .map(({ row }) => row);
}
