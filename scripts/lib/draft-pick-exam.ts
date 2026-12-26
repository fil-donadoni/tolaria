/**
 * The draft pick exam (issue #14752): how often does the Bot Drafter take the
 * card a top player took, from the same pack with the same Pool? Pure half;
 * `scripts/draft-pick-exam.ts` reads the dataset and runs the Bot.
 */

/** One pick answered by both Bots. */
export interface ExamPick {
    draftId: string;
    /** 1-based pick inside the pack. */
    pick: number;
    packSize: number;
    withRatings: boolean;
    withoutRatings: boolean;
}

export interface ExamReading {
    drafts: number;
    picks: number;
    /** Agreement of a Bot choosing at random. */
    chance: number;
    withRatings: number;
    withoutRatings: number;
    /** `withRatings - withoutRatings`, with its 95% interval over drafts. */
    gain: number;
    gainLow: number;
    gainHigh: number;
}

/** The exam's rule, set before the first reading (issue #14752). */
export const EXAM_MIN_GAIN = 0.05;

export function examPasses(reading: ExamReading): boolean {
    return reading.gain >= EXAM_MIN_GAIN && reading.gainLow > 0;
}

/** Keeps one draft in `every`, by id: the same drafts on every run. */
export function inSample(draftId: string, every: number): boolean {
    return parseInt(draftId.slice(0, 8), 16) % every === 0;
}

function share(picks: readonly ExamPick[], hit: (p: ExamPick) => number) {
    return picks.reduce((sum, p) => sum + hit(p), 0) / picks.length;
}

/** `resamples` bootstrap draws of whole drafts: picks of one draft are not
 *  independent, so they are drawn together. `random` in [0, 1). */
export function readExam(
    picks: readonly ExamPick[],
    random: () => number,
    resamples = 1000
): ExamReading {
    if (picks.length === 0) throw new Error("readExam: no pick to read");
    const byDraft = new Map<string, { delta: number; picks: number }>();
    for (const p of picks) {
        const d = byDraft.get(p.draftId) ?? { delta: 0, picks: 0 };
        d.delta += Number(p.withRatings) - Number(p.withoutRatings);
        d.picks++;
        byDraft.set(p.draftId, d);
    }
    const drafts = [...byDraft.values()];
    const gains = Array.from({ length: resamples }, () => {
        let delta = 0;
        let count = 0;
        for (let i = 0; i < drafts.length; i++) {
            const d = drafts[Math.floor(random() * drafts.length)];
            delta += d.delta;
            count += d.picks;
        }
        return delta / count;
    }).sort((a, b) => a - b);
    const withRatings = share(picks, (p) => Number(p.withRatings));
    const withoutRatings = share(picks, (p) => Number(p.withoutRatings));
    return {
        drafts: drafts.length,
        picks: picks.length,
        chance: share(picks, (p) => 1 / p.packSize),
        withRatings,
        withoutRatings,
        gain: withRatings - withoutRatings,
        gainLow: gains[Math.floor(0.025 * resamples)],
        gainHigh: gains[Math.ceil(0.975 * resamples) - 1],
    };
}
