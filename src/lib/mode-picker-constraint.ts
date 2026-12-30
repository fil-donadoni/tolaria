// The client half of an announce-time mode list's cardinality (ADR 0094, issue
// #2264): the mode picker opens BEFORE `announceCast` / `activateAbility` is
// called, and the server rejects a modal announcement whose mode count is out of
// bounds — so the picker has to size itself from the same declarative
// `ModeSelection` the server validates against. Every bound comes from the
// shared pure grammar in `convex/gre/modeSelection.ts`; nothing here decides a
// rule the server does not also decide (ADR 0074 — a hint, never authority).

import type {
    ModeSelection,
    TargetRequirement,
    TriggerStateView,
} from "@convex/cards/types";
import type { PlayerState } from "@convex/gre/state";
import {
    chosenPawprints,
    modePawprints,
    modeSelectionBounds,
    normalizeChosenModeIds,
    NO_MODE_FACTS,
    type ModeSelectionFacts,
} from "@convex/gre/modeSelection";
import {
    announcementModeFacts,
    type AnnouncedCast,
} from "@convex/gre/modeAnnouncement";
import type { CardInstance, Player } from "~/types/game";
import { hasBattlefieldTargetCandidate } from "~/lib/card-utils";

/** What the multi-select picker enforces for one announcement. */
export interface ModePickerConstraint {
    /** The resolved bounds (a holding `when` already applied). */
    min: number;
    max: number;
    /** CR 700.2d — the same mode may be picked more than once. */
    repeats: boolean;
    /** The modes that can be chosen at all (CR 700.2a). */
    legalModeIds: readonly string[];
    /** The fewest picks Confirm accepts: `min`, lowered by a CR 609.3
     *  shortfall to what the legal modes can reach — never below one, since
     *  a modal announcement must name a mode. */
    requiredCount: number;
    /** True when `requiredCount` sits below `min` because too few modes are
     *  legal — the picker says so instead of waiting for an unreachable count. */
    shortfall: boolean;
    /** CR 700.2i — "Choose up to N {P} worth of modes": the budget the picks'
     *  summed weights must fit, and each mode's weight. Absent on every list
     *  that counts modes rather than pawprints. */
    pawprints?: {
        budget: number;
        modes: readonly { id: string; pawprints?: number }[];
    };
}

/** The shape of a mode the picker judges — `SpellMode` and `AbilityMode`. */
interface PickableMode {
    id: string;
    pawprints?: number;
    targetRequirement?: TargetRequirement;
    additionalTargetRequirements?: TargetRequirement[];
}

/** Sizes the picker for a mode list (ADR 0094). The reachable count mirrors
 *  `validateChosenModeIds`: with repeats one legal mode fills every slot,
 *  without them each slot needs a distinct legal mode. */
export function modePickerConstraint(args: {
    modes: readonly PickableMode[];
    selection: ModeSelection | undefined;
    facts: ModeSelectionFacts;
    isModeLegal: (mode: PickableMode) => boolean;
    /** CR 702.120a / 601.2h (issue #2267) — the most modes whose escalate
     *  cost the caster can pay right now (`perExtraModeAffordableModeCap`,
     *  the server's own question). Caps `max`; omitted = no such cost. */
    affordableModeCap?: number;
}): ModePickerConstraint {
    const bounds = modeSelectionBounds(args.selection, args.facts);
    const { min, repeats } = bounds;
    const max =
        args.affordableModeCap === undefined
            ? bounds.max
            : Math.min(bounds.max, Math.max(1, args.affordableModeCap));
    const legalModeIds = args.modes
        .filter((m) => args.isModeLegal(m))
        .map((m) => m.id);
    const reachable = repeats
        ? legalModeIds.length > 0
            ? min
            : 0
        : legalModeIds.length;
    const requiredCount = Math.max(1, Math.min(min, reachable, max));
    return {
        min,
        max,
        repeats,
        legalModeIds,
        requiredCount,
        shortfall: requiredCount < min && legalModeIds.length > 0,
        ...(bounds.pawprintBudget !== undefined
            ? {
                  pawprints: {
                      budget: bounds.pawprintBudget,
                      modes: args.modes.map((m) => ({
                          id: m.id,
                          pawprints: m.pawprints,
                      })),
                  },
              }
            : {}),
    };
}

/** Sizes the multi-select row list of a raised `trigger-mode` choice. The server
 *  already resolved the bounds and offers only the choosable modes, and it
 *  removes an ability that cannot reach its minimum, so there is no shortfall. */
export function offeredModeConstraint(offer: {
    options?: readonly { id: string }[];
    count: number | { min: number; max: number };
    modeRepeats?: true;
}): ModePickerConstraint {
    const { min, max } =
        typeof offer.count === "number"
            ? { min: offer.count, max: offer.count }
            : offer.count;
    return {
        min,
        max,
        repeats: offer.modeRepeats === true,
        legalModeIds: (offer.options ?? []).map((o) => o.id),
        requiredCount: min,
        shortfall: false,
    };
}

/** The board facts a conditional count reads, from the viewer's projected
 *  seat — the SAME `announcementModeFacts` the server validates with, fed the
 *  wire battlefield (which carries every field the permanent filter and the
 *  layer colour read consult). `state` answers a count over the seat's zones;
 *  `cast` carries the cost choices already made (CR 601.4). No seat → no fact
 *  holds. */
