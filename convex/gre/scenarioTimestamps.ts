// CR 613.7 (issue #14687): the order in which a position's continuous effects
// apply, carried across a Scenario Spec.
//
// A rebuild re-mints every layer timestamp, in an order of its own: sources
// seat by seat, then what resolved effects left. The spec carries the live
// ORDER, never the live stamps: `ScenarioCard.timestamps`,
// `ScenarioEmblem.timestamp` and `ScenarioContinuousEffect.timestamp` are ranks
// in one numbering over the whole board, written only when the order the
// rebuild mints on its own is not the live one.
//
// Both directions walk the same slots (`cardSlots`), so a stamp the lowering
// ranks is one the rebuild can put back.

import { getKeywordCounterGrant } from "../cards/mechanicsRegistry";
import type {
    ScenarioCard,
    ScenarioCardTimestamps,
    ScenarioSpec,
} from "../debugScenarioSpec";
import type { ContinuousEffect } from "./continuousEffects";
import type { CardInstanceState, GameState, PlayerState } from "./state";

/** The ledgers whose rows a rebuild stamps one by one, each named as its
 *  `ScenarioCard.overlays` field. */
type LedgerKey = Exclude<
    keyof ScenarioCardTimestamps,
    "static" | "animation" | "counters"
>;

/** One timestamp of the board: where its rank is kept on a card's
 *  `timestamps`, the stamp it has now, and how to replace it. */
type CardSlot = {
    stamp: number;
    rankOf: (ranks: ScenarioCardTimestamps) => number | undefined;
    setRank: (ranks: ScenarioCardTimestamps, rank: number) => void;
    restamp: (seq: number) => void;
};

/** A card's slots by the step of the rebuild that mints them. */
type CardSlots = {
    /** The object's own stamp: a permanent's, or a graveyard card's. */
    source: CardSlot[];
    animation: CardSlot[];
    /** The layer 3-5 ledgers (`seedOverlayLedgers`). */
    ledgers: CardSlot[];
    /** CR 122.1b: the keyword counters. */
    counters: CardSlot[];
    /** The ledgers naming another object (`seedOverlayRefs`). */
    refs: CardSlot[];
};

type StampedRow = { seq?: number };

type ActivatedGrantRow = NonNullable<
    CardInstanceState["grantedActivatedAbilities"]
>[number];
type TriggeredGrantRow = NonNullable<
    CardInstanceState["grantedTriggeredAbilities"]
>[number];

/** CR 611.2a — one ability grant a resolving ability WROTE on a permanent. */
export type WrittenAbilityGrant =
    | { kind: "activated"; row: ActivatedGrantRow & { seq: number } }
    | { kind: "triggered"; row: TriggeredGrantRow & { seq: number } };

/** True for a grant row a resolved effect wrote and nothing re-derives: no
 *  `auraId` (a static source's grant, re-derived from the source) and no
 *  `duration` (an until-end-of-turn grant, not carried). */
export function isWrittenGrantRow(row: {
    auraId?: string;
    duration?: unknown;
}): boolean {
    return row.auraId === undefined && row.duration === undefined;
}

/** CR 611.2a / 613.7 — the stamped ability grants a resolved effect left on
 *  `card`, activated and triggered in one list, oldest first: the order
 *  `ScenarioCard.overlays.abilityGrants` lists them in. */
export function writtenAbilityGrants(
    card: CardInstanceState
): WrittenAbilityGrant[] {
    const out: WrittenAbilityGrant[] = [];
    const activated = card.grantedActivatedAbilities ?? [];
    for (let i = 0; i < activated.length; i++) {
        const row = activated[i];
        if (isWrittenGrantRow(row) && isStamped(row)) {
            out.push({ kind: "activated", row });
        }
    }
    const triggered = card.grantedTriggeredAbilities ?? [];
    for (let i = 0; i < triggered.length; i++) {
        const row = triggered[i];
        if (isWrittenGrantRow(row) && isStamped(row)) {
            out.push({ kind: "triggered", row });
        }
    }
    return out.sort((a, b) => a.row.seq - b.row.seq);
}

function isStamped<T extends StampedRow>(row: T): row is T & { seq: number } {
    return row.seq !== undefined;
}

