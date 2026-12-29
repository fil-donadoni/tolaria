// What the Generated Vector reads of an ACTIVATION (issue #13539): per
// recorded candidate of an `activate` entry that is itself an activation,
// the ability's kind and the Ops of its script, whether its vector change is
// the cost alone, whether its vector equals `pass`'s or another candidate's,
// and whether it was taken in response. `./activateCensus` sums these.
//
// COST-ONLY. The candidate's vector is read off its settled 1-ply probe
// (`candidateSettledState`, the board `playbookVectorsOf` reads). The COST
// BOARD is the same probe with the effect taken out and nothing else: the
// move applied (its cost paid), the stack object it announced left where it
// is but pointed at no ability, so it resolves as nothing (`resolveTopOfStack`
// finds no ability for its id) at the very point the real one resolves —
// `policyProbeState` then takes the same path on both boards: the same
// horizon, the same item beneath resolved or not. A mana ability never uses
// the stack (CR 605.3b): its cost board takes the mana it added back out of
// the pool, keeping what it paid. When the two boards read the same vector,
// the activation's change is its cost alone: the vector cannot see what the
// ability did. A `repeat-loop` (CR 733.2a) has no single cost to separate and
// reads `null`.
//
// SUSPENDED. When the settled probe still holds the stack object the
// activation announced, its announcement never resolved in the probe (a
// response stopped on its own choice, or the probe does not resolve it): the
// vector reads the announcement, never the effect — counted as cost-only,
// and as suspended.
//
// COST AGAINST EFFECT (issue #13922). The columns the cost changes (the
// position against the cost board) and the columns the effect changes (the
// cost board against the candidate): the count of column names whose value
// differs, a crude size a tree's splits can tell apart. An effect that moves
// fewer columns than its cost is drowned in it.
//
// Reaches the engine (the position is rebuilt): kept out of any barrel a leaf
// evaluation imports, like `./entry`.

import { tryGetDefinition } from "../../../cards";
import type { ActivatedAbility } from "../../../cards/types";
import { getEffectiveActivatedAbilities } from "../../activatedAbilities";
import { cloneGameState } from "../../clone";
import type { Move } from "../../moves";
import {
    answeredStackItemId,
    applyMoveInSearch,
    passEndsStep,
    passResolvedItemId,
    policyProbeState,
} from "../../search";
import type { CardInstanceState, GameState } from "../../state";
import { DEFAULT_EVAL_WEIGHTS } from "../evalWeights";
import { candidateSettledState } from "../verdicts/evalPairs";
import { rebuiltPlaybookDecision } from "./entry";
import type { NamedVector, PlaybookEntry } from "./types";

/** The move kinds the `activate` Decision Class holds (`CLASS_OF_MOVE_KIND`). */
export const ACTIVATE_MOVE_KINDS = [
    "activate-ability",
    "activate-granted-ability",
    "activate-mana-ability",
    "repeat-loop",
] as const;

export type ActivateMoveKind = (typeof ACTIVATE_MOVE_KINDS)[number];

/** The Op label of an ability with no script: it adds mana by its mana
 *  fields alone. */
export const MANA_ONLY_OPS = "(mana)";
/** The Op label of an ability resolved by a closure, no script. */
export const CLOSURE_OPS = "(closure)";
/** The id the cost board's announcement is pointed at: no ability has it,
 *  so the announcement resolves as nothing. */
const EFFECT_REMOVED_ABILITY_ID = "(effect removed)";

/** The Op label of an ability whose definition is not found. */
export const UNRESOLVED_OPS = "(unresolved)";

/** One activation candidate of one entry, as the vector reads it. */
export type ActivateReading = {
    /** The candidate's index in the entry. */
    index: number;
    kind: ActivateMoveKind;
    /** The distinct Op names of the ability's script, sorted, or one of the
     *  `(…)` labels when it has none. */
    ops: string[];
    /** The candidate's vector carries none of its effect: it equals its cost
     *  board's, or the effect never resolved in the probe (`suspended`);
     *  `null` = no single cost to separate (`repeat-loop`). */
    costOnly: boolean | null;
    /** The columns the cost changes: the position's vector against the cost
     *  board's; 0 when there is no cost to separate. */
    costColumns: number;
    /** The columns the effect changes: the cost board's vector against the
     *  candidate's; 0 when there is no cost to separate or it is
     *  suspended. */
    effectColumns: number;
    /** The settled probe still holds the stack object the activation
     *  announced: the announcement never resolved in the probe. */
    suspended: boolean;
    /** The candidate's vector equals a `pass` candidate's. */
    sameAsPass: boolean;
    /** The candidate's vector equals another non-`pass` candidate's. */
    sameAsOther: boolean;
    /** The decision was taken with the stack non-empty. */
    inResponse: boolean;
    /** The judgement names this candidate right. */
    right: boolean;
};

