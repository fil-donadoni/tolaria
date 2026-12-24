// The Lowering of the cast-from-zone permissions (ADR 0189): what lets a
// player cast or play a card from a zone other than the hand. Each one adds a
// legal move or prices it, so a rebuild without it offers another candidate
// list; none is inert. `specFromState` lowers them and
// `buildStateFromScenario` seeds them back, every player named by seat and
// every other object by zone reference (a rebuild reassigns the ids).
//
//  - On the card, `ScenarioCard.castPermission`: the grant an effect left on
//    it in exile or in a graveyard (CR 601.3 / 305.1) with its window and cost
//    terms (CR 514.2 / 118.9 / 601.2f / 609.4b / 611.2b), the
//    card's own designations: plot (CR 702.170d), foretell (CR 702.143a),
//    warp (CR 702.185a); and a granted flashback (CR 702.34a). The one-flag
//    knobs stay the shape for exactly what they stage (`exileKnobOf`).
//  - On the permanent, `ScenarioCard.prepared` (CR 723.3a / 723.3b), only
//    where it is not what the card enters as.
//  - On the game, `graveyardPlayPermissionThisTurn` and its uses (CR 601.3,
//    ADR 0093) and `outsideGamePlaysThisTurn` (CR 400.11b).

import { tryGetDefinition } from "../cards";
import {
    EXILE_GRANT_KEYS,
    SCENARIO_CAST_PERMISSION_SEAT_KEYS,
    SCENARIO_CAST_PERMISSION_VALUE_KEYS,
    type ScenarioCard,
    type ScenarioCastPermission,
    type ScenarioCastPermissionValueKey,
    type ScenarioGraveyardPermissionUse,
    type ScenarioGraveyardPlayPermission,
    type ScenarioSpec,
    type ScenarioZoneObjectRef,
} from "../debugScenarioSpec";
import {
    applyEntersPrepared,
    becomePrepared,
    hasPrepareSpell,
    unprepare,
} from "./prepare";
import { cardNameOf } from "./replacementOrder";
import { allocInstanceId } from "./state";
import type { CardInstanceState, GameState, PlayerState } from "./state";

type Seat = "me" | "opp";

/** `UncapturedField`'s shape, restated so this module stays below
 *  `scenarioBuilder.ts`. */
type Uncaptured = { where: string; field: string };

const VALUE_KEYS = Object.keys(
    SCENARIO_CAST_PERMISSION_VALUE_KEYS
) as ScenarioCastPermissionValueKey[];

/** A field that says something: an absent one and a lowered flag do not. */
const carried = (value: unknown): boolean =>
    value !== undefined && value !== false;

/** The one-flag knob that stages exactly the grant `card` holds in its own
 *  owner's exile, if one does. Any other grant (no end, a later end, another
 *  grantee, a cost term) needs the block: a knob would rebuild a different
 *  permission. */
function exileKnobOf(
    state: GameState,
    card: CardInstanceState,
    ownerId: string
): Partial<ScenarioCard> | undefined {
    if (card.castableFromExileBy !== ownerId) return undefined;
    const held = EXILE_GRANT_KEYS.filter((key) => carried(card[key]));
    const only = (...keys: (typeof EXILE_GRANT_KEYS)[number][]): boolean =>
        held.every(
            (key) => key === "castableFromExileBy" || keys.includes(key)
        );
    // CR 716.3d — an Adventured Card: no end, never as an Adventure.
    if (card.castFromExileNotAsAdventure) {
        return only("castFromExileNotAsAdventure")
            ? { adventured: true }
            : undefined;
    }
    // CR 514.2 — "this turn".
    if (
        card.castableFromExileUntilTurn !== state.turn ||
        !only("castableFromExileUntilTurn", "castableFromExileIncludesLand")
    ) {
        return undefined;
    }
    return card.castableFromExileIncludesLand
        ? { castableFromExile: true, castableFromExileIncludesLand: true }
        : { castableFromExile: true };
}

