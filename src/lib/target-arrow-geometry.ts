/**
 * Pure geometry for the spatial board's SVG target arrows (PRD #249, slice
 * #257). Maps a set of board-coordinate anchor points + the current stack to
 * the endpoints (and curved SVG path) of each target arrow.
 *
 * DOM-free and side-effect-free: every function here is a pure mapping from
 * `(stack, anchors)` → arrow specs, unit-testable without a renderer. The anchor
 * points are derived from the SAME shared layout placements that position the
 * cards (`board-layout.ts`, surfaced by the arrow-anchor registry, #251/#257),
 * so the arrows recompute from the single source of truth and never reverse-
 * engineer positions by sampling the moving DOM at an instant.
 */

import type { ArrowKind } from "~/lib/board-arrow-style";
import type { Combat, StackItem } from "~/types/game";

/** A resolved anchor point in board-root coordinates (px). Both endpoints of
 *  every arrow come from this — published by zones from layout placements and by
 *  the player/pile edge anchors. */
export type AnchorPoint = {
    x: number;
    y: number;
};

/** Lookup of every anchor id → its board-coordinate point. Mirrors the
 *  `data-arrow-anchor-*` key space: stack ids, permanent ids, player ids,
 *  graveyard-owner ids. */
export type AnchorMap = {
    /** Stack-item ids (source of every arrow; also `spell` targets). */
    stack: Record<string, AnchorPoint>;
    /** Permanent (battlefield card) instance ids. */
    permanent: Record<string, AnchorPoint>;
    /** Player ids. */
    player: Record<string, AnchorPoint>;
    /** Graveyard owner (player) ids. */
    graveyard: Record<string, AnchorPoint>;
};

/** Highlight node id of a zone pile (issue #9326): a zone-card target's arrow
 *  ends on the pile, so the pile — not the card inside it — is the node that
 *  lights, dims and seeds hover. Namespaced so it never collides with an
 *  instance or player id. */
export function zonePileNodeId(
    zone: "graveyard" | "exile",
    ownerId: string
): string {
    return `${zone}-pile:${ownerId}`;
}

/** One resolved arrow: a stable key, both endpoints, and a precomputed curved
 *  SVG path string connecting them. */
export type TargetArrow = {
    key: string;
    /** `target` gets a 1-hop highlight on hover; `attack` / `block` light their
     *  whole transitive combat cluster ({@link isCombatArrow}). */
    kind: ArrowKind;
    /** Combat arrows: the player who decided it — the attacking player for an
     *  attack (CR 508.1a), the defending player for a block (CR 509.1a). The
     *  arrow's colour is relative to this ({@link arrowPaint}); a target arrow
     *  needs none. It is the source creature's controller even when an effect
     *  lets the attacking player choose the blocks (Melee): the owner's
     *  verdict on issue #11687. */
    deciderId?: string | null;
    /** Source node id (stack item id for targets, blocker permanent id for
     *  combat) — used to resolve hover highlight incidence. */
    fromId: string;
    /** Target node id (target id for targets, attacker permanent id for
     *  combat; the zone pile's {@link zonePileNodeId} for a zone-card
     *  target). */
    toId: string;
    /** Target arrows only: the stack item the arrow belongs to and, for an
     *  ability, its source permanent — the relationship's SOURCE nodes, which
     *  light together whichever of them the arrow starts at (issue #9326: a
     *  zone-card arrow starts at its stack row, yet hovering the ability's
     *  source permanent must still focus it). Absent on manual arrows. */
    stackItemId?: string;
    sourcePermanentId?: string;
    /** Connected-combat-component id; same for every arrow in one combat knot
     *  (banding-aware). `undefined` for `target` arrows. */
    clusterId?: string;
    /** Source (stack item / blocker) center. */
    from: AnchorPoint;
    /** Target center. */
    to: AnchorPoint;
    /** Quadratic-bezier `d` attribute from `from` to `to`. */
    path: string;
};

/** An attack or block arrow: hover lights its whole combat cluster. */
function isCombatArrow(arrow: TargetArrow): boolean {
    return arrow.kind !== "target";
}

/** Empty registry — convenient default before any zone has published. */
export function emptyAnchorMap(): AnchorMap {
    return {
        stack: {},
        permanent: {},
        player: {},
        graveyard: {},
    };
}

/** Resolve one stack target to its anchor point, or `null` if no anchor exists
 *  for it yet (zone not measured, owner unknown, etc.). Exhaustive over the
 *  `StackItem["targets"][n].type` union (CR target categories). */
