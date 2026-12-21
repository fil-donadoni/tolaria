// The Judge instrument's model half and its arithmetic (`bun run
// verdicts:judge`, issue #11332, ADR 0187): every rendered exam position put
// to a language model, once per guidance arm and per pass, each answer kept
// with the model's move, its reasoning and whether it matches the player;
// then agreement per Decision Class and overall, the same figures with and
// without each guidance text, and the Judge gate's admission rule per class.
//
// The admission rule is the one the owner confirmed before the Judge gate
// (`docs/research/judge-gate-language-model-vs-brain.md` § The pass rule):
//
//   1. only a Decision Class with at least `JUDGE_MIN_CLASS_N` exam Verdicts
//      is eligible;
//   2. the comparator is the Brain's SEED-AVERAGED pick agreement for the
//      class (agreeing seeds over seeds × n), read from a
//      `verdicts:pick-agreement` run; the model's number is its agreement
//      averaged over its passes;
//   3. a class passes when the model beats the comparator by at least
//      `JUDGE_MARGIN_POINTS` points;
//   4. the `must`-tier floor (90% of the tier's positions) is NOT measured
//      here: this instrument reads Verdicts, not blade entries, so every
//      admission it prints is conditional on that floor, and says so.
//
// Two kinds of guidance arm (issue #11720). A `--guidance` text is one arm in
// which every position reads that one text. A guidance MAP is one arm in which
// each position reads the text the map names for it (a deck Primer: each
// position its own deck's text); a run with a map asks only the positions the
// map names, in every arm, so the map's arm and the baseline are read on the
// same positions. Its per-text figures are printed for information only.
//
// An answer that never came (the call failed, the number is off the list)
// stays in the denominator as a disagreement — a failure can never raise a
// class over the line — and is counted on its own line.
//
// Nothing here writes to the Verdict Lock or creates a Synthetic Verdict: the
// output is a file the disagreement review reads.

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { basename, dirname, extname, resolve } from "node:path";
import {
    JUDGE_BASELINE_ARM,
    type JudgePosition,
    type JudgePositionsFile,
} from "../../convex/gre/ai/verdicts/judgePosition";
import {
    JUDGE_ANSWER_SCHEMA,
    JudgeQuotaError,
    type JudgeModel,
    type JudgeUsage,
} from "./verdict-judge-model";

/** Under this many exam Verdicts a class is not eligible (rule 1). */
export const JUDGE_MIN_CLASS_N = 10;
/** The margin over the Brain a class must clear, in points (rule 3). */
export const JUDGE_MARGIN_POINTS = 10;
/** The `must`-tier floor the Judge gate also required (rule 4). */
export const JUDGE_MUST_FLOOR = 0.9;

/** The arm with no guidance text. */
export const BASELINE_ARM = JUDGE_BASELINE_ARM;

export const JUDGE_SYSTEM_PROMPT = [
    "You are playing a game of Magic: The Gathering and must make the decision in front of you.",
    "You are shown the board as you see it, the Oracle text of every card named, and a numbered list of candidate moves.",
    "Choose the candidate that gives you the best chance of winning the game.",
    "Answer with the candidate's number, your reasoning in a few sentences of your own words, and three to five short factors of the position that decided your choice.",
].join("\n");

/** A Play Guideline or an Archetype Primer, as read. */
export type GuidanceText = { name: string; text: string };

/** A guidance text as an answer records it: its name and content hash. */
export type TextRead = { name: string; sha256: string };

/** One arm in which each position reads its own text: the arm's name and,
 *  per Verdict id, the text that position reads (issue #11720). */
export type GuidanceMap = {
    name: string;
    byVerdict: ReadonlyMap<string, GuidanceText>;
};

/** One answer: a position, under one arm, on one pass. */
export type JudgeAnswer = {
    verdictId: string;
    decisionClass: string;
    /** `BASELINE_ARM`, or the name of the one guidance text read. */
    arm: string;
    /** 1-based. */
    pass: number;
    model: string;
    effort: string;
    promptVersion: string;
    textsRead: TextRead[];
    /** The 1-based number picked, or null when no answer came. */
    pick: number | null;
    /** The picked candidate's text. */
    move: string | null;
    reasoning: string;
    factors: string[];
    /** Whether the pick agrees with the player's answer. */
    agrees: boolean;
    error?: string;
    usage?: JudgeUsage;
};

