// Unified permanent-cost choice layer (CR 701.21a / 118.9). Every time a player
// must give up matching permanents they control — as a sacrifice (cost, an
// attack-declaration tax, or an effect; CR 701.21) OR as a "return to hand"
// alternative cost (Gush / Thwart; CR 118.9 / 400.7) — WHICH permanents go is
// the player's choice. This module is the single place those choices are built,
// validated, and executed, so no seam can silently auto-pick a victim
// (`autoResolveFungible` still collapses the choice inline when it isn't a real
// one — a forced count or indistinguishable candidates). The terminal action is
// carried on the selection (`action`, default "sacrifice").
import type {
    GameState,
    CardInstanceState,
    PlayerState,
    StackItem,
} from "./state";
import {
    addCounterToCard,
    withCardsExiledBatch,
    emitPermanentTapped,
    getPlayer,
    removePermanentTo,
} from "./state";
import type { Color } from "../cards/types";
import type { PermanentFilter } from "../cards/filters";
import { permanentsMatching } from "./permanentsMatching";
import { STATIC_EFFECT_CTX, getEffectivePT } from "./layers";
// CR 202.3 — the single mana-value authority (hybrid + Phyrexian pips, CR 202.3f).
import { manaValue } from "./constants";
import { getPermanentManaValueCost } from "../cards/index";
import { liveSupertypesOf } from "../cards/snowReads";

export type SacrificeRequirement = {
    filter: PermanentFilter;
    count: number;
    /** own-cast additional cost: caller wants the sacrificed permanent's MV /
     *  subtypes back for a stack snapshot (Priest of Yawgmoth, Freyalise
     *  Supplicant). Static/tax sacrifices leave this unset. */
    snapshot?: boolean;
    /** Opt OUT of `autoResolveFungible` for THIS requirement: the pick is always
     *  the payer's explicit choice, never collapsed inline — not even with
     *  exactly one legal permanent or an indistinguishable candidate set,
     *  because a forced pick is still information the payer must see (ADR 0079).
     *  Set by the Kicker leg path (CR 702.33a); omitted everywhere else, so the
     *  historical Arena-UX auto-resolve is unchanged for every existing
     *  producer. */
    explicit?: boolean;
    /** Narrow this requirement to a PRECOMPUTED candidate set, intersected
     *  with `filter`. For a cost whose legal victims are not expressible as a
     *  `PermanentFilter` because the predicate lives in game state rather than
     *  on the permanent: Ninjutsu's "return an UNBLOCKED attacking creature you
     *  control" (CR 702.49a) reads `combat.blockedAttackerIds` (ADR 0019), a
     *  fact no `MatchablePermanent` carries.
     *
     *  Baked into the requirement at announcement — the same "static per-card
     *  filter becomes per-activation data" move `excludeInstanceIds` makes —
     *  so it crosses the wire on the selection and every consumer
     *  (`autoResolveFungible`, `canAffordSacrifice`, `isSacrificeCandidateLegal`,
     *  the Bot's picks, the client's battlefield highlight) narrows
     *  identically instead of re-deriving a combat fact each site would get
     *  subtly differently. Absent = no narrowing, the historical behaviour of
     *  every existing producer. */
    candidateIds?: string[];
    /** How the permanents picked for THIS requirement leave the battlefield,
     *  overriding the selection-wide {@link SacrificeSelection.action}.
     *
     *  A selection can carry legs that differ: Ninjutsu's CR 702.49a leg
     *  RETURNS its creature to hand, while a static additional-sacrifice tax
     *  the same activation also owes (Drought, `ice/white.cards.ts`) genuinely
     *  SACRIFICES. Before this existed the two could not share a selection at
     *  all, and the ninjutsu path returned early — which silently skipped the
     *  static tax entirely (an activation that owed a Swamp paid nothing).
     *  Absent = the selection's action, which is the shape every pre-existing
     *  producer uses. `"tap"` (CR 702.78a conspire) exists only here: the picked
     *  permanent stays on the battlefield, tapped. `"exile"` (CR 701.13a, an
     *  activation's `exileFilter` cost) moves the pick to its owner's exile.
     *  `"blight"` (CR 701.68a) keeps the pick on the battlefield and puts
     *  {@link counters} -1/-1 counters on it. */
    action?: "sacrifice" | "return" | "tap" | "exile" | "blight";
    /** CR 701.68a — the N of a `"blight"` requirement: how many -1/-1
     *  counters its pick takes. Set on that action and on no other. */
    counters?: number;
};

