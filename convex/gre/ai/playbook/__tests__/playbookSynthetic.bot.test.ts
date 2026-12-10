// Synthetic Verdicts (ADR 0187 Decision 5, issue #11346): a model's answer to
// a position from a game becomes a Playbook entry of the `synthetic` kind —
// never from an exam-side game, only in an admitted Decision Class, with the
// model, effort, prompt version and texts read recorded on it.

import { describe, expect, it } from "vitest";
import { BLADE_SCENARIOS } from "../../blade/registry";
import { verdictFromScenario } from "../../verdicts/registrySource";
import { playbookSideOfGame } from "../split";
import {
    assertPlaybookSideGame,
    syntheticEntryOf,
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