function resolveTarget(
    target: NonNullable<StackItem["targets"]>[number],
    anchors: AnchorMap
): AnchorPoint | null {
    switch (target.type) {
        case "permanent":
            return anchors.permanent[target.id] ?? null;
        case "player":
            return anchors.player[target.id] ?? null;
        case "spell":
            return anchors.stack[target.id] ?? null;
        case "graveyard-card":
            return target.playerId
                ? (anchors.graveyard[target.playerId] ?? null)
                : null;
        case "hand-card":
            // issue #1101 — `TargetSelection.type` grew a "hand-card" member
            // for `lookDistribute`'s internal `bind` resolution, but it is never a
            // real ANNOUNCED target (CR 601.2c): `selectTarget` /
            // `getLegalTargets` never produce it, so no stack item's
            // `targets[]` ever actually carries one. No anchor to draw an
            // arrow to.
            return null;
        default: {
            // Exhaustiveness guard: a new target type must be handled here.
            const _exhaustive: never = target.type;
            return _exhaustive;
        }
    }
}

/**
 * Where a stack item's target arrows START.
 *
 * A **spell** is the object on the stack, so its arrows leave the stack row.
 * An **ability** is not: its source permanent is still sitting on the
 * battlefield (CR 602.2a / 603.3), and that is the object the player reads the
 * effect as coming from — "Arc Mage is shooting these two things", not "row 2
 * of the stack panel is". So an ability's arrows originate at its source
 * permanent, falling back to the stack row when the source has no anchor (it
 * left the battlefield, or the trigger came from a non-permanent source).
 *
 * An activated ability's stack item is a clone of its source instance, so it
 * carries the source's own id; a triggered ability records it separately in
 * `triggerSourceId` (its stack-item id is synthetic).
 */
function resolveArrowSource(
    item: StackItem,
    anchors: AnchorMap
): { id: string; point: AnchorPoint } | null {
    const isAbility = !!item.abilityId || !!item.triggeredAbilityId;
    if (isAbility) {
        const sourceId = item.triggerSourceId ?? item.id;
        const onBoard = anchors.permanent[sourceId];
        // The node id follows the endpoint, so hovering the source permanent
        // lights the arrows it actually emits.
        if (onBoard) return { id: sourceId, point: onBoard };
    }
    return stackRowSource(item, anchors);
}

/** The stack item's own row (its card image), or `null` while it is not on
 *  screen. */
function stackRowSource(
    item: StackItem,
    anchors: AnchorMap
): { id: string; point: AnchorPoint } | null {
    const point = anchors.stack[item.id];
    return point ? { id: item.id, point } : null;
}

/** The ability's source permanent id (CR 602.2a / 603.3), or undefined for a
 *  spell. See {@link resolveArrowSource}. */
function sourcePermanentOf(item: StackItem): string | undefined {
    const isAbility = !!item.abilityId || !!item.triggeredAbilityId;
    return isAbility ? (item.triggerSourceId ?? item.id) : undefined;
}

/** The node a target arrow ends on: the pile for a zone-card target. */
function targetNodeId(
    target: NonNullable<StackItem["targets"]>[number]
): string {
    return target.type === "graveyard-card" && target.playerId
        ? zonePileNodeId("graveyard", target.playerId)
        : target.id;
}

/**
 * Build the arrow set for the current stack from resolved anchor points.
 *
 * One arrow per `(stack item → target)` pair — every target, not just the
 * last: a divide-as-you-choose spell (Arc Lightning's three) draws one arrow
 * each. A pair is skipped when either endpoint has no anchor yet (the registry
 * hasn't published it), so partially laid-out boards never draw an arrow into
 * the origin. A target that lives in a zone pile (`graveyard-card`) always
 * leaves the stack row, even for an ability whose source is on the
 * battlefield: the row's Targets block names WHICH card in the pile, the arrow
 * says WHERE the pile is (issue #9326). Arrow keys are stable across renders so React reconciles rather
 * than remounts as placements move.
 */