export type AgreementTally = { agreed: number; n: number };

export type JudgeRunOptions = {
    model: string;
    effort: string;
    passes: number;
    guidance: readonly GuidanceText[];
    /** One more arm, each position reading its own text. Every arm is then
     *  asked only the positions the map names. */
    guidanceMap?: GuidanceMap;
    /** Calls in flight at once. */
    concurrency: number;
    /** Called after every answer (progress). */
    onAnswer?: (answer: JudgeAnswer, done: number, total: number) => void;
    /** Successful answers from this exact run, indexed by arm, pass and verdict. */
    saved?: ReadonlyMap<string, JudgeAnswer>;
    /** A quota refusal stops scheduling while in-flight calls finish. */
    onQuota?: (error: JudgeQuotaError) => void;
};

export function sha256(text: string): string {
    return createHash("sha256").update(text).digest("hex");
}

/** The system prompt an arm's calls carry: the fixed prompt, then the
 *  guidance texts it reads. */
export function systemPromptFor(texts: readonly GuidanceText[]): string {
    if (texts.length === 0) return JUDGE_SYSTEM_PROMPT;
    const blocks = texts.map((t) => `## ${t.name}\n${t.text.trim()}`);
    return `${JUDGE_SYSTEM_PROMPT}\n\nGuidance to read before you judge:\n\n${blocks.join("\n\n")}`;
}

/** The user prompt of one position: the board, then the numbered candidates. */
export function judgePromptOf(position: JudgePosition): string {
    const list = position.candidates
        .map((c, i) => `${i + 1}. ${c.label}`)
        .join("\n");
    return `${position.board}\n\n## Candidates\n${list}\n\nWhich candidate do you choose?`;
}

/** The positions a run asks: Indifferent ones carry no weight and are never
 *  put to the model (as `searchVerdict` never searches them). */
export function askedPositions(
    positions: readonly JudgePosition[]
): JudgePosition[] {
    return positions.filter((p) => !p.indifferent);
}

/** What the model reads of a guidance file: its body. A leading `---` header
 *  block (a Primer's or a Guideline's status, sources and measured delta) is
 *  bookkeeping, never guidance, and is left out. */
export function guidanceBody(text: string): string {
    const header = /^---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/.exec(text);
    return header ? text.slice(header[0].length) : text;
}

/** A guidance map file's content: per Verdict id, the path of the text that
 *  position reads (relative to the map file). Refuses anything else. */
export function parseGuidanceMapFile(json: unknown): Record<string, string> {
    if (typeof json !== "object" || json === null || Array.isArray(json)) {
        throw new Error(
            'a guidance map is a JSON object: { "<Verdict id>": "<text file>" }'
        );
    }
    const entries = Object.entries(json as Record<string, unknown>);
    if (entries.length === 0) throw new Error("the guidance map is empty");
    for (const [id, path] of entries) {
        if (typeof path !== "string" || path.length === 0) {
            throw new Error(
                `the guidance map's entry for ${id} is not a file path`
            );
        }
    }
    return Object.fromEntries(entries) as Record<string, string>;
}

/** A guidance file as the model reads it: named by its base name, its
 *  header block left out (`guidanceBody`). */
export function readGuidance(path: string): GuidanceText {
    return {
        name: basename(path, extname(path)),
        text: guidanceBody(readFileSync(path, "utf8")),
    };
}

/** A `--guidance-map` file (`verdicts:judge`, and the guidance map of an
 *  opening-hand round of `playbook:synthetic`): the arm is named by the map's base name; each
 *  text is read once, however many positions read it. */
