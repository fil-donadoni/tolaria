// Where does a library search actually PUT the card it finds? (issue #3041)
//
// WHY THIS MODULE EXISTS. Every `search-library` candidate used to be priced by
// one destination-blind worth function: a nonland by what it would do if it were
// CAST, a land by a fetch curve worth ~70 points at a low land count — both
// answering "how good is it to have this card available". Nothing asked where
// the effect puts it, so Entomb ("put that card into your GRAVEYARD") priced a
// dual land above every reanimation target and duly fetched Breeding Pool. The
// destination is not on the `PendingChoice` at all: it lives in the SOURCE's
// Effect Script, in the later `moveZone` Op that consumes the choice's binding.
//
// THE DERIVATION IS GENERIC, and it has to be (ADR 0102 — no card names, no
// per-tutor table). The shape it reads is the one every DSL tutor in the
// catalogue is built from:
//
//     { op: "choice", kind: "search-library", bind: "$picked", … }
//     { op: "moveZone", cards: { ref: "$picked" }, to: "graveyard", … }
//
// Measured over the catalogue (3,481 cards) at the time of writing: 51 DSL
// `search-library` choices, and EVERY one of them is consumed by exactly one
// `moveZone` — 23 to the battlefield (Nature's Lore), 19 to hand (Demonic
// Tutor), 4 to exile (Jester's Cap), 4 to `library-top` (Mystical Tutor), 1 to
// the graveyard (Entomb). No second consumer. So the direct read is not a
// narrow special case; it is the shape. A `choice` inside a `forEach` body
// (Show and Tell's per-player hand pick, Winds of Abandon's per-controller
// search) raises an ITERATION-SCOPED id (`$picked@0:1`) and is matched on its
// authored name (`unscopedBindingName`, issue #4218) — before that it read no
// destination at all.
//
// IT FAILS CLOSED, NEVER TO A GUESS. An imperative `resolve()` search (Path to
// Exile, the Transmute search), a script the walk cannot follow, or a binding
// two different `moveZone` Ops send to two different zones all return
// `undefined`, and `undefined` means "price it exactly as before this module
// existed". A wrong destination would be strictly worse than no destination.

import { choiceStackItem } from "../choiceStackItem";
import type { EffectOp } from "../../cards/types";
import { tryGetDefinition } from "../../cards";
import { findTriggeredAbility } from "../copy";
import { resolveGrantedActivatedAbility } from "../activatedAbilities";
import type { GameState, PendingChoice, StackItem } from "../state";
import { childOpArrays } from "./effectOpChildren";
import { unscopedBindingName } from "../effects/interpreter";

/** The zone a find lands in — `EffectMoveZone` plus the `cards`-shape's own
 *  `"library-top"` (Mystical Tutor). Kept as the Op's OWN vocabulary rather
 *  than a normalized one: the caller prices against the zone the engine will
 *  actually move the card to, and collapsing `"library-top"` into `"library"`
 *  would be this module inventing an equivalence no Op declares. */
export type SearchFindDestination =
    | "hand"
    | "library"
    | "graveyard"
    | "exile"
    | "battlefield"
    | "library-top";

/** The membership test for {@link SearchFindDestination}. The Op's `to` is
 *  typed by the DSL but arrives here as a widened `string` off a structural
 *  read, and a bare cast would let an unrecognised zone out of this module
 *  TYPED as one of the six — a lie the next consumer would trust. An unknown
 *  zone is exactly the "cannot derive" case, so it degrades to `undefined`
 *  through the same path an unwalkable script does. */
const SEARCH_FIND_DESTINATIONS: readonly string[] = [
    "hand",
    "library",
    "graveyard",
    "exile",
    "battlefield",
    "library-top",
];

function asDestination(to: unknown): SearchFindDestination | undefined {
    return typeof to === "string" && SEARCH_FIND_DESTINATIONS.includes(to)
        ? (to as SearchFindDestination)
        : undefined;
}

