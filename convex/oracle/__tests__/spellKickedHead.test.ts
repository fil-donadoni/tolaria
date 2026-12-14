// "Whenever [you / an opponent / a player] kicks a spell" — the spell-kicked
// trigger head (CR 702.33d: a spell whose controller declares the intention to
// pay a kicker cost "has been kicked").
//
//  1. ACCEPTED — each printed subject reads as the head with its scope, and a
//     kicker-naming body ("that player") reads `$event.casterId`, the census
//     row of `SPELL_KICKED`.
//  2. REFUSED — the neighbours no row spells: a filtered kick ("a creature
//     spell"), the cast head's wording, and "kicked" (a past participle names
//     a spell's state, not the event).
//
// No GOLDEN fixture: the only corpus card with this head, Saproling
// Infestation, says "you create a 1/1 green Saproling creature token", and the
// body's redundant "you" before `create` is a separate Grammar Gap (it refuses
// the same body behind a cast head), so no corpus card compiles whole yet.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { oracleCard } from "./oracle.fixture";

function compile(oracleText: string) {
    return compileCard(
        oracleCard({
            name: "Kick Watcher",
            manaCost: "{1}{G}",
            typeLine: "Enchantment",
            oracleText,
        })
    );
}

function headOf(oracleText: string): unknown {
    const outcome = compile(oracleText);
    if (outcome.state === "unparsed") return outcome.gaps[0]?.reason;
    return outcome.definition.triggerDescriptors?.[0]?.head;
}

describe("spell-kicked head (CR 702.33d)", () => {
    it.each([
        ["whenever you kick a spell", "you"],
        ["whenever an opponent kicks a spell", "opponents"],
        ["whenever a player kicks a spell", "any"],
    ] as const)("%s → scope %s", (words, scope) => {
        expect(
            headOf(`${words[0].toUpperCase()}${words.slice(1)}, draw a card.`)
        ).toEqual({
            kind: "spell-kicked",
            scope,
        });
    });

    it("a body naming the kicker reads the event's casterId", () => {
        const outcome = compile(
            "Whenever an opponent kicks a spell, that player loses 1 life."
        );
        // Parsed whole; `quarantine` (not `ready`) only because the smoke
        // planner cannot stage a `$event` binding without a golden fixture.
        expect(outcome.state).not.toBe("unparsed");
        if (outcome.state === "unparsed") return;
        expect(JSON.stringify(outcome.definition.triggerDescriptors)).toContain(
            '"$event.casterId"'
        );
    });

    it.each([
        "Whenever you kick a creature spell, draw a card.",
        "Whenever a spell is kicked, draw a card.",
        "Whenever you kicked a spell, draw a card.",
    ])("refuses %s", (text) => {
        expect(compile(text).state).toBe("unparsed");
    });
});