/** Lower the permissions `card` carries onto its `entry` (header). `player` is
 *  the player whose zone it is in, `owner` that player's seat. */
export function lowerCardCastPermission(
    state: GameState,
    player: PlayerState,
    owner: Seat,
    card: CardInstanceState,
    entry: ScenarioCard,
    label: string,
    dropped: string[],
    notCaptured: Uncaptured[]
): void {
    const inExile = entry.zone === "exile";
    const covered = new Set<string>();
    const knob = inExile ? exileKnobOf(state, card, player.id) : undefined;
    if (knob) {
        Object.assign(entry, knob);
        EXILE_GRANT_KEYS.forEach((key) => covered.add(key));
    }
    // CR 702.170d / 702.185a — the knobs stage the turn just before this one.
    if (inExile && card.plottedOnTurn === state.turn - 1) {
        entry.plotted = true;
        covered.add("plottedOnTurn");
    }
    if (inExile && card.warpExiledOnTurn === state.turn - 1) {
        entry.warpExiled = true;
        covered.add("warpExiledOnTurn");
    }

    const block: Record<string, unknown> = {};
    for (let i = 0; i < SCENARIO_CAST_PERMISSION_SEAT_KEYS.length; i++) {
        const key = SCENARIO_CAST_PERMISSION_SEAT_KEYS[i];
        const grantee = card[key];
        if (grantee === undefined || covered.has(key)) continue;
        if (grantee === player.id) block[key] = owner;
        else if (state.players.some((p) => p.id === grantee)) {
            block[key] = owner === "me" ? "opp" : "me";
        } else {
            dropped.push(
                `${label}: its ${key} names no seated player — not lowered`
            );
            notCaptured.push({ where: label, field: key });
        }
    }
    for (let i = 0; i < VALUE_KEYS.length; i++) {
        const key = VALUE_KEYS[i];
        if (covered.has(key) || !carried(card[key])) continue;
        block[key] = structuredClone(card[key]);
    }
    if (Object.keys(block).length > 0) {
        entry.castPermission = block as ScenarioCastPermission;
    }
}

/** Seed `entry`'s permission block onto its placed card, after the knobs: a
 *  block holding an exile grant replaces the one a knob set. */
export function applyCardCastPermission(
    card: CardInstanceState,
    entry: ScenarioCard,
    playerIdOf: (seat: Seat) => string
): void {
    const block = entry.castPermission;
    if (!block) return;
    if (block.castableFromExileBy !== undefined) {
        EXILE_GRANT_KEYS.forEach((key) => delete card[key]);
    }
    for (let i = 0; i < SCENARIO_CAST_PERMISSION_SEAT_KEYS.length; i++) {
        const key = SCENARIO_CAST_PERMISSION_SEAT_KEYS[i];
        const seat = block[key];
        if (seat !== undefined) card[key] = playerIdOf(seat);
    }
    for (let i = 0; i < VALUE_KEYS.length; i++) {
        const key = VALUE_KEYS[i];
        if (!carried(block[key])) continue;
        (card as Record<string, unknown>)[key] = structuredClone(block[key]);
    }
}

/** CR 723.3a — whether the rebuild stages `card` prepared when its entry says
 *  nothing: it has a prepare spell and "enters prepared". */
function entersPrepared(card: CardInstanceState): boolean {
    return (
        hasPrepareSpell(card) &&
        tryGetDefinition((card.card as { id?: string }).id ?? "")
            ?.entersPrepared === true
    );
}

/** CR 723.3a / 723.3b — lower whether `card`, a permanent, is prepared, only
 *  where that is not what it enters as. A designation on a permanent
 *  presenting no prepare spell (turned face down since, CR 708.2) refuses: the
 *  engine's own setter, which the rebuild uses, would not give it. So does one
 *  on a token that became a copy after it was created, whose entry is the
 *  token it was created as. */