function isActivateKind(kind: string): kind is ActivateMoveKind {
    return (ACTIVATE_MOVE_KINDS as readonly string[]).includes(kind);
}

/** The column names whose value differs between `a` and `b` (a name only
 *  one side holds counts zero on the other). Both are sorted by name. */
export function changedColumns(a: NamedVector, b: NamedVector): number {
    let i = 0;
    let j = 0;
    let changed = 0;
    while (i < a.length || j < b.length) {
        if (j >= b.length || (i < a.length && a[i][0] < b[j][0])) {
            if (a[i][1] !== 0) changed++;
            i++;
        } else if (i >= a.length || b[j][0] < a[i][0]) {
            if (b[j][1] !== 0) changed++;
            j++;
        } else {
            if (a[i][1] !== b[j][1]) changed++;
            i++;
            j++;
        }
    }
    return changed;
}

function sameVector(a: NamedVector, b: NamedVector): boolean {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
        if (a[i][0] !== b[i][0] || a[i][1] !== b[i][1]) return false;
    }
    return true;
}

/** The activation readings of `entry`'s candidates, in candidate order,
 *  activations only. Throws as `playbookVectorsOf` does when the position no
 *  longer rebuilds. */
export function activateReadingsOf(entry: PlaybookEntry): ActivateReading[] {
    const { state, seatId, moves, read } = rebuiltPlaybookDecision({
        id: entry.verdictId,
        ...entry.position,
        candidates: entry.candidates,
    });
    const settledStates = moves.map((move) =>
        candidateSettledState(state, seatId, move)
    );
    const settled = settledStates.map(read);
    const right = new Set(entry.rightIndexes);
    const inResponse = state.stack.length > 0;
    const position = read(state);
    const out: ActivateReading[] = [];
    for (let i = 0; i < moves.length; i++) {
        const move = moves[i];
        if (!isActivateKind(move.kind)) continue;
        let sameAsPass = false;
        let sameAsOther = false;
        for (let j = 0; j < moves.length; j++) {
            if (j === i || !sameVector(settled[i], settled[j])) continue;
            if (moves[j].kind === "pass") sameAsPass = true;
            else sameAsOther = true;
        }
        const cost = costBoardOf(state, seatId, move);
        const announcedId = cost?.announcedId;
        const suspended =
            announcedId !== undefined &&
            settledStates[i].stack.some((item) => item.id === announcedId);
        const costVector = cost === null ? null : read(cost.board);
        const effectColumns =
            costVector === null || suspended
                ? 0
                : changedColumns(costVector, settled[i]);
        out.push({
            index: i,
            kind: move.kind,
            ops: abilityOpsOf(state, move),
            costOnly: cost === null ? null : suspended || effectColumns === 0,
            costColumns:
                costVector === null ? 0 : changedColumns(position, costVector),
            effectColumns,
            suspended,
            sameAsPass,
            sameAsOther,
            inResponse,
            right: right.has(i),
        });
    }
    return out;
}

/** The settled probe of `move` with its effect taken out (header), and the
 *  id of the stack object the move announced, if it announced one. */
export function costBoardOf(
    state: GameState,
    botId: string,
    move: Move
): { board: GameState; announcedId?: string } | null {
    if (move.kind === "repeat-loop") return null;
    const probe = cloneGameState(state);
    const onStack = new Set(state.stack.map((item) => item.id));
    applyMoveInSearch(probe, botId, move);
    const announced = probe.stack.findIndex(
        (item) =>
            !onStack.has(item.id) &&
            item.abilityId !== undefined &&
            item.triggeredAbilityId === undefined
    );
    const announcedId = announced >= 0 ? probe.stack[announced].id : undefined;
    if (announced >= 0) {
        probe.stack[announced].abilityId = EFFECT_REMOVED_ABILITY_ID;
    } else if (
        move.kind === "activate-mana-ability" ||
        move.kind === "activate-granted-ability"
    ) {
        // CR 605.3b — a mana ability resolves at once: what it did is the
        // mana it added. A colour's count never rises above the pool before
        // the move, so the mana the cost paid out of the pool stays paid.
        const before = state.players.find((p) => p.id === botId);
        const after = probe.players.find((p) => p.id === botId);
        if (before && after) {
            const pool: Record<string, number> = {};
            const colours = Object.keys(after.manaPool);
            for (let i = 0; i < colours.length; i++) {
                const c = colours[i];
                const kept = Math.min(
                    after.manaPool[c] ?? 0,
                    before.manaPool[c] ?? 0
                );
                if (kept > 0 || c in before.manaPool) pool[c] = kept;
            }
            after.manaPool = pool;
            if (before.restrictedMana === undefined) {
                delete after.restrictedMana;
            } else {
                after.restrictedMana = before.restrictedMana.map((r) => ({
                    ...r,
                }));
            }
        }
    }
    const board = policyProbeState(
        probe,
        move,
        DEFAULT_EVAL_WEIGHTS,
        botId,
        passEndsStep(state, botId),
        answeredStackItemId(state, botId, move),
        passResolvedItemId(state, botId)
    );
    return announcedId === undefined ? { board } : { board, announcedId };
}

