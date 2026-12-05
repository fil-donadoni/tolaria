import type { CardInstance, Combat } from "~/types/game";
import { displayCardId } from "~/lib/card-utils";
import type { BattlefieldGrouping } from "~/lib/boardViewPrefs";

// ---------------------------------------------------------------------------
// Permanent stacking (PRD #621, issue #622).
//
// Pure, side-effect-free grouping of a single player's battlefield permanents
// into ordered groups. Each group is either a SINGLETON (one permanent) or a
// "permanent stack" (≥1 identical, interchangeable permanents fanned into one
// footprint). This is presentation-only logic — no GRE / backend involvement;
// it runs over already-projected client state.
//
// Naming: always "permanent stack", never bare "stack" — "stack" already means
// the spell stack in MTG / the GRE.
//
// Two permanents stack together IFF they are both "clean" (no altered state,
// see `isAltered`) AND share the same identity key (`identityKey`).
// ---------------------------------------------------------------------------

/** A group of permanents laid out as one footprint on the battlefield.
 *  `members` is always non-empty. A group with a single member is a singleton;
 *  one with ≥2 members is a permanent stack. Members are ordered
 *  untapped-then-tapped, stable by instance id within each segment. */
export interface PermanentGroup {
    /** Stable key for the group — the lead member's instance id. */
    key: string;
    /** True when this group collapses ≥2 identical permanents. */
    isStack: boolean;
    /** Ordered members (untapped first, then tapped). Never empty. */
    members: CardInstance[];
    /** The group's identity key (card def + sickness + tap state) — present
     *  on STACK groups. The board keys the group's layout slot by this
     *  (`stack:<identityKey>`), NOT by a member's instance id, so individual
     *  members keep their own shared-layout identity (`layoutId = card.id`)
     *  and fly between groups on tap/untap (QA). */
    stackKey?: string;
}

/** Identity key: members of one permanent stack must share the same card
 *  (art + name, via `displayCardId(card)` — see below), the same
 *  summoning-sickness flag (a sick creature reads/plays differently from a
 *  ready one), and the same TAPPED state (QA: 6 untapped Forests read as one
 *  pile; tapping some splits them into an untapped pile and a tapped pile —
 *  the mana-committed flag stays EXCLUDED per PRD #621, tapping for mana
 *  only moves the card between the two piles, with the rotation + flight
 *  animation riding along).
 *
 *  `displayCardId`, not raw `card.card.id` (issue #1735 review): a face-down
 *  permanent's `card.card.id` is the CR 708.2 sentinel for EVERY viewer,
 *  including its controller, so keying on it collapsed the controller's TWO
 *  DIFFERENT face-down permanents into one pile rendering only the lead
 *  member's real art — `displayCardId` is exactly the id that art/name
 *  already render from (`getCardImageDefId`), so the grouping key now tracks
 *  the same "same card" fact the pile's own art draws from. For the
 *  opponent (no `knownCardId`) this is a no-op — `displayCardId` falls back
 *  to the same sentinel, so their two indistinguishable face-down creatures
 *  still fan into one pile exactly as before.
 *
 *  Also includes the raw `faceDown` flag itself (issue #1735 review round 3),
 *  as its OWN key segment rather than as an `isAltered` singleton override:
 *  `displayCardId` alone stops two DIFFERENT face-down permanents from
 *  collapsing (both above), but for the CONTROLLER two identical face-down
 *  morphs of the same real card resolve to the SAME `displayCardId` — which
 *  is correct, they are genuinely interchangeable while both stay face down —
 *  so `displayCardId` alone would also let a face-down permanent collapse into
 *  a stack with an unrelated FACE-UP permanent that happens to share the same
 *  real card (the controller's own morph creature next to another copy of the
 *  same creature that is already face up): same `displayCardId`, same
 *  controller/sick/tapped state, yet the two are not interchangeable — a
 *  face-down permanent's real characteristics (P/T, abilities) are the hidden
 *  2/2 vanilla ones, the face-up one's are not. Folding `faceDown` into the
 *  identity key instead of `isAltered` keeps BOTH halves true at once: two
 *  identical face-down permanents (either viewer) still fan into one pile
 *  (PRD #621's canonical case), while a face-down/face-up pair of the same
 *  card never does — one key, one thing to guard, instead of two overlapping
 *  mechanisms where only the pair reverted together used to prove anything.
 *
 *  Also includes `controllerId`: this key becomes the group's `stackKey`,
 *  which the board uses as both the layout slot's React `key` and its
 *  Framer Motion `layoutId` (`SpatialSlot`, board-battlefield.tsx). A
 *  `layoutId` is global across the whole tree, not scoped per component
 *  instance — so without the controller in the key, two players who each
 *  control an untapped, non-sick copy of the same card (e.g. both have a
 *  Forest) produced the IDENTICAL key from two independently-computed
 *  `groupBattlefield` calls, one per player's battlefield. Framer Motion then
 *  treated the two players' slots as "the same" shared-layout element:
 *  tapping the viewer's Forest re-triggered FLIP bookkeeping across every
 *  slot registered under that `layoutId`, including the opponent's untapped
 *  one — a solo-mode-visible cross-player animation glitch with no gameplay
 *  effect. */
