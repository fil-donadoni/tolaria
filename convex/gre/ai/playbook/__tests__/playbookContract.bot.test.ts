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
    playbookJsonLines,
    playbookPolicyScores,
    playbookReferenceAnswer,
    playbookRequestOf,
    type PlaybookContractFixture,
} from "../contract";
import { playbookEntryOf } from "../entry";
import {
    PLAYBOOK_POLICY_CURVE_FORMAT,
    PLAYBOOK_POLICY_FORMAT_VERSION,
    PLAYBOOK_POLICY_MODEL_FORMAT,
    playbookPolicyOfStore,
    playbookPolicyStoreOf,
    type PlaybookPolicyCurveFile,
    type PlaybookPolicyModelFile,
} from "../policyStore";
import { MUST_TIER_SOURCE } from "../mustTier";
import { mustVariantVerdictIdOf } from "../split";
import { sha256Hex } from "../../verdicts/sha256";
import type {
    NamedVector,
    PlaybookEntry,
    PlaybookGame,
    PlaybookSource,
} from "../types";
import { positionNamed } from "../../blade/__tests__/mechanismBoards.helper";
import type { BladeScenario } from "../../blade/types";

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

/** The fixture is shared with the private service, so its positions stay as
 *  they were written: the land drop is asked before combat, where the `must`
 *  entry now asks it after. */
function fixturePosition(label: string): BladeScenario {
    const scenario = positionNamed(label);
    if (label !== QUERY_LABEL) return scenario;
    return {
        ...scenario,
        spec: { ...scenario.spec, phase: "PRECOMBAT_MAIN" },
    };
}

