// Bot-play sweep (ADR 0105 § 7.2) — an instant that pumps the holder's OWN
// creatures (CR 613.4c: "white creatures you control get +2/+2") is a combat
// trick without a target (issue #10674). In a main phase the holder's surplus
// of attackers already wins, so casting it and holding it tie and the Bot
// rightly keeps the card; the sweep read that as `never-chosen`. The trick
// window (CR 509.1, declare blockers) poses the holder's attacker blocked by
// a creature it trades with, which the pump turns into a won combat — with an
// attacker the pump's filter admits, and no Castle propping both bodies past
// what a +1/+1 decides. The pose is pinned here, cheap; the play below.

import { describe, expect, it } from "vitest";
import { tryGetCardByName } from "../../../cards";
import { getCardColors } from "../../../cards/colors";
import { withTemporaryDefinition } from "../../../cards/registry";
import type { CardDefinition, EffectCardFilter } from "../../../cards/types";
import {
    botReachSpec,
    laterWindows,
    playBotReachSeats,
    TRICK_WINDOW,
} from "../botReach";
import { massPumpTrickPose } from "../botReachTarget";

interface Clause {
    readonly filter: EffectCardFilter;
    readonly power: number;
    readonly toughness: number;
    readonly controller?: "controller";
}

/** The attacker the pose declares. */
const attackerOf = (def: CardDefinition): string => {
    const ref = massPumpTrickPose(def)!.position.combat!.attackers![0]!;
    return typeof ref === "string" ? ref : ref.name;
};

/** An instant whose script is one `forEach` pump per clause. */
const massPump = (
    id: string,
    clauses: readonly Clause[],
    types: CardDefinition["types"] = ["Instant"]
): CardDefinition => ({
    id: `bot-reach-test:${id}`,
    name: `Bot Reach ${id}`,
    rarity: "common",
    manaCost: { W: 1, generic: 1 },
    types,
    effects: clauses.map((c) => ({
        op: "forEach",
        select: {
            set: "permanents",
            zone: "battlefield",
            ...(c.controller === undefined ? {} : { controller: c.controller }),
            filter: c.filter,
        },
        effects: [
            {
                op: "pump",
                target: { ref: "$each" },
                power: c.power,
                toughness: c.toughness,
                duration: { phase: "end-of-turn" },
            },
        ],
    })),
});

const OWN = "controller" as const;
const WHITE_PLEDGE = massPump("white-pledge", [
    {
        filter: { type: "Creature", color: "W" },
        power: 2,
        toughness: 2,
        controller: OWN,
    },
]);
const ZOMBIE_SPLIT = massPump("zombie-split", [
    { filter: { subtype: "Zombie" }, power: 2, toughness: 1, controller: OWN },
    {
        filter: { type: "Creature", excludeSubtype: "Zombie" },
        power: 1,
        toughness: 1,
        controller: OWN,
    },
]);
/** Green creatures +1/+1, nongreen +1/+0 — a colour split. */
const COLOUR_SPLIT = massPump("colour-split", [
    {
        filter: { type: "Creature", color: "G" },
        power: 1,
        toughness: 1,
        controller: OWN,
    },
    {
        filter: { type: "Creature", excludeColor: "G" },
        power: 1,
        toughness: 0,
        controller: OWN,
    },
]);
const NONGREEN_ONLY = massPump("nongreen-only", [
    {
        filter: { type: "Creature", excludeColor: "G" },
        power: 1,
        toughness: 1,
        controller: OWN,
    },
]);

describe("Bot-play sweep — a mass pump of the holder's own creatures is a combat trick (CR 613.4c, 509.1)", () => {
    it("poses a filtered pump's attacker: a plain body the filter admits, traded with unpumped", () => {
        withTemporaryDefinition(WHITE_PLEDGE, () => {
            const pose = massPumpTrickPose(WHITE_PLEDGE)!;
            const attacker = attackerOf(WHITE_PLEDGE);
            const body = tryGetCardByName(attacker)!;
            expect(getCardColors(body)).toContain("W");
            expect(body.toughness as number).toBeLessThanOrEqual(2);
            expect(pose.cards).toEqual([
                { name: attacker, owner: "me", zone: "battlefield" },
            ]);
            expect(laterWindows(WHITE_PLEDGE)).toContain(TRICK_WINDOW);
            const spec = botReachSpec(WHITE_PLEDGE, TRICK_WINDOW);
            expect(spec.combat!.attackers).toEqual([attacker]);
            expect(
                spec.cards.some((c) => c.name === attacker && c.owner === "me")
            ).toBe(true);
            expect(spec.cards.some((c) => c.name === "Castle")).toBe(false);
        });
    });

    it("an excluded colour or creature type is read, so the base creature attacks when it is admitted", () => {
        for (const def of [ZOMBIE_SPLIT, COLOUR_SPLIT]) {
            const pose = massPumpTrickPose(def)!;
            expect(pose.position.combat!.attackers, def.name).toEqual([
                "Grizzly Bears",
            ]);
            expect(pose.cards, def.name).toEqual([]);
        }
        // "Nongreen creatures" exclude the green base creature.
        withTemporaryDefinition(NONGREEN_ONLY, () => {
            const attacker = attackerOf(NONGREEN_ONLY);
            expect(attacker).not.toBe("Grizzly Bears");
            expect(getCardColors(tryGetCardByName(attacker)!)).not.toContain(
                "G"
            );
        });
    });

    it("no trick is posed for a sorcery, a pump of every player's creatures, or power alone", () => {
        const pumps = (controller?: "controller", toughness = 1): Clause[] => [
            { filter: { type: "Creature" }, power: 1, toughness, controller },
        ];
        expect(
            massPumpTrickPose(massPump("sorcery", pumps(OWN), ["Sorcery"]))
        ).toBeNull();
        expect(massPumpTrickPose(massPump("everyone", pumps()))).toBeNull();
        expect(
            massPumpTrickPose(massPump("power-only", pumps(OWN, 0)))
        ).toBeNull();
    });

    it("played — each shape is cast into the blocked attack it turns", () => {
        for (const def of [WHITE_PLEDGE, ZOMBIE_SPLIT, COLOUR_SPLIT]) {
            withTemporaryDefinition(def, () => {
                expect(playBotReachSeats(def), def.name).toEqual([
                    { holderId: "p1", verdict: { outcome: "played" } },
                    { holderId: "p2", verdict: { outcome: "played" } },
                ]);
            });
        }
    }, 600_000);
});
