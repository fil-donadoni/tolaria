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
        entries: [ENTRY],
        followed: true,
        ...over,
    };
}

describe("playbookSentence", () => {
    it("names the proposal, the nearest distance, the support and the outcome", () => {
        expect(playbookSentence(trace({}))).toBe(
            "The Playbook proposed Cast Grizzly Bears — nearest entry at distance 3, 1 supporting entry; played."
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
                trace({ proposal: null, nearestDistance: null, entries: [] })
            )
        ).toBe("The Playbook had no entry near this position.");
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
