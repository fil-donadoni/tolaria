// Catalogue-wide guard for counter-gated MATERIALIZED static effects
// (CR 613.5 / 122.1, issue #1711).
//
// The engine reaches game state with a static effect in one of two ways:
//
//   - RECOMPUTED kinds (`pt-buff`, `pt-cda`, `pt-set`, and the
//     restriction/guard predicates) are evaluated at every read, so a
//     counter-gated predicate is live for free. Homarid's tide counters need
//     nothing.
//   - MATERIALIZED kinds (`keyword-grant`, `activated-grant`,
//     `triggered-grant`, `type-add`/`type-remove`, `subtype-set`/`subtype-add`,
//     `supertype-set`, `color-grant`, `keyword-remove`, `ability-loss`) are
//     WRITTEN ONTO the target instance once, by `beginApplyingStaticEffects`,
//     when the source or the target enters the battlefield. Nothing re-runs
//     them afterwards.
//
// A materialized predicate reading COUNTERS therefore freezes at its
// entering-the-battlefield answer: the untap step and
// `getEffectiveActivatedAbilities` both read the materialized arrays, so the
// grant is silently absent (or silently stuck on) for the rest of the game.
// Dread Wight, Venarian Gold, Cocoon, Cyclopean Tomb and Gaea's Liege all
// shipped inert this way.
//
// The one legitimate exception is a predicate whose counter read is a PROXY
// for a fact that is itself one-shot — see `KICKER_PROXY_ALLOWLIST` below.
//
// The fix is `recomputeContinuousEffects` (`gre/state.ts`), which re-runs the
// materialization for every battlefield source whose static effects DECLARE
// `dependsOnCounters: true` (`CounterGatedStatic`, `cards/types.ts`). The
// declaration is the only thing an author must remember — this guard is what
// makes forgetting it a CI failure rather than a shipped-inert card.
//
// Detection is a SOURCE scan of the effect's closures
// (`Function.prototype.toString`): any mention of `counters` or
// `getCounterCount` inside ANY function-valued slot of a materialized effect
// demands the flag. Test-time only — no production code reads function source.
import { describe, it, expect } from "vitest";
import { getAllCards } from "..";
import type { CardDefinition, StaticEffect } from "../types";

/** How each `StaticEffect` kind reaches game state. Typed as an EXHAUSTIVE
 *  `Record` over `StaticEffect["kind"]` so the classification is DERIVED from
 *  the union rather than hand-listed: adding a new kind to `StaticEffect`
 *  (`cards/types.ts`) fails to compile until it is classified here, and a
 *  misspelt kind (the `"color"` vs `"color-grant"` slip this guard shipped
 *  with) is a type error rather than a silent hole.
 *
 *   - `recomputed` — evaluated at every read (`getEffectivePower`, the
 *     restriction/requirement/guard checks, cost modifiers). A counter-gated
 *     predicate is live for free; no declaration needed.
 *   - `materialized` — WRITTEN ONTO the target instance by
 *     `beginApplyingStaticEffects` and spliced back out by
 *     `stopApplyingStaticEffects` (`gre/state.ts`). These are exactly the
 *     kinds `recomputeContinuousEffects` can re-run, so a counter-gated
 *     predicate MUST declare `dependsOnCounters: true`.
 *   - `materialized-unrefreshable` — written onto state by a DIFFERENT path
 *     that `recomputeContinuousEffects` does not re-run (`control-change` is
 *     materialized by `applyAuraControlChange`, which pushes onto the host's
 *     `controlChanges` stack; `beginApplyingStaticEffects` has no branch for
 *     it). Declaring `dependsOnCounters` on one of these would be a no-op, so
 *     a counter-gated instance is an engine gap, not an authoring slip — see
 *     the dedicated test below. */
const KIND_MATERIALIZATION: Record<
    StaticEffect["kind"],
    "recomputed" | "materialized" | "materialized-unrefreshable"
