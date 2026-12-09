// The separability gate (ADR 0187 Amendment V rule 1, issue #12172): an
// entry enters the store only when the Generated Vector tells it apart from
// the entries that say the opposite.
//
// WHY. The Playbook reads likeness by the vector alone. Two entries the
// vector holds within `epsilon` of each other, one saying "do it" and one
// "do not", differ by a detail the vector does not see: whichever is nearer
// answers the other's question wrongly, and the nearer it is the surer the
// wrong answer reads. The `must` tier is built of such contrasts — declared
// Minimal Pairs and many undeclared ones — and with it in the store the
// confidence stopped predicting anything (slope −0.009,
// `docs/research/playbook-confidence-pull.md` § 9).
//
// THE RULE. Entry A is INSEPARABLE when some entry B of another unit
// (`playbookEntryUnit`) stands within `epsilon` of it (unweighted L1 between
// the positions, the contract's distance) and OPPOSES it: asked A's own
// question, B supports none of A's right moves (`playbookOpposes`, the
// contract's own mapping of a neighbour's move onto the candidates). Every
// source is held to it, and none is named by it.
//
// ONE PASS, OVER EVERY CANDIDATE ENTRY. An entry is judged against all the
// entries offered to the export, refused ones included: the vector cannot
// tell it apart from a judgement that exists, whether or not that judgement
// is stored. So the outcome does not depend on the order entries are read
// in, and removing one entry never lets its opposite back in.
//
// A JUDGEMENT IS REFUSED WHOLE (`playbookJudgementUnit`). A `must` position
// and its variants are one judgement written several times — the variants
// differ in ways that by construction do not change the answer — so when
// one of them is inseparable all of them are refused. A game is many
// judgements: only the inseparable decision is refused.
//
// THE CENSUS (`separabilityCensus`) lists what the vector must learn to see:
// each refused judgement under the Discriminant of its declared Minimal Pair
// when its opponent is that pair's other half, else under the two sources.
// When a feature lands and a pair separates, the next export admits it with
// no other step.
//
// Pure, no engine import.

import {
    mustTierUnitOf,
    namedDifference,
    namedL1,
    playbookEntryUnit,
    playbookSupportedCandidates,
} from "./contract";
import type { PlaybookEntry } from "./types";

/** How near two positions must be for the gate to hold the vector blind to
 *  what separates them: unweighted L1 between their Generated Vectors.
 *
 *  FIXED ON THE STORE, never on an exam Verdict nor on the must tier's
 *  held-out fifth. It is the size of a change that by construction does not
 *  change the answer: the distance from a store-side `must` entry to its own
 *  admitted variants (`mustVariantsOf`), read over the 1,410 variants of the
 *  store of 2026-12-09 (`docs/research/playbook-confidence-pull.md` § 9) —
 *  one more tapped land 5, both lives 3 higher 6, a vanilla six-drop in hand
 *  14 (each kind's median and 90th percentile; one hand variant in a hundred
 *  moves more columns, up to 46, and is not the scale). 14 is the largest of
 *  the three. Two opposite judgements no farther apart than a position and
 *  its own irrelevant variant are not told apart by the vector. */
export const PLAYBOOK_SEPARABILITY_EPSILON = 14;

/** The judgement an entry is one writing of, refused whole: a must-tier
 *  entry's `must` position with its variants; any other entry, itself. */
export function playbookJudgementUnit(
    entry: Pick<PlaybookEntry, "id" | "verdictId" | "source">
): string {
    return entry.source.kind === "must-tier"
        ? `must:${mustTierUnitOf(entry.verdictId)}`
        : `entry:${entry.id}`;
}

/** Whether `other` opposes `asked`: asked `asked`'s own question — its
 *  position, its candidates — `other` supports a candidate, and none it
 *  supports is one of `asked`'s right moves. */
