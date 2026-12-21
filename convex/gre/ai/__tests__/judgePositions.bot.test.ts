// The Judge instrument's engine half (issue #11332, ADR 0187): a Verdict's
// position rendered for a language model. Real registry positions, built
// through the same `buildVerdictState` the Brain is graded on.
import { describe, expect, it } from "vitest";
import { tryGetDefinition } from "../../../cards";
import { BLADE_SCENARIOS } from "../blade/registry";
import { seatPlayerId } from "../blade/matcher";
import {
    agreesWithVerdict,
    buildVerdictState,
    verdictsFromRegistry,
    type Verdict,
} from "../verdicts";
import { judgeCandidatesOf, judgePositionOf } from "../verdicts/judgePositions";
import { manaPoolSymbols, renderJudgeBoard } from "../verdicts/judgeBoard";
import type { JudgePosition } from "../verdicts/judgePosition";
import type { Move } from "../../moves";

const MUST = BLADE_SCENARIOS.filter((s) => s.tier === "must");
const VERDICTS = verdictsFromRegistry(MUST).verdicts;

// One rendering per verdict, shared by the sweeps below: each is a real
// position build, and the sweeps read the same rows.
const ROWS = new Map<string, ReturnType<typeof judgePositionOf>>();
function rowOf(verdict: Verdict): ReturnType<typeof judgePositionOf> {
    let row = ROWS.get(verdict.id);
    if (!row) {
        row = judgePositionOf(verdict);
        ROWS.set(verdict.id, row);
    }
    return row;
}

function rendered(verdict: Verdict): JudgePosition {
    const row = rowOf(verdict);
    if ("error" in row) throw new Error(`${verdict.id}: ${row.error}`);
    return row;
}

describe("judgePositionOf — the position a model reads", () => {
    it("grades every shown candidate as the Brain is graded, and shows each recorded candidate exactly once", () => {
        let checked = 0;
        for (let i = 0; i < VERDICTS.length; i++) {
            const verdict = VERDICTS[i];
            const row = rowOf(verdict);
            if ("error" in row) continue;
            const covered = row.candidates
                .flatMap((c) => c.verdictIndexes)
                .sort((a, b) => a - b);
            expect(covered).toEqual(verdict.candidates.map((_, k) => k));
            for (let k = 0; k < row.candidates.length; k++) {
                const c = row.candidates[k];
                expect(c.agrees).toBe(
                    agreesWithVerdict(verdict, c.verdictIndexes[0])
                );
            }
            const labels = row.candidates.map((c) => c.label);
            expect(new Set(labels).size).toBe(labels.length);
            checked++;
        }
        // The sweep must have read real positions, not skipped them all.
        expect(checked).toBeGreaterThan(VERDICTS.length / 2);
    }, 600_000);

    it("never names a seat by the harness's name, and never shows a move key (issue #11967)", () => {
        let roles = 0;
        for (const verdict of VERDICTS) {
            const row = rowOf(verdict);
            if ("error" in row) continue;
            for (const { label } of row.candidates) {
                expect(label).not.toMatch(/Blade P[12]/);
                expect(label).not.toContain('{"');
                if (/\b(you|the opponent)\b/.test(label)) roles++;
            }
        }
        // The sweep must have shown seats by role somewhere, not none at all.
        expect(roles).toBeGreaterThan(0);
    }, 600_000);

    it("shows the deciding seat its own hand and the opponent's only as a count", () => {
        const hit = VERDICTS.map((verdict) => {
            const state = buildVerdictState(verdict);
            const seat = seatPlayerId(state, verdict.seat);
            const opp = state.players.find((p) => p.id !== seat)!;
            const mine = state.players.find((p) => p.id === seat)!;
            // A name the seat may know some other way is no evidence.
            const elsewhere = new Set(
                [
                    ...state.players.flatMap((p) => [
                        ...p.battlefield,
                        ...p.graveyard,
                        ...p.exile,
                        ...p.library,
                    ]),
                    ...mine.hand,
                    ...state.stack,
                ].map((c) => (c.card as { id?: string }).id)
            );
            const known = (verdict.deckKnowledge ?? []).flatMap((k) => k.cards);
            const secret = opp.hand
                .map((c) => tryGetDefinition((c.card as { id: string }).id))
                .filter(
                    (d) =>
                        d !== null &&
                        !elsewhere.has(d.id) &&
                        !known.includes(d.name)
                )
                .map((d) => d!.name);
            const shown = mine.hand
                .map((c) => tryGetDefinition((c.card as { id: string }).id))
                .filter((d) => d !== null)
                .map((d) => d!.name);
            return { verdict, opp, secret, shown };
        }).find((x) => x.secret.length > 0 && x.shown.length > 0);
        if (!hit) throw new Error("no must entry with a secret opponent hand");
        const board = rendered(hit.verdict).board;
        for (const name of hit.shown) expect(board).toContain(name);
        for (const name of hit.secret) expect(board).not.toContain(name);
        expect(board).toContain(`Hand: ${hit.opp.hand.length} cards`);
    }, 600_000);
});

