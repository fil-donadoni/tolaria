// The Judge instrument's model half (issue #11332, ADR 0187), on a stubbed
// model: no test here — nor anywhere — reaches `claudeCliModel`. The
// arithmetic is pinned against the Judge gate's own tables
// (`docs/research/judge-gate-language-model-vs-brain.md` § Exam agreement):
// the same tallies in, the same class verdicts out.
import { describe, expect, it } from "vitest";
import {
    JUDGE_PROMPT_VERSION,
    type JudgePosition,
    type JudgePositionsFile,
} from "../../convex/gre/ai/verdicts/judgePosition";
import {
    BASELINE_ARM,
    admitClasses,
    agreementByClass,
    brainByClass,
    checkGuidanceNames,
    formatJudgeReport,
    guidanceBody,
    mapTextFigures,
    parseGuidanceMapFile,
    restrictToMap,
    runJudge,
    sha256,
    type BrainRow,
    type GuidanceMap,
    type JudgeAnswer,
} from "../lib/verdict-judge";
import {
    claudeJudgeArgs,
    parseClaudeEnvelope,
    type JudgeCall,
    type JudgeModel,
} from "../lib/verdict-judge-model";
import { parseJudgeArgs } from "../lib/verdict-judge-args";

/** The Judge gate's exam: per class, n Verdicts, the Brain's agreeing seeds
 *  (5 per Verdict), Opus's agreeing answers over 3 passes, Fable's over 1. */
const GATE = [
    { cls: "activate", n: 10, brain: 15, opus: 19, fable: 7 },
    { cls: "cast", n: 24, brain: 63, opus: 46, fable: 16 },
    { cls: "declare-attackers", n: 14, brain: 45, opus: 32, fable: 13 },
    { cls: "declare-blockers", n: 6, brain: 15, opus: 10, fable: 3 },
    { cls: "land-drop", n: 26, brain: 62, opus: 65, fable: 23 },
    { cls: "optional-payment", n: 2, brain: 5, opus: 3, fable: 1 },
    { cls: "pass", n: 27, brain: 87, opus: 62, fable: 20 },
    { cls: "resolution-choice", n: 2, brain: 3, opus: 0, fable: 0 },
];

function position(id: string, cls: string): JudgePosition {
    return {
        verdictId: id,
        decisionClass: cls,
        indifferent: false,
        board: `board of ${id}`,
        candidates: [
            { label: "the player's move", verdictIndexes: [0], agrees: true },
            { label: "another move", verdictIndexes: [1], agrees: false },
        ],
    };
}

function gatePositions(): JudgePositionsFile {
    return {
        promptVersion: JUDGE_PROMPT_VERSION,
        builtAt: "test",
        positions: GATE.flatMap((g) =>
            Array.from({ length: g.n }, (_, k) =>
                position(`${g.cls}:${k}`, g.cls)
            )
        ),
        errors: [],
    };
}

/** The Brain's rows: `agreed` seeds of 5 spread over the class's Verdicts. */
function gateBrainRows(): BrainRow[] {
    return GATE.flatMap((g) => {
        let left = g.brain;
        return Array.from({ length: g.n }, (_, k) => {
            const agreed = Math.min(5, left);
            left -= agreed;
            return {
                verdictId: `${g.cls}:${k}`,
                class: g.cls,
                agreed,
                seeds: 5,
            };
        });
    });
}

/** A model that agrees on exactly `target[cls]` of a class's answers, the
 *  answers read in (Verdict, pass) order — whatever order the calls run in. */
function scriptedModel(
    target: Record<string, number>,
    passes: number
): { model: JudgeModel; calls: JudgeCall[] } {
    const calls: JudgeCall[] = [];
    const seenPass = new Map<string, number>();
    const model: JudgeModel = async (call) => {
        calls.push(call);
        const id = /board of (\S+)/.exec(call.prompt)![1];
        const [cls, k] = id.split(":");
        const pass = (seenPass.get(id) ?? 0) + 1;
        seenPass.set(id, pass);
        const slot = Number(k) * passes + (pass - 1);
        return {
            candidate: slot < target[cls] ? 1 : 2,
            reasoning: `reasoning for ${id}`,
            factors: ["a", "b", "c"],
        };
    };
    return { model, calls };
}

const OPTIONS = {
    model: "stub-model",
    effort: "high",
    guidance: [],
    concurrency: 3,
};