export type SacrificeSelection = {
    /** the sacrificing player (CR 701.21a) */
    playerId: string;
    /** banner label — card name / oracle text */
    reason: string;
    requirements: SacrificeRequirement[];
    /** instance ids chosen so far, flat across all requirements */
    picked: string[];
    /** How the chosen permanents leave the battlefield once the choice is
     *  complete. `"sacrifice"` (default, omitted) → owner's graveyard with a
     *  sacrifice cause (CR 701.21). `"return"` → owner's hand, a bounce with no
     *  cause (CR 400.7 / 118.9, the return-N-lands alternative cost). The
     *  build/validate/auto-resolve logic is identical for both; only the
     *  terminal step in `applySacrificeSelection` differs. */
    action?: "sacrifice" | "return";
};

export type SacrificeResult = {
    id: string;
    mv: number;
    subtypes?: string[];
    /** CR 613 layer 7c / 608.2h — effective power captured before the creature
     *  left play (Freyalise Supplicant reads it at resolve). Creatures only. */
    power?: number;
    /** CR 613 layer 7c / 608.2h — effective toughness captured before the
     *  creature left play (Diamond Valley reads it at resolve). Creatures only. */
    toughness?: number;
    /** CR 105.2 / 613.1e layer 5 / 608.2h (issue #3806) — effective COLORS
     *  captured before the permanent left play, through the SAME
     *  `STATIC_EFFECT_CTX.getColors` authority `sacrificeCandidates` above
     *  filters with, so a laced or granted colour counts exactly as a printed
     *  one. Read at resolve via `SpellContext.getAdditionalSacrificeColors`
     *  (Mind Extraction — "discards all cards of each of the sacrificed
     *  creature's colors"). Unlike `power`/`toughness` this is captured for
     *  EVERY permanent, not creatures only — colour is not a creature-only
     *  characteristic — and an EMPTY array is a real answer (CR 105.2c
     *  colourless), kept distinct from an absent field. */
    colors?: Color[];
    /** CR 205.2a / 608.2h — card types of the victim (`costVictimTypeFields`). */
    types?: string[];
    /** CR 205.4a / 608.2h — live supertypes of the victim. */
    supertypes?: string[];
    snapshot: boolean;
};

/** CR 205.2a / 205.4a / 608.2h — the card TYPES and live SUPERTYPES a
 *  cost-victim snapshot carries, so a resolving ability can read "if the
 *  exiled card is a snow land". The ONE projection every snapshot writer
 *  spreads (sacrifice, the three exile legs, the self-sacrifice), because
 *  each hand-written copy is a chance to forget a field. Supertypes go through
 *  `liveSupertypesOf` — the authority the cost filters match with — and are
 *  omitted when empty. */
export function costVictimTypeFields(card: CardInstanceState): {
    types: string[];
    supertypes?: string[];
} {
    const supertypes = liveSupertypesOf(card);
    return {
        types: card.types.slice(),
        ...(supertypes.length > 0 ? { supertypes: supertypes.slice() } : {}),
    };
}

/** CR 118.8 / 608.2h — the stack item's cost-victim snapshot, built from a
 *  completed `applySacrificeSelection` run. The ONE place the projection is
 *  written, because there are THREE sites that stamp it — the mutation path
 *  (`sacrificeSnapshotFromSelection`, `gre/activation.ts`), the cast-side
 *  search sandboxes (`applyCastSacrificeVictims`, `gre/castCostPicks.ts`) and
 *  the ACTIVATION-side one (`applyActivationCostsForSearch`,
 *  `gre/applyMove.ts`) — and three hand-written copies of a field-by-field
 *  projection is three chances to forget a field.
 *
 *  Forgetting one is not cosmetic: it is the "the tree models a different game
 *  than the server plays" bug. Issue #2375 shipped after the sandboxes paid a
 *  creature for an ability that then read the victim back and got `undefined`,
 *  so the line priced as pure loss and the bot could never find it; issue
 *  #3806 review found `colors` about to repeat it at the third site alone.
 *  Every field is forwarded 1:1, empty arrays included — a colourless victim's
 *  empty colour set is a real answer (CR 105.2c), not an absent one. */
