// Deriving a Minimal Pair's right-hand half from its anchor (issue #4795,
// PRD #4792, ADR 0148).
//
// The right-hand half is the anchor's position COPIED, with only the
// Discriminant changed — never an unrelated position linked in. This module is
// that copy: anchor position + Discriminant + the concrete edit → the half's
// position, prefilled so a tester only confirms or touches up. It is PURE and
// imports only types and the spec's own vocabulary, so the browser (the quiz's prefill) can call it without
// dragging the blade harness into the client bundle — the build and the trace
// check live in the sibling `pairTrace.ts`. Neither is re-exported from
// `index.ts`: importers name the module, so the Convex function bundle —
// which reaches `index.ts` — carries neither (ADR 0113 § 2).
//
// WHY THE EDIT IS A SECOND ARGUMENT. A Discriminant is `{ kind, detail }`, and
// `detail` is the judge's prose ("the opponent's end step", "Swords to
// Plowshares"): it is what the report counts and prints, not something to
// parse. The edit that realises it on the board is structured, and typed by
// the same `kind`, so a `step` Discriminant cannot be realised by adding a
// card. `other` has no edit: its prefill is the bare copy, touched up by hand.
//
// ONE PREFILL PER KIND, and each changes only what its kind names:
//
// - `step` moves the decision to another step: `phase`, the turn holder and the
//   priority holder (the anchor's deciding seat by default — the half is the
//   same decision, so the same seat owes it), plus the state a step boundary
//   implies. Mana pools empty at the end of every step (CR 106.4). A step
//   opens with priority on the active player (CR 117.3a), so a non-active
//   seat holds it only once the active player has passed to it (CR 117.3d):
//   one pass banked, none when the active player is the one deciding. A
//   combat exists only inside the combat phase (CR 506.1), and only the
//   turn's own — so it is dropped outside a combat step and whenever the turn
//   holder changes, and the rules about attacking and blocking that last the
//   combat go with it (CR 511.2 / 511.3).
//
//   When the turn holder changes, the position is a later turn: the anchor's
//   turn went through its cleanup step, which removes marked damage
//   (CR 514.2); `turn` advances when the anchor names one, and the new turn
//   holder's `turnsTaken` with it; the per-turn tallies — the spec's own, which
//   the builder reads as "omitted = nothing yet this turn", and each card's
//   `activations` / `abilityResolutions` / `loyaltyActivations` — are
//   cleared, as are the new turn holder's cast-timing flash grants ("until
//   your next turn", CR 601.3b), the "this turn" rules about attacking and
//   blocking and the cost and mana modifiers (CR 514.2) and the turn's added
//   phases and skipped draw step (CR 500.8 / 514.2); the extra turns
//   scheduled after the turn that ended are owed now (CR 500.7), the one the
//   new turn holder is taking leaves the queue, and those waiting for its turn
//   are armed; and the seat whose turn ended carries its qualifying-action
//   flag into `qualifyingActionLastTurn`. A seat's turns still to skip wait
//   for the next turn it actually takes (CR 614.10a), and its permanents that
//   skip their untap are the new turn's untap step's, left to the touch-up
//   below.
//
//   What the prefill does NOT imply, and leaves to the tester's touch-up: the
//   new turn holder's untap step (its permanents may have been tapped since),
//   continuous effects, animations, delayed triggers and lifegain watches that
//   ended or fired with the anchor's turn, and
//   the stack — carried unchanged, although a step ends only with an empty
//   stack (CR 500.2), because a trigger may well be waiting in the new one.
// - `card` adds one named card or removes one copy of it.
// - `life` / `mana` set the named figure for one seat: a life total, a
//   floating mana pool (CR 106.4).
// - `stack` adds, removes or replaces one object on the declared stack.
// - `sequence` appends the earlier move as engine-real setup steps; building
//   the half runs them, and a step that finds no purchase throws exactly as a
//   blade entry's `setup` does (`BladeSetupError`).
// - `other` is the bare copy.

