/**
 * The READ SET of a trigger closure (ADR 0182 §6): every field of the event,
 * the source view and the state view the closure looked at while answering.
 *
 * A Proxy wraps each argument and records the path of every property read —
 * an absent field included, since a closure that tests `event.isToken` reads
 * it whether or not the corpus ever set it. Array indices collapse to `[]`,
 * so `state.players[0].battlefield[3].types` and every sibling read the same
 * path `state.players[].battlefield[].types`. Inherited members (`find`,
 * `includes`, `length`) are not fields and are not recorded; the indices those
 * methods walk are.
 *
 * The equivalence run refuses a closure whose read set leaves the corpus's
 * VARIED paths (`variedPaths`): an answer that never saw a field change
 * proves nothing about that field.
 */

export type ReadRoot = "event" | "self" | "state";

/** One answer of a closure: its boolean, or that it threw. */
export type Answer = "1" | "0" | "E";

const INDEX = /^\d+$/;

function childPath(path: string, key: string): string {
    return INDEX.test(key) ? `${path}[]` : `${path}.${key}`;
}

function isRecordable(target: object, key: string | symbol): key is string {
    if (typeof key !== "string") return false;
    if (Array.isArray(target) && key === "length") return false;
    if (Object.prototype.hasOwnProperty.call(target, key)) return true;
    // An absent field is a read too; an inherited member is not a field.
    return !(key in target);
}

function track(value: unknown, path: string, reads: Set<string>): unknown {
    if (value === null || typeof value !== "object") return value;
    return new Proxy(value as object, {
        get(target, key, receiver) {
            const got = Reflect.get(target, key, receiver);
            if (!isRecordable(target, key)) return got;
            const at = childPath(path, key);
            reads.add(at);
            return track(got, at, reads);
        },
        has(target, key) {
            if (typeof key === "string") reads.add(childPath(path, key));
            return Reflect.has(target, key);
        },
        ownKeys(target) {
            reads.add(`${path}.*`);
            return Reflect.ownKeys(target);
        },
    });
}

type Closure = (event: never, self: never, state?: never) => unknown;

/** Runs `fn` on proxied arguments; returns its answer and adds every path it
 *  read to `reads`. */
export function traceAnswer(
    fn: Closure,
    event: unknown,
    self: unknown,
    state: unknown,
    reads: Set<string>
): Answer {
    try {
        const out = (fn as (e: unknown, s: unknown, t: unknown) => unknown)(
            track(event, "event", reads),
            track(self, "self", reads),
            track(state, "state", reads)
        );
        return out ? "1" : "0";
    } catch {
        return "E";
    }
}

/** The answer alone, untraced — for signatures, where speed matters. */
export function answer(
    fn: Closure,
    event: unknown,
    self: unknown,
    state: unknown
): Answer {
    try {
        return (fn as (e: unknown, s: unknown, t: unknown) => unknown)(
            event,
            self,
            state
        )
            ? "1"
            : "0";
    } catch {
        return "E";
    }
}

/** Every path of `value`, rooted at `root`, with the JSON of the value found
 *  there — the input `variedPaths` counts distinct values over. A path that
 *  appears in one case and not another holds `undefined` in the second. An
 *  object's or array's `<path>.*` holds its own keys in enumeration order:
 *  what a closure enumerating it (`Object.entries`, a `for … in`) reads. */
export function collectPaths(
    value: unknown,
    root: string,
    into: Map<string, Set<string>>
): void {
    const seen = new Map<string, string[]>();
    walk(value, root, seen);
    for (const [path, values] of seen) {
        let set = into.get(path);
        if (set === undefined) {
            set = new Set();
            into.set(path, set);
        }
        for (const v of values) set.add(v);
    }
}

function walk(value: unknown, path: string, seen: Map<string, string[]>) {
    const list = seen.get(path) ?? [];
    list.push(stableJson(value));
    seen.set(path, list);
    if (value === null || typeof value !== "object") return;
    const keys = seen.get(`${path}.*`) ?? [];
    keys.push(JSON.stringify(Object.keys(value)));
    seen.set(`${path}.*`, keys);
    if (Array.isArray(value)) {
        for (const item of value) walk(item, `${path}[]`, seen);
        return;
    }
    for (const [key, child] of Object.entries(value)) {
        walk(child, `${path}.${key}`, seen);
    }
}

/** JSON with sorted keys; a function renders as its source, each line's
 *  indentation dropped: a body the rewrite nests at another depth is printed
 *  indented for that depth, and is the same body. A multi-line template
 *  literal loses its indentation too: harmless for a trigger closure. */
export function stableJson(value: unknown): string {
    if (value === undefined) return "undefined";
    if (typeof value === "function")
        return `fn:${value.toString().replace(/\n[ \t]+/g, "\n")}`;
    if (value === null || typeof value !== "object")
        return JSON.stringify(value);
    if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
    const keys = Object.keys(value).sort();
    return `{${keys
        .filter((k) => (value as Record<string, unknown>)[k] !== undefined)
        .map(
            (k) =>
                `${JSON.stringify(k)}:${stableJson((value as Record<string, unknown>)[k])}`
        )
        .join(",")}}`;
}