> = {
    // --- recomputed at read time ---------------------------------------
    "pt-buff": "recomputed",
    "pt-cda": "recomputed",
    "pt-set": "recomputed",
    "untap-restriction": "recomputed",
    "block-restriction": "recomputed",
    "attack-restriction": "recomputed",
    "declared-attack-restriction": "recomputed",
    "declared-block-restriction": "recomputed",
    "global-attack-restriction": "recomputed",
    "combat-declaration-cap": "recomputed",
    "attack-sacrifice-tax": "recomputed",
    "attack-mana-tax": "recomputed",
    "may-exert-as-attacks": "recomputed",
    "landwalk-negation": "recomputed",
    "enters-tapped-restriction": "recomputed",
    "enters-untapped-replacement": "recomputed",
    "additional-entry-counters": "recomputed",
    "attack-requirement": "recomputed",
    "block-requirement": "recomputed",
    "target-choice-requirement": "recomputed",
    "hand-size-override": "recomputed",
    "loyalty-activation-allowance": "recomputed",
    "loyalty-activation-timing": "recomputed",
    "cost-modifier": "recomputed",
    "additional-cost": "recomputed",
    "mana-substitution": "recomputed",
    "permanent-guard": "recomputed",
    "player-guard": "recomputed",
    "player-restriction": "recomputed",
    "damage-unpreventable": "recomputed",
    "damage-prevention-named-sources": "recomputed",
    "legend-rule-exemption": "recomputed",
    "combat-damage-prevention": "recomputed",
    "combat-damage-unpreventable": "recomputed",
    "cast-restriction": "recomputed",
    "cast-count-cap": "recomputed",
    "draw-count-cap": "recomputed",
    "cast-mana-value-lock": "recomputed",
    "cast-shared-color-lock": "recomputed",
    "cast-timing-lock": "recomputed",
    "activation-restriction": "recomputed",
    "spell-counter-immunity": "recomputed",
    "trigger-suppression": "recomputed",
    "cast-permission": "recomputed",
    // --- materialized by beginApplyingStaticEffects -----------------------
    "keyword-grant": "materialized",
    "activated-grant": "materialized",
    "triggered-grant": "materialized",
    "type-add": "materialized",
    "type-remove": "materialized",
    "subtype-set": "materialized",
    "subtype-add": "materialized",
    "supertype-set": "materialized",
    "color-grant": "materialized",
    "color-set": "materialized",
    "keyword-remove": "materialized",
    "ability-loss": "materialized",
    // --- materialized elsewhere, NOT reachable by the refresh -----------
    "control-change": "materialized-unrefreshable",
};

/** The kinds `recomputeContinuousEffects` can actually re-run. Derived from
 *  the exhaustive census above — never hand-listed. */
const MATERIALIZED_KINDS: ReadonlySet<string> = new Set(
    Object.entries(KIND_MATERIALIZATION)
        .filter(([, how]) => how === "materialized")
        .map(([kind]) => kind)
);

/** Source text of EVERY function-valued slot on the effect. `applies` is the
 *  per-target predicate and `condition` the per-source CR 611.2c gate, but a
 *  materialized kind can also gate through a COMPUTED slot — `subtype-set`'s
 *  `subtypesFor(target, source, ctx)` (the Illusionary Terrain shape) is
 *  materialized identically to `applies`. Scanning every function-valued key
 *  rather than a hand-listed pair means the next computed slot added to
 *  `StaticEffect` is covered automatically. */
function predicateSources(effect: StaticEffect): string[] {
    const out: string[] = [];
    for (const value of Object.values(
        effect as unknown as Record<string, unknown>
    )) {
        if (typeof value === "function")
            out.push(Function.prototype.toString.call(value));
    }
    return out;
}

/** True when the predicate source reads counters on either the target or the
 *  source — `target.counters?.x`, `source.counters["y"]`, or the
 *  `PermanentView` accessor `ctx.getCounterCount(...)`. */
function readsCounters(src: string): boolean {
    return /\bcounters\b/.test(src) || /getCounterCount/.test(src);
}

function staticEffectsOf(card: CardDefinition): StaticEffect[] {
    const own = card.staticEffects ?? [];
    const modal = (card.modes ?? []).flatMap((m) => m.staticEffects ?? []);
    return [...own, ...modal];
}

