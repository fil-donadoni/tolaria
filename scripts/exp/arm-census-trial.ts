// EXPERIMENT ONLY — issue #11173, the Arm Census trial run (PRD issue #11172).
// Lives on `exp/arm-census-trial`, never merged.
//
//   bun scripts/exp/arm-census-trial.ts play <format> <outDir>
//   bun scripts/exp/arm-census-trial.ts read <outDir>
//
// `play` seats one seeded pairing of <format> (premodern | modern | cube) and
// plays it headless. At every root decision the deciding seat searches its
// WIRE viewpoint (projectPublicState → projectedToGameState, with both
// decklists as Deck Knowledge, i.e. the `expert` informed knobs); on one real
// root decision in three the same root is re-searched under every arm. The
// game continues with the base arm's move. One JSON line per decision.

import { appendFileSync, mkdirSync, readFileSync, readdirSync } from "node:fs";
import { cpus, loadavg } from "node:os";
import { join } from "node:path";
import { tryGetCardByName } from "../../convex/cards/catalogue";
import {
    createInitialGameState,
    makeRng,
    type GameState,
} from "../../convex/gre";
import { projectPublicState } from "../../convex/gameProjections";
import { projectedToGameState } from "../../convex/gre/ai/stateAdapter";
import { searchWithTrace, moveKey } from "../../convex/gre/search";
import {
    setSearchVariant,
    type TrueHandModel,
} from "../../convex/gre/ai/searchVariant";
import { PLACEHOLDER_CARD_ID } from "../../convex/gre/constants";
import type { DeckKnowledgeBySeat } from "../../convex/gre/deckKnowledge";
import {
    deckToPlayerInput,
    type SeatableDeck,
} from "../../src/lib/ai/selfplay/decks";
import { runHeadlessGame } from "../../src/lib/ai/selfplay/playGame";

const ROOT = join(import.meta.dir, "..", "..");
const ITERATIONS = 1320; // `expert` Difficulty budget, never wall-clock
const PAIRING_SEED = 11173;
const SAMPLE_EVERY = 3;
const PLACEBO_MASK = 0x5a5a5a5;
const JUDGE_MASK = 0x3c3c3c3;

type Format = "premodern" | "modern" | "cube";
type ListRow = { count: number; name: string };

function resolveName(name: string) {
    const front = name.split(" // ")[0];
    return (
        tryGetCardByName(name) ??
        (front !== name ? tryGetCardByName(front) : null)
    );
}

function seatable(
    id: string,
    name: string,
    rows: readonly ListRow[],
    format: SeatableDeck["format"]
): { deck: SeatableDeck | null; unresolved: string[] } {
    const cards: { cardId: string; cardName: string }[] = [];
    const unresolved: string[] = [];
    for (let r = 0; r < rows.length; r++) {
        const def = resolveName(rows[r].name);
        if (!def) {
            unresolved.push(rows[r].name);
            continue;
        }
        for (let i = 0; i < rows[r].count; i++)
            cards.push({ cardId: def.id, cardName: def.name });
    }
    return unresolved.length
        ? { deck: null, unresolved }
        : { deck: { id, name, format, cards }, unresolved };
}

const MODERN_PRESET_PLAYABLE = ["living-end", "merfolk", "neobrand", "tron"];