function identityKey(card: CardInstance): string {
    const sick = card.isSummoningSick === true ? "1" : "0";
    const tapped = card.isTapped === true ? "1" : "0";
    const faceDown = card.faceDown === true ? "1" : "0";
    return `${card.controllerId}|${displayCardId(card)}|${faceDown}|${sick}|${tapped}`;
}

/** A permanent is "altered" — and therefore always renders as its own
 *  singleton — when it carries any instance-specific state a player must read
 *  or target precisely (PRD #621 "Altered predicate"). The instant a permanent
 *  is altered it leaves the stack and renders in full.
 *
 *  `hostIds` is the set of permanent ids that are hosts of any aura/equipment
 *  (the key set of the host→attachments map the battlefield already computes).
 */
function isAltered(card: CardInstance, hostIds: ReadonlySet<string>): boolean {
    // Any counters (CR 122) — +1/+1, charge, etc.
    if (card.counters && Object.keys(card.counters).length > 0) return true;
    // Marked combat damage (CR 120.3).
    if ((card.damageMarked ?? 0) > 0) return true;
    // Temporary P/T modifiers (CR 611.1).
    if (card.temporaryPTMods && card.temporaryPTMods.length > 0) return true;
    // It is itself an attachment (an aura/equipment riding on a host, CR 303.4)
    // — handled by the host-overlay path, never a standalone stack member.
    if (card.attachedTo) return true;
    // It is a HOST of an aura/equipment.
    if (hostIds.has(card.id)) return true;
    // Effect-granted abilities (CR 113.1) — aura/anthem grants make it altered.
    if (
        card.grantedActivatedAbilities &&
        card.grantedActivatedAbilities.length > 0
    )
        return true;
    if (card.grantedStaticAbilities && card.grantedStaticAbilities.length > 0)
        return true;
    if (
        card.grantedTriggeredAbilities &&
        card.grantedTriggeredAbilities.length > 0
    )
        return true;
    // Layer 5 colour (CR 305.7, 613.1d) — a colour SET (lace instants) and a
    // colour GRANT (Dralnu's Crusade "All Goblins are black") both repaint the
    // card's overlay, so either makes the instance visually individual.
    if (card.colorOverride && card.colorOverride.length > 0) return true;
    if (card.grantedColors && card.grantedColors.length > 0) return true;
    if (card.colorSet) return true;
    // Layer 3/4 characteristic changes (CR 613.1c, 613.1d) — a text change, a
    // card type / subtype / supertype grant or removal, and its layer-6 mirror
    // (keyword removal) make the instance non-interchangeable: a Plains turned
    // into a Forest taps for {G} (issue #5494). Expiry empties the field and
    // the permanent rejoins its clean siblings.
    if (hasLayer3or4Change(card)) return true;
    // Copy effect anchor (CR 707.2) — a copy carries a printed identity; so
    // does a permanent under a full-text effect (CR 612.6).
    if (card.copiedFrom || card.fullTextAnchor) return true;
    // Combat involvement makes the instance individually meaningful (CR 506).
    if (card.isAttacking || card.isBlocking) return true;
    // NOTE: face-down (CR 708.2) is deliberately NOT an `isAltered` singleton
    // override — issue #1735 review round 3 moved it into `identityKey`'s own
    // key segment instead, so two identical face-down permanents still fan
    // into one pile (PRD #621) while a face-down/face-up pair of the same
    // real card never does. See `identityKey`'s doc comment for the full
    // rationale; do not re-add a `card.faceDown` check here.
    return false;
}

/** The wire fields carrying a layer 3/4 change (plus keyword removal) — each
 *  non-empty one makes the permanent altered. */
const LAYER_3_4_FIELDS = [
    "textChanges",
    "grantedTypes",
    "suppressedTypes",
    "grantedSubtypes",
    "grantedSubtypesAdd",
    "grantedSupertypes",
    "removedSupertypes",
    "removedKeywords",
] as const satisfies ReadonlyArray<keyof CardInstance>;

function hasLayer3or4Change(card: CardInstance): boolean {
    return LAYER_3_4_FIELDS.some((field) => (card[field]?.length ?? 0) > 0);
}