/** Narrow, per-(card, kind) exemption for a materialized static effect whose
 *  counter read is a **proxy for a one-shot fact**, not a live condition.
 *
 *  Formerly held Pouncing Kavu and Duskwalker (`cards/sets/inv/red.cards.ts` /
 *  `cards/sets/inv/black.ts`): Kicker (CR 702.33) is fixed as the spell
 *  resolves, and the "if this creature was kicked …" clause applies as a CR
 *  614.1c ETB replacement, but `kickerCount` used to live only on the STACK
 *  ITEM (`gre/state.ts`) — gone by the time the permanent was on the
 *  battlefield — so both cards read the two `+1/+1` counters their own
 *  `entersWith` had just placed as an exact-at-that-instant proxy. Issue
 *  #1716 closed the gap: `CardInstanceState.wasKicked` now snapshots the
 *  one-shot fact directly onto the permanent at ETB
 *  (`finalizeSpellResolution`, `gre/state.ts`), so both `keyword-grant`
 *  predicates gate on `target.wasKicked` instead of a counter count — no
 *  longer reading counters at all, so this guard has nothing to allowlist for
 *  them. Empty and meant to STAY empty: like `KEYWORD_ALLOWLIST`
 *  (`mechanicsRegistry.test.ts`), a new row here is a fresh proxy an author
 *  should reach for only as a last resort, never a standing convenience. */
const KICKER_PROXY_ALLOWLIST: ReadonlyArray<{
    readonly cardId: string;
    readonly cardName: string;
    readonly kind: StaticEffect["kind"];
    readonly reason: string;
    readonly issue: number;
}> = [];

/** The detector itself, factored out of the catalogue sweep so it can be
 *  NEGATIVE-tested against synthetic cards below — a guard nobody has ever
 *  seen fail is a guard nobody knows works. `allowlist` is a parameter (not a
 *  closed-over constant) so the well-formedness test can re-run the detector
 *  with an EMPTY allowlist and prove each row is still load-bearing. */
function findUndeclaredOffenders(
    cards: readonly CardDefinition[],
    allowlist: typeof KICKER_PROXY_ALLOWLIST = KICKER_PROXY_ALLOWLIST
): string[] {
    const offenders: string[] = [];
    for (const card of cards) {
        for (const effect of staticEffectsOf(card)) {
            if (!MATERIALIZED_KINDS.has(effect.kind)) continue;
            if (effect.dependsOnCounters === true) continue;
            if (!predicateSources(effect).some(readsCounters)) continue;
            if (
                allowlist.some(
                    (a) => a.cardId === card.id && a.kind === effect.kind
                )
            ) {
                continue;
            }
            offenders.push(
                `${card.name} (${card.id}) — "${effect.kind}" predicate reads counters ` +
                    `but does not declare \`dependsOnCounters: true\`. Without it ` +
                    `\`recomputeContinuousEffects\` never re-evaluates the grant and the ` +
                    `clause ships inert.`
            );
        }
    }
    return offenders;
}

/** Minimal card-shaped fixture carrying a single static effect. */
function fakeCard(name: string, effect: unknown): CardDefinition {
    return {
        id: `fake-${name}`,
        name,
        staticEffects: [effect],
    } as unknown as CardDefinition;
}

