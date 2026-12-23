// `playbook:synthetic paired` / `paired-report` (issue #12396): the Playbook
// in real games, paired with and without. Pure: the games' lines, the model's
// answers and the owner's rulings in; the report and the owner's reading file
// out. The games are played by `src/lib/ai/selfplay/playbookPairedGames.ts`.
//
// What a moved decision is judged on: the Playbook's pick (the move the
// search played with the pull) against the Bot's own (the same search on the
// same root and seed without it). The model's answer and the owner's ruling
// are each read as one of four calls — the Playbook's pick right, the Bot's,
// both, or neither.

import type {
    PairedDecision,
    PairedGameOutcome,
} from "../../src/lib/ai/selfplay/playbookPairedGames";
import type { ReviewRuling } from "../../convex/playbookReviewFile";
import { reviewPositionBlock } from "../../convex/playbookReviewFile";
import { seededStream, type SampledRow } from "./playbook-synthetic";

/** A game line as the worker writes it: the outcome without its positions. */
export type PairedLine = Omit<PairedGameOutcome, "positions"> | PairedTimeout;

/** A game the main script killed at its time limit. */
export type PairedTimeout = {
    gameId: string;
    arm: PairedGameOutcome["arm"];
    side: PairedGameOutcome["side"];
    reason: "timeout";
};

export function isTimeout(line: PairedLine): line is PairedTimeout {
    return line.reason === "timeout";
}

/** Who a moved decision's judge calls right. */
export type MovedCall = "playbook" | "bot" | "both" | "neither";

export const MOVED_CALLS: readonly MovedCall[] = [
    "playbook",
    "bot",
    "both",
    "neither",
];

/** The model's call on a moved decision, from the Verdict indexes its move
 *  covers. */
export function modelCall(
    verdictIndexes: readonly number[],
    playbookPickIndex: number,
    ownPickIndex: number
): MovedCall {
    const pb = verdictIndexes.includes(playbookPickIndex);
    const own = verdictIndexes.includes(ownPickIndex);
    return pb && own ? "both" : pb ? "playbook" : own ? "bot" : "neither";
}

/** The owner's call, from a ruling on the reading file, whose `model` slot
 *  holds the Playbook's pick and whose Bot slot the Bot's own:
 *  - `model` — the Playbook's pick is right;
 *  - `other` — the owner's candidate is right: the Bot's own, or neither;
 *  - `both` — the Playbook's pick stands with the owner's candidate. */
export function ownerCall(
    ruling: Pick<ReviewRuling, "ruling" | "ownerIndexes">,
    ownPickIndex: number
): MovedCall {
    const own = (ruling.ownerIndexes ?? []).includes(ownPickIndex);
    if (ruling.ruling === "model") return "playbook";
    if (ruling.ruling === "other") return own ? "bot" : "neither";
    return own ? "both" : "playbook";
}

/** Wilson 95% interval of `k` in `n`, as percentages. */
export function wilson(k: number, n: number): [number, number] {
    if (n === 0) return [0, 100];
    const z = 1.96;
    const p = k / n;
    const d = 1 + (z * z) / n;
    const c = p + (z * z) / (2 * n);
    const h = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
    return [(100 * (c - h)) / d, (100 * (c + h)) / d];
}

/** The paired win rate (issue #13712): over the pairs decided in both arms,
 *  the mean of (win with − win without) in points, and its 95% interval
 *  (±1.96 standard errors of the pairs' differences). `null` interval under
 *  two pairs. */
export function pairedDifference(
    pairs: readonly { with: "win" | "loss"; without: "win" | "loss" }[]
): { n: number; points: number; interval: [number, number] | null } {
    const diffs = pairs.map(
        (p) => (p.with === "win" ? 1 : 0) - (p.without === "win" ? 1 : 0)
    );
    const n = diffs.length;
    const m = mean(diffs);
    if (n < 2) return { n, points: 100 * m, interval: null };
    const variance = diffs.reduce((s, d) => s + (d - m) ** 2, 0) / (n - 1);
    const half = 1.96 * Math.sqrt(variance / n);
    return {
        n,
        points: 100 * m,
        interval: [100 * (m - half), 100 * (m + half)],
    };
}