export function playbookOpposes(
    asked: PlaybookEntry,
    other: PlaybookEntry
): boolean {
    const changes = asked.vectors.candidates.map((after) =>
        namedDifference(after, asked.vectors.position)
    );
    const supported = playbookSupportedCandidates(other, changes);
    if (supported.size === 0) return false;
    let agrees = false;
    supported.forEach((_, index) => {
        if (asked.rightIndexes.includes(index)) agrees = true;
    });
    return !agrees;
}

/** One entry the gate refused, and the entry it cannot be told apart from. */
export type PlaybookInseparable = {
    entryId: string;
    verdictId: string;
    source: PlaybookEntry["source"];
    /** The judgement refused with it (`playbookJudgementUnit`). */
    judgement: string;
    /** The nearest opposing entry of another unit — for an entry refused
     *  with its judgement only, the one that refused the judgement. */
    opponent: {
        entryId: string;
        verdictId: string;
        source: PlaybookEntry["source"];
        distance: number;
    };
    /** `true` when the entry itself has no opponent within `epsilon`: it is
     *  refused because another writing of its judgement has one. */
    withItsJudgement: boolean;
};

export type PlaybookSeparability = {
    epsilon: number;
    kept: PlaybookEntry[];
    /** In `entries` order. */
    refused: PlaybookInseparable[];
};

/** The gate over `entries` — every entry offered to one export — at
 *  `epsilon`. */
export function playbookSeparabilityGate(
    entries: readonly PlaybookEntry[],
    epsilon: number = PLAYBOOK_SEPARABILITY_EPSILON
): PlaybookSeparability {
    const units = entries.map(playbookEntryUnit);
    type Opponent = PlaybookInseparable["opponent"];
    const own: (Opponent | null)[] = entries.map(() => null);
    for (let i = 0; i < entries.length; i++) {
        const a = entries[i];
        let nearest: Opponent | null = null;
        for (let j = 0; j < entries.length; j++) {
            if (units[j] === units[i]) continue;
            const b = entries[j];
            const distance = namedL1(a.vectors.position, b.vectors.position);
            if (distance > epsilon) continue;
            if (
                nearest !== null &&
                (distance > nearest.distance ||
                    (distance === nearest.distance && b.id > nearest.entryId))
            ) {
                continue;
            }
            if (!playbookOpposes(a, b)) continue;
            nearest = {
                entryId: b.id,
                verdictId: b.verdictId,
                source: b.source,
                distance,
            };
        }
        own[i] = nearest;
    }
    // A judgement is refused whole, by its nearest opponent.
    const byJudgement = new Map<string, Opponent>();
    for (let i = 0; i < entries.length; i++) {
        const opponent = own[i];
        if (opponent === null) continue;
        const judgement = playbookJudgementUnit(entries[i]);
        const seen = byJudgement.get(judgement);
        if (
            seen === undefined ||
            opponent.distance < seen.distance ||
            (opponent.distance === seen.distance &&
                opponent.entryId < seen.entryId)
        ) {
            byJudgement.set(judgement, opponent);
        }
    }
    const kept: PlaybookEntry[] = [];
    const refused: PlaybookInseparable[] = [];
    for (let i = 0; i < entries.length; i++) {
        const entry = entries[i];
        const judgement = playbookJudgementUnit(entry);
        const opponent = own[i] ?? byJudgement.get(judgement);
        if (opponent === undefined) {
            kept.push(entry);
            continue;
        }
        refused.push({
            entryId: entry.id,
            verdictId: entry.verdictId,
            source: entry.source,
            judgement,
            opponent,
            withItsJudgement: own[i] === null,
        });
    }
    return { epsilon, kept, refused };
}

/** Why the export did not write a refused entry. */
export function separabilityRefusalReason(
    refused: PlaybookInseparable,
    epsilon: number
): string {
    const at = `${refused.opponent.verdictId} (${refused.opponent.source.kind}) at distance ${refused.opponent.distance}`;
    return refused.withItsJudgement
        ? `inseparable (issue #12172): another writing of its judgement stands within ${epsilon} of an entry that says the opposite — ${at}`
        : `inseparable (issue #12172): the vector does not tell it apart from an entry that says the opposite within ${epsilon} — ${at}`;
}

