// Antiquities (ATQ) — the game's first artifact-centric expansion, split by
// colour per ADR 0043. Every entry is a new CardDefinition (ATQ has no
// reprints of already-implemented cards, so there are no CardPrint stubs).
// Modern Scryfall oracle text is authoritative (ADR 0004); the canonical
// card list, mana costs, and types are sourced from MTGJSON `ATQ.json`.
// Generic mana is encoded as `X: n` (e.g. {3} → { X: 3 }); {0} is an empty
// mana cost `{}`. Cards are classified by the colour identity of their mana
// cost (CR 202.2); lands and artifacts (no coloured cost) live in
// colorless.ts.

import type { PermanentView, SpellContext } from "../../types";
import { defineCard, legalTargetSlots } from "../../types";

// Hurkyl's Recall — {1}{U} Instant. "Return all artifacts target player owns
// to their hand." Targets a player, then bounces every artifact that player
// owns (CR 400.7). `returnToHand` already routes each card to its OWNER's
// hand. Implementation note / divergence (tracked-by: #7630): `getBattlefieldIds(playerId, …)`
// enumerates artifacts on the TARGET PLAYER'S battlefield (i.e. those they
// control). For artifacts the target player owns but does NOT control (e.g.
// one stolen by an opponent via a control-change effect), this misses them,
// and it would wrongly bounce an artifact the target controls but another
// player owns. A strict owner-scoped enumeration would need a new engine
// query (tracked-by: #7630).
export const hurkylsRecall = defineCard(() => ({
    id: "f32373dd-06d8-45d1-8777-3b1411bcb30a",
    rarity: "rare",
    name: "Hurkyl's Recall",
    oracleText: "Return all artifacts target player owns to their hand.",
    manaCost: { X: 1, U: 1 },
    types: ["Instant"],
    targetRequirement: { type: "player", count: 1 },
    // Migrated resolve()→effects[] (ADR 0045): forEach over the target
    // player's battlefield artifacts, moveZone each to hand. Same divergence (tracked-by: #7630)
    // as before (scopes to CONTROLLED artifacts via `controller: { target: 0
    // }`, not strictly OWNED — see the header note above).
    effects: [
        {
            op: "forEach",
            select: {
                set: "permanents",
                zone: "battlefield",
                controller: { target: 0 },
                filter: { type: "Artifact" },
            },
            effects: [{ op: "moveZone", target: { ref: "$each" }, to: "hand" }],
        },
    ],
}));

// ─────────────────────────────────────────────────────────────────────────────
// Graveyard / library recursion & card-flow (free tranche, #275) — CR 400.7
// zone changes, CR 401 library order, CR 701.24 shuffle, CR 121.1 draw, CR
// 701.9 discard, CR 701.26b untap. Modern Scryfall oracle text is authoritative
// (ADR 0004); mana costs / type lines come from MTGJSON ATQ.json. Every effect
// composes existing SpellContext primitives (moveCardById, moveZone,
// shuffleLibrary, reorderLibraryTop, peekLibraryTop, drawCards, discardCard,
// untap) — no new primitive, no engine change.
// ─────────────────────────────────────────────────────────────────────────────

// Reconstruction — {U} Sorcery. "Return target artifact card from your
// graveyard to your hand." Twin of Regrowth (lea.ts) narrowed to artifacts via
// the graveyard-zone target filter (CR 400.7 — the graveyard card becomes a new
// object on the zone change). `type: "Artifact"` + `zone: "graveyard"` +
// `controller: "you"` scopes legal targets to artifact cards in the caster's
// own graveyard (rules.ts graveyard branch). `moveCardById` routes the picked
// card graveyard → hand.
export const reconstruction = defineCard(() => ({
    id: "1aa2d27b-cc25-4baa-86f4-4db45b30e2a4",
    rarity: "common",
    name: "Reconstruction",
    oracleText: "Return target artifact card from your graveyard to your hand.",
    manaCost: { U: 1 },
    types: ["Sorcery"],
    targetRequirement: {
        type: "Artifact",
        count: 1,
        zone: "graveyard",
        controller: "you",
    },
    // Migrated resolve()→effects[] (ADR 0045, #839): return the targeted
    // graveyard artifact card to its owner's hand (CR 400.7).
    effects: [{ op: "moveZone", target: { target: 0 }, to: "hand" }],
}));

