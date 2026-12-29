import { useAttackSequence } from "~/hooks/useAttackSequence";
import { useMemo } from "react";
import type { CardInstance, Player } from "~/types/game";
import { useGameContext } from "~/hooks/useGameContext";
import { useBattlefieldInteractionHook } from "~/hooks/useBattlefieldInteractionContext";
import { useIsPortrait } from "~/hooks/useIsPortrait";
import { displayCardId, isCreature, isLand } from "~/lib/card-utils";
import { tryGetDefinition } from "@convex/cards";
import {
    bandedRowsLayout,
    densityTier,
    stackFootprintWidth,
    RIGHT_GUTTER,
} from "~/lib/board-layout";
import type { LandscapeCardMetrics } from "~/lib/landscape-board-bands";
import {
    arrangeBlockersFacingAttackers,
    attackGroupingKey,
    groupBattlefield,
    isStackingDisabled,
} from "~/lib/battlefield-stacks";
import { useBattlefieldGrouping } from "~/hooks/useBattlefieldGrouping";
import { attachmentHostName, attachmentLabel } from "~/lib/attachment";
import { combatSlotZIndex } from "~/lib/combat-slot-z-index";
import { toLayerState } from "~/lib/effective-stats";
import SpatialZone, { type SpatialItem } from "./spatial-zone";
import BoardBattlefieldCard from "./board-battlefield-card";
import type { CardVisualState } from "~/types/battlefield";
import BattlefieldStack from "./battlefield-stack";
import CombatPanels from "./combat-panels";
import AttachedCardsCluster from "./attached-cards-cluster";
import AttachedHost from "./attached-prototype/attached-host";
import { useAttProtoVariant } from "./attached-prototype/att-proto-store";
import type { AttachedRow } from "./attached-prototype/att-proto-types";

/** Two battlefield rows: creatures hold the combat line in FRONT (toward the
 *  midline), and everything noncreature — lands plus other permanents (artifacts
 *  / enchantments / planeswalkers) — sits in the BACK row as two blocks: lands
 *  flush-left, other noncreatures flush-right. Both rows live in ONE full-height
 *  zone (no `overflow-hidden` sub-bands that would clip tall cards): {@link
 *  bandedRowsLayout} caps each row's scale to its height slice. `centerYFrac` is
 *  the VIEWER orientation (creatures nearest the top/midline); `SpatialZone`'s
 *  `mirror` flips it for the opponent so both players' creatures sit nearest the
 *  midline. */
const NO_ATTACHMENTS: CardInstance[] = [];
const CREATURES_CENTER_Y_FRAC = 0.28;
const BACK_CENTER_Y_FRAC = 0.74;
export type BandKey = "creatures" | "back";

/** The two classification decisions a battlefield row layout depends on:
 *  which row a permanent belongs to, and — within the back row — whether it
 *  sorts as a land (left block) or another noncreature permanent (right
 *  block). Both read the card's TYPE, which the real GRE board hydrates onto
 *  `CardInstance.types` but a Manual Game (PRD #2162, no `CardDefinition`
 *  hydration by design) cannot — so both halves are one injectable parameter,
 *  not one: a Manual battlefield needs its own answer to each. */
export type BattlefieldRowClassifier = {
    bandOf: (card: CardInstance) => BandKey;
    backRowRank: (card: CardInstance) => number;
};

/** Neutral visual state for a phased-out permanent (CR 702.26): no state ring,
 *  no tap-target highlight, not interactive — `BoardBattlefieldCard` reads
 *  `phased` for its dim/inert treatment. */
const INERT_VISUAL: CardVisualState = {
    interactive: false,
    enabled: true,
    dimmed: false,
    combatOffset: "",
    ringClass: "",
};

