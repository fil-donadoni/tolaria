// CR 608.2 (issue #5525) — the RESOLUTION CHECKPOINT of an object on
// the stack, lowered into a `ScenarioSpec` and rebuilt from one.
//
// An object partway through resolving carries two facts a declared stack did
// not use to hold: WHERE its body stopped (`StackItem.resolutionStep` — a
// `resolveSteps` index, or an Effect Script's pre-order Op position) and the
// ANSWERS already collected inside this resolution (`collectedChoices`, keyed
// `${step}:${choiceId}`, every value a flat `string[]`). The Pending Choice
// the position is suspended on is deliberately NOT declared: the engine's
// resume contract is "re-run the checkpointed Op, which reads its answer from
// `collectedChoices` or re-enqueues the same choice", so the rebuild replays
// the checkpoint and the choice regenerates with its live candidate list
// (`buildStateFromScenario` → `resolveTopOfStack`).
//
// The collected answers are where the ids live, and they are flat strings:
// a snapshot binding is `[power, toughness, controller, id, manaValue, owner,
// …]`, a picks binding is instance ids, a number binding a tagged numeral.
// Instance ids are plain numerals too (`allocInstanceId`), so a value can
// NEVER be classified by looking at it — "2" is a power or the second object
// allocated. Each entry is classified by the FAMILY of the binding its key
// names, read off the script's own declarations (`bindingDeclarationsOf`, the
// same authority the static validator types refs with). A key whose family
// this module cannot establish is refused BY NAME, never carried verbatim:
// a numeral copied across a rebuild that reassigns every id would read as a
// different object with nothing reporting it. The keys the interpreter writes
// on its own account (a cascade's walk, a resolve-time cast's offer and
// targets) are declared by no Op; their layout is the writer's own table,
// `INTERNAL_ANSWER_KEYS`.

import type { EffectOp } from "../cards/types";
import type { StackItem } from "./state";
import { tryGetDefinition } from "../cards";
import { bindingDeclarationsOf } from "./effects/validate";
import { childOpArrays } from "./ai/effectOpChildren";
import { effectScriptOfStackItem } from "./stackItemScript";
import {
    INTERNAL_ANSWER_KEYS,
    SNAP_CONTROLLER,
    SNAP_ID,
    SNAP_OWNER,
} from "./effects/interpreter";
import type {
    ScenarioEventValue,
    ScenarioObjectRef,
    ScenarioResolutionCheckpoint,
} from "../debugScenarioSpec";

/** The families a binding declaration can join (`validate.ts`'s
 *  `BindingKind`, read through the exported declaration row). */
type BindingFamily = ReturnType<
    typeof bindingDeclarationsOf
>[number]["binding"];

/** The two implicit snapshot bindings every Effect Script seeds on a fresh
 *  entry (`seedSourceBindings`): never declared by an Op, always a snapshot. */
const IMPLICIT_SNAPSHOT_BINDINGS = new Set(["$source", "$host"]);

/** Snapshot slots holding a PLAYER id (controller, owner — `""` when the
 *  snapshotted object had none) and the slot holding the snapshotted object's
 *  own id (an instance id for a permanent / card target, the PLAYER's id for a
 *  player target) — the interpreter's own layout constants, never a copy. */
const SNAPSHOT_PLAYER_SLOTS = new Set([SNAP_CONTROLLER, SNAP_OWNER]);
const SNAPSHOT_ID_SLOT = SNAP_ID;

export type CollectedAnswerLoweringPorts = {
    /** One live instance id → the spec's reference, or `undefined` when the
     *  spec cannot name the object (a refusal, never a dropped slot). */
    object: (instanceId: string) => ScenarioObjectRef | undefined;
    /** One live player id → its seat, or `undefined` for no such player. */
    player: (playerId: string) => "me" | "opp" | undefined;
};

export type CollectedAnswerRebuildPorts = {
    object: (ref: ScenarioObjectRef) => string;
    player: (seat: "me" | "opp") => string;
};

export type ResolutionCheckpointLowering =
    | { ok: true; checkpoint: ScenarioResolutionCheckpoint }
    | {
          /** Every blocking fact, in the stack blocker's `field` vocabulary:
           *  `collectedChoices:<key>` per answer the spec cannot carry. */
          ok: false;
          fields: string[];
          /** The subset of `fields` whose layout IS known and which still
           *  names an object or player the spec cannot place (a card in a
           *  library, a token that has left the battlefield): refused by
           *  design, where the rest are a key with no layout yet. */
          unplaceable: string[];
      };

// Moved to a leaf module so the client Bot view reads it without the validator;
// re-exported for this module's callers.
export { effectScriptOfStackItem };

/** Every binding name a script declares, anywhere in its nested tree, with
 *  the family its declaring Op gives it. A name declared twice under two
 *  families (legal across sibling scopes) is recorded as ambiguous and
 *  refused like an unknown one — the key does not say which Op wrote it. */
export function collectedAnswerFamilies(
    script: readonly EffectOp[] | undefined
): Map<string, BindingFamily | "ambiguous"> {
    return bindingFamiliesOf([script]);
}

