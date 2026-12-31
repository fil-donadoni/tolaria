// Bot-play sweep (ADR 0105 § 7.2) — a sweep confined to the OPPONENT's
// creatures (issue #10625). "Each creature target opponent controls" (CR
// 115.1: the player is announced as the spell is cast) is the symmetric
// sweep minus the holder's own side. The symmetric pose (a 2/2 and a 0/2 a
// side) left 1 damage nothing to kill, so the search rightly passed and the
// card read `never-chosen`: the position, not the Bot, was the limit. The
// play itself (`playBotReach`) is pinned in `botReachPlaySweepPose`; this file
// holds the pose alone, which is cheap enough to be seen red.

import { describe, expect, it } from "vitest";
import { getCardByName } from "../../../cards";
import { withTemporaryDefinition } from "../../../cards/registry";
import type { CardDefinition } from "../../../cards/types";
import {
    ahead,
    castleCount,
    forEachDamage,
    forEachPump,
} from "./botReachPlay.fixture";

const OPPONENT_SLOT = {
    type: "player",
    count: 1,
    controller: "opponent",
} as const;

/** `def` with `targetRequirement` announced (CR 115.1). */
const targeting = (
    def: CardDefinition,
    targetRequirement: CardDefinition["targetRequirement"]
): CardDefinition => ({ ...def, targetRequirement });

const posesSurplus = (def: CardDefinition): void =>
    withTemporaryDefinition(def, () => {
        for (const seat of [0, 1] as const) {
            expect(ahead(def, seat, "Creature"), def.name).toBeGreaterThan(0);
            expect(castleCount(def, seat), def.name).toBe(0);
        }
    });

const posesNothing = (def: CardDefinition): void =>
    withTemporaryDefinition(def, () => {
        for (const seat of [0, 1] as const) {
            expect(ahead(def, seat, "Creature"), def.name).toBe(0);
            expect(castleCount(def, seat), def.name).toBe(2);
        }
    });

describe("Bot-play sweep — a sweep of the opponent's creatures alone (CR 120.3e, 704.5f, 704.5g)", () => {
    it("a damage sweep of the opponent's creatures is posed against their surplus of bodies that die to it", () => {
        posesSurplus(getCardByName("Simoon"));
        posesSurplus(
            forEachDamage("damage-opponent", {
                controller: "opponent",
                filter: { type: "Creature" },
            })
        );
        // A "target player" the holder aims at the opponent.
        posesSurplus(
            forEachDamage(
                "damage-target-player",
                { controller: { target: 0 }, filter: { type: "Creature" } },
                { type: "player", count: 1 }
            )
        );
    });

    it("a toughness shrink of a target player's creatures is posed the same way", () => {
        posesSurplus(getCardByName("Arms of Hadar"));
        posesSurplus(
            targeting(
                forEachPump(
                    "shrink-target-opponent",
                    {
                        controller: { target: 0 },
                    },
                    0,
                    -1
                ),
                OPPONENT_SLOT
            )
        );
    });

    it("no claim is made where the player slot is the holder's own, or the pump grows the bodies", () => {
        posesNothing(
            forEachDamage(
                "damage-target-self",
                { controller: { target: 0 }, filter: { type: "Creature" } },
                { type: "player", count: 1, controller: "you" }
            )
        );
        posesNothing(getCardByName("Day"));
    });

    it("an owner-scoped sweep reads as that player's side, not every player's (CR 108.3)", () => {
        posesSurplus(
            forEachDamage(
                "damage-owned-by-target-player",
                { owner: { target: 0 }, filter: { type: "Creature" } },
                { type: "player", count: 1 }
            )
        );
        posesNothing(
            forEachDamage(
                "damage-owned-by-target-self",
                { owner: { target: 0 }, filter: { type: "Creature" } },
                { type: "player", count: 1, controller: "you" }
            )
        );
    });
});