/** A declared Minimal Pair, by the Verdict ids of its two halves
 *  (`registry:<label>`). */
export type DeclaredPair = {
    anchor: string;
    half: string;
    discriminant: string;
};

/** One row of the census: what the refused judgements under it share. */
export type SeparabilityCensusRow = {
    /** A declared pair's Discriminant; `undeclared` for two `must`
     *  judgements no pair links; else the two source kinds, the refused
     *  one's first (`owner × synthetic`). */
    key: string;
    declared: boolean;
    /** Judgements refused, and the entries that wrote them. */
    judgements: number;
    entries: number;
};

export type SeparabilityCensus = {
    epsilon: number;
    refusedEntries: number;
    refusedJudgements: number;
    /** Refused entries per source kind, sorted by kind. */
    bySource: { source: string; entries: number }[];
    /** Declared rows first, then most judgements first, then by key. */
    rows: SeparabilityCensusRow[];
};

/** The census of what the gate refused: each refused judgement counted
 *  once, under its declared pair's Discriminant when its opponent is the
 *  pair's other half — by the judgement's nearest opponent, with every
 *  writing of it. */
export function separabilityCensus(
    separability: Pick<PlaybookSeparability, "epsilon" | "refused">,
    pairs: readonly DeclaredPair[]
): SeparabilityCensus {
    const discriminantOf = new Map<string, string>();
    for (let i = 0; i < pairs.length; i++) {
        const { anchor, half, discriminant } = pairs[i];
        discriminantOf.set(`${anchor}\n${half}`, discriminant);
        discriminantOf.set(`${half}\n${anchor}`, discriminant);
    }
    // A judgement is filed once, under its NEAREST opponent — the one the
    // gate refused it by — whichever of its writings met it, so the census
    // does not depend on the order entries were read in.
    type Refused = PlaybookInseparable;
    const nearestOf = new Map<string, Refused>();
    for (let i = 0; i < separability.refused.length; i++) {
        const r = separability.refused[i];
        const seen = nearestOf.get(r.judgement);
        if (
            seen === undefined ||
            r.opponent.distance < seen.opponent.distance ||
            (r.opponent.distance === seen.opponent.distance &&
                r.opponent.entryId < seen.opponent.entryId)
        ) {
            nearestOf.set(r.judgement, r);
        }
    }
    const keyOf = (r: Refused): { key: string; declared: boolean } => {
        const bothMust =
            r.source.kind === "must-tier" &&
            r.opponent.source.kind === "must-tier";
        const discriminant = bothMust
            ? discriminantOf.get(
                  `${mustTierUnitOf(r.verdictId)}\n${mustTierUnitOf(r.opponent.verdictId)}`
              )
            : undefined;
        return {
            key:
                discriminant ??
                (bothMust
                    ? "undeclared"
                    : `${r.source.kind} × ${r.opponent.source.kind}`),
            declared: discriminant !== undefined,
        };
    };
    const rows = new Map<string, SeparabilityCensusRow>();
    const judgements = new Set<string>();
    const sources = new Map<string, number>();
    for (let i = 0; i < separability.refused.length; i++) {
        const r = separability.refused[i];
        sources.set(r.source.kind, (sources.get(r.source.kind) ?? 0) + 1);
        const { key, declared } = keyOf(nearestOf.get(r.judgement) ?? r);
        let row = rows.get(key);
        if (!row) {
            row = { key, declared, judgements: 0, entries: 0 };
            rows.set(key, row);
        }
        row.entries++;
        if (!judgements.has(r.judgement)) {
            judgements.add(r.judgement);
            row.judgements++;
        }
    }
    return {
        epsilon: separability.epsilon,
        refusedEntries: separability.refused.length,
        refusedJudgements: judgements.size,
        bySource: [...sources.entries()]
            .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
            .map(([source, entries]) => ({ source, entries })),
        rows: [...rows.values()].sort(
            (a, b) =>
                Number(b.declared) - Number(a.declared) ||
                b.judgements - a.judgements ||
                (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)
        ),
    };
}