export function lowerPrepared(
    card: CardInstanceState,
    entry: ScenarioCard,
    label: string,
    dropped: string[],
    notCaptured: Uncaptured[]
): void {
    const prepared = card.prepared === true;
    const lowersAsAnother = card.isToken && card.copiedFrom !== undefined;
    if (prepared && (lowersAsAnother || !hasPrepareSpell(card))) {
        dropped.push(
            `${label}: prepared, but the permanent its entry rebuilds presents no prepare spell (CR 723.3a) — not lowered`
        );
        notCaptured.push({ where: label, field: "prepared" });
        return;
    }
    if (prepared !== entersPrepared(card)) entry.prepared = prepared;
}

/** CR 723.3a / 723.3c — stage a placed permanent prepared or not: as
 *  `declared` says, else as its card enters. Being prepared makes its exiled
 *  copy, which links to the permanent's final instance id. */
export function seedPrepared(
    state: GameState,
    permanent: CardInstanceState,
    declared: boolean | undefined
): void {
    if (declared === undefined) {
        applyEntersPrepared(state, permanent);
        return;
    }
    // A token's creation has already applied "enters prepared".
    unprepare(state, permanent);
    if (declared && !becomePrepared(state, permanent)) {
        throw new Error(
            `buildStateFromScenario: "${cardNameOf(permanent)}" is declared prepared but presents no prepare spell (CR 723.3a).`
        );
    }
}

/** The engine fields the game-level half lowers, cleared before the seed so a
 *  rebuild onto a live game never inherits that game's permissions. */
export function clearCastPermissions(state: GameState): void {
    state.graveyardPlayPermissionThisTurn = undefined;
    state.graveyardPlayPermissionUsesThisTurn = undefined;
    state.outsideGamePlaysThisTurn = undefined;
}

/** Lower the player-wide permissions into `spec` (header). `refOf` names an
 *  object in its zone: `"absent"` when it is in none, `undefined` when it is
 *  there and cannot be named. */
export function lowerCastPermissions(
    state: GameState,
    spec: ScenarioSpec,
    mySeatId: string,
    refOf: (id: string) => ScenarioZoneObjectRef | undefined | "absent",
    dropped: string[],
    notCaptured: Uncaptured[]
): void {
    const seatOf = (playerId: string): Seat | undefined =>
        state.players.some((p) => p.id === playerId)
            ? playerId === mySeatId
                ? "me"
                : "opp"
            : undefined;
    const refuse = (field: string, why: string): void => {
        dropped.push(`${field}: ${why} — not lowered`);
        notCaptured.push({ where: "game state", field });
    };

    const permissions: ScenarioGraveyardPlayPermission[] = [];
    /** Every lowered permission of each source: a use spends them all. */
    const permissionsOf = new Map<string, number[]>();
    const grants = state.graveyardPlayPermissionThisTurn ?? [];
    for (let i = 0; i < grants.length; i++) {
        const grant = grants[i];
        const player = seatOf(grant.playerId);
        if (!player) {
            refuse(
                "graveyardPlayPermissionThisTurn",
                `a permission of unseated player ${grant.playerId} cannot be expressed`
            );
            continue;
        }
        const source = refOf(grant.sourceId);
        permissionsOf.set(grant.sourceId, [
            ...(permissionsOf.get(grant.sourceId) ?? []),
            permissions.length,
        ]);
        // What `getGraveyardPlayPermissions` reads of a turn-scoped entry;
        // its `grantsOnUse` / `rider` belong to the continuous form.
        permissions.push({
            player,
            ...(source !== undefined && source !== "absent" ? { source } : {}),
            actions: [...grant.actions],
            ...(grant.cardTypes ? { cardTypes: [...grant.cardTypes] } : {}),
            ...(grant.maxManaValue !== undefined
                ? { maxManaValue: grant.maxManaValue }
                : {}),
            ...(grant.oncePerTurn ? { oncePerTurn: true } : {}),
            ...(grant.yourTurnOnly ? { yourTurnOnly: true } : {}),
            ...(grant.additionalCost
                ? { additionalCost: grant.additionalCost }
                : {}),
            ...(grant.entersWithCounter
                ? { entersWithCounter: grant.entersWithCounter }
                : {}),
        });
    }
    if (permissions.length > 0) {
        spec.graveyardPlayPermissionThisTurn = permissions;
    }

    const uses: ScenarioGraveyardPermissionUse[] = [];
    const spent = state.graveyardPlayPermissionUsesThisTurn ?? [];
    for (let i = 0; i < spent.length; i++) {
        const use = spent[i];
        const field = "graveyardPlayPermissionUsesThisTurn";
        const player = seatOf(use.playerId);
        if (!player) {
            refuse(
                field,
                `a use by unseated player ${use.playerId} cannot be expressed`
            );
            continue;
        }
        const source = refOf(use.sourceId);
        const spends = permissionsOf.get(use.sourceId);
        if (source !== undefined && source !== "absent") {
            uses.push({ player, source });
        } else if (spends) {
            spends.forEach((permission) => uses.push({ player, permission }));
        } else if (source === "absent") {
            // CR 400.7 — nothing on the board grants under that id any more,
            // so the use can block nothing.
            dropped.push(
                `${field}: a use of a permission whose source is in no zone the spec names — it can match no permission; not lowered`
            );
        } else {
            refuse(field, "its source is there but has no name to refer to");
        }
    }
    if (uses.length > 0) spec.graveyardPlayPermissionUsesThisTurn = uses;

    const plays: { me?: number; opp?: number } = {};
    Object.entries(state.outsideGamePlaysThisTurn ?? {}).forEach(
        ([playerId, count]) => {
            if (count <= 0) return;
            const seat = seatOf(playerId);
            if (seat) plays[seat] = count;
            else {
                refuse(
                    "outsideGamePlaysThisTurn",
                    `plays of unseated player ${playerId} cannot be expressed`
                );
            }
        }
    );
    if (Object.keys(plays).length > 0) spec.outsideGamePlaysThisTurn = plays;
}

