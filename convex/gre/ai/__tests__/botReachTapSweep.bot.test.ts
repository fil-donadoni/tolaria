// Bot-play sweep (ADR 0105 § 7.2) — a sorcery that taps creatures en masse
// (issue #11040). A tap clears blockers for the attack that follows it (CR
// 509.1a: a blocker must be untapped) and the tapped creatures untap in their
// controller's next untap step (CR 701.26a), so on the symmetric pose the
// sweep tapped the holder's attackers with the opponent's blockers and the
// search rightly passed: the card read `never-chosen`. The race pose gives the
// holder an attacker the sweep leaves untapped and the opponent as much life
// as that attacker's power.

import { describe, expect, it } from "vitest";
import { getCardByName } from "../../../cards";
import { getCardColors } from "../../../cards/colors";
import { withTemporaryDefinition } from "../../../cards/registry";
import type {
    CardDefinition,
    EffectForEachSelector,
} from "../../../cards/types";
import { playBotReach } from "../botReach";
import { sorceryTapSweepRace } from "../botReachTarget";

const OPPOSING = ["Grizzly Bears", "Ornithopter"] as const;

const tapSweep = (
    suffix: string,
    select: Omit<EffectForEachSelector, "set" | "zone">,
    types: CardDefinition["types"] = ["Sorcery"]
): CardDefinition => ({
    id: `bot-reach-test:tap-sweep-${suffix}`,
    name: `Bot Reach Tap Sweep ${suffix}`,
    rarity: "common",
    manaCost: { generic: 2, W: 1 },
    types,
    effects: [
        {
            op: "forEach",
            select: {
                set: "permanents",
                zone: "battlefield",
                ...select,
            } as EffectForEachSelector,
            effects: [
                {
                    op: "tapUntap",
                    action: "tap",
                    target: { ref: "$each" },
                },
            ],
        },
    ],
});

/** Blinding Light's compiled script: "Tap all nonwhite creatures." */
const NONWHITE_TAP = tapSweep("nonwhite", {
    filter: { type: "Creature", excludeColor: "W" },
});

describe("Bot-play sweep — a sorcery tap sweep is posed as a race (CR 509.1a, 701.26a)", () => {
    it("a sweep of every player's nonwhite creatures gets a white attacker and the opponent at its power", () => {
        const race = sorceryTapSweepRace(NONWHITE_TAP, OPPOSING);
        expect(race).not.toBeNull();
        const attacker = getCardByName(race!.cards[0]!.name);
        expect(race!.cards[0]).toMatchObject({
            owner: "me",
            zone: "battlefield",
        });
        expect(getCardColors(attacker)).toContain("W");
        expect(race!.life.opp).toBe(attacker.power);
    });

    it("a sweep of the opponent's creatures alone attacks with the plain creature", () => {
        const race = sorceryTapSweepRace(
            tapSweep("opponent", {
                controller: "opponent",
                filter: { type: "Creature" },
            }),
            OPPOSING
        );
        expect(race?.cards[0]?.name).toBe("Grizzly Bears");
        expect(race?.life.opp).toBe(2);
    });

    it("no race where the sweep is an instant, the holder's own, or leaves an opposing blocker untapped", () => {
        const instant = tapSweep(
            "instant",
            { filter: { type: "Creature", excludeColor: "W" } },
            ["Instant"]
        );
        expect(sorceryTapSweepRace(instant, OPPOSING)).toBeNull();
        const own = tapSweep("own", {
            controller: "controller",
            filter: { type: "Creature" },
        });
        expect(sorceryTapSweepRace(own, OPPOSING)).toBeNull();
        // Ornithopter is colourless: a sweep of green creatures leaves it to block.
        const green = tapSweep("green", {
            filter: { type: "Creature", color: "G" },
        });
        expect(sorceryTapSweepRace(green, OPPOSING)).toBeNull();
    });

    it("plays the nonwhite tap sweep", () => {
        withTemporaryDefinition(NONWHITE_TAP, () => {
            expect(playBotReach(NONWHITE_TAP).outcome).toBe("played");
        });
    });
});