import type {
    ScenarioCard,
    ScenarioSpec,
    ScenarioStackItem,
} from "../../../debugScenarioSpec";
import {
    EXILE_GRANT_KEYS,
    GRAVEYARD_GRANT_KEYS,
} from "../../../debugScenarioSpec";
import type { Phase } from "../../types";
import type { BladeSeat, BladeSetupStep } from "../blade/types";
import type { Discriminant, Verdict } from "./types";

/** The part of a Verdict that IS the position: what the half copies. */
export type PairPosition = Pick<
    Verdict,
    "spec" | "setup" | "seat" | "deckKnowledge"
>;

/** The concrete edit a Discriminant is realised by, one shape per kind. */
export type DiscriminantChange =
    | {
          kind: "step";
          phase: Phase;
          activePlayer: BladeSeat;
          /** Defaults to the anchor's deciding seat. */
          priority?: BladeSeat;
      }
    | { kind: "card"; op: "add"; card: ScenarioCard }
    | {
          kind: "card";
          op: "remove";
          name: string;
          owner: BladeSeat;
          /** Narrows the match when the name sits in more than one zone. */
          zone?: NonNullable<ScenarioCard["zone"]>;
      }
    | { kind: "life"; seat: BladeSeat; life: number }
    | { kind: "mana"; seat: BladeSeat; pool: Record<string, number> }
    | { kind: "stack"; op: "add"; item: ScenarioStackItem }
    | { kind: "stack"; op: "remove"; index: number }
    | { kind: "stack"; op: "replace"; index: number; item: ScenarioStackItem }
    | { kind: "sequence"; steps: BladeSetupStep[] }
    | { kind: "other" };

/** A derivation the edit cannot perform — an authoring error, thrown. */
export class PairDerivationError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "PairDerivationError";
    }
}

/** CR 506.1 — the steps a declared combat can exist in. */
export const COMBAT_STEPS: ReadonlySet<string> = new Set<Phase>([
    "BEGINNING_OF_COMBAT",
    "DECLARE_ATTACKERS",
    "DECLARE_BLOCKERS",
    "FIRST_STRIKE_DAMAGE",
    "COMBAT_DAMAGE",
    "END_OF_COMBAT",
]);

/** The spec's per-turn tallies: omitted means "none yet this turn", so a new
 *  turn clears them (`ScenarioSpec`'s own notes, the `landsPlayed` precedent). */
export const PER_TURN_SPEC_KEYS = [
    "landsPlayed",
    "spellsCastThisTurn",
    "stormCount",
    "damageDealtToPlayerThisTurn",
    "artifactDamageToPlayerThisTurn",
    "lifeGainedThisTurn",
    "deathsThisTurn",
    "permanentsToGraveyardThisTurn",
    "creatureAttackedThisTurn",
    "qualifyingActionThisTurn",
    "revolt",
    "landfall",
    "extraLandDropsThisTurn",
    "cannotPlayLandsThisTurn",
    // Issue #12463 — the turn-history ledgers; its speed stamp names the
    // ended turn, which no later turn's check can equal (CR 702.179d).
    "turnHistory",
    // CR 514.2 — a turn-scoped trigger grant ends with the turn's cleanup.
    "turnScopedTriggerGrants",
    // CR 601.3 / 602.5 / 611.2c / 514.2 — the "this turn" player locks.
    "cannotCastSpellsThisTurn",
    "cannotActivateAbilitiesThisTurn",
    "spellCounterImmunityThisTurn",
    "nextSpellCounterImmunityThisTurn",
    // CR 601.3 / 400.11b / 514.2 — the player-wide permissions to cast or
    // play from a graveyard or from outside the game "this turn".
    "graveyardPlayPermissionThisTurn",
    "graveyardPlayPermissionUsesThisTurn",
    "outsideGamePlaysThisTurn",
] as const satisfies readonly (keyof ScenarioSpec)[];

