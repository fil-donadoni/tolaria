// Issue #2420 — the TWO-AUTHORITY invariant for mana payment, swept over a
// board matrix rather than asserted board by board.
//
// `getLegalActions` (the human Cast affordance, via `canPotentiallyPayCost` →
// `coloredCostLeftover`) and `planManaPayment` (the bot's concrete tap plan)
// answer the same question — "can this cost be paid off this board?" — from
// two different models. Three review rounds on this issue each closed the
// disagreement on one board and re-opened it on another, because the two
// models were being patched independently:
//
//   round 1  [Farrelite Priest, Plains] → cast offered, plan null
//   round 2  [Urza, Mox Sapphire]       → cast offered, plan null
//   round 3  [Urza, Mox Sapphire, Mox Jet] → cast offered, plan null
//            [Mox Sapphire, Mox Jet, Urza] → plan taps Sapphire TWICE
//   #3027    [Sol Ring] casting Ankh of Mishra ({2}) → cast offered, plan null
//            [Black Lotus] casting Lord of Atlantis ({U}{U}) → same
//
// A Cast the player cannot pay for parks unpayably in `pendingCast` (the
// #1695 trap `rules.ts` records); a plan that taps one permanent twice is
// valued as legal by the ISMCTS search and then rejected outright by the
// server ("Selected permanent is already tapped", `payTapOtherAbilityCost`).
// Both are one-board-at-a-time bugs, so this file asserts the PROPERTY over
// every subset of a mixed pool, in both permanent orders — order-dependence
// was itself the shape of two of the four regressions above.
//
// The invariants:
//   A. `getLegalActions` offering "cast" ⇒ `planManaPayment` returns a plan.
//   A'. `planManaPayment` returning a plan ⇒ `getLegalActions` offers "cast"
//      — the reverse direction, added by issue #3027, with ONE mechanism
//      excluded and named (see `hasNetZeroManaAbility`). A strict `iff` is
//      not achievable: the census is documented to OVER-approximate
//      ("errs toward showing the Cast button", `canPotentiallyPayCost`), so
//      A is the direction that can be total.
//   B. No plan taps one PHYSICAL permanent twice — across plain entries and
//      `tapOtherIds` alike.
//   C. A `tapOtherFilter` activation never taps its own source (CR 602.1).
//
// Issue #3027 removed the one escape hatch this file used to carry: a
// `KNOWN_MULTI_MANA_DIVERGENCES = 11` budget covering every board whose only
// surplus was a multi-mana source (Sol Ring paying {2}), because
// `planManaPayment` counted one mana per source while the census counted one
// unit per mana. The planner now reads the same quantity, and invariant A is
// asserted over this POOL with no exemption at all.
//
// "Over this pool" is the honest scope, and the pool doc below says what is
// deliberately outside it and why. Two known divergences of other shapes are
// live and drawn up rather than budgeted for here:
// `docs/findings/3027-census-counts-a-coloured-cost-tap-ability-free.md`
// (an A-direction census over-count) and
// `docs/findings/3027-planner-picks-one-option-per-colour.md` (a planner
// under-count on a source whose one activation mixes colours). Both predate
// this issue and neither is reachable from a subset of `POOL`.

import { describe, expect, it } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { planManaPayment, type ManaTap } from "../moves";
import { getLegalActions } from "../rules";
import { getInstanceManaCost } from "../../cards";
import { pureGenericManaSubCost } from "../constants";
import { getEffectiveActivatedAbilities } from "../activatedAbilities";
import type { CardInstanceState, GameState } from "../state";
import {
    ankhOfMishra,
    islandSanctuary,
    lordOfAtlantis,
} from "../../cards/sets/lea/index.cards";
import { farrelitePriest } from "../../cards/sets/fem/index.cards";
import { urzaLordHighArtificer } from "../../cards/sets/mh1/index.cards";
import { getDefinition } from "../../cards";

// Registry seam (ADR 0114): the hand-written module is retired.
const grizzlyBears = () =>
    getDefinition("ce2d603a-3231-4a8c-bf39-1617586ea870");
const island = () => getDefinition("90a57c0e-fa61-45ef-955d-d296403967d5");
const plains = () => getDefinition("b1623d57-4729-4796-b3f7-f1837a05c6ed");

