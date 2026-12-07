// The candidate label a READER is shown — the Judge model and the owner reading
// a Playbook position (issue #11967, ADR 0187).
//
// `describeMove` is the shared vocabulary the verdict machinery matches on: a
// recorded candidate's `description` is found again by its sentence
// (`pairTrace.findJudgedMove`), so rewording it would strand every recorded
// modal candidate. A reader needs more than that vocabulary carries, and this
// module adds it on top without touching it:
//
// - **Modes in words.** A cast or an activation of a modal object reads its
//   chosen modes from the card's own mode text, each with the targets its
//   instance owns (`modeInstances`, ADR 0094) — never the raw mode ids. Two
//   casts of one card that differ only by mode are two different decisions,
//   and the upkeep scry of Kozilek's Command (issue #11346's owner sample) is
//   the whole reason the cast is right.
// - **Seats by role.** The rebuilt board's seats carry the blade harness's
//   names ("Blade P1"); a reader is shown "you" / "the opponent", from the
//   deciding seat's point of view.
// - **Differences in words.** Two candidates that still read the same are told
//   apart by what a person at the table could see differ — the permanents
//   tapped and the mana they make, the cost picks, the life paid — never by a
//   move key. `readerMoveDetails` lists those facts; the caller shows only the
//   ones that differ, and collapses what nothing visible tells apart.
//
// PURE: read-only projections of `state`.

import { tryGetDefinition } from "../../../cards";
import type { TargetSelection } from "../../../cards/types";
import { buildAutoTapSources } from "../../autoTap";
import { relativeSeatIndexes } from "../../canonicalMoveKey";
import { manaGateBattlefields } from "../../constants";
import { describeMove, instanceName, targetLabel } from "../../describeMove";
import { findCardInAnyZone } from "../../lookup";
import { MANA_COLORS } from "../../manaColors";
import { modeInstances } from "../../modeSelection";
import type { ManaTap, Move } from "../../moves";
import type { GameState } from "../../state";
import { effectiveAbilityOf } from "../abilityTiming";

/** What the deciding seat is called in a reader's label. */
export const READER_SELF_NAME = "you";

/** The name of the seat `seat` places relative to the deciding one (0 = the
 *  decider itself), in a game of `seatCount` seats. */
function roleName(seat: number, seatCount: number, selfName: string): string {
    if (seat === 0) return selfName;
    return seatCount === 2 ? "the opponent" : `opponent ${seat}`;
}

/** Name every seat of a REBUILT position by its role relative to `seatId`, so
 *  the describer's sentences read "the opponent" rather than the blade
 *  harness's "Blade P2". Mutates `state`; callers pass a board they built.
 *  Derived from the same relative seat frame `canonicalMoveKey` keys in, so a
 *  third seat gets a number rather than a special case. */
export function nameSeatsByRole(
    state: GameState,
    seatId: string,
    selfName: string
): void {
    const seats = relativeSeatIndexes(state, seatId);
    for (let i = 0; i < state.players.length; i++) {
        const player = state.players[i];
        const seat = seats.get(player.id);
        if (seat === undefined) continue;
        player.name = roleName(seat, state.players.length, selfName);
    }
}

/** `state` with its seats named by role for the reader at `seatId` ("you" /
 *  "the opponent"). A shallow copy: zones are shared, only names differ. */
export function withSeatsNamedForReader(
    state: GameState,
    seatId: string
): GameState {
    const named: GameState = {
        ...state,
        players: state.players.map((p) => ({ ...p })),
    };
    nameSeatsByRole(named, seatId, READER_SELF_NAME);
    return named;
}

type ModalMove = Extract<Move, { kind: "cast-spell" | "activate-ability" }>;

function isModal(move: Move): move is ModalMove {
    return (
        (move.kind === "cast-spell" || move.kind === "activate-ability") &&
        (move.chosenModeIds?.length ?? 0) > 0
    );
}

/** The mode texts of the object `move` announces, by id. A cast reads the
 *  card's printed modes; an activation, its ability's — granted ones
 *  included (`effectiveAbilityOf`, CR 613.1f). */
