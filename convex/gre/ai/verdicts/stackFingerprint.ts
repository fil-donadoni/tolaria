// The stack fingerprint — how `lowerDecision` proves a DECLARED stack rebuilt
// the stack that was in play (issue #3514, PRD #3397, ADR 0127).
//
// WHY IT HAS TO SEE MORE THAN NAMES. The journal it replaces compared seat +
// name + kind, and could afford to: every object reached the rebuild through a
// recorded move, and the recorder was the first line of defence. Under a
// declarative lowering the lowering itself WRITES seat, name and kind, so a
// comparison on those alone passes by construction and proves nothing. What
// the declarative path can genuinely get wrong is the ANNOUNCEMENT: a target
// travels as name + seat + `nth` and resolves against whatever the rebuild
// placed at that index, so with two same-named permanents — one damaged, one
// not — a rebuild can point the spell at the wrong one. Nothing else catches
// that: the candidate list is identical, and an eval pair would simply be
// measured on the wrong board.
//
// So a target is fingerprinted by what can be OBSERVED about the object it
// names — its seat, name, and the per-instance facts two same-named copies
// differ by (tapped, marked damage, counters) — never by `nth`, which is the
// lowering's own output and would make the check circular again. Two copies
// that agree on every fact here are interchangeable for the position, so
// picking either is not a different board.
//
// WHAT THE FACTS DO NOT SEE, and why that is survivable: an until-end-of-turn
// pump or other continuous effect, summoning sickness, phasing. Two same-named
// permanents differing ONLY there would fingerprint alike. The rebuild still
// resolves `nth` against a battlefield placed in the live order (the lowering
// never merges distinct instances into a `count`), so reaching the wrong one
// needs a builder fault AND a pair indistinguishable on every fact below.
//
// Instance ids never appear: each build allocates its own.

import { tryGetDefinition } from "../../../cards";
import {
    stackTriggerReadsItsEvent,
    triggerEventFingerprint,
} from "../../triggerEventVocabulary";
import {
    KEYWORD_TRIGGER_MARKER,
    keywordTriggerOf,
} from "../../scenarioBuilder";
import {
    SCENARIO_CAST_MODE_FLAGS,
    SCENARIO_SPELL_DEPARTURE_FLAGS,
    type ScenarioKeywordTrigger,
} from "../../../debugScenarioSpec";
import type { BladeSeat } from "../blade/types";
import type { CardInstanceState, GameState, StackItem } from "../../state";
import type { TargetSelection } from "../../../cards/types";

/** A live player id → its seat in the spec's frame, `null` when unmapped. */
export type SeatOf = (playerId: string) => BladeSeat | null;

/**
 * The flag on its SUBJECT each engine-owned keyword trigger re-checks as it
 * resolves (issue #9875; CR 702.88a, CR 702.35a, CR 702.185a / 400.7) — what
 * separates the card the trigger will act on from a same-named one beside it.
 */
const KEYWORD_TRIGGER_SUBJECT_FLAG: Record<
    ScenarioKeywordTrigger,
    "reboundExiled" | "madnessExiled" | "warped"
> = {
    rebound: "reboundExiled",
    madness: "madnessExiled",
    warp: "warped",
};

/** Issue #9875 — a keyword trigger's subject, rendered as what can be observed
 *  about it plus whether it still carries the flag the resolution reads: a
 *  rebuild that stamped the marker on the wrong same-named card, or lost the
 *  flag, resolves to nothing while naming the same object. */
function keywordSubjectLabel(
    state: GameState,
    item: StackItem,
    keyword: ScenarioKeywordTrigger,
    seatOf: SeatOf
): string {
    const id = item[KEYWORD_TRIGGER_MARKER[keyword]]!;
    const subject = state.players
        .flatMap((p) => p.battlefield.concat(p.exile))
        .find((c) => c.id === id);
    const live = subject?.[KEYWORD_TRIGGER_SUBJECT_FLAG[keyword]] === true;
    return `${objectLabel(state, id, seatOf)}${live ? " {awaiting}" : ""}`;
}

/**
 * The stack as one label per object, bottom-up: seat, name, kind, every
 * announced target (in slot order — a slot's INDEX is load-bearing) and `x`.
 */