// Registry seam (ADR 0114): the hand-written module is retired.
const ornithopter = () => getDefinition("59cc9bdb-7cf2-4795-bac7-ffff605c9eb0");
const crusade = () => getDefinition("057986c7-20c0-4157-b4df-beae4ef5c66d");
const blackLotus = getDefinition("b0faa7f2-b547-42c4-a810-839da50dadfe");
const moxJet = getDefinition("92bcd1ce-19b1-4d78-8b09-95242ca08d76");
const moxSapphire = getDefinition("82da0972-b17b-4600-9efd-e9430a0db04b");
const solRing = getDefinition("c4300d24-1cae-4dd5-be7e-38cc677cf5bd");

/** Mixed pool: the converter (Urza), artifacts it can and cannot usefully tap
 *  (a blue Mox, an off-colour Mox, a colourless rock, a 0/2 with no mana
 *  ability at all), plain lands, the OTHER non-tap shape (Farrelite Priest's
 *  pure `cost.mana`) and — since issue #3027 — a CHOICE-based burst source
 *  (Black Lotus, "Add three mana of any one color") alongside the fixed-burst
 *  Sol Ring. Every regression above lives inside a subset of this pool.
 *
 *  NOT in the pool, deliberately: a `{T}`-PLUS-something source (Apprentice
 *  Wizard, "{U}, {T}: Add {C}{C}{C}"). Its extra leg is funded by no tap plan,
 *  so its gross yield is not creditable — that class is pinned directly in
 *  `burstManaSources.bot.test.ts` instead, because adding it HERE reds
 *  invariant A for a reason that predates and is independent of issue #3027:
 *  the census counts the Wizard's three mana free (its `{U}` leg is not
 *  pure-generic, so the netting at `getProducibleManaUnits` does not fire) and
 *  offers a Cast for {2} off the Wizard alone, which nothing can pay. Measured
 *  11 board/spell pairs. Drawn up as
 *  `docs/findings/3027-census-counts-a-coloured-cost-tap-ability-free.md`
 *  rather than absorbed here as a second exemption. */
const POOL = [
    urzaLordHighArtificer(),
    moxSapphire,
    moxJet,
    solRing,
    ornithopter(),
    island(),
    plains(),
    farrelitePriest(),
    blackLotus,
] as const;

/** Untargeted spells covering a doubled coloured pip, a mixed generic +
 *  coloured cost and a pure generic cost. */
const SPELLS = [
    lordOfAtlantis(), // {U}{U}
    crusade(), // {W}{W}
    grizzlyBears(), // {1}{G}
    islandSanctuary(), // {1}{W}
    ankhOfMishra(), // {2}
] as const;

function permanent(defId: string, id: string): CardInstanceState {
    return makeInstance(defId, {
        id,
        controllerId: "p1",
        ownerId: "p1",
        zone: "battlefield",
        isTapped: false,
        isSummoningSick: false,
    });
}

/** The two authorities' answers for one board / one spell — the single place
 *  the sweep and the A' exclusion below both read, so the re-check cannot
 *  drift from the measurement it is qualifying (issue #3027). */
function authorities(
    battlefield: readonly CardInstanceState[],
    spellDefId: string
): { offersCast: boolean; plan: ManaTap[] | null } {
    const spell = makeInstance(spellDefId, {
        id: "spell",
        controllerId: "p1",
        ownerId: "p1",
        zone: "hand",
    });
    const player = makePlayer("p1", {
        hand: [spell],
        battlefield: battlefield.map((c) => ({ ...c })),
    });
    const state = withTurnOf(makeState({ players: [player] }));
    const live = state.players[0];
    // None of `SPELLS` has a variable {X} or a hybrid pip, so the printed cost
    // record IS the normalised cost `enumerateCastMoves` plans against.
    const printed = getInstanceManaCost(spell) ?? {};
    const cost: Record<string, number> = {};
    for (const [k, v] of Object.entries(printed)) {
        if (typeof v === "number") cost[k] = v;
    }
    return {
        offersCast: getLegalActions(state, live, live.hand[0]).includes("cast"),
        plan: planManaPayment(state, live, cost),
    };
}

function withTurnOf(state: GameState): GameState {
    return {
        ...state,
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        stack: [],
    };
}

/** Every subset of `POOL` of size 1..4, each in declaration order AND
 *  reversed — the greedy planner's tie-breaks are index-sensitive, and two of
 *  the four shipped regressions only appeared in one of the two orders. */
