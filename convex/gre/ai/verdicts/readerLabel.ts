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
import {
    describeMove,
    instanceName,
    targetLabel,
    type InstanceNamer,
} from "../../describeMove";
import { findCardInAnyZone } from "../../lookup";
import { visiblePermanentLines } from "./judgeBoard";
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

/** The battlefield permanents that share their name with another permanent
 *  there, by id. A reader is shown these with their id — `Ugin's Labyrinth
 *  [127]` — the id the model's board prints beside every permanent
 *  (`judgeBoard.ts`) and the owner's board shows on exactly these cards
 *  (`verdictPositionView`'s `badgedIds`), so two candidates that differ only
 *  by WHICH copy they use read apart, and each copy can be found on the board
 *  (issue #11967). */
export function homonymPermanentIds(state: GameState): Set<string> {
    const byName = new Map<string, string[]>();
    for (let i = 0; i < state.players.length; i++) {
        const battlefield = state.players[i].battlefield;
        for (let j = 0; j < battlefield.length; j++) {
            const id = battlefield[j].id;
            const name = instanceName(state, id);
            byName.set(name, (byName.get(name) ?? []).concat(id));
        }
    }
    const out = new Set<string>();
    byName.forEach((ids) => {
        if (ids.length > 1) ids.forEach((id) => out.add(id));
    });
    return out;
}

const HOMONYMS = new WeakMap<GameState, Set<string>>();

/** The reader's namer on `state`: a card by its name, a permanent that has a
 *  same-named one beside it by its name and id. */
function readerNamer(state: GameState): InstanceNamer {
    let homonyms = HOMONYMS.get(state);
    if (!homonyms) {
        homonyms = homonymPermanentIds(state);
        HOMONYMS.set(state, homonyms);
    }
    const named = homonyms;
    return (s, id) =>
        named.has(id) ? `${instanceName(s, id)} [${id}]` : instanceName(s, id);
}

const SIGHTS = new WeakMap<GameState, Map<string, string>>();

/** The namer of what a reader SEES: a permanent by its whole board line for
 *  `seatId` (`visiblePermanentLines` — name, tapped, counters, attachments),
 *  never its id; any other card by its name. Two moves that read the same
 *  under it use copies a person at the table cannot tell apart. */
function sightNamer(state: GameState, seatId: string): InstanceNamer {
    let lines = SIGHTS.get(state);
    if (!lines) {
        lines = visiblePermanentLines(state, seatId);
        SIGHTS.set(state, lines);
    }
    const seen = lines;
    return (s, id) => seen.get(id) ?? instanceName(s, id);
}

/** The cards (or players) a choice names, in order, by `nameOf`. */
function cardsNamed(
    state: GameState,
    nameOf: InstanceNamer,
    ids: readonly string[]
): string {
    return ids
        .map(
            (id) =>
                state.players.find((p) => p.id === id)?.name ??
                nameOf(state, id)
        )
        .join(", ");
}

/** A choice among abstract options (a colour, an amount, a mode): its ids are
 *  the options', never cards, so it reads as the options' own words. */
function optionChoiceLabel(
    state: GameState,
    move: Extract<Move, { kind: "resolution-choice" }>
): string | undefined {
    const choice =
        state.pendingChoices?.find((c) => c.choiceId === move.choiceId) ??
        state.pendingChoices?.[0];
    const options = choice?.options;
    if (!options) return undefined;
    const picked = move.cardInstanceIds.map(
        (id) => options.find((o) => o.id === id)?.label ?? id
    );
    return picked.length > 0 ? `choose: ${picked.join("; ")}` : "choose none";
}

/** Where the kept cards of a split choice go, in words. */
const KEPT_ZONE_WORDS: Record<string, string> = {
    "library-top": "on top of your library",
    hand: "into your hand",
    battlefield: "onto the battlefield",
};

/** Where the other cards of a split choice go, in words. */
const SECOND_ZONE_WORDS: Record<string, string> = {
    "library-bottom": "on the bottom of your library",
    graveyard: "into your graveyard",
    exile: "into exile",
};

/**
 * A choice that splits looked-at cards between two zones (scry, surveil,
 * Ponder: `order-top`; Impulse-style looks and hideaway: `look-distribute`),
 * named by the zone each pile goes to — "on top of your library: A; into
 * your graveyard: B" — never by "2nd zone", which leaves a reader guessing
 * which pile is which. A `look-distribute` sends every looked-at card it did
 * not take to `destination` whether or not the answer orders them, so its
 * second pile is the rest of the look; one with no `keepTo` (hideaway,
 * manifest dread, reveal-and-categorize) names the pick as "pick", the prompt
 * saying where it goes. A look into an opponent's library (CR 701.29a
 * fateseal, `zoneOwnerId`) says "their library". `undefined` for any other
 * choice.
 */
