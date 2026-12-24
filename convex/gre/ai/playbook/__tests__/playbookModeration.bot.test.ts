// The moderation of a designated player's decision (ADR 0187 Amendment II,
// issue #11718): no record becomes an entry without a ruling that admits it,
// an exam-side record never does, every ruling names its record, model,
// prompt version and reason, and the report counts per source and reason.

import { describe, expect, it } from "vitest";
import { BLADE_SCENARIOS } from "../../blade/registry";
import { verdictFromScenario } from "../../verdicts/registrySource";
import {
    designatedDecisionBytes,
    designatedDecisionObjectName,
    designatedDecisionOf,
    parseDesignatedDecision,
    readDesignatedDecisions,
    type DesignatedDecision,
} from "../designated";
import { designatedEntryOf } from "../designatedEntry";
import type { PlaybookEntry } from "../types";
import {
    MODERATION_PROMPT_VERSION,
    NO_MODEL,
    admittingRulingProblem,
    designatedRulingFileName,
    designatedRulingProblem,
    moderationTally,
    parseDesignatedRuling,
    selectAdmittedDesignated,
    type DesignatedRuling,
} from "../moderation";
import { sealedGamesOf, withoutSealedGames } from "../sealedGames";
import { playbookSideOfGame } from "../split";
import { putAttestation, putVerdict } from "../../../../verdictStore";
import { createMemoryVerdictStore } from "../../../../verdictStoreMemory";

const SOURCE = "happy-otter-123:u1";

function gameOnSide(side: "playbook" | "exam"): string {
    for (let i = 0; ; i++) {
        const id = `designated-test-game-${i}`;
        if (playbookSideOfGame(id) === side) return id;
    }
}

/** A real position: a land in hand on an empty board, candidates `pass` and
 *  `play Forest`; the player played the land. */
function recordIn(gameId: string, source = SOURCE): DesignatedDecision {
    const scenario = BLADE_SCENARIOS.find(
        (s) =>
            s.label ===
            "positive-control: plays its only land on an empty board"
    );
    if (!scenario) throw new Error("blade entry missing");
    const lowered = verdictFromScenario(scenario);
    if (!("verdict" in lowered)) throw new Error("no Verdict");
    const v = lowered.verdict;
    const played = v.candidates.findIndex((c) => c.key !== "pass");
    const out = designatedDecisionOf(
        {
            spec: v.spec,
            candidates: v.candidates,
            playedIndex: played,
            gameId,
            seq: 9,
        },
        source,
        1_700_000_000_000
    );
    if (!("decision" in out)) throw new Error(out.refused);
    return out.decision;
}

function rulingOf(
    record: DesignatedDecision,
    over: Partial<DesignatedRuling> = {}
): DesignatedRuling {
    return {
        schema: 1,
        recordId: record.id,
        source: record.source,
        side: record.side,
        gameId: record.gameId,
        seq: record.seq,
        ruling: "admitted",
        reason: "model-agrees",
        explanation: "The land costs nothing and develops the mana.",
        rightIndexes: [record.playedIndex],
        model: "claude-opus-5-5",
        effort: "high",
        promptVersion: MODERATION_PROMPT_VERSION,
        textsRead: [],
        modelPickIndexes: [record.playedIndex],
        reasoning: "Play the land.",
        factors: ["mana", "tempo", "no downside"],
        ruledAt: "2026-12-05T00:00:00.000Z",
        ...over,
    };
}

const OPTIONS = { catalogueVersion: "test" };