export function buildTargetArrows(
    stack: StackItem[],
    anchors: AnchorMap
): TargetArrow[] {
    const arrows: TargetArrow[] = [];
    for (const item of stack) {
        if (!item.targets || item.targets.length === 0) continue;
        const row = stackRowSource(item, anchors);
        const itemSource = resolveArrowSource(item, anchors);
        const sourcePermanentId = sourcePermanentOf(item);
        // Several slots naming one object share both endpoints: one arrow,
        // else duplicate React keys orphan a node (issue #15263).
        const seen = new Set<string>();
        for (const target of item.targets) {
            const source = target.type === "graveyard-card" ? row : itemSource;
            if (!source) continue;
            const to = resolveTarget(target, anchors);
            if (!to) continue;
            const key = `${item.id}->${target.type}:${target.id}:${
                target.playerId ?? ""
            }`;
            if (seen.has(key)) continue;
            seen.add(key);
            arrows.push({
                key,
                kind: "target",
                fromId: source.id,
                toId: targetNodeId(target),
                stackItemId: item.id,
                ...(sourcePermanentId ? { sourcePermanentId } : {}),
                from: source.point,
                to,
                path: arrowPath(source.point, to),
            });
        }
    }
    return arrows;
}

/**
 * Build the combat arrows for the current combat:
 *
 * - one arrow per `(blocker → attacker)` pair, drawn from the blocker's
 *   anchor to the attacker it blocks (CR 509 — a blocker points at what it
 *   stops). Both endpoints are battlefield permanents, so anchors come from
 *   the `permanent` bucket.
 * - one arrow per declared attacker → its attack target (CR 508.1a): the
 *   planeswalker named in `combat.attackTargets`, or the DEFENDING player's
 *   nameplate anchor (`defenderId`) when no planeswalker is chosen. This is
 *   the QA ask: while attack targets can still be chosen, every directed
 *   attacker shows where it is going — and it stays up through blocks/damage
 *   so the defender reads who is attacked at a glance.
 *
 * Each arrow carries a `clusterId`: the id of its connected combat component
 * (union-find over the block graph, with banded attackers unioned via
 * `combat.bands`). Hovering any arrow in a knot highlights the whole knot —
 * the transitive read the spaghetti of a multi-block / banding combat needs.
 * An attack-direction arrow joins its attacker's cluster, so hovering a
 * blocker also lights what the blocked attacker is swinging at.
 */
export function buildCombatArrows(
    combat: Combat | undefined,
    anchors: AnchorMap,
    defenderId?: string | null,
    /** Attackers whose target is still unchosen (CR 508.1b): no attack
     *  arrow until it is. */
    undecidedAttackerIds: readonly string[] = [],
    /** The attacking player — who decided every attack arrow. */
    attackingPlayerId?: string | null
): TargetArrow[] {
    if (!combat) return [];
    const assignments = combat.blockerAssignments ?? {};

    // Union-find over attacker/blocker ids; band members are unioned so a band
    // sharing blockers collapses into one cluster (CR 702.22).
    const parent: Record<string, string> = {};
    const find = (a: string): string => {
        parent[a] ??= a;
        let r = a;
        while (parent[r] !== r) r = parent[r];
        // path-compress
        let c = a;
        while (parent[c] !== r) {
            const n = parent[c];
            parent[c] = r;
            c = n;
        }
        return r;
    };
    const union = (a: string, b: string) => {
        parent[find(a)] = find(b);
    };
    // `blockerAssignments` is keyed by BLOCKER (blocker → the attackers it
    // blocks), the GRE's own shape (`applyBlockerAssignment`).
    for (const [blocker, attackers] of Object.entries(assignments)) {
        find(blocker);
        for (const attacker of attackers) union(blocker, attacker);
    }
    for (const band of combat.bands ?? []) {
        const [first, ...rest] = band.memberIds;
        if (first) for (const m of rest) union(m, first);
    }

    const arrows: TargetArrow[] = [];
    // One arrow per (blocker, attacker) pair, drawn blocker → attacker, so N
    // blockers on one attacker are N distinct arrows converging on it.
    for (const [blocker, attackers] of Object.entries(assignments)) {
        const from = anchors.permanent[blocker];
        if (!from) continue;
        for (const attacker of attackers) {
            const to = anchors.permanent[attacker];
            if (!to) continue;
            arrows.push({
                key: `block:${blocker}->${attacker}`,
                kind: "block",
                deciderId: defenderId,
                fromId: blocker,
                toId: attacker,
                clusterId: find(attacker),
                from,
                to,
                path: arrowPath(from, to),
            });
        }
    }

    // Attack-direction arrows (QA / CR 508.1a): attacker → chosen planeswalker
    // (`combat.attackTargets`), or → the defending player's nameplate anchor.
    // A skipped endpoint (anchor not published yet) skips only that arrow.
    for (const attacker of combat.attackerIds ?? []) {
        if (undecidedAttackerIds.includes(attacker)) continue;
        const from = anchors.permanent[attacker];
        if (!from) continue;
        const pwId = combat.attackTargets?.[attacker];
        const targetId = pwId ?? defenderId;
        if (!targetId) continue;
        const to = pwId ? anchors.permanent[pwId] : anchors.player[targetId];
        if (!to) continue;
        arrows.push({
            key: `attack:${attacker}->${targetId}`,
            kind: "attack",
            deciderId: attackingPlayerId,
            fromId: attacker,
            toId: targetId,
            clusterId: find(attacker),
            from,
            to,
            path: arrowPath(from, to),
        });
    }
    return arrows;
}