export function sacrificeSnapshotFromResults(
    results: SacrificeResult[]
): StackItem["additionalSacrificeSnapshot"] | undefined {
    const snap = results.find((r) => r.snapshot);
    if (!snap) return undefined;
    return {
        cardInstanceId: snap.id,
        mv: snap.mv,
        ...(snap.subtypes ? { subtypes: snap.subtypes } : {}),
        ...(snap.power !== undefined ? { power: snap.power } : {}),
        ...(snap.toughness !== undefined ? { toughness: snap.toughness } : {}),
        ...(snap.colors !== undefined ? { colors: snap.colors } : {}),
        ...(snap.types !== undefined ? { types: snap.types } : {}),
        ...(snap.supertypes !== undefined
            ? { supertypes: snap.supertypes }
            : {}),
    };
}

/** Normalize a set of specs into requirements, dropping count-0 entries. The one
 *  place counts/filters are assembled for a producer. */
export function buildSacrificeRequirements(
    specs: SacrificeRequirement[]
): SacrificeRequirement[] {
    return specs.filter((r) => r.count > 0);
}

/** Matching permanents on the player's battlefield, with effective colours via
 *  the layer system (mirrors buildAdditionalCostPicker) so a `colors` filter
 *  reads the same colour the rest of the engine sees. CR 205.4a (issue #2235)
 *  — `supertypesOf: liveSupertypesOf` resolves a permanent's LIVE snow status
 *  (printed supertypes overlaid by any `setSupertype` mutation) for a
 *  `supertypes`-filtered cost (Whiteout / Sunstone / Glacial Crevasses'
 *  "Sacrifice a snow land"): a `CardInstanceState` never carries a bare
 *  `supertypes` field of its own (only a token spec does), so without this
 *  injected resolver `matchesPermanentFilter`'s `supertypes` branch always
 *  fell through to `[]` and no snow land ever matched here — the up-front
 *  affordability THROW at the mutation's announce step (`game.ts`, which
 *  DOES pass this option) reported the ability as legal to activate, but
 *  every consumer of this candidate list (`autoResolveFungible`'s inline
 *  auto-pick, and `isSacrificeCandidateLegal`'s gate behind the player's own
 *  `selectSacrifice` mutation) then found zero candidates and could never
 *  complete the payment — a supertype-filtered sacrifice cost was
 *  unactivatable end-to-end despite passing its own legality check. */
export function sacrificeCandidates(
    state: GameState,
    playerId: string,
    filter: PermanentFilter
): CardInstanceState[] {
    return permanentsMatching(getPlayer(state, playerId), filter);
}

/** The legal victims for ONE requirement: its filter's matches, narrowed by
 *  `candidateIds` when the producer baked a precomputed set in.
 *
 *  Every REQUIREMENT-driven consumer must go through this rather than through
 *  `sacrificeCandidates` directly — that one answers only the filter half and
 *  would fail OPEN on a narrowed requirement, offering victims the cost does
 *  not allow. `sacrificeCandidates` stays exported for the two producers that
 *  have a bare filter and no requirement (the attack-declaration land tax). */
export function requirementCandidates(
    state: GameState,
    playerId: string,
    req: SacrificeRequirement
): CardInstanceState[] {
    const cands = sacrificeCandidates(state, playerId, req.filter);
    if (!req.candidateIds) return cands;
    const allowed = new Set(req.candidateIds);
    return cands.filter((c) => allowed.has(c.id));
}

/** CR 702.78a — the picks that pay by TAPPING, so must stay untapped until the
 *  selection is applied: a permanent spoken for this way cannot also tap for
 *  mana, and one that has become tapped makes the commit stale. */
export function tapPaymentPickIds(sel: SacrificeSelection): string[] {
    return [...pickRequirements(sel)]
        .filter(([, req]) => req.action === "tap")
        .map(([id]) => id);
}

/** CR 702.78a — what mana payment must leave alone while a tap leg is open: its
 *  picks, plus every candidate of a tap requirement still awaiting picks. The
 *  caster names those first, and tapping one for mana could leave too few. */
export function tapPaymentSpokenForIds(
    state: GameState,
    sel: SacrificeSelection
): string[] {
    const req = nextUnmetRequirement(sel);
    const outstanding =
        req?.action === "tap"
            ? requirementCandidates(state, sel.playerId, req).map((c) => c.id)
            : [];
    return tapPaymentPickIds(sel).concat(outstanding);
}

