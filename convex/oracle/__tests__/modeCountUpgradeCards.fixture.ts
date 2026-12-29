// Two printed cards whose condition changes how many modes are chosen, as the
// compiler reads them: the engine, the mutation path and the Bot are driven
// with these, never with a definition written twice.

import type { CardDefinition } from "../../cards/types";
import { compileCard } from "../compile";
import { oracleCard } from "./oracle.fixture";

export const PYRRHIC_STRIKE = oracleCard({
    name: "Pyrrhic Strike",
    manaCost: "{2}{W}",
    typeLine: "Instant",
    power: undefined,
    toughness: undefined,
    oracleText:
        "As an additional cost to cast this spell, you may blight 2. (You may put two -1/-1 counters on a creature you control.)\nChoose one. If this spell's additional cost was paid, choose both instead.\n• Destroy target artifact or enchantment.\n• Destroy target creature with mana value 3 or greater.",
});

export const KIRK = oracleCard({
    name: "Captain James T. Kirk",
    manaCost: "{2}{R}",
    typeLine: "Legendary Creature — Human Officer",
    oracleText:
        "Whenever Captain Kirk enters or attacks, choose one. If you have no cards in hand, choose one or more instead.\n• Discard a card, then draw a card.\n• Create a 1/1 red Officer creature token.\n• Creatures you control get +1/+0 until end of turn.",
});

/** `card` compiled, registered under an id no printed card has. */
export function compiledProbe(
    card: ReturnType<typeof oracleCard>,
    overrides: Partial<CardDefinition> = {}
): CardDefinition {
    const out = compileCard(card);
    if (out.state === "unparsed") throw new Error(`${card.name} unparsed`);
    return {
        ...out.definition,
        rarity: "rare",
        id: `mode-count-probe-${card.name}`,
        ...overrides,
    } as CardDefinition;
}
