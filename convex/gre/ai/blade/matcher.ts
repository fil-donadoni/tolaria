/**
 * Blade-scenario suite — structural-by-name `MoveMatcher` resolver
 * (issue #1427).
 *
 * A blade expectation is written in card NAMES; a `Move` carries instance
 * IDS. This module is the bridge: it resolves a name against the BUILT state
 * (every zone of both players) and checks the chosen move against a matcher,
 * partially — only the fields the matcher declares are compared.
 *
 * Pure: no engine mutation, no I/O.
 */

import { sourceKeyInstanceId } from "../../damageSourceIdentity";
import { getCardByName, tryGetDefinition } from "../../../cards";
import { lockStateOfDefinitionId } from "../../../cards/splitCard";
import type { GameState, CardInstanceState } from "../../state";
import type { Move } from "../../moves";
import { outsideGamePool } from "../../outsideGame";
import type { BladeExpectation, BladeSeat, MoveMatcher } from "./types";

/** Every zone a scenario can place a card in. `library` is included so a
 *  matcher can name a card the bot digs up mid-resolution (and the
 *  outside-the-game pool, a card a Wish brings in); `stack` is included
 *  because the archetypal blade position is a RESPONSE — a matcher naming the
 *  spell being answered (`{ kind: "cast-spell", card: "Counterspell", target:
 *  "Lightning Bolt" }`) must resolve the stack-resident name, or the entry
 *  false-fails under `moves` and false-passes under `mustNot`.
 *  (`StackItem extends CardInstanceState`.) */
export function allInstances(state: GameState): CardInstanceState[] {
    const out: CardInstanceState[] = [];
    const pList = state.players;
    for (let i = 0; i < pList.length; i++) {
        const p = pList[i];
        out.push(
            ...p.battlefield,
            ...p.hand,
            ...p.graveyard,
            ...p.exile,
            ...p.library,
            // CR 400.11b — a Wish pick names a card OUTSIDE the game (not a
            // zone, so not above): the holder and an unspent companion.
            ...outsideGamePool(p)
        );
    }
    out.push(...state.stack);
    return out;
}

/** The player id for a seat. Mirrors `ScenarioSpec`: `me` = `players[0]`,
 *  `opp` = `players[1]`. */
export function seatPlayerId(state: GameState, seat: BladeSeat): string {
    return seat === "opp" ? state.players[1].id : state.players[0].id;
}

/**
 * Resolve a card NAME to the set of instance ids of that card present in
 * `state`. Throws (loudly, with the offending name) in BOTH unresolvable
 * cases:
 *   - the name is not a known card (a typo in a blade entry), and
 *   - the name IS a real card but has zero instances anywhere in the built
 *     state.
 * The second case is the dangerous one: an empty id set silently matches
 * nothing, which under `expect: { mustNot: [...] }` is a VACUOUS GREEN —
 * the entry passes while asserting nothing. This suite's whole value is that
 * it cannot pass by accident, so an unresolvable name is a hard authoring
 * error.
 */
export function instanceIdsForName(
    state: GameState,
    name: string
): Set<string> {
    const def = getCardByName(name); // throws on an unknown name
    const ids = new Set<string>();
    const instList = allInstances(state);
    for (let i = 0; i < instList.length; i++) {
        const inst = instList[i];
        const id = (inst.card as { id?: string } | undefined)?.id;
        // The definition id, or the NAME the object presents: a prepare
        // spell's exiled copy is an instance of the twin definition
        // (`${parentId}#prepare`, CR 723.3c) whose characteristics — the name
        // first — are the copied card's (CR 723.3c), so "Ancestral Recall"
        // must find Emeritus of Ideation's copy as it finds the real card
        // (issue #8954). Name-equality is read off the registry, never off
        // the instance, so a face-down sentinel still resolves to nothing.
        // A Room presents a lock-state id whose name is its unlocked doors'
        // alone (CR 709.5c, ADR 0123 §1): it is named by its parent.
        if (
            id === def.id ||
            (id !== undefined &&
                (tryGetDefinition(id)?.name === def.name ||
                    lockStateOfDefinitionId(id)?.parentId === def.id))
        ) {
            ids.add(inst.id);
        }
    }
    if (ids.size === 0) {
        throw new Error(
            `Blade matcher names "${name}", but no instance of it exists in ` +
                `the built state (checked battlefield, hand, graveyard, exile, ` +
                `library, outside the game and stack of both seats). A matcher name that resolves ` +
                `to nothing can never match — under \`mustNot\` that is a ` +
                `vacuous pass. Fix the spec or the matcher.`
        );
    }
    return ids;
}