export function readGuidanceMap(path: string): GuidanceMap {
    const entries = parseGuidanceMapFile(
        JSON.parse(readFileSync(path, "utf8"))
    );
    const texts = new Map<string, GuidanceText>();
    const byVerdict = new Map<string, GuidanceText>();
    for (const [id, rel] of Object.entries(entries)) {
        const file = resolve(dirname(path), rel);
        let text = texts.get(file);
        if (!text) {
            text = readGuidance(file);
            texts.set(file, text);
        }
        byVerdict.set(id, text);
    }
    return { name: basename(path, extname(path)), byVerdict };
}

/** The distinct texts a map names, once each. */
export function textsOfMap(map: GuidanceMap): GuidanceText[] {
    return [...new Set(map.byVerdict.values())];
}

/** Refuses guidance texts whose arms would merge: two of one name, or one
 *  named as the no-guidance arm (its answers would fold into the baseline
 *  column and both the delta and the admission would come out wrong). A
 *  map's arm is checked with the `--guidance` texts, and the texts it names
 *  among themselves: two of one name would merge in its per-text figures. */
export function checkGuidanceNames(
    guidance: readonly GuidanceText[],
    map?: GuidanceMap
): void {
    const names = new Set<string>();
    const arms = [...guidance.map((g) => g.name), ...(map ? [map.name] : [])];
    for (const name of arms) {
        if (name === BASELINE_ARM) {
            throw new Error(
                `a guidance text may not be named ${BASELINE_ARM}: that is the no-guidance arm`
            );
        }
        if (names.has(name)) {
            throw new Error(`two guidance texts are named ${name}`);
        }
        names.add(name);
    }
    if (!map) return;
    const mapped = new Set<string>();
    for (const t of textsOfMap(map)) {
        if (mapped.has(t.name)) {
            throw new Error(
                `the guidance map ${map.name} names two texts called ${t.name}`
            );
        }
        mapped.add(t.name);
    }
}

/** One arm: its name and the texts a position reads under it. */
export type JudgeArm = {
    name: string;
    textsFor: (position: JudgePosition) => GuidanceText[];
};

/** Every arm of a run: the baseline, one per guidance text, then the map's. */
export function armsOf(
    guidance: readonly GuidanceText[],
    map?: GuidanceMap
): JudgeArm[] {
    return [
        { name: BASELINE_ARM, textsFor: () => [] },
        ...guidance.map((t) => ({ name: t.name, textsFor: () => [t] })),
        ...(map
            ? [
                  {
                      name: map.name,
                      textsFor: (p: JudgePosition) => {
                          const t = map.byVerdict.get(p.verdictId);
                          if (!t) {
                              throw new Error(
                                  `the guidance map ${map.name} names no text for ${p.verdictId}`
                              );
                          }
                          return [t];
                      },
                  },
              ]
            : []),
    ];
}

/** A positions file cut to the Verdicts a map names, so every arm — the
 *  baseline included — is read on the same positions. Refuses a map naming a
 *  Verdict the file does not hold (a stale map, or one off the exam side):
 *  its text would silently go unread. `leftOut` counts the positions that
 *  would have been asked and that the map does not name. */
export function restrictToMap(
    file: JudgePositionsFile,
    map: GuidanceMap
): { file: JudgePositionsFile; leftOut: number } {
    // A Verdict that could not be built is reported already, not stale.
    const held = new Set([
        ...file.positions.map((p) => p.verdictId),
        ...file.errors.map((e) => e.verdictId),
    ]);
    const unknown = [...map.byVerdict.keys()].filter((id) => !held.has(id));
    if (unknown.length > 0) {
        throw new Error(
            `the guidance map ${map.name} names ${unknown.length} Verdict(s) the positions file does not hold: ${unknown.join(", ")}`
        );
    }
    const positions = file.positions.filter((p) =>
        map.byVerdict.has(p.verdictId)
    );
    return {
        file: { ...file, positions },
        leftOut:
            askedPositions(file.positions).length -
            askedPositions(positions).length,
    };
}

async function pool<T>(
    jobs: readonly (() => Promise<T | undefined>)[],
    concurrency: number
): Promise<T[]> {
    const out: (T | undefined)[] = new Array(jobs.length);
    let next = 0;
    const worker = async () => {
        while (next < jobs.length) {
            const i = next++;
            out[i] = await jobs[i]();
        }
    };
    await Promise.all(
        Array.from({ length: Math.max(1, concurrency) }, () => worker())
    );
    return out.filter((value) => value !== undefined);
}

