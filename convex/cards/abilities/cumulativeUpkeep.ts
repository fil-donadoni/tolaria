// `cumulativeUpkeepTrigger` — declarative template for cumulative upkeep
// (CR 702.24), the Ice Age block's headline keyword (ADR 0042).
//
// CR 702.24a-c: cumulative upkeep is a triggered ability that fires "at the
// beginning of [the permanent's controller]'s upkeep". When it resolves, the
// controller (a) puts an AGE counter on the permanent, then (b) MAY pay the
// permanent's upkeep cost ONCE FOR EACH age counter on it. If the player
// declines, or cannot pay the total, they sacrifice the permanent. The payment
// is all-or-nothing for the whole multiplied total (CR 702.24a).
//
// Because the cost may be non-mana (pay life, sacrifice a permanent) and may
// even mix legs (Infernal Darkness — "Pay {B} and 1 life"), the scaled cost is
// the printed cost REPEATED N times, not a numeric multiply: "{B} and 1 life"
// at three age counters is "{B}{B}{B} and 3 life" (mana repeated, life summed,
// sacrifice count summed). This keeps arbitrary cost types correct by
// construction (ADR 0042).
//
// Structurally this is Primordial Ooze's "counter then may-pay-or-else" shape
// (leg.ts), so it reuses `phaseTrigger`'s two-step `resolveSteps` (CR 608.2):
// step 0 adds the age counter (irreversible — must not re-run on resume), step
// 1 offers the scaled may-pay and sacrifices on decline / inability.

import type { ManaCost, MayPayCost, MayPayLegs } from "../types";
import type { SpellContext, TriggeredAbility } from "../types";
import { expandKeywordTrigger } from "../compiledTriggers";

/** The printed (one-age-counter) cumulative-upkeep cost. A bare `ManaCost`
 *  (the common pure-mana case — "Cumulative upkeep {1}{U}") or the union for
 *  life / sacrifice / mixed costs. */
export type CumulativeUpkeepCost = MayPayCost;

/** Normalizes a cumulative-upkeep cost to the shared {@link CostLegs} leg
 *  vocabulary (ADR 0079) — the bare-`ManaCost` shorthand widens to `{ mana }`.
 *  A local normalizer rather than a call to the GRE's `normalizeMayPayCost`:
 *  this module lives in the CARD layer and must not depend on `gre/state`. It
 *  is not a third leg vocabulary — the shape it produces IS `CostLegs`. */
function isUnion(cost: MayPayCost): cost is MayPayLegs {
    return (
        "mana" in cost ||
        "life" in cost ||
        "permanent" in cost ||
        "hand" in cost ||
        "energy" in cost ||
        "graveyard" in cost ||
        "behold" in cost
    );
}

function normalize(cost: MayPayCost): MayPayLegs {
    if (isUnion(cost)) {
        return {
            ...(cost.mana ? { mana: cost.mana } : {}),
            ...(cost.life !== undefined ? { life: cost.life } : {}),
            ...(cost.permanent ? { permanent: cost.permanent } : {}),
            ...(cost.hand ? { hand: cost.hand } : {}),
            ...(cost.energy !== undefined ? { energy: cost.energy } : {}),
            ...(cost.graveyard ? { graveyard: cost.graveyard } : {}),
            ...(cost.behold ? { behold: cost.behold } : {}),
        };
    }
    return { mana: cost as ManaCost };
}

/** Multiplies every numeric pip of a `ManaCost` by `n` (CR 702.24a repetition).
 *  `{1}{U}` × 3 → `{3}{U}{U}{U}`. A variable `X` is not used by any cumulative
 *  upkeep cost, so only numeric pips are scaled. */
function scaleMana(mana: ManaCost, n: number): ManaCost {
    const out: ManaCost = {};
    const entries2 = Object.entries(mana);
    for (let i = 0; i < entries2.length; i++) {
        const [k, v] = entries2[i];
        if (k === "xFactor") continue;
        if (typeof v === "number" && v > 0) {
            (out as Record<string, number>)[k] = v * n;
        }
    }
    return out;
}

/** The printed cost repeated `n` times (CR 702.24a). Mana pips ×n, life ×n,
 *  permanent count ×n — preserving correctness for mixed / non-mana costs. */
function scaleCost(cost: MayPayCost, n: number): MayPayCost {
    const norm = normalize(cost);
    // Pure-mana cost: keep the bare-`ManaCost` shape so existing mana-only
    // rendering and affordability stay on the historical path.
    if (norm.mana && norm.life === undefined && !norm.permanent && !norm.hand) {
        return scaleMana(norm.mana, n);
    }
    return {
        ...(norm.mana ? { mana: scaleMana(norm.mana, n) } : {}),
        ...(norm.life !== undefined ? { life: norm.life * n } : {}),
        ...(norm.permanent
            ? {
                  permanent: {
                      action: norm.permanent.action,
                      filter: norm.permanent.filter,
                      // Cumulative upkeep scales a FIXED permanent count ×n (CR
                      // 702.24a). The summed-power threshold shape
                      // (`{ minTotalPower }`, Phyrexian Dreadnought) is never a
                      // cumulative-upkeep cost, so it passes through unscaled.
                      count:
                          typeof norm.permanent.count === "number"
                              ? norm.permanent.count * n
                              : norm.permanent.count,
                  },
              }
            : {}),
        ...(norm.hand
            ? {
                  hand: {
                      action: norm.hand.action,
                      // Each requirement repeats ×n (CR 702.24a), the same
                      // repetition the mana/life legs get. No shipped
                      // cumulative upkeep carries a hand leg.
                      requirements: norm.hand.requirements.map((r) => ({
                          filter: r.filter,
                          count: r.count * n,
                      })),
                  },
              }
            : {}),
        ...(norm.energy !== undefined ? { energy: norm.energy * n } : {}),
        ...(norm.graveyard
            ? {
                  graveyard: {
                      ...norm.graveyard,
                      count: norm.graveyard.count * n,
                  },
              }
            : {}),
        // CR 701.4a — "behold N" repeated ×n beholds N×n distinct objects.
        ...(norm.behold
            ? { behold: { ...norm.behold, count: norm.behold.count * n } }
            : {}),
    };
}

