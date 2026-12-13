// Continuous "trigger-suppression" static effects — "<objects> entering [or
// dying] don't cause abilities to trigger" (the Torpor Orb family).
//
// CR 603.2 — an ability triggers when a game event matches its trigger event.
// A `StaticTriggerSuppression` (`convex/cards/types.ts`) on a battlefield
// permanent stops a matching object's entering or dying from being such an
// event: `withoutSuppressedTriggerEvents` removes those events from the batch
// `collectTriggers` scans, BEFORE any source is checked, so every trigger
// source honours it alike — battlefield, graveyard and exile abilities,
// emblems and delayed triggers. An event of an object the filter does not
// match stays, so a "one or more" batch trigger still fires off the rest.
//
// No CR rule names the clause; the timing is the triggers' own:
//   - entering looks FORWARD (CR 603.6a — all permanents on the battlefield
//     after the event, newcomers included): a suppressor entering with the
//     creature suppresses, one leaving at the same time does not.
//   - dying looks BACK (CR 603.10a — a leaves-the-battlefield ability uses
//     the abilities that existed immediately before the event): a suppressor
//     dying with the creature still suppresses, its own death included. The
//     death's PERMANENT_LEFT goes with it, so a "leaves the battlefield"
//     ability does not trigger off a creature dying either.
// The object is read as it exists on the battlefield (CR 611.3c): the live
// permanent for entering, the departure snapshot (last known information) for
// dying. Replacement effects and "as enters" statics are not triggers
// (CR 603.6d) and never pass through here.
//
// Read live, like `activation-restriction`: nothing is materialized, so the
// effect ends the moment its source leaves or loses its abilities (CR 611.3b,
// 613.1f).

import { tryGetDefinition } from "../cards";
import { matchesPermanentFilter } from "../cards/filters";
import type { MatchablePermanent } from "../cards/filters";
import type {
    CardDefinition,
    CreatureDiedEvent,
    GameEvent,
    StaticTriggerSuppression,
} from "../cards/types";
import { abilitiesSuppressed } from "./constants";
import { lookBackSelf } from "./copy";
import type { CardInstanceState, GameState } from "./state/declarations";

/** One live suppressor: the static and the permanent that carries it. */
interface Suppressor {
    effect: StaticTriggerSuppression;
    source: CardInstanceState;
}

/** The `trigger-suppression` statics a definition declares, memoised per
 *  definition OBJECT: `collectTriggers` runs after every action, so an
 *  ordinary board must cost one lookup per permanent and no more. */
const SUPPRESSIONS_OF = new WeakMap<
    CardDefinition,
    readonly StaticTriggerSuppression[]
>();

function suppressionsOf(
    def: CardDefinition
): readonly StaticTriggerSuppression[] {
    let found = SUPPRESSIONS_OF.get(def);
    if (!found) {
        found = (def.staticEffects ?? []).filter(
            (e): e is StaticTriggerSuppression & typeof e =>
                e.kind === "trigger-suppression"
        );
        SUPPRESSIONS_OF.set(def, found);
    }
    return found;
}

/** CR 613.1f — a permanent that lost all abilities suppresses nothing. */
function pushSuppressors(source: CardInstanceState, out: Suppressor[]): void {
    if (abilitiesSuppressed(source)) return;
    const cardId = (source.card as { id?: string }).id;
    const def = cardId ? tryGetDefinition(cardId) : null;
    if (!def) return;
    const effects = suppressionsOf(def);
    for (let i = 0; i < effects.length; i++) {
        out.push({ effect: effects[i], source });
    }
}

/** The suppressors on the battlefield right now — the set an entering event
 *  is judged by (CR 603.6a, look-forward). */
function battlefieldSuppressors(state: GameState): Suppressor[] {
    const out: Suppressor[] = [];
    const playerList = state.players;
    for (let i = 0; i < playerList.length; i++) {
        const bf = playerList[i].battlefield;
        for (let j = 0; j < bf.length; j++) pushSuppressors(bf[j], out);
    }
    return out;
}

/** CR 603.10a — the suppressors that left the battlefield in this batch, as
 *  they last existed there (`lookBackSelf`), found in their destination zone. */