// Drafna's Restoration — {U} Sorcery. "Put any number of target artifact cards
// from target player's graveyard on top of their library in any order."
// (CR 601.2c variable target count, CR 400.7 zone change, CR 401 library
// order.) Two announced targets: the PLAYER (slot 0) and the artifact cards,
// whose group carries `zoneOwnerOfPriorPlayerTarget` so only THAT player's
// graveyard is offered (CR 601.2c, CR 404.1). The player is declared, so
// protection from everything (CR 702.16b) screens it out like any player
// target; shroud (CR 702.18) likewise.
//
// Composition for "on top in any order" using existing primitives only: move
// every chosen card graveyard → library (they append to the BOTTOM, since
// moveCard pushes and drawCard reads index 0), then let the player order just
// those cards via a `reorder-library` choice gated by `candidateIds`, and
// finally `reorderLibraryTop` over the FULL library with the chosen cards first
// — placing them on top in the chosen order ahead of the pre-existing library.
export const drafnasRestoration = defineCard(() => ({
    id: "4be2aa3b-207b-4d21-abfb-6788520c7676",
    rarity: "common",
    name: "Drafna's Restoration",
    oracleText:
        "Put any number of target artifact cards from target player's graveyard on top of their library in any order.",
    manaCost: { U: 1 },
    types: ["Sorcery"],
    targetRequirement: { type: "player", count: 1 },
    additionalTargetRequirements: [
        {
            type: "Artifact",
            count: { min: 1 },
            zone: "graveyard",
            controller: "any",
            zoneOwnerOfPriorPlayerTarget: true,
        },
    ],
    // NOT DSL-migratable (ADR 0045): "on top in any order" is a
    // reorder-FROM-choice — the player's `reorder-library` pick order must
    // feed back into a subsequent `reorderLibraryTop` call, which the Effect
    // Script grammar cannot express today (no construct reads a `choice` Op's
    // ORDER back into a later library-order Op).
    // Blocked on: missing reorder-FROM-choice construct. The `libraryLook`
    // registry entry (convex/cards/mechanicsRegistry.ts) names this exact
    // card as one of the closures deliberately left out of scope ("every
    // closure that calls [peekLibraryTop/reorderLibraryTop] either reads an
    // opaque choice result back into reorderLibraryTop (Ponder, Preordain,
    // Portent, Drafna's Restoration — a reorder-FROM-choice the DSL can't yet
    // express) ... stays a planned backlog Op (scryReorder) until a
    // choice-driven reorder ... construct exists"). Planned-migratable, not
    // protocol — worth an issue if/when that construct ships.
    resolveSteps: [
        (ctx: SpellContext) => {
            // CR 608.2b (issue #2985) — `ctx.targets` is positional and a
            // slot the legality gate blanked reads `undefined`; this clause
            // applies the SAME move to every surviving slot, so dropping the
            // blanks is the whole of what 608.2b asks for here.
            const targets = legalTargetSlots(ctx.targets).filter(
                (t) => t.type === "graveyard-card" && t.playerId
            );
            if (targets.length === 0) return;
            // All targeted cards come from a single graveyard (one owner).
            const ownerId = targets[0].playerId!;
            const movedIds: string[] = [];
            for (const t of targets) {
                if (t.playerId !== ownerId) continue;
                ctx.moveCardById(ownerId, t.id, "graveyard", "library");
                movedIds.push(t.id);
            }
            if (movedIds.length === 0) return;
            // Player orders the moved cards (first = top). The allow-list pins
            // the choice to exactly the cards just put into the library.
            const ordered = ctx.requestChoice({
                playerId: ctx.controller,
                choiceId: "drafna-order",
                kind: "reorder-library",
                zone: "library",
                count: movedIds.length,
                zoneOwnerId: ownerId,
                candidateIds: movedIds,
                prompt: "Put these artifact cards on top in any order (rightmost = top).",
            });
            if (!ordered) return;
            // Build the full library order: chosen cards first (top), then the
            // remainder of the library in its current order. peekLibraryTop with
            // a large N returns every id (slice clamps).
            const allIds = ctx.peekLibraryTop(ownerId, Number.MAX_SAFE_INTEGER);
            const orderedSet = new Set(ordered);
            const rest = allIds.filter((id) => !orderedSet.has(id));
            ctx.reorderLibraryTop(ownerId, [...ordered, ...rest]);
        },
    ],
}));