describe("no designated record becomes an entry without an admitting ruling", () => {
    it("lowers an admitted Playbook-side record to a designated-player entry", () => {
        const record = recordIn(gameOnSide("playbook"));
        const out = designatedEntryOf(record, rulingOf(record), OPTIONS);
        if (!("entry" in out)) throw new Error(out.refused);
        expect(out.entry.source).toEqual({
            id: SOURCE,
            kind: "designated-player",
        });
        expect(out.entry.rightIndexes).toEqual([record.playedIndex]);
        expect(out.entry.game).toEqual({ gameId: record.gameId, seq: 9 });
        expect(out.entry.designated).toEqual({
            recordId: record.id,
            model: "claude-opus-5-5",
            effort: "high",
            promptVersion: MODERATION_PROMPT_VERSION,
            reason: "model-agrees",
        });
        expect(out.entry.vectors.candidates).toHaveLength(
            record.candidates.length
        );
    });

    it("refuses a record no ruling names", () => {
        const record = recordIn(gameOnSide("playbook"));
        const out = designatedEntryOf(record, undefined, OPTIONS);
        expect(out).toEqual({
            verdictId: record.id,
            refused: "unmoderated: no ruling names the record",
        });
    });

    it("refuses a rejected record, and one whose ruling is another record's", () => {
        const record = recordIn(gameOnSide("playbook"));
        const other = recordIn(gameOnSide("playbook"), "happy-otter-123:u2");
        const rejected = rulingOf(record, {
            ruling: "rejected",
            reason: "misclick",
            rightIndexes: [],
        });
        expect(designatedEntryOf(record, rejected, OPTIONS)).toEqual({
            verdictId: record.id,
            refused: "rejected: misclick",
        });
        const out = designatedEntryOf(record, rulingOf(other), OPTIONS);
        expect("entry" in out).toBe(false);
    });

    it("refuses a ruling whose admitted moves miss the one played", () => {
        const record = recordIn(gameOnSide("playbook"));
        const elsewhere = record.playedIndex === 0 ? 1 : 0;
        expect(
            admittingRulingProblem(
                record,
                rulingOf(record, { rightIndexes: [elsewhere] })
            )
        ).toBe("the admitted moves do not hold the one played");
    });

    it("never lowers an exam-side record, even an admitted one", () => {
        const record = recordIn(gameOnSide("exam"));
        const out = designatedEntryOf(record, rulingOf(record), OPTIONS);
        expect(out).toEqual({
            verdictId: record.id,
            refused: `game ${record.gameId} is on the exam side`,
        });
    });

    it("selects only admitted Playbook-side records for the export", () => {
        const admitted = recordIn(gameOnSide("playbook"));
        const rejected = recordIn(gameOnSide("playbook"), "happy-otter-123:u2");
        const unmoderated = recordIn(
            gameOnSide("playbook"),
            "happy-otter-123:u3"
        );
        const exam = recordIn(gameOnSide("exam"));
        const rulings = new Map([
            [admitted.id, rulingOf(admitted)],
            [
                rejected.id,
                rulingOf(rejected, {
                    ruling: "rejected",
                    reason: "blunder",
                    rightIndexes: [],
                }),
            ],
            [exam.id, rulingOf(exam)],
        ]);
        const selection = selectAdmittedDesignated(
            [admitted, rejected, unmoderated, exam],
            rulings,
            new Set()
        );
        expect(selection.admitted.map((a) => a.record.id)).toEqual([
            admitted.id,
        ]);
        expect(selection).toMatchObject({
            records: 4,
            exam: 1,
            unmoderated: 1,
            rejected: 1,
        });
    });
});

describe("a game with a sealed Verdict feeds nothing to the Playbook (issue #13801)", () => {
    it("reads the sealed Verdicts' games off their attestations, and no other", async () => {
        const store = createMemoryVerdictStore();
        const attest = async (turn: number, gameId?: string) => {
            const { verdictId } = await putVerdict(store, {
                spec: { cards: [], phase: "PRECOMBAT_MAIN", turn },
                seat: "me",
                candidates: [
                    { key: '{"kind":"pass"}', description: "pass" },
                    { key: '{"kind":"cast-spell"}', description: "cast" },
                ],
                answer: { kind: "right", rightIndexes: [1] },
            });
            await putAttestation(store, {
                verdictId,
                author: "prod-a:alice",
                sourceAxis: "explicit",
                ...(gameId === undefined ? {} : { gameId }),
            });
            return verdictId;
        };
        const sealed = await attest(1, "game-sealed");
        const quiz = await attest(2);
        await attest(3, "game-open");
        expect(await sealedGamesOf(store, [sealed, quiz])).toEqual(
            new Set(["game-sealed"])
        );
        expect(await sealedGamesOf(store, undefined)).toEqual(new Set());
    });

    it("leaves out an admitted record of that game, on the Playbook side as it is", () => {
        const record = recordIn(gameOnSide("playbook"));
        const rulings = new Map([[record.id, rulingOf(record)]]);
        expect(
            selectAdmittedDesignated([record], rulings, new Set()).admitted
        ).toHaveLength(1);
        expect(
            selectAdmittedDesignated(
                [record],
                rulings,
                new Set([record.gameId])
            )
        ).toMatchObject({ admitted: [], sealed: 1, exam: 0 });
    });

    it("leaves its entries out of an older store file, and keeps an entry no game names", () => {
        const entry = (gameId?: string) =>
            ({
                ...(gameId === undefined ? {} : { game: { gameId } }),
            }) as PlaybookEntry;
        const [sealed, open, quiz] = [entry("g1"), entry("g2"), entry()];
        expect(
            withoutSealedGames([sealed, open, quiz], new Set(["g1"]))
        ).toEqual({ kept: [open, quiz], left: [sealed] });
    });
});

