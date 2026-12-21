// "Players can't gain life." as a static clause (CR 119.7, CR 611.3a): a
// permanent's continuous lock on every player's life gain, in force exactly
// while the permanent is on the battlefield with its abilities.
//
//  1. GOLDEN — Giant Cindermaw compiled whole; Rampaging Ferocidon's lock
//     line read, its entering trigger still a gap of its own.
//  2. REFUSALS — the other holders the corpus prints ("Your opponents",
//     "Enchanted player", …) and the one-shot durations stay unparsed by the
//     static slot.
//  3. BEHAVIOUR — a compiled Cindermaw on the battlefield: a real `gainLife`
//     resolution gains nothing for either player; without the permanent, or
//     with its abilities lost (CR 613.1f), the gain lands. The reader answers
//     the same on the projected wire state.

import { describe, expect, it } from "vitest";
import { withTemporaryDefinition } from "../../cards/registry";
import type { CardDefinition, EffectOp } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { projectPublicState } from "../../gameProjections";
import { playerIsRestricted } from "../../gre/staticPlayerRestrictions";
import { resolveTopOfStack } from "../../gre/state";
import type { GameState } from "../../gre/state";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { staticSlot } from "../grammar/slots/staticSlot";
import { oracleCard, parseContext } from "./oracle.fixture";

const GIANT_CINDERMAW = oracleCard({
    oracleId: "bd0c0e85-ff24-46c9-a547-4f633355c131",
    name: "Giant Cindermaw",
    manaCost: "{2}{R}",
    typeLine: "Creature — Dinosaur Beast",
    oracleText:
        "Trample (This creature can deal excess combat damage to the player or planeswalker it's attacking.)\nPlayers can't gain life.",
    power: "4",
    toughness: "3",
});

const RAMPAGING_FEROCIDON = oracleCard({
    oracleId: "3e5ca524-8dd1-4f7f-a467-5210d768b8a1",
    name: "Rampaging Ferocidon",
    manaCost: "{2}{R}",
    typeLine: "Creature — Dinosaur",
    oracleText:
        "Menace\nPlayers can't gain life.\nWhenever another creature enters, this creature deals 1 damage to that creature's controller.",
    power: "3",
    toughness: "3",
});

describe("Players can't gain life — golden fixtures (CR 119.7, CR 611.3a)", () => {
    it("the static slot reads the line as an each-player life-gain lock", () => {
        const parsed = staticSlot.run(
            "Players can't gain life.",
            parseContext(GIANT_CINDERMAW)
        );
        expect(parsed.ok).toBe(true);
        if (!parsed.ok || parsed.value.kind !== "static")
            throw new Error("not a static clause");
        expect(parsed.value.clause).toEqual({
            kind: "players-cant-gain-life",
        });
    });

    it("Giant Cindermaw: trample beside the lock", () => {
        const outcome = compileCard(GIANT_CINDERMAW);
        if (outcome.state === "unparsed")
            throw new Error(JSON.stringify(outcome.gaps));
        expect(outcome.state).toBe("ready");
        if (outcome.state !== "ready") return;
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Giant Cindermaw",
                types: ["Creature"],
                subtypes: ["Dinosaur", "Beast"],
                manaCost: { X: 2, R: 1 },
                power: 4,
                toughness: 3,
                oracleText: GIANT_CINDERMAW.oracleText,
                staticAbilities: ["trample"],
                compiledStaticEffects: [
                    {
                        kind: "player-restriction",
                        id: "giant-cindermaw-players-cant-gain-life",
                        restriction: "cantGainLife",
                        appliesTo: "each-player",
                    },
                ],
            })
        );
    });

    it("Rampaging Ferocidon: the lock line is read; only its trigger line stays a gap", () => {
        const outcome = compileCard(RAMPAGING_FEROCIDON);
        expect(outcome.state).toBe("unparsed");
        if (outcome.state !== "unparsed") return;
        expect(outcome.gaps.map((g) => g.line)).toEqual([
            "Whenever another creature enters, this creature deals 1 damage to that creature's controller.",
        ]);
    });
});

