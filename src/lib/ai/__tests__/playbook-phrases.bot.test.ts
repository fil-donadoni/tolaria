// The decision box's reading of a Playbook consultation (ADR 0187 Decision 2).

import { describe, expect, it } from "vitest";
import type { PlaybookTrace } from "@convex/gre";
import { PLAYBOOK_SOURCE_KINDS } from "@convex/gre/ai/playbook/source";
import {
    PLAYBOOK_SOURCE_LABELS,
    playbookEntryLine,
    playbookSentence,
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

describe("playbookSentence", () => {
    it("names the proposal, the nearest distance, the support and the outcome", () => {
        expect(playbookSentence(trace({}))).toBe(
            "The Playbook proposed Cast Grizzly Bears — nearest entry at distance 3, 1 supporting entry; played. It pulled 50% of full weight."
        );
    });

    // Issue #12048 — the pull follows the store's fitted curve: a proposal it
    // puts at or below chance pulls nothing, and the box says so.
    it("says a proposal at or below chance pulled nothing", () => {
        expect(playbookSentence(trace({ pull: 0 }))).toBe(
            "The Playbook proposed Cast Grizzly Bears — nearest entry at distance 3, 1 supporting entry; played. It pulled nothing: the store's curve puts it at or below chance."
        );
    });

    it("says a proposal at weight 0 was read, not weighed", () => {
        expect(
            playbookSentence(
                trace({
                    weight: 0,
                    followed: false,
                    entries: [ENTRY, { ...ENTRY, entryId: "pb1-b" }],
                })
            )
        ).toBe(
            "The Playbook proposed Cast Grizzly Bears — nearest entry at distance 3, 2 supporting entries; not played. It was read, not weighed (weight 0)."
        );
    });

    it("says when no entry was near", () => {
        expect(
            playbookSentence(
                trace({
                    proposal: null,
                    nearestDistance: null,
                    confidence: null,
                    pull: null,
                    entries: [],
                })
            )
        ).toBe("The Playbook had no entry near this position.");
    });

    // Issue #12049 — a question at a decision kind the store never judged:
    // the box names the kinds, distinct from "nothing near" and an absence.
    it("says the store holds no entry at this kind of decision", () => {
        expect(
            playbookSentence(
                trace({
                    kind: "remote",
                    proposal: null,
                    nearestDistance: null,
                    confidence: null,
                    pull: null,
                    entries: [],
                    followed: false,
                    uncovered: ["may-pay"],
                    ms: 12,
                })
            )
        ).toBe(
            "The Playbook holds no entry at this kind of decision (may-pay); it proposed nothing. Asked in 12 ms."
        );
    });

    // Issue #11341 — a remote Playbook asked and silent: the box says so,
    // and how long the asking took.
    it("says the Playbook was absent, why, and how long asking took", () => {
        expect(
            playbookSentence(
                trace({
                    kind: "remote",
                    proposal: null,
                    nearestDistance: null,
                    entries: [],
                    followed: false,
                    absence: "timeout",
                    ms: 801.4,
                })
            )
        ).toBe(
            "The Playbook was absent — it did not answer in time; the Bot played without it. Asked in 801 ms."
        );
        expect(playbookSentence(trace({ kind: "remote", ms: 42 }))).toBe(
            "The Playbook proposed Cast Grizzly Bears — nearest entry at distance 3, 1 supporting entry; played. It pulled 50% of full weight. Asked in 42 ms."
        );
    });
});

describe("PLAYBOOK_SOURCE_LABELS", () => {
    it("names every kind of source an entry can come from", () => {
        for (const kind of PLAYBOOK_SOURCE_KINDS) {
            expect(PLAYBOOK_SOURCE_LABELS[kind]).toBeTruthy();
        }
        expect(playbookEntryLine(ENTRY)).toBe(
            "owner owner — distance 3, move distance 1"
        );
    });

    it("reads a cosine move distance to two decimals", () => {
        expect(
            playbookEntryLine({ ...ENTRY, moveDistance: 1 - 2 / Math.sqrt(15) })
        ).toBe("owner owner — distance 3, move distance 0.48");
    });
});
