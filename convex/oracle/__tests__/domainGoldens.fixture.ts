// Domain goldens (CR 207.2c): whole Compiled Definitions for the Domain amount
// forms. They were `GOLDEN_FIXTURES` rows while the smoke generator could not
// stage a Domain count; it now seeds basic lands for one (issue #11052), so
// the registry refuses them as clearing nothing and they live here, read by
// `domainAmount.test.ts` and `massPump.test.ts`.

import type { GoldenFixture } from "../grammar/fixtures";

export const DOMAIN_GOLDENS: readonly GoldenFixture[] = [
    // CR 613.4c + CR 207.2c — "Domain — Target creature gets +1/+1 until end of turn for each basic land type among lands you control": the same per-Domain step on ONE announced creature. Exhibits a pump amount the canned smoke scenario cannot know, on a target slot (issue #4132).
    {
        rule: "effect clause",
        card: {
            name: "Gaea's Might",
            manaCost: "{G}",
            typeLine: "Instant",
            oracleText:
                "Domain — Target creature gets +1/+1 until end of turn for each basic land type among lands you control.",
            oracleId: "73b26f12-78eb-4d01-9dd6-ee643c7a80a8",
            layout: "normal",
        },
        expected: {
            name: "Gaea's Might",
            types: ["Instant"],
            manaCost: { G: 1 },
            oracleText:
                "Domain — Target creature gets +1/+1 until end of turn for each basic land type among lands you control.",
            effects: [
                {
                    op: "pump",
                    target: { target: 0 },
                    power: { domain: { of: "controller" } },
                    toughness: { domain: { of: "controller" } },
                    duration: { phase: "end-of-turn" },
                },
            ],
            targetRequirement: { type: "Creature", count: 1 },
        },
    },
    // CR 613.4c + CR 207.2c — "Domain — Target creature gets -1/-1 until end of turn for each basic land type among lands you control": the shrink twin of the fixture above, whose amount is a negated Domain (issue #4132).
    {
        rule: "effect clause",
        card: {
            name: "Drag Down",
            manaCost: "{2}{B}",
            typeLine: "Instant",
            oracleText:
                "Domain — Target creature gets -1/-1 until end of turn for each basic land type among lands you control.",
            oracleId: "30e397e9-a705-4484-8387-04fb84010b2d",
            layout: "normal",
        },
        expected: {
            name: "Drag Down",
            types: ["Instant"],
            manaCost: { X: 2, B: 1 },
            oracleText:
                "Domain — Target creature gets -1/-1 until end of turn for each basic land type among lands you control.",
            effects: [
                {
                    op: "pump",
                    target: { target: 0 },
                    power: { negate: { domain: { of: "controller" } } },
                    toughness: { negate: { domain: { of: "controller" } } },
                    duration: { phase: "end-of-turn" },
                },
            ],
            targetRequirement: { type: "Creature", count: 1 },
        },
    },
    // CR 107.3 + CR 207.2c — "deals X damage to any target, where X is the number of basic land types among lands you control": the damage amount is the controller's Domain, which the canned smoke scenario cannot size (it seeds no basic lands).
    {
        rule: "effect clause",
        card: {
            name: "Tribal Flames",
            manaCost: "{1}{R}",
            typeLine: "Sorcery",
            oracleText:
                "Domain — Tribal Flames deals X damage to any target, where X is the number of basic land types among lands you control.",
            oracleId: "c82eda61-d195-49c9-8ff0-a78dfa650689",
            layout: "normal",
        },
        expected: {
            name: "Tribal Flames",
            types: ["Sorcery"],
            manaCost: { X: 1, R: 1 },
            oracleText:
                "Domain — Tribal Flames deals X damage to any target, where X is the number of basic land types among lands you control.",
            effects: [
                {
                    op: "dealDamage",
                    amount: { domain: { of: "controller" } },
                    to: { target: 0 },
                },
            ],
            targetRequirement: { type: "any", count: 1 },
        },
    },
    // CR 107.3 + CR 207.2c — "Target player loses X life and you gain X life, where X is the number of basic land types among lands you control": one Domain amount bound into both halves of a life drain, which the canned smoke scenario cannot size.
    {
        rule: "effect clause",
        card: {
            name: "Exotic Disease",
            manaCost: "{4}{B}",
            typeLine: "Sorcery",
            oracleText:
                "Domain — Target player loses X life and you gain X life, where X is the number of basic land types among lands you control.",
            oracleId: "9480e142-289a-439d-b6a5-2666fb0e5be3",
            layout: "normal",
        },
        expected: {
            name: "Exotic Disease",
            types: ["Sorcery"],
            manaCost: { X: 4, B: 1 },
            oracleText:
                "Domain — Target player loses X life and you gain X life, where X is the number of basic land types among lands you control.",
            effects: [
                {
                    op: "loseLife",
                    player: { target: 0 },
                    amount: { domain: { of: "controller" } },
                },
                {
                    op: "gainLife",
                    player: "controller",
                    amount: { domain: { of: "controller" } },
                },
            ],
            targetRequirement: { type: "player", count: 1 },
        },
    },
    // Counted set (issue #14499): TOKENS, one per basic land type (Domain).
    {
        rule: "effect clause",
        card: {
            name: "Spore Burst",
            manaCost: "{3}{G}",
            typeLine: "Sorcery",
            oracleText:
                "Domain — Create a 1/1 green Saproling creature token for each basic land type among lands you control.",
            oracleId: "27a9e0af-76f0-4910-9f93-2a3617b4e79a",
            layout: "normal",
        },
        expected: {
            name: "Spore Burst",
            types: ["Sorcery"],
            manaCost: { X: 3, G: 1 },
            oracleText:
                "Domain — Create a 1/1 green Saproling creature token for each basic land type among lands you control.",
            effects: [
                {
                    op: "createToken",
                    token: {
                        name: "Saproling",
                        types: ["Creature"],
                        subtypes: ["Saproling"],
                        power: 1,
                        toughness: 1,
                        colors: ["G"],
                    },
                    controller: "controller",
                    count: { domain: { of: "controller" } },
                },
            ],
        },
    },
];
