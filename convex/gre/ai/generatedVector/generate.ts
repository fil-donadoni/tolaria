// The feature generator (ADR 0186, Decision 1; issue #10853): a position and
// a seat in, a sparse vector of unit counts out.
//
// Pure: it reads `state`, writes nothing and holds nothing between two calls
// but what it learned about card DEFINITIONS (`profile.ts`), which no position
// can change. The same position and seat give the same vector, in the fixed
// column order of `columns.ts`.
//
// WHAT THE SEAT MAY READ. The vector is the seat's own view of the game, so it
// reads a card's identity only where the wire projection the Brain plays from
// would show it (`projectPublicState` → `projectedToGameState`):
//
//   * the seat's own hand, every battlefield, graveyard and the stack — read;
//   * another player's hand — read only for a card that seat has been SHOWN
//     (`knownTo`, which the state adapter stamps on every opponent hand card
//     whose identity crossed the wire); the rest are counted as `hidden.hand`;
//   * a face-down permanent or spell — counted as hidden, for its controller
//     too: what it is worth face down is a quantity nobody has written;
//   * a library, and exile — counted, never read.
//
// So fed a full-information state — a rebuilt Verdict position, a
// determinized world of the search — the generator still reads no more of the
// opponent's hand than the projection of that state would hand the Brain. The
// cards the search SAMPLES into that hand are not the opponent's cards.
//
// EACH SEAT'S LIST is read by the `need` family (`deckNeeds.ts`), handed in
// as Deck Knowledge: what its cards require and how far the position is from
// it, never what order the library is in. The seat's own list feeds `self`;
// the other seat's, where the level grants it, feeds `opp` — its hand never
// read (ADR 0192, Amendment VI). A side with no list reads zero.
//
// TWO PLAYERS is what the Bot plays; with more, every seat that is not
// `seatId` adds into `opp`.

import { sourceKeyInstanceId } from "../../damageSourceIdentity";
import { tryGetDefinition } from "../../../cards/registry";
import { MECHANICS_REGISTRY } from "../../../cards/mechanicsRegistry";
import {
    type ExpandedCardDefinition,
    CARD_TYPES,
    PLAYER_COUNTER_KINDS,
    colors,
    type PlayerCounterKind,
    type TargetSelection,
} from "../../../cards/types";
import { cloneGameState } from "../../clone";
import {
    POISON_LOSS_COUNTERS,
    isCreature,
    isPlaneswalker,
} from "../../constants";
import { predictCombatOutcome } from "../../dangerClock";
import { declaredBlockOutcome } from "../../evaluate";
import { isGuardedAgainst } from "../../permanentGuard";
import { isFaceDownExile } from "../../faceDown";
import { beginLayer7Pass, getEffectivePT, type Layer7Pass } from "../../layers";
import { checkGameOverSBA } from "../../sba";
import { knowledgeFor, type DeckKnowledgeBySeat } from "../../deckKnowledge";
import type { ManaUnits } from "../../manaAvailability";
import { censusOf, type ManaCensusMemo } from "../../manaCensusMemo";
import {
    unrestrictedFloatingMana,
    type CardInstanceState,
    type GameState,
    type PlayerState,
    type StackItem,
} from "../../state";
import {
    capabilitiesOf,
    capabilityMagnitudeKey,
    capabilityQuantityKeys,
    type DerivedCapabilities,
} from "../capabilities/derive";
import {
    capabilityGoal,
    goalMeetingSide,
    goalNeedingSide,
} from "../../../cards/capabilityRegistry";
import {
    CAPABILITY_ZONES,
    COMBAT_MEASURES,
    COUNT_ZONES,
    LEAVING_CAUSES,
    LEAVING_GRID,
    MANA_POOL_KINDS,
    MANA_UNIT_KINDS,
    NEED_MEASURES,
    OBJECT_STATUSES,
    PERMANENT_COUNTER_CLASSES,
    POINTED_KINDS,
    POINTER_GRIDS,
    READ_ZONES,
    SELF_HARM_MEASURES,
    STATUS_GRID,
    ZONE_GRID,
    columnAt,
    columnLayout,
    type CapabilityZone,
    type CardGrid,
    type LeavingCause,
    type CombatMeasure,
    type ColumnLayout,
    type CountZone,
    type FamilyKey,
    type PermanentCounterClass,
    type PointerGrid,
    type ReadZone,
    type SelfHarmMeasure,
} from "./columns";
import { deckNeedMeasures } from "./deckNeeds";
import {
    certainSelfHarm,
    modeOpCounts,
    profileOf,
    siteOpCounts,
    type AxisCounts,
} from "./profile";
import { vectorOf, type GeneratedVector } from "./vector";

const SELF = 0;
const OPP = 1;

const READ_ZONE_POSITION: Record<ReadZone, number> = {
    hand: READ_ZONES.indexOf("hand"),
    battlefield: READ_ZONES.indexOf("battlefield"),
    graveyard: READ_ZONES.indexOf("graveyard"),
    stack: READ_ZONES.indexOf("stack"),
};

const COUNT_ZONE_POSITION: Record<CountZone, number> = {
    hand: COUNT_ZONES.indexOf("hand"),
    library: COUNT_ZONES.indexOf("library"),
    battlefield: COUNT_ZONES.indexOf("battlefield"),
    graveyard: COUNT_ZONES.indexOf("graveyard"),
    exile: COUNT_ZONES.indexOf("exile"),
    stack: COUNT_ZONES.indexOf("stack"),
};

const CARD_TYPE_POSITION = new Map<string, number>(
    CARD_TYPES.map((type, i) => [type, i])
);

/** Where each player counter is kept on a player — total over the counter
 *  kinds, so a new kind has to say where it lives. */
const PLAYER_COUNTER_READ: Record<
    PlayerCounterKind,
    (player: PlayerState) => number
> = {
    poison: (player) => player.poisonCounters ?? 0,
    energy: (player) => player.energyCounters ?? 0,
    experience: (player) => player.experienceCounters ?? 0,
};

