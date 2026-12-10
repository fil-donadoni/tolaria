/**
 * The differential equivalence run of the trigger migration (ADR 0182 §6):
 * does the ability a Trigger Descriptor expands to answer exactly as the
 * ability it replaces?
 *
 * Two parts, both required:
 *
 *  1. **Answers.** On every corpus case of every event the ability listens
 *     to, the firing test (`matches`, which carries the check-time half of an
 *     intervening "if") and its resolution-time half (`interveningIf`) give
 *     the same answer — or both throw.
 *  2. **Read set.** Every path either closure read is one the corpus varies
 *     (`variedPaths`). A closure that read a field the corpus holds constant
 *     is REFUSED, whatever its answers: they never saw that field change.
 *
 * Every other field must be equal too, functions by source text: the event
 * set, the body, the target, every restated field a reader consults (`gate`,
 * `etbAbility`, `phaseScope`, … — the Bot reads them, so a delta there is a
 * behaviour change). Only the fields that describe where the ability came
 * from and that no engine or Bot code reads (`IGNORED_FIELDS`) may differ.
 */

import type {
    GameEventType,
    TriggeredAbility,
} from "../../../convex/cards/types";
import { buildCorpus, variedPaths } from "./corpus";
import {
    firesOnOwnDeparture,
    isEtbAbility,
} from "../../../convex/gre/ai/triggerHead";
import { stableJson, traceAnswer, type Answer } from "./readSet";

/**
 * What the Bot reads off an ability's head (`convex/gre/ai/triggerHead.ts`):
 * whether it is an ETB Ability, and whether it fires on its own source
 * leaving (`cardScriptValue.ts` grounds such a script in the graveyard). A
 * head the old ability lacked may change either reading — a Bot behaviour
 * change no corpus answer shows, so it is a disagreement.
 */
export function botReadings(ability: TriggeredAbility): string {
    const etb = isEtbAbility(ability);
    const departure =
        ability.head !== undefined && firesOnOwnDeparture(ability.head);
    return `etb=${etb} own-departure=${departure}`;
}

/** Never compared field by field: the head a descriptor expanded from and
 *  the factory arguments stamped for the gold comparison. No engine code reads
 *  them; the Bot reads the head, and what it reads is compared below as
 *  {@link botReadings}. */
export const IGNORED_FIELDS: ReadonlySet<string> = new Set([
    "head",
    "headCondition",
    "headNarrow",
    "headless",
    "factoryHead",
]);

/** The closures compared by their answers on the corpus. */
const ANSWERED_FIELDS = ["matches", "interveningIf"] as const;

export interface Disagreement {
    readonly field: string;
    readonly detail: string;
}

export interface EquivalenceResult {
    readonly equivalent: boolean;
    /** Corpus cases run, each answered by both abilities. */
    readonly casesCompared: number;
    readonly disagreements: readonly Disagreement[];
    /** Paths read by either closure that the corpus does not vary. */
    readonly unvariedReads: readonly string[];
}

export function eventsOf(ability: TriggeredAbility): GameEventType[] {
    return [ability.event].flat().slice().sort() as GameEventType[];
}

/** The union of the varied paths of `types`; `event.type` always varies, the
 *  event set itself being compared field by field. */
function variedFor(types: readonly GameEventType[]): Set<string> {
    const out = new Set<string>(["event.type"]);
    for (const t of types) for (const p of variedPaths(t)) out.add(p);
    return out;
}

/** Whether a read path is one the corpus varies. */
function covered(path: string, varied: ReadonlySet<string>): boolean {
    return varied.has(path);
}

/** Compares `next` (expanded from a descriptor) against `old`. */
export function compareAbilities(
    old: TriggeredAbility,
    next: TriggeredAbility
): EquivalenceResult {
    const disagreements: Disagreement[] = [];
    const oldEvents = eventsOf(old);
    const nextEvents = eventsOf(next);
    if (oldEvents.join() !== nextEvents.join())
        disagreements.push({
            field: "event",
            detail: `${oldEvents.join("+")} vs ${nextEvents.join("+")}`,
        });

    const corpus = buildCorpus();
    const reads = new Set<string>();
    let casesCompared = 0;
    const missingTypes = oldEvents.filter((t) => !corpus.has(t));
    if (missingTypes.length > 0)
        disagreements.push({
            field: "event",
            detail: `no corpus for ${missingTypes.join("+")}`,
        });
    for (const field of ANSWERED_FIELDS) {
        const a: unknown = old[field];
        const b: unknown = next[field];
        if (a === undefined && b === undefined) continue;
        if (typeof a !== "function" || typeof b !== "function") {
            disagreements.push({
                field,
                detail: `${a === undefined ? "absent" : "present"} vs ${b === undefined ? "absent" : "present"}`,
            });
            continue;
        }
        let first: string | undefined;
        let count = 0;
        for (const type of oldEvents) {
            for (const c of corpus.get(type) ?? []) {
                const x: Answer = traceAnswer(
                    a as never,
                    c.event,
                    c.self,
                    c.state,
                    reads
                );
                const y: Answer = traceAnswer(
                    b as never,
                    c.event,
                    c.self,
                    c.state,
                    reads
                );
                if (field === "matches") casesCompared++;
                if (x !== y) {
                    count++;
                    first ??= `${c.world} ${stableJson(c.event)}: ${x} vs ${y}`;
                }
            }
        }
        if (first !== undefined)
            disagreements.push({
                field,
                detail: `${count} case(s), first: ${first}`,
            });
    }

    const botOld = botReadings(old);
    const botNext = botReadings(next);
    if (botOld !== botNext)
        disagreements.push({
            field: "bot reading",
            detail: `${botOld} vs ${botNext}`,
        });

    const keys = new Set([...Object.keys(old), ...Object.keys(next)]);
    for (const key of [...keys].sort()) {
        if (IGNORED_FIELDS.has(key) || key === "event") continue;
        if ((ANSWERED_FIELDS as readonly string[]).includes(key)) continue;
        const a = stableJson((old as unknown as Record<string, unknown>)[key]);
        const b = stableJson((next as unknown as Record<string, unknown>)[key]);
        if (a !== b)
            disagreements.push({
                field: key,
                detail: `${clip(a)} vs ${clip(b)}`,
            });
    }

    const varied = variedFor(oldEvents);
    const unvariedReads = [...reads].filter((p) => !covered(p, varied)).sort();
    return {
        equivalent: disagreements.length === 0 && unvariedReads.length === 0,
        casesCompared,
        disagreements,
        unvariedReads,
    };
}

function clip(s: string): string {
    return s.length > 80 ? `${s.slice(0, 77)}...` : s;
}
