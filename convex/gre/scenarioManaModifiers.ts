// The Lowering of the effects that change what a spell costs or what mana pays
// for it (ADR 0189): what a resolved effect left behind, which nothing on the
// rebuilt board could re-derive. None is inert — each changes which casts a
// player can afford.
//
// On the game, `spec.manaModifiers`:
//  - CR 601.2f — `spellCostReductionsThisTurn`,
//    `spellCostReductionsUntilNextTurn`;
//  - CR 609.4b / 118.14 — `spellManaSubstitutionGrants`,
//    `manaSubstitutionGrantsThisTurn`;
//  - CR 614.1a / 106.3 — `manaProductionColorThisTurn`,
//    `landManaRidersThisTurn`.
//
// On a battlefield permanent, `ScenarioCard.notedMana` (CR 106.6): the mana a
// battery noted and the one card it may be spent on.
//
// Each key is named after its engine field. A player is a seat and another
// object a zone reference, because a rebuild reassigns both ids. Every reader
// of `notedMana` reads a permanent on the battlefield, and a card returning
// there is reset first (CR 400.7), so one left on a card in another zone says
// nothing and is not lowered.

import type {
    ScenarioManaModifiers,
    ScenarioNotedMana,
    ScenarioSpec,
    ScenarioSpellCostReduction,
    ScenarioZoneObjectRef,
} from "../debugScenarioSpec";
import type { CostReductionAmount } from "../cards/types";
import { filterNamesInstance } from "./scenarioCombatRules";
import type { CardInstanceState, GameState } from "./state";

type Seat = "me" | "opp";
type SeatOf = (playerId: string) => Seat | undefined;
type PlayerIdOf = (seat: Seat) => string;

/** The `GameState` fields lowered into `spec.manaModifiers`, each under its own
 *  name. */
const MANA_MODIFIER_KEYS = [
    "spellCostReductionsThisTurn",
    "spellCostReductionsUntilNextTurn",
    "spellManaSubstitutionGrants",
    "manaSubstitutionGrantsThisTurn",
    "manaProductionColorThisTurn",
    "landManaRidersThisTurn",
] as const satisfies readonly (keyof GameState & keyof ScenarioManaModifiers)[];

const UNSEATED = "names an unseated player";

/** Whether the amount counts permanents by instance id, which the rebuild
 *  reassigns and no spec value could carry. */
const countsInstances = (amount: CostReductionAmount): boolean =>
    "countFilter" in amount && filterNamesInstance(amount.countFilter);

/** One floating reduction with its player by seat, or why it cannot be said
 *  (a string). */
function lowerCostReduction(
    entry: NonNullable<GameState["spellCostReductionsThisTurn"]>[number],
    seatOf: SeatOf
): ScenarioSpellCostReduction | string {
    const player = seatOf(entry.playerId);
    if (!player) return UNSEATED;
    if (countsInstances(entry.costReduction)) {
        return "counts permanents by instance id, which the rebuild reassigns (CR 601.2f)";
    }
    return {
        player,
        costReduction: structuredClone(entry.costReduction),
        ...(entry.filter ? { filter: structuredClone(entry.filter) } : {}),
    };
}

/** A per-player record keyed by seat, values copied; `undefined` when a key
 *  seats nobody. */
function bySeat<T>(
    record: Readonly<Record<string, T>>,
    seatOf: SeatOf
): { me?: T; opp?: T } | undefined {
    const out: { me?: T; opp?: T } = {};
    const entries = Object.entries(record);
    for (let i = 0; i < entries.length; i++) {
        const seat = seatOf(entries[i][0]);
        if (!seat) return undefined;
        out[seat] = structuredClone(entries[i][1]);
    }
    return out;
}

/** The inverse of {@link bySeat}; `undefined` when no seat holds anything. */
function byPlayer<T>(
    record: { me?: T; opp?: T } | undefined,
    playerId: PlayerIdOf
): Record<string, T> | undefined {
    const out: Record<string, T> = {};
    if (record?.me !== undefined) {
        out[playerId("me")] = structuredClone(record.me);
    }
    if (record?.opp !== undefined) {
        out[playerId("opp")] = structuredClone(record.opp);
    }
    return Object.keys(out).length > 0 ? out : undefined;
}

/** Lower the standing cost and mana modifiers into `spec.manaModifiers`,
 *  omitted when none stands. `refuse` reports a field the spec cannot carry,
 *  by name. */