function* boards(): Generator<{ label: string; defIds: string[] }> {
    const n = POOL.length;
    for (let mask = 1; mask < 1 << n; mask++) {
        const picked: string[] = [];
        for (let i = 0; i < n; i++) {
            if (mask & (1 << i)) picked.push(POOL[i].id);
        }
        if (picked.length > 4) continue;
        const names = picked.map((id) => POOL.find((d) => d.id === id)!.name);
        yield { label: `[${names.join(", ")}]`, defIds: picked };
        if (picked.length > 1) {
            yield {
                label: `[${[...names].reverse().join(", ")}]`,
                defIds: [...picked].reverse(),
            };
        }
    }
}

/** Every PHYSICAL permanent a plan taps: a plain entry taps its own source, an
 *  `abilityId` entry taps only the permanents it names (CR 602.1 — the
 *  activating source is never tapped by its own `tapOtherFilter` cost). The
 *  same split `applyTapPlanInSearch` (searchTapPlan.ts) and
 *  `runTapPlan` (src/lib/ai/executor.ts) apply. */
function tappedPermanentIds(plan: readonly ManaTap[]): string[] {
    const ids: string[] = [];
    for (const tap of plan) {
        if (tap.abilityId) {
            ids.push(...(tap.tapOtherIds ?? []));
            continue;
        }
        ids.push(tap.cardInstanceId);
    }
    return ids;
}

/** True when any untapped permanent carries a mana ability that taps NOTHING
 *  and whose whole cost is generic mana (Farrelite Priest's "{1}: Add {W}").
 *  These boards are the one place invariant A' does NOT hold, and the reason
 *  is on the CENSUS side, in the opposite direction to this file's usual
 *  quarry: `getProducibleManaUnits` (rules.ts) nets such an ability's own
 *  sub-cost out of its produced units (issue #2420 review finding 2, which
 *  stopped a FALSE-POSITIVE Cast button), so a Priest that a real board can
 *  genuinely fund contributes zero units and the census refuses a cast the
 *  planner — and a human — can make.
 *
 *  Measured on `98ed936f4`, i.e. BEFORE issue #3027 touched anything:
 *  `[Mox Sapphire, Mox Jet, Farrelite Priest]` casting Island Sanctuary
 *  ({1}{W}) already returned the three-tap plan
 *  `[sapphire, priest, jet]` while `getLegalActions` returned `[]`. That is a
 *  pre-existing census under-approximation, not a planner regression, and
 *  closing it means revisiting #2420's netting — a different issue.
 *
 *  The exclusion is a NAMED MECHANISM, deliberately not a count: a numeric
 *  budget absorbs the next divergence of a different shape in silence, which
 *  is exactly how the multi-mana one survived three review rounds. Any A'
 *  failure on a board without this shape reds the sweep.
 *  tracked-by: docs/findings/3027-census-nets-fundable-mana-ability-to-zero.md */
function isNetZeroManaPermanent(perm: CardInstanceState): boolean {
    return getEffectiveActivatedAbilities(perm).some(
        ({ ability }) =>
            !ability.useStack &&
            !ability.cost.tap &&
            !ability.cost.tapOtherFilter &&
            (pureGenericManaSubCost(ability.cost.mana ?? {}) ?? 0) > 0
    );
}