function departedSuppressors(
    state: GameState,
    events: readonly GameEvent[]
): Suppressor[] {
    const out: Suppressor[] = [];
    for (let i = 0; i < events.length; i++) {
        const ev = events[i];
        if (ev.type !== "PERMANENT_LEFT") continue;
        const departed = findInZone(state, ev.instanceId, ev.toZone);
        if (departed) pushSuppressors(lookBackSelf(state, departed), out);
    }
    return out;
}

function findInZone(
    state: GameState,
    id: string,
    zone: "graveyard" | "exile" | "hand" | "library"
): CardInstanceState | undefined {
    const playerList = state.players;
    for (let i = 0; i < playerList.length; i++) {
        const p = playerList[i];
        const pile =
            zone === "graveyard"
                ? p.graveyard
                : zone === "exile"
                  ? p.exile
                  : zone === "hand"
                    ? p.hand
                    : p.library;
        const hit = pile.find((c) => c.id === id);
        if (hit) return hit;
    }
    return undefined;
}

function findOnBattlefield(
    state: GameState,
    id: string
): CardInstanceState | undefined {
    const playerList = state.players;
    for (let i = 0; i < playerList.length; i++) {
        const hit = playerList[i].battlefield.find((c) => c.id === id);
        if (hit) return hit;
    }
    return undefined;
}

/** CR 603.10a — the dying creature as it last existed on the battlefield, from
 *  the departure snapshot the death event carries. */
function diedAsMatchable(ev: CreatureDiedEvent): MatchablePermanent {
    return {
        id: ev.creatureInstanceId,
        types: ev.creatureTypes,
        subtypes: ev.creatureSubtypes ?? [],
        staticAbilities: ev.creatureKeywords ?? [],
        controllerId: ev.creatureControllerId,
    };
}

function anySuppresses(
    suppressors: readonly Suppressor[],
    kind: StaticTriggerSuppression["events"][number],
    subject: MatchablePermanent
): boolean {
    for (let i = 0; i < suppressors.length; i++) {
        const { effect, source } = suppressors[i];
        if (!effect.events.includes(kind)) continue;
        if (
            matchesPermanentFilter(subject, effect.filter, {
                selfInstanceId: source.id,
                selfControllerId: source.controllerId,
            })
        ) {
            return true;
        }
    }
    return false;
}

/** CR 603.2 — `events` without the entering / dying events a live
 *  `trigger-suppression` static stops from causing abilities to trigger. The
 *  same array is returned when nothing is suppressed (the common board pays
 *  one scan for statics and allocates nothing). */
export function withoutSuppressedTriggerEvents(
    state: GameState,
    events: GameEvent[]
): GameEvent[] {
    let entersOrDies = false;
    for (let i = 0; i < events.length; i++) {
        const t = events[i].type;
        if (t === "PERMANENT_ENTERED" || t === "CREATURE_DIED") {
            entersOrDies = true;
            break;
        }
    }
    if (!entersOrDies) return events;

    const current = battlefieldSuppressors(state);
    const departed = departedSuppressors(state, events);
    if (current.length === 0 && departed.length === 0) return events;
    const lookBack = departed.length === 0 ? current : current.concat(departed);

    const dropped = new Set<GameEvent>();
    const diedIds = new Set<string>();
    for (let i = 0; i < events.length; i++) {
        const ev = events[i];
        if (ev.type === "PERMANENT_ENTERED") {
            if (current.length === 0) continue;
            // CR 611.3c — the permanent as it exists on the battlefield.
            const entered = findOnBattlefield(state, ev.instanceId);
            if (!entered) continue;
            if (anySuppresses(current, "PERMANENT_ENTERED", entered)) {
                dropped.add(ev);
            }
        } else if (ev.type === "CREATURE_DIED") {
            if (anySuppresses(lookBack, "CREATURE_DIED", diedAsMatchable(ev))) {
                dropped.add(ev);
                diedIds.add(ev.creatureInstanceId);
            }
        }
    }
    if (dropped.size === 0) return events;
    // CR 700.4 — dying IS leaving the battlefield for a graveyard: the same
    // departure's PERMANENT_LEFT is caused by the creature dying too.
    if (diedIds.size > 0) {
        for (let i = 0; i < events.length; i++) {
            const ev = events[i];
            if (
                ev.type === "PERMANENT_LEFT" &&
                ev.toZone === "graveyard" &&
                diedIds.has(ev.instanceId)
            ) {
                dropped.add(ev);
            }
        }
    }
    return events.filter((ev) => !dropped.has(ev));
}