/** Member order inside a permanent stack: untapped first, then tapped, stable
 *  by input position within each segment (PRD #621 "Member order"). Never
 *  interleaved. `order` maps an instance id to its original input index so the
 *  sort is stable and deterministic. */
function orderMembers(
    members: CardInstance[],
    order: ReadonlyMap<string, number>
): CardInstance[] {
    return [...members].sort((a, b) => {
        const at = a.isTapped ? 1 : 0;
        const bt = b.isTapped ? 1 : 0;
        if (at !== bt) return at - bt; // untapped (0) before tapped (1)
        return (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0);
    });
}

/** Whether a battlefield renders every permanent as its own singleton
 *  (`groupBattlefield`'s `disableStacking`). Two independent causes, either
 *  sufficient (issue #7429): the viewer's `"separate"` board preference, held
 *  permanently, or a FORCED un-stack — a divide-as-you-choose (CR 601.2d) or
 *  per-instance selection active on this board — which applies in both modes
 *  alike. */
export function isStackingDisabled(
    grouping: BattlefieldGrouping,
    forcedUnstack: boolean
): boolean {
    return grouping === "separate" || forcedUnstack;
}

/**
 * Group a player's battlefield permanents into ordered singleton / permanent-
 * stack groups.
 *
 * @param permanents       the player's permanents, in the input/layout order
 *                         the battlefield already uses. Attachments (auras /
 *                         equipment) that fold into a host slot should NOT be
 *                         passed here — they are carried by their host. Any that
 *                         are passed (`attachedTo` set) are ejected to
 *                         singletons by the altered predicate regardless.
 * @param attachmentsByHost the host→attachments map the battlefield already
 *                         computes (`attachedAurasByHost`). Only its KEY SET is
 *                         read, to mark hosts as altered. Values are ignored.
 * @returns groups in stable order (by each group's first input member), each
 *          carrying its ordered members. Pure — does not mutate inputs.
 */
export function groupBattlefield(
    permanents: ReadonlyArray<CardInstance>,
    attachmentsByHost: ReadonlyMap<string, ReadonlyArray<CardInstance>>,
    /** When true, every permanent renders as its OWN singleton — no fanning.
     *  Used during a divide-as-you-choose selection (CR 601.2d): identical
     *  permanents un-stack so each instance is individually dialable via its
     *  on-card stepper without fighting the fan overlap. */
    disableStacking = false,
    /** Instance ids forced into singletons even though they are clean and
     *  stackable. Used for permanents that JUST arrived on the battlefield:
     *  joining a fan immediately would absorb their shared-layout element into
     *  the group's (keyed by the old lead's id) and kill the cross-zone flight
     *  mid-animation — they render standalone for the arrival window, then
     *  merge into the fan. Presentation-only; grouping logic is unchanged. */
    deferStackIds?: ReadonlySet<string>,
    /** Issue #9500 — an extra identity segment per permanent —
     *  the attack destination of a declared attacker (CR 508.1b). Two
     *  identical creatures attacking different targets are no longer
     *  interchangeable, so they leave the fan; the creature choosing its
     *  target right now gets a unique segment so it always stands alone. */
    extraKeyOf?: (card: CardInstance) => string | undefined
): PermanentGroup[] {
    if (disableStacking) {
        return permanents.map((card) => ({
            key: card.id,
            isStack: false,
            members: [card],
        }));
    }
    const hostIds = new Set(attachmentsByHost.keys());

    // Stable input-position map for deterministic member + group ordering.
    const order = new Map<string, number>();
    permanents.forEach((c, i) => order.set(c.id, i));

    // Bucket clean permanents by identity key; altered permanents become their
    // own singleton group immediately (preserving input order via `entries`).
    type Entry =
        | { kind: "singleton"; card: CardInstance; pos: number }
        | { kind: "stack"; key: string; members: CardInstance[]; pos: number };
    const entries: Entry[] = [];
    const stackByKey = new Map<string, Extract<Entry, { kind: "stack" }>>();

    permanents.forEach((card, i) => {
        if (isAltered(card, hostIds) || deferStackIds?.has(card.id)) {
            entries.push({ kind: "singleton", card, pos: i });
            return;
        }
        const extra = extraKeyOf?.(card);
        const key = extra ? `${identityKey(card)}|${extra}` : identityKey(card);
        const existing = stackByKey.get(key);
        if (existing) {
            existing.members.push(card);
        } else {
            const entry: Extract<Entry, { kind: "stack" }> = {
                kind: "stack",
                key,
                members: [card],
                pos: i,
            };
            stackByKey.set(key, entry);
            entries.push(entry);
        }
    });

    // Group order is stable relative to input: each entry's `pos` is the index
    // of its first member, and `entries` is already built in that order.
    return entries.map((entry) => {
        if (entry.kind === "singleton") {
            return {
                key: entry.card.id,
                isStack: false,
                members: [entry.card],
            };
        }
        const members = orderMembers(entry.members, order);
        return {
            key: members[0].id,
            isStack: members.length > 1,
            members,
            stackKey: entry.key,
        };
    });
}