export function stackFingerprint(state: GameState, seatOf: SeatOf): string[] {
    return state.stack.map((item: StackItem) => {
        const seat = seatOf(item.castById) ?? "?";
        const keyword = keywordTriggerOf(item);
        // CR 603.2 (issue #3516) — a TRIGGER is fingerprinted by more than the
        // word: its ability id, the SOURCE it is pinned to (CR 113.7a — which
        // of two same-named copies is watching), and the EVENT it fired on,
        // every id in it rendered as what can be observed about the object it
        // names. Without the event this check would pass on a rebuild that
        // declared the trigger and lost the fact its resolution reads.
        const kind =
            item.abilityId !== undefined
                ? `ability:${item.abilityId}`
                : item.triggeredAbilityId !== undefined
                  ? `trigger:${item.triggeredAbilityId} source=${
                        item.triggerSourceId === undefined
                            ? "?"
                            : objectLabel(state, item.triggerSourceId, seatOf)
                    } event=${
                        item.triggerEvent
                            ? triggerEventFingerprint(
                                  item.triggerEvent,
                                  {
                                      object: (id) =>
                                          objectLabel(state, id, seatOf),
                                      player: (id) => seatOf(id) ?? "?",
                                      target: (target) =>
                                          targetLabel(state, target, seatOf),
                                  },
                                  // Issue #9868 — an event nothing reads is
                                  // compared by type alone: its declaration
                                  // may lack the fields the spec cannot name.
                                  stackTriggerReadsItsEvent(item)
                              )
                            : "(none)"
                    }`
                  : item.triggerSourceId !== undefined
                    ? "trigger"
                    : keyword
                      ? `trigger:${keyword} subject=${keywordSubjectLabel(state, item, keyword, seatOf)}`
                      : "spell";
        const targets = (item.targets ?? [])
            .map((target) => targetLabel(state, target, seatOf))
            .join(", ");
        // CR 608.2 (issue #5525) — a checkpointed resolution is part of what
        // the object IS: a rebuild that placed the spell announced instead of
        // suspended at step N would resolve it from the top. Appended only
        // when present, so an announced object's fingerprint is unchanged.
        const step =
            item.resolutionStep !== undefined
                ? ` step=${item.resolutionStep}`
                : "";
        // CR 601.2b (issue #10405) — the flag-shaped cast mode a spell was
        // cast with is read at resolution (CR 702.176a: an impended permanent
        // enters with time counters, not as a creature): a rebuild that lost
        // the flag names the same object and resolves a different one.
        // Appended only when present, like `step`.
        const modes = SCENARIO_CAST_MODE_FLAGS.filter(
            (flag) => item[flag] === true
        );
        const mode = modes.length > 0 ? ` mode=${modes.join("+")}` : "";
        // CR 601.2a / 702.34a — where the spell was cast from, and where it
        // goes as it leaves the stack: a flashback spell is exiled whether it
        // resolves or is countered, and the same card cast from hand is not.
        // The ordinary hand cast is omitted, so a hand spell's fingerprint is
        // unchanged; each departure record appended only when present.
        const from =
            item.castFromZone !== undefined && item.castFromZone !== "hand"
                ? ` from=${item.castFromZone}`
                : "";
        // CR 601.2 — who cast it, once somebody else controls it.
        const caster =
            item.originalCasterId !== undefined
                ? ` castBy=${item.originalCasterId}`
                : "";
        const departures = SCENARIO_SPELL_DEPARTURE_FLAGS.filter(
            (flag) => item[flag] === true
        );
        const departure =
            departures.length > 0 ? ` leaves=${departures.join("+")}` : "";
        // CR 607.2q / 118.8 — the cost-payment record is read at resolution
        // ("for each card exiled with it", "the sacrificed creature's
        // power"). The exiled cards count only while still in exile, so only
        // those are rendered; the victim snapshot is a value, its id aside.
        const exiledIds = (item.castExiledCardIds ?? []).filter((id) =>
            state.players.some((p) =>
                p.exile.some((c) => c.id === id && !c.isToken)
            )
        );
        const exiled =
            exiledIds.length > 0
                ? ` exiled[${exiledIds
                      .map((id) => objectLabel(state, id, seatOf))
                      .join(", ")}]`
                : "";
        const lki = costSnapshotLabel(item.additionalSacrificeSnapshot);
        // CR 602.2b / 608.2h — the permanent an activation tapped, read LIVE
        // while it is on the battlefield, by its last known power and
        // toughness once it has left (its identity is then read by nothing).
        const tapped =
            item.costTapped === undefined
                ? ""
                : item.costTapped.lkiPower !== undefined
                  ? ` tapped{lki=${item.costTapped.lkiPower}/${item.costTapped.lkiToughness ?? "-"}}`
                  : ` tapped[${objectLabel(state, item.costTapped.id, seatOf)}]`;
        // CR 702.33d / 601.2h / 700.2a — the cast and announcement records the
        // resolution reads: "if it was kicked", the mana spent, the chosen
        // modes (whose bodies replace the object's own). An ability or a
        // trigger spreads its source's kicker facts, so they are rendered on
        // every kind. Each appended only when present.
        const record = [
            item.wasKicked ? " kicked" : "",
            countRecordLabel("kicker", item.kickerPayments),
            countRecordLabel("unkicked", item.unkickedCostPayments),
            countRecordLabel("mana", item.notedManaSpent),
            countRecordLabel("manaOnCast", item.notedManaSpentOnCast),
            item.chosenModeIds !== undefined
                ? ` modes[${item.chosenModeIds.join("+")}]`
                : "",
            item.modeTargetCounts !== undefined
                ? ` spans[${item.modeTargetCounts.join(",")}]`
                : "",
        ].join("");
        // CR 608.2h — an activated ability whose source is no longer on the
        // battlefield (it left as the cost was paid, or after the ability
        // went on the stack): where the card now is — an ability names its
        // source by nothing else; a trigger's `source=` above already does —
        // and, when it left afterwards, the last known information its
        // resolution reads in place of it.
        // Appended only when present, so every other fingerprint is unchanged.
        const departedSource =
            item.abilityId !== undefined &&
            !state.players.some((p) =>
                p.battlefield.some((c) => c.id === item.id)
            )
                ? ` source=${objectLabel(state, item.id, seatOf)}`
                : "";
        const sourceLki = sourceLkiLabel(item, seatOf);
        return `${seat} ${nameOf(item)} ${kind} targets[${targets}] x=${
            item.chosenX ?? "-"
        }${step}${mode}${from}${caster}${departure}${exiled}${lki}${tapped}${record}${departedSource}${sourceLki}`;
    });
}

