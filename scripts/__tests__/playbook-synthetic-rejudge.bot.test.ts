// `playbook:synthetic rejudge` (issue #13799): a slice of the store's
// Synthetic Verdicts asked again, three times, by each entry's own judge —
// 3-0 on another move overwrites, 3-0 on the same move confirms, anything
// else is an Unsettled Verdict that leaves the store; never two synthetic
// entries side by side on one position.
import { describe, expect, it } from "vitest";
import { BLADE_SCENARIOS } from "../../convex/gre/ai/blade/registry";
import {
    playbookPositionIdOf,
    unsettledVerdictsOfText,
    withoutUnsettled,
} from "../../convex/gre/ai/playbook/entriesFile";
import { playbookSideOfGame } from "../../convex/gre/ai/playbook/split";
import {
    syntheticEntryOf,
    type SyntheticAnswer,
    type SyntheticPlaybookEntry,
    type SyntheticPosition,
} from "../../convex/gre/ai/playbook/synthetic";
import type { PlaybookEntry } from "../../convex/gre/ai/playbook/types";
import { verdictFromScenario } from "../../convex/gre/ai/verdicts/registrySource";
import { parseReviewFile } from "../../convex/playbookReviewFile";
import {
    formatRejudgePlan,
    formatRejudgeReport,
    guidanceIndexOf,
    overwriteRows,
    parseRejudgeArgs,
    planRejudge,
    rejudgeItems,
    selectRejudgeSlice,
    settleAnswers,
    settledStore,
    settleRejudge,
    suspectEntryIdsOf,
    unsettledOwnerSample,
    type RejudgeStoreEntry,
} from "../lib/playbook-synthetic-rejudge";
import type { SampledRow } from "../lib/playbook-synthetic";
import { sha256 } from "../lib/verdict-judge";
import type { JudgeCall, JudgeModel } from "../lib/verdict-judge-model";

const PASS_FILE = {
    path: "guidelines/pass.md",
    text: "---\ndecisionClass: pass\nstatus: approved\n---\nPASS BODY\n",
};
const GUIDANCE = guidanceIndexOf([PASS_FILE]);

const OPTIONS = {
    admittedClasses: new Set(["land-drop", "pass"]),
    catalogueVersion: "test",
    createdAt: "2026-12-21T00:00:00.000Z",
};

/** The `n`-th game id on the Playbook side. */
function playbookGame(n = 0): string {
    for (let i = 0, seen = 0; ; i++) {
        const id = `bvb:rejudge:${i}`;
        if (playbookSideOfGame(id) !== "playbook") continue;
        if (seen++ === n) return id;
    }
}

/** A real position: a land in hand on an empty board, candidates `pass` (0)
 *  and `play Forest` (1), the Bot having passed. */
function positionIn(
    gameId: string,
    deck = "mono-green-stompy"
): SyntheticPosition {
    const scenario = BLADE_SCENARIOS.find(
        (s) =>
            s.label ===
            "positive-control: plays its only land on an empty board"
    );
    if (!scenario) throw new Error("blade entry missing");
    const lowered = verdictFromScenario(scenario);
    if (!("verdict" in lowered)) throw new Error("no Verdict");
    return {
        positionId: `${gameId}#7`,
        gameId,
        seq: 7,
        gameSource: "bot-vs-bot",
        pool: "classic",
        deck,
        plan: "aggro",
        opponentDeck: "white-weenie",
        stratumClass: "pass",
        botPickIndex: 0,
        spec: lowered.verdict.spec,
        deckKnowledge: [],
        candidates: lowered.verdict.candidates,
    };
}

function rendered(position: SyntheticPosition): SampledRow {
    return {
        position,
        judge: {
            board: "BOARD",
            candidates: [
                { label: "pass", verdictIndexes: [0] },
                { label: "play Forest", verdictIndexes: [1] },
            ],
            offeredClasses: ["land-drop", "pass"],
        },
    };
}

