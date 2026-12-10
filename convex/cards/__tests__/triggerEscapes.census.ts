// The Trigger Descriptor escape census — the numbers `triggerEscapes.test.ts`
// reads (ADR 0182 §5). A ratchet, not a baseline: every escape still carries
// its own marker; these two values only make a change in the count a change
// to this file.

/**
 * How many declared escape SITES — a card's narrowing predicates and headless
 * `matches`, plus one per `keywordHeadlessTrigger(...)` call in a keyword
 * expander (however many cards print the keyword). A PR that adds one raises
 * this number; a Grammar Rule that lets a site drop one lowers it. Either way
 * the diff shows it.
 */
export const TRIGGER_ESCAPE_COUNT = 6;

/**
 * The open Grammar Gap issues an escape marker may name: one per missing
 * vocabulary item, never one per card. When an issue closes, its row leaves
 * here in the same change that removes the escapes waiting on it — a marker
 * still naming it then reds. The lane cannot ask GitHub (it is offline), so
 * this list is the record it reads.
 */
export const TRIGGER_ESCAPE_OPEN_ISSUES: readonly number[] = [
    // Event unions from two known heads: Orcish Bowmasters' "When this
    // creature enters and whenever an opponent draws a card".
    9787,
    // "attacks alone" for a creature you control: Exalted.
    9779,
    // The counter-added head's chapter threshold and placing ability: Saga
    // chapters, "evolves".
    12316,
    // "the last time counter is removed": Vanishing, Suspend.
    12291,
];

/**
 * The CEILING on how many triggers card files still author as a raw
 * `TriggeredAbility` — a factory call or a hand-written `matches` — instead
 * of a Trigger Descriptor (ADR 0182 §1). The per-set migration lowers the
 * count to zero, and then the authored `triggeredAbilities` key leaves the
 * Card Definition (§8). A ceiling, not a pin: the migration's PRs run per set
 * and in parallel, and none of them should have to edit this line; a raise
 * past it is a new raw trigger, which is a descriptor instead. Lower it
 * whenever the count has fallen.
 */
export const UNMIGRATED_TRIGGER_COUNT = 735;
