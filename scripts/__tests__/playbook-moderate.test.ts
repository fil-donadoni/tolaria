// `bun run playbook:moderate` (ADR 0187 Amendment II, issue #11718): the
// Judge's answer about a designated player's decision becomes a ruling that
// names the record, the model, the prompt version and the reason; a ruling is
// written once and never rewritten; the report counts per source and reason.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
    designatedDecisionOf,
    type DesignatedDecision,
} from "../../convex/gre/ai/playbook/designated";
import {
    MODERATION_PROMPT_VERSION,
    designatedRulingProblem,
} from "../../convex/gre/ai/playbook/moderation";
import {
    formatModerationReport,
    mechanicalRulingOf,
    moderateRows,
    moderationPromptOf,
    parseModerationReply,
    parsePlaybookModerateArgs,
    rejectionSample,
    rulingOfReply,
    unruledRecords,
    type ModerationReply,
    type RenderedRecord,
} from "../lib/playbook-moderate";
import { readRulingsDir, writeRulingOnce } from "../lib/playbook-rulings";

function record(
    source = "happy-otter-123:u1",
    playedIndex = 2
): DesignatedDecision {
    const out = designatedDecisionOf(
        {
            spec: {
                cards: [{ name: "Forest", owner: "me", zone: "hand" }],
                phase: "PRECOMBAT_MAIN",
                turn: 2,
            },
            candidates: [
                { key: "pass", description: "Pass priority" },
                { key: "play:a", description: "Play Forest" },
                { key: "play:b", description: "Play Forest" },
            ],
            playedIndex,
            gameId: "game-7",
            seq: 4,
        },
        source,
        1_700_000_000_000
    );
    if (!("decision" in out)) throw new Error(out.refused);
    return out.decision;
}

/** Two shown candidates: pass, and the two Forests as one (twins). */
function rendered(r = record()): RenderedRecord {
    return {
        record: r,
        judge: {
            board: "BOARD",
            candidates: [
                { label: "Pass priority", verdictIndexes: [0] },
                { label: "Play Forest", verdictIndexes: [1, 2] },
            ],
            offeredClasses: ["land-drop", "pass"],
        },
    };
}

const BASE = {
    model: "claude-opus-5-5",
    effort: "high",
    promptVersion: MODERATION_PROMPT_VERSION,
    textsRead: [],
};

const reply = (over: Partial<ModerationReply> = {}): ModerationReply => ({
    candidate: 2,
    reasoning: "Play the land.",
    factors: ["mana", "tempo", "free"],
    playerMove: "stands",
    rejectReason: "none",
    explanation: "The player played the land.",
    ...over,
});

const AT = "2026-12-05T10:00:00.000Z";

describe("playbook:moderate flags", () => {
    it("needs a phase, a run and a rulings directory", () => {
        expect(
            parsePlaybookModerateArgs([
                "judge",
                "--run",
                "/r",
                "--rulings",
                "/pb/moderation",
                "--guidance",
                "/pb",
            ])
        ).toMatchObject({
            command: "judge",
            run: "/r",
            rulings: "/pb/moderation",
            guidance: "/pb",
            model: "claude-opus-5-5",
            effort: "high",
        });
        expect(() => parsePlaybookModerateArgs(["lower"])).toThrow(/phase/);
        expect(() =>
            parsePlaybookModerateArgs(["plan", "--run", "/r"])
        ).toThrow(/--rulings is required/);
    });
});

describe("the question", () => {
    it("names the player's move by its shown number, after the model's own choice", () => {
        const prompt = moderationPromptOf(rendered());
        expect(prompt).toContain("1. Pass priority\n2. Play Forest");
        expect(prompt).toContain(
            "First choose your own candidate. Then: the player chose candidate 2."
        );
    });

    it("refuses an answer outside the schema", () => {
        expect(() =>
            parseModerationReply({ ...reply(), rejectReason: "tilted" })
        ).toThrow(/not a moderation answer/);
        expect(parseModerationReply(reply()).playerMove).toBe("stands");
    });
});