/** Seed the player-wide permissions from `spec` onto the finished board
 *  (header). `resolve` is the id of the rebuilt object a reference names; a
 *  permission with no `source` gets a fresh one, shared with its uses. */
export function seedCastPermissions(
    state: GameState,
    spec: ScenarioSpec,
    playerIdOf: (seat: Seat) => string,
    resolve: (ref: ScenarioZoneObjectRef, what: string) => string
): void {
    const permissions = spec.graveyardPlayPermissionThisTurn ?? [];
    const sourceIds = permissions.map((permission) =>
        permission.source
            ? resolve(permission.source, "graveyardPlayPermissionThisTurn")
            : allocInstanceId(state)
    );
    if (permissions.length > 0) {
        state.graveyardPlayPermissionThisTurn = permissions.map(
            ({ player, source: _source, ...gates }, i) => ({
                ...structuredClone(gates),
                playerId: playerIdOf(player),
                sourceId: sourceIds[i],
            })
        );
    }
    const uses = spec.graveyardPlayPermissionUsesThisTurn ?? [];
    if (uses.length > 0) {
        state.graveyardPlayPermissionUsesThisTurn = uses.map((use, i) => {
            const sourceId = use.source
                ? resolve(use.source, "graveyardPlayPermissionUsesThisTurn")
                : sourceIds[use.permission ?? -1];
            if (sourceId === undefined) {
                throw new Error(
                    `buildStateFromScenario: graveyardPlayPermissionUsesThisTurn[${i}] names no source and no declared permission.`
                );
            }
            return { playerId: playerIdOf(use.player), sourceId };
        });
    }
    const plays = spec.outsideGamePlaysThisTurn;
    if (plays) {
        const seeded: Record<string, number> = {};
        if (plays.me) seeded[playerIdOf("me")] = plays.me;
        if (plays.opp) seeded[playerIdOf("opp")] = plays.opp;
        if (Object.keys(seeded).length > 0) {
            state.outsideGamePlaysThisTurn = seeded;
        }
    }
}
