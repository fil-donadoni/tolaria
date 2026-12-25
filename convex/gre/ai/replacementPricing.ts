// Replacement-effect pricing for the Brain's leaf evaluation (issue #5362).
//
// A permanent's `replacementEffects[]` change nothing the layer system or the
// effect scripts show, so a card whose standing worth IS a replacement read
// as `base + MV` on every board. This reads them, by `eventKind`, from the
// controller's point of view, off the ENGINE's own predicate: each
// replacement's `appliesTo` is asked about the damage events the board could
// produce (`buildStateView` / `buildPermanentView` / `describeDamageSource`,
// the conversions the dispatch loop runs), never a re-implementation of the
// match.
//
// The `damage` family, CR 615.1 / 614.1:
//   * PREVENTION shields what its predicate matches. A player the opponent's
//     creatures could hit is worth the damage they would deal, a creature the
//     damage their strongest attacker would deal (up to its toughness), each
//     point at `lifeWeight` — the price the evaluation already puts on a life
//     point, so no new fitted unit. Shielding the controller's side reads
//     positive, the opponent's negative.
//   * REDIRECTION and `other` read zero: where the damage goes, and what the
//     rewrite does to it, is not a fact the predicate shows.
//   * A prevention that shields BOTH sides (a symmetric effect) reads zero
//     here — the Differential Reading of PRD #5160 owns those, and this
//     reader must not become a second authority for them.
//
// The COUNT family, CR 614.1a ("twice that many … instead", "that many plus
// one"): a `token-created` or `counter-placed` replacement is asked, through
// its own `appliesTo` and `replace`, about one representative creation per
// player — a 1/1 creature token (CR 111.2: under that player's control), a
// +1/+1 counter on a creature that player controls (CR 122.6). What its
// rewrite adds is priced at the latent unit the Op valuers already put on it
// (`createToken`: `tokens` times the token's body; `counters`: `pump` per
// stat), so no new fitted unit. The controller's side reads positive, the
// opponent's negative; one that rewrites both sides nets zero. A doubler
// whose scope misses the probe (Treasure tokens only, a modular trigger's
// counters only) reads zero.
//
// Every other `eventKind` reads zero (fail neutral) until its own slice;
// `readEventKind` enumerates them exhaustively, so a new kind is a compile
// error here rather than a silent zero.
//
// Damage shields are non-creature permanents only: a creature's hand face
// does not read a standing worth (`declaresStandingLock`'s same limit), so
// reading the board face alone would open a hand/board gap. Count modifiers
// read on the board face of ANY permanent, a creature doubler included, and
// their hand face keeps its Latent Floor: the rewrite exists only while the
// permanent stands, so the board face exceeding the hand face is the worth
// of having it out, not a gap the cast would hide.

import type {
    CardDefinition,
    CounterPlacedReplacementEvent,
    DamageReplacementEvent,
    ReplacementEffect,
    ReplacementEventKind,
    TokenCreatedReplacementEvent,
} from "../../cards/types";
import { isCreature, liveStaticDefinition } from "../constants";
import { creatureValueRaw } from "../creatureBody";
import { getEffectivePT, type Layer7Pass } from "../layers";
import {
    buildApplyCtx,
    buildPermanentView,
    buildStateView,
    describeDamageSource,
} from "../replacements";
import type { CardInstanceState, GameState } from "../state";
import type { LatentWeights } from "./evalWeights";

/** What the reading needs of the weight vector. */
export interface ReplacementShareWeights {
    lifeWeight: number;
    latent: Pick<LatentWeights, "tokens" | "pump">;
}

/** The pricers `readEventKind` dispatches to, one per priced family. */
interface EventKindPricers {
    damage: (effect: ReplacementEffect) => number;
    count: (effect: ReplacementEffect) => number;
}

/** The signed worth of one replacement of kind `kind`, to its controller.
 *  Exhaustive over `ReplacementEventKind`: an unhandled kind reads 0. */