// ─────────────────────────────────────────────────────────────────────────────
// Cluster J (#290) — activated-ability cost reduction. CR 601.2f models cost
// modification (reductions and increases) applied as the cost is calculated;
// 118.7 forbids a reduction from taking a cost below the floor its source
// declares. The `cost-modifier` static effect (originally increase-only, for
// Gloom) is extended with `costReduction` + `minTotalMana`: the engine reduces
// only the generic portion of a matching cost and clamps the post-reduction
// TOTAL mana up to the floor (colored pips are immovable). The effect's carrier
// permanent is passed to `appliesToAbility`, letting an Aura scope the modifier
// to its host. Modern Scryfall oracle text is authoritative (ADR 0004).
// ─────────────────────────────────────────────────────────────────────────────

// Power Artifact — {1}{U} Enchantment — Aura. "Enchant artifact. Enchanted
// artifact's activated abilities cost {2} less to activate. This effect can't
// reduce the mana in that cost to less than one mana." (CR 303.4 aura
// attachment, 601.2f cost reduction, 118.7 floor.) As with the other ATQ auras
// there is no `host` scope (ADR 0002): the `cost-modifier`'s `appliesToAbility`
// receives the Aura itself as `effectSource` and matches only abilities whose
// source is `effectSource.attachedTo`. The {2} reduction is generic-only and
// floored at one total mana, so a {T} mana ability like Mana Vault's
// "{T}: Add {C}{C}{C}" (no mana in its cost) is unaffected, "{3}: Untap" drops
// to {1}, and "{2}, {T}" drops to "{T}" only down to the one-mana floor.
export const powerArtifact = defineCard(() => ({
    id: "e48bc89e-6da5-43da-b4e0-60d5f850199c",
    rarity: "uncommon",
    name: "Power Artifact",
    oracleText:
        "Enchant artifact\nEnchanted artifact's activated abilities cost {2} less to activate. This effect can't reduce the mana in that cost to less than one mana.",
    manaCost: { U: 2 },
    types: ["Enchantment"],
    subtypes: ["Aura"],
    targetRequirement: { type: "Artifact", count: 1 },
    staticEffects: [
        {
            kind: "cost-modifier",
            appliesToAbility: (
                source: PermanentView,
                _ctx,
                effectSource?: PermanentView
            ) =>
                !!effectSource?.attachedTo &&
                effectSource.attachedTo === source.id,
            costReduction: { X: 2 },
            minTotalMana: 1,
        },
    ],
}));

