// The contract between Tolaria and the Playbook service (ADR 0187): one
// fixture, `playbook-contract.jsonl` beside the module, that the private
// repository copies and tests its answer against. Here, Tolaria's side: the
// entries and the request are rebuilt from real registry Verdicts and must
// reproduce the committed text byte for byte, answer included.
//
// A deliberate change to the columns, the entry or the request rewrites it:
//   PLAYBOOK_CONTRACT_WRITE=1 bunx vitest run <this file>
// and the private repository copies the new file.

import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { BLADE_SCENARIOS } from "../../blade/registry";
import { verdictFromScenario } from "../../verdicts/registrySource";
import {
    calibratedProposalOfAnswer,
    fitPlaybookCalibration,
    playbookCurveOfStore,
    type PlaybookCalibration,
} from "../calibration";
import {
    changeCosineDistance,
    moveKindOfKey,
    namedL1,
    playbookContractText,
    playbookEntryUnit,
    playbookReferenceAnswer,
    playbookRequestOf,
    type PlaybookContractFixture,
} from "../contract";
import { playbookEntryOf } from "../entry";
import { MUST_TIER_SOURCE } from "../mustTier";
import { mustVariantVerdictIdOf } from "../split";
import type {
    NamedVector,
    PlaybookEntry,
    PlaybookGame,
    PlaybookSource,
} from "../types";

const FIXTURE_PATH = fileURLToPath(
    new URL("../playbook-contract.jsonl", import.meta.url)
);

/** The position asked about: a land in hand on an empty board. */
const QUERY_LABEL = "positive-control: plays its only land on an empty board";

/** The other judged positions the service holds: a nearby land drop where
 *  passing is also right, and a far-away attack — so the fixture reads the k
 *  cutoff, a neighbour with two right moves, and the mapping of a stored
 *  move onto today's candidates by after-state. The attack faces a
 *  blocker, so its distance lives in board columns, not in the op columns
 *  a card's rewrite can drop (issue #13258). */
const NEARBY_LABEL =
    "bounce land: Simic Growth Chamber is never played as the only land";
const FAR_LABEL = "attack: Ragavan stays home from the blocker that eats it";

/** The game the nearby land drop is written in, twice. */
const FIXTURE_GAME = { gameId: "contract-fixture-game" };

/** A question at a decision kind no fixture entry offered (a may-pay):
 *  answered "uncovered", with no entry read (contract 4, issue #12049). */
const UNCOVERED_LABEL =
    "provoke: drags a tapped small creature into a block that kills it";

const K = 2;

/** A constant, so the fixture does not move with every catalogue rebuild. */
const CATALOGUE_VERSION = "contract-fixture";

function entryOfLabel(
    label: string,
    options: {
        source?: PlaybookSource;
        game?: PlaybookGame;
        variant?: string;
    } = {}
): PlaybookEntry {
    const scenario = BLADE_SCENARIOS.find((s) => s.label === label);
    if (!scenario) throw new Error(`no blade entry "${label}"`);
    const lowered = verdictFromScenario(scenario);
    if (!("verdict" in lowered))
        throw new Error(`"${label}" yields no Verdict`);
    const verdict =
        options.variant === undefined
            ? lowered.verdict
            : {
                  ...lowered.verdict,
                  id: mustVariantVerdictIdOf(
                      lowered.verdict.id,
                      options.variant
                  ),
              };
    const out = playbookEntryOf(verdict, {
        source: options.source ?? { id: "owner", kind: "owner" },
        catalogueVersion: CATALOGUE_VERSION,
        ...(options.game ? { game: options.game } : {}),
    });
    if (!("entry" in out)) throw new Error(`"${label}": ${out.refused}`);
    return out.entry;
}

/** The entries the service holds. The asked decision is written twice as
 *  one `must` position (itself and a variant), and the nearby land drop
 *  twice in one game: four entries nearer than the attack, in two units
 *  (contract 6, issue #12172). Read by entry, k = 2 would hold the two
 *  writings of the asked decision and nothing else. */
function fixtureEntries(): PlaybookEntry[] {
    return [
        entryOfLabel(QUERY_LABEL, { source: MUST_TIER_SOURCE }),
        entryOfLabel(QUERY_LABEL, {
            source: MUST_TIER_SOURCE,
            variant: "life",
        }),
        entryOfLabel(NEARBY_LABEL, { game: FIXTURE_GAME }),
        entryOfLabel(NEARBY_LABEL, {
            source: { id: "designated", kind: "designated-player" },
            game: FIXTURE_GAME,
        }),
        entryOfLabel(FAR_LABEL),
    ];
}