describe("a ruling names its record, model, prompt version and reason", () => {
    it("refuses a ruling missing any of them", () => {
        const record = recordIn(gameOnSide("playbook"));
        expect(designatedRulingProblem(rulingOf(record))).toBeNull();
        expect(
            designatedRulingProblem(rulingOf(record, { recordId: "x" }))
        ).toBe("the ruling names no record");
        expect(designatedRulingProblem(rulingOf(record, { model: "" }))).toBe(
            "the ruling names no model"
        );
        expect(
            designatedRulingProblem(rulingOf(record, { promptVersion: "" }))
        ).toBe("the ruling names no promptVersion");
        expect(
            designatedRulingProblem(rulingOf(record, { reason: "misclick" }))
        ).toBe("an admitting ruling cannot give the reason misclick");
    });

    it("lets only a model admit, while a mechanical rejection names no model", () => {
        const record = recordIn(gameOnSide("playbook"));
        expect(
            designatedRulingProblem(rulingOf(record, { model: NO_MODEL }))
        ).toBe("only a model admits a record");
        expect(
            designatedRulingProblem(
                rulingOf(record, {
                    ruling: "rejected",
                    reason: "does-not-rebuild",
                    rightIndexes: [],
                    model: NO_MODEL,
                    effort: NO_MODEL,
                    modelPickIndexes: [],
                })
            )
        ).toBeNull();
    });

    it("reads a ruling file back only under its own record's name", () => {
        const record = recordIn(gameOnSide("playbook"));
        const text = JSON.stringify(rulingOf(record));
        const name = designatedRulingFileName(record.id);
        expect(parseDesignatedRuling(text, name).recordId).toBe(record.id);
        const other = recordIn(gameOnSide("playbook"), "happy-otter-123:u9");
        expect(() =>
            parseDesignatedRuling(text, designatedRulingFileName(other.id))
        ).toThrow(/holds the ruling of/);
    });
});

describe("the records are read back as the drain wrote them", () => {
    it("reads every stored record and reports a tampered one", async () => {
        const store = createMemoryVerdictStore();
        const good = recordIn(gameOnSide("playbook"));
        const bad = recordIn(gameOnSide("playbook"), "happy-otter-123:u2");
        const enc = new TextEncoder();
        await store.put(
            designatedDecisionObjectName(good.id),
            enc.encode(designatedDecisionBytes(good)),
            "application/json"
        );
        await store.put(
            designatedDecisionObjectName(bad.id),
            enc.encode(
                designatedDecisionBytes({
                    ...bad,
                    playedIndex: 0 === bad.playedIndex ? 1 : 0,
                })
            ),
            "application/json"
        );
        const { records, unreadable } = await readDesignatedDecisions(store);
        expect(records.map((r) => r.id)).toEqual([good.id]);
        expect(unreadable).toHaveLength(1);
        expect(unreadable[0].error).toMatch(/not the hash of the record/);
    });

    it("refuses a record whose capture time is not a time", () => {
        const record = recordIn(gameOnSide("playbook"));
        expect(() =>
            parseDesignatedDecision(
                JSON.stringify({ ...record, capturedAt: "soon" }),
                "x.json"
            )
        ).toThrow(/is not a designated decision record/);
    });

    it("refuses a record whose side is not its game's", () => {
        const record = recordIn(gameOnSide("playbook"));
        expect(() =>
            parseDesignatedDecision(
                JSON.stringify({ ...record, side: "exam" }),
                "x.json"
            )
        ).toThrow(/the side is not its game's/);
    });
});

describe("the report counts per source and per reason", () => {
    it("tallies admitted and rejected rulings, aggregates only", () => {
        const a = recordIn(gameOnSide("playbook"));
        const b = recordIn(gameOnSide("playbook"), "happy-otter-123:u2");
        const rulings = [
            rulingOf(a),
            rulingOf(a, { reason: "both-stand" }),
            rulingOf(b, {
                ruling: "rejected",
                reason: "concession",
                rightIndexes: [],
            }),
            rulingOf(b, {
                ruling: "rejected",
                reason: "concession",
                rightIndexes: [],
            }),
        ];
        expect(moderationTally(rulings)).toEqual([
            {
                sourceId: SOURCE,
                admitted: 2,
                rejected: 0,
                byReason: { "model-agrees": 1, "both-stand": 1 },
            },
            {
                sourceId: "happy-otter-123:u2",
                admitted: 0,
                rejected: 2,
                byReason: { concession: 2 },
            },
        ]);
    });
});
