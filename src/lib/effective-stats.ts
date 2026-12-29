import type { CardInstance } from "~/types/game";
import type {
    CardType,
    EmblemInstance,
    PermanentView,
} from "@convex/cards/types";
import {
    getEffectivePower,
    getEffectiveToughness,
    type LayerStateView,
} from "@convex/gre/layers";
import type { ContinuousEffect } from "@convex/gre/continuousEffects";

/**
 * Projects a frontend CardInstance into the PermanentView the layer system expects.
 *
 * Spread-based forwarding by design: every CardInstance field reaches the
 * predicate/layer compute unchanged at runtime. We only narrow `types` /
 * `subtypes` because they're optional on CardInstance (placeholders / test
 * fixtures) but required on PermanentView; battlefield cards from the server
 * projection always carry them. NEVER replace this with an explicit
 * enumeration — that's the regression class that silently dropped
 * `attachedTo` / `temporaryPTMods` / `counters` and broke aura buffs / pump
 * activations on the client (see effective-stats.test.ts "wire-format
 * invariant").
 */
export function toPermanentView(card: CardInstance): PermanentView {
    return {
        ...card,
        types: (card.types ?? []) as CardType[],
        subtypes: card.subtypes ?? [],
    };
}

/** The minimum player shape the layer projection reads: id, battlefield, the
 *  graveyard's card TYPES and the hand's SIZE. Deliberately wider than
 *  `Player[]` so a caller holding a narrower structural player list —
 *  `buildTriggerStateView`'s, which is the crew/affordability hint's input —
 *  can feed the SAME computation instead of re-deriving P/T off base `power`
 *  (the hint-vs-server divergence class). `Player[]` is assignable to it. */
export type LayerPlayersInput = ReadonlyArray<{
    id: string;
    battlefield: ReadonlyArray<CardInstance>;
    graveyard?: ReadonlyArray<CardInstance>;
    exile?: ReadonlyArray<CardInstance>;
    hand: ReadonlyArray<unknown>;
    speed?: number;
    enduringStory?: boolean;
    equipActivationsThisTurn?: number;
    lifeGainedThisTurn?: number;
    lifeLostThisTurn?: number;
}>;

/**
 * CR 119.3 — the wire players, each carrying its own entry of the two per-turn
 * life tallies `GameState` keeps by player id. Every client reader of layered
 * power and toughness holds a player list, not the state, so the board hands
 * them this one: an "as long as you gained life this turn" buff (CR 611.3a) is
 * then drawn as the server counts it. Players with no entry are passed through
 * as they are.
 */
export function playersWithLifeTallies<P extends { id: string }>(
    players: P[],
    gained: Readonly<Record<string, number>> | undefined,
    lost: Readonly<Record<string, number>> | undefined
): (P & { lifeGainedThisTurn?: number; lifeLostThisTurn?: number })[] {
    if (gained === undefined && lost === undefined) return players;
    return players.map((p) => {
        const lifeGainedThisTurn = gained?.[p.id];
        const lifeLostThisTurn = lost?.[p.id];
        if (lifeGainedThisTurn === undefined && lifeLostThisTurn === undefined)
            return p;
        return { ...p, lifeGainedThisTurn, lifeLostThisTurn };
    });
}

/** The tallies of `playersWithLifeTallies` back as the two records every
 *  engine view reads, by player id (`StaticEffectStateView`). */
export function lifeTallyRecords(
    players: ReadonlyArray<
        Pick<
            LayerPlayersInput[number],
            "id" | "lifeGainedThisTurn" | "lifeLostThisTurn"
        >
    >
): {
    lifeGainedThisTurn: Record<string, number>;
    lifeLostThisTurn: Record<string, number>;
} {
    return {
        lifeGainedThisTurn: Object.fromEntries(
            players.map((p) => [p.id, p.lifeGainedThisTurn ?? 0])
        ),
        lifeLostThisTurn: Object.fromEntries(
            players.map((p) => [p.id, p.lifeLostThisTurn ?? 0])
        ),
    };
}