/** The card instances a move ACTS WITH (cast / activated / played / declared).
 *  Empty for moves that carry no card (pass, mulligan, yes-no answers). */
export function movingCardIds(move: Move): string[] {
    switch (move.kind) {
        // CR 116.2b / 702.37e (issue #2705) — `turn-face-up` joins this group:
        // the special action acts with exactly one permanent. NOTE for
        // authors: naming that permanent's real card in a matcher will NOT
        // resolve — a face-down object presents the `FACE_DOWN_CARD_ID`
        // sentinel, which is deliberately absent from the name registry.
        // Match a turn-face-up on `kind` alone.
        case "play-land":
        case "cast-spell":
        case "activate-ability":
        case "turn-face-up":
        case "plot":
        case "foretell":
        case "suspend":
        case "unlock-half":
        case "activate-mana-ability":
            return [move.cardInstanceId];
        case "declare-attackers":
            return move.attackerIds;
        case "declare-blockers":
            return move.assignments.map((a) => a.blockerId);
        case "mulligan-bottom":
            return move.cardInstanceIds;
        // CR 609.7a — a source that left the board is named by its card.
        case "resolution-choice":
            return move.cardInstanceIds.map(sourceKeyInstanceId);
        // CR 733.2a — a loop acts with the source of the activation it opens
        // on, so `card:` names the piece that repeats.
        case "repeat-loop": {
            const opening = move.steps[0];
            return opening?.kind === "activate-ability"
                ? [opening.cardInstanceId]
                : [];
        }
        default:
            return [];
    }
}

/** The ids a move TARGETS — spell/ability targets (card or player ids), the
 *  attacker each blocker is assigned to, and per-attacker planeswalker
 *  targets. */
export function targetedIds(move: Move): string[] {
    switch (move.kind) {
        case "cast-spell":
        case "activate-ability":
        case "submit-target":
            // issue #2283 — the standalone answer to an engine-raised target
            // selection carries its targets the same way, so `target:` in a
            // matcher works on it unchanged.
            return move.targets.map((t) => t.id);
        case "declare-blockers":
            return move.assignments.map((a) => a.attackerId);
        case "declare-attackers":
            return Object.values(move.attackTargets ?? {});
        default:
            return [];
    }
}

/** The boolean carried by the yes/no move kinds, or `undefined`. */
export function moveAccept(move: Move): boolean | undefined {
    switch (move.kind) {
        case "may-pay":
        case "land-entry":
        case "draw-replacement":
            return move.accept;
        // CR 702.94a — the reveal is this kind's yes.
        case "miracle-reveal":
            return move.reveal;
        default:
            return undefined;
    }
}

/** Resolve a matcher's `target` string to the set of ids it may denote: a
 *  player id for `"me"` / `"opp"`, otherwise every instance of that card. */
function targetCandidateIds(state: GameState, target: string): Set<string> {
    if (target === "me" || target === "opp") {
        return new Set([seatPlayerId(state, target)]);
    }
    return instanceIdsForName(state, target);
}

/**
 * Does `move` match `matcher` in `state`? Partial match: `kind` is always
 * compared, every other field only when the matcher declares it.
 */