// ─────────────────────────────────────────────────────────────────────────────
// Cluster N (#291) — grant a triggered ability to a filtered set. CR 113.1
// (granted abilities) + CR 611 (continuous effects): an anthem grants a
// triggered ability to every permanent matching a filter, continuously
// recomputed as permanents enter and leave. Modeled with a new
// `triggered-grant` static effect — the lord-style analogue of
// `activated-grant` for triggers. The granted trigger's template lives on the
// granting card's `triggeredGrantTemplates[]`; the grant is applied to current
// and future matching permanents via `beginApplyingStaticEffects` /
// `applyExistingGrantsTo` and reversed via `stopApplyingStaticEffects`, exactly
// like the keyword/activated grants. `effectiveTriggeredAbilities` unions the
// granted triggers into each recipient so the existing trigger collector and
// resolution lookup observe them as if printed on the recipient — no change to
// the scan loop itself. The granted trigger uses `scope: "your"`, whose
// `self.controllerId` is the artifact's controller (CR 603.6a "your upkeep"),
// and `ctx.sourceInstanceId` is the artifact ("sacrifice this artifact").
// ─────────────────────────────────────────────────────────────────────────────

/** CR 205 — true if `target` is an Artifact (Energy Flux's affected set). Reads
 *  the live `types` so an artifact animated by another effect still counts; the
 *  set is recomputed as artifacts enter/leave. */
const IS_ARTIFACT: (
    target: PermanentView,
    source: PermanentView,
    ctx: import("../../types").StaticEffectContext
) => boolean = (target) => target.types.includes("Artifact");

// Energy Flux — {2}{U} Enchantment. "All artifacts have 'At the beginning of
// your upkeep, sacrifice this artifact unless you pay {2}.'" (CR 113.1 granted
// ability + CR 611 continuous filtered set + CR 603.6a upkeep trigger + CR
// 118 mana payment.) The granted trigger is attached to every artifact (either
// player's) while Energy Flux is in play and detaches when it leaves; new
// artifacts entering afterwards receive it too. Each artifact's controller, at
// the start of their own upkeep, may pay {2} to keep it — otherwise it is
// sacrificed. Each artifact gets its own trigger on the stack, so the
// pay-or-sacrifice decision is independent per artifact (CR 603.3b).
export const energyFlux = defineCard(() => ({
    id: "bd1f624b-e8f2-462f-838a-7cb9e8fda988",
    rarity: "uncommon",
    name: "Energy Flux",
    oracleText:
        'All artifacts have "At the beginning of your upkeep, sacrifice this artifact unless you pay {2}."',
    manaCost: { X: 2, U: 1 },
    types: ["Enchantment"],
    staticEffects: [
        // CR 113.1 / 611 — grant the upkeep trigger to every artifact.
        {
            kind: "triggered-grant",
            applies: IS_ARTIFACT,
            abilityId: "energy-flux-upkeep",
        },
    ],
    // The granted template lives here, NOT on `triggerDescriptors`, so Energy
    // Flux itself (an Enchantment, not an artifact) never fires it.
    triggerGrantDescriptors: [
        {
            id: "energy-flux-upkeep",
            oracleText:
                "At the beginning of your upkeep, sacrifice this artifact unless you pay {2}.",
            head: { kind: "phase", phase: "UPKEEP", scope: "your" },
            // CR 118 — the artifact's controller may pay {2}; if they don't,
            // the artifact is sacrificed (CR 701.21). `scope: "your"` means
            // the plain "controller" player selector already IS the scoped
            // player, so no `$event` read is needed. `requestMayPay`'s
            // pending-choice key is scoped by `stackItemId` (gre/state.ts),
            // and each artifact's granted trigger is its own stack item, so a
            // fixed `bind`-derived choiceId ("$paid") never collides across
            // artifacts.
            effects: [
                {
                    op: "mayPay",
                    player: "controller",
                    cost: { X: 2 },
                    prompt: "Pay {2} or sacrifice this artifact?",
                    bind: "$paid",
                },
                {
                    op: "if",
                    predicate: { not: { binding: "$paid" } },
                    then: [{ op: "sacrifice", target: { ref: "$source" } }],
                },
            ],
        },
    ],
}));

// ─────────────────────────────────────────────────────────────────────────────
// Library tutor → battlefield (ATQ cluster H, ADR 0027)
// ─────────────────────────────────────────────────────────────────────────────