/** A deck's row is indicative under this many decisions (issue #13712). */
export const DECK_DECISIONS_READ = 150;

const signed = (x: number) => `${x < 0 ? "−" : "+"}${Math.abs(x).toFixed(1)}`;

const pct = (k: number, n: number) =>
    n === 0 ? "—" : `${((100 * k) / n).toFixed(1)}%`;
const frac = (k: number, n: number) => `${k}/${n} (${pct(k, n)})`;

function median(xs: readonly number[]): number {
    if (xs.length === 0) return 0;
    const s = [...xs].sort((a, b) => a - b);
    const m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function mean(xs: readonly number[]): number {
    return xs.length === 0 ? 0 : xs.reduce((s, x) => s + x, 0) / xs.length;
}

/** The distance bands moved rates are read in: the quintiles of the
 *  proposals' nearest distances, so each band holds a fifth of them. */
export function distanceBands(distances: readonly number[]): number[] {
    const s = [...distances].sort((a, b) => a - b);
    if (s.length === 0) return [];
    const cuts: number[] = [];
    for (let q = 1; q < 5; q++) {
        const cut = s[Math.min(s.length - 1, Math.floor((q * s.length) / 5))];
        if (cuts.length === 0 || cut > cuts[cuts.length - 1]) cuts.push(cut);
    }
    return cuts;
}

function bandOf(distance: number, cuts: readonly number[]): number {
    let b = 0;
    while (b < cuts.length && distance >= cuts[b]) b++;
    return b;
}

function bandLabel(b: number, cuts: readonly number[]): string {
    const lo = b === 0 ? 0 : cuts[b - 1];
    const hi = b < cuts.length ? cuts[b] : Infinity;
    return hi === Infinity
        ? `≥ ${lo.toFixed(1)}`
        : `${lo.toFixed(1)}–${hi.toFixed(1)}`;
}

/** A moved decision with its position's judgement, when it has one. */
export type JudgedMoved = {
    positionId: string;
    decisionClass: string;
    playbookPickIndex: number;
    ownPickIndex: number;
    model?: MovedCall;
    owner?: MovedCall;
};

/** Every moved decision of the `with` arm's played games. */
export function movedDecisions(
    lines: readonly PairedLine[]
): (PairedDecision & { gameId: string })[] {
    const out: (PairedDecision & { gameId: string })[] = [];
    for (const line of lines) {
        if (isTimeout(line) || line.arm !== "with") continue;
        for (const d of line.decisions) {
            if (d.playbook?.moved) out.push({ ...d, gameId: line.gameId });
        }
    }
    return out;
}

function table(header: string[], rows: string[][]): string[] {
    const widths = header.map((h, i) =>
        Math.max(h.length, ...rows.map((r) => r[i].length))
    );
    const line = (cells: string[]) =>
        `| ${cells.map((c, i) => c.padEnd(widths[i])).join(" | ")} |`;
    return [
        line(header),
        `| ${widths.map((w) => "-".repeat(w)).join(" | ")} |`,
        ...rows.map(line),
    ];
}

/** The report's aggregates, as markdown: no position, no board. */
export function formatPairedReport(input: {
    lines: readonly PairedLine[];
    judged: readonly JudgedMoved[];
}): string {
    const { lines, judged } = input;
    const byGame = new Map<
        string,
        Partial<Record<"with" | "without", PairedLine>>
    >();
    for (const line of lines) {
        const g = byGame.get(line.gameId) ?? {};
        g[line.arm] = line;
        byGame.set(line.gameId, g);
    }
    const games = [...byGame.values()];
    const exam = games.filter((g) => (g.with ?? g.without)?.side === "exam");
    const played = games.filter(
        (g) =>
            (g.with ?? g.without)?.side !== "exam" &&
            g.with !== undefined &&
            g.without !== undefined
    );
    const finished = (
        l: PairedLine | undefined
    ): l is Exclude<PairedLine, PairedTimeout> =>
        l !== undefined && !isTimeout(l);
    const withArm = played.map((g) => g.with).filter(finished);
    const withoutArm = played.map((g) => g.without).filter(finished);
    const timeouts = {
        with: played.filter((g) => g.with && isTimeout(g.with)).length,
        without: played.filter((g) => g.without && isTimeout(g.without)).length,
    };
    const out: string[] = [];
    out.push(
        "## The games",
        "",
        `- ${games.length} games planned; ${exam.length} on the exam side, never played; ${played.length} played in both arms.`,
        `- Killed at the time limit: ${timeouts.with} in the with arm, ${timeouts.without} in the without arm.`,
        ""
    );

    // Decisions and the Playbook's answers, with arm.
    const decisions = withArm.flatMap((g) => g.decisions);
    const classes = [...new Set(decisions.map((d) => d.decisionClass))].sort();
    const count = (ds: readonly PairedDecision[], o: string) =>
        ds.filter((d) => d.playbook?.outcome === o).length;
    out.push(
        "## The Playbook's answers (with arm, the focus deck's real decisions)",
        "",
        `${decisions.length} decisions in ${withArm.length} games: ${(decisions.length / Math.max(1, withArm.length)).toFixed(1)} a game.`,
        "",
        ...table(
            [
                "Decision Class",
                "decisions",
                "proposal",
                "hole",
                "proposal, no pull",
                "nothing",
            ],
            [...classes, "all"].map((cls) => {
                const ds =
                    cls === "all"
                        ? decisions
                        : decisions.filter((d) => d.decisionClass === cls);
                return [
                    cls === "all" ? "**all**" : cls,
                    String(ds.length),
                    frac(count(ds, "proposed"), ds.length),
                    frac(count(ds, "hole"), ds.length),
                    frac(count(ds, "no-pull"), ds.length),
                    frac(count(ds, "silent"), ds.length),
                ];
            })
        ),
        ""
    );
    const holes = new Map<string, number>();
    for (const d of decisions) {
        for (const k of d.playbook?.uncovered ?? []) {
            holes.set(k, (holes.get(k) ?? 0) + 1);
        }
    }
    if (holes.size > 0) {
        out.push(
            `Hole kinds: ${[...holes.entries()]
                .sort((a, b) => b[1] - a[1])
                .map(([k, n]) => `${k} ${n}`)
                .join(", ")}.`,
            ""
        );
    }

    // How often it moves the pick.
    const proposed = decisions.filter(
        (d) => d.playbook?.outcome === "proposed"
    );
    const moved = proposed.filter((d) => d.playbook?.moved);
    out.push(
        "## How often the Playbook moves the pick",
        "",
        `- Over every decision: ${frac(moved.length, decisions.length)}.`,
        `- Over the decisions it proposed on: ${frac(moved.length, proposed.length)}.`,
        "",
        ...table(
            ["Decision Class", "proposals", "moved", "moved / all decisions"],
            [...classes, "all"].map((cls) => {
                const all =
                    cls === "all"
                        ? decisions
                        : decisions.filter((d) => d.decisionClass === cls);
                const p = all.filter((d) => d.playbook?.outcome === "proposed");
                const m = p.filter((d) => d.playbook?.moved);
                return [
                    cls === "all" ? "**all**" : cls,
                    String(p.length),
                    frac(m.length, p.length),
                    frac(m.length, all.length),
                ];
            })
        ),
        ""
    );
    if (moved.length > 0) {
        const pairs = new Map<string, number>();
        for (const d of moved) {
            const key = `${d.playbook?.ownClass ?? "—"} → ${d.decisionClass}`;
            pairs.set(key, (pairs.get(key) ?? 0) + 1);
        }
        out.push(
            "What a moved pick was and became (the Bot's own class → the class played):",
            "",
            ...table(
                ["from → to", "moved"],
                [...pairs.entries()]
                    .sort(([a, m], [b, n]) => n - m || (a < b ? -1 : 1))
                    .map(([k, n]) => [k, String(n)])
            ),
            ""
        );
    }
    const cuts = distanceBands(proposed.map((d) => d.playbook?.distance ?? 0));
    if (proposed.length > 0) {
        out.push(
            "By the nearest entry's distance (bands are the proposals' fifths):",
            "",
            ...table(
                ["distance", "proposals", "moved", "mean pull"],
                Array.from({ length: cuts.length + 1 }, (_, b) => {
                    const p = proposed.filter(
                        (d) => bandOf(d.playbook?.distance ?? 0, cuts) === b
                    );
                    return [
                        bandLabel(b, cuts),
                        String(p.length),
                        frac(
                            p.filter((d) => d.playbook?.moved).length,
                            p.length
                        ),
                        mean(p.map((d) => d.playbook?.pull ?? 0)).toFixed(3),
                    ];
                })
            ),
            ""
        );
    }
    const movedAll = withArm.flatMap((g) =>
        g.decisions.filter((d) => d.playbook?.moved)
    );
    const skipped = new Map<string, number>();
    for (const d of movedAll) {
        const why = d.playbook?.skipped;
        if (why) skipped.set(why, (skipped.get(why) ?? 0) + 1);
    }
    out.push(
        `Moved decisions lowered as positions: ${movedAll.filter((d) => d.playbook?.positionId).length} of ${movedAll.length}${skipped.size > 0 ? ` (not lowered: ${[...skipped.entries()].map(([k, n]) => `${k} ${n}`).join(", ")})` : ""}; ${movedAll.filter((d) => d.playbook?.notCaptured?.length).length} of them lowered past a field the scenario cannot yet carry (ADR 0189, PRD issue #11509) — judged on the board without it, as the store's entries were.`,
        ""
    );

    // Who is right on moved decisions.
    const calls = (who: "model" | "owner") => {
        const rows = judged.filter((j) => j[who] !== undefined);
        const byClass = [...new Set(rows.map((r) => r.decisionClass))].sort();
        return table(
            [
                "Decision Class",
                "judged",
                ...MOVED_CALLS.map((c) => `${c} right`),
            ],
            [...byClass, "all"].map((cls) => {
                const rs =
                    cls === "all"
                        ? rows
                        : rows.filter((r) => r.decisionClass === cls);
                return [
                    cls === "all" ? "**all**" : cls,
                    String(rs.length),
                    ...MOVED_CALLS.map((c) =>
                        frac(rs.filter((r) => r[who] === c).length, rs.length)
                    ),
                ];
            })
        );
    };
    out.push(
        "## Who is right where the Playbook moved the pick",
        "",
        "The Playbook's pick is the move played with the pull; the Bot's is the same search's pick without it. Classes are the class of the Playbook's pick.",
        "",
        "**The model** (judge prompt, approved Guidelines, the Deck Primer):",
        "",
        ...calls("model"),
        "",
        "**The owner**, on the sample:",
        "",
        ...calls("owner"),
        ""
    );

    // Outcome.
    const decidedPairs = played.filter(
        (g) =>
            finished(g.with) &&
            finished(g.without) &&
            g.with.result !== null &&
            g.without.result !== null
    ) as {
        with: Exclude<PairedLine, PairedTimeout>;
        without: Exclude<PairedLine, PairedTimeout>;
    }[];
    const wins = (arm: "with" | "without") =>
        decidedPairs.filter((g) => g[arm].result === "win").length;
    const n = decidedPairs.length;
    const [wl, wh] = wilson(wins("with"), n);
    const [ol, oh] = wilson(wins("without"), n);
    const flippedUp = decidedPairs.filter(
        (g) => g.with.result === "win" && g.without.result === "loss"
    ).length;
    const flippedDown = decidedPairs.filter(
        (g) => g.with.result === "loss" && g.without.result === "win"
    ).length;
    out.push(
        "## Outcome (reported, not decisive at this game count)",
        "",
        `Over the ${n} games decided in both arms:`,
        "",
        ...table(
            ["arm", "focus deck wins", "95% interval"],
            [
                [
                    "without the Playbook",
                    frac(wins("without"), n),
                    `${ol.toFixed(1)}–${oh.toFixed(1)}%`,
                ],
                [
                    "with the Playbook",
                    frac(wins("with"), n),
                    `${wl.toFixed(1)}–${wh.toFixed(1)}%`,
                ],
            ]
        ),
        "",
        `Pairs whose result differs: ${flippedUp} won only with the Playbook, ${flippedDown} only without.`,
        ""
    );
    const resultsOf = (g: (typeof decidedPairs)[number]) => ({
        with: g.with.result as "win" | "loss",
        without: g.without.result as "win" | "loss",
    });
    const diff = pairedDifference(decidedPairs.map(resultsOf));
    out.push(
        `Paired win rate, with − without: ${signed(diff.points)} points${diff.interval ? ` (95% interval ${signed(diff.interval[0])} to ${signed(diff.interval[1])})` : ""} over ${diff.n} pairs.`,
        ""
    );

    // Per focus deck, a field round only.
    const decks = [...new Set(withArm.map((g) => g.focus))].sort();
    if (decks.length > 1) {
        const rows = decks.map((deck) => {
            const ds = withArm
                .filter((g) => g.focus === deck)
                .flatMap((g) => g.decisions);
            return {
                deck,
                decisions: ds.length,
                moved: ds.filter((d) => d.playbook?.moved).length,
                pairs: decidedPairs
                    .filter((g) => g.with.focus === deck)
                    .map(resultsOf),
            };
        });
        const read = rows.filter((r) => r.decisions >= DECK_DECISIONS_READ);
        const rest = rows.filter((r) => r.decisions < DECK_DECISIONS_READ);
        const line = (name: string, rs: typeof rows) => {
            const pairs = rs.flatMap((r) => r.pairs);
            const total = rs.reduce((s, r) => s + r.decisions, 0);
            const won = (arm: "with" | "without") =>
                pairs.filter((p) => p[arm] === "win").length;
            return [
                name,
                String(total),
                frac(
                    rs.reduce((s, r) => s + r.moved, 0),
                    total
                ),
                String(pairs.length),
                `${won("with")}/${pairs.length}`,
                `${won("without")}/${pairs.length}`,
            ];
        };
        out.push(
            `## Per deck (${DECK_DECISIONS_READ} decisions or more)`,
            "",
            ...table(
                [
                    "focus deck",
                    "decisions",
                    "moved",
                    "pairs",
                    "won with",
                    "won without",
                ],
                [
                    ...read.map((r) => line(r.deck, [r])),
                    ...(rest.length > 0
                        ? [line(`the other ${rest.length} decks`, rest)]
                        : []),
                ]
            ),
            ""
        );
    }

    // Wall-clock.
    const msWith = withArm.flatMap((g) => g.decisions.map((d) => d.ms));
    const msWithout = withoutArm.flatMap((g) => g.decisions.map((d) => d.ms));
    const msCounter = withArm.flatMap((g) =>
        g.decisions
            .map((d) => d.playbook?.counterfactualMs)
            .filter((x): x is number => x !== undefined)
    );
    out.push(
        "## Wall-clock per decision",
        "",
        ...table(
            ["arm", "decisions", "mean ms", "median ms"],
            [
                [
                    "without the Playbook",
                    String(msWithout.length),
                    mean(msWithout).toFixed(0),
                    median(msWithout).toFixed(0),
                ],
                [
                    "with the Playbook (asking included)",
                    String(msWith.length),
                    mean(msWith).toFixed(0),
                    median(msWith).toFixed(0),
                ],
            ]
        ),
        "",
        `The measurement's own second search (the Bot's pick without the pull, ${msCounter.length} decisions, mean ${mean(msCounter).toFixed(0)} ms) is not counted in either arm.`,
        ""
    );
    return out.join("\n");
}

/** The owner's reading file: `n` moved decisions, the classes taking turns
 *  (seeded), each with the Playbook's pick in the `model` slot and the Bot's
 *  own in the Bot's. The model's answer is never shown: the owner rules
 *  blind to it. */
export function pairedOwnerSample(
    rows: readonly (SampledRow & {
        playbookPickIndex: number;
        distance: number | null;
        pull: number | null;
        notCaptured?: string[];
    })[],
    n: number,
    seed: number
): string {
    const next = seededStream(seed);
    const byClass = new Map<string, (typeof rows)[number][]>();
    for (const r of [...rows].sort((a, b) =>
        a.position.positionId < b.position.positionId ? -1 : 1
    )) {
        const cls = r.position.stratumClass;
        byClass.set(cls, [...(byClass.get(cls) ?? []), r]);
    }
    for (const [cls, list] of byClass) {
        const s = [...list];
        for (let i = s.length - 1; i > 0; i--) {
            const j = Math.floor(next() * (i + 1));
            [s[i], s[j]] = [s[j], s[i]];
        }
        byClass.set(cls, s);
    }
    const picked: (typeof rows)[number][] = [];
    const order = [...byClass.keys()].sort();
    while (picked.length < n && order.some((c) => byClass.get(c)!.length > 0)) {
        for (const c of order) {
            const r = byClass.get(c)!.shift();
            if (r && picked.length < n) picked.push(r);
        }
    }
    const out: string[] = [
        `# ${picked.length} decisions the Playbook moved`,
        "",
        "Upload this file to the Playbook review on /admin/verdicts. In each position the board's **model** mark is the Playbook's pick (the move the Bot played with the Playbook), and the **Bot** mark is the Bot's own pick at the same position without it. Rule which is right: \"the model was right\" means the Playbook's pick. Private: never committed.",
        "",
    ];
    picked.forEach((r, i) => {
        const where = (idx: number) =>
            r.judge.candidates.findIndex((c) => c.verdictIndexes.includes(idx));
        const pb = where(r.playbookPickIndex);
        const reasoning = `The Playbook's proposal: nearest entry at distance ${r.distance?.toFixed(1) ?? "?"}, pull ${r.pull?.toFixed(3) ?? "?"}. This slot is the Playbook's pick, not a model's answer.`;
        out.push(
            `## ${i + 1}. ${r.position.stratumClass} — ${r.position.deck} vs ${r.position.opponentDeck} — ${r.position.positionId}`,
            "",
            "```",
            r.judge.board,
            "```",
            "",
            ...(r.notCaptured?.length
                ? [
                      `Not on this board (the position carried it, the scenario cannot yet — PRD issue #11509): ${r.notCaptured.join("; ")}.`,
                      "",
                  ]
                : []),
            ...r.judge.candidates.map(
                (c, k) =>
                    `${k + 1}. ${c.label}${k === pb ? "  ← Playbook" : ""}${c.verdictIndexes.includes(r.position.botPickIndex) ? "  ← Bot" : ""}`
            ),
            "",
            reviewPositionBlock({
                positionId: r.position.positionId,
                decisionClass: r.position.stratumClass,
                pool: r.position.pool,
                deck: r.position.deck,
                plan: r.position.plan,
                opponentDeck: r.position.opponentDeck,
                spec: r.position.spec,
                seat: "me",
                candidates: r.judge.candidates,
                model: {
                    verdictIndexes:
                        pb >= 0
                            ? r.judge.candidates[pb].verdictIndexes
                            : [r.playbookPickIndex],
                    reasoning,
                    factors: [],
                    textsRead: [],
                },
                botPickIndex: r.position.botPickIndex,
            }),
            ""
        );
    });
    return out.join("\n");
}
