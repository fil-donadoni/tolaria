// The per-account limit on Playbook questions (issue #11341, PRD issue #11330
// story 28): a token bucket, configured by the deployment.

import { describe, expect, it } from "vitest";
import {
    DEFAULT_PLAYBOOK_LIMIT,
    playbookLimitOf,
    takePlaybookQuestion,
    type PlaybookBucket,
} from "../playbookLimit";

const LIMIT = { perMinute: 60, burst: 3 };

function takeMany(times: number[]): boolean[] {
    let bucket: PlaybookBucket | null = null;
    return times.map((now) => {
        const taken = takePlaybookQuestion(bucket, now, LIMIT);
        if (taken.allowed) bucket = taken.bucket;
        return taken.allowed;
    });
}

describe("takePlaybookQuestion", () => {
    it("allows a burst, then refuses until the bucket refills", () => {
        // 60 a minute = one a second.
        expect(takeMany([0, 0, 0, 0, 999, 1000, 1000])).toEqual([
            true,
            true,
            true,
            false,
            false,
            true,
            false,
        ]);
    });

    it("never holds more than the burst, and a clock that went back refills nothing", () => {
        const idle = takePlaybookQuestion(
            { tokens: 0, at: 0 },
            3_600_000,
            LIMIT
        );
        expect(idle.bucket.tokens).toBe(LIMIT.burst - 1);
        const back = takePlaybookQuestion({ tokens: 0, at: 5000 }, 0, LIMIT);
        expect(back.allowed).toBe(false);
    });
});

describe("playbookLimitOf", () => {
    it("is the deployment's configuration, with the defaults where it says nothing", () => {
        expect(playbookLimitOf({})).toEqual(DEFAULT_PLAYBOOK_LIMIT);
        expect(
            playbookLimitOf({
                PLAYBOOK_LIMIT_PER_MINUTE: "12",
                PLAYBOOK_LIMIT_BURST: "4",
            })
        ).toEqual({ perMinute: 12, burst: 4 });
        expect(
            playbookLimitOf({
                PLAYBOOK_LIMIT_PER_MINUTE: "nope",
                PLAYBOOK_LIMIT_BURST: "-1",
            })
        ).toEqual(DEFAULT_PLAYBOOK_LIMIT);
    });
});