/** The format's pool, in file order, playable lists only. */
export function pool(format: Format): {
    decks: SeatableDeck[];
    skipped: string[];
} {
    const read = (f: string) =>
        JSON.parse(readFileSync(join(ROOT, f), "utf8")) as {
            decks: {
                slug: string;
                name: string;
                main?: ListRow[];
                cards?: string[];
            }[];
        };
    let raw: { slug: string; name: string; rows: ListRow[] }[];
    let fid: SeatableDeck["format"];
    if (format === "premodern") {
        raw = read("data/premodern-metagame-decks.json").decks.map((d) => ({
            slug: d.slug,
            name: d.name,
            rows: d.main!,
        }));
        fid = "premodern";
    } else if (format === "modern") {
        const meta = read("data/modern-metagame-decks.json").decks;
        const presets = read("data/modern-preset-decks.json").decks.filter(
            (d) => MODERN_PRESET_PLAYABLE.includes(d.slug)
        );
        raw = [...meta, ...presets].map((d) => ({
            slug: d.slug,
            name: d.name,
            rows: d.main!,
        }));
        fid = "modern";
    } else {
        raw = read("scripts/exp/vintage-cube-lists.json").decks.map((d) => ({
            slug: d.slug,
            name: d.name,
            rows: d.cards!.map((name) => ({ count: 1, name })),
        }));
        fid = "freeform";
    }
    const decks: SeatableDeck[] = [];
    const skipped: string[] = [];
    for (let i = 0; i < raw.length; i++) {
        const s = seatable(raw[i].slug, raw[i].name, raw[i].rows, fid);
        if (s.deck) decks.push(s.deck);
        else skipped.push(`${raw[i].slug}: ${s.unresolved.join(", ")}`);
    }
    return { decks, skipped };
}

const FORMATS: Format[] = ["premodern", "modern", "cube"];

/** One seeded pairing per format, inside the format. */
export function pairing(format: Format): [SeatableDeck, SeatableDeck] {
    const rng = makeRng(PAIRING_SEED + FORMATS.indexOf(format));
    const { decks } = pool(format);
    const a = Math.floor(rng() * decks.length);
    let b = Math.floor(rng() * (decks.length - 1));
    if (b >= a) b++;
    return [decks[a], decks[b]];
}

// ── play ────────────────────────────────────────────────────────────────────

type ArmName =
    | "base"
    | "null"
    | "placebo"
    | "clairvoyant"
    | "dose25"
    | "dose50"
    | "judge";

