/**
 * CR 608.2c — the sweep behind a set named back ("Destroy those creatures."):
 * a `forEach { set: "bound" }` walks the permanents an earlier `forEach` of the
 * same script froze under its `bindAll`. Every reader that asks what a script
 * sweeps asks here which battlefield set the name stands for.
 */

import type { EffectForEachSelector, EffectOp } from "../../cards/types";

type SweepSelector = Extract<EffectForEachSelector, { set: "permanents" }>;

/** The name `op` gives the battlefield set it sweeps, with that set. */
export function namedSweepOf(
    op: EffectOp
): { readonly name: string; readonly select: SweepSelector } | undefined {
    return op.op === "forEach" &&
        op.bindAll !== undefined &&
        op.select.set === "permanents"
        ? { name: op.bindAll, select: op.select }
        : undefined;
}

/** Each named sweep of `ops`, by name. */
export function namedSweepsOf(
    ops: readonly EffectOp[]
): ReadonlyMap<string, SweepSelector> {
    const sweeps = new Map<string, SweepSelector>();
    for (let i = 0; i < ops.length; i++) {
        const named = namedSweepOf(ops[i]);
        if (named !== undefined) sweeps.set(named.name, named.select);
    }
    return sweeps;
}

/** `op`, a set it names back replaced by the sweep that set is; `op` itself
 *  when it names none of `sweeps`. */
export function readAsSweep<T extends EffectOp>(
    op: T,
    sweeps: ReadonlyMap<string, SweepSelector>
): T {
    if (op.op !== "forEach" || op.select.set !== "bound") return op;
    const select = sweeps.get(op.select.ref);
    return select === undefined ? op : { ...op, select };
}