describe("mana payment authorities agree (issue #2420)", () => {
    it("every board the Cast affordance admits has a concrete tap plan, and no plan taps one permanent twice", () => {
        const disagreements: string[] = [];
        const reverseDisagreements: string[] = [];
        const doubleTaps: string[] = [];
        const selfTaps: string[] = [];
        let castsOffered = 0;
        let plansBuilt = 0;

        for (const board of boards()) {
            const battlefield = board.defIds.map((defId, i) =>
                permanent(defId, `perm${i}`)
            );
            for (const spellDef of SPELLS) {
                const { offersCast, plan } = authorities(
                    battlefield,
                    spellDef.id
                );
                const where = `${board.label} casting ${spellDef.name}`;

                if (offersCast) castsOffered++;
                // INVARIANT A — the #1695 trap. No exemption since issue
                // #3027: the planner reads the census's own quantity.
                if (offersCast && plan === null) {
                    disagreements.push(`${where}: cast offered, plan null`);
                }
                // INVARIANT A' — the other direction (issue #3027). A plan the
                // Bot can execute that the human is not offered is a Cast
                // button wrongly withheld.
                //
                // The exemption is DIVERGENCE-scoped, not board-scoped: the
                // net-zero permanents are removed and the same two authorities
                // re-asked. Only a divergence that DISAPPEARS with them is
                // attributed to the census's netting; one that survives is a
                // different bug and reds the sweep. A board-scoped `some(...)`
                // would exempt the whole board for every cause — measured on
                // this pool it masked 94 rows, and it would have swallowed the
                // extra-cost-tap regression this branch's own review found
                // (`[Farrelite Priest, Apprentice Wizard]`) in silence.
                if (!offersCast && plan !== null) {
                    const without = battlefield.filter(
                        (perm) => !isNetZeroManaPermanent(perm)
                    );
                    const causedByNetting =
                        without.length !== battlefield.length &&
                        !(() => {
                            const bare = authorities(without, spellDef.id);
                            return !bare.offersCast && bare.plan !== null;
                        })();
                    if (!causedByNetting) {
                        reverseDisagreements.push(
                            `${where}: plan built, no cast offered`
                        );
                    }
                }
                if (plan === null) continue;
                plansBuilt++;
                // INVARIANT B — one physical permanent, one tap.
                const tapped = tappedPermanentIds(plan);
                if (new Set(tapped).size !== tapped.length) {
                    doubleTaps.push(`${where}: ${tapped.join(",")}`);
                }
                // INVARIANT C — CR 602.1.
                for (const tap of plan) {
                    if (tap.tapOtherIds?.includes(tap.cardInstanceId)) {
                        selfTaps.push(`${where}: ${tap.cardInstanceId}`);
                    }
                }
            }
        }

        expect(disagreements).toEqual([]);
        expect(reverseDisagreements).toEqual([]);
        expect(doubleTaps).toEqual([]);
        expect(selfTaps).toEqual([]);
        // The sweep must actually reach both authorities — a matrix that
        // offered no cast and built no plan would satisfy the three
        // assertions above vacuously.
        expect(castsOffered).toBeGreaterThan(50);
        expect(plansBuilt).toBeGreaterThan(50);
    });

    // A converter/`cost.mana` realisation costs a SECOND source; a plain tap
    // does not. The greedy's "first index wins" tie-break used to spend both
    // when either alone would do (measured on this branch before
    // `planOptionRank`: `[Farrelite Priest, Plains]` paying {W} returned
    // `[Plains, Priest]` — two permanents for one white).
    it("pays {W} off [Farrelite Priest, Plains] with the Plains alone, never by burning it to fund the Priest", () => {
        const battlefield = [
            permanent(farrelitePriest().id, "priest"),
            permanent(plains().id, "plains"),
        ];
        const player = makePlayer("p1", { battlefield });
        const state = withTurnOf(makeState({ players: [player] }));
        const plan = planManaPayment(state, state.players[0], { W: 1 });
        expect(plan).toEqual([{ cardInstanceId: "plains" }]);
    });

    // The two boards review round 3 measured, pinned by their concrete plans
    // in BOTH orders so a future greedy tie-break change cannot silently
    // reintroduce either half of the defect.
    it.each([
        [
            "Sapphire first",
            [moxSapphire.id, moxJet.id, urzaLordHighArtificer().id],
        ],
        ["Urza first", [urzaLordHighArtificer().id, moxSapphire.id, moxJet.id]],
    ])(
        "[Urza, Mox Sapphire, Mox Jet] pays {U}{U} with Sapphire's own tap plus Urza tapping Jet (%s)",
        (_label, defIds) => {
            const battlefield = defIds.map((defId, i) =>
                permanent(defId, `perm${i}`)
            );
            const player = makePlayer("p1", { battlefield });
            const state = withTurnOf(makeState({ players: [player] }));
            const plan = planManaPayment(state, state.players[0], { U: 2 });
            expect(plan).not.toBeNull();

            const sapphireId = battlefield[defIds.indexOf(moxSapphire.id)].id;
            const jetId = battlefield[defIds.indexOf(moxJet.id)].id;
            const urzaId =
                battlefield[defIds.indexOf(urzaLordHighArtificer().id)].id;

            // Sapphire taps for its OWN {U}; Urza taps Jet for the second.
            expect(plan).toContainEqual({ cardInstanceId: sapphireId });
            expect(plan).toContainEqual({
                cardInstanceId: urzaId,
                abilityId: "urza-lha-mana",
                tapOtherIds: [jetId],
            });
            // Urza itself is never tapped by its own cost (CR 602.1), and no
            // permanent is spent twice.
            const tapped = tappedPermanentIds(plan!);
            expect(tapped).not.toContain(urzaId);
            expect(new Set(tapped).size).toBe(tapped.length);
        }
    );
});