/**
 * `null` when the rebuilt stack matches the live one, else ONE sentence naming
 * the first object that differs and both full fingerprints.
 *
 * Exported as the guard's own seam: "a duplicate-name target resolved to the
 * wrong instance" is the failure it exists for, and pinning it here names the
 * mechanism instead of hunting a builder bug that happens to produce one.
 */
export function stackRebuildMismatch(
    live: GameState,
    liveSeatOf: SeatOf,
    rebuilt: GameState,
    rebuiltSeatOf: SeatOf
): string | null {
    const inPlay = stackFingerprint(live, liveSeatOf);
    const onRebuild = stackFingerprint(rebuilt, rebuiltSeatOf);
    const depth = Math.max(inPlay.length, onRebuild.length);
    for (let index = 0; index < depth; index++) {
        if (inPlay[index] === onRebuild[index]) continue;
        return `stack index ${index} is "${inPlay[index] ?? "(nothing)"}" in play and "${
            onRebuild[index] ?? "(nothing)"
        }" on the rebuild — in play [${inPlay.join(" | ")}], on the rebuild [${onRebuild.join(" | ")}]`;
    }
    return null;
}

function targetLabel(
    state: GameState,
    target: TargetSelection,
    seatOf: SeatOf
): string {
    switch (target.type) {
        case "player":
            return `player:${seatOf(target.id) ?? "?"}`;
        case "permanent": {
            const playerList = state.players;
            for (let i = 0; i < playerList.length; i++) {
                const player = playerList[i];
                const card = player.battlefield.find((c) => c.id === target.id);
                if (card) {
                    return `permanent:${seatOf(player.id) ?? "?"} ${nameOf(card)}${facts(state, card)}`;
                }
            }
            return "permanent:?";
        }
        case "graveyard-card": {
            const player = state.players.find((p) => p.id === target.playerId);
            const card = player?.graveyard.find((c) => c.id === target.id);
            return card && player
                ? `graveyard:${seatOf(player.id) ?? "?"} ${nameOf(card)}`
                : "graveyard:?";
        }
        case "spell": {
            const index = state.stack.findIndex((s) => s.id === target.id);
            return index === -1 ? "stack:?" : `stack#${index}`;
        }
        case "hand-card":
            return "hand-card";
    }
}

/** CR 400.1 (issue #3516) — ONE object an event or a trigger's source pin
 *  names, rendered as what can be OBSERVED about it: its zone, its seat, its
 *  name, and — on the battlefield — the per-instance facts two same-named
 *  copies differ by. Never `nth`, for the reason the header gives: the
 *  lowering writes it, so a check that read it would be circular. `(gone)`
 *  for an object in no zone at all (a token that ceased to exist, CR 111.7),
 *  which the lowering refuses rather than declares. */