describe("verdicts:judge — the Judge gate's arithmetic on a stubbed model", () => {
    it("reproduces Opus's exam agreement over three passes, and its admissions", async () => {
        const file = gatePositions();
        const { model } = scriptedModel(
            Object.fromEntries(GATE.map((g) => [g.cls, g.opus])),
            3
        );
        const answers = await runJudge(file, model, { ...OPTIONS, passes: 3 });
        const { byClass, all } = agreementByClass(answers);
        expect(all).toEqual({ agreed: 237, n: 333 });
        expect(byClass.cast).toEqual({ agreed: 46, n: 72 });
        expect(byClass.pass).toEqual({ agreed: 62, n: 81 });

        const brain = brainByClass(
            gateBrainRows(),
            new Set(file.positions.map((p) => p.verdictId))
        );
        expect(brain.cast).toEqual({ agreed: 63, n: 120 });
        const admissions = admitClasses(
            byClass,
            Object.fromEntries(GATE.map((g) => [g.cls, g.n])),
            brain
        );
        expect(
            Object.fromEntries(
                admissions.map((a) => [a.decisionClass, a.verdict])
            )
        ).toEqual({
            activate: "PASS",
            cast: "PASS",
            "declare-attackers": "PASS",
            "declare-blockers": "ineligible",
            "land-drop": "PASS",
            "optional-payment": "ineligible",
            pass: "PASS",
            "resolution-choice": "ineligible",
        });
        const cast = admissions.find((a) => a.decisionClass === "cast")!;
        expect(cast.marginPoints).toBeCloseTo(100 * (46 / 72 - 63 / 120), 6);
    });

    it("fails Fable on `pass` at +9.6 points, under the ten-point margin", async () => {
        const file = gatePositions();
        const { model } = scriptedModel(
            Object.fromEntries(GATE.map((g) => [g.cls, g.fable])),
            1
        );
        const answers = await runJudge(file, model, { ...OPTIONS, passes: 1 });
        const { byClass, all } = agreementByClass(answers);
        expect(all).toEqual({ agreed: 83, n: 111 });
        const admissions = admitClasses(
            byClass,
            Object.fromEntries(GATE.map((g) => [g.cls, g.n])),
            brainByClass(
                gateBrainRows(),
                new Set(file.positions.map((p) => p.verdictId))
            )
        );
        const pass = admissions.find((a) => a.decisionClass === "pass")!;
        expect(pass.verdict).toBe("fail");
        expect(pass.marginPoints).toBeCloseTo(9.6, 1);
        expect(
            admissions
                .filter((a) => a.verdict === "PASS")
                .map((a) => a.decisionClass)
        ).toEqual(["activate", "cast", "declare-attackers", "land-drop"]);
    });

    it("passes a class at exactly ten points and fails it just under", () => {
        const verdicts = { cast: 10 };
        const brain = { cast: { agreed: 25, n: 50 } };
        expect(
            admitClasses({ cast: { agreed: 6, n: 10 } }, verdicts, brain)[0]
                .verdict
        ).toBe("PASS");
        expect(
            admitClasses({ cast: { agreed: 59, n: 100 } }, verdicts, brain)[0]
                .verdict
        ).toBe("fail");
        expect(
            admitClasses({ cast: { agreed: 6, n: 10 } }, verdicts, undefined)[0]
                .verdict
        ).toBe("no comparator");
    });
});