// Transmute Artifact — {U}{U} Sorcery. "Sacrifice an artifact. If you do,
// search your library for an artifact card. If that card's mana value is less
// than or equal to the sacrificed artifact's mana value, put it onto the
// battlefield. If it's greater, you may pay {X}, where X is the difference. If
// you do, put it onto the battlefield. If you don't, put it into its owner's
// graveyard. Then shuffle." (CR 701.21 sacrifice, CR 701.23 search, CR 202.3
// mana value, CR 701.24 shuffle.)
//
// The script follows the Oracle clause by clause. The sacrificed artifact's
// mana value is its last-known one, read off the `sacrifice` binding (CR
// 608.2h); the found card's is read in the library, 0 for an empty find,
// which then moves nothing. "If you do" gates the search on the sacrifice.
export const transmuteArtifact = defineCard(() => ({
    id: "6eab6765-eba3-4844-81ca-ae37a6e903df",
    rarity: "uncommon",
    name: "Transmute Artifact",
    oracleText:
        "Sacrifice an artifact. If you do, search your library for an artifact card. If that card's mana value is less than or equal to the sacrificed artifact's mana value, put it onto the battlefield. If it's greater, you may pay {X}, where X is the difference. If you do, put it onto the battlefield. If you don't, put it into its owner's graveyard. Then shuffle.",
    manaCost: { U: 2 },
    types: ["Sorcery"],
    effects: [
        {
            op: "choice",
            kind: "sacrifice-permanents",
            player: "controller",
            zone: "battlefield",
            filter: { type: "Artifact" },
            count: 1,
            prompt: "Sacrifice an artifact.",
            bind: "$sacPick",
        },
        { op: "sacrifice", permanents: { ref: "$sacPick" }, bind: "$sac" },
        {
            op: "if",
            predicate: { boundMatchesFilter: { ref: "$sac" }, filter: {} },
            then: [
                {
                    op: "choice",
                    kind: "search-library",
                    player: "controller",
                    zone: "library",
                    filter: { type: "Artifact" },
                    // CR 701.23b — a stated quality never compels the find.
                    count: { min: 0, max: 1 },
                    prompt: "Search your library for an artifact card.",
                    bind: "$found",
                },
                {
                    op: "if",
                    predicate: {
                        left: {
                            sum: {
                                of: { ref: "$found" },
                                read: "manaValue",
                                zone: "library",
                                player: "controller",
                            },
                        },
                        op: "le",
                        right: { ref: "$sac.manaValue" },
                    },
                    then: [
                        {
                            op: "moveZone",
                            cards: { ref: "$found" },
                            player: "controller",
                            from: "library",
                            to: "battlefield",
                        },
                    ],
                    else: [
                        {
                            op: "mayPay",
                            player: "controller",
                            cost: {
                                genericEqualTo: {
                                    difference: {
                                        from: {
                                            sum: {
                                                of: { ref: "$found" },
                                                read: "manaValue",
                                                zone: "library",
                                                player: "controller",
                                            },
                                        },
                                        minus: { ref: "$sac.manaValue" },
                                    },
                                },
                            },
                            prompt: "Pay the difference to put the artifact onto the battlefield?",
                            bind: "$paid",
                        },
                        {
                            op: "if",
                            predicate: { binding: "$paid" },
                            then: [
                                {
                                    op: "moveZone",
                                    cards: { ref: "$found" },
                                    player: "controller",
                                    from: "library",
                                    to: "battlefield",
                                },
                            ],
                            else: [
                                {
                                    op: "moveZone",
                                    cards: { ref: "$found" },
                                    player: "controller",
                                    from: "library",
                                    to: "graveyard",
                                },
                            ],
                        },
                    ],
                },
                { op: "libraryLook", action: "shuffle", player: "controller" },
            ],
        },
    ],
}));