/** CR 608.2h / 607.2a — the families of every binding ANY Effect Script on a
 *  card's definition declares (its spell script, every activated and
 *  triggered ability's), for the rows its abilities capture onto the card
 *  (`CardInstanceState.capturedBindings`): the capture persists a binding its
 *  own script declared, and the row names no ability. A name two scripts
 *  declare under two families is ambiguous, as within one script. An
 *  imperative body, a definition the catalogue does not hold, and every
 *  script this does not read (a back face, an adventure or split half, a
 *  granted ability, a delayed trigger's body) declare nothing, so a row only
 *  they wrote has no family and REFUSES: the expected outcome, never a
 *  guess. */
export function definitionBindingFamilies(
    cardId: string | undefined
): Map<string, BindingFamily | "ambiguous"> {
    const def = cardId ? tryGetDefinition(cardId) : undefined;
    if (!def) return new Map();
    const scripts: (readonly EffectOp[] | undefined)[] = [def.effects];
    const activatedList = def.activatedAbilities ?? [];
    for (let i = 0; i < activatedList.length; i++) {
        scripts.push(activatedList[i].effects);
    }
    const triggeredList = def.triggeredAbilities ?? [];
    for (let i = 0; i < triggeredList.length; i++) {
        scripts.push(triggeredList[i].effects);
    }
    return bindingFamiliesOf(scripts);
}

function bindingFamiliesOf(
    scripts: readonly (readonly EffectOp[] | undefined)[]
): Map<string, BindingFamily | "ambiguous"> {
    const families = new Map<string, BindingFamily | "ambiguous">();
    const walk = (ops: readonly EffectOp[]): void => {
        for (let i = 0; i < ops.length; i++) {
            const op = ops[i];
            const record = op as unknown as Record<string, unknown>;
            const declarationList = bindingDeclarationsOf(op.op);
            for (let j = 0; j < declarationList.length; j++) {
                const declaration = declarationList[j];
                const name = record[declaration.field];
                if (typeof name !== "string") continue;
                const known = families.get(name);
                families.set(
                    name,
                    known === undefined || known === declaration.binding
                        ? declaration.binding
                        : "ambiguous"
                );
            }
            const childList = childOpArrays(op);
            for (let j = 0; j < childList.length; j++) {
                const child = childList[j];
                walk(child);
            }
        }
    };
    for (let i = 0; i < scripts.length; i++) {
        const script = scripts[i];
        if (script) walk(script);
    }
    return families;
}

/** `${step}:${choiceId}` → the choice id (which may itself contain `:`). */
function choiceIdOfKey(key: string): string {
    const colon = key.indexOf(":");
    return colon === -1 ? key : key.slice(colon + 1);
}

/**
 * Lower one checkpointed stack item's resolution state. `item` is the TOP of
 * the stack with `resolutionStep` set (the caller's precondition — CR 608.1,
 * only the top object resolves); every collected answer is classified by its
 * key's binding family and lowered slot by slot, or the whole checkpoint
 * refuses, naming each key it could not carry.
 */
