// The Bot's bottoming after a mulligan keep (CR 103.5, the London mulligan):
// which `count` cards of the seven go to the bottom of the library. It decides
// only where the Playbook does not (`mulliganPlaybookAction`, ADR 0187), and
// it stays elementary on purpose (owner ruling of 2026-12-20, issue #13676):
// the finer reasoning (curve, synergies, which castable spell is weakest) is
// the Playbook's.
//
// THE LAND COUNT. The kept hand holds `min(lands, max(3, keep − spells))`
// lands: three when the seven holds three or more, more only when the spells
// run out, never more than the hand keeps.
//
// WHICH CARDS. With the land count fixed, every way of keeping that many lands
// and the rest in spells is scored, and the best one is kept:
//   1. the kept spells the kept lands can cast — every coloured pip of the
//      spell produced by a kept land, and a mana value no higher than the kept
//      land count;
//   2. then the kept lands producing a colour some kept spell asks for;
//   3. then today's order: the earliest lands of the hand, then its earliest
//      spells (what bottoming the trailing cards keeps).
// A hand read without colours or costs (every field empty) ties on 1 and 2
// everywhere, so 3 alone decides: the land-count rule by itself.

import type { CardDefinition, Color, ManaCost } from "@convex/cards/types";
import { getCardColorIdentity, getCardColors } from "@convex/cards/colors";
import { manaValue } from "@convex/gre/constants";
import type { MulliganHandCard } from "./brain";

/** The lands a kept hand holds at least, when the seven has them. */
export const MULLIGAN_KEPT_LANDS = 3;

/** What the bottoming reads of a hand card. */
export type MulliganBottomCard = Pick<
    MulliganHandCard,
    "id" | "isLand" | "manaCost" | "producedColors"
>;

/** The colour, cost and produced-colour fields of a hand card, read from its
 *  definition — the one reading the Bot's view (`bot-view.ts`) and the
 *  opening-hand round (`playbook:synthetic plan --deck`) share. */
export function mulliganCardFieldsOf(
    def: CardDefinition,
    isLand: boolean
): Pick<MulliganHandCard, "colors" | "manaCost" | "producedColors"> {
    return {
        // CR 105.2 / 202.2 — printed colours: cost plus colour indicator.
        colors: getCardColors(def),
        ...(def.manaCost ? { manaCost: { ...def.manaCost } } : {}),
        // A land's produced colours: basic land types + declared mana
        // abilities, the same reading `producibleColors` makes in play.
        producedColors: isLand ? getCardColorIdentity(def) : [],
    };
}

const PIP_COLORS = ["W", "U", "B", "R", "G"] as const;

/** Whether the lands producing `produced`, `landCount` of them, can cast a
 *  spell of `cost`: each coloured pip (CR 107.4a; a guild-hybrid pip by
 *  either colour, CR 107.4e) produced, and the mana value (CR 202.3) no
 *  higher than the land count. A Phyrexian pip can be paid with life
 *  (CR 107.4f) and a monocolour hybrid pip with generic mana: neither asks
 *  for a colour here. A `{C}` pip is not checked: the rule reads colours
 *  only, and stays elementary. */
function castableBy(
    cost: ManaCost | undefined,
    produced: ReadonlySet<Color>,
    landCount: number
): boolean {
    if (manaValue(cost) > landCount) return false;
    if (!cost) return true;
    for (const color of PIP_COLORS) {
        if ((cost[color] ?? 0) > 0 && !produced.has(color)) return false;
    }
    for (const pair of cost.hybrid ?? []) {
        if (!pair.some((c) => produced.has(c))) return false;
    }
    return true;
}

/** The colours `cost` asks for: its coloured pips, hybrid and Phyrexian
 *  included (CR 107.4e, 107.4f — each is a coloured mana symbol). */
function colorsAskedBy(cost: ManaCost | undefined): Color[] {
    if (!cost) return [];
    const out = new Set<Color>();
    for (const color of PIP_COLORS) {
        if ((cost[color] ?? 0) > 0) out.add(color);
        if ((cost.phyrexian?.[color] ?? 0) > 0) out.add(color);
    }
    for (const pair of cost.hybrid ?? []) pair.forEach((c) => out.add(c));
    for (const pip of cost.hybridGeneric ?? []) out.add(pip.color);
    return [...out];
}

/** Every `size`-subset of `items`, each in item order, the subsets in
 *  lexicographic order of their indexes. */
function subsets<T>(items: readonly T[], size: number): T[][] {
    const out: T[][] = [];
    const pick = (start: number, acc: T[]) => {
        if (acc.length === size) {
            out.push(acc.slice());
            return;
        }
        for (let i = start; i <= items.length - (size - acc.length); i++) {
            acc.push(items[i]);
            pick(i + 1, acc);
            acc.pop();
        }
    };
    pick(0, []);
    return out;
}

/** The score of keeping `lands` and `spells`: [castable kept spells, kept
 *  lands producing a colour a kept spell asks for]. */
function keepScore(
    lands: readonly MulliganBottomCard[],
    spells: readonly MulliganBottomCard[]
): [number, number] {
    const produced = new Set<Color>(lands.flatMap((l) => l.producedColors));
    const castable = spells.filter((s) =>
        castableBy(s.manaCost, produced, lands.length)
    ).length;
    const asked = new Set<Color>(
        spells.flatMap((s) => colorsAskedBy(s.manaCost))
    );
    const useful = lands.filter((l) =>
        l.producedColors.some((c) => asked.has(c))
    ).length;
    return [castable, useful];
}

/** Choose which `count` cards to put on the bottom after a mulligan keep
 *  (CR 103.5), by the rule of this file's header. Pure and deterministic;
 *  returns exactly `count` ids (all of them when `count` reaches the hand),
 *  in hand order. */
export function chooseMulliganBottoms(
    hand: readonly MulliganBottomCard[],
    count: number
): string[] {
    if (count <= 0) return [];
    if (count >= hand.length) return hand.map((c) => c.id);

    const lands = hand.filter((c) => c.isLand);
    const spells = hand.filter((c) => !c.isLand);
    const keep = hand.length - count;
    const keptLandCount = Math.min(
        lands.length,
        keep,
        Math.max(MULLIGAN_KEPT_LANDS, keep - spells.length)
    );
    const keptSpellCount = keep - keptLandCount;

    // Strictly better replaces: among equal scores the first kept set in
    // lexicographic order (earliest lands, then earliest spells) stands.
    let best: { kept: Set<string>; score: [number, number] } | null = null;
    for (const keptLands of subsets(lands, keptLandCount)) {
        for (const keptSpells of subsets(spells, keptSpellCount)) {
            const score = keepScore(keptLands, keptSpells);
            if (
                best === null ||
                score[0] > best.score[0] ||
                (score[0] === best.score[0] && score[1] > best.score[1])
            ) {
                best = {
                    kept: new Set(
                        [...keptLands, ...keptSpells].map((c) => c.id)
                    ),
                    score,
                };
            }
        }
    }
    const kept = best?.kept ?? new Set<string>();
    return hand.filter((c) => !kept.has(c.id)).map((c) => c.id);
}