/** One manual arrow input (issue #2171): just the two permanent endpoints a
 *  player shift-dragged between — a raw pointer pair, not a pre-built
 *  {@link TargetArrow}, because only the anchor registry inside `BoardArrows`
 *  (published by the shared layout) can resolve an instance id to a board
 *  point. Resolving it here, alongside `buildCombatArrows`, means a manual
 *  arrow tracks a moving/animating card exactly like a target or combat
 *  arrow — no separate geometry path. */
export type ManualArrowPair = {
    key: string;
    fromId: string;
    toId: string;
};

/**
 * Build the arrow set for Manual Mode's player-declared arrows (issue #2171):
 * a flat permanent → permanent pointer pair, resolved the same way combat
 * arrows are — both endpoints looked up in `anchors.permanent`. Kept as
 * `kind: "target"` deliberately: the hover semantics that kind already gets
 * (peer-to-peer, directional, non-transitive — CR has no rule here, this is a
 * player convention) are exactly right for "this card is pointing at that
 * one." A pair with either endpoint unpublished (not on the battlefield /
 * anchor not measured yet) is skipped, same as every other arrow builder.
 */
export function buildManualArrows(
    pairs: ManualArrowPair[],
    anchors: AnchorMap
): TargetArrow[] {
    const arrows: TargetArrow[] = [];
    for (const pair of pairs) {
        const from = anchors.permanent[pair.fromId];
        const to = anchors.permanent[pair.toId];
        if (!from || !to) continue;
        arrows.push({
            key: pair.key,
            kind: "target",
            fromId: pair.fromId,
            toId: pair.toId,
            from,
            to,
            path: arrowPath(from, to),
        });
    }
    return arrows;
}

/** A resolved hover highlight: the lit arrow keys, the lit node ids, and
 *  which relationship shape produced it (`target` drives the focus veil, issue
 *  #9326; a combat knot keeps its plain dimming). */
export type ArrowHighlight = {
    keys: Set<string>;
    nodes: Set<string>;
    focus: "target" | "combat";
};

/** Focus of a lit relationship: a node that is a combat-arrow endpoint makes it
 *  `combat` (plain dimming) even when a target arrow also lights it — the veil's
 *  padded holes cannot draw a lifted attacker, a round seat or the arrows
 *  crossing a lit card whole (issue #13156). */
function focusOf(
    arrows: readonly TargetArrow[],
    nodes: ReadonlySet<string>,
    targetHit: boolean
): "target" | "combat" {
    if (!targetHit) return "combat";
    const inCombat = arrows.some(
        (a) => isCombatArrow(a) && (nodes.has(a.fromId) || nodes.has(a.toId))
    );
    return inCombat ? "combat" : "target";
}

/** All arrows in the combat cluster `clusterId`, with their endpoint nodes. */
function combatCluster(
    arrows: TargetArrow[],
    clusterId: string
): ArrowHighlight {
    const keys = new Set<string>();
    const nodes = new Set<string>();
    for (const a of arrows) {
        if (isCombatArrow(a) && a.clusterId === clusterId) {
            keys.add(a.key);
            nodes.add(a.fromId);
            nodes.add(a.toId);
        }
    }
    return { keys, nodes, focus: "combat" };
}

/** A target arrow's SOURCE nodes: where it starts, plus the stack item and
 *  ability source permanent it belongs to (issue #9326) — they light, and
 *  seed, as one. */
function sourceNodesOf(a: TargetArrow): string[] {
    const ids = [a.fromId];
    if (a.stackItemId) ids.push(a.stackItemId);
    if (a.sourcePermanentId) ids.push(a.sourcePermanentId);
    return ids;
}