type BoardBattlefieldProps = {
    player: Player;
    /** Mirror the opponent's side to the top half. */
    mirror?: boolean;
    /** Landscape-compact (#1768): the ONE shared card footprint (and its tighter
     *  row padding) the whole board lays out with — the hand zone is handed the
     *  identical numbers, which is what makes a hand card the same size as a
     *  permanent. Its presence also means the right CONTROL COLUMN is a docked
     *  strip rather than the desktop pod, so the reserved {@link RIGHT_GUTTER}
     *  drops to 0 and the band's own right inset (published by the landscape
     *  budget) does the clearing instead. Omitted ⇒ desktop/portrait, unchanged. */
    compact?: LandscapeCardMetrics;
    /** Which row a permanent lands in, and how the back row sub-orders —
     *  injectable so a non-GRE board (the Manual Game, PRD #2162; not wired by
     *  this component) can classify off its own data instead of a hydrated
     *  `CardDefinition`. Omitted ⇒ {@link DEFAULT_ROW_CLASSIFIER}, byte-for-byte
     *  today's creature-forward / land-then-other-back split. */
    rowClassifier?: BattlefieldRowClassifier;
    "data-testid"?: string;
};

/** Classify a permanent into its battlefield band. Creature-lands (e.g. Dryad
 *  Arbor, animated lands) sit with the creatures, matching the classic board;
 *  everything else (lands + other noncreature permanents) goes to the back row. */
function bandOf(card: CardInstance): BandKey {
    return isCreature(card) ? "creatures" : "back";
}

/** Order within the back row: lands first, then other noncreature permanents,
 *  so "terre + noncreature" read left-to-right consistently. */
function backRowRank(card: CardInstance): number {
    return isLand(card) ? 0 : 1;
}

/** The classification `BoardBattlefield` uses absent a `rowClassifier` prop —
 *  the real GRE board's classic behaviour, definition-backed via
 *  `isCreature`/`isLand` (`~/lib/card-utils`). */
const DEFAULT_ROW_CLASSIFIER: BattlefieldRowClassifier = {
    bandOf,
    backRowRank,
};

/** One player's battlefield on the spatial board (PRD #249, slice #256).
 *
 *  Owns the per-player board-coupled visual-state AND interaction computation:
 *  it resolves the interaction hook via {@link useBattlefieldInteractionHook}
 *  (the real {@link useBattlefieldInteraction} absent a provider) and calls it
 *  ONCE, unconditionally, right here — and hands each permanent its
 *  {@link CardVisualState} (state rings, tap, marked damage, legal-target
 *  highlight) plus its click handler and click plan to
 *  {@link BoardBattlefieldCard}. The hook's `overlays` node (the activation
 *  dialogs, and a mana choice no card click opened) is mounted here. Isolating the hook CALL in this component (rather than
 *  inside `BoardSurface`'s item builder, which mounts each seat behind its own
 *  `{opponent && …}` / `{me && …}` conditional) keeps the rules-of-hooks
 *  contract clean — the hook runs unconditionally per mounted battlefield
 *  (issue #2166: this is why the context injects the HOOK, never its result).
 *
 *  Cards are split into the {@link BANDS} rows (creatures / others / lands) and
 *  each band is positioned by the shared layout math via its own
 *  {@link SpatialZone}; all bands live in the same `LayoutGroup` so a permanent
 *  that changes band (an animated land, a creature that loses its types) still
 *  FLIP-animates by `slotId` rather than teleporting. Which row a permanent
 *  lands in — and how the back row sub-orders — is itself injectable via
 *  `rowClassifier` (defaulting to {@link DEFAULT_ROW_CLASSIFIER}), for the
 *  same non-GRE-board reason. */