export interface CumulativeUpkeepArgs {
    /** Stable id within the source's `triggeredAbilities` array. */
    id?: string;
    /** Oracle reminder text shown on the stack (CR 603.3a). Defaults to the
     *  standard cumulative-upkeep reminder for the given cost. */
    oracleText?: string;
    /** The printed (one-age-counter) cumulative-upkeep cost (CR 702.24a). */
    cost: CumulativeUpkeepCost;
    /** Label for the cost shown in the may-pay prompt (e.g. "{1}{U}",
     *  "{B} and 1 life", "Sacrifice a land"). Used only in the prompt string. */
    costLabel: string;
    /** The printed keyword line the default reminder opens with. Defaults to
     *  `Cumulative upkeep <costLabel>`; the `getDefinition` expander derives it
     *  from the cost (ADR 0155). */
    keywordLine?: string;
}

/** Whether the resolving ability's source has left the battlefield since the
 *  ability went on the stack. */
function sourceHasLeft(ctx: SpellContext): boolean {
    return ctx.sourceLkiMatchesFilter({}) !== undefined;
}

/** Builds the cumulative-upkeep triggered ability (CR 702.24). A printed card
 *  declares `cumulativeUpkeep: <cost>` and `expandEchoCumulativeUpkeep`
 *  (ADR 0155) calls this; the GRANT sites (`grantTriggeredAbilityPermanent`)
 *  are the only direct callers, using it as their template. The `age` counter accrues on the source; the
 *  cost paid each upkeep is the printed cost repeated once per age counter,
 *  all-or-nothing; decline or inability sacrifices the source. */
export function cumulativeUpkeepTrigger(
    args: CumulativeUpkeepArgs
): TriggeredAbility {
    const oracle =
        args.oracleText ??
        `${args.keywordLine ?? `Cumulative upkeep ${args.costLabel}`} (At the beginning of your upkeep, put an age counter on this permanent, then sacrifice it unless you pay its upkeep cost for each age counter on it.)`;
    const trigger = expandKeywordTrigger({
        id: args.id ?? "cumulative-upkeep",
        oracleText: oracle,
        head: { kind: "phase", phase: "UPKEEP", scope: "your" },
        // AI-only shadow (issue #4141, never executed) — the cumulative-upkeep
        // decision priced like Echo's (`echo.ts`): pay, or lose the permanent.
        // Priced at the printed one-age-counter cost: the per-counter scaling
        // and the age counter itself are bookkeeping the valuer
        // has no context-free way to read, and the search sees the real,
        // scaled payment through the live GRE.
        aiEffects: [
            {
                op: "mayPay",
                player: "controller",
                cost: args.cost,
                prompt: `Pay cumulative upkeep (${args.costLabel}) to keep this permanent?`,
                bind: "$paid",
            },
            {
                op: "if",
                predicate: { not: { binding: "$paid" } },
                then: [{ op: "sacrifice", target: { ref: "$source" } }],
            },
        ],
        // CR 608.2 — step 0 adds the age counter (irreversible: must not re-run
        // when step 1's may-pay suspends), step 1 offers the scaled payment.
        resolveSteps: [
            (ctx) => {
                // CR 702.24a — "if this permanent is on the battlefield": a
                // source that left (a same-id permanent that re-entered is a
                // new object) gets no counter and owes no payment.
                if (sourceHasLeft(ctx)) return;
                // CR 702.24a — put an age counter on the permanent.
                ctx.addCounter(
                    { type: "permanent", id: ctx.sourceInstanceId },
                    "age",
                    1
                );
            },
            (ctx, scopedPlayerId) => {
                const self = {
                    type: "permanent" as const,
                    id: ctx.sourceInstanceId,
                };
                if (sourceHasLeft(ctx)) return;
                // CR 702.24b — pay the upkeep cost once per age counter.
                const ageCount = ctx.getCounterCount(self, "age");
                if (ageCount <= 0) return;
                const scaled = scaleCost(args.cost, ageCount);
                const accept = ctx.requestMayPay({
                    playerId: scopedPlayerId,
                    choiceId: `cumulative-upkeep-${ctx.sourceInstanceId}`,
                    cost: scaled,
                    prompt: `Pay cumulative upkeep (${args.costLabel} ×${ageCount}) to keep this permanent?`,
                    // ADR 0042 — CU-restricted mana (Adarkar Unicorn / Snowfall)
                    // may pay this upkeep, in addition to the fungible pool.
                    manaRestriction: "cumulative-upkeep",
                });
                if (accept === undefined) return; // suspended for the choice
                // CR 702.24a — declined or unable to pay: sacrifice it. The
                // engine collapses "can't pay" to the decline branch (the
                // affordability gate prevents an accept the pool can't cover),
                // so a single `false` covers both.
                if (!accept) ctx.sacrifice(ctx.sourceInstanceId);
            },
        ],
    });
    // CR 702.24 — tagged as the keyword it is, so "doesn't have cumulative
    // upkeep" target filters see it, printed or granted (issue #2108).
    return { ...trigger, keyword: "cumulative-upkeep" };
}