function answerOf(
    verdictIndexes: number[],
    promptVersion = "judge-5"
): SyntheticAnswer {
    return {
        model: "claude-opus-5-5",
        effort: "high",
        promptVersion,
        textsRead: [{ name: "guidelines/pass", sha256: sha256("PASS BODY\n") }],
        reasoning: "first reading",
        factors: ["a", "b", "c"],
        verdictIndexes,
    };
}

function lowered(
    position: SyntheticPosition,
    answer: SyntheticAnswer
): SyntheticPlaybookEntry {
    const out = syntheticEntryOf(position, answer, OPTIONS);
    if (!("entry" in out)) throw new Error(out.refused);
    return out.entry;
}

/** A judge that answers the shown candidates `picks` in turn (1-based). */
function scripted(picks: number[], calls: JudgeCall[] = []): JudgeModel {
    let i = 0;
    return async (call) => {
        calls.push(call);
        const candidate = picks[i++ % picks.length];
        return {
            candidate,
            reasoning: `pass ${i}`,
            factors: ["x", "y", "z"],
            usage: { costUsd: 0.04 },
        };
    };
}

/** The store `store` with the slice re-judged by `picks`, lowered by the
 *  real lowering under prompt version `promptVersion`. */
async function rejudged(
    store: RejudgeStoreEntry[],
    rows: SampledRow[],
    picks: number[],
    promptVersion = "judge-5",
    calls: JudgeCall[] = []
) {
    const slice = selectRejudgeSlice(store, {});
    const { items, missing } = planRejudge(
        slice,
        rows,
        GUIDANCE,
        promptVersion
    );
    const answers = await rejudgeItems(items, scripted(picks, calls), {
        concurrency: 1,
    });
    const settlements = settleRejudge(items, answers);
    const lower = new Map<string, PlaybookEntry | { refused: string }>();
    for (const row of overwriteRows(settlements)) {
        const out = syntheticEntryOf(row.position, row.answer, OPTIONS);
        lower.set(
            row.position.positionId,
            "entry" in out ? out.entry : { refused: out.refused }
        );
    }
    return { items, missing, ...settledStore(store, settlements, lower) };
}

describe("settling three answers (issue #13799)", () => {
    const a = (verdictIndexes: number[]) => ({
        answer: { verdictIndexes },
    });

    it("3-0 on another move overwrites, 3-0 on the same confirms", () => {
        expect(settleAnswers([0], [a([1]), a([1]), a([1])])).toEqual({
            outcome: "overwritten",
            verdictIndexes: [1],
        });
        expect(settleAnswers([0], [a([0]), a([0]), a([0])])).toEqual({
            outcome: "confirmed",
            verdictIndexes: [0],
        });
    });

    it("2-1 either way and three different answers are Unsettled", () => {
        expect(settleAnswers([0], [a([1]), a([1]), a([0])]).outcome).toBe(
            "unsettled"
        );
        expect(settleAnswers([0], [a([0]), a([1]), a([0])]).outcome).toBe(
            "unsettled"
        );
        expect(settleAnswers([0], [a([0]), a([1]), a([2])]).outcome).toBe(
            "unsettled"
        );
    });

    it("a pass with no answer leaves the position unanswered, never settled", () => {
        expect(
            settleAnswers([0], [a([1]), a([1]), { ...a([]), error: "t" }])
                .outcome
        ).toBe("unanswered");
        expect(settleAnswers([0], [a([1]), a([1])]).outcome).toBe("unanswered");
    });
});