/** The Effect Script the stack item is currently RUNNING — the script whose
 *  `choice` Op raised the pending choice. Mirrors the dispatch in
 *  `resolveTopOfStackInner` (`gre/state.ts`) branch for branch, so this reader
 *  can never look at a script the engine is not running:
 *
 *  1. a DELAYED trigger (CR 603.7a) runs either an ADR 0048 inline body riding
 *     ON the item (`delayedEffects`) or, on the TEMPLATE path, the named
 *     `CardDefinition.delayedTriggers` entry's script — and it must be answered
 *     HERE, not left to fall through. A template instance carries
 *     `delayedTriggerId` plus a bare `card: { id: sourceCardId }` and nothing
 *     else (`buildDelayedTriggerStackItem`, `gre/triggers.ts`), so falling
 *     through reaches branch 4 and returns the source card's SPELL script: a
 *     different script, silently, which is the one outcome this module's header
 *     rules out. Latent today — no shipped card puts a `search-library` inside
 *     a delayed trigger — but "wrong" and "undefined" are not the same failure.
 *  2. a triggered ability reads its template off the source (honouring copy
 *     effects, via `findTriggeredAbility`), then its announced mode;
 *  3. an activated ability reads `grantTemplates` when the ability was granted
 *     by another card (CR 113.1), else the source's own `activatedAbilities`;
 *  4. a spell reads its announced mode's script, else the card's own.
 *
 *  An EMBLEM's triggered ability (the emblem branch of `resolveTopOfStackInner`)
 *  gets no branch of its own on purpose: `findTriggeredAbility` finds nothing on
 *  an emblem's card id, so it already degrades to `undefined` — the safe
 *  direction, and one lookup path fewer to drift.
 *
 *  `aiEffects` is deliberately NOT consulted: a shadow script is what a
 *  `resolve()` card offers a VALUER, and this reader is asking what the engine
 *  will really do with the picks. A `resolve()` search returns `undefined`
 *  here, which is the documented fallback. */
function resolvingEffectScript(
    item: StackItem
): readonly EffectOp[] | undefined {
    const cardId = (item.card as { id?: string }).id;
    const cardDef = cardId
        ? (tryGetDefinition(cardId) ?? undefined)
        : undefined;

    if (item.delayedTriggerId) {
        if (item.delayedEffects) return item.delayedEffects;
        return cardDef?.delayedTriggers?.find(
            (t) => t.id === item.delayedTriggerId
        )?.effects;
    }

    if (item.triggeredAbilityId) {
        const ability = findTriggeredAbility(item, item.triggeredAbilityId);
        if (!ability) return undefined;
        if (item.chosenModeIds?.length && ability.modes?.length) {
            return chosenModeEffects(ability.modes, item.chosenModeIds);
        }
        return ability.effects;
    }

    if (item.abilityId) {
        // Issue #2943 — THE shared resolver, the sixth site of the five the
        // issue enumerated. It read `grantTemplates[]` unconditionally, so an
        // ability copied off a card in a linked exile pile resolved to no
        // script at all and the bot faced its `search-library` choice with no
        // destination signal.
        const ability = item.grantedSourceCardId
            ? resolveGrantedActivatedAbility(
                  item.grantedSourceCardId,
                  item.abilityId,
                  item.grantedAbilityOrigin
              )
            : cardDef?.activatedAbilities?.find((a) => a.id === item.abilityId);
        if (!ability) return undefined;
        if (item.chosenModeIds?.length && ability.modes?.length) {
            return chosenModeEffects(ability.modes, item.chosenModeIds);
        }
        return ability.effects;
    }

    if (!cardDef) return undefined;
    if (item.chosenModeIds?.length && cardDef.modes?.length) {
        return chosenModeEffects(cardDef.modes, item.chosenModeIds);
    }
    return cardDef.effects;
}

/** ADR 0094 — every announced mode instance's script, in execution order, as
 *  one list: the Op a choice belongs to may sit in any instance. `undefined`
 *  when no chosen mode carries a script (the single-mode read's answer). */
function chosenModeEffects(
    modes: readonly { id: string; effects?: EffectOp[] }[],
    chosenModeIds: readonly string[]
): EffectOp[] | undefined {
    const scripts = chosenModeIds
        .map((id) => modes.find((m) => m.id === id)?.effects)
        .filter((e): e is EffectOp[] => e !== undefined);
    return scripts.length > 0 ? scripts.flat() : undefined;
}