describe("judgeCandidatesOf — what tells candidates apart", () => {
    const pass = { kind: "pass" } as Move;
    const verdict = {
        answer: { kind: "right" as const, rightIndexes: [1] },
    };
    const none = () => [];

    it("collapses twins into one shown candidate graded as its first member", () => {
        const shown = judgeCandidatesOf(
            verdict,
            [pass, pass, pass],
            () => "attack",
            () => "same",
            none,
            () => "attack"
        );
        expect(shown).toHaveLength(1);
        expect(shown[0].verdictIndexes).toEqual([0, 1, 2]);
        expect(shown[0].agrees).toBe(false);
    });

    it("tells identical texts apart by the facts they do not share, in words (issue #11967)", () => {
        let n = 0;
        const details = [
            ["tapping Forest, Island", "sacrifice Goblin"],
            ["tapping Island, Forest", "sacrifice Goblin"],
            ["tapping Forest, Island", "sacrifice Elf"],
        ];
        let d = 0;
        const shown = judgeCandidatesOf(
            verdict,
            [pass, pass, pass],
            () => "cast Fireblast",
            () => String(n++),
            () => details[d++],
            () => "cast Fireblast"
        );
        expect(shown.map((c) => c.label)).toEqual([
            "cast Fireblast (tapping Forest, Island; sacrifice Goblin)",
            "cast Fireblast (tapping Island, Forest; sacrifice Goblin)",
            "cast Fireblast (tapping Forest, Island; sacrifice Elf)",
        ]);
        expect(shown.map((c) => c.agrees)).toEqual([false, true, false]);
    });

    it("shows the same move with identical-looking copies as one, labelled as the first (issue #11967)", () => {
        let n = 0;
        const ids = ["131", "132", "133"];
        let l = 0;
        const shown = judgeCandidatesOf(
            verdict,
            [pass, pass, pass],
            () => `cast Shock → Savannah Lions [${ids[l++]}]`,
            () => String(n++),
            () => ["tapping Mountain"],
            () => "cast Shock → Savannah Lions 2/1"
        );
        expect(shown).toEqual([
            {
                label: "cast Shock → Savannah Lions [131]",
                verdictIndexes: [0, 1, 2],
                agrees: false,
            },
        ]);
    });

    it("keeps copies apart that look different, each by its id (issue #11967)", () => {
        let n = 0;
        let l = 0;
        let v = 0;
        const sights = ["2/1", "2/1 (tapped)"];
        const shown = judgeCandidatesOf(
            verdict,
            [pass, pass],
            () => `cast Shock → Savannah Lions [${131 + l++}]`,
            () => String(n++),
            none,
            () => `cast Shock → Savannah Lions ${sights[v++]}`
        );
        expect(shown.map((c) => c.label)).toEqual([
            "cast Shock → Savannah Lions [131]",
            "cast Shock → Savannah Lions [132]",
        ]);
    });

    it("grades an alternative a Preferred grade accepts as agreement (PRD issue #11330 story 5)", () => {
        let n = 0;
        let l = 0;
        const shown = judgeCandidatesOf(
            {
                ...verdict,
                reading: { grade: "preferred", acceptedIndexes: [2] },
            },
            [pass, pass, pass],
            () => `attack ${l++}`,
            () => String(n++),
            none,
            () => `attack ${l++}`
        );
        expect(shown.map((c) => c.agrees)).toEqual([false, true, true]);
    });
});