/** The request an entry's own decision asks. */
function requestOfEntry(entry: PlaybookEntry) {
    return playbookRequestOf(
        entry.vectors.position,
        entry.vectors.candidates,
        K,
        entry.candidates.map((c) => moveKindOfKey(c.key) ?? "")
    );
}

/** The fixture's curve (contract 5): the calibration file the export writes
 *  for these entries — their digest, their catalogue, the counts of the
 *  leave-one-out — with coefficients set so the first question's proposal
 *  pulls more than nothing (three entries fit no rising curve). The
 *  service stores it with the entries and serves it as `curve`. */
function fixtureCalibration(
    entries: readonly PlaybookEntry[]
): PlaybookCalibration {
    return {
        ...fitPlaybookCalibration(entries, K).calibration,
        intercept: 0.5,
        slope: 0.75,
        candidatesSlope: -0.25,
    };
}

function buildFixture(): PlaybookContractFixture & {
    calibration: PlaybookCalibration;
} {
    const entries = fixtureEntries();
    const calibration = fixtureCalibration(entries);
    const curve = playbookCurveOfStore(calibration, entries);
    const questions = [entries[0], entryOfLabel(UNCOVERED_LABEL)].map(
        (asked) => {
            const request = requestOfEntry(asked);
            return {
                request,
                answer: playbookReferenceAnswer(request, entries, curve),
            };
        }
    );
    return { entries, calibration, questions };
}

const ENV: Record<string, string | undefined> =
    (globalThis as { process?: { env?: Record<string, string | undefined> } })
        .process?.env ?? {};

describe("playbook contract fixture (ADR 0187)", () => {
    it("Tolaria's side reproduces the committed request, entries and answer byte for byte", () => {
        const text = playbookContractText(buildFixture());
        if (ENV.PLAYBOOK_CONTRACT_WRITE === "1") {
            writeFileSync(FIXTURE_PATH, text);
        }
        expect(text).toBe(readFileSync(FIXTURE_PATH, "utf8"));
    });

    it("the far attack sits strictly farther from the asked position than the nearby land drop (issue #13258)", () => {
        // The answer's k cutoff reads only when the far entry loses to the
        // nearby game on distance itself, not on the id tie-break: a card
        // change that shrinks the far entry's vector (issue #13258: Dash
        // turned static, Ragavan lost three op columns) must red here, by
        // name, before the byte-for-byte fixture does.
        const entries = fixtureEntries();
        const asked = entries[0].vectors.position;
        const nearby = namedL1(asked, entries[2].vectors.position);
        const far = namedL1(asked, entries[4].vectors.position);
        expect(far).toBeGreaterThan(nearby);
    });

    it("the fixture's answer proposes the land drop, out of the two nearest units (contract 6)", () => {
        const {
            questions: [{ answer }],
            entries,
        } = buildFixture();
        expect(entries.map(playbookEntryUnit)).toEqual([
            `must:registry:${QUERY_LABEL}`,
            `must:registry:${QUERY_LABEL}`,
            "game:contract-fixture-game",
            "game:contract-fixture-game",
            `entry:${entries[4].id}`,
        ]);
        // Each unit is read once, by its nearest entry, ties to the lower
        // id: one writing of the asked decision (distance 0) and one of the
        // Simic Growth Chamber game (whose two right moves both map).
        // Ragavan is cut by k.
        const lower = (a: PlaybookEntry, b: PlaybookEntry) =>
            a.id < b.id ? a.id : b.id;
        const supporting = new Set(
            answer.candidates.flatMap((c) => c.support.map((s) => s.entryId))
        );
        expect(supporting).toEqual(
            new Set([
                lower(entries[0], entries[1]),
                lower(entries[2], entries[3]),
            ])
        );
        expect(answer.candidates.map((c) => c.support.length)).toEqual([1, 2]);
        expect(answer.proposal).toBe(1);
        expect(answer.uncovered).toBeNull();
    });

    it("the fixture's second question, a may-pay, is uncovered: no entry read, no proposal", () => {
        const {
            questions: [, { request, answer }],
        } = buildFixture();
        expect([...new Set(request.kinds)]).toEqual(["may-pay"]);
        expect(answer.uncovered).toEqual(["may-pay"]);
        expect(answer.proposal).toBeNull();
        expect(answer.confidence).toBeNull();
        expect(answer.candidates.every((c) => c.support.length === 0)).toBe(
            true
        );
    });

    it("both answers carry the curve fitted on the fixture's own entries (contract 5)", () => {
        const { entries, calibration, questions } = buildFixture();
        const curve = playbookCurveOfStore(calibration, entries);
        expect(curve).toEqual({
            k: K,
            intercept: 0.5,
            slope: 0.75,
            candidatesSlope: -0.25,
        });
        for (const { answer } of questions) expect(answer.curve).toEqual(curve);
        // The first question's proposal pulls: what the remote side reads
        // off the served curve, the in-memory side reads off the same one.
        expect(
            calibratedProposalOfAnswer(questions[0].answer)?.pull
        ).toBeGreaterThan(0);
        // A curve fitted on another store is not served.
        expect(playbookCurveOfStore(calibration, entries.slice(1))).toBeNull();
    });
});