export function lowerResolutionCheckpoint(
    item: StackItem,
    ports: CollectedAnswerLoweringPorts
): ResolutionCheckpointLowering {
    const step = item.resolutionStep;
    if (step === undefined)
        return { ok: false, fields: ["resolutionStep"], unplaceable: [] };
    const families = collectedAnswerFamilies(effectScriptOfStackItem(item));
    const collected: Record<string, ScenarioEventValue[]> = {};
    const fields: string[] = [];
    const unplaceable: string[] = [];
    const entries2 = Object.entries(item.collectedChoices ?? {}).sort(
        ([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)
    );
    for (let i = 0; i < entries2.length; i++) {
        const [key, values] = entries2[i];
        const lowered = lowerAnswer(key, values, families, ports);
        if (lowered === "no-layout" || lowered === "unplaceable") {
            fields.push(`collectedChoices:${key}`);
            if (lowered === "unplaceable") {
                unplaceable.push(`collectedChoices:${key}`);
            }
        } else collected[key] = lowered;
    }
    if (fields.length > 0) return { ok: false, fields, unplaceable };
    return {
        ok: true,
        checkpoint: {
            step,
            ...(Object.keys(collected).length > 0 ? { collected } : {}),
        },
    };
}

/** The families `lowerBindingRow` lowers; any other (`list`, `iterated`,
 *  ambiguous, absent) has no per-entry shape. */
const LOWERABLE_FAMILIES = new Set<BindingFamily | "ambiguous" | undefined>([
    "snapshot",
    "picks",
    "player",
    "number",
    "boolean",
]);

/** One collected answer: a declared binding by its family, else an
 *  interpreter-written key by its writer's layout (`INTERNAL_ANSWER_KEYS`).
 *  `"no-layout"` when neither says what the values are; `"unplaceable"` when
 *  one does and a value names what the ports cannot. */
function lowerAnswer(
    key: string,
    values: string[],
    families: Map<string, BindingFamily | "ambiguous">,
    ports: CollectedAnswerLoweringPorts
): ScenarioEventValue[] | "no-layout" | "unplaceable" {
    // An EMPTY answer carries no id whatever its key (`lowerBindingRow`'s
    // own first rule): nothing in it needs a layout to be placed.
    if (values.length === 0) return [];
    const name = choiceIdOfKey(key);
    const declared = IMPLICIT_SNAPSHOT_BINDINGS.has(name)
        ? "snapshot"
        : families.get(name);
    if (declared !== undefined) {
        if (!LOWERABLE_FAMILIES.has(declared)) return "no-layout";
        return lowerBindingRow(name, values, families, ports) ?? "unplaceable";
    }
    const internal = INTERNAL_ANSWER_KEYS.find((row) => row.pattern.test(name));
    if (internal === undefined) return "no-layout";
    const out: ScenarioEventValue[] = [];
    for (let i = 0; i < values.length; i++) {
        const value = values[i];
        const slots = internal.slots;
        if (slots[Math.min(i, slots.length - 1)] === "scalar") {
            out.push({ kind: "scalar", value });
            continue;
        }
        const ref = ports.object(value);
        if (ref === undefined) return "unplaceable";
        out.push({ kind: "object", ref });
    }
    return out;
}

/** One binding row, lowered slot by slot by the FAMILY its `name` declares
 *  (module header): a player slot to its seat, an object slot to the spec's
 *  reference, the rest as scalars; `undefined` when the family is unknown,
 *  ambiguous or a list, or a slot names what the ports cannot. Shared by the
 *  resolution checkpoint's collected answers and a card's captured rows
 *  (`CardInstanceState.capturedBindings`). */
export function lowerBindingRow(
    name: string,
    values: string[],
    families: Map<string, BindingFamily | "ambiguous">,
    ports: CollectedAnswerLoweringPorts
): ScenarioEventValue[] | undefined {
    // An EMPTY answer carries no id whatever its family: a barred pick
    // (`choiceFeedsBarredAction`), a `choice` that found nothing to offer.
    if (values.length === 0) return [];
    const family = IMPLICIT_SNAPSHOT_BINDINGS.has(name)
        ? "snapshot"
        : families.get(name);
    const scalar = (value: string): ScenarioEventValue => ({
        kind: "scalar",
        value,
    });
    const player = (value: string): ScenarioEventValue | undefined => {
        if (value === "") return scalar(value);
        const seat = ports.player(value);
        return seat ? { kind: "player", seat } : undefined;
    };
    const object = (value: string): ScenarioEventValue | undefined => {
        const ref = ports.object(value);
        return ref ? { kind: "object", ref } : undefined;
    };
    switch (family) {
        case "snapshot": {
            const out: ScenarioEventValue[] = [];
            for (let slot = 0; slot < values.length; slot++) {
                const value = values[slot];
                const lowered = SNAPSHOT_PLAYER_SLOTS.has(slot)
                    ? player(value)
                    : slot === SNAPSHOT_ID_SLOT
                      ? (object(value) ?? player(value))
                      : scalar(value);
                if (lowered === undefined) return undefined;
                out.push(lowered);
            }
            return out;
        }
        case "picks": {
            const out: ScenarioEventValue[] = [];
            for (let i = 0; i < values.length; i++) {
                const value = values[i];
                const lowered = object(value);
                if (lowered === undefined) return undefined;
                out.push(lowered);
            }
            return out;
        }
        case "player": {
            const out: ScenarioEventValue[] = [];
            for (let i = 0; i < values.length; i++) {
                const value = values[i];
                const lowered = player(value);
                if (lowered === undefined) return undefined;
                out.push(lowered);
            }
            return out;
        }
        case "number":
        case "boolean":
            return values.map(scalar);
        // `list` / `iterated` have no per-entry shape this module can vouch
        // for; an unknown or ambiguous name has no family at all. All refuse.
        default:
            return undefined;
    }
}

/** The inverse: every declared answer back to the engine's flat `string[]`,
 *  with each reference resolved against the REBUILT board. A declared kind
 *  this store never writes (`objects`, `target`) is a spec no lowering
 *  produced, and throws. */
export function rebuildCollectedChoices(
    declared: ScenarioResolutionCheckpoint,
    ports: CollectedAnswerRebuildPorts
): Record<string, string[]> | undefined {
    if (!declared.collected) return undefined;
    const out: Record<string, string[]> = {};
    const entries2 = Object.entries(declared.collected);
    for (let i = 0; i < entries2.length; i++) {
        const [key, values] = entries2[i];
        out[key] = values.map((value) => {
            switch (value.kind) {
                case "scalar":
                    return String(value.value);
                case "player":
                    return ports.player(value.seat);
                case "object":
                    return ports.object(value.ref);
                default:
                    throw new Error(
                        `buildStateFromScenario: the collected answer "${key}" declares a "${value.kind}" value, which a resolution checkpoint never carries.`
                    );
            }
        });
    }
    return out;
}