describe("counter-gated materialized statics must declare dependsOnCounters (CR 613.5, issue #1711)", () => {
    it("no materialized static reads counters without the declaration", () => {
        const offenders = findUndeclaredOffenders(getAllCards());
        expect(offenders, offenders.join("\n")).toEqual([]);
    });

    it("catches an undeclared counter-gated `color-grant` (the kind the first guard misspelt)", () => {
        // `color-grant`, not `color` — the kind string the guard originally
        // listed did not exist, so every counter-gated colour grant walked
        // straight through. Materialized via `grantedColors` in
        // `beginApplyingStaticEffects` / `stopApplyingStaticEffects`.
        const card = fakeCard("Chromatic Chrysalis", {
            kind: "color-grant",
            colors: ["blue"],
            applies: (target: { counters?: Record<string, number> }) =>
                (target.counters?.["paralysis"] ?? 0) > 0,
        });
        expect(findUndeclaredOffenders([card])).toHaveLength(1);
        // …and stays silent once the declaration is present.
        const declared = fakeCard("Chromatic Chrysalis", {
            kind: "color-grant",
            colors: ["blue"],
            dependsOnCounters: true,
            applies: (target: { counters?: Record<string, number> }) =>
                (target.counters?.["paralysis"] ?? 0) > 0,
        });
        expect(findUndeclaredOffenders([declared])).toEqual([]);
    });

    it("catches a counter-gated computed slot (`subtypesFor`, the Illusionary Terrain shape)", () => {
        // The gate need not live on `applies`: `subtype-set` also materializes
        // through `subtypesFor(target, source, ctx)`. Scanning only
        // `applies`/`condition` let that slot evade the guard entirely.
        const card = fakeCard("Miring Mesa", {
            kind: "subtype-set",
            applies: () => true,
            subtypesFor: (target: { counters?: Record<string, number> }) =>
                (target.counters?.["mire"] ?? 0) > 0 ? ["Swamp"] : [],
        });
        expect(findUndeclaredOffenders([card])).toHaveLength(1);
    });

    it("catches a declaring-nothing counter-gated ability-COPY grant (ADR 0112, issue #2943)", () => {
        // The #2943 shape: an `activated-grant` with BOTH halves live — the
        // recipient gate reads `+1/+1` counters and the ability set is read off
        // a linked exile pile (`abilitiesOf`). The ABILITY half needs no
        // declaration (it is re-read inside the derivation itself,
        // `resolveActivatedGrant` in `gre/layer6.ts`); the RECIPIENT half is an
        // ordinary counter-gated predicate on a census-materialized kind, so it
        // answers the census's one question like every other kind. A new
        // dynamic kind that declares nothing reds HERE instead of shipping
        // inert — ADR 0112's boundary 2, and the reason nothing was added to a
        // disjunct list to make Cauldron work.
        const effect = {
            kind: "activated-grant",
            abilitiesOf: { exiledWithSource: true },
            applies: (target: {
                counters?: Record<string, number>;
                types: string[];
            }) =>
                target.types.includes("Creature") &&
                (target.counters?.["+1/+1"] ?? 0) > 0,
        };
        expect(
            findUndeclaredOffenders([fakeCard("Fixture Soul Cauldron", effect)])
        ).toHaveLength(1);
        expect(
            findUndeclaredOffenders([
                fakeCard("Fixture Soul Cauldron", {
                    ...effect,
                    dependsOnCounters: true,
                }),
            ])
        ).toEqual([]);
    });

    it("leaves recomputed kinds alone even when they read counters", () => {
        // `pt-buff` is evaluated at every read, so a counter-gated predicate is
        // live for free (Homarid). Demanding the flag here would be noise.
        const card = fakeCard("Tidal Homarid", {
            kind: "pt-buff",
            power: 1,
            toughness: 1,
            applies: (target: { counters?: Record<string, number> }) =>
                (target.counters?.["tide"] ?? 0) > 2,
        });
        expect(findUndeclaredOffenders([card])).toEqual([]);
    });

    it("every declared dependency is on a static effect that actually reads counters", () => {
        // The reverse direction: a stray `dependsOnCounters: true` on a
        // predicate that reads no counters costs a needless unapply/re-apply of
        // that source on every counter change and every SBA sweep. Keep the
        // declaration honest.
        const stray: string[] = [];

        for (const card of getAllCards()) {
            // CR 722.2a — a striation's static is in force only "as long as
            // this permanent has N or more charge counters on it": the gate
            // `expandStationThresholds` wraps it in reads the source's charge
            // counters by construction, behind a helper this source scan
            // cannot see into (`gateSectionStatic`), so its declaration is
            // honest by construction (issue #10552, Deep Space 9).
            if ((card.stationThresholds?.length ?? 0) > 0) continue;
            for (const effect of staticEffectsOf(card)) {
                if (effect.dependsOnCounters !== true) continue;
                const sources = predicateSources(effect);
                if (sources.some(readsCounters)) continue;
                stray.push(
                    `${card.name} (${card.id}) — "${effect.kind}" declares ` +
                        `\`dependsOnCounters\` but no predicate reads counters.`
                );
            }
        }

        expect(stray, stray.join("\n")).toEqual([]);
    });

    it("every KICKER_PROXY_ALLOWLIST entry is well-formed: a real card, a real undeclared counter-gated effect of that kind, a real tracking issue", () => {
        const cards = getAllCards();
        // One row per card and kind — and an assertion that holds of the
        // (usually empty) list as a whole, so the block asserts even when the
        // loop below has nothing to walk (issue #4492).
        const rowKeys = KICKER_PROXY_ALLOWLIST.map(
            (a) => `${a.cardId}/${a.kind}`
        );
        expect(new Set(rowKeys).size, "duplicate allowlist rows").toBe(
            rowKeys.length
        );
        for (const a of KICKER_PROXY_ALLOWLIST) {
            expect(
                a.issue,
                `${a.cardName} allowlist entry needs a real tracking issue number`
            ).toBeGreaterThan(0);
            expect(
                a.reason.length,
                `${a.cardName} allowlist entry needs a reason`
            ).toBeGreaterThan(0);

            const card = cards.find((c) => c.id === a.cardId);
            expect(card, `no card with id ${a.cardId}`).toBeDefined();
            expect(
                card!.name,
                `allowlist row names "${a.cardName}" but ${a.cardId} is "${card!.name}"`
            ).toBe(a.cardName);

            // Load-bearing: re-run the detector on this card alone with an
            // EMPTY allowlist. If it reports nothing, the row is stale (the
            // card was fixed / the effect removed) and must be deleted.
            const raw = findUndeclaredOffenders([card!], []);
            expect(
                raw.filter((o) => o.includes(`"${a.kind}"`)),
                `${a.cardName}: allowlist row for "${a.kind}" no longer suppresses anything — stale, delete it`
            ).not.toEqual([]);
        }
    });

    it("the known counter-gated cards are all enrolled", () => {
        // Regression pin for the five cards the issue-#1711 sweep found that
        // are genuinely counter-CONDITIONED ("for as long as it has a …
        // counter"). A future refactor that drops the declaration from any of
        // them must fail here even if the source-scan heuristic above is ever
        // relaxed. Pouncing Kavu and Duskwalker are deliberately NOT here —
        // since issue #1716 their `keyword-grant` gates on the permanent's
        // own `wasKicked` flag, not a counter count, so they don't read
        // counters at all anymore and never needed `dependsOnCounters`.
        //
        // Dread Wight LEFT this list in PRD #2064 S3: its two clauses are
        // created by its end-of-combat trigger as Continuous Effects Registry
        // entries with `counter` expiry (CR 611.2c), not by `staticEffects[]`
        // on the Wight, so there is no materialised static for the refresh to
        // re-evaluate and nothing to declare. That is the whole point of the
        // registry — the gate IS the expiry.
        const expected = [
            "11fb92c0-bb1e-463a-a6b6-887a5d0cb873", // Venarian Gold (LEG)
            "a82c87b1-de37-4423-a1a4-533a1d8108b2", // Cocoon (LEG)
            "894c5cf2-8ae2-427a-bcbc-67df0bdfee9d", // Cyclopean Tomb (LEA)
            "e2b15221-c8b0-4861-9f8b-8a65834ad499", // Gaea's Liege (LEA)
        ];

        const enrolled = new Set(
            getAllCards()
                .filter((c) =>
                    staticEffectsOf(c).some((e) => e.dependsOnCounters === true)
                )
                .map((c) => c.id)
        );

        for (const id of expected) expect(enrolled).toContain(id);
    });

    it("no card counter-gates a `control-change` (the refresh cannot reach it)", () => {
        // `control-change` is materialized by `applyAuraControlChange`, NOT by
        // `beginApplyingStaticEffects` — so `recomputeContinuousEffects`
        // (unapply + re-apply) has no branch that would re-evaluate it and
        // `dependsOnCounters` on one would be a silent no-op. Nothing in the
        // catalogue does this today; if a card ever needs it, the refresh has
        // to learn control changes first rather than the author reaching for a
        // flag that does nothing.
        const gated = getAllCards().flatMap((card) =>
            staticEffectsOf(card)
                .filter(
                    (e) =>
                        KIND_MATERIALIZATION[e.kind] ===
                            "materialized-unrefreshable" &&
                        predicateSources(e).some(readsCounters)
                )
                .map((e) => `${card.name} (${card.id}) — "${e.kind}"`)
        );

        expect(gated, gated.join("\n")).toEqual([]);
    });
});