export function judgeAnswerKey(
    answer: Pick<JudgeAnswer, "verdictId" | "arm" | "pass">
): string {
    return JSON.stringify([answer.arm, answer.pass, answer.verdictId]);
}

/** Ask `model` every position under every arm, `passes` times. Answers come
 *  back in a fixed order (arm, pass, position) whatever order they finish. */
export async function runJudge(
    file: JudgePositionsFile,
    model: JudgeModel,
    options: JudgeRunOptions
): Promise<JudgeAnswer[]> {
    const map = options.guidanceMap;
    const positions = askedPositions(file.positions).filter(
        (p) => !map || map.byVerdict.has(p.verdictId)
    );
    const arms = armsOf(options.guidance, map);
    const jobs: (() => Promise<JudgeAnswer | undefined>)[] = [];
    let quotaReached = false;
    const total = positions.length * options.passes * arms.length;
    let done = 0;
    for (const arm of arms) {
        for (let pass = 1; pass <= options.passes; pass++) {
            for (const position of positions) {
                const texts = arm.textsFor(position);
                const system = systemPromptFor(texts);
                const textsRead = texts.map((t) => ({
                    name: t.name,
                    sha256: sha256(t.text),
                }));
                jobs.push(async () => {
                    const base = {
                        verdictId: position.verdictId,
                        decisionClass: position.decisionClass,
                        arm: arm.name,
                        pass,
                        model: options.model,
                        effort: options.effort,
                        promptVersion: file.promptVersion,
                        textsRead,
                    };
                    const saved = options.saved?.get(judgeAnswerKey(base));
                    if (saved) {
                        done++;
                        return saved;
                    }
                    if (quotaReached) return undefined;
                    let answer: JudgeAnswer;
                    try {
                        const reply = await model({
                            model: options.model,
                            effort: options.effort,
                            system,
                            prompt: judgePromptOf(position),
                            schema: JUDGE_ANSWER_SCHEMA,
                        });
                        const shown = position.candidates[reply.candidate - 1];
                        answer = {
                            ...base,
                            pick: reply.candidate,
                            move: shown?.label ?? null,
                            reasoning: reply.reasoning,
                            factors: reply.factors,
                            agrees: shown?.agrees ?? false,
                            usage: reply.usage,
                            ...(shown
                                ? {}
                                : {
                                      error: `candidate ${reply.candidate} is not on the ${position.candidates.length}-candidate list`,
                                  }),
                        };
                    } catch (error) {
                        if (
                            error instanceof JudgeQuotaError &&
                            options.onQuota
                        ) {
                            if (!quotaReached) options.onQuota(error);
                            quotaReached = true;
                            return undefined;
                        }
                        answer = {
                            ...base,
                            pick: null,
                            move: null,
                            reasoning: "",
                            factors: [],
                            agrees: false,
                            error:
                                error instanceof Error
                                    ? error.message
                                    : String(error),
                        };
                    }
                    options.onAnswer?.(answer, ++done, total);
                    return answer;
                });
            }
        }
    }
    return pool(jobs, options.concurrency);
}

// ── Arithmetic ───────────────────────────────────────────────────────────────

/** Agreement of `answers` per Decision Class (sorted) and overall: agreeing
 *  answers over answers, so a class of n Verdicts read over p passes has
 *  n × p in its denominator. */
export function agreementByClass(answers: readonly JudgeAnswer[]): {
    byClass: Record<string, AgreementTally>;
    all: AgreementTally;
} {
    const byClass = new Map<string, AgreementTally>();
    const all: AgreementTally = { agreed: 0, n: 0 };
    for (const a of answers) {
        const t = byClass.get(a.decisionClass) ?? { agreed: 0, n: 0 };
        t.n++;
        all.n++;
        if (a.agrees) {
            t.agreed++;
            all.agreed++;
        }
        byClass.set(a.decisionClass, t);
    }
    return {
        byClass: Object.fromEntries(
            [...byClass.entries()].sort(([x], [y]) => (x < y ? -1 : 1))
        ),
        all,
    };
}