describe("verdicts:judge — what every answer records", () => {
    it("keeps the move, the reasoning and the match, with model, effort, prompt version and texts read", async () => {
        const file = gatePositions();
        file.positions = file.positions.slice(0, 2);
        const guideline = { name: "land-drop-guideline", text: "Play a land." };
        const { model, calls } = scriptedModel({ activate: 1 }, 1);
        const answers = await runJudge(file, model, {
            ...OPTIONS,
            passes: 1,
            guidance: [guideline],
        });
        expect(answers).toHaveLength(4);
        const first = answers[0];
        expect(first).toMatchObject({
            verdictId: "activate:0",
            arm: BASELINE_ARM,
            pass: 1,
            model: "stub-model",
            effort: "high",
            promptVersion: JUDGE_PROMPT_VERSION,
            textsRead: [],
            pick: 1,
            move: "the player's move",
            reasoning: "reasoning for activate:0",
            agrees: true,
        });
        const withText = answers.filter((a) => a.arm === guideline.name);
        expect(withText).toHaveLength(2);
        for (const a of withText) {
            expect(a.textsRead).toEqual([
                { name: guideline.name, sha256: sha256(guideline.text) },
            ]);
        }
        // The text reaches the model only on its own arm.
        const read = calls.filter((c) => c.system.includes("Play a land."));
        expect(read).toHaveLength(2);
        // The model never sees which candidate agrees.
        expect(calls.every((c) => !c.prompt.includes("agrees"))).toBe(true);
    });

    it("counts an answer that never came, or names no candidate, as a disagreement", async () => {
        const file = gatePositions();
        file.positions = file.positions.slice(0, 2);
        let n = 0;
        const model: JudgeModel = async () => {
            n++;
            if (n === 1) throw new Error("claude -p exited 1");
            return { candidate: 7, reasoning: "", factors: [] };
        };
        const answers = await runJudge(file, model, {
            ...OPTIONS,
            concurrency: 1,
            passes: 1,
        });
        expect(answers.map((a) => a.agrees)).toEqual([false, false]);
        expect(answers[0].error).toContain("exited 1");
        expect(answers[1].error).toContain("not on the 2-candidate list");
        expect(agreementByClass(answers).all).toEqual({ agreed: 0, n: 2 });
    });

    it("never asks an Indifferent Verdict", async () => {
        const file = gatePositions();
        file.positions = file.positions.slice(0, 2);
        file.positions[1] = { ...file.positions[1], indifferent: true };
        const { model, calls } = scriptedModel({ activate: 5 }, 1);
        const answers = await runJudge(file, model, { ...OPTIONS, passes: 1 });
        expect(answers.map((a) => a.verdictId)).toEqual(["activate:0"]);
        expect(calls).toHaveLength(1);
    });
});

describe("verdicts:judge — the report", () => {
    it("prints with/without agreement per text and per class, and the admitted classes per arm", async () => {
        const file = gatePositions();
        const text = { name: "primer", text: "A primer." };
        // Baseline: Fable's shares; with the primer, every answer agrees.
        const target = Object.fromEntries(GATE.map((g) => [g.cls, g.fable]));
        const { model: scripted } = scriptedModel(target, 1);
        const model: JudgeModel = async (call) => {
            if (call.system.includes("A primer.")) {
                return { candidate: 1, reasoning: "", factors: [] };
            }
            return scripted(call);
        };
        const answers: JudgeAnswer[] = await runJudge(file, model, {
            ...OPTIONS,
            passes: 1,
            guidance: [text],
        });
        const report = formatJudgeReport({
            positions: file,
            answers,
            model: "stub-model",
            effort: "high",
            passes: 1,
            arms: [BASELINE_ARM, "primer"],
            brainRows: gateBrainRows(),
        });
        expect(report).toContain(
            "  pass | 27 | 87/135 64.4% | 20/27 74.1% | 27/27 100.0% (+25.9)"
        );
        expect(report).toContain(
            "  all | 111 | 295/555 53.2% | 83/111 74.8% | 111/111 100.0% (+25.2)"
        );
        expect(report).toMatch(
            /arm none:[\s\S]*admitted: activate, cast, declare-attackers, land-drop\n/
        );
        expect(report).toMatch(
            /arm primer:[\s\S]*admitted: activate, cast, declare-attackers, land-drop, pass\n/
        );
        expect(report).toContain("must floor: not measured here");
        expect(report).toContain("Brain rows matched : 111 of 111");
    });

    it("refuses a guidance text that would merge into another arm", () => {
        expect(() =>
            checkGuidanceNames([{ name: BASELINE_ARM, text: "x" }])
        ).toThrow(/no-guidance arm/);
        expect(() =>
            checkGuidanceNames([
                { name: "a", text: "x" },
                { name: "a", text: "y" },
            ])
        ).toThrow(/two guidance texts/);
        expect(() =>
            checkGuidanceNames([
                { name: "a", text: "x" },
                { name: "b", text: "y" },
            ])
        ).not.toThrow();
    });
});