/** Every Op in `effects`, at any nesting depth, flattened. */
function flattenOps(effects: readonly EffectOp[], out: EffectOp[]): EffectOp[] {
    for (let i = 0; i < effects.length; i++) {
        const op = effects[i];
        out.push(op);
        const childList = childOpArrays(op);
        for (let j = 0; j < childList.length; j++) {
            const child = childList[j];
            flattenOps(child, out);
        }
    }
    return out;
}

/** The `choice` Op that raised `choiceId`, if the script has exactly one. The
 *  interpreter keys the pending choice by `op.id ?? op.bind` (issue #1282's
 *  author-supplied stable id, defaulting to the binding name), so the match is
 *  against that pair and never `bind` alone.
 *
 *  Kind-agnostic since issue #3388: the derivation never depended on the
 *  choice's KIND — it reads the binding the choice writes and the `moveZone`
 *  that consumes it, which is the same shape whether the cards come off a
 *  library (`search-library`) or out of a hand (`choose-hand-card`). The gate
 *  lived on the one caller that existed. */
function choiceOpFor(
    ops: readonly EffectOp[],
    choiceId: string
): { op: EffectOp; bind: string } | undefined {
    // A choice raised inside a `forEach` body carries its iteration scope
    // (`$picked@0:1` — Show and Tell's per-player pick, issue #4218); the Op
    // declares the authored name.
    const authored = unscopedBindingName(choiceId);
    let found: { op: EffectOp; bind: string } | undefined;
    for (let i = 0; i < ops.length; i++) {
        const op = ops[i];
        if (op.op !== "choice") continue;
        if ((op.id ?? op.bind) !== authored) continue;
        // The SAME Op seen twice is one choice: `chosenModeEffects` flattens a
        // mode announced twice twice (PR review finding 5).
        if (found?.op === op) continue;
        // Two DIFFERENT Ops under one authored id is reachable — `if` branches
        // may each bind the same name, two modes may reuse one — and the live
        // id cannot say which ran. Fail closed rather than pick the first.
        if (found) return undefined;
        found = { op, bind: op.bind };
    }
    return found;
}

/** Whether `choice` picks the cards its script discards (CR 701.9): a pick
 *  bound by a `choice` Op and read by a `discard` Op of the same resolution.
 *  False for a choice the script does not name, and for a pick the script moves
 *  anywhere else. Pure. */
export function choicePicksADiscard(
    state: GameState,
    choice: PendingChoice
): boolean {
    const item = choiceStackItem(state, choice.stackItemId);
    const script = item && resolvingEffectScript(item);
    if (!script) return false;
    const ops = flattenOps(script, []);
    const picked = choiceOpFor(ops, choice.choiceId);
    if (!picked) return false;
    return ops.some(
        (op) =>
            op.op === "discard" &&
            (op as { cards?: { ref?: string } }).cards?.ref === picked.bind
    );
}

/** Whether `choice` picks the hand cards its script takes from the chooser into
 *  exile (CR 701.13a, "target opponent exiles a card from their hand"): a pick
 *  bound by a `choice` Op and read by a `moveZone` hand → exile whose player is
 *  not the resolving object's controller. The controller's own exile is not
 *  this loss: an imprint, or a card exiled to be played later, wants the best
 *  card rather than the worst. Pure. */
export function choicePicksAnImposedExile(
    state: GameState,
    choice: PendingChoice
): boolean {
    const item = choiceStackItem(state, choice.stackItemId);
    const script = item && resolvingEffectScript(item);
    if (!script) return false;
    const ops = flattenOps(script, []);
    const picked = choiceOpFor(ops, choice.choiceId);
    if (!picked) return false;
    return ops.some(
        (op) =>
            op.op === "moveZone" &&
            "cards" in op &&
            op.cards.ref === picked.bind &&
            op.from === "hand" &&
            op.to === "exile" &&
            op.player !== "controller"
    );
}

/** The zone the `moveZone` Ops consuming `bind` send the picks to, when they
 *  all agree on ONE zone. Zero consumers (the picks feed a `reveal` and nothing
 *  else) or two consumers disagreeing both read as "undeterminable": the
 *  fallback is today's destination-blind pricing, never a guess at which branch
 *  will run. */
