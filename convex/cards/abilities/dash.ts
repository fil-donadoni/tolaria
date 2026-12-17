// Dash (CR 702.109a) — three abilities, none of them an enters trigger:
//
// 702.109a Dash represents three abilities: two static abilities that function
//          on the stack and one that functions on the battlefield. "Dash
//          [cost]" means "You may cast this card by paying [cost] rather than
//          its mana cost", "If this spell's dash cost was paid, return the
//          permanent this spell becomes to its owner's hand at the beginning of
//          the next end step", and "As long as this permanent's dash cost was
//          paid, it has haste". Casting a spell using its dash ability follows
//          the rules for paying alternative costs (601.2b, 601.2f-h).
//
// Three halves, three homes:
//   1. The alternative CAST cost is cost-system infra, not this file:
//      `CardDefinition.dash` reuses the `AlternativeCost` shape (CR 118.9),
//      resolved by `convex/gre/alternativeCost.ts`; the cast-commit sites in
//      `convex/game.ts` stamp the resulting stack item `dashed: true`, which
//      rides onto the entering permanent (a stack item IS its
//      `CardInstanceState`, the `evoked`/`warped` precedent).
//   2. The RETURN is engine infra, the Warp seam (`gre/warp.ts`): the delayed
//      triggered ability is created as the permanent is put onto the
//      battlefield by the resolving spell (CR 608.3g), with no stack use, and
//      goes on the stack at the beginning of the next end step. It cannot be
//      a trigger descriptor: nothing triggers on entry, so Stifle and Torpor
//      Orb have nothing to hit, and CR 400.7 (the same object) needs the
//      marker check `applyDashReturn` makes.
//   3. The HASTE is this file: a static ability conditional on the marker,
//      present from the instant of entry with no duration — `dashStaticEffects`
//      below, a card's `compiledStaticEffects` entry.
import type { CompiledStaticEffect } from "../compiledStatics";
import { resolveCompiledStatic } from "../compiledStatics";
import type { StaticEffect } from "../types";

/** CR 702.109a — "As long as this permanent's dash cost was paid, it has
 *  haste": the static half, as the data a card lists in its
 *  `compiledStaticEffects` beside `CardDefinition.dash`. A layer-6 keyword
 *  grant on the permanent itself (CR 613.1f), re-read on every stable
 *  transition, so an effect removing all abilities removes it while the
 *  already created return (see `gre/warp.ts`) stands. */
export function dashCompiledStatics(): CompiledStaticEffect[] {
    return [
        {
            kind: "keyword-grant",
            appliesTo: "self",
            keyword: "haste",
            condition: { kind: "dash-cost-paid" },
        },
    ];
}

/** The same static, expanded. Never a card file's call: a card lists the
 *  descriptor above. */
export function dashStaticEffects(): StaticEffect[] {
    return dashCompiledStatics().map(resolveCompiledStatic);
}
