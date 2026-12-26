// "<source> deals N damage to <recipient> and you draw a card." — two
// independent instructions in printed order (CR 608.2c), the draw sibling of
// "… and you gain N life".
//
//  1. GOLDEN — Sword of Fire and Ice's trigger, Blade Juggler's.
//  2. REFUSALS — a draw by anyone else, or with the subject elided.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { oracleCard } from "./oracle.fixture";

const trigger = (typeLine: string, oracleText: string) => {
    const outcome = compileCard(
        oracleCard({
            typeLine,
            oracleText,
            ...(typeLine.startsWith("Creature")
                ? { power: "3", toughness: "2" }
                : { power: undefined, toughness: undefined }),
        })
    );
    return outcome.state === "unparsed"
        ? undefined
        : outcome.definition.triggerDescriptors![0]!;
};

describe("damage, then the controller's draw — golden (CR 608.2c)", () => {
    it("Sword of Fire and Ice: any target, then a card", () => {
        const read = trigger(
            "Artifact — Equipment",
            "Whenever equipped creature deals combat damage to a player, this Equipment deals 2 damage to any target and you draw a card.\nEquip {2}"
        );
        expect(read?.head).toEqual({
            kind: "damage-dealt",
            source: "host",
            recipient: "player",
            combat: true,
        });
        expect(read?.targetRequirement).toEqual({ type: "any", count: 1 });
        expect(read?.effects).toEqual([
            { op: "dealDamage", amount: 2, to: { target: 0 } },
            { op: "draw", player: "controller", count: 1 },
        ]);
    });

    it("Blade Juggler: its controller, no target", () => {
        const read = trigger(
            "Creature — Human Rogue",
            "When this creature enters, it deals 1 damage to you and you draw a card."
        );
        expect(read?.targetRequirement).toBeUndefined();
        expect(read?.effects).toEqual([
            { op: "dealDamage", amount: 1, to: { player: "controller" } },
            { op: "draw", player: "controller", count: 1 },
        ]);
    });
});

describe("damage, then the controller's draw — refusals", () => {
    it.each([
        "When this creature enters, it deals 1 damage to you and draw a card.",
        "When this creature enters, it deals 1 damage to you and you draw that many cards.",
        "When this creature enters, it deals 1 damage to you and you draw a card for each Rat you control.",
    ])("refuses %s", (line) => {
        expect(trigger("Creature — Human Rogue", line)).toBeUndefined();
    });
});
