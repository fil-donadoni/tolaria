// `untapRestriction` — static-effect factory for untap-step caps
// (CR 502.1 — "First, the active player determines which of the permanents
// they control will untap"). Encodes Winter Orb / Smoke / Stasis / Meekstone-
// style restrictions as data: a structured `StaticUntapRestriction` member of
// the `StaticEffect` union read by the engine dispatcher in `untapStep`.
//
// Each restriction carries a `PermanentFilter` (which permanents fall under
// the cap) and a `maxUntap` integer (how many of them the active player may
// untap during their untap step). The engine walks restrictions in
// battlefield order across both players (active first) and either
// auto-resolves the cap (when there is no real choice per ADR 0003) or
// enqueues a `untap-pick` `PendingChoice` routed to the active player.
//
// Mirrors the trigger-factory family (ADR 0002): card authors call the
// factory in `staticEffects[]`; the resulting object is structurally typed
// and discriminated on `kind`, so the engine can branch on it without
// reflection.

import type { PermanentFilter } from "../../filters";
import type {
    CardDefinition,
    ManaCost,
    PermanentView,
    StaticUntapRestriction,
} from "../../types";

export type UntapRestrictionScope = "each-player";

/** CR 605.1a — a mana ability is an activated ability that could add mana, has
 *  no target, and isn't a loyalty ability; the engine models it as
 *  `useStack: false`. This returns true when `def` has at least one activated
 *  ability that is NOT a mana ability (`useStack: true`) — i.e. "an activated
 *  ability that isn't a mana ability" (Tsabo's Web, modern Scryfall oracle).
 *  There is NO tap-cost requirement: the CR 605.1 mana-ability test is the sole
 *  criterion, so creaturelands whose non-mana ability has no {T} in its cost
 *  (Creeping Tar Pit's `{1}{U}{B}:` animate, Celestial Colonnade's `{3}{W}{U}:`)
 *  are correctly caught. Reads the printed definition; granted abilities
 *  (layer 6) are out of scope for this pool. */
export function hasNonManaActivatedAbility(def: CardDefinition): boolean {
    return (def.activatedAbilities ?? []).some((a) => a.useStack === true);
}

export interface UntapRestrictionArgs {
    /** Stable id used for collectedChoices keying / event tagging. Must be
     *  unique per source card. */
    id: string;
    /** Oracle line surfaced in the pending-choice prompt (CR 502.1 — the
     *  restriction's printed text). */
    oracleText: string;
    /** Permanents this cap applies to. Empty filter = "every permanent". The
     *  filter is matched against the active player's battlefield at untap
     *  time. */
    filter: PermanentFilter;
    /** Inclusive upper bound on how many matching permanents the active
     *  player may untap during their untap step (CR 502.1). Defaults to 0 —
     *  a "hard skip" of the matching set (Stasis-style). */
    maxUntap?: number;
    /** Whose untap step the cap binds. `each-player` (default) — applies
     *  whenever the restriction is in play, regardless of who controls the
     *  source (Winter Orb / Smoke / Stasis). Reserved for future
     *  controller-scoped restrictions. */
    scope?: UntapRestrictionScope;
    /** Scopes the cap to the SOURCE permanent itself (issue #2713). A card
     *  whose whole line is "This creature doesn't untap during your untap step"
     *  carries the `does-not-untap` keyword instead (issue #12816).
     *  `filter` is then ignored: the engine synthesizes the source's own
     *  instance-id filter at collection time, the twin of `appliesToHost`. */
    appliesToSelf?: boolean;
    /** Per-candidate refinement resolved at untap-collection time (CR 502.3).
     *  See `StaticUntapRestriction.dynamicMatch` — used by Tsabo's Web to match
     *  lands whose card definition carries a non-mana activated ability, a
     *  property `PermanentFilter` can't express. */
    dynamicMatch?: (candidate: PermanentView, def: CardDefinition) => boolean;
    /** Source-level gate (CR 611.3a): when false the restriction contributes
     *  nothing this untap step. See `StaticUntapRestriction.condition` — Winter
     *  Orb's "As long as this artifact is untapped, …". */
    condition?: (source: PermanentView) => boolean;
    /** The per-permanent mana its controller may pay at upkeep to untap a
     *  held permanent anyway (CR 503.1a). See
     *  `StaticUntapRestriction.untapEscapeCost`. */
    untapEscapeCost?: ManaCost;
    /** The restriction skips the whole untap step (CR 614.10). See
     *  `StaticUntapRestriction.skipsStep`. */
    skipsStep?: true;
}

/** Builds a `StaticUntapRestriction` for `staticEffects[]`. The engine
 *  collects these at untap-step entry; card authors don't write the
 *  dispatcher loop themselves. */
export function untapRestriction(
    args: UntapRestrictionArgs
): StaticUntapRestriction {
    // The three scopings are mutually exclusive and `collectUntapRestrictions`
    // resolves them in a fixed order, so a spec carrying two would silently
    // drop one (issue #2713 review). Thrown at MODULE LOAD — every catalogue
    // test imports the set modules, so a bad spec cannot reach a game.
    if (args.appliesToSelf && args.dynamicMatch) {
        throw new Error(
            `untapRestriction ${args.id}: appliesToSelf and dynamicMatch are mutually ` +
                `exclusive — the collector's self branch returns first and would drop ` +
                `the per-candidate refinement silently`
        );
    }
    // `untapStep` reads `skipsStep` as "every player's untap step is skipped"
    // without consulting the filter, so a narrower spec would skip too much.
    if (
        args.skipsStep &&
        ((args.maxUntap ?? 0) !== 0 ||
            args.appliesToSelf ||
            args.dynamicMatch ||
            args.condition)
    ) {
        throw new Error(
            `untapRestriction ${args.id}: skipsStep is board-wide (maxUntap 0, ` +
                `no appliesToSelf / dynamicMatch / condition) — the untap ` +
                `dispatcher skips the whole step for every player`
        );
    }
    return {
        kind: "untap-restriction",
        id: args.id,
        oracleText: args.oracleText,
        filter: args.filter,
        maxUntap: args.maxUntap ?? 0,
        scope: args.scope ?? "each-player",
        ...(args.appliesToSelf ? { appliesToSelf: true } : {}),
        ...(args.dynamicMatch ? { dynamicMatch: args.dynamicMatch } : {}),
        ...(args.condition ? { condition: args.condition } : {}),
        ...(args.untapEscapeCost
            ? { untapEscapeCost: args.untapEscapeCost }
            : {}),
        ...(args.skipsStep ? { skipsStep: true as const } : {}),
    };
}