function moveDestinationFor(
    ops: readonly EffectOp[],
    bind: string
): SearchFindDestination | undefined {
    let destination: SearchFindDestination | undefined;
    for (let i = 0; i < ops.length; i++) {
        const op = ops[i];
        if (op.op !== "moveZone") continue;
        // Only the `cards`-shape consumes a picks binding; the announced-target
        // and whole-zone shapes carry no `cards` at all.
        const shape = op as { cards?: { ref?: string }; to?: string };
        if (shape.cards?.ref !== bind) continue;
        const to = asDestination(shape.to);
        if (to === undefined) return undefined;
        if (destination !== undefined && destination !== to) return undefined;
        destination = to;
    }
    return destination;
}

/** The zone a `search-library` find will actually be moved to, derived from the
 *  SOURCE's Effect Script, or `undefined` when it cannot be derived. Pure — no
 *  mutation, no `GameState` write; `state` is read only to find the stack item
 *  the choice belongs to. */
export function searchFindDestination(
    state: GameState,
    choice: PendingChoice
): SearchFindDestination | undefined {
    if (choice.kind !== "search-library") return undefined;
    return choiceFindDestination(state, choice);
}

/** The zone the cards picked at ANY resolution-time `choice` will actually be
 *  moved to, derived from the SOURCE's Effect Script, or `undefined` when it
 *  cannot be derived (issue #3388 — the kind-agnostic form of
 *  {@link searchFindDestination}, whose header owns the whole derivation and
 *  its fail-closed contract).
 *
 *  The generalisation is why a hand pick can tell a COST from a GAIN. Every
 *  pick out of the hand was priced as material GIVEN UP — right for a discard
 *  or an exile cost, and exactly backwards for "put a creature card from your
 *  hand onto the battlefield", where the same `moveZone` shape sends the pick
 *  to the mover's own board. The destination is the one thing that separates
 *  the two, and it is already on the source's script; nothing about reading it
 *  was ever specific to a library.
 *
 *  Pure — no mutation, no `GameState` write; `state` is read only to find the
 *  stack item the choice belongs to. */
export function choiceFindDestination(
    state: GameState,
    choice: PendingChoice
): SearchFindDestination | undefined {
    const item = choiceStackItem(state, choice.stackItemId);
    if (!item) return undefined;
    const script = resolvingEffectScript(item);
    if (!script) return undefined;
    const ops = flattenOps(script, []);
    const choiceOp = choiceOpFor(ops, choice.choiceId);
    if (!choiceOp) return undefined;
    return moveDestinationFor(ops, choiceOp.bind);
}

/** The zone the cards picked at `choice` go to when the controller pays every
 *  optional price the script offers: {@link choiceFindDestination} with the
 *  moves on the UNPAID arm of the controller's own `mayPay` set aside ("if you
 *  don't, put it into its owner's graveyard"). That arm runs only on a decline
 *  the searcher chooses, so it is no destination the find is forced into.
 *  `undefined` under the same fail-closed contract. Pure. */
export function choiceFindDestinationWhenPaid(
    state: GameState,
    choice: PendingChoice
): SearchFindDestination | undefined {
    const item = choiceStackItem(state, choice.stackItemId);
    if (!item || item.controllerId !== choice.playerId) return undefined;
    const script = resolvingEffectScript(item);
    if (!script) return undefined;
    const ops = flattenOps(script, []);
    const choiceOp = choiceOpFor(ops, choice.choiceId);
    if (!choiceOp) return undefined;
    const payBinds = new Set<string>();
    for (let i = 0; i < ops.length; i++) {
        const op = ops[i];
        if (op.op === "mayPay" && op.player === "controller" && op.bind) {
            payBinds.add(op.bind);
        }
    }
    const declined = new Set<EffectOp>();
    for (let i = 0; i < ops.length; i++) {
        const op = ops[i];
        if (op.op !== "if") continue;
        const predicate = op.predicate as Record<string, unknown>;
        if (
            typeof predicate.binding !== "string" ||
            Object.keys(predicate).length !== 1 ||
            !payBinds.has(predicate.binding)
        ) {
            continue;
        }
        flattenOps(op.else ?? [], []).forEach((o) => declined.add(o));
    }
    return moveDestinationFor(
        ops.filter((o) => !declined.has(o)),
        choiceOp.bind
    );
}

