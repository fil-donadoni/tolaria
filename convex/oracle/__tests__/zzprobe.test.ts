import { it } from "vitest";
import { compileCard } from "../compile";
import { oracleCard } from "./oracle.fixture";
const cards = [
    [
        "Wick's Patrol",
        "{4}{B}{B}",
        "Creature — Rat Warlock",
        "When this creature enters, mill three cards. When you do, target creature an opponent controls gets -X/-X until end of turn, where X is the greatest mana value among cards in your graveyard.",
        "5",
        "3",
    ],
    [
        "Sunspine Lynx",
        "{2}{R}{R}",
        "Creature — Elemental Cat",
        "Players can't gain life.\nDamage can't be prevented.\nWhen this creature enters, it deals damage to each player equal to the number of nonbasic lands that player controls.",
        "5",
        "4",
    ],
    [
        "Wick2",
        "{4}{B}{B}",
        "Creature — Rat Warlock",
        "When this creature enters, mill three cards. When you do, target creature an opponent controls gets -X/-X until end of turn, where X is the number of creature cards in your graveyard.",
        "5",
        "3",
    ],
    [
        "Anathemancer",
        "{1}{B}{R}",
        "Creature — Zombie Wizard",
        "When this creature enters, it deals damage to target player equal to the number of nonbasic lands that player controls.\nUnearth {5}{B}{R}",
        "2",
        "2",
    ],
];
it("probe", () => {
    for (const [
        name,
        manaCost,
        typeLine,
        oracleText,
        power,
        toughness,
    ] of cards) {
        const out = compileCard(
            oracleCard({
                name,
                manaCost,
                typeLine,
                oracleText,
                power,
                toughness,
            } as never)
        );
        console.log(name, JSON.stringify(out, null, 1).slice(0, 3000));
    }
});