/** Issue #12465 — the keys of `ScenarioCard.history` that last a turn: the
 *  damage records end at cleanup (CR 514.2), the trigger and once-each-turn
 *  action tallies and the mana-added record at the turn boundary (CR 603.2 /
 *  603.2h / 603.4). The rest of the
 *  block lasts as long as the object does. */
export const TURN_SCOPED_HISTORY_KEYS = [
    "dealtDamageToOpponentThisTurn",
    "dealtDeathtouchDamage",
    "damagedBySources",
    "triggersThisTurn",
    "actionsTakenThisTurn",
    "manaAddedByAbilitiesThisTurn",
] as const satisfies readonly (keyof NonNullable<ScenarioCard["history"]>)[];

/** A new turn clears `card`'s turn-scoped history, and the block with it
 *  when nothing lasting is left. */
export function clearTurnScopedHistory(card: ScenarioCard): void {
    const history = card.history;
    if (!history) return;
    for (let i = 0; i < TURN_SCOPED_HISTORY_KEYS.length; i++) {
        delete history[TURN_SCOPED_HISTORY_KEYS[i]];
    }
    if (Object.keys(history).length === 0) delete card.history;
}

/** Issue #12466 — the keys of `ScenarioCard.zoneChange` that last a turn:
 *  an exile-instead-of-dying rider ends at cleanup (CR 514.2). The rest of
 *  the block lasts as long as the object does. */
export const TURN_SCOPED_ZONE_CHANGE_KEYS = [
    "exileOnDeath",
] as const satisfies readonly (keyof NonNullable<ScenarioCard["zoneChange"]>)[];

/** A new turn clears `card`'s turn-scoped zone-change riders, and the block
 *  with them when nothing lasting is left. */
export function clearTurnScopedZoneChange(card: ScenarioCard): void {
    const zoneChange = card.zoneChange;
    if (!zoneChange) return;
    for (let i = 0; i < TURN_SCOPED_ZONE_CHANGE_KEYS.length; i++) {
        delete zoneChange[TURN_SCOPED_ZONE_CHANGE_KEYS[i]];
    }
    if (Object.keys(zoneChange).length === 0) delete card.zoneChange;
}

/** Issue #12471 — a new turn clears `card`'s saddled designation, which
 *  lasts "until the end of the turn" (CR 702.171b), and the overlays block
 *  with it when nothing lasting is left. */
export function clearTurnScopedOverlays(card: ScenarioCard): void {
    const overlays = card.overlays;
    if (!overlays) return;
    delete overlays.saddled;
    if (Object.keys(overlays).length === 0) delete card.overlays;
}

/** Issue #12481 — write the exile knobs that count from the position's own
 *  `turn` ("this turn", "last turn") as the turns they stand for, in
 *  `castPermission`: read on another turn, a knob would name another one. A
 *  block's own grant or designation wins over its knob, as in the builder. */
export function spellOutExileKnobs(
    card: ScenarioCard,
    turn: number | undefined
): void {
    if (card.zone !== "exile" || turn === undefined) return;
    const block = card.castPermission ?? {};
    if (
        card.castableFromExile &&
        !card.adventured &&
        block.castableFromExileBy === undefined
    ) {
        block.castableFromExileBy = card.owner;
        block.castableFromExileUntilTurn = turn;
        if (card.castableFromExileIncludesLand) {
            block.castableFromExileIncludesLand = true;
        }
    }
    if (card.plotted) block.plottedOnTurn ??= turn - 1;
    if (card.warpExiled) block.warpExiledOnTurn ??= turn - 1;
    delete card.castableFromExile;
    delete card.castableFromExileIncludesLand;
    delete card.plotted;
    delete card.warpExiled;
    if (Object.keys(block).length > 0) card.castPermission = block;
}

/** CR 514.2 / 500.4 (issue #12481) — the turn after `ended` begins, for `next`:
 *  the permissions to cast or play `card` whose window that closes go, as the
 *  engine's cleanup and upkeep sweeps end them (`revokeExilePlayGrant`,
 *  `gre/phases.ts`). `ended` is the position BEFORE the turn advanced: its
 *  turn numbers are the ones the bounds count. A designation (plotted,
 *  foretold, warped) is no grant and stays. */