// CR 601.2g — mana abilities are activated while a cost is paid: floating a
// doomed source's mana and then spending it is that payment, not a decision
// of its own. The Judge is shown the spender; the float stays only when the
// Verdict's answer names one.
describe("judgeCandidatesOf — a doomed-source float is no candidate of its own", () => {
    const float = (i: number) =>
        ({
            kind: "activate-mana-ability",
            cardInstanceId: "relic",
            manaChoiceIndex: i,
        }) as Move;
    const converter = {
        kind: "activate-ability",
        cardInstanceId: "converter",
        abilityId: "draw",
    } as unknown as Move;
    const decisionCost = {
        kind: "activate-mana-ability",
        cardInstanceId: "altar",
        abilityId: "sac",
    } as Move;
    const pass = { kind: "pass" } as Move;
    const moves = [float(0), float(1), converter, decisionCost, pass];
    const named = (m: Move) => `${m.kind} ${moves.indexOf(m)}`;
    const show = (verdict: Parameters<typeof judgeCandidatesOf>[0]) =>
        judgeCandidatesOf(verdict, moves, named, named, () => [], named);

    it("hides every float when the answer is the activation its mana pays for", () => {
        const shown = show({
            answer: { kind: "right", rightIndexes: [2] },
        });
        expect(shown.flatMap((c) => c.verdictIndexes)).toEqual([2, 3, 4]);
        expect(
            shown.filter((c) => c.agrees).map((c) => c.verdictIndexes)
        ).toEqual([[2]]);
    });

    it("keeps every float when the answer is itself a float", () => {
        const shown = show({
            answer: { kind: "right", rightIndexes: [1] },
        });
        expect(shown.flatMap((c) => c.verdictIndexes)).toEqual([0, 1, 2, 3, 4]);
    });

    it("keeps every float when an accepted alternative is one", () => {
        const shown = show({
            answer: { kind: "right", rightIndexes: [2] },
            reading: { grade: "preferred", acceptedIndexes: [0] },
        });
        expect(shown.flatMap((c) => c.verdictIndexes)).toEqual([0, 1, 2, 3, 4]);
    });
});

describe("the floating mana pool (issue #12382)", () => {
    it("writes the pool as one mana symbol per mana, never a count that reads as a mana cost", () => {
        const verdict = VERDICTS[0];
        const state = buildVerdictState(verdict);
        const seat = seatPlayerId(state, verdict.seat);
        const withPool = (pool: Record<string, number>) => ({
            ...state,
            players: state.players.map((p) =>
                p.id === seat
                    ? { ...p, manaPool: { ...p.manaPool, ...pool } }
                    : p
            ),
        });
        // One green is {G} — not "1G", which reads as {1}{G}, two mana.
        const one = renderJudgeBoard(withPool({ G: 1 }), seat);
        expect(one).toContain("mana pool {G}");
        expect(one).not.toMatch(/mana pool \d/);
        // A mixed pool, in WUBRG order, colourless last.
        expect(
            renderJudgeBoard(withPool({ G: 2, R: 1, C: 1 }), seat)
        ).toContain("mana pool {R}{G}{G}{C}");
        expect(manaPoolSymbols({})).toBe("");
        expect(manaPoolSymbols({ G: 0, W: 0 })).toBe("");
    }, 600_000);
});

describe("player counters on the status line (CR 122.1)", () => {
    it("writes every player counter the state holds, for both seats", () => {
        const verdict = VERDICTS[0];
        const state = buildVerdictState(verdict);
        const seat = seatPlayerId(state, verdict.seat);
        const withCounters = {
            ...state,
            players: state.players.map((p) =>
                p.id === seat
                    ? { ...p, energyCounters: 4, experienceCounters: 2 }
                    : { ...p, poisonCounters: 3, energyCounters: 1 }
            ),
        };
        const board = renderJudgeBoard(withCounters, seat);
        const statusOf = (who: string) => {
            const lines = board.split("\n");
            return lines[lines.findIndex((l) => l.startsWith(`## ${who}`)) + 1];
        };
        expect(statusOf("YOU")).toMatch(/energy 4/);
        expect(statusOf("YOU")).toMatch(/experience 2/);
        expect(statusOf("OPPONENT")).toMatch(/poison 3/);
        expect(statusOf("OPPONENT")).toMatch(/energy 1/);
        expect(statusOf("OPPONENT")).not.toMatch(/experience/);
    }, 600_000);
});