/** One row of a `verdicts:pick-agreement` run's `BLADE_VERDICT_SEARCH_OUT`
 *  file (`VerdictSearchRow`), as far as the comparator reads it. */
export type BrainRow = {
    verdictId: string;
    class: string;
    agreed: number;
    seeds: number;
    error?: string;
    indifferent?: true;
};

/** The Brain's seed-averaged agreement per class over the Verdicts judged
 *  (rule 2): agreeing seeds over seeds. A row the search could not run, an
 *  Indifferent one, or one this run did not judge is left out. */
export function brainByClass(
    rows: readonly BrainRow[],
    judged: ReadonlySet<string>
): Record<string, AgreementTally> {
    const out = new Map<string, AgreementTally>();
    for (const r of rows) {
        if (!judged.has(r.verdictId)) continue;
        if (r.error !== undefined || r.indifferent === true) continue;
        const t = out.get(r.class) ?? { agreed: 0, n: 0 };
        t.agreed += r.agreed;
        t.n += r.seeds;
        out.set(r.class, t);
    }
    return Object.fromEntries(
        [...out.entries()].sort(([x], [y]) => (x < y ? -1 : 1))
    );
}

export type ClassAdmission = {
    decisionClass: string;
    /** Exam Verdicts in the class. */
    n: number;
    model: AgreementTally;
    brain?: AgreementTally;
    /** Model share minus Brain share, in points. */
    marginPoints?: number;
    verdict: "PASS" | "fail" | "ineligible" | "no comparator";
};

const share = (t: AgreementTally) => (t.n === 0 ? 0 : t.agreed / t.n);

/** The Judge gate's rule per class (rules 1–3). `verdictsByClass` counts the
 *  exam Verdicts asked, per class. */
export function admitClasses(
    model: Record<string, AgreementTally>,
    verdictsByClass: Record<string, number>,
    brain: Record<string, AgreementTally> | undefined
): ClassAdmission[] {
    return Object.keys(verdictsByClass)
        .sort()
        .map((decisionClass) => {
            const n = verdictsByClass[decisionClass];
            const m = model[decisionClass] ?? { agreed: 0, n: 0 };
            const b = brain?.[decisionClass];
            const row: ClassAdmission = {
                decisionClass,
                n,
                model: m,
                brain: b,
                verdict: "ineligible",
            };
            if (b && b.n > 0) {
                row.marginPoints = 100 * (share(m) - share(b));
            }
            if (n < JUDGE_MIN_CLASS_N) return row;
            if (row.marginPoints === undefined) {
                return { ...row, verdict: "no comparator" };
            }
            // A margin of exactly ten points passes; float noise must not
            // fail it.
            return {
                ...row,
                verdict:
                    row.marginPoints >= JUDGE_MARGIN_POINTS - 1e-9
                        ? "PASS"
                        : "fail",
            };
        });
}

/** Exam Verdicts asked, per class. */
export function verdictsPerClass(
    positions: readonly JudgePosition[]
): Record<string, number> {
    const out: Record<string, number> = {};
    for (const p of askedPositions(positions)) {
        out[p.decisionClass] = (out[p.decisionClass] ?? 0) + 1;
    }
    return out;
}

// ── Report ───────────────────────────────────────────────────────────────────

function cell(t: AgreementTally | undefined): string {
    if (!t || t.n === 0) return "—";
    return `${t.agreed}/${t.n} ${(100 * share(t)).toFixed(1)}%`;
}

function signed(points: number): string {
    return `${points >= 0 ? "+" : ""}${points.toFixed(1)}`;
}

export type JudgeReportInput = {
    positions: JudgePositionsFile;
    answers: readonly JudgeAnswer[];
    model: string;
    effort: string;
    passes: number;
    arms: readonly string[];
    /** The Brain's `verdicts:pick-agreement` rows, when supplied. */
    brainRows?: readonly BrainRow[];
    /** The map's arm, when the run had one: its per-text figures follow. */
    guidanceMap?: GuidanceMap;
    /** Exam positions the map does not name, left out of every arm. */
    leftOut?: number;
};