export function expireCastPermission(
    card: ScenarioCard,
    ended: Pick<ScenarioSpec, "turn" | "turnsTaken">,
    next: BladeSeat
): void {
    // A position naming no turn keeps the one-flag knob, a "this turn" grant.
    delete card.castableFromExile;
    delete card.castableFromExileIncludesLand;
    const block = card.castPermission;
    if (!block) return;
    /** `bound` is at or before `count`; a count the spec omits closes none. */
    const reached = (bound: number | undefined, count: number | undefined) =>
        bound !== undefined && count !== undefined && count >= bound;
    const grantee = block.castableFromExileBy;
    const turnsTaken = grantee && ended.turnsTaken?.[grantee];
    if (
        reached(block.castableFromExileUntilTurn, ended.turn) ||
        reached(block.castableFromExileUntilOwnTurn, turnsTaken) ||
        (grantee === next &&
            turnsTaken !== undefined &&
            reached(block.castableFromExileUntilOwnUpkeep, turnsTaken + 1))
    ) {
        for (let i = 0; i < EXILE_GRANT_KEYS.length; i++) {
            delete block[EXILE_GRANT_KEYS[i]];
        }
    }
    if (reached(block.castableFromGraveyardUntilTurn, ended.turn)) {
        for (let i = 0; i < GRAVEYARD_GRANT_KEYS.length; i++) {
            delete block[GRAVEYARD_GRANT_KEYS[i]];
        }
    }
    // CR 514.2 — an effect gives flashback "until end of turn".
    delete block.grantedFlashback;
    if (Object.keys(block).length === 0) delete card.castPermission;
}

/** CR 509.1b — the combat pile a divider put a creature in lasts the combat
 *  (the engine clears it at end of combat): a step outside combat drops it,
 *  and `cardChoices` with it when nothing lasting is left. */
export function clearCombatScopedChoices(card: ScenarioCard): void {
    const choices = card.cardChoices;
    if (!choices) return;
    delete choices.pileLabel;
    if (Object.keys(choices).length === 0) delete card.cardChoices;
}

/** CR 611.2a — `card`'s granted attack requirements once `active`'s turn has
 *  passed the boundaries `phases` names, as the engine's `tickDuration` counts
 *  them: a grant waiting for another boundary or the other player's is kept, one
 *  with boundaries left to skip counts one down, the rest end. */
function passGrantBoundary(
    card: ScenarioCard,
    phases: readonly ("end-of-combat" | "end-of-turn")[],
    active: BladeSeat
): void {
    const rules = card.combatRules;
    if (!rules?.grantedAttackRequirements) return;
    const kept = rules.grantedAttackRequirements.flatMap((grant) => {
        const { duration } = grant;
        if (
            !duration ||
            !(phases as readonly string[]).includes(duration.phase) ||
            (duration.player !== undefined && duration.player !== active)
        ) {
            return [grant];
        }
        const { skip = 0, ...rest } = duration;
        if (skip === 0) return [];
        return [
            {
                ...grant,
                duration: skip > 1 ? { ...rest, skip: skip - 1 } : rest,
            },
        ];
    });
    if (kept.length > 0) rules.grantedAttackRequirements = kept;
    else delete rules.grantedAttackRequirements;
}

/** CR 511.2 / 511.3 / 702.39a — the combat rules that last the combat end with
 *  it: who declares its blocks, its pile restrictions, "blocks this creature
 *  this combat", and a requirement granted until end of combat. */