/** The registry rows a declared keyword string can resolve to, in registry
 *  order — the rows of `kind: "keyword-ability"` the engine enforces. */
type KeywordMatcher = {
    readonly id: string;
    readonly name: string;
    readonly binding?: string;
    readonly bindingPattern?: RegExp;
};
let keywordMatchers: KeywordMatcher[] | undefined;
const keywordPositionCache = new Map<string, number>();

/** The `kw` axis position of a keyword string as an instance carries it
 *  (`"flying"`, `"protection from red"`), or −1. The match is the registry's
 *  own (`isNamedMechanic`): the row's name, its literal binding, or its
 *  pattern for a parametrized keyword — so every protection reads as
 *  protection, whatever it is from. */
function keywordPosition(declared: string, layout: ColumnLayout): number {
    const cached = keywordPositionCache.get(declared);
    if (cached !== undefined) return cached;
    keywordMatchers ??= MECHANICS_REGISTRY.filter(
        (row) => row.kind === "keyword-ability" && row.status === "implemented"
    ).map((row) => ({
        id: row.id,
        name: row.name.toLowerCase(),
        binding: row.binding,
        bindingPattern: row.bindingPattern,
    }));
    const lower = declared.toLowerCase();
    let position = -1;
    for (let i = 0; i < keywordMatchers.length; i++) {
        const row = keywordMatchers[i];
        if (
            lower === row.name ||
            row.binding === declared ||
            row.bindingPattern?.test(declared)
        ) {
            position = layout.keywordIndex.get(row.id) ?? -1;
            break;
        }
    }
    keywordPositionCache.set(declared, position);
    return position;
}

/** A weight table laid out over this build's columns, and the two sums a
 *  pricing walk adds into (`pricedGeneratedVector`). */
export type ColumnPricing = {
    /** Weight of each column, by column index. */
    readonly weights: Float64Array;
    /** 0 where the column counts for `self`, 1 for `opp`, by column index. */
    readonly side: Uint8Array;
};

/** One generation's working state. A walk either COLLECTS the counts (the
 *  vector) or PRICES them as it meets them (`pricing` set): the same walk,
 *  the same counts, with no vector built in between. */
type Run = {
    readonly layout: ColumnLayout;
    readonly counts: Map<number, number>;
    readonly memo: ManaCensusMemo | undefined;
    readonly pricing: ColumnPricing | undefined;
    self: number;
    opp: number;
};

function add(run: Run, column: number, by: number): void {
    if (by === 0) return;
    const pricing = run.pricing;
    if (pricing) {
        const worth = pricing.weights[column] * by;
        if (pricing.side[column] === 0) run.self += worth;
        else run.opp += worth;
        return;
    }
    run.counts.set(column, (run.counts.get(column) ?? 0) + by);
}

/** `ops` into an Op family laid out [op, carrier, …rest]: `rest` is the
 *  column's offset inside one (op, carrier) cell — zone and side for the zone
 *  grid, whose and side for a pointer's, the side alone for `mode`. */
function addOps(
    run: Run,
    family: FamilyKey,
    ops: AxisCounts,
    rest: number
): void {
    const { base, strides } = run.layout.families[family];
    // `ops` is keyed by `op * CARRIERS.length + carrier`: that key times the
    // carrier axis's stride is the first column of the pair's cell.
    const carrierStride = strides[1];
    for (let i = 0; i < ops.length; i += 2) {
        add(run, base + ops[i] * carrierStride + rest, ops[i + 1]);
    }
}

/** The offset of (`a`, `b`) on the last two axes of an Op family of `grid`:
 *  every card grid ends on two axes, the last one the side. */
function opCell(run: Run, grid: CardGrid, a: number, b: number): number {
    const { strides } = run.layout.families[grid.op];
    return a * strides[2] + b * strides[3];
}

/** A card the seat cannot read: one count, and nothing of what it is. */
function addHidden(run: Run, grid: CardGrid, a: number, b: number): void {
    add(run, columnAt(run.layout, grid.hidden, a, b), 1);
}

/** What a card's INSTANCE shows: its type line and the keywords it has now.
 *  Both are the engine's derived values — type-changing effects applied
 *  (layer 4), abilities added and removed (layer 6) — so an animated land
 *  is a creature here and a creature that lost flying has none. */
function addCharacteristics(
    run: Run,
    card: CardInstanceState,
    grid: CardGrid,
    zone: number,
    side: number
): void {
    const types = card.types ?? [];
    for (let i = 0; i < types.length; i++) {
        const position = CARD_TYPE_POSITION.get(types[i]);
        if (position !== undefined) {
            add(run, columnAt(run.layout, grid.type, position, zone, side), 1);
        }
    }
    const keywords = card.staticAbilities ?? [];
    for (let i = 0; i < keywords.length; i++) {
        const position = keywordPosition(keywords[i], run.layout);
        if (position >= 0) {
            add(run, columnAt(run.layout, grid.kw, position, zone, side), 1);
        }
    }
}

function definitionOf(card: { card: unknown }): ExpandedCardDefinition | null {
    const id = (card.card as { id?: string } | undefined)?.id;
    return id ? tryGetDefinition(id) : null;
}

/** A readable card: its characteristics, and everything its definition
 *  declares, into `grid` at (`zone`, `side`) — a zone and a side for the zone
 *  grid, whose and side for a pointer's. A card whose definition does not
 *  resolve — the opaque placeholder a hidden slot is rebuilt as — is a hidden
 *  card. */
function addCard(
    run: Run,
    card: CardInstanceState,
    grid: CardGrid,
    zone: number,
    side: number
): void {
    const def = card.faceDown ? null : definitionOf(card);
    if (!def) {
        addHidden(run, grid, zone, side);
        return;
    }
    addCharacteristics(run, card, grid, zone, side);
    const profile = profileOf(def);
    addOps(run, grid.op, profile.ops, opCell(run, grid, zone, side));
    for (let i = 0; i < profile.manaSymbols.length; i += 2) {
        add(
            run,
            columnAt(
                run.layout,
                grid.costMana,
                profile.manaSymbols[i],
                zone,
                side
            ),
            profile.manaSymbols[i + 1]
        );
    }
    add(
        run,
        columnAt(run.layout, grid.costManaValue, zone, side),
        profile.manaValue
    );
    for (let i = 0; i < profile.costLegs.length; i += 2) {
        add(
            run,
            columnAt(
                run.layout,
                grid.costActivation,
                profile.costLegs[i],
                zone,
                side
            ),
            profile.costLegs[i + 1]
        );
    }
}

