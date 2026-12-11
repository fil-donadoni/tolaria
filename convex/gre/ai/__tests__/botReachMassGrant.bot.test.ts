// Bot-play sweep (ADR 0105 § 7.2) — an instant that grants the holder's own
// creatures a defensive keyword until end of turn (issue #11091). "Creatures
// you control gain reach" does nothing in a main phase with no flier
// attacking, "… gain shroud" nothing with no removal on the stack: casting and
// holding tie and the search rightly passed, so the card read `never-chosen`.
// The mass-grant window poses the threat the keyword answers: a lethal flier
// attack for reach (CR 702.17b), a destroy spell aimed at the holder's
// creature for shroud / hexproof / indestructible (CR 702.18a, 702.11b,
// 702.12b, 608.2b).
//
// A grant of protection from a chosen colour, one `forEach` per `optionChoice`
// mode (issue #11092), answers that removal through its colour (CR 702.16b).

import { describe, expect, it } from "vitest";
import { getCardByName } from "../../../cards";
import type { CardDefinition } from "../../../cards/types";
import {
    laterWindows,
    MASS_GRANT_WINDOW,
    playBotReachSeats,
} from "../botReach";
import { massGrantPose } from "../botReachMassGrant";

const massGrant = (
    ability: string,
    filter: { type: "Creature"; color?: "W" | "U" } = { type: "Creature" },
    types: CardDefinition["types"] = ["Instant"]
): CardDefinition => ({
    id: `bot-reach-test:mass-grant-${ability}-${filter.color ?? "any"}-${types[0]}`,
    name: `Bot Reach Mass Grant ${ability}`,
    rarity: "common",
    manaCost: { G: 1 },
    types,
    effects: [
        {
            op: "forEach",
            select: {
                set: "permanents",
                zone: "battlefield",
                controller: "controller",
                filter,
            },
            effects: [
                {
                    op: "grantAbility",
                    target: { ref: "$each" },
                    ability,
                    duration: { phase: "end-of-turn" },
                },
            ],
        },
    ],
});

/** "Choose a color. <filter> creatures [you control] gain protection from the
 *  chosen color": one `forEach` per `optionChoice` mode. */
const protectionChoice = (
    controller: "controller" | undefined,
    color?: "W"
): CardDefinition => ({
    id: `bot-reach-test:protection-choice-${controller ?? "all"}-${color ?? "any"}`,
    name: "Bot Reach Protection Choice",
    rarity: "common",
    manaCost: { W: 1 },
    types: ["Instant"],
    effects: [
        {
            op: "optionChoice",
            prompt: "Choose a color.",
            modes: (
                [
                    ["W", "white"],
                    ["B", "black"],
                ] as const
            ).map(([id, word]) => ({
                id,
                label: word,
                color: id,
                effects: [
                    {
                        op: "forEach" as const,
                        select: {
                            set: "permanents" as const,
                            zone: "battlefield" as const,
                            ...(controller ? { controller } : {}),
                            filter: {
                                type: "Creature" as const,
                                ...(color ? { color } : {}),
                            },
                        },
                        effects: [
                            {
                                op: "grantAbility" as const,
                                target: { ref: "$each" },
                                ability: `protection from ${word}`,
                                duration: { phase: "end-of-turn" as const },
                            },
                        ],
                    },
                ],
            })),
        },
    ],
});

describe("Bot-play sweep — an instant's own-side keyword grant is posed against its threat", () => {
    it("reach: one more attacking flier than the holder's flying blockers, the holder at one flier's damage", () => {
        const pose = massGrantPose(massGrant("reach"), 1);
        expect(pose?.position).toMatchObject({
            phase: "DECLARE_ATTACKERS",
            activePlayer: "opp",
            priority: "me",
            combat: { attackers: ["Wind Drake", "Wind Drake"] },
        });
        expect(pose?.cards).toEqual([
            {
                name: "Wind Drake",
                owner: "opp",
                zone: "battlefield",
                count: 2,
            },
        ]);
        expect(pose?.life).toEqual({ me: 2 });
    });

    it("shroud, hexproof, indestructible: the opponent's destroy spell is aimed at the holder's creature", () => {
        for (const ability of ["shroud", "hexproof", "indestructible"]) {
            const pose = massGrantPose(massGrant(ability), 1);
            expect(pose?.stack, ability).toEqual([
                {
                    kind: "spell",
                    name: "Terror",
                    controller: "opp",
                    targets: [
                        { kind: "permanent", name: "Craw Wurm", seat: "me" },
                    ],
                },
            ]);
            expect(pose?.cards, ability).toEqual([
                { name: "Craw Wurm", owner: "me", zone: "battlefield" },
            ]);
        }
    });

    it("protection from a chosen colour: the destroy spell is aimed at a body the grant reaches", () => {
        const aimedAt = (def: CardDefinition) =>
            massGrantPose(def, 0)?.stack?.[0]?.targets?.[0];
        // A grant to every creature reaches the holder's own.
        expect(aimedAt(protectionChoice(undefined))).toEqual({
            kind: "permanent",
            name: "Craw Wurm",
            seat: "me",
        });
        // A grant to white creatures is posed its white body.
        expect(aimedAt(protectionChoice("controller", "W"))).toEqual({
            kind: "permanent",
            name: "Serra Angel",
            seat: "me",
        });
    });

    it("no pose for a sorcery, a keyword with no threat, or a filter the posed body escapes", () => {
        expect(
            massGrantPose(massGrant("reach", undefined, ["Sorcery"]), 1)
        ).toBeNull();
        expect(massGrantPose(massGrant("haste"), 1)).toBeNull();
        // Grizzly Bears and Craw Wurm are green, Serra Angel white: a grant
        // to white creatures reaches no ground blocker, one to blue
        // creatures no posed body.
        expect(
            massGrantPose(
                massGrant("reach", { type: "Creature", color: "W" }),
                1
            )
        ).toBeNull();
        expect(
            massGrantPose(
                massGrant("shroud", { type: "Creature", color: "U" }),
                1
            )
        ).toBeNull();
    });

    it("the mass-grant window is posed last, after every earlier window", () => {
        const windows = laterWindows(getCardByName("Crossbow Ambush"));
        expect(windows[windows.length - 1]).toBe(MASS_GRANT_WINDOW);
    });

    it("plays the reach, the shroud and the chosen-colour protection grants", () => {
        for (const name of [
            "Crossbow Ambush",
            "Tortoise Formation",
            "Brave the Elements",
            "Reverent Mantra",
        ]) {
            expect(playBotReachSeats(getCardByName(name)), name).toEqual([
                { holderId: "p1", verdict: { outcome: "played" } },
                { holderId: "p2", verdict: { outcome: "played" } },
            ]);
        }
    }, 600_000);
});
