// A Capability Sample (ADR 0192, Decision 6): the cards the owner judges
// before one side of one Capability row is admitted into the Generated
// Vector. Drawn by `bun run capability:sample -- draw` into
// `data/capability-samples/<goal>.<relation>.json`, judged in the Card
// Profile editor's sample queue, read by `bun run capability:sample -- read`.
//
// The file's shape and the thresholds live here, in product code, because
// both the script that draws and reads a sample and the editor that shows it
// read them.

import type { CapabilitySampleRelation } from "../../../cards/capabilityRegistry";

/** How many cards each half of a sample draws at most. */
export const CAPABILITY_SAMPLE_SIZE = 30;

/** Precision: at least 27 of 30 tagged cards right (ADR 0192). */
export const PRECISION_MAX_WRONG_OF_30 = 3;

/** Recall: at most 6 of 30 untagged nominees missed (ADR 0192). */
export const RECALL_MAX_MISSED_OF_30 = 6;

/** What put an untagged card into the recall half: the Card Capabilities
 *  layer carries the Capability on that side, a model reading the card's
 *  Oracle text nominated it, or the Scryfall Tagger project tags it with the
 *  goal (`scripts/lib/tagger-nominations.ts`). */
export const RECALL_NOMINATORS = ["layer", "model", "tagger"] as const;
export type RecallNominator = (typeof RECALL_NOMINATORS)[number];

/** One drawn card. */
export interface CapabilitySampleCard {
    readonly cardId: string;
    readonly name: string;
    /** On a tagged card of a family sampled whole: the goals it was tagged
     *  with, which the answer covers too. */
    readonly goals?: readonly string[];
}

/** One drawn card of the recall half, with who nominated it. */
export interface CapabilityRecallCard extends CapabilitySampleCard {
    readonly nominatedBy: readonly RecallNominator[];
}

/** A drawn sample. `capability` is a goal key, or the id of a family sampled
 *  whole (`familyQuestion`, ADR 0192 Amendment I, point 4); `precision` holds cards the
 *  derivator TAGGED with it on `relation`'s side, or as its hate, `recall`
 *  cards it did not. */
export interface CapabilitySampleFile {
    readonly capability: string;
    readonly relation: CapabilitySampleRelation;
    readonly seed: number;
    /** How many cards the rule fired on when the sample was drawn. */
    readonly fires: number;
    readonly precision: readonly CapabilitySampleCard[];
    readonly recall: readonly CapabilityRecallCard[];
    /** The date of the Tagger bulk file the recall half was nominated from,
     *  when Tagger nominated: the draw's other input beside the seed. */
    readonly taggerUpdatedAt?: string;
}

/** The derivator's answer for a drawn card, as the sample recorded it:
 *  `true` for a precision card, `false` for a recall card, `null` for a
 *  card not in the sample. */
export function derivedAnswer(
    sample: CapabilitySampleFile,
    cardId: string
): boolean | null {
    if (sample.precision.some((card) => card.cardId === cardId)) return true;
    if (sample.recall.some((card) => card.cardId === cardId)) return false;
    return null;
}

/** The id a sample is selected by: `<goal>.<relation>`, the same key
 *  `capabilityRuleKey` gives its rule. */
export function capabilitySampleId(sample: CapabilitySampleFile): string {
    return `${sample.capability}.${sample.relation}`;
}

/** The sample's cards in queue order: the precision half, then the recall
 *  half. */
export function sampleCardIds(sample: CapabilitySampleFile): string[] {
    return [
        ...sample.precision.map((card) => card.cardId),
        ...sample.recall.map((card) => card.cardId),
    ];
}
