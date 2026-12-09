/**
 * `keep-permanents` / `keep-hand` are in-tree choice nodes (CR 608.2d, issue
 * #5559) — Balance's and Pox's "choose N to keep, the rest go".
 *
 * Before this neither kind had a candidate generator, so `decidingPlayer`
 * answered null at the suspended keep and the search could not get past it: a
 * cast of Balance scored the card gone from hand and nothing it does, and
 * every search held it whatever the board.
 */

import { describe, expect, it } from "vitest";
import {
    CHOICE_TOP_K,
    choiceCandidates,
    stableCardIdentity,
} from "../choiceCandidates";
import { decidingPlayer } from "../../search";
import { applyMoveForSearch } from "../../applyMove";
import { enumerateMoves } from "../../moves";
import { buildBladeState } from "../blade/runner";
import { buildPositionFromSpec } from "../blade/build";
import { findBladeScenario } from "../blade/registry";
import { getCardByName } from "../../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../../cards/__tests__/setup.helper";
import type { PendingChoice } from "../../state";

describe("keep choices as search nodes (issue #5559)", () => {
    it("a cast of Balance reaches the opponent's keep as a decision node", () => {
        const scenario = findBladeScenario(
            "keep-N edict: casts Balance at two lands and no creatures against five lands and two creatures"
        );
        if (!scenario) throw new Error("blade entry missing");
        const state = buildBladeState(scenario);
        const cast = enumerateMoves(state, "p1").find(
            (m) => m.kind === "cast-spell"
        );
        if (!cast) throw new Error("no cast enumerated");
        const probe = applyMoveForSearch(state, "p1", cast);
        const head = probe.pendingChoices?.[0];
        expect(head?.kind).toBe("keep-permanents");
        expect(choiceCandidates(probe, head!).length).toBeGreaterThan(0);
        expect(decidingPlayer(probe)).toBe("p2");
    });

    const creature = (name: string, id: string) =>
        makeInstance(getCardByName(name).id, {
            id,
            controllerId: "p1",
            ownerId: "p1",
            isSummoningSick: false,
        });

    const keepChoice = (
        kind: "keep-permanents" | "keep-hand",
        count: number
    ): PendingChoice =>
        ({
            stackItemId: "s",
            step: 0,
            choiceId: "p1",
            playerId: "p1",
            kind,
            zone: kind === "keep-hand" ? "hand" : "battlefield",
            count,
            prompt: "Keep",
            ...(kind === "keep-permanents"
                ? { filter: { types: "Creature" } }
                : {}),
        }) as PendingChoice;

    const kept = (choice: PendingChoice, state: ReturnType<typeof makeState>) =>
        choiceCandidates(state, choice).map((c) =>
            c.move.kind === "resolution-choice"
                ? [...(c.move.cardInstanceIds ?? [])].sort()
                : []
        );

    it("keep-permanents keeps the best and gives up the cheapest", () => {
        // Two Bears and a Shivan Dragon, keep one: the first answer keeps the
        // Dragon. Every answer keeps exactly one creature.
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [
                        creature("Grizzly Bears", "bear-a"),
                        creature("Shivan Dragon", "dragon"),
                        creature("Grizzly Bears", "bear-b"),
                    ],
                }),
                makePlayer("p2"),
            ],
        });
        const answers = kept(keepChoice("keep-permanents", 1), state);
        expect(answers[0]).toEqual(["dragon"]);
        for (const a of answers) expect(a).toHaveLength(1);
    });

    it("keep-hand keeps the best cards of the hand", () => {
        const card = (name: string, id: string) =>
            makeInstance(getCardByName(name).id, {
                id,
                controllerId: "p1",
                ownerId: "p1",
                zone: "hand",
            });
        const state = makeState({
            players: [
                makePlayer("p1", {
                    hand: [
                        card("Grizzly Bears", "bear"),
                        card("Shivan Dragon", "dragon"),
                        card("Craw Wurm", "wurm"),
                    ],
                }),
                makePlayer("p2"),
            ],
        });
        const answers = kept(keepChoice("keep-hand", 2), state);
        expect(answers[0]).toEqual(["dragon", "wurm"]);
        for (const a of answers) expect(a).toHaveLength(2);
    });

    // Issue #12175 — the owner's hole-round position (issue #12086, Vintage
    // Cube, Bot against Bot): the opponent's Balance, two lands each, the
    // chooser holds seven and keeps four. The cheapest-first prefix put both
    // of the two cards ranked lowest (Expressive Iteration, Stock Up) in EVERY
    // set it gave up, so keeping either was no candidate at all.
    it("Balance's keep-hand offers a keep holding each of the two cheapest-ranked cards", () => {
        const state = buildPositionFromSpec({
            cards: [
                ...[
                    "Expressive Iteration",
                    "Counterspell",
                    "Steam Vents",
                    "Remand",
                    "Island",
                    "Stock Up",
                    "Swamp",
                ].map((name) => ({
                    name,
                    owner: "me" as const,
                    zone: "hand" as const,
                })),
                { name: "Island", owner: "me", zone: "battlefield", count: 2 },
                {
                    name: "Mountain",
                    owner: "opp",
                    zone: "battlefield",
                    count: 2,
                },
            ],
            phase: "PRECOMBAT_MAIN",
            turn: 4,
            libraryCount: 20,
        });
        const me = state.players[0];
        const choice = {
            ...keepChoice("keep-hand", 4),
            playerId: me.id,
            choiceId: me.id,
        } as PendingChoice;
        const names = new Map(
            me.hand.map((c) => [c.id, stableCardIdentity(c)])
        );
        const keeps = choiceCandidates(state, choice).map((c) =>
            c.move.kind === "resolution-choice"
                ? (c.move.cardInstanceIds ?? []).map((id) => names.get(id))
                : []
        );
        expect(keeps.some((k) => k.includes("Expressive Iteration"))).toBe(
            true
        );
        expect(keeps.some((k) => k.includes("Stock Up"))).toBe(true);
    });

    it("every card of a pool is kept by some candidate, for every pool n <= CHOICE_TOP_K and keep k >= 1", () => {
        const names = [
            "Grizzly Bears",
            "Shivan Dragon",
            "Craw Wurm",
            "Counterspell",
            "Island",
            "Remand",
            "Stock Up",
            "Llanowar Elves",
        ];
        for (let n = 2; n <= names.length; n++) {
            const hand = names.slice(0, n).map((name, i) =>
                makeInstance(getCardByName(name).id, {
                    id: `c${i}`,
                    controllerId: "p1",
                    ownerId: "p1",
                    zone: "hand",
                })
            );
            const state = makeState({
                players: [makePlayer("p1", { hand }), makePlayer("p2")],
            });
            for (let k = 1; k < n; k++) {
                const answers = kept(keepChoice("keep-hand", k), state);
                expect(answers.length).toBeLessThanOrEqual(CHOICE_TOP_K);
                for (const a of answers) expect(a).toHaveLength(k);
                const held = new Set(answers.flat());
                for (const c of hand) {
                    expect(
                        held.has(c.id),
                        `n=${n} k=${k}: ${stableCardIdentity(c)} never kept`
                    ).toBe(true);
                }
            }
        }
    });
});
