/** What the cast-cost dialog says about one optional cost (CR 601.2b). Pure. */

/** The keyword a cost's printed text opens with, as a sentence says it:
 *  "Kicker {2}{U}" → "kicker", "Collect evidence 4" → "collect evidence". */
export function costKeyword(description: string): string {
    return (/^[^{(\d—–-]+/.exec(description)?.[0] ?? description)
        .trim()
        .toLowerCase();
}

/** What paying ONE of a card's several Kickers gives, in the card's own words:
 *  the sentence about being "kicked with its {cost} kicker" (CR 702.33f).
 *  Undefined where the text does not tell the Kickers apart. */
export function kickerEffect(
    oracleText: string | undefined,
    description: string
): string | undefined {
    const cost = description.slice(description.indexOf("{"));
    const marker = `kicked with its ${cost} kicker, `;
    const line = oracleText?.split("\n").find((l) => l.includes(marker));
    if (!line) return undefined;
    const effect = line.slice(line.indexOf(marker) + marker.length);
    return effect[0].toUpperCase() + effect.slice(1);
}