/** Issue #9500 — the attack-declaration segment of a permanent's grouping
 *  identity (`groupBattlefield`'s `extraKeyOf`). CR 508.1b: each attacker is
 *  announced against one player or planeswalker, so identical attackers
 *  with different destinations are no longer interchangeable. The creature
 *  choosing its destination right now is always alone; creatures still
 *  awaiting one group together; a non-attacker adds nothing. */
export function attackGroupingKey(
    cardId: string,
    combat: Pick<Combat, "attackerIds" | "attackTargets"> | undefined,
    choosingId: string | undefined,
    undecided: ReadonlySet<string>
): string | undefined {
    if (cardId === choosingId) return `atk:choosing:${cardId}`;
    if (undecided.has(cardId)) return "atk:undecided";
    if (!combat?.attackerIds.includes(cardId)) return undefined;
    return `atk:${combat.attackTargets?.[cardId] ?? "player"}`;
}

/** Issue #11665 — view-only arrangement of a creature row while blocks stand
 *  (CR 509 declare blockers through CR 510 combat damage): each blocker is
 *  pulled to the slot facing the attacker it blocks in the OPPOSING row, so a
 *  block reads as facing pairs instead of crossed arrows. Several blockers on
 *  one attacker sit side by side; a creature blocking several attackers sits
 *  in front of the FIRST one it was assigned to. Non-blockers keep their
 *  relative order; every group stays in the row (no size or height change).
 *  Pure: inputs are never mutated; nothing here is sent anywhere.
 *
 *  Works on GROUPED rows (what is drawn: a fan is one slot). Both rows are
 *  centred, so an attacker at slot `a` of `k` faces slot `a - (k-1)/2 +
 *  (m-1)/2` of an `m`-slot row. `*Extra` count slots drawn after the groups
 *  (phased-out permanents) that shift the centring.
 *
 *  @returns `ownGroups` (same reference) when nothing moves */
export function arrangeBlockersFacingAttackers(
    ownGroups: ReadonlyArray<PermanentGroup>,
    opposingGroups: ReadonlyArray<PermanentGroup>,
    blockerAssignments: Readonly<Record<string, string[]>> | undefined,
    ownExtra = 0,
    opposingExtra = 0
): PermanentGroup[] {
    if (!blockerAssignments) return ownGroups as PermanentGroup[];
    const slotOfCard = new Map<string, number>();
    opposingGroups.forEach((g, i) =>
        g.members.forEach((c) => slotOfCard.set(c.id, i))
    );
    const k = opposingGroups.length + opposingExtra;
    const m = ownGroups.length + ownExtra;
    const targets: { group: PermanentGroup; slot: number; at: number }[] = [];
    const movers = new Set<PermanentGroup>();
    ownGroups.forEach((group, at) => {
        // A blocker is always a singleton (`isAltered`: isBlocking).
        const slots = (blockerAssignments[group.members[0].id] ?? [])
            .map((a) => slotOfCard.get(a))
            .filter((p): p is number => p !== undefined);
        if (group.isStack || slots.length === 0) return;
        targets.push({ group, slot: slots[0], at });
        movers.add(group);
    });
    if (targets.length === 0) return ownGroups as PermanentGroup[];
    targets.sort((a, b) => a.slot - b.slot || a.at - b.at);
    // Blockers of one attacker form a cluster centred on that attacker.
    const desired = new Map<PermanentGroup, number>();
    for (let i = 0; i < targets.length; ) {
        let j = i;
        while (j < targets.length && targets[j].slot === targets[i].slot) j++;
        const centre = targets[i].slot - (k - 1) / 2 + (m - 1) / 2;
        const start = Math.round(centre - (j - i - 1) / 2);
        for (let q = i; q < j; q++)
            desired.set(targets[q].group, start + q - i);
        i = j;
    }
    const n = ownGroups.length;
    const result: (PermanentGroup | undefined)[] = new Array(n).fill(undefined);
    let floor = 0;
    targets.forEach((t, i) => {
        const left = targets.length - i - 1;
        const pos = Math.min(
            Math.max(desired.get(t.group) ?? 0, floor),
            n - 1 - left
        );
        result[pos] = t.group;
        floor = pos + 1;
    });
    const rest = ownGroups.filter((g) => !movers.has(g));
    let r = 0;
    return result.map((g) => g ?? rest[r++]);
}