function objectLabel(
    state: GameState,
    instanceId: string,
    seatOf: SeatOf
): string {
    const playerList = state.players;
    for (let i = 0; i < playerList.length; i++) {
        const player = playerList[i];
        const seat = seatOf(player.id) ?? "?";
        const battlefield = player.battlefield.find((c) => c.id === instanceId);
        if (battlefield) {
            return `bf:${seat} ${nameOf(battlefield)}${facts(state, battlefield)}`;
        }
        const zoneList = ["graveyard", "exile", "hand"] as const;
        for (let j = 0; j < zoneList.length; j++) {
            const zone = zoneList[j];
            const card = player[zone].find((c) => c.id === instanceId);
            if (card) return `${zone}:${seat} ${nameOf(card)}`;
        }
    }
    const index = state.stack.findIndex((s) => s.id === instanceId);
    return index === -1 ? "(gone)" : `stack#${index}`;
}

/** CR 702.33d / 601.2h — a per-key count record, keys sorted so two equal
 *  records render alike; empty when there is none. An EMPTY record renders,
 *  as `{}`: it is a stored value, not the field's absence. */
function countRecordLabel(
    label: string,
    record: Record<string, number> | undefined
): string {
    if (record === undefined) return "";
    return ` ${label}{${Object.keys(record)
        .sort()
        .map((k) => `${k}=${record[k]}`)
        .join(" ")}}`;
}

/** CR 608.2h — a cost victim's last-known characteristics, keys sorted so
 *  two equal snapshots render alike; empty when there is none. */
function costSnapshotLabel(
    snapshot: StackItem["additionalSacrificeSnapshot"]
): string {
    if (!snapshot) return "";
    const keys = (Object.keys(snapshot) as (keyof typeof snapshot)[])
        .filter((k) => k !== "cardInstanceId" && snapshot[k] !== undefined)
        .sort();
    return ` lki{${keys
        .map((k) => `${k}=${JSON.stringify(snapshot[k])}`)
        .join(" ")}}`;
}

/** CR 608.2h — a departed source's last known information as its resolution
 *  reads it: the effective power, the characteristics of the raw record, its
 *  counters, the battlefield facts and the controller's seat. Empty when the
 *  item carries none. Never an instance id, which each build allocates for
 *  itself. */
function sourceLkiLabel(item: StackItem, seatOf: SeatOf): string {
    const lki = item.sourceLki;
    if (!lki) return "";
    const counters = Object.entries(lki.counters ?? {})
        .filter(([, n]) => n)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([kind, n]) => `${kind}=${n}`);
    const parts = [
        `power=${item.sourceLkiPower ?? "-"}`,
        `pt=${lki.power}/${lki.toughness}`,
        `types=${lki.types.join("+")}`,
        `subtypes=${(lki.subtypes ?? []).join("+")}`,
        `abilities=${(lki.staticAbilities ?? []).join("+")}`,
        `controller=${seatOf(lki.controllerId) ?? "?"}`,
        ...(counters.length > 0 ? [`counters{${counters.join(",")}}`] : []),
        ...(lki.isTapped ? ["tapped"] : []),
        ...(lki.isSummoningSick ? ["sick"] : []),
        ...(lki.damageMarked ? [`damage=${lki.damageMarked}`] : []),
    ];
    return ` sourceLki{${parts.join(" ")}}`;
}

/** The per-instance facts two same-named permanents can differ by. Empty for a
 *  pristine permanent, so the common label stays short. */
function facts(state: GameState, card: CardInstanceState): string {
    const out: string[] = [];
    if (card.isTapped) out.push("tapped");
    // CR 302.6 (issue #3516) — summoning sickness, which is what separates the
    // creature that JUST entered from its same-named twin. An entry trigger is
    // precisely a statement about which copy, so without this a rebuild that
    // bound the event to the wrong one fingerprints identically while its
    // resolution lands on a different permanent. Non-circular: it comes from
    // `lowerCard`'s own `summoningSick`, not from the `nth` this check exists
    // to audit.
    if (card.isSummoningSick) out.push("sick");
    if (card.damageMarked) out.push(`damage=${card.damageMarked}`);
    // CR 301.5 / 303.4 — an Aura or Equipment on it, counted from the other
    // side of the link (`attachedTo` lives on the attachment).
    const attached = state.players.reduce(
        (n, player) =>
            n +
            player.battlefield.filter((c) => c.attachedTo === card.id).length,
        0
    );
    if (attached > 0) out.push(`attached=${attached}`);
    const counters = Object.entries(card.counters ?? {})
        .filter(([, n]) => n)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([kind, n]) => `${kind}=${n}`);
    if (counters.length > 0) out.push(`counters{${counters.join(",")}}`);
    return out.length === 0 ? "" : ` {${out.join(" ")}}`;
}

/** The registry name of an instance, or its definition id when the registry
 *  has none — two unnamed objects must not collapse into one label. */
function nameOf(instance: CardInstanceState): string {
    const id = (instance.card as { id?: string }).id;
    if (!id) return "(unnamed)";
    return tryGetDefinition(id)?.name ?? id;
}