function splitChoiceLabel(
    state: GameState,
    nameOf: InstanceNamer,
    move: Extract<Move, { kind: "resolution-choice" }>
): string | undefined {
    const choice =
        state.pendingChoices?.find((c) => c.choiceId === move.choiceId) ??
        state.pendingChoices?.[0];
    if (!choice) return undefined;
    const pile = (words: string, ids: readonly string[]) =>
        `${words}: ${ids.length > 0 ? cardsNamed(state, nameOf, ids) : "nothing"}`;
    const theirs =
        choice.zoneOwnerId !== undefined &&
        choice.zoneOwnerId !== choice.playerId;
    const whose = (words: string | undefined) =>
        theirs ? words?.replace("your library", "their library") : words;
    const secondWords = whose(SECOND_ZONE_WORDS[choice.destination ?? ""]);
    if (choice.kind === "order-top") {
        const kept = pile(
            whose(KEPT_ZONE_WORDS["library-top"]) as string,
            move.cardInstanceIds
        );
        return secondWords
            ? `${kept}; ${pile(secondWords, move.secondZoneIds ?? [])}`
            : kept;
    }
    if (choice.kind !== "look-distribute") return undefined;
    const taken = new Set(move.cardInstanceIds);
    const ordered = move.secondZoneIds ?? [];
    const rest = [
        ...ordered,
        ...(choice.candidateIds ?? []).filter(
            (id) => !taken.has(id) && !ordered.includes(id)
        ),
    ];
    const kept = pile(
        choice.keepTo ? KEPT_ZONE_WORDS[choice.keepTo] : "pick",
        move.cardInstanceIds
    );
    return secondWords ? `${kept}; ${pile(secondWords, rest)}` : kept;
}

/** One chosen mode in words: its text with X filled in, then its targets. */
function modeClause(
    state: GameState,
    nameOf: InstanceNamer,
    text: string,
    chosenX: number | undefined,
    targets: readonly (TargetSelection | undefined)[]
): string {
    const filled =
        chosenX === undefined ? text : text.replace(/\bX\b/g, String(chosenX));
    const named = targets
        .filter((t): t is TargetSelection => t !== undefined)
        .map((t) => targetLabel(state, t, nameOf));
    return named.length > 0 ? `${filled} → ${named.join(", ")}` : filled;
}

/** What an attacker attacks: the planeswalker or battle it was declared at
 *  (CR 506.3, 508.1b), else the player its controller attacks — the one
 *  opponent in a two-player game. */
function attackedBy(
    state: GameState,
    nameOf: InstanceNamer,
    move: Extract<Move, { kind: "declare-attackers" }>,
    attackerId: string
): string {
    const target = move.attackTargets?.[attackerId];
    if (target !== undefined) {
        const player = state.players.find((p) => p.id === target);
        return player ? player.name : nameOf(state, target);
    }
    const controller = state.players.find((p) =>
        p.battlefield.some((c) => c.id === attackerId)
    );
    return (
        state.players.find((p) => p.id !== controller?.id)?.name ??
        "the opponent"
    );
}

/** An attack as a reader is shown it: each attacker with what it attacks,
 *  then the optional costs paid (exert, enlist), as `describeMove` says them. */
function attackLabel(
    state: GameState,
    nameOf: InstanceNamer,
    move: Extract<Move, { kind: "declare-attackers" }>
): string {
    if (move.attackerIds.length === 0) return "no attacks";
    const attackers = move.attackerIds
        .map(
            (id) =>
                `${nameOf(state, id)} → ${attackedBy(state, nameOf, move, id)}`
        )
        .join(", ");
    // The costs as the describer phrases them, on the attack without targets.
    const plain = describeMove(
        { ...move, attackTargets: undefined },
        state,
        nameOf
    );
    const costs = plain.match(/ \((exert|enlist): .*\)$/)?.[0] ?? "";
    return `attack: ${attackers}${costs}`;
}

/**
 * `move` as a reader is shown it on `state` (name the seats first —
 * `withSeatsNamedForReader`). A modal cast or activation names its chosen
 * modes in words, each followed by the targets it owns:
 * `cast Kozilek's Command (X=3): Target player scries 3, then draws a card →
 * you; Exile target creature with mana value 3 or less → Detective's Phoenix`.
 * An attack names what each attacker attacks. A permanent with a same-named
 * one on the battlefield is named with its id (`homonymPermanentIds`). Every
 * other move reads as `describeMove` has it.
 */
export function readerMoveLabel(move: Move, state: GameState): string {
    return labelWith(move, state, readerNamer(state));
}

