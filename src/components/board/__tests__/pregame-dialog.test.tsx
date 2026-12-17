// The opening roll + play/draw gate (CR 103.1). Covers the three viewer roles
// resolved by `interstitialChoiceState`, the `chooseFirstPlayer` dispatch, and
// when the roll is thrown, skipped or already over (issue #11681).
// See `../pregame-dialog`.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, render, fireEvent, cleanup } from "@testing-library/react";
import type { PublicMatch } from "@convex/matches";
import { openingRoll } from "~/lib/opening-roll";
import {
    resetMotionPreferenceForTests,
    setMotionPreference,
} from "~/lib/motion-allowed";
import PregameDialog from "../pregame-dialog";

const chooseFirstPlayer = vi.fn(() => Promise.resolve({ gameId: "g1" }));
let matchValue: PublicMatch | null | undefined;

vi.mock("convex/react", () => ({
    useMutation: () => chooseFirstPlayer,
    useQuery: (query: { _name: string }) =>
        query._name === "getMatch" ? matchValue : [],
}));
vi.mock("@convex/_generated/api", () => ({
    api: {
        users: { seatAvatars: { _name: "seatAvatars" } },
        matches: { getMatch: { _name: "getMatch" } },
        game: { chooseFirstPlayer: { _name: "chooseFirstPlayer" } },
    },
}));

function baseMatch(overrides: Partial<PublicMatch> = {}): PublicMatch {
    return {
        matchId: "m1" as PublicMatch["matchId"],
        bestOf: 1,
        status: "pregame",
        currentGameNumber: 1,
        playDrawChooserId: "me",
        solo: false,
        vsAi: false,
        players: [
            { id: "me", name: "Me", bgColor: "#000", score: 0, ready: false },
            { id: "opp", name: "Opp", bgColor: "#111", score: 0, ready: false },
        ],
        ...overrides,
    };
}

/** Longer than the throw, shorter than the Bot's reading pause. */
const THROWN = 2100;
const BOT_PAUSE = 3000;

beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    chooseFirstPlayer.mockClear();
    matchValue = baseMatch();
});
afterEach(() => {
    cleanup();
    resetMotionPreferenceForTests();
    vi.useRealTimers();
});

const wait = (ms: number) =>
    act(async () => {
        await vi.advanceTimersByTimeAsync(ms);
    });
const show = (viewerId = "me") =>
    render(<PregameDialog matchId={matchValue!.matchId} viewerId={viewerId} />);
/** The roll scene; once the choice opens over it, the scene is hidden from the
 *  accessibility tree, like any modal's background. */
const scene = (r: ReturnType<typeof show>) =>
    r.getByRole("dialog", { name: "Who goes first", hidden: true });
const playButton = (r: ReturnType<typeof show>) =>
    r.queryByRole("button", { name: "Play first" });
/** The number on each seat's die, in seat order on screen. */
const dice = (r: ReturnType<typeof show>) =>
    r
        .getAllByRole("img", { name: /^d20: /, hidden: true })
        .map((d) => d.getAttribute("aria-label"));

describe("PregameDialog — the roll", () => {
    it("throws one die per seat and offers the choice only once they land", async () => {
        const r = show();
        expect(dice(r)).toHaveLength(2);
        expect(playButton(r)).toBeNull();
        await wait(THROWN);
        expect(playButton(r)).not.toBeNull();
    });

    it("shows the same numbers to both players, the higher to the chooser", async () => {
        const roll = openingRoll("m1", "me");
        const mine = show("me");
        await wait(THROWN);
        // The viewer's seat is drawn last, the other seat first.
        expect(dice(mine)).toEqual([
            `d20: ${roll.loser}`,
            `d20: ${roll.winner}`,
        ]);
        expect(
            mine.getByRole("status", { hidden: true }).textContent
        ).toContain(`You rolled ${roll.winner} against ${roll.loser}`);
        mine.unmount();
        localStorage.clear();
        const theirs = show("opp");
        await wait(THROWN);
        expect(dice(theirs)).toEqual([
            `d20: ${roll.winner}`,
            `d20: ${roll.loser}`,
        ]);
        expect(
            theirs.getByRole("status", { hidden: true }).textContent
        ).toContain(`Me rolled ${roll.winner} against ${roll.loser}`);
    });

    it("without WebGL2 both numbers are still drawn once the dice land", async () => {
        const drawn = () =>
            [...document.querySelectorAll("[data-d20-flat] text")].map(
                (t) => t.textContent
            );
        const roll = openingRoll("m1", "me");
        show();
        expect(document.querySelectorAll("[data-d20-flat]")).toHaveLength(2);
        expect(drawn()).toEqual([]);
        await wait(THROWN);
        expect(drawn()).toEqual([String(roll.loser), String(roll.winner)]);
    });

    it("holds the keyboard focus during the throw, then hands the choice its own modal", async () => {
        const r = show();
        expect(document.activeElement).toBe(scene(r));
        await wait(THROWN);
        const choice = r.getByRole("dialog", { name: /Play or draw/ });
        expect(choice.contains(playButton(r))).toBe(true);
        expect(
            choice.contains(r.getByRole("button", { name: "Draw first" }))
        ).toBe(true);
    });

    it("a collapsed choice has a way back on a screen with no board", async () => {
        const r = show();
        await wait(THROWN);
        fireEvent.click(r.getByRole("button", { name: /Look at the board/ }));
        expect(playButton(r)).toBeNull();
        fireEvent.click(r.getByRole("button", { name: "Back to the choice" }));
        expect(playButton(r)).not.toBeNull();
    });

    it("a C pressed before the dice land does not pre-collapse the choice", async () => {
        const r = show();
        fireEvent.keyDown(window, { key: "c" });
        await wait(THROWN);
        expect(playButton(r)).not.toBeNull();
    });

    it("a click during the throw ends it", async () => {
        const r = show();
        await wait(100);
        fireEvent.click(scene(r));
        expect(playButton(r)).not.toBeNull();
    });

    it("a player who reloads mid-roll lands on the result, choice included", async () => {
        const first = show();
        await wait(100);
        first.unmount();
        expect(playButton(show())).not.toBeNull();
    });

    it("rolls again for another match", () => {
        show().unmount();
        matchValue = baseMatch({ matchId: "m2" as PublicMatch["matchId"] });
        expect(playButton(show())).toBeNull();
    });

    it("with motion off the results are there at once", () => {
        setMotionPreference("reduced");
        const r = show();
        expect(dice(r)).toHaveLength(2);
        expect(playButton(r)).not.toBeNull();
    });
});