export default function BoardBattlefield({
    player,
    mirror,
    compact,
    rowClassifier = DEFAULT_ROW_CLASSIFIER,
    "data-testid": testId,
}: BoardBattlefieldProps) {
    // Scan every battlefield for cross-controlled auras (CR 303.4). Falls back
    // to this player alone when the context has no roster (minimal test
    // contexts) so own-battlefield auras still resolve and nothing crashes.
    const ctx = useGameContext();
    const attProto = useAttProtoVariant(); // PROTOTYPE
    // Issue #9500 — split a fan whose members attack different
    // targets; the creature choosing its target now stands alone.
    const attackSequence = useAttackSequence();
    const attackCombat = ctx.combat;
    const choosingId = attackSequence.active
        ? attackSequence.currentAttackerId
        : undefined;
    const undecidedKey = attackSequence.undecidedAttackerIds.join(",");
    const attackKeyOf = useMemo(() => {
        const undecided = new Set(undecidedKey ? undecidedKey.split(",") : []);
        return (card: CardInstance) =>
            attackGroupingKey(card.id, attackCombat, choosingId, undecided);
    }, [attackCombat, choosingId, undecidedKey]);
    const allPlayers = useMemo(
        () => (ctx.allPlayers?.length ? ctx.allPlayers : [player]),
        [ctx.allPlayers, player]
    );
    // Built ONCE per battlefield render and handed to every `BoardBattlefieldCard`
    // (issue #2931): each card's P/T badge otherwise calls `effectivePower` AND
    // `effectiveToughness`, which EACH rebuild this same board-wide structure
    // from `allPlayers` — O(N) work per call, twice per creature, so an
    // N-permanent board paid O(N^2) just to display power/toughness. Sharing one
    // build across the row turns that into O(N).
    const layerState = useMemo(
        () =>
            toLayerState(
                allPlayers,
                ctx.emblems,
                ctx.continuousEffects,
                ctx.activePlayerId
            ),
        [allPlayers, ctx.emblems, ctx.continuousEffects, ctx.activePlayerId]
    );
    // CR 601.2d — un-stack identical permanents while a divide-as-you-choose
    // selection is in progress, so each instance is individually dialable.
    const divideActive = ctx.pendingTarget?.divideTotal !== undefined;
    // CR 702.26 — permanents this player controls that are phased out. They stay
    // on the board rendered dimmed/inert (never grouped, never interactive)
    // instead of vanishing while set aside.
    const myPhasedCards = useMemo(
        () =>
            (ctx.phasedOutCards ?? []).filter(
                (c) => c.controllerId === player.id
            ),
        [ctx.phasedOutCards, player.id]
    );
    // Single high seam (#335): on portrait the right control column collapses
    // (pod → bottom bar) so the battlefield reclaims the reserved gutter and
    // uses the full screen width. Same hook the controller reads — the gutter
    // and the pod can never disagree about which layout is live.
    const isPortrait = useIsPortrait();
    // Read WHICH interaction hook to call (provider-supplied, else the real
    // `useBattlefieldInteraction`) and call it right here, unconditionally,
    // exactly where the direct call used to live — see the class doc and
    // `useBattlefieldInteractionContext.ts` for why the hook itself, not its
    // result, is what's injected (issue #2166).
    const useInteraction = useBattlefieldInteractionHook();
    const {
        getVisualState,
        handleClick,
        getActivatable,
        getClickPlan,
        handleActivateAbility,
        isSelectingOnThisBoard,
        overlays,
        clickActsWithAbilities,
        clicksInert,
    } = useInteraction(player);
    // Un-stack identical permanents while a per-instance battlefield SELECTION
    // is active on this board (a `choose-permanents` pick like Frantic Search's
    // untap, or a sacrifice/exile/tap-other cost pick), so each candidate leaves
    // the fan into its own slot and its selection ring is visible — mirrors the
    // divide-as-you-choose un-stack above.
    // Issue #7429 — the viewer's "separate" board preference lays every
    // permanent out on its own, permanently: the same singleton path the two
    // forced un-stacks above take, so those behave identically in both modes.
    const [battlefieldGrouping] = useBattlefieldGrouping();
    const stackingDisabled = isStackingDisabled(
        battlefieldGrouping,
        divideActive || isSelectingOnThisBoard
    );
    // Zone-arrival deferral (flight animation): a permanent that just arrived
    // on this battlefield renders as its OWN singleton for the arrival window
    // even when identical stackable neighbours exist — joining the fan now
    // would unmount its shared-layout element (the group's layoutId is the old
    // lead's id) and cut the cross-zone flight short. After the window the
    // arrivals set empties and it merges into the fan normally.
    const recentArrivals = ctx.recentArrivals;
    const arrivalDeferIds = useMemo(() => {
        if (!recentArrivals || recentArrivals.size === 0) return undefined;
        const onBattlefield = new Set<string>();
        for (const c of player.battlefield) {
            if (recentArrivals.has(c.id)) onBattlefield.add(c.id);
        }
        return onBattlefield.size > 0 ? onBattlefield : undefined;
    }, [recentArrivals, player.battlefield]);

    // Every permanent on either battlefield, by id — the "does this attachment's
    // host still exist?" oracle. An attachment whose host exists folds into that
    // host's cluster; an orphan (host gone / `attachedTo` unset) keeps its own
    // slot so it never vanishes.
    const hostExistsAnywhere = useMemo(() => {
        const ids = new Set<string>();
        for (const p of allPlayers)
            for (const c of p.battlefield) ids.add(c.id);
        return ids;
    }, [allPlayers]);

    // Attached auras (CR 303.4) are NOT placed as their own slot in the row —
    // they ride ON their host, overlapping up-and-left, exactly as the classic
    // board renders them. The aura's controller may differ from the host's, so
    // the map is built from EVERY battlefield, keyed by host id.
    //
    // Keyed by the DIRECT host, never the root of the chain: with "enchant
    // enchantment" (Power Leak on Holy Strength on a bear) the middle link is
    // itself attached, so `renderHostWithAuras` recurses and each Aura is drawn
    // on the object it actually enchants. Flattening the chain onto the root
    // creature would render Power Leak as if it enchanted the bear — visually
    // wrong (and it reads that way in the pile dialog title too).
    const attachedAurasByHost = useMemo(() => {
        const map = new Map<string, CardInstance[]>();
        for (const p of allPlayers) {
            for (const c of p.battlefield) {
                if (!c.attachedTo) continue;
                const bucket = map.get(c.attachedTo);
                if (bucket) bucket.push(c);
                else map.set(c.attachedTo, [c]);
            }
        }
        return map;
    }, [allPlayers]);

    // Hosts on this side that hold one or more cards in exile (Parallax Wave /
    // Banishing Light — projected `exiledByPermanentId`). Those cards render as
    // a corner peek-stack on the host (`board-battlefield-card.tsx`), so the
    // host — like an aura host — must be lifted above its neighbours.
    const hostsHoldingExile = useMemo(() => {
        const ids = new Set<string>();
        const hostsOnThisSide = new Set(player.battlefield.map((c) => c.id));
        for (const p of allPlayers) {
            for (const c of p.exile) {
                if (
                    c.exiledByPermanentId &&
                    hostsOnThisSide.has(c.exiledByPermanentId)
                )
                    ids.add(c.exiledByPermanentId);
            }
        }
        return ids;
    }, [player.battlefield, allPlayers]);

    // A host carrying attached satellites (auras or exile-held cards) has an
    // overhanging peek-stack + ×N badge that must paint OVER neighbouring cards,
    // so its slot rides at a raised resting z (below the drag lift's 50).
    const hostHasAttachments = (cardId: string) =>
        attachedAurasByHost.has(cardId) || hostsHoldingExile.has(cardId);

    function renderCard(card: CardInstance) {
        return (
            <BoardBattlefieldCard
                card={card}
                vs={getVisualState(card)}
                // Issue #3616 — no handler while the viewer owes no input, so
                // the permanent carries no pointer cursor either.
                onClick={clicksInert ? undefined : () => handleClick(card)}
                activatableAbilities={getActivatable(card)}
                clickPlan={() => getClickPlan(card)}
                onActivateAbility={(abilityId, keepPriority, option) =>
                    handleActivateAbility(
                        card.id,
                        abilityId,
                        keepPriority,
                        option
                    )
                }
                clickActsWithAbilities={clickActsWithAbilities}
                compactCardHeight={compact?.cardHeight}
                layerState={layerState}
            />
        );
    }

    // CR 702.26 — a phased-out permanent renders dimmed and fully inert (no
    // interaction state, no click, no ability menu). It uses a neutral visual
    // state so `BoardBattlefieldCard` skips every combat/target overlay.
    function renderPhasedCard(card: CardInstance): SpatialItem {
        return {
            key: `phased:${card.id}`,
            // The slot key is prefixed, so the instance id must be declared
            // separately or no arrow can point at this permanent.
            anchorIds: [card.id],
            node: (
                <BoardBattlefieldCard
                    card={card}
                    vs={INERT_VISUAL}
                    phased
                    layerState={layerState}
                />
            ),
        };
    }

    /** Every card-instance id a host slot renders: the host plus its attached
     *  auras / equipment, recursively (CR 303.4 allows an Aura on an Aura, and
     *  `renderHostWithAuras` recurses the same way). They share the host's
     *  placement, so a target arrow to an attachment lands on the cluster —
     *  without this an enchanted permanent's aura had no anchor at all. Depth
     *  is bounded exactly like the renderer so a cyclic `attachedTo` chain
     *  can't spin. */
    function slotAnchorIds(card: CardInstance, depth = 0): string[] {
        const ids = [card.id];
        if (depth >= 4) return ids;
        for (const aura of attachedAurasByHost.get(card.id) ?? []) {
            ids.push(...slotAnchorIds(aura, depth + 1));
        }
        return ids;
    }

    /** Render a single host permanent with its attached auras (CR 303.4) as a
     *  corner peek-stack BEHIND the host ({@link AttachedCardsCluster}): the
     *  front aura sits in the top-left overhang and each further one peeks a
     *  sliver behind it, with a ×N badge and a click-to-open pile dialog showing
     *  every aura. Replaces the old cascade that hid all but the last aura. A
     *  host is always "altered" per `groupBattlefield`, so it only ever appears
     *  as a singleton group.
     *
     *  The peek members render the FULL interactive board card (`renderCard`),
     *  not static art: an attached permanent stays targetable AND keeps its own
     *  activated-ability menu (Lion Sash reconfigure / exile-from-graveyard,
     *  Chromatic Armor) — folding it into inert art dropped those affordances.
     *  The ×N badge still opens the pile dialog for a buried member, whose card
     *  click routes to `handleClick` (targeting a specific aura, e.g.
     *  Disenchant). The host itself stays fully interactive (rendered via
     *  `renderCard` at z-10). */
    // PROTOTYPE — the attachments of a host, chains flattened in order.
    function attachedRows(host: CardInstance, depth = 0): AttachedRow[] {
        if (depth >= 4) return [];
        return (attachedAurasByHost.get(host.id) ?? []).flatMap((card) => [
            {
                card,
                name:
                    tryGetDefinition(displayCardId(card))?.name ?? "permanent",
                depth,
                on: attachmentHostName(card, allPlayers) ?? "permanent",
                ringClass: getVisualState(card).ringClass,
            },
            ...attachedRows(card, depth + 1),
        ]);
    }

    function renderHostWithAuras(
        card: CardInstance,
        depth = 0
    ): React.ReactNode {
        const auras = attachedAurasByHost.get(card.id);
        // CR 303.4 allows an Aura on an Aura (Power Leak enchants Holy
        // Strength, which enchants a creature). Each member is therefore
        // rendered as a host in its own right, carrying its OWN cluster — so
        // the second-level Aura is both visible and visibly attached to the
        // right object. Depth is bounded defensively: a cyclic `attachedTo`
        // chain must never recurse forever.
        if (depth >= 4) return renderCard(card);
        // Issue #1735 review round 2 finding 5 — this used to be its own
        // `tryGetDefinition(displayCardId(card))?.name ?? "permanent"` read
        // (a face-down host stays the CR 708.2 sentinel on `card.card.id` for
        // every viewer, controller included; the pile title is display-only),
        // verbatim identical to `attachmentHostName` (`~/lib/attachment.ts`).
        // `attachmentHostName` takes the ATTACHED card and resolves its
        // host's name, so it is called on one of the auras (every member of
        // `auras` shares this same host by construction) rather than on
        // `card` itself — same result, one fewer copy of the expression.
        const hostName = auras?.length
            ? (attachmentHostName(auras[0], allPlayers) ?? "permanent")
            : "permanent";
        // PROTOTYPE
        if (attProto && attProto !== "0" && depth === 0 && auras?.length) {
            return (
                <AttachedHost
                    variant={attProto}
                    host={card}
                    hostName={hostName}
                    rows={attachedRows(card)}
                    renderCard={renderCard}
                    canAct={(c) =>
                        getActivatable(c).length > 0 ||
                        getVisualState(c).manaActivatable === true
                    }
                    onPileCardClick={handleClick}
                />
            );
        }
        // The tree shape is the SAME with zero and with one attachment (issue
        // #10466): a bare `renderCard(card)` for an unattached host and a
        // wrapper + cluster for an attached one made React remount the host's
        // card — image included — on every attach / detach, which reads as a
        // flicker. An empty cluster renders nothing.
        return (
            <div className="relative w-full h-full">
                <AttachedCardsCluster
                    cards={auras ?? NO_ATTACHMENTS}
                    renderMember={(member) =>
                        renderHostWithAuras(member, depth + 1)
                    }
                    interactiveMembers
                    pileTitle={`Attached to ${hostName}`}
                    pileCaptionFor={(c) => attachmentLabel(c, allPlayers)}
                    onPileCardClick={handleClick}
                    // A nested level renders its members at 100% of their host
                    // box — which is already the satellite size — so an Aura on
                    // an Aura is the SAME size as the Aura it enchants, not a
                    // compounding thumbnail. The overhang is scaled up to match
                    // so the absolute step stays constant at every level.
                    sizePct={depth === 0 ? undefined : 100}
                    outPct={depth === 0 ? undefined : 20}
                />
                {/* Host paints above the peek-stack (which is z-0). */}
                <div className="relative z-10 w-full h-full">
                    {renderCard(card)}
                </div>
            </div>
        );
    }

    /** Turn one grouped band entry — a singleton or a fanned permanent stack
     *  (PRD #621, #623) — into a single laid-out {@link SpatialItem}. A singleton
     *  renders exactly as before (host+auras path included); a stack occupies the
     *  SAME one-card footprint slot and renders its members as a fan via
     *  {@link BattlefieldStack}. */
    function groupToItem(group: {
        key: string;
        isStack: boolean;
        members: CardInstance[];
        stackKey?: string;
    }): SpatialItem {
        if (!group.isStack) {
            const host = group.members[0];
            return {
                key: group.key,
                anchorIds: slotAnchorIds(host),
                node: renderHostWithAuras(host),
                // Lift a host with attached satellites over its neighbours so its
                // corner peek-stack / ×N badge is not hidden behind them; lift a
                // opponent creature in combat over the viewer's row (issue #13210).
                zIndex: combatSlotZIndex(
                    host,
                    hostHasAttachments(host.id),
                    mirror === true
                ),
                arrivalGlow: arrivalDeferIds?.has(group.key) === true,
            };
        }
        // The stack's slot is keyed by the group's IDENTITY (never a member's
        // instance id): members carry their own `layoutId = card.id` so a
        // tap/untap flies a permanent between the untapped/tapped piles (QA).
        return {
            key: `stack:${group.stackKey ?? group.key}`,
            // Every fanned member shares the slot's center: a spell targeting
            // two copies inside one fan (Arc Lightning's divided damage) must
            // still draw an arrow to each.
            anchorIds: group.members.map((m) => m.id),
            node: (
                <BattlefieldStack
                    members={group.members}
                    renderMember={renderCard}
                />
            ),
        };
    }

    // Hosts that get their own slot (auras fold into their host above), grouped
    // into the creature row and the back row, concatenated front-to-back so the
    // layout closure below can place each row. The back row is ordered lands
    // first, then other noncreature permanents — lands cluster left, others
    // right (a two-block split row).
    //
    // No hand-written memo here (issue #10972): the React Compiler memoizes
    // the grouping on what it actually reads. The card nodes below bake in
    // `getVisualState` and the click handler, which read client-only state
    // (the choice buffer, the awaiting-blocker and awaiting-attack-target sets)
    // that never changes `player.battlefield`. A `useMemo` keyed on server
    // state cached those nodes, so a blocker clicked into the awaiting set
    // showed no ring and the attacker click that should have assigned it ran
    // the previous render's handler, which saw no awaiting blocker: a no-op.
    const blocksStanding =
        (ctx.phase === "DECLARE_BLOCKERS" ||
            ctx.phase === "FIRST_STRIKE_DAMAGE" ||
            ctx.phase === "COMBAT_DAMAGE") &&
        Object.keys(attackCombat?.blockerAssignments ?? {}).length > 0;
    // The opposing creature row as it is DRAWN (attachments folded into their
    // host, identical creatures fanned, phased-out ones counted apart).
    const opposingCreatureGroups = blocksStanding
        ? groupBattlefield(
              allPlayers
                  .filter((p) => p.id !== player.id)
                  .flatMap((p) => p.battlefield)
                  .filter(
                      (c) =>
                          !(
                              c.attachedTo &&
                              hostExistsAnywhere.has(c.attachedTo)
                          ) && rowClassifier.bandOf(c) === "creatures"
                  ),
              attachedAurasByHost,
              stackingDisabled,
              undefined,
              attackKeyOf
          )
        : [];
    const opposingPhasedCreatures = blocksStanding
        ? (ctx.phasedOutCards ?? []).filter(
              (c) =>
                  c.controllerId !== player.id &&
                  rowClassifier.bandOf(c) === "creatures"
          ).length
        : 0;
    const {
        creatureGroups,
        landGroups,
        otherGroups,
        phasedCreatures,
        phasedLands,
        phasedOthers,
        creatureWidths,
        landWidths,
        otherWidths,
    } = (() => {
        const creatures: CardInstance[] = [];
        const lands: CardInstance[] = [];
        const others: CardInstance[] = [];
        for (const card of player.battlefield) {
            if (card.attachedTo && hostExistsAnywhere.has(card.attachedTo)) {
                continue;
            }
            if (rowClassifier.bandOf(card) === "creatures")
                creatures.push(card);
            else if (rowClassifier.backRowRank(card) === 0) lands.push(card);
            else others.push(card);
        }
        // Collapse identical, interchangeable permanents into fanned
        // permanent stacks BEFORE layout (PRD #621, #623). Group each band
        // independently so a stack never spans the creature/back-row split;
        // each resulting group (singleton OR stack) takes exactly one layout
        // slot. CR 601.2d — while a divide-as-you-choose selection is active
        // (Pyrokinesis), un-stack so every identical instance gets its own slot
        // and its own on-card damage stepper.
        const baseCreatureGroups = groupBattlefield(
            creatures,
            attachedAurasByHost,
            stackingDisabled,
            arrivalDeferIds,
            attackKeyOf
        );
        // Issue #11665 — while blocks stand (declare blockers through combat
        // damage) each blocker faces its attacker; view-only reorder of the
        // GROUPED rows (what is drawn), so fans count as one slot.
        const creatureGroups = blocksStanding
            ? arrangeBlockersFacingAttackers(
                  baseCreatureGroups,
                  opposingCreatureGroups,
                  attackCombat?.blockerAssignments,
                  myPhasedCards.filter(
                      (c) => rowClassifier.bandOf(c) === "creatures"
                  ).length,
                  opposingPhasedCreatures
              )
            : baseCreatureGroups;
        const landGroups = groupBattlefield(
            lands,
            attachedAurasByHost,
            stackingDisabled,
            arrivalDeferIds
        );
        const otherGroups = groupBattlefield(
            others,
            attachedAurasByHost,
            stackingDisabled,
            arrivalDeferIds
        );
        // A fanned stack is wider than one card, so each group reserves its own
        // footprint width in the row (issue #977) — otherwise a 6-card fan
        // overflows its slot and covers the next permanent's click target. A
        // TAPPED member does NOT widen this reservation (issue #1994, PR #2279
        // review round 2): reserving the rotated footprint in `widths[]` was
        // measured to make the reported occlusion bug WORSE, not better — see
        // the `tapTransform` comment in `board-battlefield-card.tsx` for the
        // full rationale. The rotation is now purely presentational
        // (`pointer-events: none` while tapped), so the row layout stays
        // completely blind to tap state, exactly as it was before #1994.
        const widthsOf = (groups: { members: CardInstance[] }[]) =>
            groups.map((g) =>
                stackFootprintWidth(g.members.length, compact?.cardWidth)
            );
        // CR 702.26 — phased-out permanents join their band as inert singletons
        // (never grouped/stacked), appended AFTER the live groups so they sit at
        // the tail of the row. Each reserves one card's footprint width.
        const phasedCreatures: CardInstance[] = [];
        const phasedLands: CardInstance[] = [];
        const phasedOthers: CardInstance[] = [];
        for (const card of myPhasedCards) {
            if (rowClassifier.bandOf(card) === "creatures")
                phasedCreatures.push(card);
            else if (rowClassifier.backRowRank(card) === 0)
                phasedLands.push(card);
            else phasedOthers.push(card);
        }
        const singleWidths = (cards: CardInstance[]) =>
            cards.map(() => stackFootprintWidth(1, compact?.cardWidth));
        return {
            creatureGroups,
            landGroups,
            otherGroups,
            phasedCreatures,
            phasedLands,
            phasedOthers,
            creatureWidths: [
                ...widthsOf(creatureGroups),
                ...singleWidths(phasedCreatures),
            ],
            landWidths: [...widthsOf(landGroups), ...singleWidths(phasedLands)],
            otherWidths: [
                ...widthsOf(otherGroups),
                ...singleWidths(phasedOthers),
            ],
        };
    })();

    // Order: creatures, then back row = lands (left block) then others (right).
    const creatureItems = [
        ...creatureGroups.map(groupToItem),
        ...phasedCreatures.map(renderPhasedCard),
    ];
    const landItems = [
        ...landGroups.map(groupToItem),
        ...phasedLands.map(renderPhasedCard),
    ];
    const otherItems = [
        ...otherGroups.map(groupToItem),
        ...phasedOthers.map(renderPhasedCard),
    ];
    const orderedItems: SpatialItem[] = [
        ...creatureItems,
        ...landItems,
        ...otherItems,
    ];
    const creatureCount = creatureItems.length;
    const landCount = landItems.length;
    const otherCount = otherItems.length;

    // One full-height zone; the layout stacks the creature row (centered) over
    // the back row (lands flush-left, other noncreatures flush-right) so nothing
    // is clipped vertically (see BANDS doc). Both seats reserve a matching
    // `RIGHT_GUTTER` (#334) so the flush-right back-row block ends before the
    // right control column (opponent piles · stack · pod · viewer piles) and no
    // permanent is hidden under the controller pod. The opponent reserves it for
    // symmetry even though only the viewer side hosts the pod.
    // Card size by crowding (issue #9164): desktop only — portrait and
    // landscape-compact budget their own band heights and stay at base size.
    const tier = densityTier(creatureCount + landCount + otherCount);
    function layout(_count: number, width: number, height: number) {
        return bandedRowsLayout({
            bands: [
                {
                    count: creatureCount,
                    centerYFrac: CREATURES_CENTER_Y_FRAC,
                    widths: creatureWidths,
                },
                {
                    split: { left: landCount, right: otherCount },
                    centerYFrac: BACK_CENTER_Y_FRAC,
                    leftWidths: landWidths,
                    rightWidths: otherWidths,
                },
            ],
            width,
            height,
            cardWidth: compact?.cardWidth,
            cardHeight: compact?.cardHeight,
            bandPad: compact?.bandPad,
            growth:
                isPortrait || compact
                    ? undefined
                    : [tier.creatureGrowth, tier.backGrowth],
            // Portrait drops the gutter to 0 so both rows span the full width;
            // landscape-compact likewise — its band is already inset past the
            // control strip AND the pile column by the landscape budget, so
            // reserving the desktop pod's 224px again would double-charge it.
            // Desktop keeps the reserved control-column gutter.
            rightGutter: isPortrait || compact ? 0 : RIGHT_GUTTER,
        });
    }

    return (
        <>
            <SpatialZone
                items={orderedItems}
                layout={layout}
                mirror={mirror}
                cardWidth={compact?.cardWidth}
                cardHeight={compact?.cardHeight}
                anchorKind="permanent"
                // Attacking creatures lift toward the midline (`-translate-y-8`
                // / `translate-y-8`); without this the card top is clipped by
                // the zone's `overflow-hidden` box. Let lifted cards paint
                // outside the band instead (same fix the hand zone uses, #271).
                overflowVisible
                data-testid={testId}
                className="mx-3"
            />
            {/* Combat declaration / damage modals (#281). The per-card combat
            clicks (toggleAttacker / selectBlocker / assignBlockerTarget) live
            in the hook's handler above; these are the separate, non-click-driven
            band-formation and damage-assignment panels, gated to the right
            combat sub-step — the SAME panels the classic board mounts. */}
            <CombatPanels player={player} />
            {overlays}
        </>
    );
}