/** One slot per stamped row, oldest first: the order the spec lists them in. */
function ledgerSlots(
    key: LedgerKey,
    rows: readonly StampedRow[],
    restamped?: (before: number, seq: number) => void
): CardSlot[] {
    return rows
        .filter(isStamped)
        .sort((a, b) => a.seq - b.seq)
        .map((row, nth) => ({
            stamp: row.seq,
            rankOf: (ranks) => ranks[key]?.[nth],
            setRank: (ranks, rank) => {
                (ranks[key] ??= [])[nth] = rank;
            },
            restamp: (seq) => {
                restamped?.(row.seq, seq);
                row.seq = seq;
            },
        }));
}

/** CR 105.3 / 613.1e: the colour ledger. `colorOverrideSeq` repeats the top
 *  row's stamp, or is the only one. */
function colorSlots(card: CardInstanceState): CardSlot[] {
    const rows = card.temporaryColorOverrides ?? [];
    if (rows.length > 0) {
        return ledgerSlots("colorSets", rows, (before, seq) => {
            if (card.colorOverrideSeq === before) card.colorOverrideSeq = seq;
        });
    }
    const only: StampedRow = { seq: card.colorOverrideSeq };
    return ledgerSlots("colorSets", [only], (_before, seq) => {
        card.colorOverrideSeq = seq;
    });
}

/** CR 613.7b: the animate call is one effect with one timestamp, and
 *  the colour it set carries the same one. */
function animationSlots(card: CardInstanceState): CardSlot[] {
    const animation = card.animation;
    if (animation?.seq === undefined) return [];
    return [
        {
            stamp: animation.seq,
            rankOf: (ranks) => ranks.animation,
            setRank: (ranks, rank) => {
                ranks.animation = rank;
            },
            restamp: (seq) => {
                const rows = card.temporaryColorOverrides ?? [];
                for (let i = 0; i < rows.length; i++) {
                    if (rows[i].seq === animation.seq) rows[i].seq = seq;
                }
                if (card.colorOverrideSeq === animation.seq) {
                    card.colorOverrideSeq = seq;
                }
                animation.seq = seq;
            },
        },
    ];
}

/** The keyword-counter type `entry` is the CR 122.1b grant of on `card`. */
function counterTypeOf(
    entry: ContinuousEffect,
    card: CardInstanceState
): string | undefined {
    if (entry.expiry.kind !== "counter") return undefined;
    if (entry.expiry.permanentId !== card.id) return undefined;
    if (entry.payload.kind !== "keyword-grant") return undefined;
    const type = entry.expiry.counterType;
    return getKeywordCounterGrant(type) === entry.payload.keyword
        ? type
        : undefined;
}

function counterSlots(state: GameState, card: CardInstanceState): CardSlot[] {
    const slots: CardSlot[] = [];
    const entries = state.continuousEffects ?? [];
    for (let i = 0; i < entries.length; i++) {
        const entry = entries[i];
        const type = counterTypeOf(entry, card);
        if (type === undefined) continue;
        slots.push({
            stamp: entry.timestamp,
            rankOf: (ranks) => ranks.counters?.[type],
            setRank: (ranks, rank) => {
                (ranks.counters ??= {})[type] = rank;
            },
            restamp: (seq) => {
                entry.timestamp = seq;
            },
        });
    }
    return slots;
}

/** The object's own CR 613.7d stamp in the zone its statics function from. */
function sourceSlots(
    card: CardInstanceState,
    field: "staticSeq" | "zoneStaticSeq"
): CardSlot[] {
    const stamp = card[field];
    if (stamp === undefined) return [];
    return [
        {
            stamp,
            rankOf: (ranks) => ranks.static,
            setRank: (ranks, rank) => {
                ranks.static = rank;
            },
            restamp: (seq) => {
                card[field] = seq;
            },
        },
    ];
}

function permanentSlots(state: GameState, card: CardInstanceState): CardSlots {
    const animation = animationSlots(card);
    // An animation's own colour is not a second effect.
    const color = colorSlots(card).filter(
        (slot) => slot.stamp !== animation[0]?.stamp
    );
    const subtypeSets = [
        card.indefiniteSubtypeSet,
        card.temporarySubtypeChange,
    ].filter((row): row is NonNullable<typeof row> => row !== undefined);
    return {
        source: sourceSlots(card, "staticSeq"),
        animation,
        ledgers: ledgerSlots("subtypeAdds", card.subtypeAddHolds ?? []).concat(
            ledgerSlots("supertypeChanges", card.supertypeHolds ?? []),
            ledgerSlots("typeLineSets", card.typeLineHolds ?? []),
            ledgerSlots("textChanges", card.textChangeHolds ?? []),
            ledgerSlots("subtypeSets", subtypeSets),
            color
        ),
        counters: counterSlots(state, card),
        refs: ledgerSlots("control", card.controlChanges ?? []).concat(
            ledgerSlots("abilityLosses", card.abilityLossHolds ?? []),
            ledgerSlots(
                "abilityGrants",
                writtenAbilityGrants(card).map((grant) => grant.row)
            )
        ),
    };
}

