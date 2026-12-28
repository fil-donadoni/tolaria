// PROTOTYPE (throwaway, issue #15005) — five decisions chosen to stress the
// layouts: agreement, a close disagreement with long labels, no answer in
// time, an unsure proposal among many moves, no Playbook at all.
import type { CandidateTrace, DecisionTrace, EvalTerms } from "@convex/gre";
import type { AiTraceRecord } from "~/lib/ai/trace-store";
import { EVAL_TERM_ORDER } from "~/lib/ai/eval-term-labels";

const terms = (t: Partial<EvalTerms>): EvalTerms => ({
    ...(Object.fromEntries(EVAL_TERM_ORDER.map((k) => [k, 0])) as EvalTerms),
    ...t,
});
type Row = [
    label: string,
    visits: number,
    reward: number,
    oneply: number,
    score: number,
    self: Partial<EvalTerms>,
    opp: Partial<EvalTerms>,
    total?: number,
];
function cand(row: Row): CandidateTrace {
    const [label, visits, meanReward, oneplyReward, score, s, o, total] = row;
    const self = terms(s);
    const opp = terms(o);
    const sum = (t: EvalTerms) => EVAL_TERM_ORDER.reduce((n, k) => n + t[k], 0);
    const margin = sum(self) - sum(opp);
    return {
        label,
        move: { kind: "pass" },
        visits,
        meanReward,
        oneplyReward,
        score,
        scoreParts: {
            playouts: 0.9 * meanReward,
            position: 0.1 * oneplyReward,
            playbook: 0,
        },
        meanMargin: margin,
        avail: visits + 140,
        eval: { self, opp, margin, danger: 0, total: total ?? margin },
    };
}
function trace(
    rows: Row[],
    over: Partial<DecisionTrace> & { chosen: string }
): DecisionTrace {
    // The local trial's arithmetic: 0.9 · playouts + 0.1 · position, plus
    // 0.17 · pull on the Playbook's move.
    const candidates = rows.map(cand).map((c) => {
        const playbook =
            c.label === over.playbook?.proposal
                ? 0.17 * (over.playbook.pull ?? 0)
                : 0;
        const scoreParts = { ...c.scoreParts!, playbook };
        const score =
            scoreParts.playouts + scoreParts.position + scoreParts.playbook;
        return { ...c, scoreParts, score };
    });
    return {
        botId: "bot",
        iterationsCompleted: 257,
        iterationsRequested: 400,
        iterationsKept: 59,
        elapsedMs: 1653,
        stoppedBy: "settled",
        mechanism: "mean-reward",
        selectionRule: "puct",
        candidates,
        ...over,
    };
}
const judge = (n: number, distance: number, moveDistance: number) => ({
    entryId: `e${n}`,
    source: {
        kind: "synthetic" as const,
        id: `synthetic:claude-opus-5-5:high:judge-${n}`,
    },
    distance,
    moveDistance,
});
const OPP = { life: 160, hand: 56 };