describe("Players can't gain life — refusals (fail-closed neighbours)", () => {
    const refused = [
        // Other holders: each is its own clause, not this one.
        "Your opponents can't gain life.",
        "Enchanted player can't gain life.",
        "You can't gain life.",
        "Each player can't gain life.",
        "Your opponent can't gain life or remove poison counters.",
        // A duration makes it a one-shot effect, not a static ability.
        "Players can't gain life this turn.",
        "Players can't gain life for the rest of the game.",
    ];
    for (const line of refused)
        it(`refuses "${line}"`, () => {
            expect(staticSlot.run(line, parseContext()).ok).toBe(false);
        });
});

describe("a compiled Players-can't-gain-life permanent (CR 119.7, CR 611.3a)", () => {
    const CINDERMAW_ID = "compiled-giant-cindermaw-13455";

    function cindermaw(): CardDefinition {
        const outcome = compileCard(GIANT_CINDERMAW);
        if (outcome.state !== "ready") throw new Error(outcome.state);
        return { ...outcome.definition, id: CINDERMAW_ID, rarity: "common" };
    }

    /** "Target player gains 4 life." */
    const GAIN_SCRIPT: EffectOp[] = [
        { op: "gainLife", player: { target: 0 }, amount: 4 },
    ];
    const GAIN: CardDefinition = {
        id: "test-gain-life-13455",
        name: "test-gain-life-13455",
        rarity: "common",
        oracleText: "",
        manaCost: { W: 1 },
        types: ["Sorcery"],
        targetRequirement: { type: "player", count: 1 },
        effects: GAIN_SCRIPT,
    } as CardDefinition;

    function board(opts: { suppressed?: boolean; present?: boolean }) {
        const source =
            opts.present === false
                ? []
                : [
                      makeInstance(CINDERMAW_ID, {
                          id: "cindermaw",
                          controllerId: "p2",
                          ownerId: "p2",
                          ...(opts.suppressed
                              ? {
                                    abilitiesSuppressedBy: [
                                        { sourceId: "humility", seq: 1 },
                                    ],
                                }
                              : {}),
                      }),
                  ];
        return makeState({
            activePlayerId: "p1",
            players: [
                makePlayer("p1", { life: 20 }),
                makePlayer("p2", { life: 20, battlefield: source }),
            ],
        });
    }

    function gain(state: GameState, playerId: string): void {
        pushSpell(state, GAIN.id, "p1", [{ type: "player", id: playerId }]);
        resolveTopOfStack(state);
    }

    function lifeOf(state: GameState, id: string): number {
        return state.players.find((p) => p.id === id)!.life;
    }

    it("no player gains life — the opponent nor the source's controller", () => {
        withTemporaryDefinition(cindermaw(), () =>
            withTemporaryDefinition(GAIN, () => {
                const state = board({});
                gain(state, "p1");
                gain(state, "p2");
                expect(lifeOf(state, "p1")).toBe(20);
                expect(lifeOf(state, "p2")).toBe(20);
                expect(state.lifeGainedThisTurn?.p1 ?? 0).toBe(0);
            })
        );
    });

    it("control: without the permanent the gain lands (CR 611.3a)", () => {
        withTemporaryDefinition(cindermaw(), () =>
            withTemporaryDefinition(GAIN, () => {
                const state = board({ present: false });
                gain(state, "p1");
                expect(lifeOf(state, "p1")).toBe(24);
            })
        );
    });

    it("a source that lost its abilities locks nothing (CR 613.1f)", () => {
        withTemporaryDefinition(cindermaw(), () =>
            withTemporaryDefinition(GAIN, () => {
                const state = board({ suppressed: true });
                gain(state, "p2");
                expect(lifeOf(state, "p2")).toBe(24);
            })
        );
    });

    it("wire format: the projected state answers the same", () => {
        withTemporaryDefinition(cindermaw(), () => {
            const state = board({});
            const projected = projectPublicState(state, 1, "p1");
            expect(playerIsRestricted(projected, "p1", "cantGainLife")).toBe(
                true
            );
            expect(playerIsRestricted(projected, "p2", "cantGainLife")).toBe(
                true
            );
            const bare = projectPublicState(board({ present: false }), 1, "p1");
            expect(playerIsRestricted(bare, "p1", "cantGainLife")).toBe(false);
        });
    });
});