/** Per text of a map: the positions reading it, their agreement without
 *  guidance and on the map's arm, and how many positions rose or fell. */
export type MapTextFigure = {
    name: string;
    /** Verdicts reading the text. */
    n: number;
    without: AgreementTally;
    with: AgreementTally;
    up: number;
    down: number;
};

/** The map's figures per text (sorted by name). Information only: a text
 *  read by a handful of Verdicts is never kept or dropped on its own. */
export function mapTextFigures(
    answers: readonly JudgeAnswer[],
    map: GuidanceMap,
    asked: ReadonlySet<string>
): MapTextFigure[] {
    const agreeing = (arm: string, id: string) =>
        answers.filter((a) => a.arm === arm && a.verdictId === id && a.agrees)
            .length;
    const byText = new Map<string, string[]>();
    for (const [id, t] of map.byVerdict) {
        if (!asked.has(id)) continue;
        byText.set(t.name, [...(byText.get(t.name) ?? []), id]);
    }
    return [...byText.entries()]
        .sort(([x], [y]) => (x < y ? -1 : 1))
        .map(([name, ids]) => {
            const idSet = new Set(ids);
            const tally = (arm: string) =>
                agreementByClass(
                    answers.filter(
                        (a) => a.arm === arm && idSet.has(a.verdictId)
                    )
                ).all;
            let up = 0;
            let down = 0;
            for (const id of ids) {
                const d = agreeing(map.name, id) - agreeing(BASELINE_ARM, id);
                if (d > 0) up++;
                if (d < 0) down++;
            }
            return {
                name,
                n: ids.length,
                without: tally(BASELINE_ARM),
                with: tally(map.name),
                up,
                down,
            };
        });
}

/** The printed report: agreement per arm and class, the with/without deltas,
 *  and the admission rule per arm. */
