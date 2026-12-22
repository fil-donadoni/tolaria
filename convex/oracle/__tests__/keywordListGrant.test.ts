// A keyword grant naming SEVERAL keywords (CR 613.1f, layer 6): "<one object>
// gains <keyword> and <keyword> until end of turn", or the serial list
// "<keyword>, <keyword>, and <keyword>". One `grantAbility` per printed
// keyword, in printed order, each with the sentence's one duration.
//
//  1. GOLDENS — one per accepted form: the pair and the serial list, behind
//     the announced-target pronoun ("It gains …"), and the pair on a printed
//     target.
//  2. REFUSALS — a member outside the Mechanics Registry, a repeated keyword,
//     an or-list (that is the "your choice of" grant), and the indefinite
//     (no duration) list, which only one keyword evidences.
//  3. The creature-only turn locks behind the same pronoun (CR 509.1b,
//     CR 701.19c): "It can't block this turn", "It can't be regenerated this
//     turn" after a damage sentence — read only when the one announced target
//     is a creature.
import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";

const COUNTER = {
    op: "counters",
    action: "add",
    counter: "+1/+1",
    target: { target: 0 },
    count: 1,
} as const;

function grant(ability: string) {
    return {
        op: "grantAbility",
        target: { target: 0 },
        ability,
        duration: { phase: "end-of-turn" },
    };
}

function instant(name: string, oracleText: string) {
    return compileCard({
        oracleId: "00000000-0000-0000-0000-000000000000",
        name,
        manaCost: "{1}{G}",
        typeLine: "Instant",
        oracleText,
        layout: "normal",
    });
}

describe("keyword-list grant — goldens (CR 613.1f)", () => {
    it("Lightfoot Technique — a pair behind the announced pronoun", () => {
        const oracleText =
            'Put a +1/+1 counter on target creature. It gains flying and indestructible until end of turn. (Damage and effects that say "destroy" don\'t destroy it.)';
        const outcome = compileCard({
            oracleId: "601b7481-19fc-4779-950e-883a9a22aec3",
            name: "Lightfoot Technique",
            manaCost: "{1}{W}",
            typeLine: "Instant",
            oracleText,
            layout: "normal",
        });
        expect(outcome.state).toBe("ready");
        if (outcome.state === "unparsed") return;
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Lightfoot Technique",
                types: ["Instant"],
                manaCost: { W: 1, X: 1 },
                oracleText,
                effects: [COUNTER, grant("flying"), grant("indestructible")],
                targetRequirement: { type: "Creature", count: 1 },
            })
        );
    });

    it("Gaea's Gift — a serial list behind the announced pronoun", () => {
        const oracleText =
            "Put a +1/+1 counter on target creature you control. It gains reach, trample, hexproof, and indestructible until end of turn. (It can't be the target of spells or abilities your opponents control. Damage and effects that say \"destroy\" don't destroy it.)";
        const outcome = compileCard({
            oracleId: "2cb95721-56c8-4008-8055-579a5a97fc8b",
            name: "Gaea's Gift",
            manaCost: "{1}{G}",
            typeLine: "Instant",
            oracleText,
            layout: "normal",
        });
        expect(outcome.state).toBe("ready");
        if (outcome.state === "unparsed") return;
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Gaea's Gift",
                types: ["Instant"],
                manaCost: { G: 1, X: 1 },
                oracleText,
                effects: [
                    COUNTER,
                    grant("reach"),
                    grant("trample"),
                    grant("hexproof"),
                    grant("indestructible"),
                ],
                targetRequirement: {
                    type: "Creature",
                    count: 1,
                    controller: "you",
                },
            })
        );
    });

    it("a pair on a printed target", () => {
        const outcome = instant(
            "Probe",
            "Target creature gains flying and first strike until end of turn."
        );
        expect(outcome.state).not.toBe("unparsed");
        if (outcome.state === "unparsed") return;
        expect(outcome.definition.effects).toEqual([
            grant("flying"),
            grant("first strike"),
        ]);
    });
});