export function matchesMove(
    state: GameState,
    move: Move | null,
    matcher: MoveMatcher
): boolean {
    // Resolve EVERY declared name FIRST, before any short-circuit. An
    // unresolvable name is an authoring bug in the entry, and it must surface
    // whatever the bot happened to choose — resolving lazily would hide it
    // behind a kind mismatch and leave the entry vacuously green.
    const cardIds =
        matcher.card !== undefined
            ? instanceIdsForName(state, matcher.card)
            : undefined;
    const cardsIds = matcher.cards?.map((name) =>
        instanceIdsForName(state, name)
    );
    const secondIds = matcher.second?.map((name) =>
        instanceIdsForName(state, name)
    );
    const tapsIds = matcher.taps?.map((name) =>
        instanceIdsForName(state, name)
    );
    const targetIds =
        matcher.target !== undefined
            ? targetCandidateIds(state, matcher.target)
            : undefined;

    if (!move) return false;
    if (move.kind !== matcher.kind) return false;

    const acting = movingCardIds(move);

    if (cardIds && !acting.some((id) => cardIds.has(id))) return false;

    if (cardsIds) {
        for (let i = 0; i < cardsIds.length; i++) {
            const ids = cardsIds[i];
            if (!acting.some((id) => ids.has(id))) return false;
        }
    }

    if (targetIds && !targetedIds(move).some((id) => targetIds.has(id))) {
        return false;
    }

    if (matcher.accept !== undefined && moveAccept(move) !== matcher.accept) {
        return false;
    }

    // issue #2306 — an OPTION id (never a card name, so no
    // `instanceIdsForName` resolution: an option-pick's ids are
    // author-supplied semantic strings like "protection-blue"), checked
    // against a `resolution-choice` move's submitted `cardInstanceIds`.
    // CR 616.1 (ADR 0190) — on a `replacement-order` answer the option is the
    // offered effect's candidate id (`replacementCandidateId`).
    if (matcher.option !== undefined) {
        if (move.kind === "replacement-order") {
            if (move.optionId !== matcher.option) return false;
        } else if (move.kind !== "resolution-choice") return false;
        else if (!move.cardInstanceIds.includes(matcher.option)) return false;
    }

    // issue #2996 — the BINNED half of an ordered-top answer (scry bottom /
    // surveil / Explore). Names, resolved the same way `cards` is; `[]` asserts
    // that nothing was sent away.
    if (secondIds) {
        if (move.kind !== "resolution-choice") return false;
        const second = move.secondZoneIds ?? [];
        if (secondIds.length === 0 && second.length !== 0) return false;
        for (let i = 0; i < secondIds.length; i++) {
            const ids = secondIds[i];
            if (!second.some((id) => ids.has(id))) return false;
        }
    }

    // Issue #3530 — the TAP PLAN, as an exact multiset of card names. Each
    // planned source is claimed by one declared name and every name must find
    // one, so two Forests are two entries and a plan that reached for a third
    // source is refused.
    if (tapsIds) {
        const plan = (move as { tapPlan?: { cardInstanceId: string }[] })
            .tapPlan;
        if (!plan || plan.length !== tapsIds.length) return false;
        const unclaimed = plan.map((tap) => tap.cardInstanceId);
        for (let i = 0; i < tapsIds.length; i++) {
            const ids = tapsIds[i];
            const at = unclaimed.findIndex((id) => ids.has(id));
            if (at === -1) return false;
            unclaimed.splice(at, 1);
        }
    }

    // Issue #8271 — the announced X (CR 107.3) and the activated ability's id
    // (CR 602.1). Only the two kinds that carry them can satisfy either field.
    if (matcher.x !== undefined) {
        if (move.kind !== "cast-spell" && move.kind !== "activate-ability") {
            return false;
        }
        if ((move.chosenX ?? 0) !== matcher.x) return false;
    }
    if (matcher.ability !== undefined) {
        if (move.kind !== "activate-ability") return false;
        if (move.abilityId !== matcher.ability) return false;
    }

    return true;
}

/** One-line rendering of an entry's whole EXPECTATION — what the seat under
 *  test is asserted to do — in the same vocabulary as `describeMatcher`.
 *
 *  Separate from `checkExpectation`'s failure line (`runner.ts`), which renders
 *  the expectation BESIDE the move actually chosen and so reads "chose [x] —
 *  expected one of [y]". This one states the demand alone, with no run behind
 *  it: it is what the Debug panel shows a developer BEFORE they load the
 *  position (issue #3443), so they can tell a bot that failed to make the play
 *  from a bot that was never asked for it.
 *
 *  Pure and state-free — a `predicate` entry is a closure that cannot describe
 *  itself, which is exactly what its mandatory `describe` field is for. */