export function formatJudgeReport(input: JudgeReportInput): string {
    const { positions, answers, arms } = input;
    const asked = askedPositions(positions.positions);
    const perClass = verdictsPerClass(positions.positions);
    const classes = Object.keys(perClass).sort();
    const byArm = new Map(
        arms.map((arm) => [
            arm,
            agreementByClass(answers.filter((a) => a.arm === arm)),
        ])
    );
    const brain = input.brainRows
        ? brainByClass(input.brainRows, new Set(asked.map((p) => p.verdictId)))
        : undefined;
    const out: string[] = [];
    out.push(
        `== verdicts:judge — ${input.model}, effort ${input.effort}, ${input.passes} pass(es), prompt ${positions.promptVersion}, positions built at ${positions.builtAt}`
    );
    out.push(
        `  asked              : ${asked.length} Verdicts (${positions.positions.length - asked.length} Indifferent left out, ${positions.errors.length} could not be built)`
    );
    const failed = answers.filter((a) => a.error !== undefined).length;
    out.push(
        `  answers            : ${answers.length} (${failed} without a usable answer, counted as disagreement)`
    );
    if (input.guidanceMap) {
        out.push(
            `  guidance map       : arm ${input.guidanceMap.name}, each Verdict reading its own text (${textsOfMap(input.guidanceMap).length} texts); ${input.leftOut ?? 0} rendered Verdicts it does not name left out of every arm`
        );
    }
    const cost = answers.reduce((s, a) => s + (a.usage?.costUsd ?? 0), 0);
    if (cost > 0) out.push(`  list cost          : $${cost.toFixed(2)}`);
    out.push("");
    out.push("== agreement with the player, per Decision Class");
    const header = [
        "class",
        "n",
        ...(brain ? ["Brain (seed-avg)"] : []),
        ...arms,
    ];
    out.push(`  ${header.join(" | ")}`);
    const row = (
        cls: string,
        n: number,
        pick: (arm: string) => AgreementTally | undefined,
        b?: AgreementTally
    ) => {
        const cells = arms.map((arm) => {
            const t = pick(arm);
            if (arm === BASELINE_ARM) return cell(t);
            const base = pick(BASELINE_ARM);
            const delta =
                t && base && t.n > 0 && base.n > 0
                    ? ` (${signed(100 * (share(t) - share(base)))})`
                    : "";
            return `${cell(t)}${delta}`;
        });
        return `  ${[cls, String(n), ...(brain ? [cell(b)] : []), ...cells].join(" | ")}`;
    };
    for (const cls of classes) {
        out.push(
            row(
                cls,
                perClass[cls],
                (arm) => byArm.get(arm)?.byClass[cls],
                brain?.[cls]
            )
        );
    }
    const brainAll = brain
        ? Object.values(brain).reduce(
              (s, t) => ({ agreed: s.agreed + t.agreed, n: s.n + t.n }),
              { agreed: 0, n: 0 }
          )
        : undefined;
    out.push(row("all", asked.length, (arm) => byArm.get(arm)?.all, brainAll));
    if (arms.length > 1) {
        out.push(
            "  (a guidance column's bracket is its agreement minus the baseline's, in points: with the text against without it)"
        );
    }
    if (input.guidanceMap) {
        const map = input.guidanceMap;
        out.push("");
        out.push(
            `== per text of the map ${map.name} — information only: a single text's figure is never a keep/drop verdict`
        );
        out.push(`  text | n | ${BASELINE_ARM} | ${map.name} | up / down`);
        const askedIds = new Set(asked.map((p) => p.verdictId));
        for (const f of mapTextFigures(answers, map, askedIds)) {
            const delta =
                f.with.n > 0 && f.without.n > 0
                    ? ` (${signed(100 * (share(f.with) - share(f.without)))})`
                    : "";
            out.push(
                `  ${f.name} | ${f.n} | ${cell(f.without)} | ${cell(f.with)}${delta} | ${f.up} / ${f.down}`
            );
        }
    }
    out.push("");
    out.push(
        `== admission (the Judge gate's rule: n ≥ ${JUDGE_MIN_CLASS_N}, model beats the Brain's seed-averaged agreement by ≥ ${JUDGE_MARGIN_POINTS} points)`
    );
    if (input.brainRows) {
        const covered = new Set(input.brainRows.map((r) => r.verdictId));
        const matched = asked.filter((p) => covered.has(p.verdictId)).length;
        out.push(
            `  Brain rows matched : ${matched} of ${asked.length} judged Verdicts (a Verdict without a row is outside the comparator)`
        );
    }
    if (!brain) {
        out.push(
            "  no Brain reading supplied (--brain <verdicts:pick-agreement OUT file>): no class can be admitted"
        );
    }
    for (const arm of arms) {
        const admissions = admitClasses(
            byArm.get(arm)?.byClass ?? {},
            perClass,
            brain
        );
        out.push(`  arm ${arm}:`);
        for (const a of admissions) {
            const margin =
                a.marginPoints !== undefined
                    ? ` ${signed(a.marginPoints)}`
                    : "";
            out.push(
                `    ${a.decisionClass.padEnd(18)} n=${String(a.n).padEnd(3)} ${a.verdict}${margin}`
            );
        }
        const admitted = admissions
            .filter((a) => a.verdict === "PASS")
            .map((a) => a.decisionClass);
        out.push(
            `    admitted: ${admitted.length ? admitted.join(", ") : "none"}`
        );
    }
    out.push(
        `  must floor: not measured here — every admission holds only beside a \`must\`-tier reading of at least ${100 * JUDGE_MUST_FLOOR}% (rule 4)`
    );
    return out.join("\n");
}

/** The result file the disagreement review reads. */
export type JudgeResultFile = {
    promptVersion: string;
    builtAt: string;
    model: string;
    effort: string;
    passes: number;
    arms: string[];
    textsRead: TextRead[];
    /** The map's arm, when the run had one: per Verdict, the name of the
     *  text it read (each answer also records it, in `textsRead`). */
    guidanceMap?: { name: string; byVerdict: Record<string, string> };
    /** The positions asked, with their boards and graded candidates — what
     *  the disagreement review shows beside each answer. */
    positions: JudgePosition[];
    positionErrors: JudgePositionsFile["errors"];
    answers: JudgeAnswer[];
    report: string;
};