export function clearCombatScopedRules(spec: ScenarioSpec): void {
    const rules = spec.combatRules;
    if (rules) {
        delete rules.blocksPredeterminedThisCombat;
        delete rules.blocksDeclaredByAttacker;
        delete rules.combatBlockRestrictions;
        if (Object.keys(rules).length === 0) delete spec.combatRules;
    }
    for (let i = 0; i < spec.cards.length; i++) {
        const card = spec.cards[i];
        if (!card.combatRules) continue;
        delete card.combatRules.mustBlockAttackersThisCombat;
        passGrantBoundary(card, ["end-of-combat"], activeOf(spec));
        if (Object.keys(card.combatRules).length === 0) delete card.combatRules;
    }
}

/** CR 514.2 — a new turn ends every "this turn" combat rule, the combat's own
 *  with them, and the attack requirements granted until a boundary of the turn
 *  that ended. An "until your next turn" attack protection ends as its
 *  player's turn begins. */
export function clearTurnScopedRules(
    spec: ScenarioSpec,
    ended: BladeSeat,
    next: BladeSeat
): void {
    const protectedSeat = spec.combatRules?.playerAttackRequirements;
    delete spec.combatRules;
    if (protectedSeat && protectedSeat !== next) {
        spec.combatRules = { playerAttackRequirements: protectedSeat };
    }
    for (let i = 0; i < spec.cards.length; i++) {
        const card = spec.cards[i];
        passGrantBoundary(card, ["end-of-combat", "end-of-turn"], ended);
        const grants = card.combatRules?.grantedAttackRequirements;
        delete card.combatRules;
        if (grants) card.combatRules = { grantedAttackRequirements: grants };
    }
}

/** CR 500.7 / 500.8 / 514.2 — a new turn ends the turn's added phases and
 *  its skipped draw step, releases the extra turns scheduled after the turn
 *  that ended (the engine's `endTurnScopedControl`), takes the new turn
 *  holder's own off the queue when that is whose turn it now is, and arms the
 *  extra turns owed after the new turn (`beginTurnScopedControl`). A queue
 *  whose next turn is the other seat's is left as it stands: the position the
 *  half names is not the one the engine would reach, and that is the tester's
 *  touch-up. */
export function clearTurnScopedStructure(
    spec: ScenarioSpec,
    next: BladeSeat
): void {
    const turns = spec.turnStructure;
    if (!turns) return;
    delete turns.extraPhases;
    delete turns.extraCombatsThisTurn;
    delete turns.skipDrawStepThisTurn;
    const scheduled = turns.scheduledExtraTurns ?? [];
    const due = scheduled.filter((entry) => entry.armed);
    const queue = (turns.extraTurns ?? []).concat(
        due.map((entry) => entry.player)
    );
    if (queue[queue.length - 1] === next) queue.pop();
    if (queue.length > 0) turns.extraTurns = queue;
    else delete turns.extraTurns;
    const waiting = scheduled
        .filter((entry) => !entry.armed)
        .map((entry) =>
            entry.afterNextTurnOf === next
                ? { ...entry, armed: true as const }
                : entry
        );
    if (waiting.length > 0) turns.scheduledExtraTurns = waiting;
    else delete turns.scheduledExtraTurns;
    if (Object.keys(turns).length === 0) delete spec.turnStructure;
}

/** CR 514.2 / 611.2a — a new turn ends every cost and mana modifier but the
 *  reductions lasting until the OTHER seat's next turn. */
function clearTurnScopedManaModifiers(
    spec: ScenarioSpec,
    next: BladeSeat
): void {
    const lasting = spec.manaModifiers?.spellCostReductionsUntilNextTurn;
    delete spec.manaModifiers;
    const kept = lasting?.filter((row) => row.expiresAtTurnOf !== next) ?? [];
    if (kept.length > 0) {
        spec.manaModifiers = { spellCostReductionsUntilNextTurn: kept };
    }
}

/** The anchor's turn holder: `activePlayer`, omitted meaning `me` (the base
 *  state the verdict builder starts from gives the turn to `me`). */
const activeOf = (spec: ScenarioSpec): BladeSeat => spec.activePlayer ?? "me";

