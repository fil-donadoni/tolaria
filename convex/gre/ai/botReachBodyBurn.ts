/**
 * The race a sorcery that pays a creature for its damage is posed in
 * (issue #12073): "As an additional cost to cast this spell, sacrifice a
 * creature. ~ deals 4 damage to any target."
 *
 * The generated position offers such a spell one trade: the holder's spare
 * 1/1 and the card for the opponent's 2/2. The evaluator prices that trade
 * below holding the card (the card's latent worth plus the body outweigh the
 * opposing body), so every candidate sits inside the rollout noise and the
 * root's material tie-break keeps the card. A sorcery has no later window in
 * the opponent's turn to wait for, and its reach is the reason a player pays a
 * body for it: here the opponent is at as much life as the damage, out of
 * reach of the holder's attack into the opposing blockers and within reach of
 * the spell. Instants of the same shape are left to the generated position:
 * they are played there already, and an opponent at that life would make a
 * later window's cast as good as this one.
 *
 * Lives beside `botReach.ts` for the same reason as its siblings: it decides
 * what the position CONTAINS, so it is a verdict input and sits inside the Bot
 * hash (`scripts/lib/oracle-bot-reach.ts`).
 */

import type { CardDefinition, TargetRequirement } from "../../cards/types";
import type { ScenarioCard } from "../../debugScenarioSpec";

/**
 * CR 118.8 / 701.21a — does the SPELL's additional cost sacrifice a creature?
 * The generated position's bodies are a Grizzly Bears and an Ornithopter, so
 * the sweep adds a spare body the cost can spend (`botReachSpec`).
 */
export function sacrificesCreature(def: CardDefinition): boolean {
    const filter = def.additionalCosts?.sacrificeFilter;
    return (
        filter !== undefined && (filter.types?.includes("Creature") ?? false)
    );
}

/** Can the requirement's one target be a player ("any target", "target
 *  player")? */
function admitsPlayer(req: TargetRequirement | undefined): boolean {
    if (req === undefined) return false;
    const types = Array.isArray(req.type) ? req.type : [req.type];
    return types.some((t) => t === "any" || t === "player");
}

/** The literal damage a sorcery's script deals to its one target, when the
 *  script is that damage and nothing else; `null` for any other spell. */
function soleTargetDamage(def: CardDefinition): number | null {
    const [only, ...rest] = def.effects ?? [];
    if (!only || rest.length > 0 || only.op !== "dealDamage") return null;
    const { amount, to } = only as { amount?: unknown; to?: unknown };
    const target = (to as { target?: unknown } | undefined)?.target;
    return typeof amount === "number" && amount > 0 && target === 0
        ? amount
        : null;
}

/**
 * CR 120.3a / 704.5a — the opponent's life for a sorcery that pays a creature
 * for damage a player can be dealt: exactly that damage, so the spell aimed at
 * the opponent wins the game. `null` when `def` is not such a sorcery.
 */
export function sorceryBodyBurnRace(
    def: CardDefinition
): { cards: ScenarioCard[]; life: { opp: number } } | null {
    if (!def.types.includes("Sorcery") || !sacrificesCreature(def)) return null;
    if (!admitsPlayer(def.targetRequirement)) return null;
    const damage = soleTargetDamage(def);
    if (damage === null) return null;
    return { cards: [], life: { opp: damage } };
}
