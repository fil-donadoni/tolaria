// CR 709.5h — the trigger head "When you unlock this door": a Grammar Rule
// (`OTHER_HEADS`, `oracle/grammar/shared/triggerHead.ts`) lowering to the
// `door-unlocked` descriptor head. Which door is "this door" the head cannot
// know; the split derivation stamps the half's side as it merges the half's
// text (`cards/splitCard.ts`), so the compiled half carries the bare head and
// the card's merged descriptors name the door. The golden is a real corpus
// row; the refusal pins fail-closed on a card with no door.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import type { OracleCard } from "../types";

const TICKET_BOOTH: OracleCard = {
    oracleId: "4d01b62b-b924-4da5-8ff5-b2f29d7f19b2",
    name: "Ticket Booth // Tunnel of Hate",
    manaCost: "{2}{R} // {4}{R}{R}",
    typeLine: "Enchantment — Room // Enchantment — Room",
    oracleText: "",
    layout: "split",
    faces: [
        {
            name: "Ticket Booth",
            manaCost: "{2}{R}",
            typeLine: "Enchantment — Room",
            oracleText:
                "When you unlock this door, manifest dread.\n(You may cast either half. That door unlocks on the battlefield. As a sorcery, you may pay the mana cost of a locked door to unlock it.)",
        },
        {
            name: "Tunnel of Hate",
            manaCost: "{4}{R}{R}",
            typeLine: "Enchantment — Room",
            oracleText:
                "Whenever you attack, target attacking creature gains double strike until end of turn.\n(You may cast either half. That door unlocks on the battlefield. As a sorcery, you may pay the mana cost of a locked door to unlock it.)",
        },
    ],
};

const TICKET_BOOTH_DEFINITION = {
    name: "Ticket Booth // Tunnel of Hate",
    manaCost: {
        R: 3,
        X: 6,
    },
    types: ["Enchantment"],
    subtypes: ["Room"],
    triggerDescriptors: [
        {
            id: "ticket-booth-trigger",
            oracleText: "When you unlock this door, manifest dread.",
            head: {
                kind: "door-unlocked",
                door: "left",
            },
            effects: [
                {
                    op: "manifestDread",
                    player: "controller",
                },
            ],
        },
        {
            id: "tunnel-of-hate-trigger",
            oracleText:
                "Whenever you attack, target attacking creature gains double strike until end of turn.",
            head: {
                kind: "attacks",
                scope: "yours",
                oncePerEventBatch: true,
            },
            targetRequirement: {
                type: "Creature",
                count: 1,
                combatRoleFilter: ["attacking"],
            },
            effects: [
                {
                    op: "grantAbility",
                    target: {
                        target: 0,
                    },
                    ability: "double strike",
                    duration: {
                        phase: "end-of-turn",
                    },
                },
            ],
        },
    ],
    splitHalves: [
        {
            name: "Ticket Booth",
            manaCost: {
                X: 2,
                R: 1,
            },
            types: ["Enchantment"],
            subtypes: ["Room"],
            oracleText:
                "When you unlock this door, manifest dread.\n(You may cast either half. That door unlocks on the battlefield. As a sorcery, you may pay the mana cost of a locked door to unlock it.)",
            triggerDescriptors: [
                {
                    id: "ticket-booth-trigger",
                    oracleText: "When you unlock this door, manifest dread.",
                    head: {
                        kind: "door-unlocked",
                    },
                    effects: [
                        {
                            op: "manifestDread",
                            player: "controller",
                        },
                    ],
                },
            ],
        },
        {
            name: "Tunnel of Hate",
            manaCost: {
                X: 4,
                R: 2,
            },
            types: ["Enchantment"],
            subtypes: ["Room"],
            oracleText:
                "Whenever you attack, target attacking creature gains double strike until end of turn.\n(You may cast either half. That door unlocks on the battlefield. As a sorcery, you may pay the mana cost of a locked door to unlock it.)",
            triggerDescriptors: [
                {
                    id: "tunnel-of-hate-trigger",
                    oracleText:
                        "Whenever you attack, target attacking creature gains double strike until end of turn.",
                    head: {
                        kind: "attacks",
                        scope: "yours",
                        oncePerEventBatch: true,
                    },
                    targetRequirement: {
                        type: "Creature",
                        count: 1,
                        combatRoleFilter: ["attacking"],
                    },
                    effects: [
                        {
                            op: "grantAbility",
                            target: {
                                target: 0,
                            },
                            ability: "double strike",
                            duration: {
                                phase: "end-of-turn",
                            },
                        },
                    ],
                },
            ],
        },
    ],
    oracleText:
        "When you unlock this door, manifest dread.\n(You may cast either half. That door unlocks on the battlefield. As a sorcery, you may pay the mana cost of a locked door to unlock it.)\nWhenever you attack, target attacking creature gains double strike until end of turn.\n(You may cast either half. That door unlocks on the battlefield. As a sorcery, you may pay the mana cost of a locked door to unlock it.)",
};

describe('CR 709.5h — "When you unlock this door" (door-unlocked head)', () => {
    it("compiles Ticket Booth // Tunnel of Hate to its whole definition, the door stamped on the merged descriptor", () => {
        const outcome = compileCard(TICKET_BOOTH);
        expect(outcome.state).toBe("ready");
        if (outcome.state === "unparsed") return;
        expect(outcome.definition).toEqual(TICKET_BOOTH_DEFINITION);
    });

    it("refuses the head on a card that is not a split card — no door to name", () => {
        const outcome = compileCard({
            oracleId: "00000000-0000-0000-0000-000000000002",
            name: "Doorless",
            manaCost: "{2}{R}",
            typeLine: "Enchantment",
            oracleText: "When you unlock this door, manifest dread.",
            layout: "normal",
        });
        expect(outcome.state).toBe("unparsed");
        if (outcome.state !== "unparsed") return;
        expect(outcome.gaps.map((g) => g.reason).join(" | ")).toContain(
            "CR 709.5h"
        );
    });
});