describe("playbook reference answer — the kinds gate (issue #12049)", () => {
    const v = (...rows: [string, number][]): NamedVector => rows;
    const stored = {
        id: "e1",
        rightIndexes: [1],
        source: { id: "owner", kind: "owner" },
        candidates: [
            { description: "pass", key: JSON.stringify({ kind: "pass" }) },
            {
                description: "cast",
                key: JSON.stringify({
                    kind: "cast-spell",
                    cardInstanceId: "1",
                }),
            },
        ],
        // The right move's class would name the answer: never read.
        decisionClass: "may-pay",
        vectors: {
            position: v(["a", 1]),
            candidates: [v(["a", 1]), v(["a", 1], ["b", 1])],
        },
    } as unknown as PlaybookEntry;

    it("a question at a kind no entry offered is answered nothing, naming its kinds", () => {
        // A neighbour at distance 0 whose right move points exactly where
        // candidate 1 does: without the gate, candidate 1 is proposed.
        const request = playbookRequestOf(
            v(["a", 1]),
            [v(["a", 1]), v(["a", 1], ["b", 1])],
            1,
            ["resolution-choice", "resolution-choice"]
        );
        const answer = playbookReferenceAnswer(request, [stored]);
        expect(answer.uncovered).toEqual(["resolution-choice"]);
        expect(answer.proposal).toBeNull();
        expect(answer.candidates.map((c) => c.support)).toEqual([[], []]);
    });

    it("one kind the store offered is enough, pass included", () => {
        const request = playbookRequestOf(
            v(["a", 1]),
            [v(["a", 1]), v(["a", 1], ["b", 1])],
            1,
            ["pass", "may-pay"]
        );
        const answer = playbookReferenceAnswer(request, [stored]);
        expect(answer.uncovered).toBeNull();
        expect(answer.proposal).toBe(1);
    });

    it("kinds are read off the entries' candidates, never off their Decision Class", () => {
        const request = playbookRequestOf(v(["a", 1]), [v(["a", 2])], 1, [
            "may-pay",
        ]);
        expect(playbookReferenceAnswer(request, [stored]).uncovered).toEqual([
            "may-pay",
        ]);
    });

    it("refuses a request whose kinds do not match its candidates", () => {
        expect(() => playbookRequestOf(v(), [v(), v()], 1, ["pass"])).toThrow(
            /1 kinds for 2 candidates/
        );
    });
});