/** Whether a string names `bind` itself or a path off it (`$picked`,
 *  `$picked.manaValue`) — the spellings a later Op reads a binding through. */
function namesBinding(value: string, bind: string): boolean {
    return (
        value === bind ||
        value.startsWith(`${bind}.`) ||
        value.startsWith(`${bind}[`)
    );
}

/** Whether `value` reads `bind` anywhere other than as the picks' mana value,
 *  `{ sum: { of: { ref: bind }, read: "manaValue" } }`: the read a comparison
 *  or a price makes of what was found. */
function readsBindingBeyondManaValue(value: unknown, bind: string): boolean {
    if (typeof value === "string") return namesBinding(value, bind);
    if (Array.isArray(value)) {
        return value.some((v) => readsBindingBeyondManaValue(v, bind));
    }
    if (!value || typeof value !== "object") return false;
    const rec = value as Record<string, unknown>;
    const sum = rec.sum as Record<string, unknown> | undefined;
    const of = sum?.of as Record<string, unknown> | undefined;
    if (
        sum &&
        of?.ref === bind &&
        Object.keys(of).length === 1 &&
        sum.read === "manaValue"
    ) {
        return Object.entries({ ...rec, ...sum }).some(
            ([k, v]) =>
                k !== "sum" &&
                k !== "of" &&
                readsBindingBeyondManaValue(v, bind)
        );
    }
    return Object.values(rec).some((v) => readsBindingBeyondManaValue(v, bind));
}

/** Whether `op` does nothing but move or reveal the picks bound at `bind`
 *  under the controller, offer the controller an optional payment priced at
 *  most by the picks' mana value, or branch on such a payment's answer into
 *  more of the same. None of these charges anything the searcher cannot
 *  decline. */
function onlyHandlesTheFind(op: EffectOp, bind: string): boolean {
    const rec = op as unknown as Record<string, unknown>;
    if (op.op === "moveZone" || op.op === "reveal") {
        const { cards, ...rest } = rec;
        return (
            (cards as { ref?: unknown } | undefined)?.ref === bind &&
            rec.bind === undefined &&
            (op.op === "reveal" || rec.player === "controller") &&
            !readsBindingBeyondManaValue(rest, bind)
        );
    }
    if (op.op === "mayPay") {
        return (
            rec.player === "controller" &&
            !readsBindingBeyondManaValue(rec, bind)
        );
    }
    if (op.op === "if") {
        const predicate = rec.predicate as Record<string, unknown>;
        return (
            typeof predicate.binding === "string" &&
            Object.keys(predicate).length === 1 &&
            armsOnlyHandleTheFind(rec, bind)
        );
    }
    return false;
}

/** Whether both arms of the `if` record hold only {@link onlyHandlesTheFind}
 *  Ops. */
function armsOnlyHandleTheFind(
    rec: Record<string, unknown>,
    bind: string
): boolean {
    const arms = [
        ...((rec.then as EffectOp[] | undefined) ?? []),
        ...((rec.else as EffectOp[] | undefined) ?? []),
    ];
    return arms.every((o) => onlyHandlesTheFind(o, bind));
}

/** Whether the `if` record branches on the mana value of the picks bound at
 *  `bind` ("if that card's mana value is less than or equal to …") into arms
 *  that only move, reveal or price the find ({@link onlyHandlesTheFind}). The
 *  empty answer reads a mana value of 0 and moves nothing, so whichever arm a
 *  find takes, it ends where an optional payment lets the searcher put it. */
function branchesOnTheFindsManaValue(
    rec: Record<string, unknown>,
    bind: string
): boolean {
    return (
        rec.op === "if" &&
        JSON.stringify(rec.predicate ?? null).includes(`"${bind}"`) &&
        !readsBindingBeyondManaValue(rec.predicate, bind) &&
        armsOnlyHandleTheFind(rec, bind)
    );
}

/** Whether anything in `value` reads `bind`, OTHER than the sites the
 *  sole-move shape allows: the raising `choice` Op's own `bind` / `id`, the
 *  `cards` of a `moveZone` that moves the picks under the controller and binds
 *  nothing itself, the `cards` of a `reveal` that binds nothing ("reveal it,
 *  put it into your hand"), and an `if` that branches on the picks' mana value
 *  into arms that only move or price them ({@link branchesOnTheFindsManaValue}).
 *  A `moveZone` that re-binds what entered ("sacrifice it at the beginning of
 *  the next end step") hands the find to a later reader, so it counts as a
 *  read. A reveal only shows the card to every player (CR 701.20a): it
 *  charges, deals and counts nothing. */