/**
 * Resolve which arrows are highlighted when `hovered` is the focused arrow or a
 * hovered board node. Pure so it is unit-testable. Two relationship shapes:
 *
 * - **combat** (transitive cluster): hovering a combat arrow OR any creature in
 *   a combat knot lights the WHOLE banding-aware cluster.
 * - **target / stack** (peer-to-peer, NOT transitive — and **directional**):
 *     - hovering a *target arrow* lights **only that arrow** + its source
 *       nodes + its target — it does not chain to other arrows that share an
 *       endpoint (hover `A→B` ⇒ {A, B, A→B}, even if `C→A` also exists);
 *     - hovering a *node* shows **what that node is involved with in its own
 *       direction**: a node that is a *source* (a stack item with targets, or
 *       an ability's source permanent — {@link sourceNodesOf}) lights only its
 *       **outgoing** arrows (what it targets); any other node (a permanent /
 *       player / zone pile only ever targeted) lights its **incoming** arrows
 *       (what targets it). So with `A→B` (bolt→bears) and `C→A`
 *       (counter→bolt): hover `A` (a source) ⇒ {A, B, A→B} — the counter `C→A`
 *       stays dim; hover `C` ⇒ {A, C, C→A}; hover `B` ⇒ {A, B, A→B}.
 *
 * Returns `null` when nothing is hovered, or when a hovered node has no arrow
 * at all (an unrelated permanent) — so the caller dims nothing and only the
 * card's own preview/tilt reacts.
 */
export function resolveArrowHighlight(
    arrows: TargetArrow[],
    hovered: { key: string } | { nodeId: string } | null
): ArrowHighlight | null {
    if (!hovered) return null;

    if ("key" in hovered) {
        const a = arrows.find((x) => x.key === hovered.key);
        if (!a) return null;
        // Combat arrow → whole cluster; target arrow → just this peer pair.
        if (isCombatArrow(a) && a.clusterId !== undefined) {
            return combatCluster(arrows, a.clusterId);
        }
        return {
            keys: new Set([a.key]),
            nodes: new Set([...sourceNodesOf(a), a.toId]),
            focus: focusOf(
                arrows,
                new Set([...sourceNodesOf(a), a.toId]),
                true
            ),
        };
    }

    const id = hovered.nodeId;
    // CUMULATIVE (issue #9500): a node lights the UNION of every relationship
    // it sits in. The attack graph is many-to-one — hovering a planeswalker
    // or a player lights EVERY creature attacking it (each one's whole
    // banding/blocking cluster), not the first arrow found; hovering one
    // attacker still lights only its own cluster, which ends at its target.
    const keys = new Set<string>();
    const nodes = new Set<string>([id]);
    const clusters = new Set<string>();
    for (const a of arrows) {
        if (!isCombatArrow(a) || a.clusterId === undefined) continue;
        if (a.fromId === id || a.toId === id) clusters.add(a.clusterId);
    }
    for (const c of clusters) {
        const cluster = combatCluster(arrows, c);
        for (const k of cluster.keys) keys.add(k);
        for (const n of cluster.nodes) nodes.add(n);
    }

    // Directional over the target graph. A node that is a source shows its
    // OUTGOING arrows; any other node shows its INCOMING arrows — every one
    // of them, the same many-to-one fan-in as the attack graph above.
    const isSource = arrows.some(
        (a) => a.kind === "target" && sourceNodesOf(a).includes(id)
    );
    let targetHit = false;
    for (const a of arrows) {
        if (a.kind !== "target") continue;
        const hit = isSource ? sourceNodesOf(a).includes(id) : a.toId === id;
        if (hit) {
            targetHit = true;
            keys.add(a.key);
            for (const n of sourceNodesOf(a)) nodes.add(n);
            nodes.add(a.toId);
        }
    }
    if (keys.size === 0) return null;
    return { keys, nodes, focus: focusOf(arrows, nodes, targetHit) };
}

/** Which hover wins (issue #9500). A hovered arrow beats the card under the
 *  pointer only when that card is NOT in any relationship itself — the
 *  arrow then disambiguates a wire crossing an unrelated card. A card that
 *  owns arrows (an attacker, a planeswalker, a player, a stack source) wins:
 *  every arrow into a target converges on its centre, and an attacker's card
 *  is often crossed by its neighbours' arrows, so the arrow would otherwise
 *  hijack the card's own highlight. */