function readEventKind(
    kind: ReplacementEventKind,
    effect: ReplacementEffect,
    price: EventKindPricers
): number {
    switch (kind) {
        case "damage":
            return effect.damageEffectKind === "prevention"
                ? price.damage(effect)
                : 0;
        case "token-created":
        case "counter-placed":
            return price.count(effect);
        case "lifegain":
        case "lifeloss":
        case "damage-lifeloss":
        case "discard":
        case "lose-game":
        case "tap":
        case "destroy":
        case "graveyard-bound":
        case "enters-battlefield":
        case "draw":
            return 0;
        default: {
            const unhandled: never = kind;
            return unhandled;
        }
    }
}

/** True when `def` is a non-creature permanent carrying a damage prevention
 *  the reading prices. The `replacementEffects` precheck keeps the common
 *  case (no replacement at all) to one property read. */
export function declaresDamageShield(def: CardDefinition): boolean {
    const effects = def.replacementEffects;
    if (!effects || effects.length === 0) return false;
    if (
        def.types.includes("Creature") ||
        def.types.includes("Land") ||
        def.types.includes("Instant") ||
        def.types.includes("Sorcery")
    ) {
        return false;
    }
    // Host-scoped (an Aura's shield reads `self.attachedTo`) or chosen as it
    // enters: in hand the host / choice does not exist yet, so the board a
    // card in hand would leave behind cannot be measured (the same exclusion
    // `declaresStandingLock` makes).
    if (def.subtypes?.includes("Aura") || def.entersWith?.asEnters?.length) {
        return false;
    }
    return effects.some(
        (r) => r.eventKind === "damage" && r.damageEffectKind === "prevention"
    );
}

/** True when `def` carries a replacement that rewrites a token count or a
 *  counter count (CR 614.1a) — priced on any permanent's board face. */
export function declaresCountModifier(def: CardDefinition): boolean {
    const effects = def.replacementEffects;
    if (!effects || effects.length === 0) return false;
    return effects.some(
        (r) =>
            r.eventKind === "token-created" || r.eventKind === "counter-placed"
    );
}

/** The standing worth of `source`'s replacement effects on this board, to its
 *  controller: signed, zero for a permanent that carries none the reading
 *  prices. Read by the board term (once), `permanentRealisedValue` (once —
 *  the source's own credit is all a removal takes away) and the hand face
 *  (`standingLockWorth`), so the faces are one number. */
export function replacementStandingWorth(
    state: GameState,
    source: CardInstanceState,
    weights: ReplacementShareWeights,
    pass: Layer7Pass
): number {
    // CR 613.1f — a source that lost its abilities shields nothing.
    const def = liveStaticDefinition(source);
    if (!def) return 0;
    const shield = declaresDamageShield(def);
    const count = declaresCountModifier(def);
    if (!shield && !count) return 0;
    const price: EventKindPricers = {
        damage: (e) =>
            shield ? damageShieldWorth(state, source, e, weights, pass) : 0,
        count: (e) => countModifierWorth(state, source, e, weights),
    };
    let worth = 0;
    const effectList = def.replacementEffects ?? [];
    for (let i = 0; i < effectList.length; i++) {
        const effect = effectList[i];
        worth += readEventKind(effect.eventKind, effect, price);
    }
    return worth;
}

/** The representative creation a count replacement is asked about, for
 *  `playerId`'s side: one 1/1 creature token created under that player's
 *  control (CR 111.2), or one +1/+1 counter that player puts on a creature
 *  they control (CR 122.6). `undefined` for any other kind. */
function countProbe(
    kind: ReplacementEventKind,
    playerId: string
): TokenCreatedReplacementEvent | CounterPlacedReplacementEvent | undefined {
    if (kind === "token-created") {
        return {
            kind: "token-created",
            controllerId: playerId,
            tokenName: "Soldier",
            types: ["Creature"],
            subtypes: ["Soldier"],
            isCopy: false,
            count: 1,
        };
    }
    if (kind === "counter-placed") {
        return {
            kind: "counter-placed",
            cardInstanceId: "counter-probe",
            controllerId: playerId,
            placedBy: playerId,
            types: ["Creature"],
            subtypes: [],
            counterType: "+1/+1",
            count: 1,
        };
    }
    return undefined;
}

/** One count replacement's worth: what its rewrite adds to the controller's
 *  representative creation minus what it adds to the opponent's, each unit
 *  at the latent price the Op valuers put on it. */