/** The ability a stack object IS, when it is one whose script the object's
 *  own definition holds — and which carrier it sits on. `undefined` for a
 *  spell, and for an ability whose script lives elsewhere (a delayed
 *  trigger's body, a granted ability's template). */
function stackAbilityOf(
    item: StackItem
): { site: object; carrier: "activated" | "triggered" } | undefined {
    const triggered = item.triggeredAbilityId !== undefined;
    if (!triggered && item.abilityId === undefined) return undefined;
    if (item.faceDown || item.grantedSourceCardId !== undefined) {
        return undefined;
    }
    const def = definitionOf(item);
    const site = triggered
        ? def?.triggeredAbilities?.find((t) => t.id === item.triggeredAbilityId)
        : def?.activatedAbilities?.find((a) => a.id === item.abilityId);
    return site
        ? { site, carrier: triggered ? "triggered" : "activated" }
        : undefined;
}

/** True when a stack object is an ability or a delayed trigger, not a card. */
function isAbilityOnStack(item: StackItem): boolean {
    return (
        item.triggeredAbilityId !== undefined ||
        item.abilityId !== undefined ||
        item.delayedTriggerId !== undefined
    );
}

/** An object on the stack, into `grid` at (`zone`, `side`). A spell is a card
 *  in the stack zone and reads as one. An ABILITY on the stack is not a card:
 *  it contributes the Ops of that one ability and nothing of the permanent it
 *  came from, which is still where it was. An ability whose script lives
 *  elsewhere (a delayed trigger's body, a granted ability's template) is
 *  counted as a stack object only. */
function addStackItem(
    run: Run,
    item: StackItem,
    grid: CardGrid,
    zone: number,
    side: number
): void {
    if (isAbilityOnStack(item)) {
        const ability = stackAbilityOf(item);
        if (!ability) return;
        addOps(
            run,
            grid.op,
            siteOpCounts(ability.site, ability.carrier),
            opCell(run, grid, zone, side)
        );
        return;
    }
    addCard(run, item as unknown as CardInstanceState, grid, zone, side);
}

/** The Ops of the modes CHOSEN for a stack object (CR 700.2): one count per
 *  chosen mode instance, so a mode chosen twice counts twice (CR 700.2d).
 *  Nothing for an object with no chosen mode, or whose modes its own
 *  definition does not hold. */
function addChosenModes(run: Run, item: StackItem, side: number): void {
    const chosen = item.chosenModeIds;
    if (!chosen || chosen.length === 0 || item.faceDown) return;
    let site: object | null | undefined;
    let carrier: "spell" | "activated" | "triggered" = "spell";
    if (isAbilityOnStack(item)) {
        const ability = stackAbilityOf(item);
        site = ability?.site;
        if (ability) carrier = ability.carrier;
    } else {
        site = definitionOf(item);
    }
    const modes = (site as { modes?: readonly { id: string }[] } | null)?.modes;
    if (!modes) return;
    for (let i = 0; i < chosen.length; i++) {
        const mode = modes.find((m) => m.id === chosen[i]);
        if (mode) addOps(run, "mode", modeOpCounts(mode, carrier), side);
    }
}

const POINTED_KIND_POSITION = new Map<string, number>(
    POINTED_KINDS.map((kind, i) => [kind, i])
);

const STATUS_READ: readonly ((card: CardInstanceState) => boolean)[] =
    OBJECT_STATUSES.map((status) => {
        const read: Record<
            (typeof OBJECT_STATUSES)[number],
            (card: CardInstanceState) => boolean
        > = {
            tapped: (card) => card.isTapped === true,
            attacking: (card) => card.isAttacking === true,
            blocking: (card) => card.isBlocking === true,
        };
        return read[status];
    });

/** A permanent once per status it has (tapped, attacking, blocking), read as
 *  the card it is into the status grid (issue #13347). A declaration of
 *  attackers changes nothing else on the board: without this, every
 *  declaration is one vector. */
function addStatuses(run: Run, card: CardInstanceState, side: number): void {
    for (let s = 0; s < STATUS_READ.length; s++) {
        if (STATUS_READ[s](card)) addCard(run, card, STATUS_GRID, s, side);
    }
}

function sideOf(playerId: string, seatId: string): number {
    return playerId === seatId ? SELF : OPP;
}

/** One pointer of `grid`, belonging to side `by`, at the thing `id` names.
 *
 *  `type` is the pointer's own word for what it names (a target's
 *  `TargetSelection.type`); `"source"` is a damage source, looked for
 *  among the permanents and then the objects on the stack — the first two
 *  things a player may choose as one (CR 609.7a). A pointer whose object is
 *  no longer where it was pointed at counts nothing: it points at nothing.
 *
 *  The pointed-at card is read exactly as far as the seat may read it where
 *  it is — a card in another player's hand only if the seat was shown it, a
 *  face-down card not at all. */
