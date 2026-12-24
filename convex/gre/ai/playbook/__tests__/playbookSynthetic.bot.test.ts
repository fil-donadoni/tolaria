// Synthetic Verdicts (ADR 0187 Decision 5, issue #11346): a model's answer to
// a position from a game becomes a Playbook entry of the `synthetic` kind —
// never from an exam-side game, only in an admitted Decision Class, with the
// model, effort, prompt version and texts read recorded on it.

import { describe, expect, it } from "vitest";
import { BLADE_SCENARIOS } from "../../blade/registry";
import { verdictFromScenario } from "../../verdicts/registrySource";
import { playbookJsonLines, playbookReferenceAnswer } from "../contract";
import { rebuildEntryVectors } from "../entry";
import { playbookEntriesOfFiles } from "../entriesFile";
import { mulliganQuestionOfSpot } from "../mulligan";
import {
    mulliganPosition,
    mulliganVerdictCandidates,
    type MulliganSpot,
} from "../mulliganCandidates";
import { playbookSideOfGame } from "../split";
import {
    assertPlaybookSideGame,
    examVerdictOf,
    syntheticEntryOf,
    syntheticJudgePositionOf,
    syntheticVerdictOf,
    type SyntheticAnswer,
    type SyntheticPosition,
} from "../synthetic";

/** The first game id `game-<i>` that falls on `side`. */
function gameOnSide(side: "playbook" | "exam"): string {
    for (let i = 0; ; i++) {
        const id = `synthetic-test-game-${i}`;
        if (playbookSideOfGame(id) === side) return id;
    }
}

/** A real lowered position: a land in hand on an empty board, candidates
 *  `pass` and `play Forest`, the Bot having passed. */
function positionIn(gameId: string): SyntheticPosition {
    const scenario = BLADE_SCENARIOS.find(
        (s) =>
            s.label ===
            "positive-control: plays its only land on an empty board"
    );
    if (!scenario) throw new Error("blade entry missing");
    const lowered = verdictFromScenario(scenario);
    if (!("verdict" in lowered)) throw new Error("no Verdict");
    const v = lowered.verdict;
    return {
        positionId: `${gameId}#7`,
        gameId,
        seq: 7,
        gameSource: "bot-vs-bot",
        pool: "classic",
        deck: "mono-green-stompy",
        plan: "aggro",
        opponentDeck: "white-weenie",
        stratumClass: "pass",
        botPickIndex: 0,
        spec: v.spec,
        deckKnowledge: [],
        candidates: v.candidates,
    };
}

const ANSWER: SyntheticAnswer = {
    model: "claude-opus-5-5",
    effort: "high",
    promptVersion: "judge-2",
    textsRead: [{ name: "guidelines/land-drop", sha256: "abc" }],
    reasoning: "Play the land: it costs nothing and develops the mana.",
    factors: ["mana", "tempo", "no downside"],
    verdictIndexes: [1],
};

const OPTIONS = {
    admittedClasses: new Set(["land-drop", "pass"]),
    catalogueVersion: "test",
    createdAt: "2026-12-03T00:00:00.000Z",
};