export function lowerManaModifiers(
    state: GameState,
    spec: ScenarioSpec,
    seatOf: SeatOf,
    refuse: (field: string, why: string) => void
): void {
    const out: ScenarioManaModifiers = {};

    const thisTurn = (state.spellCostReductionsThisTurn ?? []).map((entry) =>
        lowerCostReduction(entry, seatOf)
    );
    const unsaid = thisTurn.find((row) => typeof row === "string");
    if (unsaid !== undefined) refuse("spellCostReductionsThisTurn", unsaid);
    else if (thisTurn.length > 0) {
        out.spellCostReductionsThisTurn =
            thisTurn as ScenarioSpellCostReduction[];
    }

    const lasting = (state.spellCostReductionsUntilNextTurn ?? []).map(
        (entry) => {
            const row = lowerCostReduction(entry, seatOf);
            if (typeof row === "string") return row;
            const expiresAtTurnOf = seatOf(entry.expiresAtTurnOf);
            return expiresAtTurnOf ? { ...row, expiresAtTurnOf } : UNSEATED;
        }
    );
    const lastingUnsaid = lasting.find((row) => typeof row === "string");
    if (lastingUnsaid !== undefined) {
        refuse("spellCostReductionsUntilNextTurn", lastingUnsaid);
    } else if (lasting.length > 0) {
        out.spellCostReductionsUntilNextTurn = lasting as NonNullable<
            ScenarioManaModifiers["spellCostReductionsUntilNextTurn"]
        >;
    }

    const lowerRecord = <
        K extends
            | "spellManaSubstitutionGrants"
            | "manaSubstitutionGrantsThisTurn"
            | "manaProductionColorThisTurn",
    >(
        key: K,
        record: ScenarioManaModifiers[K] | undefined
    ) => {
        if (!record) refuse(key, UNSEATED);
        else if (Object.keys(record).length > 0) out[key] = record;
    };
    lowerRecord(
        "spellManaSubstitutionGrants",
        bySeat(state.spellManaSubstitutionGrants ?? {}, seatOf)
    );
    lowerRecord(
        "manaSubstitutionGrantsThisTurn",
        bySeat(state.manaSubstitutionGrantsThisTurn ?? {}, seatOf)
    );
    lowerRecord(
        "manaProductionColorThisTurn",
        bySeat(state.manaProductionColorThisTurn ?? {}, seatOf)
    );

    const riders = state.landManaRidersThisTurn ?? [];
    const seated = (id: string | undefined) =>
        id === undefined || seatOf(id) !== undefined;
    if (!riders.every((r) => seated(r.playerId) && seated(r.controllerId))) {
        refuse("landManaRidersThisTurn", UNSEATED);
    } else if (riders.length > 0) {
        out.landManaRidersThisTurn = riders.map((rider) => ({
            ...(rider.subtype !== undefined ? { subtype: rider.subtype } : {}),
            ...(rider.playerId !== undefined
                ? { player: seatOf(rider.playerId) }
                : {}),
            color: rider.color,
            mode: rider.mode,
            ...(rider.controllerId !== undefined
                ? { controller: seatOf(rider.controllerId) }
                : {}),
        }));
    }

    if (Object.keys(out).length > 0) spec.manaModifiers = out;
}

/** The inverse of {@link lowerManaModifiers}. EVERY field is written, an
 *  omitted one as absent, so a rebuild onto a live game inherits none of that
 *  game's modifiers. */
export function seedManaModifiers(
    state: GameState,
    modifiers: ScenarioManaModifiers | undefined,
    playerId: PlayerIdOf
): void {
    for (let i = 0; i < MANA_MODIFIER_KEYS.length; i++) {
        state[MANA_MODIFIER_KEYS[i]] = undefined;
    }
    if (!modifiers) return;
    const reductionOf = (row: ScenarioSpellCostReduction) => ({
        playerId: playerId(row.player),
        costReduction: structuredClone(row.costReduction),
        ...(row.filter ? { filter: structuredClone(row.filter) } : {}),
    });
    state.spellCostReductionsThisTurn =
        modifiers.spellCostReductionsThisTurn?.map(reductionOf);
    state.spellCostReductionsUntilNextTurn =
        modifiers.spellCostReductionsUntilNextTurn?.map((row) => ({
            ...reductionOf(row),
            expiresAtTurnOf: playerId(row.expiresAtTurnOf),
        }));
    state.spellManaSubstitutionGrants = byPlayer(
        modifiers.spellManaSubstitutionGrants,
        playerId
    );
    state.manaSubstitutionGrantsThisTurn = byPlayer(
        modifiers.manaSubstitutionGrantsThisTurn,
        playerId
    );
    state.manaProductionColorThisTurn = byPlayer(
        modifiers.manaProductionColorThisTurn,
        playerId
    );
    state.landManaRidersThisTurn = modifiers.landManaRidersThisTurn?.map(
        (rider) => ({
            ...(rider.subtype !== undefined ? { subtype: rider.subtype } : {}),
            ...(rider.player ? { playerId: playerId(rider.player) } : {}),
            color: rider.color,
            mode: rider.mode,
            ...(rider.controller
                ? { controllerId: playerId(rider.controller) }
                : {}),
        })
    );
}

/** The mana a battlefield permanent noted, or `undefined` when it noted none.
 *  A card the spec cannot name refuses: without it the mana would come back
 *  spendable on anything (CR 106.6). */
export function lowerNotedMana(
    card: CardInstanceState,
    refOf: (id: string) => ScenarioZoneObjectRef | "nowhere" | "unplaceable",
    refuse: (field: string, why: string) => void
): ScenarioNotedMana | undefined {
    const noted = card.notedMana;
    if (!noted) return undefined;
    const mana = { ...noted.mana };
    if (noted.castableCardId === undefined) return { mana };
    const castableCard = refOf(noted.castableCardId);
    if (typeof castableCard === "string") {
        refuse(
            "notedMana",
            "may be spent only on a card in no zone the spec places (CR 106.6)"
        );
        return undefined;
    }
    return { mana, castableCard };
}

/** One placed permanent whose note is seeded once the whole board is placed:
 *  the card it names can be listed after it. */
export type PendingNotedMana = {
    card: CardInstanceState;
    noted: ScenarioNotedMana;
};

/** The inverse of {@link lowerNotedMana}, on the finished board. */
export function seedNotedMana(
    pending: readonly PendingNotedMana[],
    instanceId: (ref: ScenarioZoneObjectRef, what: string) => string
): void {
    for (let i = 0; i < pending.length; i++) {
        const { card, noted } = pending[i];
        card.notedMana = {
            mana: { ...noted.mana },
            ...(noted.castableCard
                ? {
                      castableCardId: instanceId(
                          noted.castableCard,
                          "a card's notedMana.castableCard"
                      ),
                  }
                : {}),
        };
    }
}