export function pickHoverSeed(
    arrows: readonly TargetArrow[],
    hoveredKey: string | null,
    channelSeed: { key: string } | { nodeId: string } | null
): { key: string } | { nodeId: string } | null {
    if (!hoveredKey) return channelSeed;
    if (channelSeed && "nodeId" in channelSeed) {
        const id = channelSeed.nodeId;
        const involved = arrows.some(
            (a) => a.toId === id || sourceNodesOf(a).includes(id)
        );
        if (involved) return channelSeed;
    }
    return { key: hoveredKey };
}

/** Curvature of the arrow as a fraction of the chord length: the control point
 *  is offset perpendicular to the chord by this × |chord|. Gives the "fluid"
 *  bowed look the leader-line arrows had, recomputed analytically each frame. */
const ARROW_BOW_FRACTION = 0.18;

/**
 * Control point of the arrow's quadratic bezier: the chord midpoint, bowed
 * perpendicular to the chord by {@link ARROW_BOW_FRACTION} × |chord|. `null`
 * for a zero-length chord (drawn as a degenerate straight segment).
 */
function arrowControlPoint(
    from: AnchorPoint,
    to: AnchorPoint
): AnchorPoint | null {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const len = Math.hypot(dx, dy);
    if (len === 0) return null;
    // Perpendicular unit vector (-dy, dx) / len, scaled by the bow distance.
    const bow = len * ARROW_BOW_FRACTION;
    return {
        x: (from.x + to.x) / 2 + (-dy / len) * bow,
        y: (from.y + to.y) / 2 + (dx / len) * bow,
    };
}

/**
 * Quadratic-bezier path from `from` to `to`, bowed perpendicular to the chord
 * so overlapping arrows separate visually. Pure function of the two endpoints —
 * recomputed every time a placement changes, which is what keeps the arrow
 * glued to a continuously-animating card with no DOM sampling.
 */
export function arrowPath(from: AnchorPoint, to: AnchorPoint): string {
    const c = arrowControlPoint(from, to);
    if (!c) {
        return `M ${from.x} ${from.y} L ${to.x} ${to.y}`;
    }
    return `M ${from.x} ${from.y} Q ${c.x} ${c.y} ${to.x} ${to.y}`;
}

/** Hover radius around an arrow's stroke (px): half the width of the old
 *  invisible hit-stroke, so hover reaches as far as it did (issue #5853). */
export const ARROW_HOVER_RADIUS = 9;

/** Segments the bezier is flattened into for the proximity test — enough that
 *  the polyline stays within a fraction of a pixel of the curve at board
 *  scale. */
const ARROW_HIT_SEGMENTS = 24;

function distanceToSegment(p: AnchorPoint, a: AnchorPoint, b: AnchorPoint) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    const t =
        len2 === 0
            ? 0
            : Math.max(
                  0,
                  Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2)
              );
    return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** Shortest distance from `p` to the arrow's drawn curve (same geometry as
 *  {@link arrowPath}). */
export function distanceToArrow(
    arrow: Pick<TargetArrow, "from" | "to">,
    p: AnchorPoint
): number {
    const { from, to } = arrow;
    const c = arrowControlPoint(from, to);
    if (!c) return Math.hypot(p.x - from.x, p.y - from.y);
    let best = Infinity;
    let prev = from;
    for (let i = 1; i <= ARROW_HIT_SEGMENTS; i++) {
        const t = i / ARROW_HIT_SEGMENTS;
        const u = 1 - t;
        const next = {
            x: u * u * from.x + 2 * u * t * c.x + t * t * to.x,
            y: u * u * from.y + 2 * u * t * c.y + t * t * to.y,
        };
        best = Math.min(best, distanceToSegment(p, prev, next));
        prev = next;
    }
    return best;
}

/**
 * Passive hover hit-test (issue #5853): the key of the arrow whose stroke is
 * nearest `p`, if within `radius`; else `null`. Replaces the event-capturing
 * hit-stroke, so arrows never swallow a click on the card beneath them.
 */
export function hitTestArrows(
    arrows: readonly TargetArrow[],
    p: AnchorPoint,
    radius: number = ARROW_HOVER_RADIUS
): string | null {
    let hit: string | null = null;
    let best = radius;
    for (const arrow of arrows) {
        const d = distanceToArrow(arrow, p);
        if (d <= best) {
            best = d;
            hit = arrow.key;
        }
    }
    return hit;
}
