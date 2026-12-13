/**
 * What the Bot-play sweep puts in the OPPONENT's graveyard for a spell that
 * exiles a player's graveyard, or target cards from one (CR 404.1, CR 406.1).
 *
 * The position's graveyards hold a filler creature that nothing can cast from
 * there, and the evaluator prices a graveyard card at zero unless its owner can
 * reach it (`graveyardReach`). Exiling it was worth nothing, so
 * the spell read `never-chosen` — a limit of the harness, not a fact about the
 * Bot. The graveyard learns the shape instead: cards the opponent can use from
 * there, so the exile takes something away and casting is an outcome the
 * caster can want.
 *
 * HOW MANY, and WHICH. The credit is capped (`graveyardReachCap`,
 * 2 cards at `graveyardReachFraction` of their latent worth), so exiling a
 * graveyard is worth at most a small slice of a card in hand: at 1-ply a lone
 * flashback spell left the cast ~58 below `pass` (hand 66 vs 8 against an
 * 8.27 reach gain) and the three-way near-tie in mean reward fell to the
 * material tie-break — `played` on 10/40 (seed, seat) pairs over seeds 1–20,
 * and `ignored` at the default budget. Two copies of a self-recursion creature
 * (a body, so a larger latent worth than a spell) fill the cap: `played` on
 * 40/40 and at the default budget. The pose was the noise, not the valuation —
 * the cap is deliberate (`graveyardReachTerm`: a trade must not become a
 * wash). Measured in issue #5071.
 *
 * WHICH BODY. The posed creature's latent worth IS the credit, so it is a
 * real body: Vengevine (4/3, returns itself from the graveyard on a trigger).
 * Until issue #11450 it was Ashen Ghoul, a 3/1 whose worth leaned on its mana
 * value; with mana value out of a creature's worth the credit fell (~40 →
 * ~35) and Decompose's near-tie read `ignored`.
 *
 * TARGET CARDS. A spell exiling target cards in a graveyard ("up to three
 * target cards from a single graveyard") meets the same filler and the same
 * zero: the pose is the same two recursive bodies, now its targets.
 *
 * NO TARGET. A spell exiling every graveyard, or each opponent's, with no
 * target ("Exile all graveyards.") meets the same zero: the pose is the same
 * two bodies in the opposing graveyard. The caster's own graveyard keeps its
 * filler, which nothing reaches, so the sweep costs the caster nothing there.
 *
 * Lives beside `botReach.ts` for the same reason as its siblings: it decides
 * what the position CONTAINS, so it is a verdict input and sits inside the Bot
 * hash (`scripts/lib/oracle-bot-reach.ts`).
 */

import type { CardDefinition } from "../../cards/types";
import type { ScenarioCard } from "../../debugScenarioSpec";

/** A creature the opponent can return from its graveyard on its own (a
 *  graveyard-zone trigger returning `$source`, `isSelfReachableInGraveyard`);
 *  it prices at a creature's latent worth. */
const RECURSIVE_CARD = "Vengevine";

/** `graveyardReachCap` cards: the most the term credits a graveyard. */
const POSED_COPIES = 2;

/** A `moveZone` to exile that reads from a graveyard, at any depth of the
 *  script. */
function exilesGraveyard(node: unknown): boolean {
    if (Array.isArray(node)) return node.some(exilesGraveyard);
    if (node === null || typeof node !== "object") return false;
    const rec = node as Record<string, unknown>;
    if (rec.op === "moveZone" && rec.to === "exile") {
        const from = rec.fromZones;
        if (Array.isArray(from) && from.includes("graveyard")) return true;
    }
    return Object.values(rec).some(exilesGraveyard);
}

/** A `moveZone` to exile of a chosen target, at any depth of the script. */
function exilesTarget(node: unknown): boolean {
    if (Array.isArray(node)) return node.some(exilesTarget);
    if (node === null || typeof node !== "object") return false;
    const rec = node as Record<string, unknown>;
    if (rec.op === "moveZone" && rec.to === "exile") {
        const target = rec.target;
        if (
            target !== null &&
            typeof target === "object" &&
            "target" in (target as Record<string, unknown>)
        )
            return true;
    }
    return Object.values(rec).some(exilesTarget);
}

/** A `moveZone` to exile that reads from the graveyard of a player other
 *  than the caster ("exile all graveyards", "each opponent's graveyard"), at
 *  any depth of the script: the filter-driven sweep (`fromZones`) or the
 *  whole-zone shape (`from`). */
function exilesOtherGraveyard(node: unknown): boolean {
    if (Array.isArray(node)) return node.some(exilesOtherGraveyard);
    if (node === null || typeof node !== "object") return false;
    const rec = node as Record<string, unknown>;
    if (
        rec.op === "moveZone" &&
        rec.to === "exile" &&
        rec.player !== undefined &&
        rec.player !== "controller"
    ) {
        const from = rec.fromZones;
        if (Array.isArray(from) && from.includes("graveyard")) return true;
        if (rec.from === "graveyard") return true;
    }
    return Object.values(rec).some(exilesOtherGraveyard);
}

/** Does the spell exile a graveyard's cards: a whole graveyard of a target
 *  player, target cards chosen in a graveyard, or, untargeted, the graveyard
 *  of every player or of the caster's opponents? */
function exilesFromGraveyard(def: CardDefinition): boolean {
    const req = def.targetRequirement;
    const effects = def.effects ?? [];
    if (!req) return exilesOtherGraveyard(effects);
    if (Array.isArray(req)) return false;
    if (req.type === "player") return exilesGraveyard(effects);
    if (req.type === "card" && req.zone === "graveyard")
        return exilesTarget(effects);
    return false;
}

/** The opposing graveyard cards the position hands a spell that exiles a
 *  graveyard, or none. */
export function graveyardExilePose(def: CardDefinition): ScenarioCard[] {
    if (!def.types.some((t) => t === "Instant" || t === "Sorcery")) return [];
    if (!exilesFromGraveyard(def)) return [];
    return Array.from({ length: POSED_COPIES }, () => ({
        name: RECURSIVE_CARD,
        owner: "opp" as const,
        zone: "graveyard" as const,
    }));
}