function play(format: Format, outDir: string): void {
    mkdirSync(outDir, { recursive: true });
    const out = join(outDir, `${format}.jsonl`);
    const emit = (o: unknown) => appendFileSync(out, JSON.stringify(o) + "\n");
    const [deckA, deckB] = pairing(format);
    const players = [
        deckToPlayerInput(deckA, 0, "A"),
        deckToPlayerInput(deckB, 1, "B"),
    ];
    const gameSeed = PAIRING_SEED * 10 + FORMATS.indexOf(format);
    const state = createInitialGameState(players, gameSeed);
    const knowledge: DeckKnowledgeBySeat = [
        { playerId: "A", cardIds: deckA.cards.map((c) => c.cardId) },
        { playerId: "B", cardIds: deckB.cards.map((c) => c.cardId) },
    ];
    emit({
        type: "header",
        format,
        deckA: deckA.id,
        deckB: deckB.id,
        gameSeed,
        pairingSeed: PAIRING_SEED + FORMATS.indexOf(format),
        iterations: ITERATIONS,
        sampleEvery: SAMPLE_EVERY,
        cpus: cpus().length,
        cpuModel: cpus()[0]?.model,
        load: loadavg(),
        startedAt: new Date().toISOString(),
    });

    let realIndex = 0;
    const realPerSeat: Record<string, number> = { A: 0, B: 0 };
    const started = Date.now();

    const searchFn = ((
        full: GameState,
        pid: string,
        _budget: unknown,
        seed: number,
        _dk: unknown,
        repetition: Parameters<typeof searchWithTrace>[5]
    ) => {
        const opp = full.players.find((p) => p.id !== pid)!;
        const wire = projectPublicState(full, 1, pid);
        const root = projectedToGameState(wire, knowledge, pid);
        // Wire-viewpoint fidelity: no opponent hidden-zone identity beyond
        // what the projection grants (`knownTo` the searcher).
        const rootOpp = root.players.find((p) => p.id === opp.id)!;
        const leakedIdentity = [...rootOpp.hand, ...rootOpp.library].filter(
            (c) =>
                String(c.card?.id ?? "") !== PLACEHOLDER_CARD_ID &&
                c.knownTo?.includes(pid) !== true
        ).length;
        const trueIds = new Set(opp.hand.map((c) => c.id));
        const leakedInstance = [...rootOpp.hand, ...rootOpp.library].filter(
            (c) => trueIds.has(c.id) && c.knownTo?.includes(pid) !== true
        ).length;
        const trueHand = opp.hand.map((c) => String(c.card.id));

        const run = (
            arm: ArmName,
            armSeed: number,
            model: TrueHandModel | null
        ) => {
            setSearchVariant(
                model ? { name: arm, opponentModel: model } : null
            );
            const t0 = performance.now();
            try {
                const r = searchWithTrace(
                    root,
                    pid,
                    { iterations: ITERATIONS },
                    armSeed,
                    knowledge,
                    repetition
                );
                return {
                    r,
                    ms: performance.now() - t0,
                    error: null as string | null,
                };
            } catch (e) {
                return {
                    r: null,
                    ms: performance.now() - t0,
                    error: String(e).slice(0, 300),
                };
            } finally {
                setSearchVariant(null);
            }
        };
        const th = (share: number): TrueHandModel => ({
            kind: "true-hand",
            hands: [{ playerId: opp.id, cardIds: trueHand }],
            share,
            opened: 0,
        });

        const base = run("base", seed, null);
        if (base.error) throw new Error(base.error);
        const trace = base.r!.trace;
        const move = base.r!.move;
        const real = trace !== null;
        const rec: Record<string, unknown> = {
            type: "decision",
            turn: full.turn,
            phase: full.phase,
            step: (full as { step?: string }).step,
            seat: pid,
            real,
            seed,
            kind: move?.kind ?? null,
            candidates: trace?.candidates.length ?? 0,
            leakedIdentity,
            leakedInstance,
            oppHandSize: opp.hand.length,
            base: {
                key: move ? moveKey(move) : null,
                ms: base.ms,
                it: trace?.iterationsCompleted ?? 0,
            },
            elapsedS: (Date.now() - started) / 1000,
        };
        if (real) {
            rec.realIndex = realIndex;
            realPerSeat[pid] = (realPerSeat[pid] ?? 0) + 1;
            if (realIndex % SAMPLE_EVERY === 0) {
                rec.sampled = true;
                const arms: [ArmName, number, TrueHandModel | null][] = [
                    ["null", seed, null],
                    ["placebo", seed ^ PLACEBO_MASK, null],
                    ["clairvoyant", seed, th(1)],
                    ["dose25", seed, th(0.25)],
                    ["dose50", seed, th(0.5)],
                    ["judge", seed ^ JUDGE_MASK, th(1)],
                ];
                let judgeMeans: Record<string, number> | null = null;
                for (let i = 0; i < arms.length; i++) {
                    const [name, s, m] = arms[i];
                    const res = run(name, s, m);
                    const mv = res.r?.move ?? null;
                    rec[name] = {
                        key: mv ? moveKey(mv) : null,
                        ms: res.ms,
                        it: res.r?.trace?.iterationsCompleted ?? 0,
                        error: res.error,
                    };
                    if (name === "judge" && res.r?.trace) {
                        judgeMeans = {};
                        const cs = res.r.trace.candidates;
                        for (let j = 0; j < cs.length; j++)
                            if (cs[j].visits > 0)
                                judgeMeans[moveKey(cs[j].move)] =
                                    cs[j].meanReward;
                    }
                }
                rec.judgeMeans = judgeMeans;
            }
            realIndex++;
        }
        emit(rec);
        return move;
    }) as unknown as Parameters<typeof runHeadlessGame>[4];

    const result = runHeadlessGame(
        state,
        { id: "A", budget: { iterations: ITERATIONS } },
        { id: "B", budget: { iterations: ITERATIONS } },
        gameSeed,
        searchFn
    );
    emit({
        type: "result",
        ...result,
        realDecisions: realIndex,
        realPerSeat,
        wallS: (Date.now() - started) / 1000,
        load: loadavg(),
        endedAt: new Date().toISOString(),
    });
}