describe("playbook reference answer — after-states, never move names", () => {
    const v = (...rows: [string, number][]): NamedVector => rows;
    const entry = (
        id: string,
        position: NamedVector,
        candidates: NamedVector[],
        rightIndexes: number[]
    ): PlaybookEntry =>
        ({
            id,
            rightIndexes,
            source: { id: "owner", kind: "owner" },
            candidates: candidates.map(() => ({ key: CAST })),
            vectors: { position, candidates },
        }) as unknown as PlaybookEntry;
    // Every candidate here is a cast: the kinds gate always passes.
    const CAST = JSON.stringify({ kind: "cast-spell" });
    const ask = (position: NamedVector, candidates: NamedVector[], k: number) =>
        playbookRequestOf(
            position,
            candidates,
            k,
            candidates.map(() => "cast-spell")
        );

    it("maps a stored right move onto the request candidate that makes the same change", () => {
        // Stored: from {a:1}, the right move adds a `b`. Asked: from {a:2},
        // candidate 0 adds a `c`, candidate 1 adds a `b` — the order the
        // service is asked in is not the order the entry was stored in.
        const stored = entry(
            "e1",
            v(["a", 1]),
            [v(["a", 1], ["b", 1]), v(["a", 1], ["c", 1])],
            [0]
        );
        const request = ask(
            v(["a", 2]),
            [v(["a", 2], ["c", 1]), v(["a", 2], ["b", 1])],
            1
        );
        const answer = playbookReferenceAnswer(request, [stored]);
        expect(answer.proposal).toBe(1);
        expect(answer.candidates[1].support).toEqual([
            {
                entryId: "e1",
                source: { id: "owner", kind: "owner" },
                distance: 1,
                moveDistance: 0,
            },
        ]);
        expect(answer.candidates[0].support).toEqual([]);
    });

    it("reads only the k nearest entries, ties by id", () => {
        const near = entry("e-near", v(["a", 1]), [v(["a", 1], ["b", 1])], [0]);
        const far = entry("e-far", v(["a", 9]), [v(["a", 9], ["c", 1])], [0]);
        const request = ask(
            v(["a", 1]),
            [v(["a", 1], ["c", 1]), v(["a", 1], ["b", 1])],
            1
        );
        const answer = playbookReferenceAnswer(request, [far, near]);
        expect(answer.proposal).toBe(1);
        expect(answer.candidates[0].support).toEqual([]);
    });

    it("maps a stored move by its direction, never to the empty change because it is small", () => {
        // Stored: the right move adds a `b` and three `x`. Asked: pass (no
        // change) or a move adding a `b` and three `y`. In L1 the pass is
        // nearer (4 against 6); by direction the move is (cosine 0.9 < 2).
        const stored = entry(
            "e1",
            v(["a", 1]),
            [v(["a", 1]), v(["a", 1], ["b", 1], ["x", 3])],
            [1]
        );
        const request = ask(
            v(["a", 1]),
            [v(["a", 1]), v(["a", 1], ["b", 1], ["y", 3])],
            1
        );
        const answer = playbookReferenceAnswer(request, [stored]);
        expect(answer.proposal).toBe(1);
        expect(answer.candidates[1].support[0].moveDistance).toBe(0.9);
        expect(answer.candidates[0].support).toEqual([]);
    });

    it("an entry at distance 0 outvotes two farther ones (1 / (1 + distance))", () => {
        // Asked its own position, the stored copy (distance 0, vote 1) beats
        // two entries at distance 5 (votes 1/6 each) that support the other
        // candidate — counting heads would propose theirs.
        const self = entry(
            "e-self",
            v(["a", 1]),
            [v(["a", 1], ["c", 1]), v(["a", 1], ["b", 1])],
            [1]
        );
        const farOne = entry(
            "e-far-1",
            v(["a", 6]),
            [v(["a", 6], ["c", 1])],
            [0]
        );
        const farTwo = entry(
            "e-far-2",
            v(["a", 6]),
            [v(["a", 6], ["c", 1])],
            [0]
        );
        const request = ask(
            v(["a", 1]),
            [v(["a", 1], ["c", 1]), v(["a", 1], ["b", 1])],
            3
        );
        const answer = playbookReferenceAnswer(request, [farOne, farTwo, self]);
        expect(answer.candidates.map((c) => c.support.length)).toEqual([2, 1]);
        expect(answer.proposal).toBe(1);
    });

    it("changeCosineDistance: same direction 0, opposite 2, empty only near empty", () => {
        expect(changeCosineDistance(v(["b", 1]), v(["b", 3]))).toBe(0);
        expect(changeCosineDistance(v(["b", 1]), v(["b", -1]))).toBe(2);
        expect(changeCosineDistance(v(["b", 1]), v(["c", 1]))).toBe(1);
        expect(changeCosineDistance(v(), v())).toBe(0);
        expect(changeCosineDistance(v(), v(["b", 1]))).toBe(2);
        // The service's own test pins the same bits (contract 2).
        expect(
            changeCosineDistance(
                v(["b", 1], ["c", 1], ["d", 1]),
                v(["b", 2], ["c", 1], ["e", 1])
            )
        ).toBe(0.2928932188134524);
    });

    it("proposes nothing with no entry", () => {
        const request = ask(v(["a", 1]), [v(["a", 2])], 3);
        expect(playbookReferenceAnswer(request, []).proposal).toBeNull();
    });
});