describe("verdicts:judge — guidance per position (issue #11720)", () => {
    const merfolk = { name: "merfolk", text: "Lords first." };
    const jund = { name: "jund", text: "Trade one for one." };
    /** Five positions: three Merfolk, one Jund, one no deck Primer names. */
    function deckFile(): JudgePositionsFile {
        return {
            promptVersion: JUDGE_PROMPT_VERSION,
            builtAt: "test",
            positions: ["m1", "m2", "m3", "j1", "other"].map((id) =>
                position(id, "cast")
            ),
            errors: [{ verdictId: "broken", error: "could not be built" }],
        };
    }
    function deckMap(): GuidanceMap {
        return {
            name: "deck-primers",
            byVerdict: new Map([
                ["m1", merfolk],
                ["m2", merfolk],
                ["m3", merfolk],
                ["j1", jund],
            ]),
        };
    }
    /** Agrees without guidance on m1 and j1 only; with a text, on every
     *  Merfolk position and never on Jund's. */
    const deckModel =
        (calls: JudgeCall[]): JudgeModel =>
        async (call) => {
            calls.push(call);
            const id = /board of (\S+)/.exec(call.prompt)![1];
            const agrees = call.system.includes(merfolk.text)
                ? true
                : call.system.includes(jund.text)
                  ? false
                  : id === "m1" || id === "j1";
            return { candidate: agrees ? 1 : 2, reasoning: "", factors: [] };
        };

    it("gives each position its own text, the baseline none, and asks only the mapped positions", async () => {
        const map = deckMap();
        const { file, leftOut } = restrictToMap(deckFile(), map);
        expect(leftOut).toBe(1);
        const calls: JudgeCall[] = [];
        const answers = await runJudge(file, deckModel(calls), {
            ...OPTIONS,
            passes: 2,
            guidanceMap: map,
        });
        // Two arms × two passes × the four mapped positions.
        expect(answers).toHaveLength(16);
        expect(answers.some((a) => a.verdictId === "other")).toBe(false);
        for (const a of answers) {
            if (a.arm === BASELINE_ARM) {
                expect(a.textsRead).toEqual([]);
                continue;
            }
            expect(a.arm).toBe("deck-primers");
            const own = a.verdictId === "j1" ? jund : merfolk;
            expect(a.textsRead).toEqual([
                { name: own.name, sha256: sha256(own.text) },
            ]);
        }
        // What reached the model: its own deck's text, never the other's.
        for (const c of calls) {
            const id = /board of (\S+)/.exec(c.prompt)![1];
            if (id === "j1") expect(c.system).not.toContain(merfolk.text);
            else expect(c.system).not.toContain(jund.text);
        }
        expect(calls.filter((c) => c.system.includes(jund.text))).toHaveLength(
            2
        );
    });

    it("prints the pooled arm against no guidance, and each text's figures as information only", async () => {
        const map = deckMap();
        const { file, leftOut } = restrictToMap(deckFile(), map);
        const answers = await runJudge(file, deckModel([]), {
            ...OPTIONS,
            passes: 1,
            guidanceMap: map,
        });
        const report = formatJudgeReport({
            positions: file,
            answers,
            model: "stub-model",
            effort: "high",
            passes: 1,
            arms: [BASELINE_ARM, "deck-primers"],
            guidanceMap: map,
            leftOut,
        });
        // Pooled: 2/4 without, 3/4 with (Merfolk 3 up from 1, Jund 0 from 1).
        expect(report).toContain("  all | 4 | 2/4 50.0% | 3/4 75.0% (+25.0)");
        expect(report).toContain(
            "guidance map       : arm deck-primers, each Verdict reading its own text (2 texts); 1 rendered Verdicts it does not name left out of every arm"
        );
        expect(report).toContain("information only");
        expect(report).toContain(
            "  jund | 1 | 1/1 100.0% | 0/1 0.0% (-100.0) | 0 / 1"
        );
        expect(report).toContain(
            "  merfolk | 3 | 1/3 33.3% | 3/3 100.0% (+66.7) | 2 / 0"
        );
        expect(
            mapTextFigures(answers, map, new Set(["m1"])).map((f) => f.n)
        ).toEqual([1]);
    });

    it("refuses a map naming a Verdict the positions file does not hold", () => {
        const map = deckMap();
        const stale: GuidanceMap = {
            ...map,
            byVerdict: new Map([...map.byVerdict, ["gone", jund]]),
        };
        expect(() => restrictToMap(deckFile(), stale)).toThrow(/gone/);
        // One that could not be built is reported already, not stale.
        const built: GuidanceMap = {
            ...map,
            byVerdict: new Map([...map.byVerdict, ["broken", jund]]),
        };
        expect(() => restrictToMap(deckFile(), built)).not.toThrow();
    });

    it("refuses a map whose arm or texts would merge", () => {
        expect(() =>
            checkGuidanceNames([], { ...deckMap(), name: BASELINE_ARM })
        ).toThrow(/no-guidance arm/);
        expect(() =>
            checkGuidanceNames([{ name: "deck-primers", text: "x" }], deckMap())
        ).toThrow(/two guidance texts/);
        const twins: GuidanceMap = {
            name: "deck-primers",
            byVerdict: new Map([
                ["m1", merfolk],
                ["j1", { name: "merfolk", text: "another file" }],
            ]),
        };
        expect(() => checkGuidanceNames([], twins)).toThrow(
            /two texts called merfolk/
        );
        expect(() => checkGuidanceNames([], deckMap())).not.toThrow();
    });

    it("reads a guidance file's body, never its header", () => {
        expect(
            guidanceBody(
                "---\narchetype: tempo\nmeasuredDelta: +2.8\n---\nThe clock comes first.\n"
            )
        ).toBe("The clock comes first.\n");
        expect(guidanceBody("No header.\n---\nkept\n")).toBe(
            "No header.\n---\nkept\n"
        );
    });

    it("parses the map file and the flag", () => {
        expect(parseGuidanceMapFile({ m1: "decks/merfolk.txt" })).toEqual({
            m1: "decks/merfolk.txt",
        });
        expect(() => parseGuidanceMapFile(["decks/merfolk.txt"])).toThrow(
            /JSON object/
        );
        expect(() => parseGuidanceMapFile({})).toThrow(/empty/);
        expect(() => parseGuidanceMapFile({ m1: 3 })).toThrow(/m1/);
        expect(
            parseJudgeArgs(["--guidance-map", "decks.json"]).guidanceMap
        ).toBe("decks.json");
        expect(() =>
            parseJudgeArgs([
                "--guidance-map",
                "decks.json",
                "--guidance",
                "a.txt",
            ])
        ).toThrow(/exclude each other/);
    });
});

