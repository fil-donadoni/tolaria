// Where the rungs of the Playbook's ladder hang (issue #15005). Pure: gaps in,
// pixels out.

/** A move the Playbook ranked, and how far behind its first it was. */
export type LadderRung = { label: string; margin: number };

/** The gap the ladder's full drop stands for. Fixed, so two decisions compare
 *  by eye; a wider gap stretches the ruler for its own decision. */
export const LADDER_SPAN = 2;
/** The full drop, in px. */
const DROP = 116;
/** The height a rung's text needs — two lines — in px. */
export const LADDER_ROW = 34;

/** For each gap: `dot`, its height on the ruler, and `text`, where its name
 *  goes — the same height, or lower when the name above is in the way. */
export function ladderLayout(margins: readonly number[]): {
    drop: number;
    height: number;
    places: { dot: number; text: number }[];
} {
    const span = Math.max(LADDER_SPAN, ...margins);
    const places: { dot: number; text: number }[] = [];
    for (const margin of margins) {
        const dot = (margin / span) * DROP;
        const above = places.at(-1);
        places.push({
            dot,
            text: above ? Math.max(dot, above.text + LADDER_ROW) : dot,
        });
    }
    const last = places.at(-1);
    // One rung has no gap to draw: no ruler below it.
    const drop = places.length > 1 ? DROP : 0;
    return {
        drop,
        height: Math.max(drop, last?.text ?? 0) + LADDER_ROW,
        places,
    };
}