function addPointer(
    run: Run,
    state: GameState,
    seatId: string,
    grid: PointerGrid,
    type: TargetSelection["type"] | "source",
    id: string,
    zoneOwnerId: string | undefined,
    by: number
): void {
    const { layout } = run;
    const at = (kind: string, whose: number): void =>
        add(
            run,
            columnAt(
                layout,
                grid.at,
                POINTED_KIND_POSITION.get(kind) as number,
                whose,
                by
            ),
            1
        );
    if (type === "player") {
        for (let p = 0; p < state.players.length; p++) {
            if (state.players[p].id === id) at("player", sideOf(id, seatId));
        }
        return;
    }
    if (type === "permanent" || type === "source") {
        for (let p = 0; p < state.players.length; p++) {
            const player = state.players[p];
            for (let i = 0; i < player.battlefield.length; i++) {
                const card = player.battlefield[i];
                if (card.id !== id) continue;
                const whose = sideOf(player.id, seatId);
                at("battlefield", whose);
                addCard(run, card, grid, whose, by);
                for (let s = 0; s < STATUS_READ.length; s++) {
                    if (STATUS_READ[s](card)) {
                        add(
                            run,
                            columnAt(layout, grid.status, s, whose, by),
                            1
                        );
                    }
                }
                return;
            }
        }
    }
    if (type === "spell" || type === "source") {
        for (let i = 0; i < state.stack.length; i++) {
            const item = state.stack[i];
            if (item.id !== id) continue;
            const whose = sideOf(item.controllerId, seatId);
            at("stack", whose);
            addStackItem(run, item, grid, whose, by);
            return;
        }
        return;
    }
    if (type === "graveyard-card" || type === "hand-card") {
        const zone = type === "graveyard-card" ? "graveyard" : "hand";
        for (let p = 0; p < state.players.length; p++) {
            const player = state.players[p];
            if (zoneOwnerId !== undefined && player.id !== zoneOwnerId) {
                continue;
            }
            const cards = player[zone];
            for (let i = 0; i < cards.length; i++) {
                const card = cards[i];
                if (card.id !== id) continue;
                const whose = sideOf(player.id, seatId);
                at(zone, whose);
                if (
                    zone === "graveyard" ||
                    whose === SELF ||
                    card.knownTo?.includes(seatId) === true
                ) {
                    addCard(run, card, grid, whose, by);
                } else {
                    addHidden(run, grid, whose, by);
                }
                return;
            }
        }
    }
}

/** What a stack object points at: every target it was announced with that
 *  is still a target (CR 115.1). A slot the resolution-time gate found
 *  illegal, and a permanent that left since, are no longer aimed at
 *  (CR 608.2b). */
function addAims(
    run: Run,
    state: GameState,
    seatId: string,
    item: StackItem,
    by: number
): void {
    const targets = item.targets;
    if (!targets) return;
    for (let i = 0; i < targets.length; i++) {
        const target = targets[i];
        if (!target || target.departed) continue;
        if (item.illegalTargetSlots?.includes(i)) continue;
        addPointer(
            run,
            state,
            seatId,
            POINTER_GRIDS.aim,
            target.type,
            target.id,
            target.playerId,
            by
        );
    }
}

/** The sources the damage-prevention effects in force NAME (CR 615.1): the
 *  one a "source of your choice" shield was told to watch, read as the object
 *  it is, for the side of the player it protects. A shield that names no
 *  source — it prevents damage from anything, or from a class of sources —
 *  points at nothing and is not read here. */
function addShields(run: Run, state: GameState, seatId: string): void {
    const grid = POINTER_GRIDS.shield;
    const effects = state.preventionEffects;
    if (effects) {
        for (let i = 0; i < effects.length; i++) {
            addPointer(
                run,
                state,
                seatId,
                grid,
                "source",
                sourceKeyInstanceId(effects[i].sourceInstanceId),
                undefined,
                sideOf(effects[i].playerId, seatId)
            );
        }
    }
    const shields = state.playerDamagePrevention;
    if (shields) {
        for (let i = 0; i < shields.length; i++) {
            const source = shields[i].match.sourceInstanceId;
            if (source === undefined) continue;
            addPointer(
                run,
                state,
                seatId,
                grid,
                "source",
                sourceKeyInstanceId(source),
                undefined,
                sideOf(shields[i].playerId, seatId)
            );
        }
    }
}

/** The class a permanent's counter kind falls in — total over the classes,
 *  so a new class has to say which kinds it takes. */
const COUNTER_CLASS_OF: Record<
    PermanentCounterClass,
    (kind: string) => boolean
> = {
    plusOnePlusOne: (kind) => kind === "+1/+1",
    minusOneMinusOne: (kind) => kind === "-1/-1",
    loyalty: (kind) => kind === "loyalty",
    marker: (kind) =>
        kind !== "+1/+1" && kind !== "-1/-1" && kind !== "loyalty",
};

function counterClassPosition(kind: string): number {
    for (let c = 0; c < PERMANENT_COUNTER_CLASSES.length; c++) {
        if (COUNTER_CLASS_OF[PERMANENT_COUNTER_CLASSES[c]](kind)) return c;
    }
    return -1;
}

/** The counters on one permanent (CR 122.1), under each card type on its
 *  type line: an artifact creature's +1/+1 counter is a counter on an
 *  artifact and a counter on a creature. Counters are public whatever the
 *  permanent's face. */
function addPermanentCounters(
    run: Run,
    card: CardInstanceState,
    side: number
): void {
    const counters = card.counters;
    if (!counters) return;
    const types = card.types ?? [];
    for (const kind in counters) {
        const n = counters[kind];
        if (!(n > 0)) continue;
        const cls = counterClassPosition(kind);
        if (cls < 0) continue;
        for (let i = 0; i < types.length; i++) {
            const position = CARD_TYPE_POSITION.get(types[i]);
            if (position !== undefined) {
                add(
                    run,
                    columnAt(
                        run.layout,
                        "counterPermanent",
                        cls,
                        position,
                        side
                    ),
                    n
                );
            }
        }
    }
}

const RESTRICTED_POOL_POSITION = MANA_POOL_KINDS.indexOf("restricted");

/** What floats in `player`'s pool (CR 106.4). A tagged unit that may be
 *  spent on anything is mana of its type, as the engine's own census reads it
 *  (`unrestrictedFloatingMana`); a unit that may not is counted as
 *  `restricted` only — what it can pay for depends on the cost (CR 106.6). */