/** CR 601.2g / 111.10a — what an automatic mana plan must never SACRIFICE while
 *  this selection is open: every pick, whatever its action, plus every
 *  candidate of the requirement still awaiting picks. Sacrificing one for mana
 *  would either spend a permanent already named for the cost or leave the cost
 *  short of candidates. */
export function costPickSpokenForIds(
    state: GameState,
    sel: SacrificeSelection
): string[] {
    const req = nextUnmetRequirement(sel);
    const outstanding = req
        ? requirementCandidates(state, sel.playerId, req).map((c) => c.id)
        : [];
    return sel.picked.concat(outstanding);
}

/** The first requirement whose picked-count is below its `count`. Picks are
 *  allocated to requirements greedily in order. */
export function nextUnmetRequirement(
    sel: SacrificeSelection
): SacrificeRequirement | undefined {
    let remaining = sel.picked.length;
    const reqList = sel.requirements;
    for (let i = 0; i < reqList.length; i++) {
        const req = reqList[i];
        if (remaining < req.count) return req;
        remaining -= req.count;
    }
    return undefined;
}

function counterCount(c: CardInstanceState): number {
    const counters = c.counters;
    if (!counters) return 0;
    return Object.values(counters).reduce((a, b) => a + b, 0);
}

function hasAttachments(state: GameState, c: CardInstanceState): boolean {
    const pList = state.players;
    for (let i = 0; i < pList.length; i++) {
        const p = pList[i];
        const otherList = p.battlefield;
        for (let j = 0; j < otherList.length; j++) {
            const other = otherList[j];
            if (other.attachedTo === c.id) return true;
        }
    }
    return false;
}

/** Identity key for fungibility: same card, same tapped state, no counters, no
 *  attachments. Two permanents sharing a key are indistinguishable choices.
 *  Exported as `sacrificeIdentityKey` for the bot's move enumerator, which
 *  needs the SAME notion of "the same decision" when it decides how many
 *  victim variants are worth searching over (`activationCostPicks.ts`). */
export function identityKey(state: GameState, c: CardInstanceState): string {
    const cardId = (c.card as { id?: string }).id ?? "?";
    return [
        cardId,
        c.isTapped ? "T" : "U",
        counterCount(c),
        hasAttachments(state, c) ? "A" : "-",
    ].join("|");
}

/** How many of sel.picked are allocated to this specific requirement (by
 *  greedy in-order allocation). */
function countPicksFor(
    sel: SacrificeSelection,
    target: SacrificeRequirement
): number {
    let remaining = sel.picked.slice();
    const reqList = sel.requirements;
    for (let i = 0; i < reqList.length; i++) {
        const req = reqList[i];
        const take = Math.min(req.count, remaining.length);
        const forThis = remaining.slice(0, take);
        remaining = remaining.slice(take);
        if (req === target) return forThis.length;
    }
    return 0;
}

/** Pre-fill `picked` for any requirement whose choice is not meaningful:
 *  candidate count equals (or is below) the required count (forced), or all
 *  candidates are indistinguishable. Matches the Arena-UX auto-resolve house
 *  style (CR 701.21a — still the player's choice, just with a single outcome).
 *  Requirements with a real choice — and any requirement flagged `explicit`
 *  (ADR 0079, the Kicker legs) — are left for the client. */
export function autoResolveFungible(
    state: GameState,
    sel: SacrificeSelection
): void {
    const used = new Set(sel.picked);
    const reqList = sel.requirements;
    for (let i = 0; i < reqList.length; i++) {
        const req = reqList[i];
        // Every stop below is a `break`, never a `continue`: picks are allocated
        // to requirements GREEDILY IN ORDER (`countPicksFor`), so pre-filling a
        // LATER requirement while this one still owes picks would charge those
        // picks to this one: Altar's Reap under Drought would spend the Swamp on
        // "sacrifice a creature", and either the Swamp leg is then unpayable or
        // no creature is ever paid (CR 601.2h, partial payments are not allowed
        // and unpayable costs can't be paid). A later requirement waits for its
        // turn at the picker, forced or not.
        if (req.explicit) break;
        const need = req.count - countPicksFor(sel, req);
        if (need <= 0) continue;
        const cands = requirementCandidates(state, sel.playerId, req).filter(
            (c) => !used.has(c.id)
        );
        const forced = cands.length <= need;
        const fungible =
            new Set(cands.map((c) => identityKey(state, c))).size === 1;
        // A real choice remains: leave it, and all that follows, for the client.
        if (!forced && !fungible) break;
        const cList = cands.slice(0, need);
        for (let j = 0; j < cList.length; j++) {
            const c = cList[j];
            sel.picked.push(c.id);
            used.add(c.id);
        }
        // Too few candidates: this requirement still owes picks.
        if (cands.length < need) break;
    }
}

