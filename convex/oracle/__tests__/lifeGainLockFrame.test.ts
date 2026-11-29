// The `restrictLifeGain` Verb Frame (issue #3239): "<player> can't gain life
// for the rest of the game" (CR 119.7 + CR 611.2a) — one frame, one Op — and
// its "this turn" duration (CR 514.2, issue #11229).
//
//  1. GOLDEN — an announced player locked by a spell, compiled whole and
//     compared against the entire Compiled Definition; the damaged-player
//     form behind a trigger head is Stigma Lasher, the last describe; the
//     "this turn" lock on an announced player, on "Players" (a forEach over
//     the players) and on "Your opponents".
//  2. REFUSALS — the neighbours the frame does not read (another duration)
//     pinned `unparsed`, so fail-closed is asserted.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { oracleCard } from "./oracle.fixture";

describe("restrictLifeGain frame — can't gain life for the rest of the game (CR 119.7, CR 611.2a)", () => {
    it("an announced player — spell slot", () => {
        const outcome = compileCard(
            oracleCard({
                name: "Probe",
                manaCost: "{1}{R}",
                typeLine: "Sorcery",
                oracleText:
                    "Target player can't gain life for the rest of the game.",
            })
        );
        if (outcome.state === "unparsed")
            throw new Error(JSON.stringify(outcome.gaps));
        expect(outcome.state).toBe("ready");
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Probe",
                types: ["Sorcery"],
                manaCost: { X: 1, R: 1 },
                oracleText:
                    "Target player can't gain life for the rest of the game.",
                effects: [{ op: "restrictLifeGain", player: { target: 0 } }],
                targetRequirement: { type: "player", count: 1 },
            })
        );
    });

    it.each([
        [
            "a duration it does not read",
            "Target player can't gain life until your next turn.",
        ],
        ["a subject that is no player", "Creatures can't gain life this turn."],
    ])("refuses %s", (_label, oracleText) => {
        const outcome = compileCard(
            oracleCard({
                name: "Probe",
                manaCost: "{1}{R}",
                typeLine: "Sorcery",
                oracleText,
            })
        );
        expect(outcome.state).toBe("unparsed");
    });
});

describe('restrictLifeGain frame — "this turn" (CR 119.7, CR 514.2)', () => {
    const probe = (oracleText: string) =>
        compileCard(
            oracleCard({
                name: "Probe",
                manaCost: "{1}{R}",
                typeLine: "Instant",
                oracleText,
            })
        );

    it("an announced player, turn-scoped", () => {
        const oracleText = "Target player can't gain life this turn.";
        const outcome = probe(oracleText);
        if (outcome.state === "unparsed")
            throw new Error(JSON.stringify(outcome.gaps));
        expect(outcome.state).toBe("ready");
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Probe",
                types: ["Instant"],
                manaCost: { X: 1, R: 1 },
                oracleText,
                effects: [
                    {
                        op: "restrictLifeGain",
                        player: { target: 0 },
                        duration: "turn",
                    },
                ],
                targetRequirement: { type: "player", count: 1 },
            })
        );
    });

    // "Players" is every player: a forEach over the player set.
    it("Players — a forEach over the players", () => {
        const oracleText = "Players can't gain life this turn.";
        const outcome = probe(oracleText);
        if (outcome.state === "unparsed")
            throw new Error(JSON.stringify(outcome.gaps));
        expect(outcome.definition.effects).toEqual([
            {
                op: "forEach",
                select: { set: "players" },
                effects: [
                    {
                        op: "restrictLifeGain",
                        player: { ref: "$each" },
                        duration: "turn",
                    },
                ],
            },
        ]);
    });

    // CR 102.2 — two players: "your opponents" is the one other player.
    it("Your opponents — the opponent", () => {
        const outcome = probe("Your opponents can't gain life this turn.");
        if (outcome.state === "unparsed")
            throw new Error(JSON.stringify(outcome.gaps));
        expect(outcome.definition.effects).toEqual([
            { op: "restrictLifeGain", player: "opponent", duration: "turn" },
        ]);
    });

    it("a sweep reads the game-long lock too (CR 611.2a)", () => {
        const outcome = probe(
            "Players can't gain life for the rest of the game."
        );
        if (outcome.state === "unparsed")
            throw new Error(JSON.stringify(outcome.gaps));
        expect(outcome.definition.effects).toEqual([
            {
                op: "forEach",
                select: { set: "players" },
                effects: [{ op: "restrictLifeGain", player: { ref: "$each" } }],
            },
        ]);
    });
});

describe("restrictLifeGain frame — the damaged player behind a trigger head (CR 119.7)", () => {
    // CR 119.7 + CR 611.2a — "Whenever this creature deals damage to a
    // player, that player can't gain life for the rest of the game": the
    // `restrictLifeGain` frame on the damaged player,
    // `DAMAGE_DEALT.damagedPlayer`, which the canned smoke scenario now seeds
    // and runs, so the whole definition is pinned here instead.
    it("Stigma Lasher — the damaged player's lock", () => {
        const outcome = compileCard({
            oracleId: "7e4a1286-cac6-491f-a32d-64fb98d35de2",
            name: "Stigma Lasher",
            manaCost: "{R}{R}",
            typeLine: "Creature — Elemental Shaman",
            oracleText:
                "Wither (This deals damage to creatures in the form of -1/-1 counters.)\nWhenever this creature deals damage to a player, that player can't gain life for the rest of the game.",
            power: "2",
            toughness: "2",
            layout: "normal",
        });
        expect(outcome.state).toBe("ready");
        if (outcome.state === "unparsed") return;
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Stigma Lasher",
                types: ["Creature"],
                subtypes: ["Elemental", "Shaman"],
                manaCost: { R: 2 },
                power: 2,
                toughness: 2,
                oracleText:
                    "Wither (This deals damage to creatures in the form of -1/-1 counters.)\nWhenever this creature deals damage to a player, that player can't gain life for the rest of the game.",
                staticAbilities: ["wither"],
                compiledTriggeredAbilities: [
                    {
                        id: "stigma-lasher-trigger",
                        oracleText:
                            "Whenever this creature deals damage to a player, that player can't gain life for the rest of the game.",
                        head: {
                            kind: "damage-dealt",
                            source: "self",
                            recipient: "player",
                        },
                        effects: [
                            {
                                op: "restrictLifeGain",
                                player: { ref: "$event.damagedPlayer" },
                            },
                        ],
                    },
                ],
            })
        );
    });
});