function addManaPool(run: Run, player: PlayerState, side: number): void {
    const { layout } = run;
    for (let k = 0; k < colors.length; k++) {
        add(
            run,
            columnAt(layout, "manaPool", k, side),
            player.manaPool[colors[k]] ?? 0
        );
    }
    const tagged = player.restrictedMana;
    if (!tagged || tagged.length === 0) return;
    let all = 0;
    for (let i = 0; i < tagged.length; i++) {
        if (tagged[i].amount > 0) all += tagged[i].amount;
    }
    const free = unrestrictedFloatingMana(player);
    for (let i = 0; i < free.length; i++) {
        const position = colors.indexOf(free[i].color as never);
        if (position >= 0) {
            add(
                run,
                columnAt(layout, "manaPool", position, side),
                free[i].amount
            );
        }
        all -= free[i].amount;
    }
    add(run, columnAt(layout, "manaPool", RESTRICTED_POOL_POSITION, side), all);
}

function addManaUnits(
    run: Run,
    family: "manaNow" | "manaBase",
    units: ManaUnits,
    side: number
): void {
    add(run, columnAt(run.layout, family, 0, side), units.length);
    for (let k = 1; k < MANA_UNIT_KINDS.length; k++) {
        const color = MANA_UNIT_KINDS[k];
        let n = 0;
        for (let i = 0; i < units.length; i++) {
            if (units[i].has(color as never)) n++;
        }
        add(run, columnAt(run.layout, family, k, side), n);
    }
}

const CAPABILITY_ZONE_POSITION: Record<CapabilityZone, number> = {
    hand: CAPABILITY_ZONES.indexOf("hand"),
    library: CAPABILITY_ZONES.indexOf("library"),
    battlefield: CAPABILITY_ZONES.indexOf("battlefield"),
    graveyard: CAPABILITY_ZONES.indexOf("graveyard"),
    exile: CAPABILITY_ZONES.indexOf("exile"),
};

/** The zones whose Capabilities each side is counted on (ADR 0192, Decision
 *  5): the seat's own five; another seat's public three. */
const CAPABILITY_ZONES_READ: readonly (readonly CapabilityZone[])[] = [
    CAPABILITY_ZONES,
    ["battlefield", "graveyard", "exile"],
];

/** The admitted Capabilities of `player`'s cards, by zone (the `cap`
 *  family). A card whose definition does not resolve, or a face-down one, is
 *  counted for nothing: what it enables or pays off is not known to the seat. The seat's
 *  own library is read as the set of cards it holds, never its order — the
 *  state adapter rebuilds it from the seat's own list. */
function addCapabilities(
    run: Run,
    player: PlayerState,
    side: number,
    seatId: string
): void {
    const { layout } = run;
    const index = layout.capabilityIndex;
    if (index.size === 0) return;
    const zones = CAPABILITY_ZONES_READ[side];
    for (let z = 0; z < zones.length; z++) {
        const zone = zones[z];
        const cards = player[zone];
        const position = CAPABILITY_ZONE_POSITION[zone];
        for (let i = 0; i < cards.length; i++) {
            const card = cards[i];
            if (card.faceDown) continue;
            // A card exiled face down is read only by a player allowed to
            // look at it (CR 406.3).
            if (
                zone === "exile" &&
                isFaceDownExile(card) &&
                card.knownTo?.includes(seatId) !== true
            ) {
                continue;
            }
            const def = definitionOf(card);
            if (!def) continue;
            const derived = capabilitiesOf(def);
            // Each goal is counted on its side: what the card meets sits on
            // the side its family is not stated on, what it needs on the
            // other (`goalMeetingSide` / `goalNeedingSide`).
            const roles = [derived.meets, derived.needs] as const;
            for (let r = 0; r < roles.length; r++) {
                const ids = roles[r];
                for (let k = 0; k < ids.length; k++) {
                    const relation =
                        r === 0
                            ? goalMeetingSide(ids[k])
                            : goalNeedingSide(ids[k]);
                    const row = index.get(`${ids[k]}.${relation}`);
                    if (row === undefined) continue;
                    add(
                        run,
                        columnAt(layout, "capability", row, position, side),
                        1
                    );
                    if (r !== 0) continue;
                    addMeetingAmounts(run, derived, k, position, side);
                }
            }
        }
    }
}

/** Adds the amounts the card meets its `k`-th goal with: its magnitude, and
 *  its enabler quantities (`capabilityQuantityKeys`), each under its own
 *  item when that item is admitted. */
function addMeetingAmounts(
    run: Run,
    derived: DerivedCapabilities,
    k: number,
    position: number,
    side: number
): void {
    const { layout } = run;
    const index = layout.capabilityIndex;
    const goal = derived.meets[k];
    const magnitude = derived.magnitudes[k];
    const magnitudeKey =
        magnitude === null ? null : capabilityMagnitudeKey(goal);
    const at = magnitudeKey === null ? undefined : index.get(magnitudeKey);
    if (at !== undefined && magnitude !== null) {
        add(run, columnAt(layout, "capability", at, position, side), magnitude);
    }
    const quantities = derived.quantities[k];
    if (quantities === null) return;
    const keys = capabilityQuantityKeys(goal);
    const family = capabilityGoal(goal)!.family;
    for (let q = 0; q < keys.length; q++) {
        const row = index.get(keys[q]);
        if (row === undefined) continue;
        add(
            run,
            columnAt(layout, "capability", row, position, side),
            quantities[family.quantities[q]]
        );
    }
}

const COMBAT_POSITION = new Map<CombatMeasure, number>(
    COMBAT_MEASURES.map((measure, i) => [measure, i])
);

function addCombatMeasure(
    run: Run,
    measure: CombatMeasure,
    side: number,
    by: number
): void {
    add(
        run,
        columnAt(run.layout, "combat", COMBAT_POSITION.get(measure)!, side),
        by
    );
}

/** The `combat` family (issue #13540): what an attack does, beyond which
 *  cards attack (the status grid's). Each side's attacking creatures and its
 *  potential blockers as the position stands, then the forecast of a
 *  declared attack. The P/T read is the layer system's (CR 613); a
 *  face-down creature reads as the 2/2 everyone sees (CR 708.2a). */
