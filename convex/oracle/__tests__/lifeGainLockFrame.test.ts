// The `restrictLifeGain` Verb Frame (issue #3239): "<player> can't gain life
// for the rest of the game" (CR 119.7 + CR 611.2a) — one frame, one Op.
//
//  1. GOLDEN — an announced player locked by a spell, compiled whole and
//     compared against the entire Compiled Definition; the damaged-player
//     form behind a trigger head is Stigma Lasher, the last describe.
//  2. REFUSALS — the neighbours the frame does not read ("this turn",
//     a sweep of players) pinned `unparsed`, so fail-closed is asserted.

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
        ["a turn-scoped lock", "Target player can't gain life this turn."],
        [
            "a sweep of players",
            "Players can't gain life for the rest of the game.",
        ],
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