export function toLayerState(
    players: LayerPlayersInput,
    emblems: EmblemInstance[] | undefined,
    continuousEffects: readonly ContinuousEffect[] | undefined,
    activePlayerId: string | undefined,
    /** The wire `GameState.turn`, for a gate reading an `enteredOnTurn` stamp
     *  against it (CR 400.7). Absent = such a gate fails closed. */
    turn?: number
): LayerStateView {
    return {
        ...(turn !== undefined ? { turn } : {}),
        players: players.map((p) => ({
            id: p.id,
            battlefield: p.battlefield.map(toPermanentView),
            // Graveyard cards feed graveyard-counting CDAs (Lhurgoyf) through
            // `.types`, and CR 113.6b graveyard-functioning static abilities
            // (Anger) through the instance, definition handle, owner and
            // CR 613.7d stamp; the projected client state carries all five.
            graveyard: (p.graveyard ?? []).map((c) => ({
                types: (c.types ?? []) as CardType[],
                id: c.id,
                ownerId: c.ownerId,
                card: c.card as Readonly<Record<string, unknown>>,
                subtypes: c.subtypes,
                zoneStaticSeq: (c as { zoneStaticSeq?: number }).zoneStaticSeq,
            })),
            // CR 607.2a — a CDA totalling the cards exiled with its source
            // (Sutured Ghoul) reads the linked pile; dropping the zone here
            // would show 0/0 on the client while the server counts the pile.
            exile: (p.exile ?? []).map((c) => ({
                id: c.id,
                exiledBySourceId: (c as { exiledBySourceId?: string })
                    .exiledBySourceId,
                card: c.card as Readonly<Record<string, unknown>>,
                power: c.power,
                toughness: c.toughness,
                types: (c.types ?? []) as CardType[],
                // CR 406.3 — a count over exiled cards skips a face-down one;
                // dropped here, its knower's client would count it.
                faceDown: c.faceDown,
                faceDownBy: c.faceDownBy,
            })),
            // Hand-size-gated conditions (CR 611.2c, issue #1379 — Carnage
            // Interpreter's "as long as you have one or fewer cards in
            // hand") only need the COUNT. The opponent's hand projects as
            // `(CardInstance | null)[]` (identity hidden, ADR 0026) but the
            // array LENGTH survives unchanged, so this reads identically to
            // the server-side `.hand.length`.
            hand: { length: p.hand.length },
            // CR 702.178a — a max speed static reads its controller's speed
            // (CR 702.179b); dropped here, the client would draw the
            // creature without the buff the server applies.
            ...(p.speed !== undefined ? { speed: p.speed } : {}),
            // CR 702.195b — an "as long as you have an enduring story" static
            // reads the designation; dropped here, the client would draw the
            // permanent without the buff the server applies.
            ...(p.enduringStory ? { enduringStory: true } : {}),
            // CR 702.6a — a "first equip ability you activate each turn"
            // grant reads the tally; dropped here, the client would keep
            // offering (or hiding) the granted {0} Equip the server decided.
            ...(p.equipActivationsThisTurn
                ? { equipActivationsThisTurn: p.equipActivationsThisTurn }
                : {}),
        })),
        // CR 114 (issue #1221) — command-zone emblems contribute source-less,
        // owner-scoped continuous statics (Sorin, Lord of Innistrad's +1/+0
        // anthem). The projected client state carries the top-level `emblems`
        // field unchanged; forwarding it here is what makes an emblem anthem
        // visible client-side (dropping it would recompute P/T without the
        // buff — the classic "reducer drops a field" bug).
        emblems,
        // CR 613 (ADR 0082, PRD #2064 S6) — the Continuous Effects Registry,
        // forwarded from the wire `GameState.continuousEffects`. Layer 7's
        // until-boundary modifications (a Giant Growth pump, a "base power 0
        // until end of turn" set) are ENTRIES since S6, so a walk that does not
        // receive this field recomputes P/T without them and the pump is
        // invisible on the board while the server counts it. That is why the
        // parameter is REQUIRED at every call site rather than optional like
        // `emblems`: this is the exact reducer-drops-a-field class the doc
        // comment above is about, and `tsc` is the only thing that can make
        // forgetting it impossible.
        continuousEffects,
        // CR 611.3a — a "during your turn" condition (Kaito's 3/4 set) reads
        // `activePlayerId`; dropped here, the gate is false client-side and the
        // board shows 0/0 while the server counts 3/4 (issue #12194). REQUIRED
        // at every call site so `tsc` forces the caller to supply it.
        activePlayerId,
        // CR 119.3 / 611.3a — an "as long as you gained life this turn" static
        // reads the tallies; dropped here, the client would draw the creature
        // without the buff the server applies.
        ...lifeTallyRecords(players),
    };
}

export function effectivePower(
    allPlayers: LayerPlayersInput,
    card: CardInstance,
    emblems: EmblemInstance[] | undefined,
    continuousEffects: readonly ContinuousEffect[] | undefined,
    activePlayerId: string | undefined
): number {
    return getEffectivePower(
        toLayerState(allPlayers, emblems, continuousEffects, activePlayerId),
        toPermanentView(card)
    );
}

export function effectiveToughness(
    allPlayers: LayerPlayersInput,
    card: CardInstance,
    emblems: EmblemInstance[] | undefined,
    continuousEffects: readonly ContinuousEffect[] | undefined,
    activePlayerId: string | undefined
): number {
    return getEffectiveToughness(
        toLayerState(allPlayers, emblems, continuousEffects, activePlayerId),
        toPermanentView(card)
    );
}