function modeTextsOf(move: ModalMove, state: GameState): Map<string, string> {
    const card = findCardInAnyZone(state, move.cardInstanceId);
    if (!card) return new Map();
    const modes =
        move.kind === "cast-spell"
            ? tryGetDefinition((card.card as { id?: string }).id ?? "")?.modes
            : effectiveAbilityOf(card, move.abilityId)?.modes;
    return new Map((modes ?? []).map((m) => [m.id, m.label]));
}

/** One chosen mode in words: its text with X filled in, then its targets. */
function modeClause(
    state: GameState,
    text: string,
    chosenX: number | undefined,
    targets: readonly (TargetSelection | undefined)[]
): string {
    const filled =
        chosenX === undefined ? text : text.replace(/\bX\b/g, String(chosenX));
    const named = targets
        .filter((t): t is TargetSelection => t !== undefined)
        .map((t) => targetLabel(state, t));
    return named.length > 0 ? `${filled} → ${named.join(", ")}` : filled;
}

/**
 * `move` as a reader is shown it on `state` (name the seats first —
 * `withSeatsNamedForReader`). A modal cast or activation names its chosen
 * modes in words, each followed by the targets it owns:
 * `cast Kozilek's Command (X=3): Target player scries 3, then draws a card →
 * you; Exile target creature with mana value 3 or less → Detective's Phoenix`.
 * Every other move reads as `describeMove` has it.
 */
export function readerMoveLabel(move: Move, state: GameState): string {
    if (!isModal(move)) return describeMove(move, state);
    const ids = move.chosenModeIds ?? [];
    const head = describeMove(
        {
            ...move,
            targets: [],
            chosenModeIds: undefined,
            modeTargetCounts: undefined,
        },
        state
    );
    const texts = modeTextsOf(move, state);
    const textOf = (id: string, i: number) => texts.get(id) ?? `mode ${i + 1}`;
    let slices: (TargetSelection | undefined)[][];
    try {
        slices = modeInstances(ids, move.modeTargetCounts, move.targets).map(
            (instance) => instance.targets
        );
    } catch {
        // No per-instance spans to split by: name the modes, then every
        // target once at the end rather than hand one mode another's.
        const clauses = ids.map((id, i) =>
            modeClause(state, textOf(id, i), move.chosenX, [])
        );
        return `${head}: ${clauses.join("; ")}${modeClause(state, "", undefined, move.targets)}`;
    }
    const clauses = ids.map((id, i) =>
        modeClause(state, textOf(id, i), move.chosenX, slices[i] ?? [])
    );
    return `${head}: ${clauses.join("; ")}`;
}

/** `{G}{G}` — the mana an option makes, as a reader writes it. */
function manaText(mana: Partial<Record<string, number>>): string {
    return MANA_COLORS.map((c) => `{${c}}`.repeat(mana[c] ?? 0)).join("");
}

/** One tap of a plan: the permanent, and — when it can make more than one
 *  kind of mana — what it makes here. */
function tapStepLabel(state: GameState, step: ManaTap): string {
    const name = instanceName(state, step.cardInstanceId);
    if (step.manaChoiceIndex === undefined) return name;
    const card = state.players
        .flatMap((p) => p.battlefield)
        .find((c) => c.id === step.cardInstanceId);
    if (!card) return name;
    const option = buildAutoTapSources(
        [{ ...card, isTapped: false }],
        manaGateBattlefields(state)
    )[0]?.options.find((o) => o.manaChoiceIndex === step.manaChoiceIndex);
    const made = option ? manaText(option.mana) : "";
    return made ? `${name} for ${made}` : name;
}

/** `sacrificeIds` → `sacrifice`, `tapOtherIds` → `tap other`. */
function keyWords(key: string): string {
    return key
        .replace(/Ids?$/, "")
        .replace(/([a-z])([A-Z])/g, "$1 $2")
        .toLowerCase();
}

/** The cards an id-carrying value names, in order; ids naming no card
 *  (a player, a stack item) are left out. */