describe("re-judging a slice on a stubbed judge (issue #13799)", () => {
    it("asks each position three times by its own judge: model, effort, texts", async () => {
        const position = positionIn(playbookGame());
        const calls: JudgeCall[] = [];
        await rejudged(
            [lowered(position, answerOf([0]))],
            [rendered(position)],
            [1, 1, 1],
            "judge-5",
            calls
        );
        expect(calls).toHaveLength(3);
        for (const call of calls) {
            expect(call.model).toBe("claude-opus-5-5");
            expect(call.effort).toBe("high");
            expect(call.system).toContain("## guidelines/pass\nPASS BODY");
            expect(call.prompt).toContain("BOARD");
        }
    });

    it("3-0 on another move: the entry is overwritten, one synthetic entry on the position, the old answer kept beside it", async () => {
        const position = positionIn(playbookGame());
        const old = lowered(position, answerOf([0]));
        const out = await rejudged([old], [rendered(position)], [2, 2, 2]);
        const at = out.entries.filter(
            (e) => playbookPositionIdOf(e) === position.positionId
        );
        expect(at).toHaveLength(1);
        expect(at[0].rightIndexes).toEqual([1]);
        expect(at[0].source).toEqual(old.source);
        // The entry id digests the judgement's Verdict id, which holds the
        // answer: the overwritten entry is the new judgement's, the old id
        // is gone from the store file.
        expect(at[0].id).toBe(lowered(position, answerOf([1])).id);
        expect(out.entries.some((e) => e.id === old.id)).toBe(false);
        expect(out.unsettled).toEqual([]);
        expect(out.history).toEqual([
            expect.objectContaining({
                positionId: position.positionId,
                outcome: "overwritten",
                old: expect.objectContaining({
                    entryId: old.id,
                    rightIndexes: [0],
                }),
                new: expect.objectContaining({ entryId: at[0].id }),
            }),
        ]);
    });

    it("3-0 on the same move: the entry is confirmed, unchanged", async () => {
        const position = positionIn(playbookGame());
        const old = lowered(position, answerOf([0]));
        const out = await rejudged([old], [rendered(position)], [1, 1, 1]);
        expect(out.entries).toEqual([old]);
        expect(out.unsettled).toEqual([]);
    });

    it("2-1: an Unsettled Verdict — absent from the entries, listed in the set, left out of the export", async () => {
        const position = positionIn(playbookGame());
        const kept = positionIn(playbookGame(1));
        const old = lowered(position, answerOf([0]));
        const other = lowered(kept, answerOf([0]));
        const out = await rejudged(
            [old, other],
            [rendered(position)],
            [2, 2, 1]
        );
        expect(out.entries.map((e) => e.id)).toEqual([other.id]);
        expect(out.unsettled).toEqual([
            expect.objectContaining({
                positionId: position.positionId,
                entryId: old.id,
                rightIndexes: [0],
                answers: [
                    { verdictIndexes: [1], move: "play Forest" },
                    { verdictIndexes: [1], move: "play Forest" },
                    { verdictIndexes: [0], move: "pass" },
                ],
            }),
        ]);
        // The export reads the set back and leaves the position out, even
        // from a store file that still holds the old entry.
        const set = unsettledVerdictsOfText(
            out.unsettled.map((u) => JSON.stringify(u)).join("\n"),
            "unsettled.jsonl"
        );
        expect(withoutUnsettled([old, other], set).kept).toEqual([other]);
    });

    it("a re-judge under a different source leaves exactly one synthetic entry on the position", async () => {
        const position = positionIn(playbookGame());
        const older = lowered(position, answerOf([0], "judge-4"));
        const out = await rejudged([older], [rendered(position)], [2, 2, 2]);
        const at = out.entries.filter(
            (e) => playbookPositionIdOf(e) === position.positionId
        );
        expect(at).toHaveLength(1);
        expect(at[0].source.id).toBe("synthetic:claude-opus-5-5:high:judge-5");
        expect(at[0].rightIndexes).toEqual([1]);
    });

    it("a settled position keeps one synthetic entry even where two sources stood", async () => {
        const position = positionIn(playbookGame());
        const mine = lowered(position, answerOf([0]));
        const second = lowered(position, answerOf([1], "judge-4"));
        const out = await rejudged(
            [mine, second],
            [rendered(position)],
            [1, 1, 1]
        );
        expect(out.entries).toEqual([mine]);
    });

    it("an answer that does not lower leaves the store as Unsettled, with the refusal", async () => {
        const position = positionIn(playbookGame());
        const old = lowered(position, answerOf([0]));
        const out = settledStore(
            [old],
            settleRejudge(
                planRejudge([old], [rendered(position)], GUIDANCE, "judge-5")
                    .items,
                await rejudgeItems(
                    planRejudge(
                        [old],
                        [rendered(position)],
                        GUIDANCE,
                        "judge-5"
                    ).items,
                    scripted([2]),
                    { concurrency: 1 }
                )
            ),
            new Map([[position.positionId, { refused: "not admitted" }]])
        );
        expect(out.entries).toEqual([]);
        expect(out.unsettled[0]).toMatchObject({
            positionId: position.positionId,
            refused: "not admitted",
        });
    });

    it("keeps the answers already paid for: a re-run asks only the passes missing", async () => {
        const position = positionIn(playbookGame());
        const old = lowered(position, answerOf([0]));
        const { items } = planRejudge(
            [old],
            [rendered(position)],
            GUIDANCE,
            "judge-5"
        );
        const first = await rejudgeItems(items, scripted([2]), {
            concurrency: 1,
        });
        const calls: JudgeCall[] = [];
        const again = await rejudgeItems(items, scripted([1], calls), {
            concurrency: 1,
            kept: first.slice(0, 2),
        });
        expect(calls).toHaveLength(1);
        expect(again.map((a) => a.pass).sort()).toEqual([1, 2, 3]);
    });
});