/** The anchor's position, and nothing else of the verdict. */
export const positionOf = (verdict: PairPosition): PairPosition => ({
    spec: verdict.spec,
    seat: verdict.seat,
    ...(verdict.setup?.length ? { setup: verdict.setup } : {}),
    ...(verdict.deckKnowledge?.length
        ? { deckKnowledge: verdict.deckKnowledge }
        : {}),
});

const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** The anchor's turn ended: what its cleanup and the next turn's start
 *  imply (header). */
function advanceTurn(spec: ScenarioSpec, next: BladeSeat): void {
    const ended = activeOf(spec);
    const endedTurn = { turn: spec.turn, turnsTaken: spec.turnsTaken };
    const qualified = spec.qualifyingActionThisTurn?.[ended];
    if (spec.turn !== undefined) spec.turn += 1;
    if (spec.turnsTaken?.[next] !== undefined) {
        spec.turnsTaken = {
            ...spec.turnsTaken,
            [next]: spec.turnsTaken[next]! + 1,
        };
    }
    for (let i = 0; i < PER_TURN_SPEC_KEYS.length; i++) {
        const key = PER_TURN_SPEC_KEYS[i];
        delete spec[key];
    }
    if (qualified !== undefined) {
        spec.qualifyingActionLastTurn = {
            ...spec.qualifyingActionLastTurn,
            [ended]: qualified,
        };
    }
    delete spec.combat;
    // CR 601.3b — an "until your next turn" cast-timing grant ends as its
    // grantee's next turn begins (the engine's start-of-turn sweep).
    const grants = spec.castTimingFlashGrants?.filter(
        (grant) => grant.player !== next
    );
    if (grants && grants.length > 0) spec.castTimingFlashGrants = grants;
    else delete spec.castTimingFlashGrants;
    // CR 611.2a — protection from everything lasts as long as stated, "until
    // your next turn": the new turn's holder loses it, the other seat keeps
    // it (the engine's start-of-turn sweep).
    const protection = { ...spec.playerProtectionFromEverything };
    delete protection[next];
    if (protection.me || protection.opp) {
        spec.playerProtectionFromEverything = protection;
    } else delete spec.playerProtectionFromEverything;
    // CR 514.2 / 611.2a — a "this turn" player restriction ends at cleanup,
    // one with no stated duration lasts the rest of the game.
    const restrictions = spec.playerRestrictions?.filter(
        (entry) => entry.duration !== "turn"
    );
    if (restrictions && restrictions.length > 0) {
        spec.playerRestrictions = restrictions;
    } else delete spec.playerRestrictions;
    clearTurnScopedRules(spec, ended, next);
    clearTurnScopedStructure(spec, next);
    clearTurnScopedManaModifiers(spec, next);
    const cardList = spec.cards;
    for (let i = 0; i < cardList.length; i++) {
        const card = cardList[i];
        delete card.damageMarked;
        delete card.activations;
        delete card.abilityResolutions;
        // CR 606.3 — the loyalty allowance is per turn too.
        delete card.loyaltyActivations;
        // CR 302.6 — the control-change break ledger resets as a turn
        // begins: the new turn's controller has held it since then.
        delete card.controlChangedThisTurn;
        clearTurnScopedHistory(card);
        clearTurnScopedZoneChange(card);
        clearTurnScopedOverlays(card);
        spellOutExileKnobs(card, endedTurn.turn);
        expireCastPermission(card, endedTurn, next);
        clearCombatScopedChoices(card);
    }
}

function applyStep(
    spec: ScenarioSpec,
    change: Extract<DiscriminantChange, { kind: "step" }>,
    seat: BladeSeat
): void {
    if (change.activePlayer !== activeOf(spec)) {
        advanceTurn(spec, change.activePlayer);
    } else if (!COMBAT_STEPS.has(change.phase)) {
        clearCombatScopedRules(spec);
    }
    spec.phase = change.phase;
    spec.activePlayer = change.activePlayer;
    spec.priority = change.priority ?? seat;
    if (spec.priority === change.activePlayer) delete spec.passCount;
    else spec.passCount = 1;
    delete spec.manaPool;
    delete spec.restrictedMana;
    if (!COMBAT_STEPS.has(change.phase)) {
        delete spec.combat;
        for (let i = 0; i < spec.cards.length; i++) {
            clearCombatScopedChoices(spec.cards[i]);
        }
    }
}