describe("keyword-list grant — refused neighbours (fail-closed)", () => {
    it.each([
        [
            "a member outside the registry",
            "Target creature gains flying and banding-ish until end of turn.",
        ],
        [
            "a repeated keyword",
            "Target creature gains flying and flying until end of turn.",
        ],
        [
            "a serial list with a repeated keyword",
            "Target creature gains flying, trample, and flying until end of turn.",
        ],
        [
            "a serial list missing its conjunction",
            "Target creature gains flying, trample, haste until end of turn.",
        ],
        [
            "an or-list is the choice grant, not a list",
            "Target creature gains flying or trample until end of turn.",
        ],
    ])("%s", (_label, oracleText) => {
        expect(instant("Probe", oracleText).state).toBe("unparsed");
    });

    it("a planned keyword later in the list is censused (quarantine, not ready)", () => {
        const outcome = instant(
            "Probe",
            "Target creature gains flying and partner until end of turn."
        );
        expect(outcome.state).toBe("quarantine");
        if (outcome.state !== "quarantine") return;
        expect(JSON.stringify(outcome)).toContain("partner");
    });

    it("an indefinite list (no duration) stays refused", () => {
        const outcome = instant(
            "Probe",
            "Return target creature card from your graveyard to the battlefield. That creature gains haste and trample."
        );
        expect(outcome.state).toBe("unparsed");
    });
});

describe("creature-only turn locks behind the announced pronoun (CR 509.1b, CR 701.19c)", () => {
    it("Rage of Purphoros — a regeneration lock on the damaged target", () => {
        const oracleText =
            "Rage of Purphoros deals 4 damage to target creature. It can't be regenerated this turn. Scry 1. (Look at the top card of your library. You may put that card on the bottom.)";
        const outcome = compileCard({
            oracleId: "d6667a93-c706-451f-a83d-ffe5b9b9e53e",
            name: "Rage of Purphoros",
            manaCost: "{4}{R}",
            typeLine: "Sorcery",
            oracleText,
            layout: "normal",
        });
        expect(outcome.state).toBe("ready");
        if (outcome.state === "unparsed") return;
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Rage of Purphoros",
                types: ["Sorcery"],
                manaCost: { R: 1, X: 4 },
                oracleText,
                effects: [
                    { op: "dealDamage", amount: 4, to: { target: 0 } },
                    { op: "preventRegeneration", target: { target: 0 } },
                    {
                        op: "scryReorder",
                        player: "controller",
                        count: 1,
                        destination: "library-bottom",
                    },
                ],
                targetRequirement: { type: "Creature", count: 1 },
            })
        );
    });

    it("Duel Tactics — a block lock on the damaged target", () => {
        const outcome = compileCard({
            oracleId: "262c5ac9-af41-42d1-a53a-8a671eedd5a6",
            name: "Duel Tactics",
            manaCost: "{R}",
            typeLine: "Sorcery",
            oracleText:
                "Duel Tactics deals 1 damage to target creature. It can't block this turn.\nFlashback {1}{R} (You may cast this card from your graveyard for its flashback cost. Then exile it.)",
            layout: "normal",
        });
        expect(outcome.state).toBe("ready");
        if (outcome.state === "unparsed") return;
        expect(outcome.definition.effects).toEqual([
            { op: "dealDamage", amount: 1, to: { target: 0 } },
            {
                op: "restrictCombat",
                restriction: "cant-block",
                target: { target: 0 },
            },
        ]);
        expect(outcome.definition.targetRequirement).toEqual({
            type: "Creature",
            count: 1,
        });
    });

    it.each([
        [
            "a block lock on a pronoun naming a permanent",
            "Untap target permanent. It can't block this turn.",
        ],
        [
            "a regeneration lock on a pronoun naming any target",
            "{self} deals 1 damage to any target. It can't be regenerated this turn.",
        ],
        [
            "a lock with no target announced before it",
            "It can't block this turn.",
        ],
    ])("refuses %s", (_label, oracleText) => {
        expect(instant("Probe", oracleText).state).toBe("unparsed");
    });
});
