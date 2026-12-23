// Day and night (CR 732) and the two keywords that track it, daybound and
// nightbound (CR 702.145).
//
// The designation belongs to the GAME, not to a player: `GameState.dayNight`,
// absent while it is neither, and exactly one of the two from the first time
// it is set (CR 732.1). `becomeDayOrNight` is its only writer.
//
// Three moments touch it:
//   * "Any time" (CR 702.145c/d/f/g) — `checkDayNight`: a keyword with no
//     designation yet sets one, and a permanent whose face disagrees with the
//     designation turns. "This happens immediately and isn't a state-based
//     action", so it runs wherever a permanent enters or phases in, with the
//     SBA sweep as the stable-point backstop for a keyword gained or regained
//     some other way.
//   * The second part of the untap step (CR 502.2) — `dayNightUntapCheck`.
//   * A daybound card entering at night (CR 702.145b) — `enterNightFaceUp`.
//     It ENTERS with its back face up, so nothing transforms.
//
// "This permanent can't transform except due to its daybound / nightbound
// ability" is `transformsOnlyWithDayNight`, asked by the one instruction that
// transforms a permanent (`SpellContext.transform`).

import type { CardInstanceState, GameState } from "./state/declarations";
import { turnPermanentOver } from "./state";
import { entryAbilitiesSuppressed } from "../cards/entersWith";
import {
    isDoubleFacedPermanent,
    revertTransform,
    stampBackFaceForEntry,
} from "./transform";

export type DayNight = "day" | "night";

/** The `staticAbilities[]` strings the two keywords are declared with. */
export const DAYBOUND_KEYWORD = "daybound";
export const NIGHTBOUND_KEYWORD = "nightbound";

/** CR 702.145b / 702.145e — "This permanent can't transform except due to its
 *  daybound (nightbound) ability." */
export function transformsOnlyWithDayNight(
    card: Pick<CardInstanceState, "staticAbilities">
): boolean {
    return (
        card.staticAbilities.includes(DAYBOUND_KEYWORD) ||
        card.staticAbilities.includes(NIGHTBOUND_KEYWORD)
    );
}

/** Whether `card`'s keyword turns it over under the current designation: front
 *  face up with daybound at night (CR 702.145c), back face up with nightbound
 *  by day (CR 702.145f). */
function disagreesWithDesignation(
    state: GameState,
    card: CardInstanceState
): boolean {
    if (state.dayNight === undefined) return false;
    const turns =
        state.dayNight === "night"
            ? !card.transformed &&
              card.staticAbilities.includes(DAYBOUND_KEYWORD)
            : card.transformed === true &&
              card.staticAbilities.includes(NIGHTBOUND_KEYWORD);
    // CR 712.7 — a single-faced card copying a daybound creature has the
    // keyword and no other face to show.
    return turns && isDoubleFacedPermanent(card);
}

/** CR 702.145c / 702.145f — turns every permanent whose face disagrees with
 *  the designation. The set is fixed before anything turns: they turn
 *  together, and turning one can take a keyword away from another. */
function turnDisagreeingPermanents(state: GameState): void {
    const turning = state.players.flatMap((p) =>
        p.battlefield.filter((c) => disagreesWithDesignation(state, c))
    );
    for (let i = 0; i < turning.length; i++) {
        turnPermanentOver(state, turning[i]);
    }
}

/** CR 732.1 — "it becomes day" / "it becomes night": the game takes the
 *  designation, losing the other one, and the permanents bound to it turn as
 *  it does (CR 702.145b / 702.145e). */
export function becomeDayOrNight(state: GameState, to: DayNight): void {
    state.dayNight = to;
    turnDisagreeingPermanents(state);
}

/** The continuous half of both keywords (CR 702.145c, d, f, g). Idempotent. */
export function checkDayNight(state: GameState): void {
    let daybound = false;
    let nightbound = false;
    const players = state.players;
    for (let i = 0; i < players.length; i++) {
        const cards = players[i].battlefield;
        for (let j = 0; j < cards.length; j++) {
            const abilities = cards[j].staticAbilities;
            if (abilities.includes(DAYBOUND_KEYWORD)) daybound = true;
            if (abilities.includes(NIGHTBOUND_KEYWORD)) nightbound = true;
        }
    }
    if (!daybound && !nightbound) return;
    if (state.dayNight === undefined) {
        // CR 702.145d before 702.145g: nightbound makes it night only while no
        // permanent with daybound is on the battlefield.
        becomeDayOrNight(state, daybound ? "day" : "night");
        return;
    }
    turnDisagreeingPermanents(state);
}

/** CR 502.2 / 732.2 — the second part of the untap step: day becomes night if
 *  the previous turn's active player cast no spells during it, night becomes
 *  day if they cast two or more. While it is neither, nothing is checked (CR
 *  732.2c); neither is anything before the first turn has ended, when there is
 *  no previous turn to read. */
export function dayNightUntapCheck(state: GameState): void {
    const cast = state.previousTurnActiveSpells;
    if (cast === undefined) return;
    if (state.dayNight === "day" && cast === 0) {
        becomeDayOrNight(state, "night");
    } else if (state.dayNight === "night" && cast >= 2) {
        becomeDayOrNight(state, "day");
    }
}

/** CR 702.145b — "If it is night and this permanent is represented by a
 *  double-faced card, it enters transformed." A replacement of the entry (CR
 *  614.12), so it runs on a card not yet on the battlefield, ahead of every
 *  reader of the entering characteristics. Returns whether it put the back
 *  face up; a caller whose entry is then replaced by another zone owes
 *  {@link leaveNightFace}.
 *
 *  CR 614.12 — the replacement is an ability of the entering permanent, so it
 *  applies only if that permanent, as it would exist on the battlefield, has
 *  daybound: an ability-loss effect already there that would apply to it
 *  removes it, and it enters front face up. `controllerId` is the controller
 *  it enters under, when the caller has not stamped it on the card yet. */
export function enterNightFaceUp(
    state: GameState,
    card: CardInstanceState,
    controllerId: string = card.controllerId
): boolean {
    if (state.dayNight !== "night" || card.transformed || card.faceDown)
        return false;
    if (!card.staticAbilities.includes(DAYBOUND_KEYWORD)) return false;
    if (!isDoubleFacedPermanent(card)) return false;
    if (entryAbilitiesSuppressed({ ...card, controllerId }, state as never))
        return false;
    return stampBackFaceForEntry(state, card);
}

/** CR 712.6a — the inverse of {@link enterNightFaceUp} for a card that never
 *  entered: outside the battlefield it has only its front face. */
export function leaveNightFace(
    state: GameState,
    card: CardInstanceState
): void {
    revertTransform(state, card);
}