describe("selecting the slice (issue #13799)", () => {
    const g0 = positionIn(playbookGame(0), "deck-a");
    const g1 = positionIn(playbookGame(1), "deck-b");
    const e0 = lowered(g0, answerOf([0]));
    const e1 = lowered(g1, answerOf([1], "judge-4"));
    const store = [e0, e1];

    it("selects by suspects file, source, texts read, Decision Class and deck", () => {
        const ids = (filters: Parameters<typeof selectRejudgeSlice>[1]) =>
            selectRejudgeSlice(store, filters).map((e) => e.id);
        const suspects = [
            JSON.stringify({ schema: 1, entryId: e0.id, confidence: 0.8 }),
            JSON.stringify({ schema: 1, entryId: e1.id, confidence: 0.2 }),
        ].join("\n");
        expect(ids({ suspects: suspectEntryIdsOf(suspects, "s") })).toEqual([
            e0.id,
            e1.id,
        ]);
        expect(
            ids({ suspects: suspectEntryIdsOf(suspects, "s", 0.5) })
        ).toEqual([e0.id]);
        expect(ids({ sources: [e1.source.id] })).toEqual([e1.id]);
        expect(ids({ textsRead: ["guidelines/pass"] })).toEqual([e0.id, e1.id]);
        expect(ids({ textsRead: ["guidelines/attack"] })).toEqual([]);
        expect(ids({ classes: ["land-drop"] })).toEqual([e1.id]);
        expect(ids({ decks: ["deck-a"] })).toEqual([e0.id]);
    });

    it("prints the slice's size per class and the estimate, and reports a position with no rendering", () => {
        const { items, missing } = planRejudge(
            store,
            [rendered(g0)],
            GUIDANCE,
            "judge-5"
        );
        expect(items.map((i) => i.entryId)).toEqual([e0.id]);
        expect(missing).toEqual([
            expect.objectContaining({
                entryId: e1.id,
                reason: expect.stringMatching(/no rendered position/),
            }),
        ]);
        const text = formatRejudgePlan(items, missing);
        expect(text).toMatch(/1 position/);
        expect(text).toMatch(/pass\s+1/);
        expect(text).toMatch(/3 answers/);
        expect(text).toMatch(/\$0\.09/);
        expect(text).toMatch(/no rendered position/);
    });

    it("reports a position whose texts are not in the guidance directory", () => {
        const { items, missing } = planRejudge(
            [e0],
            [rendered(g0)],
            guidanceIndexOf([]),
            "judge-5"
        );
        expect(items).toEqual([]);
        expect(missing[0].reason).toMatch(/guidelines\/pass/);
    });

    it("parses the flags of both steps", () => {
        expect(
            parseRejudgeArgs([
                "rejudge-plan",
                "--run",
                "/r",
                "--store",
                "/s.jsonl",
                "--from",
                "/a,/b",
                "--guidance",
                "/g",
                "--suspects",
                "/x.jsonl",
                "--min-confidence",
                "0.5",
                "--class",
                "pass,attack",
                "--deck",
                "d",
                "--source",
                "synthetic:m:high:judge-5",
                "--texts-read",
                "guidelines/pass",
            ])
        ).toMatchObject({
            command: "rejudge-plan",
            run: "/r",
            store: ["/s.jsonl"],
            from: ["/a", "/b"],
            guidance: "/g",
            suspects: "/x.jsonl",
            minConfidence: 0.5,
            classes: ["pass", "attack"],
            decks: ["d"],
            sources: ["synthetic:m:high:judge-5"],
            textsRead: ["guidelines/pass"],
        });
        expect(() => parseRejudgeArgs(["rejudge-plan", "--run", "/r"])).toThrow(
            /--store/
        );
        expect(parseRejudgeArgs(["rejudge", "--run", "/r"])).toMatchObject({
            command: "rejudge",
            sample: 75,
        });
    });
});

