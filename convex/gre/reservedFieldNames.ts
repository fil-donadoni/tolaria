// Convex reserves every object field name that starts with `$`: a document
// (or a query/mutation value) holding one is refused whole — "Field name
// $warriors starts with a '$', which is reserved." The engine's own data,
// however, has such keys: an Effect Script `capture` record is keyed by
// binding names (`capture: { $warriors: … }`), and an Op body that rides in
// the game state (a scheduled delayed trigger's inline body, a fired trigger's
// `delayedEffects`, a copy's linked trigger) carries those keys with it.
//
// This module is the codec both boundaries apply — the persisted document
// (`compactState` / `expandState`, `gre/serialize.ts`) and the wire
// projection (`projectPublicState` / `projectFullState`, read back by the
// Brain's `projectedToGameState`) — so the in-memory state keeps the authored
// keys and no reader of a `capture` record changes.
//
// The escape prefixes `~` to every key matching /^~*\$/ and the unescape
// strips one `~` from every key matching /^~+\$/: a bijection on all strings,
// so a key that merely LOOKS escaped (`~$x`, never written by the engine)
// still round-trips. Copy-on-write: a subtree with no such key is returned as
// the same object, so a document without one costs a read-only walk.

const ESCAPE = "~";

function needsEscape(key: string): boolean {
    let i = 0;
    while (key.charCodeAt(i) === 126 /* ~ */) i++;
    return key.charCodeAt(i) === 36 /* $ */;
}

function isEscaped(key: string): boolean {
    return key.charCodeAt(0) === 126 /* ~ */ && needsEscape(key);
}

function rewriteKeys(
    value: unknown,
    test: (key: string) => boolean,
    rename: (key: string) => string
): unknown {
    if (Array.isArray(value)) {
        let out: unknown[] | undefined;
        for (let i = 0; i < value.length; i++) {
            const item = value[i];
            const next = rewriteKeys(item, test, rename);
            if (next !== item) {
                out ??= value.slice();
                out[i] = next;
            }
        }
        return out ?? value;
    }
    if (value === null || typeof value !== "object") return value;
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) return value;
    const source = value as Record<string, unknown>;
    const keys = Object.keys(source);
    let changed = false;
    const nextValues: unknown[] = new Array(keys.length);
    for (let i = 0; i < keys.length; i++) {
        const key = keys[i];
        const item = source[key];
        const next = rewriteKeys(item, test, rename);
        nextValues[i] = next;
        if (next !== item || test(key)) changed = true;
    }
    if (!changed) return value;
    const out: Record<string, unknown> = {};
    for (let i = 0; i < keys.length; i++) {
        const key = keys[i];
        out[test(key) ? rename(key) : key] = nextValues[i];
    }
    return out;
}

/** Rewrite every `$`-led object key under `value` so Convex accepts it. */
export function escapeReservedFieldNames<T>(value: T): T {
    return rewriteKeys(value, needsEscape, (k) => ESCAPE + k) as T;
}

/** The inverse of {@link escapeReservedFieldNames}. A value that was never
 *  escaped (no key matches /^~+\$/) comes back unchanged. */
export function unescapeReservedFieldNames<T>(value: T): T {
    return rewriteKeys(value, isEscaped, (k) => k.slice(1)) as T;
}