function removeCard(
    spec: ScenarioSpec,
    change: Extract<DiscriminantChange, { kind: "card"; op: "remove" }>
): void {
    const matches = spec.cards
        .map((card, index) => ({ card, index }))
        .filter(
            ({ card }) =>
                card.name === change.name &&
                card.owner === change.owner &&
                (change.zone === undefined ||
                    (card.zone ?? "battlefield") === change.zone)
        );
    const where = `"${change.name}" (${change.owner}${change.zone ? `, ${change.zone}` : ""})`;
    if (matches.length === 0) {
        throw new PairDerivationError(
            `card Discriminant: the anchor holds no ${where} to remove`
        );
    }
    if (matches.length > 1) {
        throw new PairDerivationError(
            `card Discriminant: ${where} names ${matches.length} entries of the anchor — narrow it by zone`
        );
    }
    const { card, index } = matches[0];
    if ((card.count ?? 1) > 1) card.count = (card.count ?? 1) - 1;
    else spec.cards.splice(index, 1);
}

function editStack(
    spec: ScenarioSpec,
    change: Extract<DiscriminantChange, { kind: "stack" }>
): void {
    const stack = spec.stack ?? [];
    if (change.op === "add") {
        stack.push(change.item);
    } else {
        if (
            !Number.isInteger(change.index) ||
            change.index < 0 ||
            change.index >= stack.length
        ) {
            throw new PairDerivationError(
                `stack Discriminant: the anchor's stack has no object at index ${change.index} (it holds ${stack.length})`
            );
        }
        if (change.op === "remove") stack.splice(change.index, 1);
        else stack[change.index] = change.item;
    }
    if (stack.length === 0) delete spec.stack;
    else spec.stack = stack;
}

/**
 * The right-hand half's position: the anchor's, copied, with `change` applied.
 * Pure — the anchor is never touched. Throws `PairDerivationError` when the
 * edit does not realise `discriminant` (another kind) or finds nothing to edit.
 */
export function deriveRightHalfPosition(
    anchor: PairPosition,
    discriminant: Discriminant,
    change: DiscriminantChange
): PairPosition {
    if (change.kind !== discriminant.kind) {
        throw new PairDerivationError(
            `a "${discriminant.kind}" Discriminant is realised by a "${discriminant.kind}" edit, not a "${change.kind}" one`
        );
    }
    const half = copy(positionOf(anchor));
    const spec = half.spec;
    switch (change.kind) {
        case "step":
            applyStep(spec, change, anchor.seat);
            break;
        case "card":
            if (change.op === "add") spec.cards.push(copy(change.card));
            else removeCard(spec, change);
            break;
        case "life":
            spec.life = { ...spec.life, [change.seat]: change.life };
            break;
        case "mana": {
            const pool = Object.fromEntries(
                Object.entries(change.pool).filter(([, n]) => n > 0)
            );
            const pools = { ...spec.manaPool };
            if (Object.keys(pool).length === 0) delete pools[change.seat];
            else pools[change.seat] = pool;
            if (Object.keys(pools).length === 0) delete spec.manaPool;
            else spec.manaPool = pools;
            break;
        }
        case "stack":
            editStack(spec, copy(change));
            break;
        case "sequence":
            if (change.steps.length === 0) {
                throw new PairDerivationError(
                    "sequence Discriminant: the earlier move is at least one setup step"
                );
            }
            half.setup = (half.setup ?? []).concat(copy(change.steps));
            break;
        case "other":
            break;
        default: {
            const never: never = change;
            throw new PairDerivationError(
                `unknown Discriminant edit ${JSON.stringify(never)}`
            );
        }
    }
    return half;
}
