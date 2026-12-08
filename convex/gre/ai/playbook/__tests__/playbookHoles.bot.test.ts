// The kinds gate and the census of holes (ADR 0187 Amendment III point 4,
// issue #12049): a question whose candidates are of no move kind any entry
// offered gets no proposal — even from a neighbour at distance 0 whose move
// maps exactly — and the decision record and the DecisionTrace name the
// kinds; the census counts such questions per missing kind.

import { afterEach, describe, expect, it } from "vitest";
import { searchWithTrace } from "../../../search";
import {
    setRootDecisionSink,
    type RootDecisionRecord,
} from "../../decisionTelemetry";
import { getSearchVariant, setSearchVariant } from "../../searchVariant";
import { bladePlaybookQuestions } from "../../blade/playbookHoles";
import { playbookStoreKinds } from "../contract";
import {
    formatPlaybookHoleCensus,
    playbookHoleCensus,
    playbookReadingsOfRecordLines,
} from "../holes";
import type { PlaybookEntry } from "../types";
import {
    entryProposing,
    fullPullPlaybook,
    LAND_THEN_CREATURE,
    rootMoves,
    STEERING,
    THREE_CREATURES,
} from "./playbook.fixture";

afterEach(() => setRootDecisionSink(null));

/** The Grizzly Bears entry at the board's own position (distance 0, its
 *  move mapping exactly), as judged. */
function bears(): PlaybookEntry {
    return entryProposing(THREE_CREATURES, {
        kind: "cast-spell",
        card: "Grizzly Bears",
    });
}

/** The same entry, as if every candidate it offered had been a may-pay:
 *  its vectors unchanged, so only the kinds gate can refuse it. */
function bearsAsMayPay(): PlaybookEntry {
    const entry = bears();
    return {
        ...entry,
        id: `${entry.id}-may-pay`,
        candidates: entry.candidates.map((c) => ({
            ...c,
            key: JSON.stringify({ kind: "may-pay", accept: true }),
        })),
    };
}

function consult(entries: PlaybookEntry[]) {
    const { state, botId, moves } = rootMoves(THREE_CREATURES);
    const playbook = fullPullPlaybook(entries);
    const records: RootDecisionRecord[] = [];
    setRootDecisionSink((r) => records.push(r));
    const previous = getSearchVariant();
    setSearchVariant(STEERING);
    try {
        const { trace } = searchWithTrace(
            state,
            botId,
            { iterations: 200 },
            1,
            undefined,
            undefined,
            undefined,
            playbook
        );
        return { trace, records, moves, playbook };
    } finally {
        setSearchVariant(previous);
    }
}

describe("the kinds gate, in-memory (issue #12049)", () => {
    it("control: the entry as judged proposes its move", () => {
        const { trace, records } = consult([bears()]);
        expect(trace?.playbook?.proposal).toContain("Grizzly Bears");
        expect(trace?.playbook?.uncovered).toBeUndefined();
        expect(records[0].playbook?.uncovered).toBeUndefined();
    });

    it("a store holding no kind the question offers proposes nothing and names the kinds", () => {
        const { trace, records, moves } = consult([bearsAsMayPay()]);
        const kinds = [...new Set(moves.map((m) => m.kind))].sort();
        expect(kinds).not.toContain("may-pay");
        expect(trace?.playbook).toMatchObject({
            kind: "in-memory",
            proposal: null,
            entries: [],
            uncovered: kinds,
        });
        expect(trace?.playbook?.absence).toBeUndefined();
        expect(records[0].playbook).toMatchObject({
            proposalKey: null,
            support: 0,
            uncovered: kinds,
        });
        expect(records[0].playbook?.absence).toBeUndefined();
    });

    it("the next question is read afresh: uncovered does not stick", () => {
        const playbook = fullPullPlaybook([bearsAsMayPay(), bears()]);
        const { state, botId, moves } = rootMoves(THREE_CREATURES);
        expect(
            playbook.propose({ state, seatId: botId, moves })
        ).not.toBeNull();
        expect(playbook.uncovered).toBeUndefined();
        const lone = fullPullPlaybook([bearsAsMayPay()]);
        expect(lone.propose({ state, seatId: botId, moves })).toBeNull();
        expect(lone.uncovered).toEqual(
            [...new Set(moves.map((m) => m.kind))].sort()
        );
    });
});

describe("the census of holes (issue #12049)", () => {
    it("counts each refused question once under each of its kinds, both sources", () => {
        const census = playbookHoleCensus({
            storeKinds: new Set(["pass", "cast-spell"]),
            must: [
                {
                    label: "a",
                    kinds: ["resolution-choice", "resolution-choice"],
                },
                { label: "b", kinds: ["pass", "may-pay"] },
                { label: "c", kinds: ["may-pay", "replacement-order"] },
            ],
            recorded: [
                { uncovered: ["resolution-choice"] },
                {},
                { uncovered: ["may-pay"] },
                { uncovered: ["resolution-choice"] },
            ],
        });
        expect(census.mustAsked).toBe(3);
        expect(census.mustRefused).toBe(2);
        expect(census.recordedRead).toBe(4);
        expect(census.recordedRefused).toBe(3);
        expect(census.rows).toEqual([
            {
                kind: "resolution-choice",
                must: 1,
                recorded: 2,
                mustLabels: ["a"],
            },
            { kind: "may-pay", must: 1, recorded: 1, mustLabels: ["c"] },
            {
                kind: "replacement-order",
                must: 1,
                recorded: 0,
                mustLabels: ["c"],
            },
        ]);
        expect(formatPlaybookHoleCensus(census)).toContain(
            "must tier: 2 of 3 root questions refused"
        );
    });

    it("reads the Playbook readings of decision records, refusing a line that is not JSON", () => {
        const text = [
            JSON.stringify({ mechanism: "x" }),
            JSON.stringify({ playbook: { proposalKey: null } }),
            JSON.stringify({ playbook: { uncovered: ["may-pay"] } }),
            "",
        ].join("\n");
        expect(playbookReadingsOfRecordLines("r.jsonl", text)).toEqual([
            {},
            { uncovered: ["may-pay"] },
        ]);
        expect(() => playbookReadingsOfRecordLines("r.jsonl", "{")).toThrow(
            "r.jsonl:1: not JSON"
        );
    });

    it("asks each blade entry's root question with the search's candidates", () => {
        const questions = bladePlaybookQuestions([
            THREE_CREATURES,
            LAND_THEN_CREATURE,
        ]);
        expect(questions.map((q) => q.label)).toEqual([
            THREE_CREATURES.label,
            LAND_THEN_CREATURE.label,
        ]);
        expect(questions[1].kinds).toContain("play-land");
        // A store of the Bears entry holds the three-creature kinds.
        const census = playbookHoleCensus({
            storeKinds: playbookStoreKinds([bears()]),
            must: questions,
            recorded: [],
        });
        expect(census.mustRefused).toBe(0);
    });
});