/**
 * What a reader can SEE of `move` on `state` from `seatId`: its label with
 * every permanent named by its board line instead of its id. Two candidates
 * with the same sight differ only by which of two identical-looking copies
 * they use, and are one candidate to a reader (`judgeCandidatesOf`).
 *
 * A reader CAN see whether one move names the same copy twice or two copies
 * once each: both blockers on one Goblin Guide is not one blocker on each
 * (issue #12177). So when a move names two or more distinct permanents that
 * share a board line, each is told apart as `(copy N)`, numbered in the order
 * the move first names it; a line named through one permanent only stays bare,
 * which keeps "block this Guide" and "block that Guide" one candidate.
 */
export function readerMoveSight(
    move: Move,
    state: GameState,
    seatId: string
): string {
    const sight = sightNamer(state, seatId);
    const idsByLine = new Map<string, string[]>();
    const plain = labelWith(move, state, (s, id) => {
        const line = sight(s, id);
        const ids = idsByLine.get(line) ?? [];
        if (!ids.includes(id)) ids.push(id);
        idsByLine.set(line, ids);
        return line;
    });
    const shared = [...idsByLine.values()].some((ids) => ids.length > 1);
    if (!shared) return plain;
    return labelWith(move, state, (s, id) => {
        const line = sight(s, id);
        const ids = idsByLine.get(line) ?? [];
        return ids.length > 1 ? `${line} (copy ${ids.indexOf(id) + 1})` : line;
    });
}

function labelWith(
    move: Move,
    state: GameState,
    nameOf: InstanceNamer
): string {
    const option =
        move.kind === "resolution-choice"
            ? optionChoiceLabel(state, move)
            : undefined;
    if (option !== undefined) return option;
    const split =
        move.kind === "resolution-choice"
            ? splitChoiceLabel(state, nameOf, move)
            : undefined;
    if (split !== undefined) return split;
    // The cards a choice keeps or bottoms are the choice: name them.
    if (move.kind === "resolution-choice" || move.kind === "mulligan-bottom") {
        const head = describeMove(move, state, nameOf);
        const kept = cardsNamed(state, nameOf, move.cardInstanceIds);
        const second =
            move.kind === "resolution-choice" && move.secondZoneIds?.length
                ? `; to the 2nd zone: ${cardsNamed(state, nameOf, move.secondZoneIds)}`
                : "";
        return kept || second ? `${head}: ${kept}${second}` : head;
    }
    if (move.kind === "declare-attackers") {
        return attackLabel(state, nameOf, move);
    }
    if (!isModal(move)) return describeMove(move, state, nameOf);
    const ids = move.chosenModeIds ?? [];
    const head = describeMove(
        {
            ...move,
            targets: [],
            chosenModeIds: undefined,
            modeTargetCounts: undefined,
        },
        state,
        nameOf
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
            modeClause(state, nameOf, textOf(id, i), move.chosenX, [])
        );
        return `${head}: ${clauses.join("; ")}${modeClause(state, nameOf, "", undefined, move.targets)}`;
    }
    const clauses = ids.map((id, i) =>
        modeClause(state, nameOf, textOf(id, i), move.chosenX, slices[i] ?? [])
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
    "attackTargets",
    "cardInstanceIds",
    "secondZoneIds",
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
        // A float's option: its label names the mana it makes. A
        // decision-cost activation's label does not, so its index stays.
        if (
            key === "manaChoiceIndex" &&
            move.kind === "activate-mana-ability" &&
            move.abilityId === undefined
        )
            continue;
        if (value && typeof value === "object" && !Array.isArray(value)) {
            const innerFields = Object.entries(value);
            for (let g = 0; g < innerFields.length; g++) {
                const [inner, innerValue] = innerFields[g];
                const names = namedCards(state, innerValue);
                if (names.length > 0) {
                    // A map keyed by a card (attacker → what it attacks)
                    // reads "card → card"; a named field, by its own verb.
                    const lead = findCardInAnyZone(state, inner)
                        ? `${instanceName(state, inner)} →`
                        : keyWords(inner);
                    out.push(`${lead} ${names.join(", ")}`);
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
            // An id field says the cards it names, or its value when that is
            // words: a raw id (a stack item, a choice, a definition, an
            // instance) is never a reader's word.
            const names = namedCards(state, value);
            if (names.length > 0) {
                out.push(`${keyWords(key)} ${names.join(", ")}`);
            } else if (
                typeof value === "string" &&
                /^[a-z][a-z-]*$/.test(value)
            ) {
                // An id that IS words (a cost leg "life", an alternative
                // cost "bestow"), said as words.
                out.push(`${keyWords(key)} ${value.replace(/-/g, " ")}`);
            }
            continue;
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