function addCombat(run: Run, state: GameState, seatId: string): void {
    const combat = state.combat;
    let pass: Layer7Pass | undefined;
    for (let i = 0; i < state.players.length; i++) {
        const player = state.players[i];
        const side = sideOf(player.id, seatId);
        const bf = player.battlefield;
        for (let j = 0; j < bf.length; j++) {
            const card = bf[j];
            const attacking = card.isAttacking === true;
            // CR 509.1a — the blockers are chosen among the defending
            // player's untapped creatures. A restriction on blocking (CR
            // 509.1b) is not read here: a creature that can't block counts.
            if (!attacking && (card.isTapped || !isCreature(card))) continue;
            pass ??= beginLayer7Pass(state);
            const pt = getEffectivePT(state, card, { pass });
            // CR 510.1a — a creature with 0 or less power assigns no damage.
            const power = Math.max(0, pt.power);
            const toughness = Math.max(0, pt.toughness);
            if (!attacking) {
                addCombatMeasure(run, "blockers", side, 1);
                addCombatMeasure(run, "blockPower", side, power);
                addCombatMeasure(run, "blockToughness", side, toughness);
                continue;
            }
            addCombatMeasure(run, "attackers", side, 1);
            addCombatMeasure(run, "attackPower", side, power);
            addCombatMeasure(run, "attackToughness", side, toughness);
            // CR 508.1b — the planeswalker it attacks, else the player.
            addCombatMeasure(
                run,
                combat?.attackTargets?.[card.id] === undefined
                    ? "attackAtPlayer"
                    : "attackAtPlaneswalker",
                side,
                1
            );
            if (combat?.exertedIds?.includes(card.id) === true) {
                addCombatMeasure(run, "exerted", side, 1);
            }
            if (combat?.enlists?.some((e) => e.attackerId === card.id)) {
                addCombatMeasure(run, "enlisted", side, 1);
            }
        }
    }
    addCombatForecast(run, state, seatId, pass);
}

/** The forecast of an attack declared and not yet blocked: the window and
 *  the call `declaredCombatDelta` (`evaluate.ts`) prices, without the held
 *  pump it folds in for the attacker's own view — a trick in hand is not on
 *  the board, and the vector reads the board. */
function addCombatForecast(
    run: Run,
    state: GameState,
    seatId: string,
    pass: Layer7Pass | undefined
): void {
    const combat = state.combat;
    if (
        !combat ||
        !combat.confirmed ||
        combat.blockersConfirmed ||
        combat.attackerIds.length === 0
    ) {
        return;
    }
    // CR 508.1 — the active player attacks.
    const attackerId = state.activePlayerId;
    const defender = state.players.find((p) => p.id !== attackerId);
    if (!defender) return;
    const outcome = predictCombatOutcome(
        state,
        attackerId,
        defender.id,
        undefined,
        pass ?? beginLayer7Pass(state)
    );
    const attackerSide = sideOf(attackerId, seatId);
    const defenderSide = sideOf(defender.id, seatId);
    addCombatMeasure(run, "forecastDamage", defenderSide, outcome.faceDamage);
    addCombatMeasure(run, "forecastPoison", defenderSide, outcome.facePoison);
    let loyalty = 0;
    const walkerDamage = Object.values(outcome.walkerDamage);
    for (let i = 0; i < walkerDamage.length; i++) loyalty += walkerDamage[i];
    addCombatMeasure(run, "forecastLoyalty", defenderSide, loyalty);
    addCombatMeasure(
        run,
        "forecastDead",
        attackerSide,
        outcome.deadAttackerIds.length
    );
    addCombatMeasure(
        run,
        "forecastDead",
        defenderSide,
        outcome.deadBlockerIds.length
    );
}

/** The `selfHarm` family (issue #13881): the most life `player`'s own
 *  permanents' step triggers take from it, by damage and by life loss
 *  (`profile.ts`, `selfHarmOf`), and its life after both and after
 *  `onStack`, what its own objects on the stack are sure to take
 *  (`selfHarmOnStack`, issue #13882). A face-down permanent reads nothing, as
 *  it reads no Op. */
function addSelfHarm(
    run: Run,
    player: PlayerState,
    onStack: number,
    side: number
): void {
    let damage = 0;
    let lifeLoss = 0;
    for (let i = 0; i < player.battlefield.length; i++) {
        const card = player.battlefield[i];
        const def = card.faceDown ? null : definitionOf(card);
        if (!def) continue;
        const harm = profileOf(def).selfHarm;
        damage += harm[0];
        lifeLoss += harm[1];
    }
    const { layout } = run;
    add(
        run,
        columnAt(layout, "selfHarm", SELF_HARM_POSITION.damage, side),
        damage
    );
    add(
        run,
        columnAt(layout, "selfHarm", SELF_HARM_POSITION.lifeLoss, side),
        lifeLoss
    );
    add(
        run,
        columnAt(layout, "selfHarm", SELF_HARM_POSITION.lifeLeft, side),
        player.life - damage - lifeLoss - onStack
    );
}

const SELF_HARM_POSITION: Record<SelfHarmMeasure, number> = {
    damage: SELF_HARM_MEASURES.indexOf("damage"),
    lifeLoss: SELF_HARM_MEASURES.indexOf("lifeLoss"),
    lifeLeft: SELF_HARM_MEASURES.indexOf("lifeLeft"),
};

/** The life the objects `player` controls on the stack are sure to take from
 *  it (`certainSelfHarm`). A face-down spell, and an ability whose script its
 *  own definition does not hold, read nothing. */
function selfHarmOnStack(state: GameState, player: PlayerState): number {
    let life = 0;
    for (let i = 0; i < state.stack.length; i++) {
        const item = state.stack[i];
        if (item.controllerId !== player.id || item.faceDown) continue;
        const site = isAbilityOnStack(item)
            ? stackAbilityOf(item)?.site
            : definitionOf(item);
        if (site) life += certainSelfHarm(site);
    }
    return life;
}

