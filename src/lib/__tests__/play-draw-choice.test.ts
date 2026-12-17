import { describe, it, expect } from "vitest";
import {
    interstitialChoiceState,
    nextGameChooserLine,
} from "../play-draw-choice";

// Play/draw interstitial UI state (#394, CR 103.4). The pure resolver decides
// whether the viewer is prompted, the choice auto-resolves (bot), or the viewer
// waits on the opponent.

type Meta = Parameters<typeof interstitialChoiceState>[0];

const meta = (overrides: Partial<Meta>): Meta => ({
    playDrawChooserId: undefined,
    vsAi: false,
    solo: false,
    ...overrides,
});

describe("interstitialChoiceState (#394)", () => {
    it("prompts the viewer when they are the chooser (2-player)", () => {
        const s = interstitialChoiceState(
            meta({ playDrawChooserId: "u1" }),
            "u1"
        );
        expect(s.kind).toBe("prompt");
    });

    it("waits when the opponent (other human) is the chooser", () => {
        const s = interstitialChoiceState(
            meta({ playDrawChooserId: "u2" }),
            "u1"
        );
        expect(s.kind).toBe("waiting");
    });

    it("auto-continues when the bot is the chooser (vs-AI)", () => {
        const s = interstitialChoiceState(
            meta({ playDrawChooserId: "u1-p2", vsAi: true, solo: true }),
            "u1"
        );
        expect(s.kind).toBe("auto");
    });

    it("prompts the human when they are the chooser in vs-AI", () => {
        const s = interstitialChoiceState(
            meta({ playDrawChooserId: "u1-p1", vsAi: true, solo: true }),
            "u1"
        );
        expect(s.kind).toBe("prompt");
    });

    it("prompts in non-AI solo regardless of which seat chooses", () => {
        // The single user controls both seats and always makes the choice.
        const a = interstitialChoiceState(
            meta({ playDrawChooserId: "u1-p1", solo: true }),
            "u1"
        );
        const b = interstitialChoiceState(
            meta({ playDrawChooserId: "u1-p2", solo: true }),
            "u1"
        );
        expect(a.kind).toBe("prompt");
        expect(b.kind).toBe("prompt");
    });

    it("auto-continues when no chooser is recorded (legacy fallback)", () => {
        const s = interstitialChoiceState(meta({}), "u1");
        expect(s.kind).toBe("auto");
    });
});

// Games two and three show no die: a plain statement says who chooses and why
// (issue #11681, CR 103.1).
describe("nextGameChooserLine", () => {
    const line = (
        viewerId: string,
        overrides: Partial<Parameters<typeof nextGameChooserLine>[0]> = {},
        scores: [number, number] = [0, 1]
    ) =>
        nextGameChooserLine(
            {
                ...meta({ playDrawChooserId: "u1" }),
                currentGameNumber: 1,
                players: [
                    { id: "u1", name: "Ann", score: scores[0] },
                    { id: "u2", name: "Bob", score: scores[1] },
                ],
                ...overrides,
            },
            viewerId
        );

    it("tells the loser they choose, and the winner who does", () => {
        expect(line("u1")).toBe("You lost game 1 — you choose");
        expect(line("u2")).toBe("Ann lost game 1 and chooses who plays first");
    });

    it("says the Bot plays first when the Bot lost", () => {
        const players = [
            { id: "u1-p1", name: "Ann", score: 1 },
            { id: "u1-p2", name: "Chandra", score: 0 },
        ];
        expect(
            line("u1-p1", {
                players,
                vsAi: true,
                solo: true,
                playDrawChooserId: "u1-p2",
            })
        ).toBe("Chandra lost game 1 and plays first");
    });

    it("names the seat in Solo, where the user is both", () => {
        const players = [
            { id: "u1-p1", name: "Ann (P1)", score: 1 },
            { id: "u1-p2", name: "Ann (P2)", score: 0 },
        ];
        expect(
            line("u1-p1", { players, solo: true, playDrawChooserId: "u1-p2" })
        ).toBe("Ann (P2) lost game 1 and chooses who plays first");
    });

    it("never claims a loss for a drawn game", () => {
        expect(line("u1", {}, [0, 0])).toBe(
            "Game 1 was a draw — you choose again"
        );
        expect(line("u2", {}, [0, 0])).toBe(
            "Game 1 was a draw — Ann chooses again"
        );
        // Two games, one win: which of the two was drawn is not on the wire.
        expect(line("u1", { currentGameNumber: 2 })).toBe(
            "You lost the last decided game — you choose"
        );
    });

    it("has nothing to say without a recorded chooser", () => {
        expect(line("u1", { playDrawChooserId: undefined })).toBeNull();
    });
});