function entryOfLabel(
    label: string,
    options: {
        source?: PlaybookSource;
        game?: PlaybookGame;
        variant?: string;
    } = {}
): PlaybookEntry {
    const lowered = verdictFromScenario(fixturePosition(label));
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

/** The fixture's Policy (contract 7): a model file in the export's format
 *  (`tolaria-playbook/experiments/policy`, issue #13807) with three
 *  invented trees over three of the fixture's columns — one split on a
 *  candidate's change; one `Zero` split on the position after it whose
 *  default sends a zero RIGHT although zero is below its threshold, with a
 *  second split under it on the position; one tree that is a single leaf —
 *  and leaf values that are not dyadic, so the sum's order shows in its last
 *  bit. Named by the fixture's own store. */
const POLICY_COLUMNS = [
    "cards.battlefield.self",
    "cards.hand.self",
    "life.self",
];

function fixturePolicyModel(
    entries: readonly PlaybookEntry[]
): PlaybookPolicyModelFile {
    const n = POLICY_COLUMNS.length;
    const position = (c: number) => c;
    const candidate = (c: number) => n + c;
    const change = (c: number) => 2 * n + c;
    return {
        format: PLAYBOOK_POLICY_MODEL_FORMAT,
        version: PLAYBOOK_POLICY_FORMAT_VERSION,
        inputs: {
            families: ["position", "candidate", "change"],
            columns: POLICY_COLUMNS,
            identity: [],
            width: 3 * n,
        },
        store: playbookPolicyStoreOf(entries),
        trees: [
            {
                split_feature: [change(0)],
                threshold: [0.5],
                default_left: [true],
                missing_type: ["None"],
                left: [-1],
                right: [-2],
                leaf_value: [-0.1, 0.7],
            },
            {
                split_feature: [candidate(1), position(2)],
                threshold: [1.5, 10.5],
                default_left: [false, false],
                missing_type: ["Zero", "None"],
                left: [-1, -2],
                right: [1, -3],
                leaf_value: [0.2, -0.3, 0.1],
            },
            {
                split_feature: [],
                threshold: [],
                default_left: [],
                missing_type: [],
                left: [],
                right: [],
                leaf_value: [0.07],
            },
        ],
    };
}

/** The margin curve the export writes beside the model, naming it by the
 *  SHA-256 of its line as this fixture writes it. */
function fixturePolicyCurve(
    model: PlaybookPolicyModelFile
): PlaybookPolicyCurveFile {
    return {
        format: PLAYBOOK_POLICY_CURVE_FORMAT,
        version: PLAYBOOK_POLICY_FORMAT_VERSION,
        store: model.store,
        modelSha256: sha256Hex(playbookJsonLines([model])),
        curve: { intercept: -0.5, slope: 1.25, candidatesSlope: -0.75 },
    };
}

function buildFixture(): PlaybookContractFixture & {
    calibration: PlaybookCalibration;
    policyModel: PlaybookPolicyModelFile;
    policyCurve: PlaybookPolicyCurveFile;
} {
    const entries = fixtureEntries();
    const calibration = fixtureCalibration(entries);
    const curve = playbookCurveOfStore(calibration, entries);
    const policyModel = fixturePolicyModel(entries);
    const policyCurve = fixturePolicyCurve(policyModel);
    const held = playbookPolicyOfStore(policyModel, policyCurve, entries);
    if (!("policy" in held)) throw new Error(`policy: ${held.refused}`);
    const questions = [entries[0], entryOfLabel(UNCOVERED_LABEL)].map(
        (asked) => {
            const request = requestOfEntry(asked);
            return {
                request,
                answer: playbookReferenceAnswer(
                    request,
                    entries,
                    curve,
                    held.policy
                ),
            };
        }
    );
    return { entries, calibration, policyModel, policyCurve, questions };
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
        // name, beside the byte-for-byte fixture.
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

describe("the fixture's Policy (contract 7, issue #13808)", () => {
    it("scores every candidate of the first question with the trees and proposes the top one", () => {
        const {
            questions: [{ answer }],
        } = buildFixture();
        expect(answer.policy).not.toBeNull();
        const policy = answer.policy!;
        expect(policy.scores).toHaveLength(answer.candidates.length);
        // Pass leaves the land in hand and the battlefield unchanged; the
        // land drop empties the hand and moves the battlefield.
        expect(policy.scores[1]).toBeGreaterThan(policy.scores[0]);
        expect(policy.proposal).toBe(1);
        expect(policy.curve).toEqual({
            intercept: -0.5,
            slope: 1.25,
            candidatesSlope: -0.75,
        });
    });

    it("a score is the trees' leaves summed in order from 0, each row built as the fit built it", () => {
        // By hand, the export's evaluator (`policy/trees.py`): the land drop
        // moves the battlefield by 1 (0.7); it empties the hand, and a zero
        // at the Zero split takes its default, right, though 0 <= 1.5, to
        // the life split: 20 > 10.5 (0.1); the single leaf adds 0.07.
        const { policyModel, entries, questions } = buildFixture();
        const held = playbookPolicyOfStore(
            policyModel,
            fixturePolicyCurve(policyModel),
            entries
        );
        if (!("policy" in held)) throw new Error(held.refused);
        const { request } = questions[0];
        const scores = playbookPolicyScores(
            held.policy,
            request.position,
            request.candidates
        );
        expect(scores[1]).toBe(0 + 0.7 + 0.1 + 0.07);
        // Summed in another order, the last bit differs: the order is part
        // of the contract.
        expect(scores[1]).not.toBe(0.7 + (0.1 + 0.07));
        // Pass: battlefield unchanged (-0.1), hand 1 <= 1.5 (0.2).
        expect(scores[0]).toBe(0 + -0.1 + 0.2 + 0.07);
        // A count equal to a threshold goes left: at threshold 1, the land
        // drop's change of 1 reads the left leaf.
        const atThreshold = structuredClone(
            held.policy.trees
        ) as typeof held.policy.trees;
        (atThreshold[0] as { threshold: number[] }).threshold[0] = 1;
        expect(
            playbookPolicyScores(
                { ...held.policy, trees: atThreshold },
                request.position,
                request.candidates
            )[1]
        ).toBe(0 + -0.1 + 0.1 + 0.07);
    });

    it("the uncovered question carries no Policy reading: the store never judged its kind", () => {
        const {
            questions: [, { answer }],
        } = buildFixture();
        expect(answer.uncovered).toEqual(["may-pay"]);
        expect(answer.policy).toBeNull();
    });

    it("a Policy fitted on another store, or under other catalogues, is not held", () => {
        const { entries, policyModel } = buildFixture();
        const curve = fixturePolicyCurve(policyModel);
        expect(
            playbookPolicyOfStore(policyModel, curve, entries.slice(1))
        ).toEqual({ refused: expect.stringMatching(/another store/) });
        // As many entries, the same catalogues, one id another: the digest
        // alone tells the stores apart.
        const renamed = entries.map((e, i) =>
            i === 0 ? { ...e, id: `${e.id}-other` } : e
        );
        expect(playbookPolicyOfStore(policyModel, curve, renamed)).toEqual({
            refused: expect.stringMatching(/another store/),
        });
        const otherCatalogue = entries.map((e) => ({
            ...e,
            catalogueVersion: "other",
        }));
        expect(
            playbookPolicyOfStore(policyModel, curve, otherCatalogue)
        ).toEqual({ refused: expect.stringMatching(/another store/) });
        expect(
            playbookPolicyOfStore(
                policyModel,
                { ...curve, store: playbookPolicyStoreOf(entries.slice(1)) },
                entries
            )
        ).toEqual({ refused: expect.stringMatching(/curve/) });
    });

    it("a model this build cannot score is not held, naming why", () => {
        const { entries, policyModel } = buildFixture();
        const curve = fixturePolicyCurve(policyModel);
        const refused = (model: PlaybookPolicyModelFile) => {
            const held = playbookPolicyOfStore(model, curve, entries);
            return "refused" in held ? held.refused : "held";
        };
        expect(
            refused({
                ...policyModel,
                inputs: { ...policyModel.inputs, identity: ["deck.cards"] },
            })
        ).toMatch(/identity/);
        expect(refused({ ...policyModel, version: 2 as 1 })).toMatch(/version/);
        const loop = structuredClone(policyModel);
        loop.trees[1].right[1] = 0;
        expect(refused(loop)).toMatch(/tree 1/);
        const wide = structuredClone(policyModel);
        wide.trees[0].split_feature[0] = 9;
        expect(refused(wide)).toMatch(/tree 0/);
    });

    it("candidates of one vector score alike, and the proposal is the lowest of them", () => {
        const { entries, policyModel } = buildFixture();
        const held = playbookPolicyOfStore(
            policyModel,
            fixturePolicyCurve(policyModel),
            entries
        );
        if (!("policy" in held)) throw new Error(held.refused);
        const { position, candidates } = entries[0].vectors;
        const answer = playbookReferenceAnswer(
            playbookRequestOf(
                position,
                [candidates[0], candidates[1], candidates[1]],
                K,
                ["pass", "play-land", "play-land"]
            ),
            entries,
            null,
            held.policy
        );
        expect(answer.policy?.scores[1]).toBe(answer.policy?.scores[2]);
        expect(answer.policy?.proposal).toBe(1);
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