/** The ability `move` activates, or undefined when it is not found. A
 *  `repeat-loop` names the ability its first step activates. */
export function activatedAbilityOf(
    state: GameState,
    move: Move
): ActivatedAbility | undefined {
    if (move.kind === "activate-granted-ability") {
        return tryGetDefinition(move.sourceCardId)?.activatedAbilities?.find(
            (a) => a.id === move.abilityId
        );
    }
    let instanceId: string | undefined;
    let abilityId: string | undefined;
    if (
        move.kind === "activate-ability" ||
        move.kind === "activate-mana-ability"
    ) {
        instanceId = move.cardInstanceId;
        abilityId = move.abilityId;
    } else if (move.kind === "repeat-loop") {
        const step = move.steps.find((s) => s.kind === "activate-ability");
        if (step?.kind === "activate-ability") {
            instanceId = step.cardInstanceId;
            abilityId = step.abilityId;
        }
    }
    if (instanceId === undefined) return undefined;
    const card = instanceOf(state, instanceId);
    if (!card) return undefined;
    // CR 613.1f — the abilities it has post-layer, granted ones included.
    return getEffectiveActivatedAbilities(card).find(
        (r) => r.ability.id === abilityId
    )?.ability;
}

function instanceOf(
    state: GameState,
    instanceId: string
): CardInstanceState | undefined {
    const players = state.players;
    for (let i = 0; i < players.length; i++) {
        const p = players[i];
        const zones = [p.battlefield, p.graveyard, p.hand, p.exile];
        for (let j = 0; j < zones.length; j++) {
            const found = zones[j].find((c) => c.id === instanceId);
            if (found) return found;
        }
    }
    return undefined;
}

/** The distinct Op names of `move`'s ability script, sorted; a `(…)` label
 *  when it has none. */
export function abilityOpsOf(state: GameState, move: Move): string[] {
    const ability = activatedAbilityOf(state, move);
    if (!ability) {
        // CR 305.6 — a basic land's intrinsic mana ability has no
        // definition row.
        return move.kind === "activate-mana-ability"
            ? [MANA_ONLY_OPS]
            : [UNRESOLVED_OPS];
    }
    const found = new Set<string>();
    collectOpNames(ability.effects, found);
    collectOpNames(ability.manaAbilityEffects, found);
    collectOpNames(ability.modes, found);
    if (found.size > 0) return [...found].sort();
    if (
        ability.manaProduced !== undefined ||
        ability.manaChoices !== undefined ||
        ability.getManaChoices !== undefined ||
        ability.manaAmount !== undefined
    ) {
        return [MANA_ONLY_OPS];
    }
    return [CLOSURE_OPS];
}

/** Every `op` name under `node`. An `if`'s `predicate`, an
 *  `activationCondition` and a `modeSelection` hold comparisons whose comparator is also spelled
 *  `op`, never Effect Ops — skipped, as `convex/oracle/gates.ts` skips them. */
function collectOpNames(node: unknown, into: Set<string>): void {
    if (Array.isArray(node)) {
        for (let i = 0; i < node.length; i++) collectOpNames(node[i], into);
        return;
    }
    if (node === null || typeof node !== "object") return;
    const record = node as Record<string, unknown>;
    if (typeof record.op === "string") into.add(record.op);
    const keys = Object.keys(record);
    for (let i = 0; i < keys.length; i++) {
        const key = keys[i];
        if (record.op === "if" && key === "predicate") continue;
        if (key === "activationCondition") continue;
        if (key === "modeSelection") continue;
        collectOpNames(record[key], into);
    }
}

/** The readings of every `activate` entry of a store; an entry whose
 *  position no longer rebuilds is `{ refused }`. */
export function activateReadingsOfStore(
    entries: readonly PlaybookEntry[]
): (ActivateReading[] | { refused: string })[] {
    const out: (ActivateReading[] | { refused: string })[] = [];
    for (let i = 0; i < entries.length; i++) {
        const entry = entries[i];
        if (entry.decisionClass !== "activate") continue;
        try {
            out.push(activateReadingsOf(entry));
        } catch (error) {
            out.push({
                refused: error instanceof Error ? error.message : String(error),
            });
        }
    }
    return out;
}