const TRACES: DecisionTrace[] = [
    trace(
        [
            [
                "Play Verdant Catacombs",
                390,
                0.55,
                0.52,
                0.54,
                { life: 160, hand: 180, mana: 11 },
                OPP,
            ],
            ["pass", 10, 0.4, 0.41, 0.4, { life: 160, hand: 190 }, OPP],
        ],
        { chosen: "Play Verdant Catacombs", mechanism: "free-development" }
    ),
    trace(
        [
            [
                "Attack with Ragavan, Nimble Pilferer and Orcish Bowmasters",
                96,
                0.58,
                0.55,
                0.57,
                { life: 160, creatures: 420 },
                { life: 120, hand: 56 },
            ],
            [
                "Attack with Ragavan, Nimble Pilferer",
                88,
                0.57,
                0.55,
                0.56,
                { life: 160, creatures: 420 },
                { life: 140, hand: 56 },
            ],
            [
                "No attack",
                80,
                0.5,
                0.52,
                0.51,
                { life: 160, creatures: 420 },
                OPP,
            ],
            [
                "Attack with Orcish Bowmasters",
                60,
                0.49,
                0.5,
                0.49,
                { life: 160, creatures: 300 },
                OPP,
            ],
            [
                "Attack with Orcish Army token",
                40,
                0.45,
                0.47,
                0.46,
                { life: 160, creatures: 290 },
                OPP,
            ],
        ],
        {
            chosen: "Attack with Ragavan, Nimble Pilferer and Orcish Bowmasters",
            mechanism: "material-tiebreak",
            stoppedBy: "time",
            playbook: {
                kind: "remote",
                weight: 1,
                confidence: 0.04,
                pull: 0,
                proposal:
                    "Attack with Ragavan, Nimble Pilferer and Orcish Bowmasters",
                nearestDistance: 118,
                entries: [],
                followed: true,
                ms: 64,
                policy: {
                    margin: 0.018,
                    runnersUp: [
                        {
                            label: "Attack with Ragavan, Nimble Pilferer",
                            margin: 0.018,
                        },
                        { label: "No attack", margin: 0.31 },
                    ],
                    likeness: null,
                    likenessConfidence: null,
                },
            },
        }
    ),
    trace(
        [
            [
                "pass",
                240,
                0.51,
                0.5,
                0.5,
                { life: 160, hand: 190, flexibility: 12 },
                OPP,
            ],
            [
                "cast Lightning Bolt targeting opponent",
                160,
                0.53,
                0.49,
                0.51,
                { life: 160, hand: 130 },
                { life: 136, hand: 56 },
            ],
        ],
        {
            chosen: "pass",
            mechanism: "hold-trick",
            playbook: {
                kind: "remote",
                weight: 1,
                confidence: null,
                pull: null,
                proposal: null,
                nearestDistance: null,
                entries: [],
                followed: false,
                absence: "timeout",
                ms: 801,
            },
        }
    ),
    trace(
        [
            [
                "cast Lightning Bolt targeting Ragavan, Nimble Pilferer",
                190,
                0.61,
                0.58,
                0.6,
                { life: 160, hand: 130, creatures: 0 },
                { life: 160, hand: 56, creatures: 0 },
            ],
            [
                "cast Thoughtseize targeting opponent",
                120,
                0.56,
                0.5,
                0.54,
                { life: 144, hand: 130 },
                { life: 160, hand: 0, creatures: 180 },
            ],
            [
                "pass",
                50,
                0.42,
                0.44,
                0.43,
                { life: 160, hand: 190 },
                { life: 160, hand: 56, creatures: 180 },
            ],
            [
                "cast Lightning Bolt targeting opponent",
                40,
                0.4,
                0.41,
                0.4,
                { life: 160, hand: 130 },
                { life: 136, hand: 56, creatures: 180 },
            ],
        ],
        {
            chosen: "cast Lightning Bolt targeting Ragavan, Nimble Pilferer",
            playbook: {
                kind: "remote",
                weight: 1,
                confidence: 0.3,
                pull: 0.22,
                proposal: "cast Thoughtseize targeting opponent",
                nearestDistance: 41,
                entries: [
                    judge(2, 41, 0.12),
                    judge(7, 55, 0),
                    judge(9, 58, 0.4),
                ],
                followed: false,
                ms: 71,
                policy: {
                    margin: 0.24,
                    runnersUp: [
                        {
                            label: "cast Lightning Bolt targeting Ragavan, Nimble Pilferer",
                            margin: 0.24,
                        },
                        { label: "pass", margin: 1.94 },
                    ],
                    likeness: "cast Thoughtseize targeting opponent",
                    likenessConfidence: 0.31,
                },
            },
        }
    ),
    trace(
        [
            [
                "pass",
                201,
                0.08,
                0.39,
                0.24,
                {
                    life: 160,
                    hand: 155.126,
                    permanents: 5.099,
                    mana: 11.012,
                    flexibility: 11.878,
                },
                OPP,
            ],
            [
                "cast Summoner's Pact",
                115,
                0.08,
                0.09,
                0.08,
                {
                    life: 160,
                    hand: 244.063,
                    permanents: 5.099,
                    mana: 11.012,
                    flexibility: 5.939,
                    graveyardReach: 4.889,
                },
                OPP,
                -1e6,
            ],
        ],
        {
            chosen: "pass",
            playbook: {
                kind: "remote",
                weight: 1,
                confidence: 0.03,
                pull: 0.78,
                proposal: "pass",
                nearestDistance: 62,
                entries: [judge(4, 62, 0), judge(10, 70, 0)],
                followed: true,
                ms: 71,
                policy: {
                    margin: 1.321,
                    runnersUp: [
                        { label: "cast Summoner's Pact", margin: 1.321 },
                    ],
                    likeness: "cast Summoner's Pact",
                    likenessConfidence: 0.02,
                },
            },
        }
    ),
];

export const TRACE_SAMPLES: AiTraceRecord[] = TRACES.map((t, i) => ({
    id: -1 - i,
    trace: t,
    via: i === 0 ? "inline" : "worker",
    at: 0,
}));