/** CR 601.2f / 118.5 affordability gate: can the player cover every requirement
 *  from distinct permanents? Greedy reservation across requirements in order. */
export function canAffordSacrifice(
    state: GameState,
    playerId: string,
    requirements: SacrificeRequirement[]
): boolean {
    const reserved = new Set<string>();
    for (let i = 0; i < requirements.length; i++) {
        const req = requirements[i];
        let need = req.count;
        const cList = requirementCandidates(state, playerId, req);
        for (let j = 0; j < cList.length; j++) {
            const c = cList[j];
            if (need <= 0) break;
            if (reserved.has(c.id)) continue;
            reserved.add(c.id);
            need -= 1;
        }
        if (need > 0) return false;
    }
    return true;
}

/** True when a candidate legally satisfies the next unmet requirement:
 *  matches its filter, on the player's battlefield, not already picked. */
export function isSacrificeCandidateLegal(
    state: GameState,
    sel: SacrificeSelection,
    cardInstanceId: string
): boolean {
    if (sel.picked.includes(cardInstanceId)) return false;
    const req = nextUnmetRequirement(sel);
    if (!req) return false;
    const cands = requirementCandidates(state, sel.playerId, req);
    return cands.some((c) => c.id === cardInstanceId);
}

export function isSacrificeSelectionComplete(sel: SacrificeSelection): boolean {
    return nextUnmetRequirement(sel) === undefined;
}

/** CR 202.3 — the sacrificed permanent's mana value for the cost snapshot.
 *
 *  Routed through the engine's SINGLE mana-value authority (`manaValue`,
 *  gre/constants.ts) rather than summing the cost's numeric fields inline. The
 *  ad-hoc reducer this replaces was wrong for three shapes the authority
 *  handles: a HYBRID pip is an array, not a number, so `{B/G}` summed to 0
 *  (Deathrite Shaman, real mana value 1); a PHYREXIAN pip is an object, so
 *  `{B/P}` summed to 0 (CR 202.3f); and `xFactor` was added as if it were
 *  generic mana. Latent while only Priest of Yawgmoth and Freyalise Supplicant
 *  read the snapshot, it became a number the player reads off the board the
 *  moment Broadside Bombardiers' boast damage was "2 plus the sacrificed
 *  permanent's mana value" (issue #2375) — a hybrid victim dealt 2 instead
 *  of 3. */
function manaValueOf(c: CardInstanceState): number {
    return manaValue(getPermanentManaValueCost(c));
}

function pickRequirements(
    sel: SacrificeSelection
): Map<string, SacrificeRequirement> {
    const owner = new Map<string, SacrificeRequirement>();
    let remaining = sel.picked.slice();
    const reqList = sel.requirements;
    for (let j = 0; j < reqList.length; j++) {
        const req = reqList[j];
        const take = Math.min(req.count, remaining.length);
        for (let i = 0; i < take; i++) owner.set(remaining[i], req);
        remaining = remaining.slice(take);
    }
    return owner;
}

/** CR 608.2h — the victim's characteristics as they stand BEFORE it leaves the
 *  battlefield, where layers 5 and 7c still apply. The ONE projection both a
 *  chosen victim (`applySacrificeSelection`) and a source that sacrifices
 *  itself (`sacrificeSourceSnapshot`) are read through. */
function victimCharacteristics(
    state: GameState,
    victim: CardInstanceState
): Omit<SacrificeResult, "id" | "snapshot"> {
    const subtypes =
        victim.subtypes && victim.subtypes.length > 0
            ? victim.subtypes.slice()
            : undefined;
    const isCreature = victim.types.includes("Creature");
    const { power, toughness } = isCreature
        ? getEffectivePT(state, victim)
        : { power: undefined, toughness: undefined };
    // CR 105.2 / 613.1e (issue #3806) — the victim's LIVE colours, taken
    // before `removePermanentTo` puts it in the graveyard, where layer 5 no
    // longer applies (CR 608.2h last known information). Always an array,
    // never omitted: a colourless victim's empty set is the answer Mind
    // Extraction needs ("no cards are of those colours"), and omitting it
    // would be indistinguishable from "no snapshot".
    const colors = STATIC_EFFECT_CTX.getColors(victim);
    return {
        mv: manaValueOf(victim),
        ...(subtypes ? { subtypes } : {}),
        ...(power !== undefined ? { power } : {}),
        ...(toughness !== undefined ? { toughness } : {}),
        colors,
        ...costVictimTypeFields(victim),
    };
}