function readsBindingElsewhere(
    value: unknown,
    bind: string,
    choiceOp: EffectOp
): boolean {
    if (typeof value === "string") return namesBinding(value, bind);
    if (Array.isArray(value)) {
        return value.some((v) => readsBindingElsewhere(v, bind, choiceOp));
    }
    if (!value || typeof value !== "object") return false;
    const rec = value as Record<string, unknown>;
    const skip = new Set<string>();
    if (rec === (choiceOp as unknown)) {
        skip.add("bind");
        skip.add("id");
    } else if (branchesOnTheFindsManaValue(rec, bind)) {
        return false;
    } else if (
        rec.op === "moveZone" &&
        (rec.cards as { ref?: unknown } | undefined)?.ref === bind
    ) {
        if (rec.bind !== undefined || rec.player !== "controller") return true;
        skip.add("cards");
    } else if (
        rec.op === "reveal" &&
        rec.bind === undefined &&
        (rec.cards as { ref?: unknown } | undefined)?.ref === bind
    ) {
        skip.add("cards");
    }
    return Object.entries(rec).some(
        ([k, v]) => !skip.has(k) && readsBindingElsewhere(v, bind, choiceOp)
    );
}

/** Whether the cards picked at `choice` are ONLY MOVED: the source's Effect
 *  Script consumes the choice's binding through `cards`-shape `moveZone` Ops
 *  and nothing else, and the choice is the stack item controller's own (issue
 *  #6761). Then what a find does is exactly its destination: no later Op
 *  charges life, deals damage or counts by it, and no re-binding of what
 *  entered lets a delayed clause sacrifice it.
 *
 *  This is the half of "is finding a strict gain over failing to find (CR
 *  701.23b)?" that lives in the script; the zone, the library's owner and the
 *  find's worth are the candidate generator's to read. Fails closed like the
 *  rest of this module: an underivable script, choice or consumer answers
 *  `false`. Pure. */
export function choicePicksOnlyMoved(
    state: GameState,
    choice: PendingChoice
): boolean {
    const item = choiceStackItem(state, choice.stackItemId);
    if (!item || item.controllerId !== choice.playerId) return false;
    const script = resolvingEffectScript(item);
    if (!script) return false;
    const choiceOp = choiceOpFor(flattenOps(script, []), choice.choiceId);
    if (!choiceOp) return false;
    return !readsBindingElsewhere(script, choiceOp.bind, choiceOp.op);
}

/** Whether anything in `value` names `bind`, other than the `may-pay` Op's own
 *  `bind` / `id` and the predicate of the one `if` that reads its answer. */
function readsAnswerElsewhere(
    value: unknown,
    bind: string,
    mayOp: EffectOp,
    guard: EffectOp
): boolean {
    if (typeof value === "string") return namesBinding(value, bind);
    if (Array.isArray(value)) {
        return value.some((v) => readsAnswerElsewhere(v, bind, mayOp, guard));
    }
    if (!value || typeof value !== "object") return false;
    const skip =
        value === (mayOp as unknown)
            ? ["bind", "id"]
            : value === (guard as unknown)
              ? ["predicate"]
              : [];
    return Object.entries(value as Record<string, unknown>).some(
        ([k, v]) =>
            !skip.includes(k) && readsAnswerElsewhere(v, bind, mayOp, guard)
    );
}

/** Whether the cost-less `may-pay` `choice` guards ONLY a search of its
 *  controller's own library — "you may search your library for a Goblin card,
 *  reveal that card, put it into your hand, then shuffle": the script reads
 *  the answer in ONE `if`, with no unpaid arm, and nowhere else; that `if`'s
 *  paid arm holds one `search-library` choice over the controller's own
 *  library (CR 701.23a) and nothing but what the sentence does with the find
 *  — reveal it (CR 701.20a), move it, shuffle (CR 701.24a). Declining is the empty
 *  search ("fail to find", CR 701.23b) minus the shuffle, so whatever makes
 *  the empty answer dominated makes the decline dominated too; the shuffle is
 *  the caller's to weigh. The choice must be the stack item controller's own.
 *  Fails closed like the rest of this module. Pure. */
