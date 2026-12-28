// The decision box's reading of a Playbook consultation (ADR 0187 Decision 2,
// issue #15005).

import { describe, expect, it } from "vitest";
import type { PlaybookTrace } from "@convex/gre";
import { PLAYBOOK_SOURCE_KINDS } from "@convex/gre/ai/playbook/source";
import {
    PLAYBOOK_SOURCE_LABELS,
    formatPolicyMargin,
    playbookEntrySource,
    playbookReading,
} from "../playbook-phrases";

const ENTRY = {
    entryId: "pb1-a",
    source: { id: "owner", kind: "owner" as const },
    distance: 3,
    moveDistance: 1,
};

function trace(over: Partial<PlaybookTrace>): PlaybookTrace {
    return {
        kind: "in-memory",
        weight: 1,
        proposal: "Cast Grizzly Bears",
        nearestDistance: 3,
        confidence: 0.125,
        pull: 0.5,
        entries: [ENTRY],
        followed: true,
        ...over,
    };
}

const SILENT = {
    proposal: null,
    nearestDistance: null,
    confidence: null,
    pull: null,
    entries: [],
    followed: false,
} satisfies Partial<PlaybookTrace>;

describe("playbookReading", () => {
    it("carries the suggestion, whether it was played and how hard it pushed", () => {
        expect(playbookReading(trace({}))).toEqual({
            kind: "suggestion",
            move: "Cast Grizzly Bears",
            followed: true,
            runnersUp: [],
            weight: 50,
        });
    });

    it("carries the Policy's runners-up and the likeness reading beside it", () => {
        const policy = {
            margin: 1.321,
            runnersUp: [
                { label: "Pass", margin: 1.321 },
                { label: "Attack", margin: 2.04 },
            ],
            likeness: "Pass",
            likenessConfidence: 0.0213,
        };
        expect(playbookReading(trace({ policy }))).toMatchObject({
            runnersUp: [
                { label: "Pass", margin: 1.321 },
                { label: "Attack", margin: 2.04 },
            ],
            likeness:
                "Likeness alone proposes Pass (confidence 0.02); it does not count.",
        });
        expect(
            playbookReading(
                trace({
                    policy: {
                        ...policy,
                        likeness: null,
                        likenessConfidence: null,
                    },
                })
            )
        ).toMatchObject({
            likeness: "Likeness alone proposes nothing here.",
        });
    });

    // Issue #12048 — a proposal the curve puts at or below chance pulls
    // nothing, and the box says so.
    it("says a proposal at or below chance pushes nothing", () => {
        expect(playbookReading(trace({ pull: 0 }))).toMatchObject({
            weight: 0,
            weightNote: "Too unsure to push: no better than chance.",
        });
    });

    it("says a proposal at weight 0 has no say", () => {
        expect(playbookReading(trace({ weight: 0 }))).toMatchObject({
            weight: 0,
            weightNote: "Shown only: the search ignores it.",
        });
    });

    // Issue #12049, issue #11341 — three silences, told apart.
    it("tells nothing near, an unjudged kind of decision and an absence apart", () => {
        expect(playbookReading(trace(SILENT))).toEqual({
            kind: "silent",
            sentence: "No suggestion: no entry is near this position.",
        });
        expect(
            playbookReading(trace({ ...SILENT, uncovered: ["may-pay"] }))
        ).toEqual({
            kind: "silent",
            sentence:
                "No suggestion: it holds no entry at this kind of decision (may-pay).",
        });
        expect(
            playbookReading(trace({ ...SILENT, absence: "timeout" }))
        ).toEqual({
            kind: "silent",
            sentence:
                "No answer: it did not answer in time. The Bot played without it.",
        });
    });
});

describe("formatPolicyMargin", () => {
    it("says what a question with no suggestion cost", () => {
        const reading = playbookReading(
            trace({ ...SILENT, absence: "timeout", ms: 800.6 })
        );
        expect(reading).toMatchObject({
            sentence: expect.stringMatching(/ Asked in 801 ms\.$/),
        });
    });

    it("does not call a push too small to round a push of nothing", () => {
        expect(playbookReading(trace({ pull: 0.004 }))).not.toHaveProperty(
            "weightNote"
        );
    });

    it("never reads a close call as a tie", () => {
        expect(formatPolicyMargin(1.321)).toBe("−1.32");
        expect(formatPolicyMargin(0.004)).toBe("−0.004");
        expect(formatPolicyMargin(0)).toBe("tied");
    });
});

describe("the entries behind a suggestion", () => {
    it("names every kind of source an entry can come from", () => {
        for (const kind of PLAYBOOK_SOURCE_KINDS) {
            const sentence = playbookEntrySource({
                ...ENTRY,
                source: { kind, id: kind },
            });
            expect(sentence).toBe(PLAYBOOK_SOURCE_LABELS[kind]);
            expect(sentence).toBeTruthy();
        }
    });

    it("says the kind once", () => {
        expect(playbookEntrySource(ENTRY)).toBe("owner");
        expect(
            playbookEntrySource({
                ...ENTRY,
                source: {
                    kind: "synthetic",
                    id: "synthetic:claude-opus-5-5:high:judge-4",
                },
            })
        ).toBe("synthetic · claude-opus-5-5:high:judge-4");
        expect(
            playbookEntrySource({
                ...ENTRY,
                source: { kind: "designated-player", id: "ada" },
            })
        ).toBe("player · ada");
    });
});