/** Issue #13882 — whether `player` has lost the game on this board: the
 *  engine recorded it (a draw is no loss, CR 104.4a); or the player meets a
 *  loss condition the state-based actions have not been asked about yet
 *  (CR 704.5a, 704.5b, 704.5c); or `harm` — what its own objects on the
 *  stack are sure to take (`selfHarmOnStack`) — is its last life: a move's
 *  trigger waits on the stack when the board after the move is read, and the
 *  life total still shows what it had. The engine's own check answers, on a
 *  copy, so an effect that says the player doesn't lose (CR 614.1) is
 *  respected; the copy is made only for a player who meets a condition. Not
 *  read: a shield that would prevent the damage, an answer the player could
 *  still give, life it gains before the loss, and what an opponent's object
 *  on the stack will do to the player. */
function hasLostGameOnBoard(
    state: GameState,
    player: PlayerState,
    harm: number
): boolean {
    const over = state.gameOver;
    if (over) return over.isDraw !== true && over.loserId === player.id;
    if (
        player.life - harm > 0 &&
        player.hasDrawnFromEmpty !== true &&
        (player.poisonCounters ?? 0) < POISON_LOSS_COUNTERS
    ) {
        return false;
    }
    const probe = cloneGameState(state);
    const seat = probe.players.find((p) => p.id === player.id);
    if (!seat) return false;
    seat.life -= harm;
    checkGameOverSBA(probe);
    return probe.gameOver?.loserId === player.id;
}

const LEAVING_POSITION: Record<LeavingCause, number> = {
    combat: LEAVING_CAUSES.indexOf("combat"),
    sba: LEAVING_CAUSES.indexOf("sba"),
};

/** CR 702.12b — an indestructible permanent can't be destroyed: lethal
 *  damage leaves it where it is. */
function isIndestructible(state: GameState, card: CardInstanceState): boolean {
    return (
        card.staticAbilities.includes("indestructible") ||
        isGuardedAgainst(state, card, "indestructible")
    );
}

/** The permanents that will leave the battlefield this turn whatever their
 *  controller does (issue #13933), by id, with the cause
 *  (`LEAVING_CAUSES`). A state-based action already met wins over combat.
 *
 *  Combat: a block already declared, damage not yet dealt — the window
 *  `declaredBlockOutcome` (`evaluate.ts`) reads, and the only one before
 *  combat damage in which blockers are confirmed (CR 509 → 510). Once the
 *  blocks are declared, combat damage is assigned and dealt with no window
 *  between (CR 510.2); the creatures it kills are destroyed (CR 704.5g,
 *  704.5h). Before blocks nothing is settled, and the `combat` family's
 *  forecast reads that. Past blocks it is not read either: after a
 *  first-strike damage step, the regular damage still to come is not
 *  forecast here. */
function leavingThisTurn(state: GameState): Map<string, LeavingCause> {
    const out = new Map<string, LeavingCause>();
    let pass: Layer7Pass | undefined;
    for (let i = 0; i < state.players.length; i++) {
        const bf = state.players[i].battlefield;
        for (let j = 0; j < bf.length; j++) {
            const card = bf[j];
            if (isPlaneswalker(card)) {
                // CR 704.5i — a planeswalker with loyalty 0.
                if (
                    (card.counters?.loyalty ?? 0) <= 0 &&
                    !isGuardedAgainst(state, card, "survivesZeroLoyalty")
                ) {
                    out.set(card.id, "sba");
                    continue;
                }
            }
            if (!isCreature(card)) continue;
            pass ??= beginLayer7Pass(state);
            const toughness = getEffectivePT(state, card, { pass }).toughness;
            // CR 704.5f — toughness 0 or less; regeneration can't replace it.
            if (toughness <= 0) {
                out.set(card.id, "sba");
                continue;
            }
            if (isIndestructible(state, card)) continue;
            // CR 704.5g / 704.5h — lethal damage marked, or deathtouch damage.
            if (
                (card.damageMarked ?? 0) >= toughness ||
                card.dealtDeathtouchDamage === true
            ) {
                out.set(card.id, "sba");
            }
        }
    }
    if (state.phase !== "DECLARE_BLOCKERS") return out;
    const outcome = declaredBlockOutcome(state);
    if (!outcome) return out;
    const dead = [...outcome.deadAttackers, ...outcome.deadBlockers];
    for (let i = 0; i < dead.length; i++) {
        const card = dead[i];
        if (out.has(card.id) || isIndestructible(state, card)) continue;
        out.set(card.id, "combat");
    }
    return out;
}

/** Adds `player`'s columns; returns the mana it can pay with right now. */
function addPlayer(
    run: Run,
    state: GameState,
    player: PlayerState,
    seatId: string,
    leaving: ReadonlyMap<string, LeavingCause>
): ManaUnits {
    const side = player.id === seatId ? SELF : OPP;
    const { layout } = run;

    add(run, columnAt(layout, "life", side), player.life);
    for (let k = 0; k < PLAYER_COUNTER_KINDS.length; k++) {
        add(
            run,
            columnAt(layout, "counter", k, side),
            PLAYER_COUNTER_READ[PLAYER_COUNTER_KINDS[k]](player)
        );
    }

    const zoneSize = (zone: CountZone, n: number): void =>
        add(run, columnAt(layout, "cards", COUNT_ZONE_POSITION[zone], side), n);
    zoneSize("hand", player.hand.length);
    zoneSize("library", player.library.length);
    zoneSize("battlefield", player.battlefield.length);
    zoneSize("graveyard", player.graveyard.length);
    zoneSize("exile", player.exile.length);

    for (let i = 0; i < player.hand.length; i++) {
        const card = player.hand[i];
        // The seat reads its own hand; of another's, only what it was shown.
        if (side === SELF || card.knownTo?.includes(seatId) === true) {
            addCard(run, card, ZONE_GRID, READ_ZONE_POSITION.hand, side);
        } else {
            addHidden(run, ZONE_GRID, READ_ZONE_POSITION.hand, side);
        }
    }
    for (let i = 0; i < player.battlefield.length; i++) {
        const card = player.battlefield[i];
        // Issue #13933 — a permanent leaving this turn anyway is read in the
        // leaving grid in place of the battlefield.
        const cause = leaving.get(card.id);
        if (cause === undefined) {
            addCard(run, card, ZONE_GRID, READ_ZONE_POSITION.battlefield, side);
        } else {
            addCard(run, card, LEAVING_GRID, LEAVING_POSITION[cause], side);
        }
        addPermanentCounters(run, card, side);
        addStatuses(run, card, side);
    }
    const onStack = selfHarmOnStack(state, player);
    addSelfHarm(run, player, onStack, side);
    if (hasLostGameOnBoard(state, player, onStack)) {
        add(run, columnAt(layout, "lostGame", side), 1);
    }
    for (let i = 0; i < player.graveyard.length; i++) {
        addCard(
            run,
            player.graveyard[i],
            ZONE_GRID,
            READ_ZONE_POSITION.graveyard,
            side
        );
    }
    addManaPool(run, player, side);
    addCapabilities(run, player, side, seatId);

    // What a mana source yields is a QUANTITY, and stays the engine's code
    // (ADR 0186, Decision 1): the census the castability gate itself reads.
    const census = censusOf(state, player, run.memo);
    addManaUnits(run, "manaNow", census.now, side);
    addManaUnits(run, "manaBase", census.base, side);
    return census.now;
}