export function describeExpectation(expect: BladeExpectation): string {
    assertCurrentExpectationKeys(expect);
    if (expect.moves)
        return `one of: ${expect.moves.map(describeMatcher).join(" | ")}`;
    if (expect.mustNot)
        return `never: ${expect.mustNot.map(describeMatcher).join(" | ")}`;
    return expect.describe;
}

/** Issue #13802 — the Must-not expectation was spelled `forbidden`. Every
 *  reader now reads `mustNot`, so an entry still carrying the old key would
 *  fall through each of them and pass VACUOUSLY (the runner to the predicate
 *  branch, the registry lowering to "rules nothing out"). Refuse it loudly,
 *  naming the new key. Called by every reader of an expectation. */
export function assertCurrentExpectationKeys(expect: BladeExpectation): void {
    if (Object.prototype.hasOwnProperty.call(expect, "forbidden")) {
        throw new Error(
            "Blade expectation uses the retired key `forbidden`: the Must-not " +
                "is now spelled `mustNot` (issue #13802). Rename the key."
        );
    }
}

/** One-line, stable, human-readable rendering of a matcher — used in failure
 *  messages and the stretch report. */
export function describeMatcher(matcher: MoveMatcher): string {
    const parts: string[] = [matcher.kind];
    if (matcher.card) parts.push(`card=${matcher.card}`);
    if (matcher.cards) parts.push(`cards=[${matcher.cards.join(", ")}]`);
    if (matcher.second) parts.push(`second=[${matcher.second.join(", ")}]`);
    if (matcher.taps) parts.push(`taps=[${matcher.taps.join(", ")}]`);
    if (matcher.target) parts.push(`target=${matcher.target}`);
    if (matcher.accept !== undefined) parts.push(`accept=${matcher.accept}`);
    if (matcher.option) parts.push(`option=${matcher.option}`);
    if (matcher.x !== undefined) parts.push(`x=${matcher.x}`);
    if (matcher.ability) parts.push(`ability=${matcher.ability}`);
    return parts.join(" ");
}

/** One-line rendering of an actual chosen move, in the same name vocabulary
 *  as the matchers so a failure diff reads side by side. */
export function describeChosenMove(
    state: GameState,
    move: Move | null
): string {
    if (!move) return "<no move>";
    const nameOf = (id: string): string => {
        const inst = allInstances(state).find((c) => c.id === id);
        if (!inst) {
            const seat = state.players.find((p) => p.id === id);
            if (seat) return seat.id === state.players[0].id ? "me" : "opp";
            return id;
        }
        const cardId = (inst.card as { id?: string } | undefined)?.id;
        if (!cardId) return inst.id;
        return tryGetDefinition(cardId)?.name ?? cardId;
    };
    const parts: string[] = [move.kind];
    const acting = movingCardIds(move).map(nameOf);
    if (acting.length) parts.push(`cards=[${acting.join(", ")}]`);
    const targets = targetedIds(move).map(nameOf);
    if (targets.length) parts.push(`targets=[${targets.join(", ")}]`);
    const accept = moveAccept(move);
    if (accept !== undefined) parts.push(`accept=${accept}`);
    // Issue #3530 — the same reason #2996 prints the binned half below: since a
    // cast involving a finite mana source enumerates two candidates differing
    // ONLY in their tap plan, a failure diff that omitted the plan would print
    // the two answers identically.
    const plan = (move as { tapPlan?: { cardInstanceId: string }[] }).tapPlan;
    if (plan?.length) {
        parts.push(
            `taps=[${plan.map((tap) => nameOf(tap.cardInstanceId)).join(", ")}]`
        );
    }
    // issue #2996 — without this an ordered-top failure printed only the kept
    // half, so "kept both" and "kept both, binned neither" (the two answers the
    // pair discriminates) rendered identically in the diff.
    if (move.kind === "resolution-choice") {
        const second = (move.secondZoneIds ?? []).map(nameOf);
        if (second.length) parts.push(`second=[${second.join(", ")}]`);
    }
    return parts.join(" ");
}