describe("Synthetic Verdicts (ADR 0187 Decision 5)", () => {
    it("lowers an answer to an entry of the synthetic kind, provenance recorded", () => {
        const position = positionIn(gameOnSide("playbook"));
        const out = syntheticEntryOf(position, ANSWER, OPTIONS);
        if (!("entry" in out)) throw new Error(out.refused);
        const { entry } = out;
        expect(entry.source).toEqual({
            id: "synthetic:claude-opus-5-5:high:judge-2",
            kind: "synthetic",
        });
        expect(entry.decisionClass).toBe("land-drop");
        expect(entry.rightIndexes).toEqual([1]);
        expect(entry.game).toEqual({ gameId: position.gameId, seq: 7 });
        expect(entry.synthetic).toMatchObject({
            model: "claude-opus-5-5",
            effort: "high",
            promptVersion: "judge-2",
            textsRead: ANSWER.textsRead,
            plan: "aggro",
            gameSource: "bot-vs-bot",
            botAgrees: false,
        });
    });

    it("never judges a position of an exam-side game", () => {
        const position = positionIn(gameOnSide("exam"));
        const out = syntheticEntryOf(position, ANSWER, OPTIONS);
        expect("entry" in out).toBe(false);
        expect(() => assertPlaybookSideGame(position.gameId)).toThrow(
            /exam side/
        );
        expect(() =>
            syntheticVerdictOf(position, ANSWER, OPTIONS.createdAt)
        ).toThrow(/exam side/);
    });

    it("makes the owner's ruling on an exam-side position a Verdict of its own game, and refuses a playbook-side one (issue #13801)", () => {
        const position = positionIn(gameOnSide("exam"));
        const verdict = examVerdictOf(position, ANSWER, OPTIONS.createdAt);
        expect(verdict.answer).toEqual({
            kind: "right",
            rightIndexes: ANSWER.verdictIndexes,
        });
        expect(verdict.origin).toEqual({
            gameId: position.gameId,
            seq: position.seq,
        });
        // It rebuilds and renders as any Verdict does.
        expect("error" in syntheticJudgePositionOf(verdict)).toBe(false);
        expect(() =>
            examVerdictOf(
                positionIn(gameOnSide("playbook")),
                ANSWER,
                OPTIONS.createdAt
            )
        ).toThrow(/playbook side/);
    });

    it("refuses an answer whose Decision Class is not admitted", () => {
        const position = positionIn(gameOnSide("playbook"));
        const out = syntheticEntryOf(position, ANSWER, {
            ...OPTIONS,
            admittedClasses: new Set(["pass"]),
        });
        expect(out).toMatchObject({
            refused: "Decision Class land-drop is not admitted",
        });
    });

    it("admits an answer at a hole kind outside the admitted classes, the kind recorded (ADR 0187 Amendment IV)", () => {
        const position = positionIn(gameOnSide("playbook"));
        const out = syntheticEntryOf(position, ANSWER, {
            ...OPTIONS,
            admittedClasses: new Set(["pass"]),
            holeKinds: new Set(["play-land"]),
        });
        if (!("entry" in out)) throw new Error(out.refused);
        expect(out.entry.decisionClass).toBe("land-drop");
        expect(out.entry.synthetic.holeKind).toBe("play-land");
    });

    it("refuses an answer whose right moves are not of the round's hole kinds", () => {
        const position = positionIn(gameOnSide("playbook"));
        // The model picked `play Forest`; the round aimed at another kind.
        expect(
            syntheticEntryOf(position, ANSWER, {
                ...OPTIONS,
                admittedClasses: new Set<string>(),
                holeKinds: new Set(["declare-blockers"]),
            })
        ).toMatchObject({
            refused: "Decision Class land-drop is not admitted",
        });
        // The model passed at a play-land hole position: `pass` is no hole.
        expect(
            syntheticEntryOf(
                position,
                { ...ANSWER, verdictIndexes: [0] },
                {
                    ...OPTIONS,
                    admittedClasses: new Set<string>(),
                    holeKinds: new Set(["play-land"]),
                }
            )
        ).toMatchObject({ refused: "Decision Class pass is not admitted" });
    });

    it("leaves holeKind off an entry its class admitted", () => {
        const position = positionIn(gameOnSide("playbook"));
        const out = syntheticEntryOf(position, ANSWER, {
            ...OPTIONS,
            holeKinds: new Set(["play-land"]),
        });
        if (!("entry" in out)) throw new Error(out.refused);
        expect(out.entry.synthetic.holeKind).toBeUndefined();
    });

    it("refuses a position the model gave no answer to", () => {
        const position = positionIn(gameOnSide("playbook"));
        const out = syntheticEntryOf(
            position,
            { ...ANSWER, verdictIndexes: [] },
            OPTIONS
        );
        expect(out).toMatchObject({ refused: "no answer" });
    });
});

// An opening hand dealt from a named deck (issue #12023): a mulligan
// question rendered in words, lowered by its kind, loaded into the Playbook.
// CR 103.1 — the starting player takes the first turn (on the play).
// CR 103.5 — the London mulligan: declare, then bottom one card per mulligan.
const DEALT_DECK = [
    ...Array.from({ length: 8 }, () => "Forest"),
    ...Array.from({ length: 4 }, () => "Grizzly Bears"),
    ...Array.from({ length: 4 }, () => "Llanowar Elves"),
];

function dealtPosition(spot: MulliganSpot): SyntheticPosition {
    const gameId = gameOnSide("playbook");
    const position = mulliganPosition(spot);
    return {
        positionId: `${gameId}#0`,
        gameId,
        seq: 0,
        gameSource: "dealt",
        pool: "classic",
        deck: "mono-green-stompy",
        plan: "aggro",
        opponentDeck: "",
        stratumClass: "mulligan",
        botPickIndex: 0,
        spec: position.spec,
        deckKnowledge: position.deckKnowledge ?? [],
        candidates: mulliganVerdictCandidates(spot),
    };
}

