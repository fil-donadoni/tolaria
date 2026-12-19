// `playbook:synthetic plan`'s stalled-seat filter (issue #13553): a position
// from a game where a seat is not playing Magic — stuck on one land, or with
// nothing played — is left out of the selection, unless the other seat took
// a land of it this game.

import { describe, expect, it } from "vitest";
import type { SyntheticPosition } from "../../convex/gre/ai/playbook/syntheticTypes";
import { parsePlaybookSyntheticArgs } from "../lib/playbook-synthetic-args";
import {
    cardFactsByName,
    formatStalledCounts,
    leaveOutStalled,
    stalledReasonOf,
} from "../lib/playbook-synthetic-stalled";

type Card = SyntheticPosition["spec"]["cards"][number];

const land = (owner: "me" | "opp"): Card => ({ name: "Mountain", owner });

function position(
    seq: number,
    cards: Card[],
    opts: {
        turnsTaken?: { me: number; opp: number };
        spellsCastThisGame?: { me: number; opp: number };
    } = {}
): { position: SyntheticPosition } {
    return {
        position: {
            positionId: `g#${seq}`,
            gameId: "g",
            seq,
            gameSource: "bot-vs-bot",
            pool: "classic",
            deck: "a",
            plan: "aggro",
            opponentDeck: "b",
            stratumClass: "attack",
            botPickIndex: 0,
            spec: {
                cards,
                turnsTaken: opts.turnsTaken ?? { me: 4, opp: 4 },
                spellsCastThisGame: opts.spellsCastThisGame ?? {
                    me: 2,
                    opp: 2,
                },
            } as SyntheticPosition["spec"],
            deckKnowledge: [],
            candidates: [],
        },
    };
}

const facts = cardFactsByName();

/** A healthy board for `me`: three lands and a creature. */
const myBoard: Card[] = [
    land("me"),
    land("me"),
    land("me"),
    { name: "Hill Giant", owner: "me" },
];

describe("stalled-seat filter (issue #13553)", () => {
    it("reads lands and land-takers from the card definitions", () => {
        expect(facts.isLand("Mountain")).toBe(true);
        expect(facts.isLand("Hill Giant")).toBe(false);
        expect(facts.takesLand("Stone Rain")).toBe(true);
        expect(facts.takesLand("Boomerang")).toBe(true);
        expect(facts.takesLand("Lightning Bolt")).toBe(false);
        expect(facts.takesLand("Hill Giant")).toBe(false);
    });

    it("leaves out a seat stuck on one land after both seats had three turns", () => {
        const stuck = position(10, [
            ...myBoard,
            land("opp"),
            { name: "Hill Giant", owner: "opp" },
        ]);
        expect(stalledReasonOf(stuck.position, facts)).toBe("one-land");
        // Before both seats had three turns, one land is still an opening.
        const early = position(2, stuck.position.spec.cards, {
            turnsTaken: { me: 3, opp: 2 },
        });
        expect(stalledReasonOf(early.position, facts)).toBeNull();
        const earlyMe = position(3, stuck.position.spec.cards, {
            turnsTaken: { me: 2, opp: 3 },
        });
        expect(stalledReasonOf(earlyMe.position, facts)).toBeNull();
    });

    it("leaves out a seat that cast no spell and controls no nonland permanent", () => {
        const idle = position(
            11,
            [...myBoard, land("opp"), land("opp"), land("opp")],
            { spellsCastThisGame: { me: 3, opp: 0 } }
        );
        expect(stalledReasonOf(idle.position, facts)).toBe("nothing-played");
        // A spell cast, even with nothing left on the board, is play.
        const cast = position(
            12,
            [...myBoard, land("opp"), land("opp"), land("opp")],
            { spellsCastThisGame: { me: 3, opp: 1 } }
        );
        expect(stalledReasonOf(cast.position, facts)).toBeNull();
    });

    it("keeps a seat on one land when the other seat took a land of it this game", () => {
        const destroyed = position(13, [
            ...myBoard,
            { name: "Stone Rain", owner: "me", zone: "graveyard" },
            land("opp"),
            { name: "Mountain", owner: "opp", zone: "graveyard" },
            { name: "Hill Giant", owner: "opp" },
        ]);
        expect(stalledReasonOf(destroyed.position, facts)).toBeNull();
        // The seat's OWN land-taker excuses nothing: the other seat must play it.
        const own = position(14, [
            ...myBoard,
            land("opp"),
            { name: "Stone Rain", owner: "opp", zone: "graveyard" },
            { name: "Hill Giant", owner: "opp" },
        ]);
        expect(stalledReasonOf(own.position, facts)).toBe("one-land");
    });

    it("a fixture game: the stuck seat's positions after turn three go, the land-destruction game keeps them", () => {
        const opening = position(1, [land("me"), land("opp")], {
            turnsTaken: { me: 1, opp: 1 },
            spellsCastThisGame: { me: 0, opp: 0 },
        });
        const stuck = [
            opening,
            position(20, [
                ...myBoard,
                land("opp"),
                { name: "Hill Giant", owner: "opp" },
            ]),
            position(21, [
                ...myBoard,
                land("opp"),
                { name: "Hill Giant", owner: "opp" },
            ]),
        ];
        const out = leaveOutStalled(stuck, facts);
        expect(out.kept.map((r) => r.position.seq)).toEqual([1]);
        expect(out.leftOut).toEqual({ "one-land": 2 });

        const withLandDestruction = stuck.map((r) =>
            r.position.seq === 1
                ? r
                : position(r.position.seq, [
                      ...r.position.spec.cards,
                      { name: "Stone Rain", owner: "me", zone: "graveyard" },
                  ])
        );
        const kept = leaveOutStalled(withLandDestruction, facts);
        expect(kept.kept.map((r) => r.position.seq)).toEqual([1, 20, 21]);
        expect(kept.leftOut).toEqual({});
    });

    it("prints what it left out per reason, and the switch that keeps them", () => {
        const text = formatStalledCounts(
            { "one-land": 7, "nothing-played": 3 },
            100
        );
        expect(text).toContain("left out: 10 of 100");
        expect(text).toMatch(/one-land\s+7\s+\(7\.0%\)/);
        expect(text).toMatch(/nothing-played\s+3\s+\(3\.0%\)/);
        expect(text).toContain("--keep-stalled");
    });

    it("--keep-stalled switches the filter off, on plan's played games only", () => {
        const plan = ["plan", "--run", "/tmp/x"];
        expect(parsePlaybookSyntheticArgs(plan).keepStalled).toBe(false);
        expect(
            parsePlaybookSyntheticArgs([...plan, "--keep-stalled"]).keepStalled
        ).toBe(true);
        expect(() =>
            parsePlaybookSyntheticArgs([
                "sample",
                "--run",
                "/tmp/x",
                "--keep-stalled",
            ])
        ).toThrow(/--keep-stalled/);
        expect(() =>
            parsePlaybookSyntheticArgs([
                ...plan,
                "--deck",
                "d",
                "--primer",
                "p.md",
                "--keep-stalled",
            ])
        ).toThrow(/--keep-stalled/);
    });
});
