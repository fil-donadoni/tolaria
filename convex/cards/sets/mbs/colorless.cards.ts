// MBS — colorless cards, split by colour per ADR 0043. The registry's
// `import * as mbs from "./sets/mbs/index.cards"` re-exports this module.
// Cards are classified by the colour identity of their mana cost (CR 202.2):
// lands and colourless artifacts (no coloured cost) live in colorless.ts.
import { defineCard } from "../../types";

// Inkmoth Nexus — the manland whose body is a 1/1 Phyrexian Blinkmoth artifact
// creature with flying and infect. DSL-first (ADR 0045): the `animate` Op
// (issue #1317) — base P/T 1/1 (CR 613.4b), the Blinkmoth subtype and the
// added Artifact type, flying and infect granted for the animation's own
// duration (CR 611.2a). "It's still a land" (CR 205.1b): `animate` adds
// Creature to the printed line instead of replacing it. Colourless stays
// colourless (CR 105.2), so no `colors`.
// hand-tail: {1}: This land becomes a 1/1 Phyrexian Blinkmoth artifact creature with flying and infect until end of turn. It's still a land. (#10595)
export const inkmothNexus = defineCard(() => ({
    id: "ec50c1c3-885e-47d3-ada7-cc0edbf09df1",
    rarity: "rare",
    name: "Inkmoth Nexus",
    oracleText:
        "{T}: Add {C}.\n{1}: This land becomes a 1/1 Phyrexian Blinkmoth artifact creature with flying and infect until end of turn. It's still a land.",
    manaCost: {},
    types: ["Land"],
    activatedAbilities: [
        {
            id: "inkmoth-nexus-mana",
            oracleText: "{T}: Add {C}.",
            cost: { tap: true },
            useStack: false,
            effect: (ctx) => ctx.addMana({ C: 1 }),
            manaProduced: { C: 1 },
        },
        {
            id: "inkmoth-nexus-animate",
            oracleText:
                "{1}: This land becomes a 1/1 Phyrexian Blinkmoth artifact creature with flying and infect until end of turn. It's still a land.",
            cost: { mana: { X: 1 } },
            useStack: true,
            animatesSelf: true,
            effects: [
                {
                    op: "animate",
                    target: { ref: "$source" },
                    power: 1,
                    toughness: 1,
                    subtype: "Phyrexian",
                    subtypes: ["Blinkmoth"],
                    additionalTypes: ["Artifact"],
                    grantedAbilities: ["flying", "infect"],
                    duration: { phase: "end-of-turn" },
                },
            ],
        },
    ],
}));