// ── read ────────────────────────────────────────────────────────────────────

// oxlint-disable-next-line typescript/no-explicit-any -- exp-only reader over JSON lines
type Rec = Record<string, any>;

function flipRate(rows: Rec[], arm: string) {
    const ok = rows.filter((r) => r[arm]?.key != null && r.base.key != null);
    const flips = ok.filter((r) => r[arm].key !== r.base.key).length;
    return { flips, n: ok.length, rate: ok.length ? flips / ok.length : NaN };
}

function wilson(k: number, n: number) {
    if (n === 0) return [NaN, NaN];
    const z = 1.96;
    const p = k / n;
    const d = 1 + (z * z) / n;
    const c = (p + (z * z) / (2 * n)) / d;
    const h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
    return [c - h, c + h];
}

/** 95% percentile bootstrap, resampling GAMES (clusters). */
function clusterBoot(byGame: Rec[][], stat: (rows: Rec[]) => number, B = 4000) {
    const rng = makeRng(424242);
    const vals: number[] = [];
    for (let b = 0; b < B; b++) {
        const rows: Rec[] = [];
        for (let g = 0; g < byGame.length; g++)
            rows.push(...byGame[Math.floor(rng() * byGame.length)]);
        const v = stat(rows);
        if (Number.isFinite(v)) vals.push(v);
    }
    vals.sort((x, y) => x - y);
    return [
        vals[Math.floor(0.025 * vals.length)],
        vals[Math.floor(0.975 * vals.length)],
    ];
}

/** PRD § Staging sizing: decisions for 80% power (two-sided 5%) to tell
 *  p0 + 3 points from p0. */
export function decisionsNeeded(p0: number, d = 0.03) {
    const p1 = p0 + d;
    return Math.ceil((7.84 * (p0 * (1 - p0) + p1 * (1 - p1))) / (d * d));
}

function regret(r: Rec, arm: string): number | null {
    const m = r.judgeMeans as Record<string, number> | null;
    if (!m || r[arm]?.key == null) return null;
    const best = Math.max(...Object.values(m));
    const v = m[r[arm].key];
    return v === undefined ? null : best - v;
}