describe("verdicts:judge — the model seam's binding, without a model", () => {
    const call: JudgeCall = {
        model: "claude-opus-5-5",
        effort: "high",
        system: "sys",
        prompt: "p",
        schema: { type: "object" },
    };

    it("isolates the call: no tools, no setting sources, no MCP, no session", () => {
        const args = claudeJudgeArgs(call);
        expect(args.slice(0, 1)).toEqual(["-p"]);
        expect(args).toEqual(
            expect.arrayContaining([
                "--strict-mcp-config",
                "--no-session-persistence",
            ])
        );
        expect(args[args.indexOf("--tools") + 1]).toBe("");
        expect(args[args.indexOf("--setting-sources") + 1]).toBe("");
        expect(args[args.indexOf("--effort") + 1]).toBe("high");
        expect(args[args.indexOf("--model") + 1]).toBe("claude-opus-5-5");
    });

    it("reads the structured output, else the result text, and refuses an error envelope", () => {
        const reply = parseClaudeEnvelope(
            JSON.stringify({
                structured_output: {
                    candidate: 2,
                    reasoning: "r",
                    factors: ["x", "y", "z"],
                },
                usage: { input_tokens: 10, output_tokens: 5 },
                total_cost_usd: 0.02,
            })
        );
        expect(reply).toMatchObject({
            candidate: 2,
            usage: { inputTokens: 10, outputTokens: 5, costUsd: 0.02 },
        });
        expect(
            parseClaudeEnvelope(
                JSON.stringify({
                    result: JSON.stringify({
                        candidate: 1,
                        reasoning: "r",
                        factors: [],
                    }),
                })
            ).candidate
        ).toBe(1);
        expect(() =>
            parseClaudeEnvelope(JSON.stringify({ is_error: true, result: "x" }))
        ).toThrow(/reported an error/);
        expect(() =>
            parseClaudeEnvelope(JSON.stringify({ result: '{"pick": 1}' }))
        ).toThrow(/not \{candidate/);
    });
});

describe("verdicts:judge — flags", () => {
    it("defaults to the Judge gate's model and effort, one pass, the exam side", () => {
        expect(parseJudgeArgs([])).toMatchObject({
            model: "claude-opus-5-5",
            effort: "high",
            passes: 1,
            side: "exam",
            guidance: [],
        });
        expect(
            parseJudgeArgs(["--guidance", "a.txt", "--guidance", "b.txt"])
                .guidance
        ).toEqual(["a.txt", "b.txt"]);
        expect(() => parseJudgeArgs(["--passes", "0"])).toThrow(/positive/);
        expect(() => parseJudgeArgs(["--bogus"])).toThrow(/unknown flag/);
    });
});