export function viewerModeSelectionFacts(
    state: TriggerStateView | undefined,
    player: Player | undefined,
    cast?: AnnouncedCast
): ModeSelectionFacts {
    if (!player || !state) return NO_MODE_FACTS;
    return announcementModeFacts(state, player as unknown as PlayerState, cast);
}

/** CR 700.2a — "a mode that would be illegal can't be chosen": false only when
 *  some target group of the mode provably has too few candidates on the board.
 *  Delegates to `hasBattlefieldTargetCandidate`, which FAILS OPEN on anything
 *  it cannot judge, so a disabled mode is reliably illegal and the server's
 *  per-group validation stays the authority for the rest. */
export function modeLegalityHint(
    source: CardInstance,
    stateView: TriggerStateView | undefined
): (mode: PickableMode) => boolean {
    return (mode) =>
        [
            ...(mode.targetRequirement ? [mode.targetRequirement] : []),
            ...(mode.additionalTargetRequirements ?? []),
        ].every((req) => hasBattlefieldTargetCandidate(req, source, stateView));
}

/** Per-mode pick counts → the announced id list, in printed order with
 *  repeats consecutive (CR 700.2d), exactly as the server normalises it. */
export function chosenModeIdsFromCounts(
    modes: readonly { id: string }[],
    counts: Readonly<Record<string, number>>
): string[] {
    const ids = modes.flatMap((m) =>
        Array.from({ length: counts[m.id] ?? 0 }, () => m.id)
    );
    return normalizeChosenModeIds(modes, ids);
}

function totalPicks(counts: Readonly<Record<string, number>>): number {
    return Object.values(counts).reduce((sum, n) => sum + n, 0);
}

/** CR 700.2i — the {P} the picks spend, through the server's own weight. */
export function spentPawprints(
    constraint: ModePickerConstraint,
    counts: Readonly<Record<string, number>>
): number {
    if (!constraint.pawprints) return 0;
    const ids = constraint.pawprints.modes.flatMap((m) =>
        Array.from({ length: counts[m.id] ?? 0 }, () => m.id)
    );
    return chosenPawprints(constraint.pawprints.modes, ids);
}

/** CR 700.2i — one mode's {P} weight, `undefined` off a pawprint list. */
export function modePawprintCost(
    constraint: ModePickerConstraint,
    modeId: string
): number | undefined {
    const mode = constraint.pawprints?.modes.find((m) => m.id === modeId);
    return mode ? modePawprints(mode) : undefined;
}

/** Whether one more pick of `modeId` stays inside the constraint. */
export function canAddModePick(
    constraint: ModePickerConstraint,
    counts: Readonly<Record<string, number>>,
    modeId: string
): boolean {
    if (!constraint.legalModeIds.includes(modeId)) return false;
    if (totalPicks(counts) >= constraint.max) return false;
    const cost = modePawprintCost(constraint, modeId);
    if (
        cost !== undefined &&
        spentPawprints(constraint, counts) + cost > constraint.pawprints!.budget
    )
        return false;
    return constraint.repeats || (counts[modeId] ?? 0) === 0;
}

/** Confirm is enabled once the pick count satisfies the constraint. */
export function canConfirmModePicks(
    constraint: ModePickerConstraint,
    counts: Readonly<Record<string, number>>
): boolean {
    const total = totalPicks(counts);
    if (
        constraint.pawprints &&
        spentPawprints(constraint, counts) > constraint.pawprints.budget
    )
        return false;
    return total >= constraint.requiredCount && total <= constraint.max;
}

const COUNT_WORDS = [
    "zero",
    "one",
    "two",
    "three",
    "four",
    "five",
    "six",
    "seven",
    "eight",
    "nine",
    "ten",
];

function countWord(n: number): string {
    return COUNT_WORDS[n] ?? String(n);
}

/** The declared constraint as the picker header reads it — "Choose three",
 *  "Choose 1–2" — derived from the selection, never written per card. */
export function modePickerHeading(constraint: ModePickerConstraint): string {
    // CR 700.2i — a pawprint list is sized by its budget, not by a count.
    if (constraint.pawprints) {
        return `Choose up to ${countWord(constraint.pawprints.budget)} pawprints' worth of modes`;
    }
    if (constraint.min === constraint.max) {
        return `Choose ${countWord(constraint.min)}`;
    }
    // CR 700.2b — "choose up to one": no mode is a legal answer.
    if (constraint.min === 0) {
        return `Choose up to ${countWord(constraint.max)}`;
    }
    return `Choose ${constraint.min}–${constraint.max}`;
}

/** The CR 609.3 note shown when fewer modes are legal than the count asks —
 *  or, when the legality hint rules out EVERY mode (it fails open, so that
 *  answer is reliable), why nothing can be picked: the server rejects an
 *  announcement naming no mode, so the only way out is Cancel. */
export function modePickerShortfallNote(
    constraint: ModePickerConstraint
): string | undefined {
    if (constraint.legalModeIds.length === 0) {
        return "No mode can be chosen right now — none has a legal target.";
    }
    if (!constraint.shortfall) return undefined;
    const n = constraint.requiredCount;
    return `Only ${n} mode${n === 1 ? " can" : "s can"} be chosen right now — confirm with ${n}.`;
}
