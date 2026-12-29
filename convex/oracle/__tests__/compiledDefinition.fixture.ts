// A card compiled from its Oracle text, as a definition a test can preload. The
// packed catalogue is the base's (`data/catalogue/*` never rides a PR), so a
// test of what the compiler NOW emits reads it here, not through
// `getCardByName`.

import type { CardDefinition } from "../../cards/types";
import { compileCard } from "../compile";
import type { OracleCard } from "../types";
import { oracleCard } from "./oracle.fixture";

/** Compiles the row and throws unless it is `ready`. */
export function compiledDefinition(
    row: Pick<OracleCard, "name" | "manaCost" | "typeLine" | "oracleText"> &
        Partial<Pick<OracleCard, "power" | "toughness">>
): CardDefinition {
    const outcome = compileCard(
        oracleCard({ power: undefined, toughness: undefined, ...row })
    );
    if (outcome.state !== "ready")
        throw new Error(`${row.name}: ${outcome.state}`);
    return {
        ...outcome.definition,
        id: `compiled-${row.name}`,
    } as CardDefinition;
}

export const compiledRhysticCave = () =>
    compiledDefinition({
        name: "Rhystic Cave",
        manaCost: "",
        typeLine: "Land",
        oracleText:
            "{T}: Choose a color. Add one mana of that color unless any player pays {1}. Activate only as an instant.",
    });

export const compiledLionsEyeDiamond = () =>
    compiledDefinition({
        name: "Lion's Eye Diamond",
        manaCost: "{0}",
        typeLine: "Artifact",
        oracleText:
            "Discard your hand, Sacrifice this artifact: Add three mana of any one color. Activate only as an instant.",
    });