describe("the ruling an answer becomes", () => {
    it("admits when the model's own pick is the player's move, twins included", () => {
        const out = rulingOfReply(
            rendered(),
            reply({ playerMove: "rejected", rejectReason: "blunder" }),
            BASE,
            AT
        );
        if (!("ruling" in out)) throw new Error(out.error);
        expect(out.ruling).toMatchObject({
            recordId: record().id,
            ruling: "admitted",
            reason: "model-agrees",
            rightIndexes: [1, 2],
            modelPickIndexes: [1, 2],
            model: "claude-opus-5-5",
            promptVersion: MODERATION_PROMPT_VERSION,
        });
        expect(designatedRulingProblem(out.ruling)).toBeNull();
    });

    it("admits a different move the model holds as good as its own", () => {
        const out = rulingOfReply(
            rendered(record(undefined, 0)),
            reply({ candidate: 2, playerMove: "stands" }),
            BASE,
            AT
        );
        if (!("ruling" in out)) throw new Error(out.error);
        expect(out.ruling).toMatchObject({
            ruling: "admitted",
            reason: "both-stand",
            rightIndexes: [0],
            modelPickIndexes: [1, 2],
        });
    });

    it("rejects with the kind of error the model names", () => {
        const out = rulingOfReply(
            rendered(record(undefined, 0)),
            reply({ playerMove: "rejected", rejectReason: "misclick" }),
            BASE,
            AT
        );
        if (!("ruling" in out)) throw new Error(out.error);
        expect(out.ruling).toMatchObject({
            ruling: "rejected",
            reason: "misclick",
            rightIndexes: [],
        });
        expect(designatedRulingProblem(out.ruling)).toBeNull();
    });

    it("gives no ruling on an unusable answer", () => {
        expect(
            rulingOfReply(rendered(), reply({ candidate: 5 }), BASE, AT)
        ).toEqual({
            error: "candidate 5 is not on the 2-candidate list",
        });
        expect(
            rulingOfReply(
                rendered(record(undefined, 0)),
                reply({ playerMove: "rejected" }),
                BASE,
                AT
            )
        ).toEqual({ error: "the player's move is rejected with no reason" });
    });

    it("rejects a position that does not rebuild, naming no model", () => {
        const ruling = mechanicalRulingOf(
            {
                record: record(),
                refused: "does-not-rebuild",
                error: "no Forest",
            },
            AT
        );
        expect(ruling).toMatchObject({
            ruling: "rejected",
            reason: "does-not-rebuild",
            model: "none",
            promptVersion: MODERATION_PROMPT_VERSION,
        });
        expect(designatedRulingProblem(ruling)).toBeNull();
    });

    it("asks each record with the Guidelines of its offered classes, and keeps no ruling for a failed call", async () => {
        const calls: string[] = [];
        const outcomes = await moderateRows(
            [rendered(), rendered(record("happy-otter-123:u2"))],
            async (call) => {
                calls.push(call.system);
                if (calls.length === 2) throw new Error("timed out");
                return reply();
            },
            {
                model: "claude-opus-5-5",
                effort: "high",
                guidance: {
                    guidelines: new Map([
                        [
                            "land-drop",
                            {
                                name: "guidelines/land-drop",
                                text: "Drop lands.",
                            },
                        ],
                    ]),
                    primers: new Map(),
                },
                concurrency: 1,
                now: () => AT,
            }
        );
        expect(calls[0]).toContain("## guidelines/land-drop\nDrop lands.");
        expect(outcomes[0].ruling?.textsRead.map((t) => t.name)).toEqual([
            "guidelines/land-drop",
        ]);
        expect(outcomes[1]).toEqual({
            recordId: record("happy-otter-123:u2").id,
            error: "timed out",
        });
    });
});

describe("the rulings directory", () => {
    let dir: string | undefined;
    afterEach(() => {
        if (dir) rmSync(dir, { recursive: true, force: true });
    });

    it("writes a ruling once and never rewrites it", () => {
        dir = mkdtempSync(join(tmpdir(), "rulings-test-"));
        const first = mechanicalRulingOf(
            { record: record(), refused: "no-choice", error: "one candidate" },
            AT
        );
        const out = rulingOfReply(rendered(), reply(), BASE, AT);
        if (!("ruling" in out)) throw new Error(out.error);
        expect(writeRulingOnce(dir, first)).toBe(true);
        expect(writeRulingOnce(dir, out.ruling)).toBe(false);
        const read = readRulingsDir(dir);
        expect(read.get(record().id)?.reason).toBe("no-choice");
        expect(
            readFileSync(join(dir, `${record().id}.json`), "utf8")
        ).toContain('"no-choice"');
        expect(
            unruledRecords(
                [record(), record("happy-otter-123:u2")],
                new Set(read.keys())
            ).map((r) => r.id)
        ).toEqual([record("happy-otter-123:u2").id]);
    });
});

describe("the report", () => {
    it("counts per source and per reason, and samples rejections privately", () => {
        const admitted = rulingOfReply(rendered(), reply(), BASE, AT);
        const rejected = rulingOfReply(
            rendered(record("happy-otter-123:u2", 0)),
            reply({ playerMove: "rejected", rejectReason: "concession" }),
            BASE,
            AT
        );
        if (!("ruling" in admitted) || !("ruling" in rejected)) {
            throw new Error("no ruling");
        }
        const text = formatModerationReport({
            rulings: [admitted.ruling, rejected.ruling],
            unmoderated: 5,
        });
        expect(text).toContain(
            "2 rulings: 1 admitted, 1 rejected; 5 records unmoderated"
        );
        expect(text).toContain(
            "happy-otter-123:u1: admitted 1, rejected 0 (model-agrees 1)"
        );
        expect(text).toContain(
            "happy-otter-123:u2: admitted 0, rejected 1 (concession 1)"
        );
        const r = rendered(record("happy-otter-123:u2", 0));
        const sample = rejectionSample(
            [admitted.ruling, rejected.ruling],
            new Map([[r.record.id, r]]),
            5,
            1
        );
        expect(sample).toContain("# 1 rejected decisions to read");
        expect(sample).toContain("1. Pass priority  ← player");
        expect(sample).toContain("2. Play Forest  ← model");
    });
});