/**
 * CR 118.1 + CR 608.2h — the stack item's cost-victim snapshot for an ability
 * whose cost is "Sacrifice this <permanent>" (`cost.sacrifice`), taken from the
 * source while it is still on the battlefield.
 *
 * A fixed self-sacrifice has no `SacrificeSelection` (it has no choice), so it
 * never reached `sacrificeSnapshotFromSelection` and the ability's effect read
 * `{ sacrificed: { read: "power" } }` off a snapshot that was never written —
 * a silent CR 608.2b skip (Cinder Shade, issue #1417). MUST be called BEFORE
 * the source leaves the battlefield: power, toughness and colours are the
 * layer-applied values, which a graveyard card no longer has.
 */
export function sacrificeSourceSnapshot(
    state: GameState,
    source: CardInstanceState
): StackItem["additionalSacrificeSnapshot"] {
    return sacrificeSnapshotFromResults([
        {
            id: source.id,
            ...victimCharacteristics(state, source),
            snapshot: true,
        },
    ]);
}

/** Execute the chosen permanent-cost picks. The ONLY place
 *  removePermanentTo(…, "sacrifice") runs for the converted seams. Re-checks
 *  each victim is still on the battlefield (CR 608.2b); a vanished victim is
 *  skipped. Routes to the graveyard with a sacrifice cause (CR 701.21) or —
 *  when the pick's own requirement (or the selection) says `"return"` — to the
 *  owner's hand as a causeless bounce
 *  (CR 400.7 / 118.9). Returns per-victim MV/subtypes for snapshot-flagged
 *  requirements (return picks never snapshot). */
export function applySacrificeSelection(
    state: GameState,
    sel: SacrificeSelection
): SacrificeResult[] {
    // CR 603.2c — one payment is one exile occurrence, however many victims a
    // CR 614 replacement redirects.
    return withCardsExiledBatch(state, () => applyPicks(state, sel));
}

function applyPicks(
    state: GameState,
    sel: SacrificeSelection
): SacrificeResult[] {
    const results: SacrificeResult[] = [];
    const owners = pickRequirements(sel);
    const idList = sel.picked;
    for (let i = 0; i < idList.length; i++) {
        const id = idList[i];
        const player: PlayerState = getPlayer(state, sel.playerId);
        const victim = player.battlefield.find((c) => c.id === id);
        if (!victim) continue; // CR 608.2b — already gone
        const req = owners.get(id);
        const snapshot = req?.snapshot ?? false;
        // CR 702.49a / 701.21 — the terminal action is the REQUIREMENT's when it
        // declares one, so one selection can return a ninjutsu attacker AND
        // sacrifice a static tax's victim in the same payment.
        const action = req?.action ?? sel.action;
        const characteristics = victimCharacteristics(state, victim);
        results.push({ id, ...characteristics, snapshot });
        if (action === "blight") {
            // CR 701.68a — "put N -1/-1 counters on a creature you control":
            // the pick stays where it is and takes the counters, through the
            // one counter mutator (replacements, the keyword grant, the event).
            addCounterToCard(
                state,
                victim,
                "-1/-1",
                req?.counters ?? 0,
                sel.playerId
            );
        } else if (action === "tap") {
            // CR 702.78a — not a {T} cost, so summoning sickness is irrelevant.
            victim.isTapped = true;
            emitPermanentTapped(state, victim, false);
        } else if (action === "return") {
            removePermanentTo(state, id, "hand");
        } else if (action === "exile") {
            // CR 701.13a — an "Exile a creature you control" cost: the pick
            // moves to exile as the cost is paid (CR 602.2b / 601.2h).
            removePermanentTo(state, id, "exile");
        } else {
            // A CR 614 graveyard-bound replacement can redirect the sacrifice
            // to exile; `removePermanentTo` reports it, batched below.
            removePermanentTo(state, id, "graveyard", "sacrifice");
        }
    }
    return results;
}
