// TDM — multicolor cards, split by colour per ADR 0043. The registry's
// `import * as tdm from "./sets/tdm/index.cards"` re-exports this module.
// Cards are classified by the colour identity of their mana cost (CR 202.2):
// lands and colourless artifacts (no coloured cost) live in colorless.ts.
import { defineCard } from "../../types";
import { MONK_TOKEN } from "../../sharedTokens";

// Ureni, the Song Unending — {5}{G}{U}{R} Legendary Creature — Spirit Dragon
// 10/10. Flying, protection from white and from black; its ETB divides X
// damage among opponents' creatures and planeswalkers, X = lands you control.
// CR 601.2d via CR 603.3d — the trigger announces the division as it is put on
// the stack, so the budget is the land count read at that moment
// (`divideAsChosen.total` as a text-defined quantity); each target gets ≥ 1.
// hand-tail: When {self} enters, it deals X damage divided as you choose among any number of target creatures and/or planeswalkers your opponents control, where X is the number of lands you control. (#10543)
export const ureniTheSongUnending = defineCard(() => ({
    id: "227802c0-4ff6-43a8-a850-ed0f546dc5ac",
    rarity: "mythic",
    name: "Ureni, the Song Unending",
    oracleText:
        "Flying, protection from white and from black\nWhen Ureni enters, it deals X damage divided as you choose among any number of target creatures and/or planeswalkers your opponents control, where X is the number of lands you control.",
    manaCost: { X: 5, G: 1, U: 1, R: 1 },
    supertypes: ["Legendary"],
    types: ["Creature"],
    subtypes: ["Spirit", "Dragon"],
    power: 10,
    toughness: 10,
    staticAbilities: [
        "flying",
        "protection from white",
        "protection from black",
    ],
    triggerDescriptors: [
        {
            id: "ureni-etb",
            oracleText:
                "When Ureni enters, it deals X damage divided as you choose among any number of target creatures and/or planeswalkers your opponents control, where X is the number of lands you control.",
            head: { kind: "entered", scope: "self" },
            targetRequirement: {
                type: ["Creature", "Planeswalker"],
                count: { min: 1 },
                controller: "opponent",
                divideAsChosen: {
                    total: {
                        count: {
                            zone: "battlefield",
                            controller: "controller",
                            filter: { type: "Land" },
                        },
                    },
                },
            },
            effects: [
                {
                    op: "dealDamageDividedAsChosen",
                    total: {
                        count: {
                            zone: "battlefield",
                            controller: "controller",
                            filter: { type: "Land" },
                        },
                    },
                },
            ],
        },
    ],
}));

// Jeskai Revelation — {4}{U}{R}{W} Instant. "Return target spell or permanent
// to its owner's hand. {self} deals 4 damage to any target. Create two 1/1
// white Monk creature tokens with prowess. Draw two cards. You gain 4 life."
// CR 601.2c — two INDEPENDENT target groups (a spell or permanent, then any
// target), the Suffocating Blast `additionalTargetRequirements` shape. The
// bounce of a "spell or permanent" is one clause over two zones: a spell
// leaves the stack without being countered (`moveSpellFromStack`, CR 400.7),
// a permanent goes through `moveZone`; each Op skips the other kind of
// object (CR 608.2b), so exactly one acts. CR 608.2b — a target that became
// illegal is skipped while the rest still resolves.
// hand-tail: Return target spell or permanent to its owner's hand. {self} deals 4 damage to any target. Create two 1/1 white Monk creature tokens with prowess. Draw two cards. You gain 4 life. (#14353)
export const jeskaiRevelation = defineCard(() => ({
    id: "3cac0ad3-5107-4ed6-a688-d44bbd65e407",
    rarity: "mythic",
    name: "Jeskai Revelation",
    oracleText:
        "Return target spell or permanent to its owner's hand. Jeskai Revelation deals 4 damage to any target. Create two 1/1 white Monk creature tokens with prowess. Draw two cards. You gain 4 life.",
    manaCost: { X: 4, U: 1, R: 1, W: 1 },
    types: ["Instant"],
    targetRequirement: { type: "spell-or-permanent", count: 1 },
    additionalTargetRequirements: [{ type: "any", count: 1 }],
    effects: [
        {
            op: "moveSpellFromStack",
            target: { target: 0 },
            destination: "hand",
        },
        { op: "moveZone", target: { target: 0 }, to: "hand" },
        { op: "dealDamage", amount: 4, to: { target: 1 } },
        {
            op: "createToken",
            token: MONK_TOKEN,
            controller: "controller",
            count: 2,
        },
        { op: "draw", player: "controller", count: 2 },
        { op: "gainLife", player: "controller", amount: 4 },
    ],
}));