const HAND = [
    "Forest",
    "Forest",
    "Forest",
    "Grizzly Bears",
    "Grizzly Bears",
    "Llanowar Elves",
    "Llanowar Elves",
];

describe("an opening hand dealt for a synthetic round (issue #12023)", () => {
    it("renders the declaration's window and its candidates in words", () => {
        const position = dealtPosition({
            hand: HAND,
            deck: DEALT_DECK,
            onThePlay: false,
            bottomCount: 0,
            mulligansTaken: 0,
        });
        const shown = syntheticJudgePositionOf(
            syntheticVerdictOf(position, { verdictIndexes: [0] }, "")
        );
        if ("error" in shown) throw new Error(shown.error);
        expect(shown.board.split("\n")[0]).toMatch(
            /opening hand of 7 cards\. You are on the draw .* no mulligan/
        );
        expect(shown.board).toContain("Grizzly Bears");
        expect(shown.candidates.map((c) => c.label)).toEqual([
            "Keep",
            "Mulligan",
        ]);
        expect(shown.decisionClass).toBe("mulligan");
    });

    it("renders the declaration after a mulligan: the count, and what a keep and another mulligan owe (CR 103.5)", () => {
        const position = dealtPosition({
            hand: HAND,
            deck: DEALT_DECK,
            onThePlay: true,
            bottomCount: 0,
            mulligansTaken: 1,
        });
        const shown = syntheticJudgePositionOf(
            syntheticVerdictOf(position, { verdictIndexes: [0] }, "")
        );
        if ("error" in shown) throw new Error(shown.error);
        expect(shown.board.split("\n")[0]).toMatch(
            /taken 1 mulligan\. Keep this hand and put 1 card .* put 2 of them on the bottom/
        );
    });

    it("renders a bottoming after two mulligans, one candidate per way to bottom", () => {
        const position = dealtPosition({
            hand: HAND,
            deck: DEALT_DECK,
            onThePlay: true,
            bottomCount: 2,
            mulligansTaken: 2,
        });
        const shown = syntheticJudgePositionOf(
            syntheticVerdictOf(position, { verdictIndexes: [0] }, "")
        );
        if ("error" in shown) throw new Error(shown.error);
        expect(shown.board.split("\n")[0]).toMatch(
            /taken 2 mulligans .* on the play .* Put 2 cards/
        );
        const labels = shown.candidates.map((c) => c.label);
        expect(labels).toHaveLength(position.candidates.length);
        expect(labels).toContain("Bottom Forest, Forest");
        expect(labels).toContain("Bottom Grizzly Bears, Llanowar Elves");
        for (const label of labels) expect(label).not.toMatch(/[{}"]/);
    });

    it("lowers the answer by its kind, passes the entry contract and loads into the Playbook", () => {
        const spot: MulliganSpot = {
            hand: HAND,
            deck: DEALT_DECK,
            onThePlay: true,
            bottomCount: 0,
            mulligansTaken: 0,
        };
        const position = dealtPosition(spot);
        const out = syntheticEntryOf(
            position,
            { ...ANSWER, verdictIndexes: [1] },
            {
                ...OPTIONS,
                admittedClasses: new Set<string>(),
                holeKinds: new Set(["mulligan", "mulligan-bottom"]),
            }
        );
        if (!("entry" in out)) throw new Error(out.refused);
        expect(out.entry.decisionClass).toBe("mulligan");
        expect(out.entry.synthetic).toMatchObject({
            gameSource: "dealt",
            holeKind: "mulligan",
            botAgrees: false,
        });
        // The entry file `lower` writes, read back as the service loads it.
        const [loaded] = playbookEntriesOfFiles([
            { name: "entries.jsonl", text: playbookJsonLines([out.entry]) },
        ]);
        expect(loaded.id).toBe(out.entry.id);
        expect(rebuildEntryVectors(loaded)).toEqual(loaded.vectors);
        // The same hand asked again: the in-memory Playbook's answerer
        // proposes the judged move.
        const { request } = mulliganQuestionOfSpot(spot, 1);
        const answer = playbookReferenceAnswer(request, [loaded]);
        expect(answer.uncovered).toBeNull();
        expect(answer.proposal).toBe(1);
    });
});
