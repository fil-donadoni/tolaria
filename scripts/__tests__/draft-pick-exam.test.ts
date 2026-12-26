// The draft pick exam's reading (issue #14752), on hand-written picks.
import { describe, expect, it } from "vitest";
import {
    examPasses,
    inSample,
    readExam,
    type ExamPick,
} from "../lib/draft-pick-exam";
import { makeRng } from "../../convex/gre/rng";

const pick = (
    draftId: string,
    withRatings: boolean,
    withoutRatings: boolean
): ExamPick => ({ draftId, pick: 1, packSize: 4, withRatings, withoutRatings });

describe("readExam", () => {
    it("reads both agreements, their gain and the chance level", () => {
        const reading = readExam(
            [
                pick("a", true, false),
                pick("a", true, true),
                pick("b", true, false),
                pick("b", false, false),
            ],
            makeRng(1)
        );
        expect(reading).toMatchObject({
            drafts: 2,
            picks: 4,
            chance: 0.25,
            withRatings: 0.75,
            withoutRatings: 0.25,
            gain: 0.5,
        });
    });

    it("resamples whole drafts: one draft holding every gain leaves zero inside the interval", () => {
        const lucky = Array.from({ length: 40 }, () => pick("a", true, false));
        const flat = ["b", "c", "d", "e"].flatMap((id) =>
            Array.from({ length: 40 }, () => pick(id, true, true))
        );
        const reading = readExam([...lucky, ...flat], makeRng(1));
        expect(reading.gain).toBeCloseTo(0.2);
        expect(reading.gainLow).toBe(0);
        expect(examPasses(reading)).toBe(false);
    });

    it("passes a gain every draft shows, and refuses one under the bar", () => {
        const drafts = Array.from({ length: 50 }, (_, i) => `d${i}`);
        const wide = drafts.flatMap((id) => [
            pick(id, true, false),
            pick(id, false, false),
        ]);
        expect(examPasses(readExam(wide, makeRng(1)))).toBe(true);
        const thin = drafts.flatMap((id) => [
            pick(id, true, false),
            ...Array.from({ length: 49 }, () => pick(id, false, false)),
        ]);
        expect(examPasses(readExam(thin, makeRng(1)))).toBe(false);
    });
});

describe("inSample", () => {
    it("depends on the draft id alone", () => {
        expect(inSample("00000032ffff", 50)).toBe(true);
        expect(inSample("00000033ffff", 50)).toBe(false);
    });
});