function read(outDir: string) {
    const files = readdirSync(outDir).filter((f) => f.endsWith(".jsonl"));
    const games = files.map((f) =>
        readFileSync(join(outDir, f), "utf8")
            .trim()
            .split("\n")
            .map((l) => JSON.parse(l) as Rec)
    );
    const sampledByGame = games.map((g) => g.filter((r) => r.sampled));
    const all = sampledByGame.flat();
    const arms = ["null", "placebo", "clairvoyant", "dose25", "dose50"];
    const report: Rec = { games: [] as Rec[], arms: {} as Rec };
    for (const g of games) {
        const h = g.find((r) => r.type === "header")!;
        const res = g.find((r) => r.type === "result");
        const dec = g.filter((r) => r.type === "decision");
        const real = dec.filter((r) => r.real);
        const samp = dec.filter((r) => r.sampled);
        const armMs: Rec = {};
        for (const a of ["base", ...arms, "judge"]) {
            const xs = (a === "base" ? real : samp)
                .map((r) => r[a]?.ms)
                .filter((x) => typeof x === "number");
            armMs[a] = xs.length
                ? xs.reduce((s, x) => s + x, 0) / xs.length / 1000
                : null;
        }
        report.games.push({
            format: h.format,
            deckA: h.deckA,
            deckB: h.deckB,
            gameSeed: h.gameSeed,
            result: res
                ? {
                      winner: res.winnerId,
                      reason: res.reason,
                      turns: res.turns,
                      plies: res.plies,
                      unhandled: res.unhandledExpectedInput,
                  }
                : "unfinished",
            realDecisions: real.length,
            realPerSeat: res?.realPerSeat,
            sampled: samp.length,
            meanSearchS: armMs,
            wallS: res?.wallS ?? dec.at(-1)?.elapsedS,
            leakedIdentity: dec.reduce(
                (s, r) => s + (r.leakedIdentity ?? 0),
                0
            ),
            leakedInstance: dec.reduce(
                (s, r) => s + (r.leakedInstance ?? 0),
                0
            ),
            iterationsShort: dec.filter((r) => r.real && r.base.it < ITERATIONS)
                .length,
            armErrors: samp.reduce(
                (s, r) =>
                    s + arms.concat("judge").filter((a) => r[a]?.error).length,
                0
            ),
            load: [h.load, res?.load],
        });
    }
    for (const a of arms) {
        const f = flipRate(all, a);
        report.arms[a] = {
            ...f,
            wilson95: wilson(f.flips, f.n),
            gameBoot95: clusterBoot(
                sampledByGame,
                (rows) => flipRate(rows, a).rate
            ),
        };
    }
    const signal = (rows: Rec[]) =>
        flipRate(rows, "clairvoyant").rate - flipRate(rows, "placebo").rate;
    report.signal = {
        point: signal(all),
        gameBoot95: clusterBoot(sampledByGame, signal),
    };
    const capture = (rows: Rec[]) =>
        (flipRate(rows, "dose50").rate - flipRate(rows, "placebo").rate) /
        signal(rows);
    report.dose50Capture = capture(all);
    const doseOnClair = (a: string) => {
        const fl = all.filter(
            (r) => r[a]?.key != null && r[a].key !== r.base.key
        );
        return {
            flips: fl.length,
            onClairvoyant: fl.filter((r) => r[a].key === r.clairvoyant?.key)
                .length,
        };
    };
    report.doseLandsOnClairvoyant = {
        dose25: doseOnClair("dose25"),
        dose50: doseOnClair("dose50"),
    };
    const reg = (a: string) => {
        const xs = all
            .map((r) => regret(r, a))
            .filter((x): x is number => x !== null);
        return {
            n: xs.length,
            mean: xs.reduce((s, x) => s + x, 0) / (xs.length || 1),
        };
    };
    report.regret = { base: reg("base"), placebo: reg("placebo") };
    const p0 = report.arms.placebo.rate;
    const realPerGame =
        report.games.reduce((s: number, g: Rec) => s + g.realDecisions, 0) /
        report.games.length;
    const need = decisionsNeeded(p0);
    const gamesNeeded = Math.ceil(need / realPerGame);
    report.sizing = {
        placebo: p0,
        decisionsNeeded: need,
        realDecisionsPerGame: realPerGame,
        gamesNeeded,
        seatingsPerDeck: (gamesNeeded * 2) / 48,
        sizingAtPlaceboCI: report.arms.placebo.wilson95.map((p: number) => {
            const n = decisionsNeeded(p);
            return {
                placebo: p,
                decisions: n,
                games: Math.ceil(n / realPerGame),
                seatingsPerDeck: (Math.ceil(n / realPerGame) * 2) / 48,
            };
        }),
    };
    console.log(JSON.stringify(report, null, 2));
}

if (import.meta.main) {
    const [cmd, a1, a2] = process.argv.slice(2);
    if (cmd === "play") play(a1 as Format, a2);
    else if (cmd === "read") read(a1);
    else if (cmd === "pairings") {
        for (const f of FORMATS) {
            const p = pool(f);
            const [x, y] = pairing(f);
            console.log(
                f,
                `pool=${p.decks.length}`,
                `skipped=${JSON.stringify(p.skipped)}`,
                "→",
                x.id,
                "vs",
                y.id
            );
        }
    } else {
        console.error(
            "usage: play <format> <outDir> | read <outDir> | pairings"
        );
        process.exit(2);
    }
}