function countModifierWorth(
    state: GameState,
    source: CardInstanceState,
    effect: ReplacementEffect,
    weights: ReplacementShareWeights
): number {
    const unit =
        effect.eventKind === "token-created"
            ? weights.latent.tokens * creatureValueRaw(1, 1, [])
            : weights.latent.pump * 2;
    const view = buildPermanentView(source);
    const stateView = buildStateView(state);
    const ctx = buildApplyCtx(state, source);
    let worth = 0;
    const playerList = state.players;
    for (let i = 0; i < playerList.length; i++) {
        const playerId = playerList[i].id;
        const probe = countProbe(effect.eventKind, playerId);
        if (!probe || !effect.appliesTo(probe, view, stateView)) continue;
        // Never cancels (the count events have no consumed shape); a
        // rewrite into another kind is read as adding nothing.
        const result = effect.replace(probe, ctx);
        if (result.kind !== "modified") continue;
        const rewritten = result.event;
        if (
            rewritten.kind !== "token-created" &&
            rewritten.kind !== "counter-placed"
        )
            continue;
        const added = rewritten.count - probe.count;
        worth += (playerId === source.controllerId ? 1 : -1) * added * unit;
    }
    return worth;
}

/** One prevention's worth: what it shields on the controller's side minus
 *  what it shields on the opponent's, zero when it shields both. */
function damageShieldWorth(
    state: GameState,
    source: CardInstanceState,
    effect: ReplacementEffect,
    weights: ReplacementShareWeights,
    pass: Layer7Pass
): number {
    const view = buildPermanentView(source);
    const stateView = buildStateView(state);
    const shields = (event: DamageReplacementEvent): boolean =>
        effect.appliesTo(event, view, stateView);
    const probe = (
        attacker: CardInstanceState,
        targetType: "player" | "permanent",
        targetId: string,
        amount: number
    ): DamageReplacementEvent => {
        const desc = describeDamageSource(state, attacker.id);
        return {
            kind: "damage",
            sourceInstanceId: attacker.id,
            sourceControllerId: attacker.controllerId,
            sourceColors: desc.colors,
            sourceTypes: desc.types,
            sourceSubtypes: desc.subtypes,
            sourceStaticAbilities: desc.staticAbilities,
            target: { type: targetType, id: targetId },
            amount,
            isCombat: true,
        };
    };
    const powerOf = (c: CardInstanceState): number =>
        Math.max(
            0,
            getEffectivePT(state, c, { includeTemporary: false, pass }).power
        );
    let own = 0;
    let theirs = 0;
    const playerList = state.players;
    for (let i = 0; i < playerList.length; i++) {
        const player = playerList[i];
        const attackers = state.players
            .filter((p) => p.id !== player.id)
            .flatMap((p) => p.battlefield)
            .filter((c) => isCreature(c))
            .map((card) => ({ card, power: powerOf(card) }))
            .filter((a) => a.power > 0);
        let shielded = 0;
        // The player: every point their opponents' creatures would deal.
        for (let j = 0; j < attackers.length; j++) {
            const a = attackers[j];
            if (shields(probe(a.card, "player", player.id, a.power))) {
                shielded += a.power;
            }
        }
        // Each of their creatures: the damage the strongest attacker would
        // put on it, up to the toughness it has to spend.
        let strongest: (typeof attackers)[number] | undefined;
        for (let j = 0; j < attackers.length; j++) {
            const a = attackers[j];
            if (!strongest || a.power > strongest.power) strongest = a;
        }
        if (strongest) {
            const cList = player.battlefield;
            for (let j = 0; j < cList.length; j++) {
                const c = cList[j];
                if (!isCreature(c)) continue;
                const toughness = Math.max(
                    0,
                    getEffectivePT(state, c, { includeTemporary: false, pass })
                        .toughness
                );
                const amount = Math.min(strongest.power, toughness);
                if (
                    amount > 0 &&
                    shields(probe(strongest.card, "permanent", c.id, amount))
                ) {
                    shielded += amount;
                }
            }
        }
        if (player.id === source.controllerId) own += shielded;
        else theirs += shielded;
    }
    // Symmetric: left to the Differential Reading (PRD #5160).
    if (own > 0 && theirs > 0) return 0;
    return (own - theirs) * weights.lifeWeight;
}