describe("the report and the owner's sample (issue #13799)", () => {
    it("prints flipped / confirmed / unsettled per class and deck, and the flips' largest block", async () => {
        const store: RejudgeStoreEntry[] = [];
        const rows: SampledRow[] = [];
        for (let i = 0; i < 4; i++) {
            const p = positionIn(playbookGame(i), i < 2 ? "deck-a" : "deck-b");
            store.push(lowered(p, answerOf([0])));
            rows.push(rendered(p));
        }
        // flip, flip, confirm, unsettled
        const out = await rejudged(
            store,
            rows,
            [2, 2, 2, 2, 2, 2, 1, 1, 1, 2, 1, 1]
        );
        const report = formatRejudgeReport(out.settlements, out.missing ?? []);
        expect(report).toMatch(
            /pass\s+4\s+2\s+1\s+1\s+0\s+2 of 2 pass → play-land/
        );
        expect(report).toMatch(/deck-a\s+2\s+2\s+0\s+0/);
        expect(report).toMatch(/deck-b\s+2\s+0\s+1\s+1/);
    });

    it("writes the Unsettled sample in the review file format, each with its three answers", async () => {
        const position = positionIn(playbookGame());
        const old = lowered(position, answerOf([0]));
        const out = await rejudged([old], [rendered(position)], [2, 1, 2]);
        const md = unsettledOwnerSample(out.settlements, 75, 1);
        expect(md).toMatch(/1 Unsettled Verdict/);
        expect(md).toMatch(/Answer 1\.\*\* play Forest/);
        expect(md).toMatch(/Answer 2\.\*\* pass/);
        expect(md).toMatch(/Answer 3\.\*\* play Forest/);
        const parsed = parseReviewFile(md);
        expect(parsed.positions).toHaveLength(1);
        expect(parsed.positions[0].positionId).toBe(position.positionId);
        expect(parsed.positions[0].model.verdictIndexes).toEqual([0]);
    });

    it("stratifies the sample by Decision Class and deck, at most n", async () => {
        const store: RejudgeStoreEntry[] = [];
        const rows: SampledRow[] = [];
        for (let i = 0; i < 6; i++) {
            const p = positionIn(playbookGame(i), i < 5 ? "deck-a" : "deck-b");
            store.push(lowered(p, answerOf([0])));
            rows.push(rendered(p));
        }
        const out = await rejudged(store, rows, [2, 2, 1]);
        const md = unsettledOwnerSample(out.settlements, 2, 1);
        expect(md).toMatch(/2 Unsettled Verdicts/);
        expect(md).toMatch(/pass · deck-a/);
        expect(md).toMatch(/pass · deck-b/);
    });
});