export function mayPayGuardsOnlyALibrarySearch(
    state: GameState,
    choice: PendingChoice
): boolean {
    if (choice.kind !== "may-pay" || choice.cost) return false;
    const item = choiceStackItem(state, choice.stackItemId);
    if (!item || item.controllerId !== choice.playerId) return false;
    const script = resolvingEffectScript(item);
    if (!script) return false;
    const bind = unscopedBindingName(choice.choiceId);
    const ops = flattenOps(script, []);
    const mayOps = ops.filter((o) => o.op === "mayPay" && o.bind === bind);
    const guards = ops.filter((o) => {
        if (o.op !== "if") return false;
        const predicate = o.predicate as Record<string, unknown>;
        return (
            predicate.binding === bind && Object.keys(predicate).length === 1
        );
    });
    if (mayOps.length !== 1 || guards.length !== 1) return false;
    const guard = guards[0] as EffectOp & {
        then: readonly EffectOp[];
        else?: readonly EffectOp[];
    };
    if ((guard.else ?? []).length > 0) return false;
    if (readsAnswerElsewhere(script, bind, mayOps[0], guard)) return false;
    const searches = guard.then.filter((o) => o.op === "choice");
    if (searches.length !== 1) return false;
    const search = searches[0] as EffectOp & {
        kind?: string;
        zone?: string;
        player?: string;
        zoneOwnerId?: unknown;
        bind: string;
    };
    if (
        search.kind !== "search-library" ||
        search.zone !== "library" ||
        search.player !== "controller" ||
        search.zoneOwnerId !== undefined
    ) {
        return false;
    }
    return guard.then.every((o) => {
        if (o === search) return true;
        const shape = o as {
            cards?: { ref?: unknown };
            action?: unknown;
            player?: unknown;
        };
        if (o.op === "reveal" || o.op === "moveZone") {
            return shape.cards?.ref === search.bind;
        }
        return (
            o.op === "libraryLook" &&
            shape.action === "shuffle" &&
            shape.player === "controller"
        );
    });
}

/** The ops of a `then` / `else` branch that end the game against the script's
 *  controller (CR 104.3e). */
const losesForController = (ops: readonly EffectOp[] | undefined): boolean =>
    (ops ?? []).some((o) => o.op === "loseGame" && o.player === "controller");

/** Whether DECLINING the `may-pay` `choice` loses the game for the player
 *  declining it (CR 104.3e: an effect may state that a player loses the game):
 *  the source's script reads the payment's binding in an `if` whose unpaid arm
 *  is a `loseGame` of its controller — the Pact cycle's "pay {2}{G}{G}. If you
 *  don't, you lose the game.", either `if { not $paid } then loseGame` or
 *  `if $paid … else loseGame`. The choice must be the stack item controller's
 *  own, so "controller" names the decliner. Fails closed like the rest of this
 *  module: an underivable script or a binding read any other way answers
 *  `false`. Pure. */
export function declineLosesGame(
    state: GameState,
    choice: PendingChoice
): boolean {
    const item = choiceStackItem(state, choice.stackItemId);
    if (!item || item.controllerId !== choice.playerId) return false;
    const script = resolvingEffectScript(item);
    if (!script) return false;
    return unpaidArmLosesGame(script, unscopedBindingName(choice.choiceId));
}

/** Whether `script` reads the payment bound at `bind` in an `if` whose UNPAID
 *  arm is a `loseGame` of the script's controller (CR 104.3e) — the shape
 *  `declineLosesGame` asks of a live choice, read off a bare script so a
 *  delayed obligation not yet on the stack can be asked the same question
 *  (issue #10818). Pure. */
export function unpaidArmLosesGame(
    script: readonly EffectOp[],
    bind: string
): boolean {
    return flattenOps(script, []).some((op) => {
        if (op.op !== "if") return false;
        const predicate = op.predicate as {
            binding?: unknown;
            not?: { binding?: unknown };
        };
        if (predicate.not?.binding === bind) return losesForController(op.then);
        if (predicate.binding === bind) return losesForController(op.else);
        return false;
    });
}