function namedCards(state: GameState, value: unknown): string[] {
    const ids =
        typeof value === "string"
            ? [value]
            : Array.isArray(value)
              ? value.filter((v): v is string => typeof v === "string")
              : [];
    return ids
        .filter((id) => findCardInAnyZone(state, id) !== undefined)
        .map((id) => instanceName(state, id));
}

/** Fields a label already says, or that carry no human-visible choice. */
const SAID_ELSEWHERE = new Set([
    "kind",
    "cardInstanceId",
    "abilityId",
    "targets",
    "confirmTargets",
    "chosenModeIds",
    "modeTargetCounts",
    "tapPlan",
    // In the label, or phrased by `readerMoveDetails` itself.
    "chosenX",
    "chosenXColors",
    "payLife",
    "phyrexianLifePips",
]);

/** The cards a move picks besides its targets — its cost picks, its
 *  harmonize creature, the artifacts it improvises with — one phrase per
 *  field, by the field's own verb: `sacrifice Goblin Bombardment`,
 *  `exile from graveyard Lotus Petal`; then every other plain choice the
 *  move carries, in its field's words (`additional cost leg life`). */
function pickPhrases(state: GameState, move: Move): string[] {
    const out: string[] = [];
    const fields = Object.entries(move);
    for (let f = 0; f < fields.length; f++) {
        const [key, value] = fields[f];
        if (SAID_ELSEWHERE.has(key)) continue;
        if (value && typeof value === "object" && !Array.isArray(value)) {
            const innerFields = Object.entries(value);
            for (let g = 0; g < innerFields.length; g++) {
                const [inner, innerValue] = innerFields[g];
                const names = namedCards(state, innerValue);
                if (names.length > 0) {
                    out.push(`${keyWords(inner)} ${names.join(", ")}`);
                } else if (
                    innerValue &&
                    typeof innerValue === "object" &&
                    !Array.isArray(innerValue)
                ) {
                    const deep = Object.values(innerValue).flatMap((v) =>
                        namedCards(state, v)
                    );
                    if (deep.length > 0) {
                        out.push(`${keyWords(inner)} ${deep.join(", ")}`);
                    }
                }
            }
            continue;
        }
        if (/Ids?$/.test(key)) {
            const names = namedCards(state, value);
            if (names.length > 0) {
                out.push(`${keyWords(key)} ${names.join(", ")}`);
                continue;
            }
        }
        // A plain choice the label leaves out (which additional-cost leg, a
        // declined cost replacement): said by its field's words, so two
        // moves that differ only there never read — and merge — as one.
        if (value === true) out.push(keyWords(key));
        else if (typeof value === "string" || typeof value === "number") {
            out.push(`${keyWords(key)} ${value}`);
        }
    }
    return out;
}

/**
 * The human-visible facts of `move` its label may leave out, one phrase each:
 * the permanents its mana comes from (in order, with the mana a choice land
 * makes), the cards its costs pick, the life it pays. A caller telling two
 * same-reading candidates apart shows the phrases that differ between them;
 * two candidates whose phrases are all the same are, to a person at the
 * table, the same move.
 */
export function readerMoveDetails(move: Move, state: GameState): string[] {
    const out: string[] = [];
    const tapPlan = "tapPlan" in move ? move.tapPlan : undefined;
    if (tapPlan && tapPlan.length > 0) {
        out.push(
            `tapping ${tapPlan.map((s) => tapStepLabel(state, s)).join(", ")}`
        );
    }
    if (move.kind === "cast-spell" && move.payLife) {
        out.push(`paying ${move.payLife} life`);
    }
    if (move.kind === "activate-ability" && move.phyrexianLifePips) {
        out.push(`paying life for ${move.phyrexianLifePips} Phyrexian mana`);
    }
    if (move.kind === "cast-spell" && move.chosenXColors?.length) {
        out.push(`X paid as ${manaText(countColors(move.chosenXColors))}`);
    }
    return out.concat(pickPhrases(state, move));
}

function countColors(colors: readonly string[]): Record<string, number> {
    const out: Record<string, number> = {};
    for (let i = 0; i < colors.length; i++) {
        out[colors[i]] = (out[colors[i]] ?? 0) + 1;
    }
    return out;
}