describe("PregameDialog — prompt (this client won the roll)", () => {
    it.each([
        ["Play first", "play"],
        ["Draw first", "draw"],
    ])("%s submits '%s'", async (name, choice) => {
        const r = show();
        await wait(THROWN);
        fireEvent.click(r.getByRole("button", { name }));
        expect(chooseFirstPlayer).toHaveBeenCalledWith({
            matchId: "m1",
            choice,
        });
    });

    it("in Solo names the seat that won, since the user holds both", async () => {
        matchValue = baseMatch({
            solo: true,
            playDrawChooserId: "u-p2",
            players: baseMatch().players.map((p, i) => ({
                ...p,
                id: `u-p${i + 1}`,
                name: `Fil (P${i + 1})`,
            })),
        });
        const r = show("u-p1");
        await wait(THROWN);
        expect(r.getByRole("status", { hidden: true }).textContent).toContain(
            "Fil (P2) rolled"
        );
        expect(playButton(r)).not.toBeNull();
    });
});

describe("PregameDialog — waiting (opponent won the roll)", () => {
    it("says who chooses and offers no choice", async () => {
        matchValue = baseMatch({ playDrawChooserId: "opp" });
        const r = show();
        await wait(THROWN + BOT_PAUSE);
        expect(r.getByRole("status", { hidden: true }).textContent).toMatch(
            /Opp rolled/
        );
        expect(r.getByText(/Waiting for Opp/)).toBeTruthy();
        expect(r.queryAllByRole("button")).toEqual([]);
        expect(chooseFirstPlayer).not.toHaveBeenCalled();
    });
});

describe("PregameDialog — auto (vs-AI bot won the roll)", () => {
    beforeEach(() => {
        // vs-AI Match whose chooser is the bot seat (`-p2`, ADR 0000).
        matchValue = baseMatch({
            vsAi: true,
            playDrawChooserId: "user-p2",
            players: baseMatch().players.map((p, i) => ({
                ...p,
                id: `user-p${i + 1}`,
                name: i === 0 ? "Me" : "Chandra Nalaar",
            })),
        });
    });

    it("leaves the result on screen, then continues once with no choice", async () => {
        const r = show("user-p1");
        await wait(THROWN);
        expect(r.getByRole("status", { hidden: true }).textContent).toMatch(
            /Chandra Nalaar rolled \d+ against \d+ and plays first/
        );
        await wait(1500);
        expect(chooseFirstPlayer).not.toHaveBeenCalled();
        await wait(BOT_PAUSE);
        expect(chooseFirstPlayer).toHaveBeenCalledTimes(1);
        expect(chooseFirstPlayer).toHaveBeenCalledWith({
            matchId: "m1",
            choice: undefined,
        });
    });

    it("Continue skips the pause, and a failed start can be retried", async () => {
        chooseFirstPlayer.mockRejectedValueOnce(new Error("offline"));
        const r = show("user-p1");
        await wait(THROWN);
        fireEvent.click(r.getByRole("button", { name: "Continue" }));
        await wait(BOT_PAUSE);
        expect(chooseFirstPlayer).toHaveBeenCalledTimes(1);
        fireEvent.click(r.getByRole("button", { name: "Continue" }));
        expect(chooseFirstPlayer).toHaveBeenCalledTimes(2);
    });
});