/** A timestamp of the live board and where its rank goes in the spec. */
type RankedSlot = { stamp: number; write: (rank: number) => void };

/** The timestamped things the spec carries, in the order a rebuild without
 *  ranks stamps them (`buildStateFromScenario`). */
function slotsInMintOrder(
    state: GameState,
    spec: ScenarioSpec,
    seats: readonly PlayerState[],
    entryOf: ReadonlyMap<string, ScenarioCard>,
    effects: readonly ContinuousEffect[]
): RankedSlot[] {
    const out: RankedSlot[] = [];
    const add = (entry: ScenarioCard, slots: readonly CardSlot[]) => {
        for (let i = 0; i < slots.length; i++) {
            const slot = slots[i];
            out.push({
                stamp: slot.stamp,
                write: (rank) => slot.setRank((entry.timestamps ??= {}), rank),
            });
        }
    };
    const permanents: { entry: ScenarioCard; slots: CardSlots }[] = [];
    for (let i = 0; i < seats.length; i++) {
        const { graveyard, battlefield } = seats[i];
        for (let j = 0; j < graveyard.length; j++) {
            const entry = entryOf.get(graveyard[j].id);
            if (entry) add(entry, sourceSlots(graveyard[j], "zoneStaticSeq"));
        }
        for (let j = 0; j < battlefield.length; j++) {
            const entry = entryOf.get(battlefield[j].id);
            if (!entry) continue;
            permanents.push({
                entry,
                slots: permanentSlots(state, battlefield[j]),
            });
        }
    }
    const step = (key: keyof CardSlots) => {
        for (let i = 0; i < permanents.length; i++) {
            add(permanents[i].entry, permanents[i].slots[key]);
        }
    };
    step("source");
    step("animation");
    step("ledgers");
    step("counters");
    // The spec carries every emblem or none (`lowerPlayerDesignations`).
    const emblems = spec.emblems ?? [];
    for (let i = 0; i < emblems.length; i++) {
        out.push({
            stamp: state.emblems?.[i]?.staticSeq ?? 0,
            write: (rank) => {
                emblems[i].timestamp = rank;
            },
        });
    }
    step("refs");
    const lowered = spec.continuousEffects ?? [];
    for (let i = 0; i < lowered.length; i++) {
        out.push({
            stamp: effects[i].timestamp,
            write: (rank) => {
                lowered[i].timestamp = rank;
            },
        });
    }
    return out;
}

/** CR 613.7m: two graveyards are stamped in turn order of a turn the loaded
 *  game decides, so a spec with a source in each never leaves it unsaid. */
function bothGraveyardsHoldSources(seats: readonly PlayerState[]): boolean {
    return seats.every((player) =>
        player.graveyard.some((card) => card.zoneStaticSeq !== undefined)
    );
}

/** Write the live timestamp order into `spec`, unless the rebuild mints the
 *  same one unasked. `entryOf` is each lowered card's entry by instance id, and
 *  `effects` the registry entries `spec.continuousEffects` lowers, in its
 *  order. */
export function lowerTimestampOrder(
    state: GameState,
    spec: ScenarioSpec,
    seats: readonly [PlayerState, PlayerState],
    entryOf: ReadonlyMap<string, ScenarioCard>,
    effects: readonly ContinuousEffect[]
): void {
    const slots = slotsInMintOrder(state, spec, seats, entryOf, effects);
    const minted = slots.every(
        (slot, i) => i === 0 || slots[i - 1].stamp <= slot.stamp
    );
    if (minted && !bothGraveyardsHoldSources(seats)) return;
    // Stable: effects sharing one timestamp keep the order they have.
    const ordered = slots.slice().sort((a, b) => a.stamp - b.stamp);
    for (let i = 0; i < ordered.length; i++) ordered[i].write(i + 1);
}

/** The ranks each placed card's entry carries, by rebuilt instance id. */
export type PlacedTimestamps = ReadonlyMap<string, ScenarioCardTimestamps>;