/** The `need` family: `seat`'s list read against the position by
 *  `observerId`, into the side `seat` is to the observer. */
function addNeeds(
    run: Run,
    state: GameState,
    seat: PlayerState,
    list: readonly string[] | undefined,
    now: ManaUnits,
    observerId: string
): void {
    const measures = deckNeedMeasures(state, seat, list, now, observerId);
    const side = seat.id === observerId ? SELF : OPP;
    for (let k = 0; k < NEED_MEASURES.length; k++) {
        add(
            run,
            columnAt(run.layout, "need", k, side),
            measures.get(NEED_MEASURES[k]) ?? 0
        );
    }
}

/**
 * The generated vector of `state`, read for the seat `seatId`.
 *
 * Pure and deterministic. `state` may be the Brain's own (the wire projection
 * through the state adapter) or a full-information one; on either the seat
 * reads only what the projection would show it — see the header.
 *
 * `memo` is the mana census memo of whoever owns the position (an evaluation,
 * a probe): the census is most of what a call costs, and a reader that
 * already took it for this position hands it over instead of paying twice.
 * Same contract as everywhere else — valid only while `state` is not mutated.
 *
 * `deckKnowledge` is what the search knows of each seat's list; the `need`
 * family reads each seat's entry into its side and is zero on a side
 * without one.
 */
export function generatedVector(
    state: GameState,
    seatId: string,
    memo?: ManaCensusMemo,
    deckKnowledge?: DeckKnowledgeBySeat
): GeneratedVector {
    const run: Run = {
        layout: columnLayout(),
        counts: new Map(),
        memo,
        pricing: undefined,
        self: 0,
        opp: 0,
    };
    walk(run, state, seatId, deckKnowledge);
    return vectorOf(run.counts);
}

/** No pricing walk collects a count. */
const NO_COUNTS: Map<number, number> = new Map();

/**
 * The generated vector of `state` for `seatId`, PRICED: the sum of
 * weight × count over the columns counted for `self`, and over those counted
 * for `opp` — `generatedVector` and a dot product, without the vector.
 *
 * It is what an evaluation calls at every leaf, so it allocates nothing per
 * column: each count is multiplied and added as the walk meets it. The sums
 * therefore run in the walk's order, not in column order; the walk is a pure
 * function of the position, so the result is too. With whole-number weights
 * it equals the vector's dot product exactly; with fractional ones the two
 * may differ in the last bits, and this sum is the Evaluation's. Arguments
 * as `generatedVector`'s.
 */
export function pricedGeneratedVector(
    state: GameState,
    seatId: string,
    pricing: ColumnPricing,
    memo?: ManaCensusMemo,
    deckKnowledge?: DeckKnowledgeBySeat
): { self: number; opp: number } {
    const run: Run = {
        layout: columnLayout(),
        counts: NO_COUNTS,
        memo,
        pricing,
        self: 0,
        opp: 0,
    };
    walk(run, state, seatId, deckKnowledge);
    return { self: run.self, opp: run.opp };
}

/** Every count of `state` read for `seatId`, handed to `add`. */
function walk(
    run: Run,
    state: GameState,
    seatId: string,
    deckKnowledge: DeckKnowledgeBySeat | undefined
): void {
    const { layout } = run;
    const leaving = leavingThisTurn(state);

    for (let i = 0; i < state.players.length; i++) {
        const player = state.players[i];
        const now = addPlayer(run, state, player, seatId, leaving);
        addNeeds(
            run,
            state,
            player,
            knowledgeFor(deckKnowledge, player.id),
            now,
            seatId
        );
    }

    for (let i = 0; i < state.stack.length; i++) {
        const item = state.stack[i];
        const side = item.controllerId === seatId ? SELF : OPP;
        add(run, columnAt(layout, "cards", COUNT_ZONE_POSITION.stack, side), 1);
        addStackItem(run, item, ZONE_GRID, READ_ZONE_POSITION.stack, side);
        addChosenModes(run, item, side);
        addAims(run, state, seatId, item, side);
    }
    addShields(run, state, seatId);
    addCombat(run, state, seatId);

    // CR 103.5 — set only while the opening hands are being decided.
    const taken = state.mulligan?.mulligansTaken;
    if (taken) {
        const seat = state.players.findIndex((p) => p.id === seatId);
        add(run, columnAt(layout, "mulligans", SELF), taken[seat] ?? 0);
    }

    const steps = layout.families.step.family.axes[0];
    const step = steps.indexOf(state.phase);
    if (step >= 0) {
        add(
            run,
            columnAt(
                layout,
                "step",
                step,
                state.activePlayerId === seatId ? SELF : OPP
            ),
            1
        );
    }
}
