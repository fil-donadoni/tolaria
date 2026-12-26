// Tiered (CR 702.183a): the bare keyword heads a bulleted mode list whose
// modes each print a name, a cost and the effect. GOLDEN — Fire Magic compiled
// whole. REFUSALS — the neighbours the rule must not read.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { oracleCard } from "./oracle.fixture";

function instant(oracleText: string) {
    return compileCard(
        oracleCard({
            name: "Fire Magic",
            manaCost: "{R}",
            typeLine: "Instant",
            oracleText,
            power: undefined,
            toughness: undefined,
        })
    );
}

const REMINDER = "Tiered (Choose one additional cost.)";
const FIRE = "• Fire — {0} — Fire Magic deals 1 damage to each creature.";
const FIRA = "• Fira — {2} — Fire Magic deals 2 damage to each creature.";
const FIRAGA = "• Firaga — {5} — Fire Magic deals 3 damage to each creature.";

const damageEach = (amount: number) => ({
    op: "forEach",
    select: {
        set: "permanents",
        zone: "battlefield",
        filter: { type: "Creature" },
    },
    effects: [{ op: "dealDamage", amount, to: { ref: "$each" } }],
});

/** One mode as compiled: its printed line is its label and its text. */
const compiledMode = (id: string, line: string, amount: number) => ({
    id,
    label: line.slice("• ".length, -1),
    oracleText: line.slice("• ".length),
    effects: [damageEach(amount)],
});

describe("Tiered mode lists (CR 702.183)", () => {
    it("GOLDEN — exactly one mode, one cost entry per mode", () => {
        const text = [REMINDER, FIRE, FIRA, FIRAGA].join("\n");
        const result = instant(text);
        expect(result.state).toBe("ready");
        const mode = (n: number) => `fire-magic-mode-${n}`;
        // Choose one: no `modeSelection` is exactly one mode (CR 700.2a).
        expect((result as { definition?: unknown }).definition).toEqual({
            name: "Fire Magic",
            types: ["Instant"],
            manaCost: { R: 1 },
            oracleText: text,
            kickers: [
                {
                    id: "tiered-1",
                    keyword: "tiered",
                    description: "Fire — {0}",
                    mana: {},
                    forMode: mode(1),
                },
                {
                    id: "tiered-2",
                    keyword: "tiered",
                    description: "Fira — {2}",
                    mana: { X: 2 },
                    forMode: mode(2),
                },
                {
                    id: "tiered-3",
                    keyword: "tiered",
                    description: "Firaga — {5}",
                    mana: { X: 5 },
                    forMode: mode(3),
                },
            ],
            modes: [
                compiledMode(mode(1), FIRE, 1),
                compiledMode(mode(2), FIRA, 2),
                compiledMode(mode(3), FIRAGA, 3),
            ],
        });
    });

    it.each([
        ["a mode with no cost", [REMINDER, FIRE, "• Blizzard — Draw a card."]],
        ["a mode with no name", [REMINDER, FIRE, "• {2} — Draw a card."]],
        ["a tiered line under a choose-one head", ["Choose one —", FIRE, FIRA]],
        ["a single mode", [REMINDER, FIRE]],
        ["a variable cost", [REMINDER, FIRE, "• Big — {X} — Draw a card."]],
    ])("refuses %s", (_name, lines) => {
        expect(instant(lines.join("\n")).state).toBe("unparsed");
    });
});