/** Give each ranked source its rank as its stamp, before any of them begins
 *  applying: the first derivation then already sees the live order, and no
 *  permanent changes hands only to be handed back when the ranks land
 *  (CR 613.1b, 302.6). */
export function stampRankedSources(
    state: GameState,
    placed: PlacedTimestamps
): void {
    if (placed.size === 0) return;
    for (let i = 0; i < state.players.length; i++) {
        const { battlefield, graveyard } = state.players[i];
        for (let j = 0; j < battlefield.length; j++) {
            const rank = placed.get(battlefield[j].id)?.static;
            if (rank !== undefined) battlefield[j].staticSeq = rank;
        }
        for (let j = 0; j < graveyard.length; j++) {
            const rank = placed.get(graveyard[j].id)?.static;
            if (rank !== undefined) graveyard[j].zoneStaticSeq = rank;
        }
    }
}

/** Re-number every timestamp of the rebuilt board: the ranked ones in the
 *  spec's order, then any without a rank (an entry added to the spec by hand)
 *  in the order they were minted. `effects` are the registry entries
 *  `spec.continuousEffects` seeded, by index. Returns false, having changed
 *  nothing, when the spec ranks nothing. */
export function restampInSpecOrder(
    state: GameState,
    spec: ScenarioSpec,
    placed: PlacedTimestamps,
    effects: readonly (ContinuousEffect | undefined)[]
): boolean {
    const emblemRanks = spec.emblems ?? [];
    const effectRanks = spec.continuousEffects ?? [];
    if (
        placed.size === 0 &&
        emblemRanks.every((e) => e.timestamp === undefined) &&
        effectRanks.every((e) => e.timestamp === undefined)
    ) {
        return false;
    }
    const slots: {
        rank: number | undefined;
        stamp: number;
        restamp: (next: () => number) => void;
    }[] = [];
    const add = (cardId: string, own: readonly CardSlot[]) => {
        const ranks = placed.get(cardId) ?? {};
        for (let i = 0; i < own.length; i++) {
            const { stamp, rankOf, restamp } = own[i];
            slots.push({
                rank: rankOf(ranks),
                stamp,
                restamp: (next) => restamp(next()),
            });
        }
    };
    const seeded = new Set(effects);
    for (let i = 0; i < state.players.length; i++) {
        const { battlefield, graveyard } = state.players[i];
        for (let j = 0; j < graveyard.length; j++) {
            add(graveyard[j].id, sourceSlots(graveyard[j], "zoneStaticSeq"));
        }
        for (let j = 0; j < battlefield.length; j++) {
            const card = battlefield[j];
            const { source, animation, ledgers, counters, refs } =
                permanentSlots(state, card);
            add(card.id, source.concat(ledgers, counters, refs));
            if (animation.length === 0) continue;
            // CR 613.7b: what the animate call granted is part of its effect,
            // so it takes its place with it.
            const grants = (state.continuousEffects ?? []).filter(
                (entry) =>
                    !seeded.has(entry) &&
                    entry.expiry.kind !== "counter" &&
                    entry.affected.kind === "instances" &&
                    entry.affected.instanceIds.includes(card.id)
            );
            slots.push({
                rank: placed.get(card.id)?.animation,
                stamp: animation[0].stamp,
                restamp: (next) => {
                    animation[0].restamp(next());
                    for (let k = 0; k < grants.length; k++) {
                        grants[k].timestamp = next();
                    }
                },
            });
        }
    }
    const emblems = state.emblems ?? [];
    for (let i = 0; i < emblems.length; i++) {
        slots.push({
            rank: emblemRanks[i]?.timestamp,
            stamp: emblems[i].staticSeq ?? 0,
            restamp: (next) => {
                emblems[i].staticSeq = next();
            },
        });
    }
    for (let i = 0; i < effects.length; i++) {
        const entry = effects[i];
        if (!entry) continue;
        slots.push({
            rank: effectRanks[i]?.timestamp,
            stamp: entry.timestamp,
            restamp: (next) => {
                entry.timestamp = next();
            },
        });
    }
    slots.sort(
        (a, b) =>
            (a.rank ?? Infinity) - (b.rank ?? Infinity) || a.stamp - b.stamp
    );
    let last = 0;
    const next = () => ++last;
    for (let i = 0; i < slots.length; i++) slots[i].restamp(next);
    return true;
}
