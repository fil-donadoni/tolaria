// CR 602.2b / 601.2h — the cards an activation's cost gives up are part of
// the decision: three "Sacrifice a creature" candidates that differ only in
// the victim are three moves, and a trace label that names the source alone
// reads them as one. `describeMove` names the cost picks.
import { describe, expect, it } from "vitest";
import { getCardByName } from "../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { describeMove } from "../describeMove";
import { enumerateMoves, type Move } from "../moves";
import type { GameState } from "../state";

const id = (name: string) => getCardByName(name).id;

function activationsOf(
    state: GameState,
    sourceId: string
): Extract<Move, { kind: "activate-ability" }>[] {
    return enumerateMoves(state, "p1").filter(
        (m): m is Extract<Move, { kind: "activate-ability" }> =>
            m.kind === "activate-ability" && m.cardInstanceId === sourceId
    );
}

describe("describeMove names an activation's cost picks (CR 602.2b)", () => {
    it("Sacrifice a creature: each candidate names the creature it sacrifices (CR 701.21)", () => {
        const seer = makeInstance(id("Viscera Seer"), { id: "seer" });
        const arbor = makeInstance(id("Dryad Arbor"), { id: "arbor" });
        const bears = makeInstance(id("Grizzly Bears"), { id: "bears" });
        const wurm = makeInstance(id("Craw Wurm"), { id: "wurm" });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [seer, arbor, bears, wurm] }),
                makePlayer("p2"),
            ],
        });
        const moves = activationsOf(state, "seer");
        const victims = moves.flatMap((m) => m.costPicks?.sacrificeIds ?? []);
        expect(victims).toEqual(
            expect.arrayContaining(["arbor", "bears", "wurm"])
        );
        const labels = moves.map((m) => describeMove(m, state));
        expect(new Set(labels).size).toBe(labels.length);
        expect(labels).toContain(
            "activate Viscera Seer (sacrificing Dryad Arbor)"
        );
        expect(labels).toContain(
            "activate Viscera Seer (sacrificing Grizzly Bears)"
        );
        expect(labels).toContain(
            "activate Viscera Seer (sacrificing Craw Wurm)"
        );
    });

    it("Discard a card: the candidate names the card it discards (CR 701.9)", () => {
        const elf = makeInstance(id("Iron-Shield Elf"), { id: "elf" });
        const bolt = makeInstance(id("Lightning Bolt"), {
            id: "bolt",
            zone: "hand",
        });
        const wurm = makeInstance(id("Craw Wurm"), {
            id: "wurm",
            zone: "hand",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [elf], hand: [bolt, wurm] }),
                makePlayer("p2"),
            ],
        });
        const moves = activationsOf(state, "elf");
        const labels = moves.map((m) => describeMove(m, state));
        expect(labels.length).toBeGreaterThan(0);
        for (let i = 0; i < moves.length; i++) {
            const picked = moves[i].costPicks?.discardIds ?? [];
            expect(picked.length).toBe(1);
            const name = picked[0] === "bolt" ? "Lightning Bolt" : "Craw Wurm";
            expect(labels[i]).toBe(
                `activate Iron-Shield Elf (discarding ${name})`
            );
        }
    });

    // Hand-built moves: the label reads the move and the board, nothing else.
    it("Ninjutsu: the unblocked attacker it returns reads as returned, not sacrificed (CR 702.49a)", () => {
        const ninja = makeInstance(id("Ninja of the Deep Hours"), {
            id: "ninja",
            zone: "hand",
        });
        const bears = makeInstance(id("Grizzly Bears"), { id: "bears" });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [bears], hand: [ninja] }),
                makePlayer("p2"),
            ],
        });
        const move: Move = {
            kind: "activate-ability",
            cardInstanceId: "ninja",
            abilityId: "ninjutsu",
            targets: [],
            confirmTargets: false,
            tapPlan: [],
            costPicks: { sacrificeIds: ["bears"] },
        };
        expect(describeMove(move, state)).toBe(
            "activate Ninja of the Deep Hours (returning Grizzly Bears)"
        );
    });

    it("Kicker—Return a creature: the kicked cast names the creature it returns (CR 702.33a)", () => {
        const merfolk = makeInstance(id("Arctic Merfolk"), {
            id: "merfolk",
            zone: "hand",
        });
        const bears = makeInstance(id("Grizzly Bears"), { id: "bears" });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [bears], hand: [merfolk] }),
                makePlayer("p2"),
            ],
        });
        const move: Move = {
            kind: "cast-spell",
            cardInstanceId: "merfolk",
            targets: [],
            confirmTargets: false,
            tapPlan: [],
            kickerPayments: { kicker: 1 },
            castCostPicks: { sacrificeIds: ["bears"] },
        };
        expect(describeMove(move, state)).toBe(
            "cast Arctic Merfolk [kicker:kicker=1] (returning Grizzly Bears)"
        );
    });

    it("a sacrifice beside a kicker's return leg reads as given up, not returned (CR 601.2h)", () => {
        const merfolk = makeInstance(id("Arctic Merfolk"), {
            id: "merfolk",
            zone: "hand",
        });
        const bears = makeInstance(id("Grizzly Bears"), { id: "bears" });
        const wurm = makeInstance(id("Craw Wurm"), { id: "wurm" });
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [bears, wurm],
                    hand: [merfolk],
                }),
                makePlayer("p2"),
            ],
        });
        const move: Move = {
            kind: "cast-spell",
            cardInstanceId: "merfolk",
            targets: [],
            confirmTargets: false,
            tapPlan: [],
            kickerPayments: { kicker: 1 },
            castCostPicks: { sacrificeIds: ["bears", "wurm"] },
        };
        expect(describeMove(move, state)).toBe(
            "cast Arctic Merfolk [kicker:kicker=1] (giving up Grizzly Bears, Craw Wurm)"
        );
    });
});
