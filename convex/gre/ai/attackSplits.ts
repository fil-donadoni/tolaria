// Split attack declarations — CR 508.1b: when the defending player controls
// planeswalkers, the active player announces, for EACH attacking creature,
// which player or planeswalker it attacks. The Bot's attacker enumeration
// (`enumerateAttackerMoves`, `gre/moves.ts`) cannot offer the full
// attacker-by-target product, so beside "everything at the player" and
// "everything at one planeswalker" it offers the declarations a player
// actually reaches for: the smallest force that covers a planeswalker's
// loyalty goes at it, every other declared attacker goes at the player.
//
// Pure helpers over ids and numbers: legality (eligibility, CR 508.1d pins,
// set-dependent restrictions, exert) stays in the enumerator, which hands in
// only the attackers free to be aimed.

/** A defending planeswalker as the split reads it: its id and loyalty. */
export interface SplitWalker {
    id: string;
    loyalty: number;
}

/**
 * The smallest set of `candidates` whose total power reaches `loyalty`, with
 * the least overkill a greedy fill finds: fewest attackers first, then, slot
 * by slot, the weakest attacker that still lets the strongest remaining ones
 * close the gap. `undefined` when even all of them fall short, or when the
 * walker needs no damage at all. Ties keep `candidates` order, so the answer
 * is deterministic.
 */
export function smallestCoveringForce(
    candidates: readonly string[],
    powerOf: (id: string) => number,
    loyalty: number
): string[] | undefined {
    if (loyalty <= 0) return undefined;
    const pool = candidates
        .filter((id) => powerOf(id) > 0)
        .map((id, order) => ({ id, power: powerOf(id), order }));
    const strongest = [...pool].sort(
        (a, b) => b.power - a.power || a.order - b.order
    );
    let size = 0;
    let reach = 0;
    while (size < strongest.length && reach < loyalty) {
        reach += strongest[size].power;
        size += 1;
    }
    if (reach < loyalty) return undefined;

    const weakest = [...pool].sort(
        (a, b) => a.power - b.power || a.order - b.order
    );
    const force: string[] = [];
    const taken = new Set<string>();
    let need = loyalty;
    for (let slot = 0; slot < size; slot++) {
        const after = size - slot - 1;
        const pick = weakest.find((c) => {
            if (taken.has(c.id)) return false;
            const rest = strongest
                .filter((o) => o.id !== c.id && !taken.has(o.id))
                .slice(0, after)
                .reduce((sum, o) => sum + o.power, 0);
            return c.power + rest >= need;
        });
        if (pick === undefined) return undefined;
        force.push(pick.id);
        taken.add(pick.id);
        need -= pick.power;
    }
    return force;
}

/**
 * The split target maps for one declared attacker set (CR 508.1b), in walker
 * order: for each walker, its smallest covering force at it and the rest at
 * the player — offered only when some aimable attacker is left for the
 * player, since otherwise it is the whole attack at that walker. With two or
 * more walkers, one more map covers each walker in turn from what is left
 * (the rest, possibly nobody, at the player), offered when it reaches at
 * least two walkers. An attacker missing from a map attacks the player.
 */
export function splitAttackTargets(
    aimable: readonly string[],
    powerOf: (id: string) => number,
    walkers: readonly SplitWalker[]
): { perWalker: Record<string, string>[][]; multi: Record<string, string>[] } {
    const perWalker = walkers.map((walker) => {
        const force = smallestCoveringForce(aimable, powerOf, walker.loyalty);
        if (force === undefined || force.length >= aimable.length) return [];
        return [Object.fromEntries(force.map((id) => [id, walker.id]))];
    });
    if (walkers.length < 2) return { perWalker, multi: [] };
    const targets: Record<string, string> = {};
    let left = [...aimable];
    let covered = 0;
    for (let i = 0; i < walkers.length; i++) {
        const walker = walkers[i];
        const force = smallestCoveringForce(left, powerOf, walker.loyalty);
        if (force === undefined) continue;
        for (let k = 0; k < force.length; k++) targets[force[k]] = walker.id;
        left = left.filter((id) => !force.includes(id));
        covered += 1;
    }
    return { perWalker, multi: covered >= 2 ? [targets] : [] };
}

/**
 * Share `budget` slots among streams of `lengths` as evenly as their sizes
 * allow (water-filling): a stream shorter than its share keeps everything and
 * hands the slack to the others. When the total fits, every stream keeps its
 * whole length; a cut never empties a non-empty stream while the budget
 * reaches one slot per stream.
 */
export function fairShareQuotas(
    lengths: readonly number[],
    budget: number
): number[] {
    const quotas = lengths.map(() => 0);
    let left = budget;
    let active = lengths.flatMap((n, i) => (n > 0 ? [i] : []));
    while (left > 0 && active.length > 0) {
        const share = Math.max(1, Math.floor(left / active.length));
        for (let k = 0; k < active.length && left > 0; k++) {
            const i = active[k];
            const take = Math.min(share, lengths[i] - quotas[i], left);
            quotas[i] += take;
            left -= take;
        }
        active = active.filter((i) => quotas[i] < lengths[i]);
    }
    return quotas;
}
